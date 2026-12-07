"""Run actual unpacked extension + native FileSystemDirectoryHandle in Edge.

Unlike folder_popup_fixture.py, no File System Access or Chrome extension APIs
are mocked. Uses an isolated browser profile and an OPFS directory rather than
accessing personal folders. The native OS directory chooser is NOT exercised.

Run on Windows with installed Edge and Playwright:
    python chatgpt-notes-capture/tests/native_extension_fixture.py

This verifies the extension origin, genuine MV3 worker, real IndexedDB handle
cloning, destination transactions, native FileSystemWritableFileStream writes,
popup reopening and a real Edge restart. An action popup is opened through chrome.action.openPopup
but is not clicked through the browser toolbar. Therefore this is not evidence
of persistent permissions for a user-selected operating-system folder.
"""

from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
DESTINATION_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"


def run():
    with TemporaryDirectory(prefix="notes-native-extension-") as profile:
        with sync_playwright() as pw:
            context = pw.chromium.launch_persistent_context(
                profile,
                channel="msedge",
                headless=False,
                args=[
                    f"--disable-extensions-except={ROOT}",
                    f"--load-extension={ROOT}",
                    "--no-first-run",
                    "--no-default-browser-check",
                ],
            )
            try:
                worker = (context.service_workers or [context.wait_for_event("serviceworker", timeout=10000)])[0]
                extension_id = worker.url.split("/")[2]
                assert worker.url.endswith("/background.js"), worker.url

                popup = context.new_page()
                popup.goto(f"chrome-extension://{extension_id}/popup.html")
                popup.locator("#destinationLabel").wait_for()

                created = popup.evaluate("""async id => {
                  const handle=await (await navigator.storage.getDirectory())
                    .getDirectoryHandle('fixture-folder',{create:true});
                  if(await handle.queryPermission({mode:'readwrite'})!=='granted')
                    throw Error('OPFS directory not writable');
                  await notesOutput.remember(id,handle);
                  const response=await chrome.runtime.sendMessage({
                    type:'SET_DESTINATION',expectedId:null,
                    destination:{id,name:handle.name}
                  });
                  return {response,kind:handle.kind,name:handle.name,
                    native:handle instanceof FileSystemDirectoryHandle};
                }""", DESTINATION_ID)
                assert created["response"] == {"ok": True}, created
                assert created["native"] and created["kind"] == "directory", created

                popup.reload()
                popup.wait_for_function("document.querySelector('#destinationLabel')?.textContent.includes('Ready')")
                assert popup.locator("#allowFolderBtn").is_hidden()

                persistent = worker.evaluate("""async id => {
                  const handle=await notesOutput.lookup(id);
                  return {name:handle?.name,
                    permission:await handle?.queryPermission({mode:'readwrite'}),
                    native:handle instanceof FileSystemDirectoryHandle};
                }""", DESTINATION_ID)
                assert persistent == {"name": "fixture-folder", "permission": "granted", "native": True}, persistent

                written = worker.evaluate("""async id => {
                  const root=await notesOutput.directory(id);
                  const session=await notesOutput.sessionDirectory(id,'native_fixture',true,root);
                  await notesOutput.verifyWritable(session);
                  const afterProbe=[];
                  for await(const [name] of session.entries()) afterProbe.push(name);
                  if(afterProbe.length) throw Error('Preflight left a probe file');
                  await notesOutput.requireWritePermission(root);
                  const png='data:image/png;base64,'+btoa('PNG fixture bytes');
                  const pdf='data:application/pdf;base64,'+btoa('%PDF-1.4 fixture');
                  const md='data:text/markdown;charset=utf-8,'+encodeURIComponent('## گفتار — Speech AI');
                  const saved=[];
                  saved.push(await notesOutput.writeFile(session,'1.png',png));
                  saved.push(await notesOutput.writeFile(session,'notes.pdf',pdf));
                  saved.push(await notesOutput.writeFile(session,'notes.md',md));
                  const checked=[];
                  for(const file of saved){
                    const actual=await (await session.getFileHandle(file.filename)).getFile();
                    const actualBytes=new Uint8Array(await actual.arrayBuffer());
                    const url=file.filename==='1.png'?png:file.filename==='notes.pdf'?pdf:md;
                    const expectedBytes=notesOutput.bytesFromDataUrl(url);
                    checked.push({name:file.filename,bytes:actual.size,expected:file.fileSize,
                      exact:actualBytes.length===expectedBytes.length &&
                        actualBytes.every((value,index)=>value===expectedBytes[index])});
                  }
                  let repeatError='';
                  try{await notesOutput.writeFile(session,'1.png',png)}catch(e){repeatError=e.message}
                  return {checked,repeatError,afterProbe};
                }""", DESTINATION_ID)
                assert len(written["checked"]) == 3, written
                assert all(x["bytes"] == x["expected"] and x["bytes"] > 0 and x["exact"] for x in written["checked"]), written
                assert "already exists" in written["repeatError"], written

                # Fault injection uses an actual OPFS directory/file and
                # FileSystemWritableFileStream. The wrapper only forces an
                # interruption *after* a real partial close, so cleanup must
                # remove the nonempty artifact without touching page 1.
                rollback = worker.evaluate("""async id => {
                  const folder=await notesOutput.sessionDirectory(id,'native_fixture');
                  const fake={
                    getFileHandle:async(name,options)=>{
                      const file=await folder.getFileHandle(name,options);
                      if(name!=='2.png') return file;
                      return {
                        getFile:()=>file.getFile(),
                        createWritable:async()=>({
                          write:async()=>{
                            const writer=await file.createWritable();
                            await writer.write(new Uint8Array([9]));
                            await writer.close();
                            throw Error('Injected interruption after partial close');
                          },
                          abort:async()=>{}
                        })
                      };
                    },
                    removeEntry:name=>folder.removeEntry(name)
                  };
                  let error='';
                  try{await notesOutput.writeFile(fake,'2.png','data:image/png;base64,YWJj')}
                  catch(e){error=e.message}
                  const names=[];
                  for await(const [name] of folder.entries())names.push(name);
                  return {error,names:names.sort()};
                }""", DESTINATION_ID)
                assert "Injected interruption" in rollback["error"], rollback
                assert rollback["names"] == ["1.png", "notes.md", "notes.pdf"], rollback

                # With no capture running, switching to Downloads must be explicit.
                switched = popup.evaluate("""async id => chrome.runtime.sendMessage({
                    type:'SET_DESTINATION',expectedId:id,destination:null})""", DESTINATION_ID)
                assert switched == {"ok": True}, switched
                popup.reload()
                popup.wait_for_function("document.querySelector('#destinationLabel')?.textContent.includes('Chrome downloads')")

                # The prior output remains in the same origin even after
                # changing the default save destination.
                still_saved = worker.evaluate("""async id => {
                  const folder=await notesOutput.sessionDirectory(id,'native_fixture');
                  const result=[];
                  for await(const [name,handle] of folder.entries())result.push(name);
                  return result.sort();
                }""", DESTINATION_ID)
                assert still_saved == ["1.png", "notes.md", "notes.pdf"], still_saved

                # Open a genuine browser action-popup view in the test profile.
                popup.evaluate("""() => {
                  const button=document.createElement('button');
                  button.id='nativeActionTest';
                  button.addEventListener('click',()=>chrome.action.openPopup());
                  document.body.append(button);
                }""")
                popup.locator("#nativeActionTest").click()
                # Chrome extension CSP forbids Playwright's eval-based polling.
                popup.wait_for_timeout(700)
                action_view = popup.evaluate("""() => chrome.extension.getViews({type:'popup'})
                  .map(x=>({url:x.location.href,picker:typeof x.showDirectoryPicker,
                    loaded:x.document.readyState}))""")
                assert action_view and action_view[0]["picker"] == "function", action_view

                print("Native MV3 Edge extension / IndexedDB / OPFS output passed:", {
                    "extension_id": extension_id,
                    "selected_folder": created["name"],
                    "permission": persistent["permission"],
                    "files": written["checked"],
                    "partial_file_rollback": rollback,
                    "action_popup_view": action_view[0],
                    "after_switch_files": still_saved,
                })
            finally:
                context.close()

            # Restart the actual browser with the same isolated profile. OPFS
            # grants differ from OS directory-picker grants, but this proves
            # the real indexed directory handle and saved files persist beyond
            # one extension service-worker/browser process lifetime.
            restarted = pw.chromium.launch_persistent_context(
                profile,
                channel="msedge",
                headless=False,
                args=[
                    f"--disable-extensions-except={ROOT}",
                    f"--load-extension={ROOT}",
                    "--no-first-run",
                    "--no-default-browser-check",
                ],
            )
            try:
                worker2 = (restarted.service_workers or [restarted.wait_for_event("serviceworker", timeout=10000)])[0]
                recovered = worker2.evaluate("""async id => {
                  const handle=await notesOutput.lookup(id);
                  const folder=await notesOutput.sessionDirectory(id,'native_fixture');
                  const names=[];
                  for await(const [name] of folder.entries())names.push(name);
                  const selected=(await chrome.storage.local.get('captureDestination')).captureDestination;
                  return {native:handle instanceof FileSystemDirectoryHandle,
                    permission:await handle.queryPermission({mode:'readwrite'}),
                    selected:selected||null,files:names.sort()};
                }""", DESTINATION_ID)
                assert recovered == {
                    "native": True,
                    "permission": "granted",
                    "selected": None,
                    "files": ["1.png", "notes.md", "notes.pdf"],
                }, recovered
                print("Native OPFS handle and files persisted across Edge restart:", recovered)
            finally:
                restarted.close()


if __name__ == "__main__":
    run()
