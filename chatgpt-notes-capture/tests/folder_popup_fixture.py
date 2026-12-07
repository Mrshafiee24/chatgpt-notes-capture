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
window.__failDestinationWrite = false;
window.__closeCalls = 0;
window.close = () => {window.__closeCalls++;};
window.chrome = {
  runtime: {async sendMessage(message) {
    window.__calls.push(message);
    if(message.type==='SET_DESTINATION') {
      if(['Preparing','Capturing','Saving','Paused','Cancelling'].includes(window.__storage.captureStatus?.phase))
        return {error:'Finish the active capture before changing its destination.'};
      if((window.__storage.captureDestination?.id||null)!==message.expectedId)
        return {error:'Save destination changed in another window.'};
      if(window.__failDestinationWrite) return {error:'Simulated storage write failure'};
      if(message.destination) {
        const handle=await notesOutput.lookup(message.destination.id);
        if(!handle || handle.name!==message.destination.name ||
          await handle.queryPermission({mode:'readwrite'})!=='granted') return {error:'Folder permission is missing'};
        await window.chrome.storage.local.set({captureDestination:message.destination});
      } else {
        await window.chrome.storage.local.remove('captureDestination');
      }
    }
    if(message.type==='START') {
      if((window.__storage.captureDestination?.id||null)!==(message.settings.destinationId||null))
        return {error:'Save destination changed'};
      if(message.settings.destinationId) {
        const handle=await notesOutput.lookup(message.settings.destinationId);
        if(!handle || await handle.queryPermission({mode:'readwrite'})!=='granted')
          return {error:'Folder permission is missing'};
      }
      await window.chrome.storage.local.set({captureStatus:{phase:'Preparing',destinationId:message.settings.destinationId||null}});
    }
    return {ok:true};
  }},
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
  let pickerCalls=0,requestCalls=0,queryCalls=0,permission='granted',approve=true;
  const handle={kind:'directory',name:'University Notes',
    async queryPermission(){queryCalls++;return permission;},
    async requestPermission(){requestCalls++;if(approve) permission='granted';return permission;},
    async isSameEntry(other){return other===handle;}
  };
  const handles=new Map();
  notesOutput.remember=async(id,value)=>handles.set(id,value);
  notesOutput.lookup=async id=>handles.get(id)||null;
  window.showDirectoryPicker=async()=>{pickerCalls++;return handle;};
  // These synthetic clicks exercise the handler logic; a separate Playwright
  // click below checks real transient user activation in Chrome.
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
  if(document.querySelector('#startBtn').textContent!=='Allow access and capture') throw Error('Missing explicit combined authorization and capture action');
  approve=false;
  document.querySelector('#allowFolderBtn').click();
  await wait();
  if(requestCalls!==2 || document.querySelector('#startBtn').textContent!=='Allow access and capture' ||
     window.__storage.captureDestination.id!==chosen.id)
    throw Error('Refused permission request changed the destination');
  const startsBefore=window.__calls.filter(x=>x.type==='START').length;
  document.querySelector('#settings').dispatchEvent(new Event('submit',{cancelable:true}));
  await wait();
  if(window.__calls.filter(x=>x.type==='START').length!==startsBefore || requestCalls!==3)
    throw Error('Denied access launched a capture');
  approve=true;
  document.querySelector('#settings').dispatchEvent(new Event('submit',{cancelable:true}));
  await wait();
  if(window.__calls.filter(x=>x.type==='START').length!==startsBefore+1 || requestCalls!==4 || permission!=='granted')
    throw Error('Explicit combined permission and capture failed');
  window.__storage.captureStatus={phase:'Idle'};
  await refresh();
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
  notesOutput.remember=async()=>{throw Error('Simulated IndexedDB failure');};
  const oldDestination=window.__storage.captureDestination;
  const alternate={kind:'directory',name:'Alternative',async queryPermission(){return 'granted';}};
  window.showDirectoryPicker=async()=>{pickerCalls++;return alternate;};
  document.querySelector('#chooseFolderBtn').click();
  await wait();
  if(window.__storage.captureDestination.id!==oldDestination.id ||
      !document.querySelector('#message').textContent.includes('IndexedDB'))
    throw Error('IndexedDB failure altered destination');
  notesOutput.remember=async(id,value)=>handles.set(id,value);
  window.__failDestinationWrite=true;
  document.querySelector('#chooseFolderBtn').click();
  await wait();
  if(window.__storage.captureDestination.id!==oldDestination.id ||
      !document.querySelector('#message').textContent.includes('storage write failure'))
    throw Error('Storage write failure altered destination');
  window.__failDestinationWrite=false;
  window.showDirectoryPicker=async()=>{pickerCalls++;return handle;};
  // A stale picker selection must not overwrite another popup's change.
  window.showDirectoryPicker=()=>{pickerCalls++;return new Promise(resolve=>{window.__finishPicker=resolve;});};
  document.querySelector('#chooseFolderBtn').click();
  await wait();
  await chrome.storage.local.set({captureDestination:{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'Other popup'}});
  window.__finishPicker(alternate);
  await wait();
  if(window.__storage.captureDestination.name!=='Other popup' ||
     !document.querySelector('#message').textContent.includes('another window'))
    throw Error('Stale folder picker overwrote another popup');
  await chrome.storage.local.set({captureDestination:oldDestination});
  window.showDirectoryPicker=async()=>{pickerCalls++;return handle;};
  await refreshDestination();
  // The granted folder is used by START, without another permission prompt.
  const beforeStart=window.__calls.filter(x=>x.type==='START').length;
  document.querySelector('#settings').dispatchEvent(new Event('submit',{cancelable:true}));
  await wait();
  const launched=window.__calls.filter(x=>x.type==='START');
  if(launched.length!==beforeStart+1 || launched.at(-1).settings.destinationId!==chosen.id ||
     window.__storage.captureStatus.phase!=='Preparing' || requestCalls!==4)
    throw Error('Capture did not start with the authorized destination');
  if(window.__closeCalls!==0 || document.querySelector('#folderCaptureHint').hidden)
    throw Error('Chosen-folder capture closed its permission-bearing popup');
  window.__storage.captureStatus={phase:'Capturing'};
  await refresh();
  if(!document.querySelector('#chooseFolderBtn').disabled || !document.querySelector('#useDownloadsBtn').disabled)
    throw Error('Destination controls not disabled during capture');
  // Even a synthetic event cannot bypass the capture lock.
  document.querySelector('#useDownloadsBtn').click();
  await wait();
  if(!window.__storage.captureDestination) throw Error('Destination changed during capture');
  permission='prompt';
  window.__storage.captureStatus={phase:'Saving',destinationId:chosen.id,folderAccessRequired:true};
  await refresh();
  if(document.querySelector('#allowFolderBtn').hidden || document.querySelector('#allowFolderBtn').disabled ||
     !document.querySelector('#chooseFolderBtn').disabled || !document.querySelector('#useDownloadsBtn').disabled)
    throw Error('Pending save must permit renewal of only the existing destination');
  document.querySelector('#allowFolderBtn').click();
  await wait();
  if(requestCalls!==5 || permission!=='granted' || window.__storage.captureDestination.id!==chosen.id)
    throw Error('Active save permission renewal failed');
  if(!document.querySelector('#allowFolderBtn').hidden)
    throw Error('Granted folder still asks for permission');
  window.__storage.captureStatus={phase:'Failed',count:70,settings:{format:'pdf'},pdfSaved:false};
  await refresh();
  if(!document.querySelector('#showOutputBtn').disabled)
    throw Error('Captured but unsaved PDF exposed as a saved file');
  window.__storage.captureStatus={phase:'Failed',count:70,settings:{format:'pdf'},pdfSaved:false,pdfParts:[{part:1}]};
  await refresh();
  if(document.querySelector('#showOutputBtn').disabled)
    throw Error('Previously saved PDF volume is not accessible');
  window.__storage.captureStatus={phase:'Idle'};
  await refresh();
  document.querySelector('#useDownloadsBtn').click();
  await wait();
  if(window.__storage.captureDestination || !document.querySelector('#destinationLabel').textContent.includes('Chrome downloads'))
    throw Error('Downloads fallback failed');
  document.querySelector('#settings').dispatchEvent(new Event('submit',{cancelable:true}));
  await wait();
  if(window.__closeCalls!==1 || !document.querySelector('#folderCaptureHint').hidden)
    throw Error('Downloads capture unexpectedly retained its popup');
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
        assert checks["pickerCalls"] == 6, checks
        assert checks["requestCalls"] == 5, checks
        assert checks["switchedToDownloads"] and not checks["openedFolderTab"], checks
        print("Chrome mocked popup folder workflow passed:", checks)

        # Use the shipping output.js and Chrome's real IndexedDB (not a Map)
        # to test its durable structured-clone store across popup reloads.
        # This is a cloneable directory-shaped record, NOT a native handle or
        # proof of persistent File System Access permission.
        page.reload()
        persisted = page.evaluate("""async () => {
          const id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
          await notesOutput.remember(id,{kind:'directory',name:'Persisted Notes'});
          return (await notesOutput.lookup(id))?.name;
        }""")
        assert persisted == "Persisted Notes", persisted
        page.reload()
        persisted = page.evaluate("""async () =>
          (await notesOutput.lookup('dddddddd-dddd-4ddd-8ddd-dddddddddddd'))?.name""")
        assert persisted == "Persisted Notes", persisted
        print("Chrome IndexedDB directory-shaped record survived popup reload (native handle not tested)")

        # A Playwright user click, rather than programmatic element.click(),
        # must preserve transient user activation at picker invocation.
        page.evaluate("""() => {
          window.showDirectoryPicker=()=>{
            window.__pickerActivation=navigator.userActivation.isActive;
            return Promise.reject(new DOMException('Cancelled','AbortError'));
          };
        }""")
        page.locator("#moreActions summary").click()
        page.locator("#chooseFolderBtn").click()
        page.wait_for_function("window.__pickerActivation !== undefined")
        assert page.evaluate("window.__pickerActivation") is True
        print("Chrome click carried transient user activation into mocked picker")
    finally:
        browser.close()
