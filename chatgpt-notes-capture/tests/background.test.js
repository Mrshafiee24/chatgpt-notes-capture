const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {webcrypto} = require('node:crypto');
const code = fs.readFileSync(path.join(__dirname,'../background.js'),'utf8');
const settings = {scope:'last',width:1100,maxHeight:1400,startNumber:1,session:'test'};
function fixture() {
  const tab = {id:1,windowId:2,url:'https://chatgpt.com/c/test'};
  const sender = {tab,frameId:0,documentId:'doc'};
  const storage = {};
  let state = 'complete', listener, focused = true, ack = {ok:true}, removed;
  let downloadCalls = 0;
  const event = () => ({addListener(){}});
  const chrome = {
    runtime:{id:'ext',onMessage:{addListener(fn){listener=fn;}},onStartup:event(),onInstalled:event()},
    storage:{local:{async get(key){return {[key]:structuredClone(storage[key])};},async set(value){Object.assign(storage,structuredClone(value));}}},
    tabs:{async query(){return [tab];},async sendMessage(){return ack;},async captureVisibleTab(){return 'data:image/png;base64,abc';},onRemoved:{addListener(fn){removed=fn;}},onUpdated:event()},
    windows:{async get(){return {focused};}},
    scripting:{async executeScript(){return [{documentId:'doc'}];}},
    downloads:{async download(){downloadCalls++;return 10;},async search(){return [{id:10,state,exists:true,fileSize:120,error:'NETWORK_FAILED'}];},async cancel(){}},
  };
  const boot=()=>vm.runInNewContext(code,{chrome,crypto:webcrypto,setTimeout,Date,console});
  boot();
  const call=(message,from={id:'ext'})=>new Promise(resolve=>listener(message,from,resolve));
  const status=()=>storage.captureStatus;
  const job=(type,extra={},from=sender)=>call({type,jobId:status().jobId,...extra},from);
  const save=()=>job('SAVE_PNG',{dataUrl:'data:image/png;base64,abc',filename:'ChatGPT_Notes/test/1.png'});
  return {call,status,job,save,boot,sender,removed:()=>removed(1),setState:v=>state=v,setFocus:v=>focused=v,setAck:v=>ack=v,downloadCalls:()=>downloadCalls};
}
test('completed download is counted and survives worker restart',async()=>{
  const f=fixture();assert.equal((await f.call({type:'START',settings})).ok,true);
  f.boot();assert.equal((await f.save()).downloadId,10);assert.equal(f.status().count,1);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});assert.equal(f.status().phase,'Completed');
});
test('interrupted download is never counted or reported completed',async()=>{
  const f=fixture();await f.call({type:'START',settings});f.setState('interrupted');
  assert.match((await f.save()).error,/interrupted/);assert.equal(f.status().count,0);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:1}});assert.equal(f.status().phase,'Failed');
});
test('concurrent starts allow only one job',async()=>{
  const f=fixture();const results=await Promise.all([f.call({type:'START',settings}),f.call({type:'START',settings})]);
  assert.equal(results.filter(r=>r.ok).length,1);assert.equal(results.filter(r=>r.error).length,1);
});
test('wrong document or filename cannot request a download',async()=>{
  const f=fixture();await f.call({type:'START',settings});
  assert.match((await f.job('CAPTURE_SCREEN',{}, {...f.sender,documentId:'other'})).error,/unauthorized/);
  assert.match((await f.job('SAVE_PNG',{dataUrl:'data:image/png;base64,abc',filename:'bad.png'})).error,/filename/);
  assert.equal(f.downloadCalls(),0);
});
test('background tab is rejected',async()=>{
  const f=fixture();await f.call({type:'START',settings});f.setFocus(false);
  assert.match((await f.job('CAPTURE_SCREEN')).error,/focused/);
});
test('cancellation prevents further screenshots and overrides completion',async()=>{
  const f=fixture();await f.call({type:'START',settings});await f.call({type:'CANCEL'});
  assert.equal(f.status().phase,'Cancelling');assert.match((await f.job('CAPTURE_SCREEN')).error,/Cancelled/);
  await f.job('JOB_FINISHED',{result:{phase:'Completed',count:0}});assert.equal(f.status().phase,'Cancelled');
});
test('start acknowledgement failure sets failed state',async()=>{
  const f=fixture();f.setAck({error:'already running'});assert.match((await f.call({type:'START',settings})).error,/already running/);assert.equal(f.status().phase,'Failed');
});
