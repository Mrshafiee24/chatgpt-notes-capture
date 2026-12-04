"use strict";

const STATUS_KEY = "captureStatus";
const ACTIVE = new Set(["Preparing", "Capturing", "Saving", "Cancelling"]);
const allowed = url => /^https:\/\/chatgpt\.com\//i.test(url || "");
const errorText = error => String(error.message || error);
let queue = Promise.resolve();
// Serialize short storage transactions, never long captures or downloads.
function transaction(fn) {
  const task = queue.then(fn);
  queue = task.catch(() => {});
  return task;
}
async function readStatus() { return (await chrome.storage.local.get(STATUS_KEY))[STATUS_KEY] || {}; }
async function writeStatus(state) {
  await chrome.storage.local.set({[STATUS_KEY]: {...state, updatedAt: new Date().toISOString()}});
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
async function assertVisible(state) {
  const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
  const win = await chrome.windows.get(state.windowId);
  if (!win.focused || tab?.id !== state.tabId || tab.windowId !== state.windowId || tab.url !== state.url) throw new Error("Keep the original ChatGPT tab visible and focused");
}
async function terminate(id, phase, message) {
  return updateJob(id, state => ({...state, phase: state.phase === "Cancelling" ? "Cancelled" : phase, message}));
}
function validSettings(s) {
  return s && ["all","last"].includes(s.scope) && Number.isInteger(s.width) && s.width >= 500 && s.width <= 2200 && Number.isInteger(s.maxHeight) && s.maxHeight >= 300 && s.maxHeight <= 5000 && Number.isInteger(s.startNumber) && s.startNumber >= 1 && s.startNumber <= 999999 && typeof s.session === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(s.session);
}
async function waitForDownload(id, jobId, timeoutMs = 120000) {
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
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (!tab?.id || !allowed(tab.url)) throw new Error("Open a chatgpt.com conversation in the active tab");
  const jobId = crypto.randomUUID();
  await transaction(async () => {
    if (ACTIVE.has((await readStatus()).phase)) throw new Error("A capture is already running");
    await writeStatus({jobId, tabId:tab.id, windowId:tab.windowId, url:tab.url, phase:"Preparing", count:0, nextNumber:settings.startNumber, session:settings.session, message:"Starting capture"});
  });
  try {
    const [injection] = await chrome.scripting.executeScript({target:{tabId:tab.id}, files:["segment.js","render.js","conversation.js","content.js"]});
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
async function handle(message, sender) {
  if (message.type === "START" || message.type === "CANCEL" || message.type === "GET_STATUS") {
    if (sender.tab || sender.id !== chrome.runtime.id) throw new Error("Untrusted control request");
    if (message.type === "START") return start(message.settings);
    if (message.type === "GET_STATUS") return {state:await readStatus()};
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
    case "CAPTURE_SCREEN": {
      await assertVisible(state);
      const dataUrl = await chrome.tabs.captureVisibleTab(state.windowId,{format:"png"});
      await assertVisible(state);
      await getJob(message,sender);
      return {dataUrl};
    }
    case "SAVE_PNG": {
      const expected = `ChatGPT_Notes/${state.session}/${state.nextNumber}.png`;
      if (typeof message.dataUrl !== "string" || !/^data:image\/png;base64,/.test(message.dataUrl) || message.filename !== expected) throw new Error("Invalid PNG or unexpected filename");
      await updateJob(state.jobId,s=>{
        if (s.phase === "Cancelling" || s.downloadPending || s.nextNumber !== state.nextNumber) throw new Error("Download is no longer available");
        return {...s,phase:"Saving",downloadPending:true,message:`Saving image ${s.nextNumber}`};
      });
      let downloadId;
      try {
        downloadId = await chrome.downloads.download({url:message.dataUrl,filename:expected,conflictAction:"uniquify",saveAs:false});
        await updateJob(state.jobId,s=>({...s,downloadId}));
        await waitForDownload(downloadId,state.jobId);
      await updateJob(state.jobId,s=>({...s,count:s.count+1,nextNumber:s.nextNumber+1,downloadPending:false,downloadId:null,message:s.phase === "Cancelling" ? "Cancelling capture" : `Saved ${s.count+1} image(s)`}));
        return {downloadId};
      } catch (error) {
        if (downloadId != null) await chrome.downloads.cancel(downloadId).catch(()=>{});
        await updateJob(state.jobId,s=>({...s,downloadPending:false,downloadId:null})).catch(()=>{});
        throw error;
      }
    }
    case "SET_STATUS": {
      const {phase,message:detail,totalReplies} = message.status || {};
      if (!["Capturing","Saving"].includes(phase)) throw new Error("Invalid progress phase");
      await updateJob(state.jobId,s=>{
        if (s.phase === "Cancelling") throw new Error("Cancelled");
        return {...s,phase,message:String(detail || ""),...(Number.isInteger(totalReplies)?{totalReplies}:{})};
      });
      return {ok:true};
    }
    case "JOB_FINISHED": {
      const {phase,count,message:detail} = message.result || {};
      if (!["Completed","Failed","Cancelled"].includes(phase)) throw new Error("Invalid terminal phase");
      await updateJob(state.jobId,s=>{
        const finalPhase = s.phase === "Cancelling" ? "Cancelled" : phase === "Completed" && (s.downloadPending || count !== s.count || s.count < 1) ? "Failed" : phase;
        return {...s,phase:finalPhase,message:finalPhase !== phase && finalPhase === "Failed" ? "Download count mismatch" : String(detail || finalPhase)};
      });
      return {ok:true};
    }
    default: throw new Error("Unknown message type");
  }
}
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  handle(message,sender).then(sendResponse).catch(error=>sendResponse({error:errorText(error)}));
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
chrome.runtime.onStartup.addListener(()=>{void transaction(async()=>{const s=await readStatus();if(ACTIVE.has(s.phase)) await writeStatus({...s,phase:"Failed",message:"Chrome restarted during capture"});});});
chrome.runtime.onInstalled.addListener(()=>{void transaction(async()=>{const s=await readStatus();if(ACTIVE.has(s.phase)) await writeStatus({...s,phase:"Failed",message:"Extension updated during capture"});});});
