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
async function loadExisting() {
  destination=(await chrome.storage.local.get(destinationKey))[destinationKey]||null;
  show('Local session browser','Folder selection and permission changes are available in the Notes Capture popup.');
  await showSessionFiles();
}
$('closePage').addEventListener('click',()=>window.close());
window.addEventListener('pagehide',clearSessionFiles);
loadExisting().catch(error=>show('Unable to load destination',error.message));
