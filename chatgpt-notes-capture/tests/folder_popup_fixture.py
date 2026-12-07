"""Installed-Chrome popup destination UI regression with mocked privileged APIs.

This verifies the rendered popup and its event handlers, NOT native Chrome
File System Access permission persistence or real extension user activation.
Run: python chatgpt-notes-capture/tests/folder_popup_fixture.py
"""

from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

BOOTSTRAP = r"""
window.__storage = {};
window.__calls = [];
window.__listeners = [];
window.chrome = {
  runtime: {async sendMessage(message) {window.__calls.push(message);return {ok:true};}},
  storage: {
    local: {
      async get(key) {
        if (typeof key === 'string') return {[key]:window.__storage[key]};
        throw Error('Unexpected storage request');
      },
      async set(value) {
        Object.assign(window.__storage,value);
        for(const fn of window.__listeners) fn(
          Object.fromEntries(Object.keys(value).map(key=>[key,{newValue:value[key]}])),'local');
      },
      async remove(key) {
        delete window.__storage[key];
        for(const fn of window.__listeners) fn({[key]:{newValue:undefined}},'local');
      }
    },
    onChanged:{addListener(fn){window.__listeners.push(fn);}}
  }
};
"""

CHECKS = r"""async () => {
  const wait=()=>new Promise(resolve=>setTimeout(resolve,30));
  const uuid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  let pickerCalls=0,requestCalls=0,queryCalls=0,permission='granted';
  const originalUUID=crypto.randomUUID;
  const handle={kind:'directory',name:'University Notes',
    async queryPermission(){queryCalls++;return permission;},
    async requestPermission(){requestCalls++;permission='granted';return permission;},
    async isSameEntry(other){return other===handle;}
  };
  const handles=new Map();
  notesOutput.remember=async(id,value)=>handles.set(id,value);
  notesOutput.lookup=async id=>handles.get(id)||null;
  window.showDirectoryPicker=async()=>{pickerCalls++;return handle;};
  // The actual user gesture is supplied by Playwright's click on this button.
  document.querySelector('#chooseFolderBtn').click();
  await wait();
  const chosen=window.__storage.captureDestination;
  if(!chosen || chosen.name!==handle.name || handles.get(chosen.id)!==handle)
    throw Error('Folder was not saved');
  if(!document.querySelector('#destinationLabel').textContent.includes('Ready'))
    throw Error('Granted destination was not displayed as ready');
  if(document.querySelector('#allowFolderBtn').hidden===false || requestCalls!==0)
    throw Error('Granted folder unexpectedly requested authorization');
  await refreshDestination();
  if(requestCalls!==0 || pickerCalls!==1) throw Error('Opening popup triggered another prompt');
  permission='prompt';
  await refreshDestination();
  if(document.querySelector('#allowFolderBtn').hidden) throw Error('Allow action missing');
  document.querySelector('#allowFolderBtn').click();
  await wait();
  if(requestCalls!==1 || document.querySelector('#allowFolderBtn').hidden===false)
    throw Error('Explicit permission grant failed');
  permission='denied';
  await refreshDestination();
  if(!document.querySelector('#destinationLabel').textContent.includes('Access denied'))
    throw Error('Denied access was not disclosed');
  if(!document.querySelector('#startBtn').disabled) throw Error('Start allowed with denied access');
  const savedHandle=handles.get(chosen.id);
  handles.delete(chosen.id);
  await refreshDestination();
  if(!document.querySelector('#destinationLabel').textContent.includes('reference missing') ||
      !document.querySelector('#startBtn').disabled || !document.querySelector('#allowFolderBtn').hidden)
    throw Error('Missing handle was not treated as unavailable');
  handles.set(chosen.id,savedHandle);
  await refreshDestination();
  window.showDirectoryPicker=async()=>{pickerCalls++;throw new DOMException('Cancelled','AbortError');};
  document.querySelector('#chooseFolderBtn').click();
  await wait();
  if(window.__storage.captureDestination.id!==chosen.id || !document.querySelector('#message').textContent.includes('cancelled'))
    throw Error('Cancelled picker changed destination');
  permission='granted';
  window.showDirectoryPicker=async()=>{pickerCalls++;return handle;};
  document.querySelector('#chooseFolderBtn').click();
  await wait();
  if(window.__storage.captureDestination.id!==chosen.id)
    throw Error('Selecting the same folder generated a new destination ID');
  window.__storage.captureStatus={phase:'Capturing'};
  await refresh();
  if(!document.querySelector('#chooseFolderBtn').disabled || !document.querySelector('#useDownloadsBtn').disabled)
    throw Error('Destination controls not disabled during capture');
  // Even a synthetic event cannot bypass the capture lock.
  document.querySelector('#useDownloadsBtn').click();
  await wait();
  if(!window.__storage.captureDestination) throw Error('Destination changed during capture');
  window.__storage.captureStatus={phase:'Idle'};
  await refresh();
  document.querySelector('#useDownloadsBtn').click();
  await wait();
  if(window.__storage.captureDestination || !document.querySelector('#destinationLabel').textContent.includes('Chrome downloads'))
    throw Error('Downloads fallback failed');
  if(window.__calls.some(x=>x.type==='CHOOSE_FOLDER')) throw Error('Folder flow opened another tab');
  return {pickerCalls,requestCalls,queryCalls,savedFolder:chosen.name,
    switchedToDownloads:true,openedFolderTab:false};
}"""


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    try:
        context = browser.new_context()
        context.add_init_script(BOOTSTRAP)
        page = context.new_page()
        page.goto((ROOT / "popup.html").as_uri())
        checks = page.evaluate(CHECKS)
        assert checks["pickerCalls"] == 3, checks
        assert checks["requestCalls"] == 1, checks
        assert checks["switchedToDownloads"] and not checks["openedFolderTab"], checks
        print("Chrome mocked popup folder workflow passed:", checks)
    finally:
        browser.close()
