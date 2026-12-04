"use strict";

const $=id=>document.getElementById(id);
const destinationKey='captureDestination';
let destination=null;
const show=(title,detail)=>{$('folderState').textContent=title;$('folderMessage').textContent=detail;};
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
}
$('authorizeFolder').addEventListener('click',async()=>{
  try {
    if(!existingHandle) throw new Error('Choose a folder first.');
    if(await existingHandle.requestPermission({mode:'readwrite'})!=='granted') throw new Error('Write permission was not granted.');
    show('Permission granted','You can return to ChatGPT and capture notes.');
  } catch(error) {show('Authorization failed',error.message);}
});
$('defaultFolder').addEventListener('click',async()=>{try{await ensureIdle();await chrome.storage.local.remove(destinationKey);existingHandle=null;await refreshFolder();}catch(error){show('Unable to change destination',error.message);}});
$('closePage').addEventListener('click',()=>window.close());
loadExisting().catch(error=>show('Unable to load destination',error.message));
