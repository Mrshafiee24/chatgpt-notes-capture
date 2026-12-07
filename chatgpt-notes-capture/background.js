"use strict";
// Only register privileged handlers in the extension service worker.
if (globalThis.chrome?.runtime?.onMessage && globalThis.chrome?.runtime?.id && typeof importScripts === "function") {
importScripts("output.js");

const STATUS_KEY = "captureStatus";
const DESTINATION_KEY = "captureDestination";
const HISTORY_KEY = "captureHistory";
const WATCHDOG_ALARM = "notesCaptureStallCheck";
const WATCHDOG_STALE_MS = 15 * 60 * 1000;
const CANCEL_STALE_MS = 2 * 60 * 1000;
const ACTIVE = new Set(["Preparing", "Capturing", "Saving", "Paused", "Cancelling"]);
// In-memory epoch invalidates a screenshot even if the user switches away
// and back before captureVisibleTab resolves.
let visibilityEpoch = 0;
chrome.tabs.onActivated?.addListener(()=>{visibilityEpoch++;});
chrome.windows.onFocusChanged?.addListener(()=>{visibilityEpoch++;});
const allowed = url => /^https:\/\/chatgpt\.com\//i.test(url || "");
const errorText = error => String(error.message || error);
let queue = Promise.resolve();
let permissionBadge;
// Keep only the active job's authorized handles in memory. An MV3 worker
// may be suspended; rehydrate from IndexedDB without requesting permission.
let captureFolder=null;
function forgetCaptureFolder(jobId) {
  if(captureFolder?.jobId===jobId) captureFolder=null;
}
async function captureDirectory(state) {
  const cached=captureFolder;
  if(cached?.jobId===state.jobId && cached.destinationId===state.destinationId && cached.session===state.session) {
    await notesOutput.requireWritePermission(cached.root);
    return cached.dir;
  }
  const root=await notesOutput.directory(state.destinationId);
  const dir=await notesOutput.sessionDirectory(state.destinationId,state.session,false,root);
  captureFolder={jobId:state.jobId,destinationId:state.destinationId,session:state.session,root,dir};
  return dir;
}
// Serialize short storage transactions, never long captures or downloads.
function transaction(fn) {
  const task = queue.then(fn);
  queue = task.catch(() => {});
  return task;
}
async function readStatus() { return (await chrome.storage.local.get(STATUS_KEY))[STATUS_KEY] || {}; }
async function writeStatus(state) {
  if(!ACTIVE.has(state.phase)) forgetCaptureFolder(state.jobId);
  await chrome.storage.local.set({[STATUS_KEY]: {...state, updatedAt: new Date().toISOString()}});
  const needsAccess=ACTIVE.has(state.phase) && state.phase!=='Cancelling' && state.folderAccessRequired===true;
  if(needsAccess!==permissionBadge) {
    permissionBadge=needsAccess;
    try {await chrome.action?.setBadgeText({text:needsAccess?'!':''});} catch { /* Status is still available in the popup. */ }
  }
}
async function rememberSession(state) {
  if(!state?.jobId || !["Completed","Failed","Cancelled"].includes(state.phase)) return;
  return transaction(async()=>{
    const stored=await chrome.storage.local.get(HISTORY_KEY);
    const history=Array.isArray(stored[HISTORY_KEY])?stored[HISTORY_KEY]:[];
    const record={jobId:state.jobId,session:state.session,phase:state.phase,count:state.count||0,
      format:state.settings?.format||"png",destinationId:state.destinationId||null,
      downloadId:state.pdf?.downloadId??state.pdfParts?.at(-1)?.downloadId??state.files?.at(-1)?.downloadId??null,
      finishedAt:state.updatedAt||new Date().toISOString()};
    await chrome.storage.local.set({[HISTORY_KEY]:[record,...history.filter(item=>item.jobId!==state.jobId)].slice(0,8)});
  });
}
async function updateJob(id, fn) {
  return transaction(async () => {
    const state = await readStatus();
    if (state.jobId !== id || !ACTIVE.has(state.phase)) throw new Error("Capture job is no longer active");
    const next = await fn(state);
    if (next) await writeStatus(next);
    return next || state;
  });
}
async function getJob(message, sender, allowCancel = false) {
  const state = await readStatus();
  if (!sender.tab || sender.frameId !== 0 || !allowed(sender.tab.url) || sender.tab.id !== state.tabId || sender.tab.windowId !== state.windowId || sender.documentId !== state.documentId || message.jobId !== state.jobId || !ACTIVE.has(state.phase)) throw new Error("Stale or unauthorized capture job");
  if (state.phase === "Cancelling" && !allowCancel) throw new Error("Cancelled");
  return state;
}
async function isVisible(state) {
  const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
  const win = await chrome.windows.get(state.windowId);
  return !!(win.focused && tab?.id === state.tabId && tab.windowId === state.windowId && tab.url === state.url);
}
async function markPaused(state) {
  await updateJob(state.jobId,s=>{
    if(s.phase === "Cancelling") throw new Error("Cancelled");
    if(s.phase === "Paused") return null;
    return {...s,phase:"Paused",message:"Paused — return to the original ChatGPT tab to resume"};
  });
  return {paused:true};
}
async function checkReady(state) {
  if(!await isVisible(state)) return markPaused(state);
  await updateJob(state.jobId,s=>{
    if(s.phase === "Cancelling") throw new Error("Cancelled");
    return s.phase === "Paused"?{...s,phase:"Capturing",message:"Resuming capture"}:null;
  });
  return {ready:true};
}
async function terminate(id, phase, message) {
  const updated=await updateJob(id, state => ({...state,folderAccessRequired:false, phase: state.phase === "Cancelling" ? "Cancelled" : phase, message}));
  await rememberSession(updated).catch(()=>{});
  return updated;
}
// A transient/revoked grant must not discard an already encoded PDF or PNG.
// The content script retains exactly the pending payload until the same
// destination is authorized. Do not retry an uncertain/partially committed
// write (including a failed cleanup), or silently switch destinations.
async function saveFailure(state,error,pendingKey) {
  forgetCaptureFolder(state.jobId);
  let recoverable=state.destinationId && error.code==='FOLDER_PERMISSION_REQUIRED';
  if(state.destinationId && error.name==='NotAllowedError') {
    try {await notesOutput.directory(state.destinationId);}
    catch(checkError) {recoverable=checkError.code==='FOLDER_PERMISSION_REQUIRED';}
  }
  const updated=await updateJob(state.jobId,s=>({
    ...s,[pendingKey]:false,downloadId:null,folderAccessRequired:false,
    ...(recoverable && s.phase!=='Cancelling'?{
      phase:'Saving',folderAccessRequired:true,
      message:'Saving paused: open the extension and allow folder access. Keep the ChatGPT tab open; your pending output is retained.'
    }:{})
  })).catch(()=>null);
  if(recoverable && updated?.folderAccessRequired && updated.phase!=='Cancelling') {
    const retry=new Error(errorText(error));
    retry.code='FOLDER_PERMISSION_REQUIRED';
    throw retry;
  }
  if(error.code==='FOLDER_PERMISSION_REQUIRED') throw new Error(errorText(error),{cause:error});
  throw error;
}
async function checkStalledJob(now = Date.now()) {
  const state=await readStatus();
  if(!ACTIVE.has(state.phase) || state.phase==="Paused") return false;
  const updated=Date.parse(state.updatedAt||state.startedAt||'');
  if(!Number.isFinite(updated)) return false;
  const limit=state.phase==="Cancelling"?CANCEL_STALE_MS:WATCHDOG_STALE_MS;
  if(now-updated<limit) return false;
  let interruptedDownloadId=null;
  const ended=await updateJob(state.jobId,current=>{
    const touched=Date.parse(current.updatedAt||current.startedAt||'');
    if(current.phase==="Paused" || !Number.isFinite(touched) || now-touched<limit) return null;
    // Cancel only the download belonging to the job that actually transitioned
    // to Failed/Cancelled. Never cancel a transfer on an initial stale read.
    interruptedDownloadId=current.downloadId;
    return {...current,phase:current.phase==="Cancelling"?"Cancelled":"Failed",
      downloadPending:false,pdfPending:false,mdPending:false,folderAccessRequired:false,downloadId:null,
      message:current.phase==="Cancelling"?'Capture cancellation timed out':current.folderAccessRequired?'Waiting for folder access was interrupted or inactive for 15 minutes. Previously saved files remain available.':'Capture stalled or its Chrome worker was interrupted; completed PNGs remain available for recovery'};
  }).catch(()=>null);
  if(ended && !ACTIVE.has(ended.phase)) {
    if(Number.isInteger(interruptedDownloadId)) await chrome.downloads.cancel(interruptedDownloadId).catch(()=>{});
    await rememberSession(ended).catch(()=>{});
  }
  return !!ended && !ACTIVE.has(ended.phase);
}
chrome.alarms?.onAlarm?.addListener(alarm=>{if(alarm.name===WATCHDOG_ALARM) void checkStalledJob();});
// Chrome MV3 can terminate the service worker between content messages.
// Alarms survive worker suspension and prevent indefinite ghost captures.
try {void Promise.resolve(chrome.alarms?.create(WATCHDOG_ALARM,{periodInMinutes:1})).catch(()=>{});} catch {}
function validSettings(s) {
  return s && ["all","last","range"].includes(s.scope) && (s.scope!=="range" || (Number.isInteger(s.rangeStart) && Number.isInteger(s.rangeEnd) && s.rangeStart>=1 && s.rangeEnd>=s.rangeStart && s.rangeEnd<=10000)) && (!s.structured || ["none","markdown"].includes(s.structured)) && (!s.format || ["png","pdf","both"].includes(s.format)) && (!s.pdfLayout || ["screen","a4"].includes(s.pdfLayout)) && Number.isInteger(s.width) && s.width >= 500 && s.width <= 2200 && Number.isInteger(s.maxHeight) && s.maxHeight >= 300 && s.maxHeight <= 5000 && Number.isInteger(s.startNumber) && s.startNumber >= 1 && s.startNumber <= 999999 && typeof s.session === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(s.session);
}
function pageDetails(message,number) {
  return {number,width:Number.isInteger(message.width)?message.width:null,height:Number.isInteger(message.height)?message.height:null,reply:Number.isInteger(message.reply)?message.reply:null,page:Number.isInteger(message.page)?message.page:null,forcedSplit:message.forcedSplit===true};
}
function expectedByteCount(dataUrl) {
  if(typeof dataUrl!=="string") throw new Error("Invalid output data URL");
  if(dataUrl.startsWith('data:text/markdown;charset=utf-8,') || dataUrl.startsWith('data:application/json;charset=utf-8,')) {
    return new TextEncoder().encode(decodeURIComponent(dataUrl.slice(dataUrl.indexOf(',')+1))).length;
  }
  const comma=dataUrl.indexOf(',');
  if(comma<0 || !/;base64$/.test(dataUrl.slice(0,comma))) throw new Error('Unsupported output encoding');
  const encoded=dataUrl.slice(comma+1);
  if(!encoded.length || encoded.length%4!==0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error('Malformed output base64');
  return encoded.length/4*3-(encoded.endsWith('==')?2:encoded.endsWith('=')?1:0);
}
async function waitForDownload(id, jobId, timeoutMs = 120000, expectedBytes = null) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await readStatus();
    if (state.jobId !== jobId || !ACTIVE.has(state.phase) || state.phase === "Cancelling") {
      await chrome.downloads.cancel(id).catch(() => {});
      throw new Error("Cancelled or interrupted download");
    }
    const [item] = await chrome.downloads.search({id});
    if (!item) throw new Error(`Download ${id} is missing`);
    if (item.state === "complete") {
      if (item.exists === false || item.fileSize === 0) throw new Error(`Download ${id} is missing or empty`);
      if(expectedBytes!==null && item.fileSize!==expectedBytes) throw new Error(`Download ${id} byte count mismatch: expected ${expectedBytes}, got ${item.fileSize??'unknown'}`);
      return item;
    }
    if (item.state === "interrupted") throw new Error(`Download ${id} interrupted: ${item.error || "unknown reason"}`);
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  await chrome.downloads.cancel(id).catch(() => {});
  throw new Error(`Download ${id} timed out`);
}
async function start(settings) {
  if (!validSettings(settings)) throw new Error("Invalid capture settings");
  if(settings.startNumber!==1) throw new Error("Numbering must start at 1");
  const padding=settings.padding??24;
  if(![0,16,24,32].includes(padding)) throw new Error("Invalid page padding");
  if(settings.segmentation && !["sections","height"].includes(settings.segmentation)) throw new Error("Invalid segmentation mode");
  const format=settings.format||"png";
  const requestedDestinationId=settings.destinationId||null;
  if(requestedDestinationId && !notesOutput.validFolderId(requestedDestinationId)) throw new Error("Invalid save folder identifier");
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (!tab?.id || !allowed(tab.url)) throw new Error("Open a chatgpt.com conversation in the active tab");
  const jobId = crypto.randomUUID();
  let destination=null;
  let rootHandle=null;
  await transaction(async () => {
    if (ACTIVE.has((await readStatus()).phase)) throw new Error("A capture is already running");
    const stored=(await chrome.storage.local.get(DESTINATION_KEY))[DESTINATION_KEY];
    const configuredId=stored?.id||null;
    if(configuredId!==requestedDestinationId) throw new Error("Save destination changed. Reopen the popup and try again.");
    if(configuredId) {
      // Check permission while holding the same transaction lock used by
      // SET_DESTINATION. A concurrent change cannot redirect an active job.
      rootHandle=await notesOutput.directory(configuredId);
      destination={id:configuredId};
    }
    await writeStatus({jobId, tabId:tab.id, windowId:tab.windowId, url:tab.url, phase:"Preparing", count:0, nextNumber:1, session:settings.session, destinationId:destination?.id||null, settings:{scope:settings.scope,rangeStart:settings.scope==='range'?settings.rangeStart:null,rangeEnd:settings.scope==='range'?settings.rangeEnd:null,width:settings.width,maxHeight:settings.maxHeight,startNumber:1,segmentation:settings.segmentation||"sections",padding,format,pdfLayout:settings.pdfLayout||"screen",structured:settings.structured||"none",reviewSections:settings.reviewSections===true,destination:destination?"chosen-folder":"chrome-downloads"}, startedAt:new Date().toISOString(), files:[], pages:[], pdfParts:[], pdfSaved:false, mdSaved:false, completedReplies:0, message:"Starting capture"});
  });
  try {
    if(destination) {
      const dir=await notesOutput.sessionDirectory(destination.id,settings.session,true,rootHandle);
      await notesOutput.verifyWritable(dir);
      await updateJob(jobId,s=>{
        if(s.phase==="Cancelling") throw new Error("Cancelled");
        captureFolder={jobId,destinationId:destination.id,session:settings.session,root:rootHandle,dir};
        return null;
      });
    }
    const scripts=["segment.js","render.js","conversation.js"];
    if(format!=="png") scripts.push("pdf.js");
    if(settings.structured==="markdown") scripts.push("structured.js");
    scripts.push("content.js");
    const [injection] = await chrome.scripting.executeScript({target:{tabId:tab.id}, files:scripts});
    if (!injection?.documentId) throw new Error("Unable to identify capture document");
    await updateJob(jobId, state => {
      if (state.phase === "Cancelling") throw new Error("Cancelled");
      return {...state, documentId: injection.documentId};
    });
    const reply = await chrome.tabs.sendMessage(tab.id, {type:"START_CAPTURE", settings, jobId}, {documentId: injection.documentId});
    if (!reply?.ok) throw new Error(reply?.error || "Capture script did not acknowledge start");
    return {ok:true};
  } catch (error) {
    await terminate(jobId,"Failed",errorText(error)).catch(()=>{});
    throw error;
  }
}
async function setDestination(message) {
  return transaction(async()=>{
    if(ACTIVE.has((await readStatus()).phase)) throw new Error("Finish the active capture before changing its destination.");
    const current=(await chrome.storage.local.get(DESTINATION_KEY))[DESTINATION_KEY];
    if((current?.id||null)!==message.expectedId) throw new Error("Save destination changed in another window. Reopen the popup and try again.");
    if(message.destination===null) {
      await chrome.storage.local.remove(DESTINATION_KEY);
      return {ok:true};
    }
    const next=message.destination;
    if(!notesOutput.validFolderId(next?.id) || typeof next.name!=="string" || !next.name || next.name.length>255) throw new Error("Invalid save folder selection");
    const handle=await notesOutput.directory(next.id);
    if(handle.kind!=="directory" || handle.name!==next.name) throw new Error("Save folder identity mismatch. Choose the folder again.");
    await chrome.storage.local.set({[DESTINATION_KEY]:{id:next.id,name:handle.name}});
    return {ok:true};
  });
}
function trustedControlSender(sender) {
  if(sender.id!==chrome.runtime.id) return false;
  if(!sender.tab) return true; // Chrome action popup: no tab sender.
  // An extension popup opened in a standalone browser view has a tab sender.
  // Trust only its top-level extension-origin document, never a content script
  // injected into a ChatGPT tab (which has the same extension sender.id).
  const popupUrl=chrome.runtime.getURL('popup.html');
  return sender.frameId===0 && sender.url===popupUrl && sender.tab.url===popupUrl;
}
async function handle(message, sender) {
  if (["START","SET_DESTINATION","CANCEL","GET_STATUS","EXPORT_MANIFEST","SHOW_DOWNLOADS","SHOW_OUTPUT","OPEN_PDF_BUILDER","SHOW_HISTORY_OUTPUT"].includes(message.type)) {
    if (!trustedControlSender(sender)) throw new Error("Untrusted control request");
    if (message.type === "START") return start(message.settings);
    if (message.type === "SET_DESTINATION") return setDestination(message);
    if (message.type === "GET_STATUS") return {state:await readStatus()};
    if (message.type === "OPEN_PDF_BUILDER") {await chrome.tabs.create({url:chrome.runtime.getURL("converter.html")});return {ok:true};}
    if (message.type === "SHOW_HISTORY_OUTPUT") {
      const {captureHistory:history=[]}=await chrome.storage.local.get(HISTORY_KEY);
      const item=Array.isArray(history)?history.find(entry=>entry.jobId===message.jobId):null;
      if(!item) throw new Error("Recent session is unavailable");
      if(item.destinationId && notesOutput.validSession(item.session)) {
        await chrome.tabs.create({url:chrome.runtime.getURL(`folder.html?session=${encodeURIComponent(item.session)}&destinationId=${encodeURIComponent(item.destinationId)}`)});
        return {ok:true};
      }
      if(!Number.isInteger(item.downloadId)) throw new Error("This session has no available completed download");
      await chrome.downloads.show(item.downloadId);
      return {ok:true};
    }
    if (message.type === "SHOW_OUTPUT") {
      const state=await readStatus();
      if(state.destinationId) {
        if(!notesOutput.validSession(state.session)) throw new Error("No completed output session is available");
        await chrome.tabs.create({url:chrome.runtime.getURL(`folder.html?session=${encodeURIComponent(state.session)}&destinationId=${encodeURIComponent(state.destinationId)}`)});
        return {ok:true};
      }
      const last=state.pdfParts?.at(-1) || state.pdf || state.files?.at(-1) || state.markdown;
      if(!Number.isInteger(last?.downloadId)) throw new Error("No completed Chrome download is available yet.");
      await chrome.downloads.show(last.downloadId);return {ok:true};
    }
    if (message.type === "SHOW_DOWNLOADS") {await chrome.tabs.create({url:"chrome://downloads/"});return {ok:true};}
    if (message.type === "EXPORT_MANIFEST") {
      const state=await readStatus();
      if (!state.jobId || ACTIVE.has(state.phase)) throw new Error("Finish or cancel the current capture before exporting its manifest");
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(state.session || "")) throw new Error("No valid capture session available");
      const manifest={schemaVersion:4,session:state.session,startedAt:state.startedAt,finishedAt:state.updatedAt,status:state.phase,settings:state.settings,coverage:{loadedReplies:state.loadedReplies??null,selectedReplies:state.totalReplies??null,completedReplies:state.completedReplies??0,fullConversationVerified:false},pageCount:state.count,imageCount:(state.files||[]).length,files:(state.files||[]).map(({downloadId,...file})=>file),pages:state.pages||[],pdf:state.pdf?{filename:state.pdf.filename,bytes:state.pdf.bytes}:null,pdfParts:(state.pdfParts||[]).map(({downloadId,...part})=>part),markdown:state.markdown?{filename:state.markdown.filename,bytes:state.markdown.bytes,hasExternalAssets:state.markdown.hasExternalAssets}:null};
      // Intentionally exclude conversation URLs, text, tab/document IDs and local absolute paths.
      const dataUrl="data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(manifest,null,2));
      if(state.destinationId) {
        const dir=await notesOutput.sessionDirectory(state.destinationId,state.session);
        const name=`capture_manifest${state.manifestExports?`_${state.manifestExports}`:""}.json`;
        await notesOutput.writeFile(dir,name,dataUrl);
        await transaction(async()=>{const current=await readStatus();if(current.jobId===state.jobId) await chrome.storage.local.set({[STATUS_KEY]:{...current,manifestExports:(current.manifestExports||0)+1}});});
        return {ok:true,completed:true,filename:name};
      }
      const id=await chrome.downloads.download({url:dataUrl,filename:`ChatGPT_Notes/${state.session}/capture_manifest.json`,conflictAction:"uniquify",saveAs:false});
      return {ok:true,downloadId:id};
    }
    const state = await transaction(async () => {
      const current = await readStatus();
      if (!ACTIVE.has(current.phase)) return null;
      const next = {...current, phase:"Cancelling", message:"Cancelling capture"};
      await writeStatus(next);
      return next;
    });
    if (state) {
      if (state.downloadId != null) await chrome.downloads.cancel(state.downloadId).catch(()=>{});
      if (state.documentId) {
        try { const reply = await chrome.tabs.sendMessage(state.tabId,{type:"CANCEL_CAPTURE",jobId:state.jobId},{documentId:state.documentId}); if (!reply?.ok) throw new Error("No cancellation acknowledgement"); }
        catch { await terminate(state.jobId,"Cancelled","Capture cancelled; document unavailable").catch(()=>{}); }
      }
    }
    return {ok:true};
  }
  const state = await getJob(message,sender,message.type === "JOB_FINISHED");
  switch (message.type) {
    case "WAIT_FOLDER_ACCESS": {
      if(!state.destinationId || !state.folderAccessRequired) throw new Error("No pending folder authorization");
      try {await captureDirectory(state);}
      catch(error) {
        if(error.code==='FOLDER_PERMISSION_REQUIRED') {
          // A live waiting content script is not an abandoned job. Refresh
          // its watchdog heartbeat occasionally, not on every permission poll.
          if(Date.now()-Date.parse(state.updatedAt)>30000) await updateJob(state.jobId,s=>{
            if(s.phase==='Cancelling' || !s.folderAccessRequired) throw new Error('Folder authorization is no longer pending');
            return {...s};
          });
          return {ready:false};
        }
        throw error;
      }
      await updateJob(state.jobId,s=>{
        if(s.phase==='Cancelling' || !s.folderAccessRequired) throw new Error('Folder authorization is no longer pending');
        return {...s,message:'Folder access restored; retrying the pending save. Keep the popup open until the file is saved.'};
      });
      return {ready:true};
    }
    case "WAIT_VISIBLE": {
      if(message.hidden === true) return markPaused(state);
      return checkReady(state);
    }
    case "CAPTURE_SCREEN": {
      const epoch=visibilityEpoch;
      if(!await isVisible(state) || epoch!==visibilityEpoch) return markPaused(state);
      let dataUrl;
      try {dataUrl=await chrome.tabs.captureVisibleTab(state.windowId,{format:"png"});}
      catch(error) {
        if(epoch!==visibilityEpoch || !await isVisible(state)) return markPaused(state);
        throw error;
      }
      if(!await isVisible(state) || epoch!==visibilityEpoch) return markPaused(state);
      await getJob(message,sender);
      if(epoch!==visibilityEpoch) return markPaused(state);
      return {dataUrl};
    }
    case "SAVE_PNG": {
      if(state.settings?.format==="pdf") throw new Error("PNG output is disabled for this session");
      const expected = `ChatGPT_Notes/${state.session}/${state.nextNumber}.png`;
      if (typeof message.dataUrl !== "string" || !/^data:image\/png;base64,/.test(message.dataUrl) || message.filename !== expected) throw new Error("Invalid PNG or unexpected filename");
      await updateJob(state.jobId,s=>{
        if (s.phase === "Cancelling" || s.downloadPending || s.nextNumber !== state.nextNumber) throw new Error("Download is no longer available");
        return {...s,phase:"Saving",downloadPending:true,message:`Saving image ${s.nextNumber}`};
      });
      let downloadId;
      try {
        let item;
        if(state.destinationId) {
          const dir=await captureDirectory(state);
          item=await notesOutput.writeFile(dir,`${state.nextNumber}.png`,message.dataUrl,async()=>{await getJob(message,sender);});
        } else {
          downloadId = await chrome.downloads.download({url:message.dataUrl,filename:expected,conflictAction:"uniquify",saveAs:false});
          await updateJob(state.jobId,s=>({...s,downloadId}));
          item=await waitForDownload(downloadId,state.jobId,120000,expectedByteCount(message.dataUrl));
        }
        await updateJob(state.jobId,s=>{const page=pageDetails({...message,width:s.settings.width},s.nextNumber);return {...s,count:s.count+1,nextNumber:s.nextNumber+1,downloadPending:false,folderAccessRequired:false,downloadId:null,pages:[...(s.pages||[]),page],files:[...(s.files||[]),{...page,filename:item.filename?.split(/[\\/]/).at(-1)||`${s.nextNumber}.png`,downloadId:downloadId??null,bytes:item.fileSize??null}],message:s.phase === "Cancelling" ? "Cancelling capture" : `Saved ${s.count+1} image(s)`};});
        return {ok:true,downloadId};
      } catch (error) {
        if (downloadId != null) await chrome.downloads.cancel(downloadId).catch(()=>{});
        return saveFailure(state,error,'downloadPending');
      }
    }
    case "REGISTER_PAGE": {
      if(state.settings?.format!=="pdf") throw new Error("PDF-only page registration is unavailable");
      if(message.number!==state.nextNumber || !Number.isInteger(message.height) || message.height<1 || message.height>5000) throw new Error("Invalid PDF page registration");
      await updateJob(state.jobId,s=>{
        if(s.phase==="Cancelling" || s.downloadPending || s.nextNumber!==message.number) throw new Error("Page registration is no longer available");
        return {...s,phase:"Saving",count:s.count+1,nextNumber:s.nextNumber+1,pages:[...(s.pages||[]),pageDetails({...message,width:s.settings.width},s.nextNumber)],message:`Captured PDF page ${s.count+1}`};
      });
      return {ok:true};
    }
    case "SAVE_PDF": {
      if(!["pdf","both"].includes(state.settings?.format)) throw new Error("PDF output is disabled for this session");
      if(typeof message.dataUrl!=="string" || !message.dataUrl.startsWith("data:application/pdf;base64,JVBERi0") || !Number.isInteger(message.pageCount) || message.pageCount!==state.count || state.count<1) throw new Error("Invalid PDF or page count mismatch");
      await updateJob(state.jobId,s=>{
        if(s.phase==="Cancelling" || s.downloadPending || s.pdfPending || s.pdfSaved || s.pdfParts?.length || s.count!==message.pageCount) throw new Error("PDF save is no longer available");
        return {...s,phase:"Saving",pdfPending:true,message:"Saving notes.pdf"};
      });
      let downloadId;
      try {
        let item;
        if(state.destinationId) {
          const dir=await captureDirectory(state);
          item=await notesOutput.writeFile(dir,"notes.pdf",message.dataUrl,async()=>{await getJob(message,sender);});
        } else {
          downloadId=await chrome.downloads.download({url:message.dataUrl,filename:`ChatGPT_Notes/${state.session}/notes.pdf`,conflictAction:"uniquify",saveAs:false});
          await updateJob(state.jobId,s=>({...s,downloadId}));
          item=await waitForDownload(downloadId,state.jobId,120000,expectedByteCount(message.dataUrl));
        }
        await updateJob(state.jobId,s=>({...s,pdfPending:false,folderAccessRequired:false,downloadId:null,pdfSaved:true,pdf:{filename:"notes.pdf",downloadId:downloadId??null,bytes:item.fileSize??null},message:"Saved notes.pdf"}));
        return {ok:true,downloadId};
      } catch(error) {
        if(downloadId!=null) await chrome.downloads.cancel(downloadId).catch(()=>{});
        return saveFailure(state,error,'pdfPending');
      }
    }
    case "SAVE_PDF_PART": {
      if(!["pdf","both"].includes(state.settings?.format)) throw new Error("PDF output is disabled for this session");
      const {part,firstPage,lastPage,final}=message;
      if(typeof message.dataUrl!=="string" || !message.dataUrl.startsWith("data:application/pdf;base64,JVBERi0") || !Number.isInteger(part) || part<1 || part>999 || !Number.isInteger(firstPage) || !Number.isInteger(lastPage) || typeof final!=="boolean") throw new Error("Invalid PDF volume metadata");
      const previous=state.pdfParts||[];
      const expectedFirst=previous.length?previous.at(-1).lastPage+1:1;
      if(part!==previous.length+1 || firstPage!==expectedFirst || lastPage<firstPage || lastPage>state.count || (final && lastPage!==state.count)) throw new Error("PDF volume order or page count mismatch");
      const name=`notes_part_${String(part).padStart(3,"0")}.pdf`;
      await updateJob(state.jobId,s=>{
        const parts=s.pdfParts||[];
        if(s.phase==="Cancelling" || s.downloadPending || s.pdfPending || s.pdfSaved || s.pdf || parts.length!==part-1 || (parts.at(-1)?.lastPage||0)+1!==firstPage || lastPage>s.count || (final && lastPage!==s.count)) throw new Error("PDF volume save is no longer available");
        return {...s,phase:"Saving",pdfPending:true,message:`Saving ${name} (pages ${firstPage}–${lastPage})`};
      });
      let downloadId;
      try {
        let item;
        if(state.destinationId) {
          const dir=await captureDirectory(state);
          item=await notesOutput.writeFile(dir,name,message.dataUrl,async()=>{await getJob(message,sender);});
        } else {
          downloadId=await chrome.downloads.download({url:message.dataUrl,filename:`ChatGPT_Notes/${state.session}/${name}`,conflictAction:"uniquify",saveAs:false});
          await updateJob(state.jobId,s=>({...s,downloadId}));
          item=await waitForDownload(downloadId,state.jobId,120000,expectedByteCount(message.dataUrl));
        }
        await updateJob(state.jobId,s=>({...s,pdfPending:false,folderAccessRequired:false,downloadId:null,pdfSaved:final,
          pdfParts:[...(s.pdfParts||[]),{part,firstPage,lastPage,filename:name,downloadId:downloadId??null,bytes:item.fileSize??null}],
          message:final?`Saved ${part} PDF volume(s), ${lastPage} pages`:`Saved ${name}; continuing capture` }));
        return {ok:true,downloadId};
      } catch(error) {
        if(downloadId!=null) await chrome.downloads.cancel(downloadId).catch(()=>{});
        return saveFailure(state,error,'pdfPending');
      }
    }
    case "SAVE_MARKDOWN": {
      if(state.settings?.structured!=="markdown") throw new Error("Markdown output is not enabled");
      const markdown=message.content;
      if(typeof markdown!=="string" || !markdown.trim() || new TextEncoder().encode(markdown).length>5*1024*1024 || typeof message.hasExternalAssets!=="boolean") throw new Error("Invalid Markdown or maximum 5 MiB export size exceeded");
      await updateJob(state.jobId,s=>{
        if(s.phase==="Cancelling" || s.downloadPending || s.pdfPending || s.mdPending || s.mdSaved) throw new Error("Markdown save is no longer available");
        return {...s,phase:"Saving",mdPending:true,message:"Saving notes.md"};
      });
      let downloadId;
      try {
        let item;
        const url="data:text/markdown;charset=utf-8,"+encodeURIComponent(markdown);
        if(state.destinationId) {
          const dir=await captureDirectory(state);
          item=await notesOutput.writeFile(dir,"notes.md",url,async()=>{await getJob(message,sender);});
        } else {
          downloadId=await chrome.downloads.download({url,filename:`ChatGPT_Notes/${state.session}/notes.md`,conflictAction:"uniquify",saveAs:false});
          await updateJob(state.jobId,s=>({...s,downloadId}));
          item=await waitForDownload(downloadId,state.jobId,120000,expectedByteCount(url));
        }
        await updateJob(state.jobId,s=>({...s,mdPending:false,folderAccessRequired:false,downloadId:null,mdSaved:true,markdown:{filename:"notes.md",downloadId:downloadId??null,bytes:item.fileSize??null,hasExternalAssets:message.hasExternalAssets},message:"Saved notes.md"}));
        return {ok:true,downloadId};
      } catch(error) {
        if(downloadId!=null) await chrome.downloads.cancel(downloadId).catch(()=>{});
        return saveFailure(state,error,'mdPending');
      }
    }
    case "SET_STATUS": {
      const {phase,message:detail,totalReplies,loadedReplies,completedReplies,currentReplyPages,currentReplyDone} = message.status || {};
      if (!["Capturing","Saving"].includes(phase)) throw new Error("Invalid progress phase");
      await updateJob(state.jobId,s=>{
        if (s.phase === "Cancelling") throw new Error("Cancelled");
        return {...s,phase,message:String(detail || ""),...(Number.isInteger(totalReplies)&&totalReplies>0?{totalReplies}:{}),...(Number.isInteger(loadedReplies)&&loadedReplies>0?{loadedReplies}:{}),...(Number.isInteger(completedReplies)&&completedReplies>=0&&completedReplies<=(s.totalReplies||0)?{completedReplies}:{}),...(Number.isInteger(currentReplyPages)&&currentReplyPages>=0&&currentReplyPages<=10000?{currentReplyPages}:{}),...(Number.isInteger(currentReplyDone)&&currentReplyDone>=0&&currentReplyDone<=(Number.isInteger(currentReplyPages)?currentReplyPages:(s.currentReplyPages||0))?{currentReplyDone}:{})};
      });
      return {ok:true};
    }
    case "JOB_FINISHED": {
      const {phase,count,message:detail} = message.result || {};
      if (!["Completed","Failed","Cancelled"].includes(phase)) throw new Error("Invalid terminal phase");
      const finished=await updateJob(state.jobId,s=>{
        const pdfParts=s.pdfParts||[];
        const covered=pdfParts.length?pdfParts[0].firstPage===1 && pdfParts.every((part,index)=>part.part===index+1 && part.firstPage===(index?pdfParts[index-1].lastPage+1:1) && part.lastPage>=part.firstPage) && pdfParts.at(-1).lastPage===s.count:true;
        const incomplete=s.downloadPending || s.pdfPending || s.mdPending || s.folderAccessRequired || count!==s.count || s.count<1 || !covered || (["pdf","both"].includes(s.settings?.format) && !s.pdfSaved) || (s.settings?.structured==="markdown" && !s.mdSaved) || (s.totalReplies!=null && s.completedReplies!==s.totalReplies);
        const finalPhase = s.phase === "Cancelling" ? "Cancelled" : phase === "Completed" && incomplete ? "Failed" : phase;
        return {...s,folderAccessRequired:false,phase:finalPhase,message:finalPhase !== phase && finalPhase === "Failed" ? "Output count or PDF completion mismatch" : String(detail || finalPhase)};
      });
      await rememberSession(finished).catch(()=>{});
      return {ok:true};
    }
    default: throw new Error("Unknown message type");
  }
}
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  handle(message,sender).then(sendResponse).catch(error=>sendResponse({error:errorText(error),...(error.code==='FOLDER_PERMISSION_REQUIRED'?{code:error.code}:{})}));
  return true;
});
// Reload/close invalidates the original document. Never resume into a different chat.
async function invalidateTab(tabId, reason) {
  const s = await readStatus();
  if (s.tabId !== tabId || !ACTIVE.has(s.phase)) return;
  if (s.downloadId != null) await chrome.downloads.cancel(s.downloadId).catch(()=>{});
  await terminate(s.jobId,"Failed",reason).catch(()=>{});
}
chrome.tabs.onRemoved.addListener(tabId=>{void invalidateTab(tabId,"Capture tab closed");});
chrome.tabs.onUpdated.addListener((tabId,change)=>{if(change.status === "loading" || change.url) void invalidateTab(tabId,"Capture tab navigated or reloaded");});
async function finalizeInterruptedStartup(reason) {
  const ended=await transaction(async()=>{
    const state=await readStatus();
    if(!ACTIVE.has(state.phase)) return null;
    const next={...state,phase:"Failed",downloadPending:false,pdfPending:false,mdPending:false,folderAccessRequired:false,downloadId:null,message:reason};
    await writeStatus(next);
    return next;
  });
  if(ended) await rememberSession(ended).catch(()=>{});
}
chrome.runtime.onStartup.addListener(()=>{void finalizeInterruptedStartup("Chrome restarted during capture").catch(()=>{});});
chrome.runtime.onInstalled.addListener(()=>{void finalizeInterruptedStartup("Extension updated during capture").catch(()=>{});});
}
