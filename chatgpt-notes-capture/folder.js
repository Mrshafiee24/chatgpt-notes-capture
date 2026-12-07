"use strict";

const $=id=>document.getElementById(id);
const destinationKey='captureDestination';
let destination=null;
const session=new URLSearchParams(window.location.search).get('session');
const sessionDestinationId=new URLSearchParams(window.location.search).get('destinationId');
const objectUrls=[];
const show=(title,detail)=>{$('folderState').textContent=title;$('folderMessage').textContent=detail;};
function clearSessionFiles() {
  for(const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls.length=0;
  $('sessionList').replaceChildren();
}
async function showSessionFiles() {
  clearSessionFiles();
  if(!notesOutput.validSession(session)) {$('sessionFiles').hidden=true;return;}
  $('sessionFiles').hidden=false;
  $('sessionHint').textContent=`Session: ${session}`;
  const sessionId=notesOutput.validFolderId(sessionDestinationId)?sessionDestinationId:destination?.id;
  if(!sessionId) { $('sessionHint').textContent+=' — choose a folder to view files.';return; }
  try {
    const dir=await notesOutput.sessionDirectory(sessionId,session);
    const entries=[];
    for await(const [name,handle] of dir.entries()) {
      if(handle.kind!=='file' || !/^(?:[1-9]\d*\.png|notes\.(?:pdf|md)|notes_part_[0-9]{3}\.pdf|capture_manifest(?:_[1-9]\d*)?\.json)$/.test(name)) continue;
      entries.push({name,handle});
    }
    entries.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
    if(!entries.length) $('sessionHint').textContent+=' — no saved files found.';
    for(const entry of entries) {
      const file=await entry.handle.getFile();
      const link=document.createElement('a');
      const url=URL.createObjectURL(file);
      objectUrls.push(url);
      link.href=url;link.target='_blank';link.rel='noopener';
      link.textContent=`Open ${entry.name} (${(file.size/1024).toFixed(0)} KiB)`;
      const row=document.createElement('li');row.append(link);$('sessionList').append(row);
    }
  } catch(error) {
    $('sessionHint').textContent+=` — ${error.message}`;
  }
}
async function ensureIdle() {
  const {captureStatus}=await chrome.storage.local.get('captureStatus');
  if(['Preparing','Capturing','Saving','Paused','Cancelling'].includes(captureStatus?.phase)) throw new Error('Finish the active capture before changing its destination.');
}
async function refreshFolder() {
  destination=(await chrome.storage.local.get(destinationKey))[destinationKey]||null;
  $('authorizeFolder').disabled=!destination?.id;
  show(destination?.name||'Chrome downloads',destination?'Selected folder. Reauthorize if Chrome has revoked write access.':'Files are saved in Chrome’s configured download location.');
}
$('chooseFolder').addEventListener('click',async()=>{
  try {
    if(typeof window.showDirectoryPicker!=='function') throw new Error('Folder picker is unavailable in this Chrome context. Use Chrome downloads instead.');
    // The picker must be invoked directly from the user gesture.
    const handle=await window.showDirectoryPicker({mode:'readwrite',id:'notes-capture'});
    await ensureIdle();
    if(await handle.queryPermission({mode:'readwrite'})!=='granted') throw new Error('Write permission was not granted.');
    const id=crypto.randomUUID();
    await notesOutput.remember(id,handle);
    await chrome.storage.local.set({[destinationKey]:{id,name:handle.name}});
    await loadExisting();
  } catch(error) {show(error.name==='AbortError'?'Selection cancelled':'Folder selection failed',error.name==='AbortError'?'Your previous destination is unchanged.':error.message);}
});
let existingHandle=null;
async function loadExisting() {
  await refreshFolder();
  existingHandle=destination?.id?await notesOutput.lookup(destination.id):null;
  $('authorizeFolder').disabled=!existingHandle;
  await showSessionFiles();
}
$('authorizeFolder').addEventListener('click',async()=>{
  try {
    if(!existingHandle) throw new Error('Choose a folder first.');
    if(await existingHandle.requestPermission({mode:'readwrite'})!=='granted') throw new Error('Write permission was not granted.');
    show('Permission granted','You can return to ChatGPT and capture notes.');
    await showSessionFiles();
  } catch(error) {show('Authorization failed',error.message);}
});
$('defaultFolder').addEventListener('click',async()=>{try{await ensureIdle();await chrome.storage.local.remove(destinationKey);existingHandle=null;await refreshFolder();await showSessionFiles();}catch(error){show('Unable to change destination',error.message);}});
$('closePage').addEventListener('click',()=>window.close());
window.addEventListener('pagehide',clearSessionFiles);
loadExisting().catch(error=>show('Unable to load destination',error.message));
