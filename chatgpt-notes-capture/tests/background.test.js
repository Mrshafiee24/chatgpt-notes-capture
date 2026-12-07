const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {webcrypto} = require('node:crypto');
const code = fs.readFileSync(path.join(__dirname,'../background.js'),'utf8');
const settings = {scope:'last',width:1100,maxHeight:1400,startNumber:1,session:'test'};
test('background script does not register handlers outside an extension runtime',()=>{
  assert.doesNotThrow(()=>vm.runInNewContext(code,{chrome:{},importScripts:()=>{throw Error('Unexpected import');}}));
});
function fixture() {
  const tab = {id:1,windowId:2,url:'https://chatgpt.com/c/test'};
  const sender = {tab,frameId:0,documentId:'doc'};
  const storage = {};
  let state = 'complete', listener, focused = true, ack = {ok:true}, removed;
  let downloadCalls = 0,wrongSize=false,failDestinationStorage=false,directoryHook=async()=>{},sessionHook=async()=>{};
  let activated, focusChanged, alarmListener, startupListener, installedListener, captureHook=()=>{};
  const requests=[];
  const badges=[];
  const opened=[],shown=[],directFiles=new Map();
  const folderCalls={lookup:0,permission:0,session:0,probe:0,inject:0};
  let probeHook=async()=>{};
  const notesOutput={
    validSession:value=>/^[A-Za-z0-9_-]{1,80}$/.test(value),
    validFolderId:value=>/^[a-f0-9-]{36}$/i.test(value),
    async directory(){folderCalls.lookup++;await directoryHook();return {kind:'directory',name:'Test output'};},
    async requireWritePermission(handle){folderCalls.permission++;await sessionHook();return handle;},
    async sessionDirectory(id,session){folderCalls.session++;await sessionHook(id,session);return {id,session};},
    async verifyWritable(){folderCalls.probe++;await probeHook();},
    async writeFile(dir,name,dataUrl,beforeCommit=async()=>{}){
      if(directFiles.has(name)) throw new Error('Output file already exists');
      await beforeCommit();
      const value=dataUrl.split(',')[1];
      const bytes=Buffer.byteLength(dataUrl.startsWith('data:text/')?decodeURIComponent(value):value);
      await beforeCommit();
      directFiles.set(name,dataUrl);
      return {filename:name,fileSize:bytes};
    }
  };
  const event = () => ({addListener(){}});
  const chrome = {
    action:{async setBadgeText({text}){badges.push(text);}},
    runtime:{id:'ext',getURL:path=>`chrome-extension://ext/${path}`,onMessage:{addListener(fn){listener=fn;}},onStartup:{addListener(fn){startupListener=fn;}},onInstalled:{addListener(fn){installedListener=fn;}}},
    alarms:{async create(){},onAlarm:{addListener(fn){alarmListener=fn;}}},
    storage:{local:{async get(key){return {[key]:structuredClone(storage[key])};},async set(value){if(failDestinationStorage && Object.hasOwn(value,'captureDestination')) throw Error('Simulated Chrome storage error');Object.assign(storage,structuredClone(value));},async remove(key){if(failDestinationStorage && key==='captureDestination') throw Error('Simulated Chrome storage error');delete storage[key];}}},
    tabs:{async query(){return [tab];},async create(options){opened.push(options.url);return {id:2};},async sendMessage(){return ack;},async captureVisibleTab(){captureHook();return 'data:image/png;base64,YWJj';},onRemoved:{addListener(fn){removed=fn;}},onUpdated:event(),onActivated:{addListener(fn){activated=fn;}}},
    windows:{async get(){return {focused};},onFocusChanged:{addListener(fn){focusChanged=fn;}}},
    scripting:{async executeScript(){folderCalls.inject++;return [{documentId:'doc'}];}},
    downloads:{async download(options){requests.push(options);downloadCalls++;return 10;},async search(){
      const url=requests.at(-1)?.url||'';
      const payload=url.split(',')[1]||'';
      const bytes=url.includes(';base64,')?Buffer.from(payload,'base64').length:Buffer.byteLength(decodeURIComponent(payload));
      return [{id:10,state,exists:true,fileSize:wrongSize?bytes+1:bytes,error:'NETWORK_FAILED'}];
    },async show(id){shown.push(id);},async cancel(){}},
  };
  const boot=()=>vm.runInNewContext(code,{chrome,crypto:webcrypto,setTimeout,Date,console,
    notesOutput,TextEncoder,importScripts:()=>{}});
  boot();
  const call=(message,from={id:'ext'})=>new Promise(resolve=>listener(message,from,resolve));
  const status=()=>storage.captureStatus;
  const job=(type,extra={},from=sender)=>call({type,jobId:status().jobId,...extra},from);
  const save=()=>job('SAVE_PNG',{dataUrl:'data:image/png;base64,YWJj',filename:'ChatGPT_Notes/test/1.png'});
  return {call,status,directFiles,folderCalls,setProbeHook:fn=>probeHook=fn,history:()=>storage.captureHistory,configuredDestination:()=>storage.captureDestination,opened,shown,job,save,boot,sender,requests,badges,removed:()=>removed(1),startup:()=>startupListener(),installed:()=>installedListener(),alarm:()=>alarmListener({name:'notesCaptureStallCheck'}),age:ms=>{storage.captureStatus.updatedAt=new Date(Date.now()-ms).toISOString();},setState:v=>state=v,setFocus:v=>focused=v,setAck:v=>ack=v,setWrongSize:value=>wrongSize=value,downloadCalls:()=>downloadCalls,setCaptureHook:fn=>captureHook=fn,setDirectoryHook:fn=>directoryHook=fn,setSessionHook:fn=>sessionHook=fn,setFailDestinationStorage:v=>failDestinationStorage=v,switchAwayAndBack:()=>{activated({tabId:99,windowId:2});activated({tabId:1,windowId:2});},focusAwayAndBack:()=>{focusChanged(-1);focusChanged(2);}};
}
test('completed download is counted and survives worker restart',async()=>{
  const f=fixture();assert.equal((await f.call({type:'START',settings})).ok,true);
  f.boot();assert.equal((await f.save()).downloadId,10);assert.equal(f.status().count,1);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});assert.equal(f.status().phase,'Completed');
});
test('finished jobs appear in local history without storing conversation addresses',async()=>{
  const f=fixture();await f.call({type:'START',settings});await f.save();
  const id=f.status().jobId;
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});
  assert.equal(f.history().length,1);
  assert.equal(f.history()[0].phase,'Completed');
  assert.ok(!JSON.stringify(f.history()).includes('chatgpt.com'));
  assert.equal((await f.call({type:'SHOW_HISTORY_OUTPUT',jobId:id})).ok,true);
  assert.deepEqual(f.shown,[10]);
  assert.match((await f.call({type:'SHOW_HISTORY_OUTPUT',jobId:'absent'})).error,/unavailable/);
});
test('opening a chosen-folder session keeps its original destination',async()=>{
  const f=fixture();await f.call({type:'START',settings});await f.save();
  const previousFolder='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  f.status().destinationId=previousFolder;
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});
  assert.equal((await f.call({type:'SHOW_OUTPUT'})).ok,true);
  assert.equal((await f.call({type:'SHOW_HISTORY_OUTPUT',jobId:f.status().jobId})).ok,true);
  assert.equal(f.opened.length,2);
  for(const url of f.opened) {
    assert.match(url,/folder\.html\?session=test&destinationId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/);
  }
});
test('destination selection is atomic with capture start and rejects stale IDs',async()=>{
  const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const destination={id,name:'Test output'};
  assert.equal((await f.call({type:'SET_DESTINATION',expectedId:null,destination})).ok,true);
  assert.match((await f.call({type:'SET_DESTINATION',expectedId:null,destination:null})).error,/changed in another window/);
  assert.match((await f.call({type:'START',settings})).error,/Save destination changed/);
  assert.equal((await f.call({type:'START',settings:{...settings,destinationId:id}})).ok,true);
  assert.equal(f.status().destinationId,id);
  assert.match((await f.call({type:'SET_DESTINATION',expectedId:id,destination:null})).error,/active capture/);
  assert.equal(f.status().settings.destination,'chosen-folder');
  assert.match((await f.call({type:'CHOOSE_FOLDER'})).error,/Stale or unauthorized|Unsupported message type/);
});
test('trusted standalone popup controls work without granting privileges to content scripts',async()=>{
  const f=fixture();
  const popupUrl='chrome-extension://ext/popup.html';
  const popupSender={id:'ext',url:popupUrl,frameId:0,tab:{id:22,url:popupUrl}};
  assert.equal((await f.call({type:'GET_STATUS'},popupSender)).state?.phase,undefined);
  assert.equal((await f.call({type:'SET_DESTINATION',expectedId:null,destination:null},popupSender)).ok,true);
  const pageSender={id:'ext',url:'https://chatgpt.com/c/test',frameId:0,tab:{id:1,url:'https://chatgpt.com/c/test'}};
  assert.match((await f.call({type:'SET_DESTINATION',expectedId:null,destination:null},pageSender)).error,/Untrusted control request/);
  const forgedSender={...popupSender,tab:{id:22,url:'https://chatgpt.com/c/test'}};
  assert.match((await f.call({type:'GET_STATUS'},forgedSender)).error,/Untrusted control request/);
  const unrelatedExtensionPage={...popupSender,url:'chrome-extension://ext/converter.html',tab:{id:22,url:'chrome-extension://ext/converter.html'}};
  assert.match((await f.call({type:'GET_STATUS'},unrelatedExtensionPage)).error,/Untrusted control request/);
});
test('destination switching validates identity and does not change a selected folder on errors',async()=>{
  const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const destination={id,name:'Test output'};
  assert.match((await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id,name:'Other folder'}})).error,/identity mismatch/);
  assert.match((await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id:'bad',name:'Test output'}})).error,/Invalid save folder/);
  assert.equal((await f.call({type:'SET_DESTINATION',expectedId:null,destination})).ok,true);
  assert.match((await f.call({type:'SET_DESTINATION',expectedId:null,destination:null})).error,/changed in another window/);
  assert.equal((await f.call({type:'SET_DESTINATION',expectedId:id,destination:null})).ok,true);
  assert.equal((await f.call({type:'START',settings})).ok,true);
  assert.equal(f.status().destinationId,null);
});
test('a concurrent destination switch cannot overtake the reserved capture',async()=>{
  const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id,name:'Test output'}});
  let release,entered;
  const waiting=new Promise(resolve=>{release=resolve;});
  const reached=new Promise(resolve=>{entered=resolve;});
  f.setDirectoryHook(async()=>{entered();await waiting;});
  const beginning=f.call({type:'START',settings:{...settings,destinationId:id}});
  await reached;
  const switching=f.call({type:'SET_DESTINATION',expectedId:id,destination:null});
  release();
  assert.equal((await beginning).ok,true);
  assert.match((await switching).error,/active capture/);
  assert.equal(f.configuredDestination().id,id);
  assert.equal(f.status().destinationId,id);
});
test('failed Chrome storage updates and competing selections preserve an existing destination',async()=>{
  const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const choice={id,name:'Test output'};
  f.setFailDestinationStorage(true);
  assert.match((await f.call({type:'SET_DESTINATION',expectedId:null,destination:choice})).error,/Simulated Chrome storage error/);
  assert.equal(f.configuredDestination(),undefined);
  f.setFailDestinationStorage(false);
  const competing=await Promise.all([
    f.call({type:'SET_DESTINATION',expectedId:null,destination:choice}),
    f.call({type:'SET_DESTINATION',expectedId:null,destination:choice})
  ]);
  assert.equal(competing.filter(x=>x.ok).length,1);
  assert.equal(competing.filter(x=>x.error).length,1);
  f.setFailDestinationStorage(true);
  assert.match((await f.call({type:'SET_DESTINATION',expectedId:id,destination:null})).error,/Simulated Chrome storage error/);
  assert.equal(f.configuredDestination().id,id);
});
test('revoked write permission blocks capture without silently switching to downloads',async()=>{
  const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  assert.equal((await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id,name:'Test output'}})).ok,true);
  f.setDirectoryHook(async()=>{throw new Error('Folder permission was revoked');});
  assert.match((await f.call({type:'START',settings:{...settings,destinationId:id}})).error,/permission was revoked/);
  assert.equal(f.configuredDestination().id,id);
  assert.equal(f.status(),undefined);
  assert.equal(f.requests.length,0);
});
test('real write preflight must finish before capture injection; failed preflight never starts screenshots',async()=>{
  const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id,name:'Test output'}});
  f.setProbeHook(async()=>{assert.equal(f.folderCalls.inject,0);throw Error('Disk not writable');});
  assert.match((await f.call({type:'START',settings:{...settings,destinationId:id}})).error,/Disk not writable/);
  assert.equal(f.folderCalls.probe,1);
  assert.equal(f.folderCalls.inject,0);
  assert.equal(f.status().phase,'Failed');
  assert.equal(f.configuredDestination().id,id);
  assert.equal(f.requests.length,0);
});
test('cancellation during the write preflight prevents capture injection',async()=>{
  const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id,name:'Test output'}});
  let release,entered;
  const waiting=new Promise(resolve=>{release=resolve;});
  const reached=new Promise(resolve=>{entered=resolve;});
  f.setProbeHook(async()=>{entered();await waiting;});
  const beginning=f.call({type:'START',settings:{...settings,destinationId:id}});
  await reached;
  assert.equal((await f.call({type:'CANCEL'})).ok,true);
  release();
  assert.match((await beginning).error,/Cancelled/);
  assert.equal(f.folderCalls.inject,0);
  assert.equal(f.status().phase,'Cancelled');
  assert.equal(f.directFiles.size,0);
});
test('long PDF session reuses authorized root and session handles; worker restart restores once',async()=>{
  const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id,name:'Test output'}});
  await f.call({type:'START',settings:{...settings,format:'both',structured:'markdown',destinationId:id}});
  const before={...f.folderCalls};
  for(let n=1;n<=70;n++) {
    if(n===36) f.boot();
    assert.equal((await f.job('SAVE_PNG',{dataUrl:'data:image/png;base64,YWJj',filename:`ChatGPT_Notes/test/${n}.png`,height:350})).ok,true);
  }
  assert.equal((await f.job('SAVE_PDF',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',pageCount:70})).ok,true);
  assert.equal((await f.job('SAVE_MARKDOWN',{content:'## Notes',hasExternalAssets:false})).ok,true);
  assert.equal(f.folderCalls.lookup-before.lookup,1);
  assert.equal(f.folderCalls.session-before.session,1);
  assert.equal(f.folderCalls.probe,1);
  assert.equal(f.directFiles.size,72);
  assert.equal(f.requests.length,0);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:70}});
  assert.equal(f.status().phase,'Completed');
});
test('permission revoked after START and before page storage never commits a page or falls back to Downloads',async()=>{
  const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  assert.equal((await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id,name:'Test output'}})).ok,true);
  assert.equal((await f.call({type:'START',settings:{...settings,destinationId:id}})).ok,true);
  f.setSessionHook(async()=>{throw Error('Folder permission was revoked during capture');});
  assert.match((await f.save()).error,/permission was revoked/);
  assert.equal(f.status().count,0);
  assert.equal(f.status().files.length,0);
  assert.equal(f.directFiles.size,0);
  assert.equal(f.requests.length,0);
  assert.equal(f.configuredDestination().id,id);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});
  assert.equal(f.status().phase,'Failed');
});
test('changing destination is blocked in every active phase and preserves its selected ID',async()=>{
  for(const phase of ['Preparing','Capturing','Saving','Paused','Cancelling']){
    const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id,name:'Test output'}});
    assert.equal((await f.call({type:'START',settings:{...settings,destinationId:id}})).ok,true);
    f.status().phase=phase;
    assert.match((await f.call({type:'SET_DESTINATION',expectedId:id,destination:null})).error,/active capture/);
    assert.equal(f.configuredDestination().id,id,phase);
  }
});
test('a 70-page PDF survives revoked permission at the final save and a worker restart',async()=>{
  const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const denied=()=>Object.assign(new Error('Folder permission is missing'),{code:'FOLDER_PERMISSION_REQUIRED'});
  await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id,name:'Test output'}});
  assert.equal((await f.call({type:'START',settings:{...settings,format:'pdf',destinationId:id}})).ok,true);
  for(let n=1;n<=70;n++) assert.equal((await f.job('REGISTER_PAGE',{number:n,height:350})).ok,true);
  const payload={dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',pageCount:70};
  f.setSessionHook(async()=>{throw denied();});
  f.setDirectoryHook(async()=>{throw denied();});
  assert.equal((await f.job('SAVE_PDF',payload)).code,'FOLDER_PERMISSION_REQUIRED');
  assert.equal(f.status().phase,'Saving');
  assert.equal(f.status().folderAccessRequired,true);
  assert.equal(f.badges.at(-1),'!');
  assert.equal(f.status().count,70);
  assert.equal(f.status().pdfPending,false);
  assert.equal(f.status().pdfSaved,false);
  assert.equal(f.directFiles.size,0);
  assert.match((await f.call({type:'SET_DESTINATION',expectedId:id,destination:null})).error,/active capture/);
  f.boot();
  f.age(16*60*1000);
  assert.equal((await f.job('WAIT_FOLDER_ACCESS')).ready,false);
  assert.ok(Date.now()-Date.parse(f.status().updatedAt)<5000,'waiting job did not refresh its heartbeat');
  assert.equal(f.status().folderAccessRequired,true);
  assert.match((await f.job('WAIT_FOLDER_ACCESS',{}, {...f.sender,documentId:'other'})).error,/unauthorized/);
  f.setDirectoryHook(async()=>{});
  f.setSessionHook(async()=>{});
  assert.equal((await f.job('WAIT_FOLDER_ACCESS')).ready,true);
  assert.equal(f.badges.at(-1),'!','badge disappeared before the pending output was saved');
  assert.equal((await f.job('SAVE_PDF',payload)).ok,true);
  assert.equal(f.directFiles.get('notes.pdf'),payload.dataUrl);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:70}});
  assert.equal(f.status().phase,'Completed');
  assert.equal(f.status().count,70);
  assert.equal(f.status().folderAccessRequired,false);
  assert.equal(f.badges.at(-1),'');
  assert.equal(f.requests.length,0);
});
test('permission retry covers PNG, PDF volumes and Markdown without duplicate output; cancellation remains available',async()=>{
  const f=fixture(),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const denied=()=>Object.assign(new Error('Folder permission is missing'),{code:'FOLDER_PERMISSION_REQUIRED'});
  await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id,name:'Test output'}});
  await f.call({type:'START',settings:{...settings,format:'both',structured:'markdown',destinationId:id}});
  const operations=[
    ['SAVE_PNG',{dataUrl:'data:image/png;base64,YWJj',filename:'ChatGPT_Notes/test/1.png',height:350}],
    ['SAVE_PDF_PART',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',part:1,firstPage:1,lastPage:1,final:true}],
    ['SAVE_MARKDOWN',{content:'## Notes',hasExternalAssets:false}]
  ];
  for(const [type,payload] of operations) {
    f.setSessionHook(async()=>{throw denied();});
    assert.equal((await f.job(type,payload)).code,'FOLDER_PERMISSION_REQUIRED',type);
    assert.equal(f.status().folderAccessRequired,true);
    f.setSessionHook(async()=>{});
    assert.equal((await f.job('WAIT_FOLDER_ACCESS')).ready,true);
    assert.equal((await f.job(type,payload)).ok,true);
  }
  assert.deepEqual([...f.directFiles.keys()],['1.png','notes_part_001.pdf','notes.md']);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});
  assert.equal(f.status().phase,'Completed');
  assert.equal(f.requests.length,0);
  const g=fixture();
  await g.call({type:'SET_DESTINATION',expectedId:null,destination:{id,name:'Test output'}});
  await g.call({type:'START',settings:{...settings,destinationId:id}});
  g.setSessionHook(async()=>{throw denied();});
  assert.equal((await g.save()).code,'FOLDER_PERMISSION_REQUIRED');
  assert.equal((await g.call({type:'CANCEL'})).ok,true);
  assert.match((await g.job('WAIT_FOLDER_ACCESS')).error,/Cancelled/);
  await g.job('JOB_FINISHED',{result:{phase:'Cancelled'}});
  assert.equal(g.status().phase,'Cancelled');
  assert.equal(g.status().folderAccessRequired,false);
});
test('interrupted download is never counted or reported completed',async()=>{
  const f=fixture();await f.call({type:'START',settings});f.setState('interrupted');
  assert.match((await f.save()).error,/interrupted/);assert.equal(f.status().count,0);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});assert.equal(f.status().phase,'Failed');
});
test('completed download with fewer or extra bytes is rejected and never counted',async()=>{
  const f=fixture();await f.call({type:'START',settings});f.setWrongSize(true);
  assert.match((await f.save()).error,/byte count mismatch/);
  assert.equal(f.status().count,0);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});
  assert.equal(f.status().phase,'Failed');
});
test('concurrent starts allow only one job',async()=>{
  const f=fixture();const results=await Promise.all([f.call({type:'START',settings}),f.call({type:'START',settings})]);
  assert.equal(results.filter(r=>r.ok).length,1);assert.equal(results.filter(r=>r.error).length,1);
});
test('wrong document or filename cannot request a download',async()=>{
  const f=fixture();await f.call({type:'START',settings});
  assert.match((await f.job('CAPTURE_SCREEN',{}, {...f.sender,documentId:'other'})).error,/unauthorized/);
  assert.match((await f.job('SAVE_PNG',{dataUrl:'data:image/png;base64,YWJj',filename:'bad.png'})).error,/filename/);
  assert.equal(f.downloadCalls(),0);
});
test('background tab pauses and resumes without capturing or resetting numbering',async()=>{
  const f=fixture();await f.call({type:'START',settings});f.setFocus(false);
  assert.equal((await f.job('CAPTURE_SCREEN')).paused,true);assert.equal(f.status().phase,'Paused');
  assert.equal(f.status().nextNumber,1);assert.equal(f.downloadCalls(),0);
  assert.match((await f.call({type:'START',settings})).error,/already running/);
  f.setFocus(true);assert.equal((await f.job('WAIT_VISIBLE')).ready,true);
  assert.equal(f.status().phase,'Capturing');assert.equal((await f.job('CAPTURE_SCREEN')).dataUrl,'data:image/png;base64,YWJj');
});
test('paused job can be cancelled',async()=>{
  const f=fixture();await f.call({type:'START',settings});
  assert.equal((await f.job('WAIT_VISIBLE',{hidden:true})).paused,true);
  await f.call({type:'CANCEL'});assert.equal(f.status().phase,'Cancelling');
  assert.match((await f.job('WAIT_VISIBLE')).error,/Cancelled/);
  await f.job('JOB_FINISHED',{result:{phase:'Cancelled',count:0}});assert.equal(f.status().phase,'Cancelled');
});
test('watchdog resolves orphaned captures, but never fails an intentionally paused session',async()=>{
  const f=fixture();await f.call({type:'START',settings});
  f.age(16*60*1000);f.alarm();
  for(let i=0;i<30 && f.status().phase!=='Failed';i++) await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(f.status().phase,'Failed');
  assert.match(f.status().message,/stalled/);
  const g=fixture();await g.call({type:'START',settings});
  await g.job('WAIT_VISIBLE',{hidden:true});
  g.age(60*60*1000);g.alarm();
  await new Promise(resolve=>setTimeout(resolve,15));
  assert.equal(g.status().phase,'Paused');
});
test('Chrome startup or extension update finalizes active jobs in history',async()=>{
  for(const signal of ['startup','installed']) {
    const f=fixture();
    await f.call({type:'START',settings});
    await f.save();
    f[signal]();
    for(let i=0;i<30 && f.status().phase!=='Failed';i++) await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(f.status().phase,'Failed');
    for(let i=0;i<30 && !f.history()?.length;i++) await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(f.history()[0].phase,'Failed');
    assert.equal(f.history()[0].count,1);
    assert.match(f.status().message,/restarted|updated/);
  }
});
test('rapid tab or window switching discards in-flight screenshot and preserves saved numbering',async()=>{
  const f=fixture();await f.call({type:'START',settings});await f.save();
  for(const transition of [f.switchAwayAndBack,f.focusAwayAndBack]) {
    f.setCaptureHook(transition);
    const result=await f.job('CAPTURE_SCREEN');assert.equal(result.paused,true);assert.equal(result.dataUrl,undefined);
    assert.equal(f.status().phase,'Paused');assert.equal(f.status().count,1);assert.equal(f.status().nextNumber,2);
    f.setCaptureHook(()=>{});assert.equal((await f.job('WAIT_VISIBLE')).ready,true);
    assert.equal((await f.job('CAPTURE_SCREEN')).dataUrl,'data:image/png;base64,YWJj');
  }
});
test('cancellation prevents further screenshots and overrides completion',async()=>{
  const f=fixture();await f.call({type:'START',settings});await f.call({type:'CANCEL'});
  assert.equal(f.status().phase,'Cancelling');assert.match((await f.job('CAPTURE_SCREEN')).error,/Cancelled/);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:0}});assert.equal(f.status().phase,'Cancelled');
});
test('start acknowledgement failure sets failed state',async()=>{
  const f=fixture();f.setAck({error:'already running'});assert.match((await f.call({type:'START',settings})).error,/already running/);assert.equal(f.status().phase,'Failed');
});
test('selected pages are numbered consecutively and manifest excludes private identifiers',async()=>{
  const f=fixture();await f.call({type:'START',settings});
  await f.job('SET_STATUS',{status:{phase:'Capturing',totalReplies:1,loadedReplies:3}});
  for(const [number,page] of [[1,2],[2,4]]) {
    const r=await f.job('SAVE_PNG',{dataUrl:'data:image/png;base64,YWJj',filename:`ChatGPT_Notes/test/${number}.png`,height:900,reply:1,page});assert.equal(r.ok,true);
  }
  await f.job('SET_STATUS',{status:{phase:'Capturing',completedReplies:1}});
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:2}});
  assert.equal(f.status().phase,'Completed');
  await f.call({type:'EXPORT_MANIFEST'});
  const manifest=JSON.parse(decodeURIComponent(f.requests.at(-1).url.split(',')[1]));
  assert.deepEqual(manifest.files.map(x=>[x.number,x.page]),[[1,2],[2,4]]);
  assert.equal(manifest.imageCount,2);assert.equal(manifest.coverage.fullConversationVerified,false);
  assert.ok(!JSON.stringify(manifest).includes('chatgpt.com'));assert.ok(!('downloadId' in manifest.files[0]));
});
test('progress tracks pages within a long reply without false completion',async()=>{
  const f=fixture();await f.call({type:'START',settings});
  await f.job('SET_STATUS',{status:{phase:'Capturing',totalReplies:2,loadedReplies:2,currentReplyPages:5,currentReplyDone:0}});
  await f.job('SET_STATUS',{status:{phase:'Saving',currentReplyPages:5,currentReplyDone:3}});
  assert.equal(f.status().completedReplies,0);
  assert.equal(f.status().currentReplyDone,3);
  assert.equal(f.status().currentReplyPages,5);
  await f.job('SET_STATUS',{status:{phase:'Capturing',completedReplies:1,currentReplyPages:0,currentReplyDone:0}});
  assert.equal(f.status().completedReplies,1);
});
test('invalid numbering and padding are rejected',async()=>{
  const f=fixture();assert.match((await f.call({type:'START',settings:{...settings,startNumber:2}})).error,/start at 1/);
  assert.match((await f.call({type:'START',settings:{...settings,padding:99}})).error,/padding/);
});
test('capture range bounds are validated before starting',async()=>{
  const f=fixture();
  assert.match((await f.call({type:'START',settings:{...settings,scope:'range',rangeStart:3,rangeEnd:2}})).error,/Invalid capture settings/);
  assert.equal((await f.call({type:'START',settings:{...settings,scope:'range',rangeStart:1,rangeEnd:2}})).ok,true);
  assert.equal(f.status().settings.rangeStart,1);
  assert.equal(f.status().settings.rangeEnd,2);
});
test('PDF-only capture registers ordered pages and saves one PDF before completion',async()=>{
  const f=fixture();
  await f.call({type:'START',settings:{...settings,format:'pdf'}});
  assert.match((await f.save()).error,/disabled/);
  assert.equal((await f.job('REGISTER_PAGE',{number:1,height:1200,reply:1,page:2})).ok,true);
  assert.equal((await f.job('REGISTER_PAGE',{number:1,height:900})).error.includes('Invalid'),true);
  assert.equal((await f.job('REGISTER_PAGE',{number:2,height:1100,reply:1,page:4})).ok,true);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:2}});
  assert.equal(f.status().phase,'Failed');
  const g=fixture();
  await g.call({type:'START',settings:{...settings,format:'pdf'}});
  await g.job('REGISTER_PAGE',{number:1,height:1200,reply:1,page:2});
  await g.job('REGISTER_PAGE',{number:2,height:900,reply:1,page:4});
  assert.match((await g.job('SAVE_PDF',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',pageCount:1})).error,/mismatch/);
  assert.equal((await g.job('SAVE_PDF',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',pageCount:2})).ok,true);
  await g.job('JOB_FINISHED',{result:{phase:'Completed',count:2}});
  assert.equal(g.status().phase,'Completed');
  assert.equal(g.status().files.length,0);
  assert.equal(g.status().pages.length,2);
  assert.equal(g.status().pdfSaved,true);
  assert.match(g.requests[0].filename,/notes\.pdf$/);
});

test('combined output requires PDF in addition to saved PNGs',async()=>{
  const f=fixture();await f.call({type:'START',settings:{...settings,format:'both'}});
  await f.save();
  assert.equal(f.status().count,1);
  assert.equal(f.status().files.length,1);
  await f.job('SAVE_PDF',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',pageCount:1});
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});
  assert.equal(f.status().phase,'Completed');
  assert.equal(f.status().pdfSaved,true);
  assert.equal(f.requests.length,2);
});
test('PDF overflow splits into ordered, durably saved volumes with correct manifest',async()=>{
  const f=fixture();await f.call({type:'START',settings:{...settings,format:'both'}});
  for(let n=1;n<=4;n++) {
    assert.equal((await f.job('SAVE_PNG',{dataUrl:'data:image/png;base64,YWJj',filename:`ChatGPT_Notes/test/${n}.png`,height:400})).ok,true);
    if(n===2) {
      assert.equal((await f.job('SAVE_PDF_PART',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',part:1,firstPage:1,lastPage:2,final:false})).ok,true);
      assert.equal(f.status().pdfSaved,false);
    }
  }
  assert.match((await f.job('SAVE_PDF_PART',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',part:2,firstPage:4,lastPage:4,final:true})).error,/mismatch/);
  assert.match((await f.job('SAVE_PDF',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',pageCount:4})).error,/no longer available/);
  assert.equal((await f.job('SAVE_PDF_PART',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',part:2,firstPage:3,lastPage:4,final:true})).ok,true);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:4}});
  assert.equal(f.status().phase,'Completed');
  assert.equal(f.status().pdfParts.length,2);
  assert.deepEqual(f.status().pdfParts.map(x=>[x.firstPage,x.lastPage]),[[1,2],[3,4]]);
  assert.match(f.requests.at(-1).filename,/notes_part_002\.pdf$/);
  await f.call({type:'EXPORT_MANIFEST'});
  const manifest=JSON.parse(decodeURIComponent(f.requests.at(-1).url.split(',')[1]));
  assert.equal(manifest.schemaVersion,4);
  assert.deepEqual(manifest.pdfParts.map(x=>[x.firstPage,x.lastPage]),[[1,2],[3,4]]);
  assert.ok(!('downloadId' in manifest.pdfParts[0]));
});

test('incomplete PDF volumes can never be reported Completed',async()=>{
  const f=fixture();await f.call({type:'START',settings:{...settings,format:'pdf'}});
  for(let n=1;n<=3;n++) await f.job('REGISTER_PAGE',{number:n,height:350});
  await f.job('SAVE_PDF_PART',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',part:1,firstPage:1,lastPage:2,final:false});
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:3}});
  assert.equal(f.status().phase,'Failed');
  assert.equal(f.status().pdfParts.length,1);
  assert.equal(f.status().pdfSaved,false);
});

test('chosen-folder writes retain multiple PDF volumes and reject collisions',async()=>{
  const f=fixture();await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Test output'}});await f.call({type:'START',settings:{...settings,format:'pdf',destinationId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'}});
  for(let n=1;n<=3;n++)await f.job('REGISTER_PAGE',{number:n,height:350});
  assert.equal((await f.job('SAVE_PDF_PART',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',part:1,firstPage:1,lastPage:2,final:false})).ok,true);
  assert.equal((await f.job('SAVE_PDF_PART',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',part:2,firstPage:3,lastPage:3,final:true})).ok,true);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:3}});
  assert.equal(f.status().phase,'Completed');
  assert.deepEqual([...f.directFiles.keys()],['notes_part_001.pdf','notes_part_002.pdf']);
});
test('Markdown is optional, persisted and required for completed jobs when selected',async()=>{
  const f=fixture();
  await f.call({type:'START',settings:{...settings,structured:'markdown'}});
  await f.save();
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});
  assert.equal(f.status().phase,'Failed');

  const g=fixture();
  await g.call({type:'START',settings:{...settings,structured:'markdown'}});
  await g.save();
  const content='## مقدمه — Deep Learning\n\n$\\nabla_\\theta J$\n';
  assert.equal((await g.job('SAVE_MARKDOWN',{content,hasExternalAssets:false})).ok,true);
  assert.equal(g.requests.length,2);
  assert.match(g.requests[1].filename,/notes\.md$/);
  await g.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});
  assert.equal(g.status().phase,'Completed');
  assert.equal(g.status().mdSaved,true);
  await g.call({type:'EXPORT_MANIFEST'});
  const manifest=JSON.parse(decodeURIComponent(g.requests.at(-1).url.split(',')[1]));
  assert.equal(manifest.schemaVersion,4);
  assert.equal(manifest.markdown.filename,'notes.md');
  assert.equal(manifest.markdown.hasExternalAssets,false);
  assert.ok(!JSON.stringify(manifest).includes('Deep Learning'));
});

test('chosen-folder destination saves Markdown and PDF with completion metadata',async()=>{
  const f=fixture();
  const destinationId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id:destinationId,name:'Test output'}});
  const result=await f.call({type:'START',settings:{...settings,format:'both',structured:'markdown',destinationId}});
  assert.equal(result.ok,true,result.error);
  await f.job('SAVE_PNG',{dataUrl:'data:image/png;base64,YWJj',filename:'ChatGPT_Notes/test/1.png',height:500});
  await f.job('SAVE_MARKDOWN',{content:'## فارسی و Speech AI\n',hasExternalAssets:false});
  await f.job('SAVE_PDF',{dataUrl:'data:application/pdf;base64,JVBERi0xLjQ=',pageCount:1});
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});
  assert.equal(f.status().phase,'Completed');
  assert.deepEqual([...f.directFiles.keys()],['1.png','notes.md','notes.pdf']);
  assert.equal(f.status().files[0].filename,'1.png');
  assert.equal(f.status().markdown.filename,'notes.md');
  assert.equal(f.status().pdf.filename,'notes.pdf');
  assert.equal(f.requests.length,0);
});

test('failed direct Markdown write cannot be mistaken for completed export',async()=>{
  const f=fixture();await f.call({type:'SET_DESTINATION',expectedId:null,destination:{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Test output'}});await f.call({type:'START',settings:{...settings,structured:'markdown',destinationId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'}});
  await f.job('SAVE_PNG',{dataUrl:'data:image/png;base64,YWJj',filename:'ChatGPT_Notes/test/1.png',height:300});
  await f.job('SAVE_MARKDOWN',{content:'## Safe',hasExternalAssets:false});
  assert.match((await f.job('SAVE_MARKDOWN',{content:'## Duplicate',hasExternalAssets:false})).error,/no longer available/);
  assert.equal(f.status().mdSaved,true);
});
