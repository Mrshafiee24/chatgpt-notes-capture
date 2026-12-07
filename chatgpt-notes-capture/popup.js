"use strict";
const $ = id => document.getElementById(id);
const statusKey = 'captureStatus';
const prefsKey = 'capturePreferences';
const destinationKey = 'captureDestination';
const activePhases = new Set(['Preparing','Capturing','Saving','Paused','Cancelling']);
const fields = ['scope','segmentation','review','structured','width','height','padding','folder','format','pdfLayout','rangeStart','rangeEnd'];
const sectionPrompt = 'Write complete academic notes in independent sections. Start each section with a level-2 Markdown heading (##). Target a rendered height of about 1150 CSS pixels at 1100 CSS pixels width, with a maximum of 1350 pixels as a layout goal, not a guarantee. Keep paragraphs short, preserve Persian RTL and English technical terms, use separate display equations, and avoid wide tables. If a section becomes long, continue under a new level-2 heading with a meaningful title. Never omit required concepts merely to meet the size target.';
let captureActive=false;
let captureStarting=false;
let folderBusy=false;
let selectedHandle=null;
let selectedFolderId=null;
let folderRefreshToken=0;
let destinationLoaded=false;
let awaitingFolderId=null;
function canRenewActiveFolder() {
  return Boolean(awaitingFolderId && awaitingFolderId===selectedFolderId);
}
function updateFolderControls() {
  const locked=captureActive || captureStarting || folderBusy || !destinationLoaded;
  $('chooseFolderBtn').disabled=locked;
  $('allowFolderBtn').disabled=captureStarting || folderBusy || !destinationLoaded || (captureActive && !canRenewActiveFolder());
  $('useDownloadsBtn').disabled=locked;
}
async function ensureNoActiveCapture() {
  const {captureStatus}=await chrome.storage.local.get(statusKey);
  if(activePhases.has(captureStatus?.phase)) throw new Error('Finish the active capture before changing its destination.');
}
async function refreshDestination() {
  const token=++folderRefreshToken;
  let captureDestination;
  try {({captureDestination}=await chrome.storage.local.get(destinationKey));}
  catch(error) {
    if(token===folderRefreshToken) {
      destinationLoaded=false;
      selectedHandle=null;
      selectedFolderId=null;
      $('destinationLabel').textContent='Unable to load save destination. Reopen the popup.';
      $('startBtn').disabled=true;
      $('allowFolderBtn').hidden=true;
      $('useDownloadsBtn').hidden=true;
      updateFolderControls();
    }
    throw error;
  }
  let handle=null,permission='none';
  if(captureDestination?.id) {
    try {
      handle=await notesOutput.lookup(captureDestination.id);
      permission=handle?await handle.queryPermission({mode:'readwrite'}):'missing';
    } catch {permission='error';}
  }
  if(token!==folderRefreshToken) return;
  selectedHandle=handle;
  selectedFolderId=captureDestination?.id||null;
  destinationLoaded=true;
  const name=captureDestination?.name||'Selected folder';
  const details={
    granted:`Selected folder: ${name} · Ready`,
    prompt:`Selected folder: ${name} · Allow access to continue`,
    denied:`Selected folder: ${name} · Access denied; allow access or choose again`,
    missing:`Selected folder: ${name} · Folder reference missing; choose again`,
    error:`Selected folder: ${name} · Cannot check access; choose again`
  };
  $('destinationLabel').textContent=captureDestination?.id?(details[permission]||`Selected folder: ${name} · Access unavailable`):'Chrome downloads / ChatGPT_Notes';
  $('allowFolderBtn').hidden=!(captureDestination?.id && handle && (permission==='prompt'||permission==='denied'));
  $('allowFolderBtn').textContent=canRenewActiveFolder()?'Allow access and resume saving':'Allow folder access';
  $('useDownloadsBtn').hidden=!captureDestination?.id;
  const renewable=handle && (permission==='prompt'||permission==='denied');
  $('startBtn').textContent=renewable?'Allow access and capture':'Capture notes';
  $('startBtn').disabled=captureActive || captureStarting || folderBusy || Boolean(captureDestination?.id && permission!=='granted' && !renewable);
  updateFolderControls();
}
async function savePreferences() {
  if (!$('settings').checkValidity()) return;
  await chrome.storage.local.set({[prefsKey]:Object.fromEntries(fields.map(id=>[id,$(id).value]))});
}
async function restorePreferences() {
  const data=await chrome.storage.local.get(prefsKey);
  const prefs=data[prefsKey]||{};
  for(const id of fields) if(typeof prefs[id]==='string') $(id).value=prefs[id];
  if(!$('settings').checkValidity() || fields.some(id=>$(id).tagName==='SELECT' && !$(id).value)) {for(const id of fields) {if($(id).tagName==='SELECT') {const options=[...$(id).options];$(id).selectedIndex=Math.max(0,options.findIndex(option=>option.defaultSelected));}else $(id).value=$(id).defaultValue;}}
}
async function request(type, extras={}) {
  const res = await chrome.runtime.sendMessage({type,...extras});
  if (!res || res.error) throw new Error(res?.error || 'Capture worker did not respond');
  return res;
}
async function refresh() {
  const {captureStatus: state} = await chrome.storage.local.get(statusKey);
  $('phase').textContent = state?.phase || 'Idle';
  $('message').textContent = state?.message || 'Open a ChatGPT conversation to begin.';
  const outputFormat=state?.settings?.format||'png';
  const volumeCount=state?.pdfParts?.length||0;
  $('saved').textContent = state?.count ? `${state.count} page(s) captured${outputFormat==='pdf'?'':` · ${state.files?.length||0} PNG(s) saved`}${volumeCount?` · ${volumeCount} PDF volume(s)${state.pdfSaved?' saved':' saved so far'}`:state.pdfSaved?' · PDF saved':''}${state.mdSaved?' · Markdown saved':''}` : '';
  const active=activePhases.has(state?.phase);
  captureActive=active;
  $('folderCaptureHint').hidden=!(active && state.destinationId);
  awaitingFolderId=active && state.folderAccessRequired && state.phase!=='Cancelling'?state.destinationId:null;
  $('startBtn').disabled = active;
  $('exportBtn').disabled = active || !state?.jobId;
  $('showOutputBtn').disabled=active || !(state?.files?.length || state?.pdfSaved || state?.pdfParts?.length || state?.mdSaved);
  await refreshDestination();
  $('outputSession').textContent=state?.session?`Last session: ${state.session}`:'';
  $('progress').max=state?.totalReplies||1;
  const fraction=state?.currentReplyPages>0?Math.min(1,(state.currentReplyDone||0)/state.currentReplyPages):0;
  $('progress').value=Math.min(state?.totalReplies||1,(state?.completedReplies||0)+fraction);
  $('replies').textContent=state?.totalReplies?`${state.completedReplies||0}/${state.totalReplies} selected replies completed · ${state.loadedReplies??'?'} loaded`:'';
  for(const id of [...fields,'presetBtn']) $(id).disabled=active;
  $('pdfLayout').disabled=active || $('format').value==='png';
  $('cancelBtn').disabled = !['Preparing','Capturing','Saving','Paused'].includes(state?.phase);
  const {captureHistory=[]}=await chrome.storage.local.get('captureHistory');
  const historyList=$('historyList');
  historyList.replaceChildren();
  if(!Array.isArray(captureHistory) || !captureHistory.length) {
    const empty=document.createElement('small');empty.textContent='No sessions yet';historyList.append(empty);
  } else {
    for(const entry of captureHistory.slice(0,8)) {
      const row=document.createElement('div');row.className='history-row';
      const label=document.createElement('span');label.textContent=`${entry.session}: ${entry.phase} · ${entry.count} page(s)`;
      const show=document.createElement('button');show.className='secondary';show.type='button';show.textContent='Open';
      show.disabled=active;
      show.addEventListener('click',async()=>{try{await request('SHOW_HISTORY_OUTPUT',{jobId:entry.jobId});window.close();}catch(error){$('message').textContent=error.message;}});
      row.append(label,show);historyList.append(row);
    }
  }
}
$('settings').addEventListener('submit',async event => {
  event.preventDefault();
  if(folderBusy || captureStarting || captureActive || !destinationLoaded) return;
  const width = Number($('width').value), maxHeight=Number($('height').value), startNumber=1,padding=Number($('padding').value);
  const folder = $('folder').value;
  const rangeStart=Number($('rangeStart').value),rangeEnd=Number($('rangeEnd').value);
  if (![width,maxHeight,startNumber].every(Number.isInteger) || width<500 || width>2200 || maxHeight<300 || maxHeight>5000 || startNumber<1 || startNumber>999999 || !/^[A-Za-z0-9_-]+$/.test(folder) || ($('scope').value==='range' && (!Number.isInteger(rangeStart) || !Number.isInteger(rangeEnd) || rangeStart<1 || rangeEnd<rangeStart || rangeEnd>10000))) {
    $('message').textContent='Check dimensions, numbering and folder label.';return;
  }
  const session = `${folder}_${new Date().toISOString().replace(/[-:.TZ]/g,'')}_${crypto.randomUUID().slice(0,8)}`;
  captureStarting=true;
  const intendedId=selectedFolderId;
  const intendedHandle=selectedHandle;
  $('startBtn').disabled=true;
  updateFolderControls();
  try {
    // When Chrome already reports a renewable grant, combine the explicit
    // Capture click with authorization, before storage or worker awaits.
    if(intendedId) {
      if(!intendedHandle) throw new Error('Saved folder reference is missing. Choose a folder again.');
      // Check the live grant, not just the cached UI state. Querying does
      // not prompt. Request only if the browser reports a missing grant.
      if(await intendedHandle.queryPermission({mode:'readwrite'})!=='granted' &&
         await intendedHandle.requestPermission({mode:'readwrite'})!=='granted')
        throw new Error('Chrome did not grant write access. Capture has not started.');
    }
    await chrome.storage.local.set({[prefsKey]:Object.fromEntries(fields.map(id=>[id,$(id).value]))});
    const {captureDestination}=await chrome.storage.local.get(destinationKey);
    if((captureDestination?.id||null)!==intendedId) throw new Error('Save destination changed. Reopen the popup and try again.');
    if(captureDestination?.id) {
      const handle=intendedHandle;
      if(!handle || await handle.queryPermission({mode:'readwrite'})!=='granted') throw new Error('Folder access is unavailable. Use Allow folder access or choose the folder again.');
    }
    await request('START',{settings:{width,maxHeight,startNumber,padding,scope:$('scope').value,rangeStart,rangeEnd,segmentation:$('segmentation').value,reviewSections:$('review').value==='on',format:$('format').value,pdfLayout:$('pdfLayout').value,structured:$('structured').value,session,destinationId:captureDestination?.id||null}});
    // The popup is a real extension-origin document. Keep it open for
    // chosen-folder captures so a temporary Chrome grant need not lose its
    // last visible extension document just as the long job starts. Users
    // can still close the popup (e.g. to review pages); a revoked grant is
    // handled by the existing resumable save protocol. Do not force a
    // separate tab or attempt to keep permissions alive in the background.
    if(!intendedId || $('review').value==='on') window.close();
    else await refresh();
  } catch(error) {await refresh().catch(()=>{});$('message').textContent=error.message;}
  finally {captureStarting=false;await refreshDestination().catch(error=>{$('message').textContent=error.message;});}
});
$('cancelBtn').addEventListener('click',async()=>{try{await request('CANCEL');}catch(error){$('message').textContent=error.message;}});
$('settings').addEventListener('change',()=>savePreferences().catch(error=>{$('message').textContent=error.message;}));
const showRange=()=>{
  const enabled=$('scope').value==='range';
  $('rangeFields').hidden=!enabled;
  $('rangeStart').disabled=!enabled;
  $('rangeEnd').disabled=!enabled;
};
$('scope').addEventListener('change',showRange);
$('format').addEventListener('change',()=>{void refresh().catch(error=>{$('message').textContent=error.message;});});
$('pdfLayout').addEventListener('change',()=>{
  if($('pdfLayout').value==='a4') {$('width').value='800';$('height').value='1130';$('padding').value='24';}
  void savePreferences().catch(error=>{$('message').textContent=error.message;});
});
$('presetBtn').addEventListener('click',async()=>{try{$('width').value='1100';$('height').value='1350';$('padding').value='24';$('segmentation').value='sections';$('pdfLayout').value='screen';await savePreferences();}catch(error){$('message').textContent=error.message;}});
$('exportBtn').addEventListener('click',async()=>{try{const result=await request('EXPORT_MANIFEST');$('message').textContent=result.completed?'Manifest saved in session folder.':'Manifest download requested. Check Downloads for completion.';}catch(error){$('message').textContent=error.message;}});
$('chooseFolderBtn').addEventListener('click',async()=>{
  if(folderBusy || captureActive || captureStarting || !destinationLoaded) return;
  const expectedId=selectedFolderId;
  const previous=selectedHandle;
  folderBusy=true;
  updateFolderControls();
  try {
    if(typeof window.showDirectoryPicker!=='function') throw new Error('This Chrome popup does not support folder selection. Use Chrome downloads instead.');
    // Keep the native picker in this direct click handler: it needs user activation.
    const handle=await window.showDirectoryPicker({mode:'readwrite',id:'notes-capture'});
    await ensureNoActiveCapture();
    if(handle?.kind!=='directory' || await handle.queryPermission({mode:'readwrite'})!=='granted') throw new Error('Write access was not granted. The previous destination is unchanged.');
    const same=previous && typeof previous.isSameEntry==='function' && await previous.isSameEntry(handle);
    const id=same?expectedId:crypto.randomUUID();
    // Avoid rewriting an in-use IndexedDB record for the same, already
    // authorized folder. A renewed grant is persisted when necessary.
    if(!same || await previous.queryPermission({mode:'readwrite'})!=='granted') await notesOutput.remember(id,handle);
    await request('SET_DESTINATION',{expectedId,destination:{id,name:handle.name}});
    $('message').textContent=`Save folder selected: ${handle.name}`;
  } catch(error) {
    $('message').textContent=error.name==='AbortError'?'Folder selection cancelled. Previous destination unchanged.':error.message;
  } finally {
    folderBusy=false;
    await refreshDestination().catch(error=>{$('message').textContent=error.message;});
  }
});
$('allowFolderBtn').addEventListener('click',async()=>{
  if(folderBusy || (captureActive && !canRenewActiveFolder()) || captureStarting || !destinationLoaded || !selectedHandle) return;
  // Only the explicit Allow click can request a missing permission. The
  // cached state controls visibility; recheck it to avoid a stale prompt.
  const handle=selectedHandle,id=selectedFolderId;
  const resuming=canRenewActiveFolder();
  folderBusy=true;
  updateFolderControls();
  try {
    const permission=await handle.queryPermission({mode:'readwrite'})==='granted'?'granted':await handle.requestPermission({mode:'readwrite'});
    if(!resuming) await ensureNoActiveCapture();
    const current=(await chrome.storage.local.get(destinationKey))[destinationKey];
    if(current?.id!==id) throw new Error('The selected destination changed. Check the folder again.');
    if(permission!=='granted') throw new Error('Chrome did not grant write access. Check folder permissions or choose the folder again.');
    $('message').textContent=resuming?'Folder access granted. Keep this popup open until the pending file is saved.':'Folder access granted. The selected folder will be reused.';
  } catch(error) {$('message').textContent=error.message;}
  finally {folderBusy=false;await refreshDestination().catch(error=>{$('message').textContent=error.message;});}
});
$('useDownloadsBtn').addEventListener('click',async()=>{
  if(folderBusy || captureActive || captureStarting || !destinationLoaded) return;
  const expectedId=selectedFolderId;
  folderBusy=true;
  updateFolderControls();
  try {
    await ensureNoActiveCapture();
    await request('SET_DESTINATION',{expectedId,destination:null});
    $('message').textContent='Using Chrome downloads for future captures.';
  } catch(error) {$('message').textContent=error.message;}
  finally {folderBusy=false;await refreshDestination().catch(error=>{$('message').textContent=error.message;});}
});
$('showOutputBtn').addEventListener('click',async()=>{try{await request('SHOW_OUTPUT');}catch(error){$('message').textContent=error.message;}});
$('downloadsBtn').addEventListener('click',async()=>{try{await request('SHOW_DOWNLOADS');}catch(error){$('message').textContent=error.message;}});
$('rebuildPdfBtn').addEventListener('click',async()=>{try{await request('OPEN_PDF_BUILDER');window.close();}catch(error){$('message').textContent=error.message;}});
// Inspect only structural metadata, not conversation text, HTML, IDs or URLs.
function inspectPageStructure() {
  const selector='.markdown,[class*="prose"],[data-message-content]';
  const safeToken=value=>typeof value==='string' && /^[a-zA-Z0-9_:-]{1,100}$/.test(value) ? value : null;
  const describe=node=>({tag:node.localName,classes:[...node.classList].slice(0,20).map(safeToken).filter(Boolean),attributes:node.getAttributeNames().filter(name=>name.startsWith('data-')||name.startsWith('aria-')),markers:Object.fromEntries(['data-testid','data-turn','data-author-role','data-message-role','data-message-author-role','role'].map(name=>[name,safeToken(node.getAttribute(name))]).filter(([,value])=>value)),display:getComputedStyle(node).display,childTags:[...node.children].slice(0,15).map(child=>child.localName),actionMarkers:[...new Set([...node.querySelectorAll('button[data-testid]')].map(button=>safeToken(button.getAttribute('data-testid'))).filter(Boolean))].slice(0,20)});
  const candidates=[...document.querySelectorAll(selector)].filter(node=>!node.closest('#notes-capture-overlay'));
  return {candidateCount:candidates.length,mainCount:document.querySelectorAll('main').length,roleCount:document.querySelectorAll('[data-message-author-role]').length,candidates:candidates.slice(-12).map(node=>{const ancestors=[];for(let current=node;current&&ancestors.length<9;current=current.parentElement) ancestors.push(describe(current));return {ancestors};})};
}
$('diagnosticsBtn').addEventListener('click',async()=>{
  try {
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    if(!tab?.id || !/^https:\/\/chatgpt\.com\//i.test(tab.url||'')) throw new Error('Open the ChatGPT conversation first');
    const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:inspectPageStructure});
    $('diagnosticsOutput').value=JSON.stringify(result.result,null,2);
    $('diagnosticsPanel').hidden=false;
    $('message').textContent='Structure report ready. Copy diagnostics to share it.';
  } catch(error) {$('message').textContent=error.message;}
});
$('copyDiagnosticsBtn').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('diagnosticsOutput').value);$('message').textContent='Diagnostics copied.';}catch{$('diagnosticsOutput').focus();$('diagnosticsOutput').select();$('message').textContent='Press Ctrl+C to copy the selected report.';}});
$('promptBtn').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(sectionPrompt);$('message').textContent='Section prompt copied.';}catch(error){$('message').textContent=error.message;}});
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local') return;
  if(changes[statusKey]) void refresh().catch(error=>{$('message').textContent=error.message;});
  else if(changes[destinationKey]) void refreshDestination().catch(error=>{$('message').textContent=error.message;});
});
restorePreferences().then(()=>{showRange();return refresh();}).catch(error=>{$('message').textContent=error.message;});
