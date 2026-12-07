const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const context={atob,TextEncoder};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../output.js'),'utf8'),context);
const api=context.notesOutput;
function fixture(){
  const files=new Map();
  const missing=()=>Object.assign(new Error('Missing'),{name:'NotFoundError'});
  const dir={async getFileHandle(name,options){
    if(!files.has(name)){if(!options?.create)throw missing();files.set(name,new Uint8Array());}
    return {async createWritable(){let pending;return {async write(data){pending=data;},async close(){files.set(name,pending);},async abort(){}};},async getFile(){return {size:files.get(name).length};}};
  },async removeEntry(name){files.delete(name);}};
  return {dir,files};
}
test('direct output saves bytes and rejects existing filename',async()=>{
  const {dir,files}=fixture();const result=await api.writeFile(dir,'1.png','data:image/png;base64,YWJj');
  assert.equal(result.fileSize,3);assert.equal(result.filename,'1.png');
  await assert.rejects(api.writeFile(dir,'1.png','data:image/png;base64,ZGVm'),/already exists/);
  assert.equal(Buffer.from(files.get('1.png')).toString(),'abc');
});
test('direct output rejects traversal and removes empty cancelled file',async()=>{
  const {dir,files}=fixture();await assert.rejects(api.writeFile(dir,'../1.png','data:image/png;base64,YWJj'),/filename/);
  let count=0;await assert.rejects(api.writeFile(dir,'2.png','data:image/png;base64,YWJj',async()=>{if(++count===2)throw Error('Cancelled');}),/Cancelled/);
  assert.equal(files.size,0);
});
test('manifest encoding preserves Unicode',()=>{
  const value=JSON.stringify({name:'جزوه'});assert.equal(Buffer.from(api.bytesFromDataUrl('data:application/json;charset=utf-8,'+encodeURIComponent(value))).toString(),value);
});
test('direct output saves PDF bytes without overwriting existing files',async()=>{
  const {dir,files}=fixture();
  const bytes='data:application/pdf;base64,'+Buffer.from('%PDF-1.4\n%%EOF').toString('base64');
  const result=await api.writeFile(dir,'notes.pdf',bytes);
  assert.equal(result.fileSize,Buffer.from('%PDF-1.4\n%%EOF').length);
  assert.equal(Buffer.from(files.get('notes.pdf')).toString(),'%PDF-1.4\n%%EOF');
  await assert.rejects(api.writeFile(dir,'notes.pdf',bytes),/already exists/);
  await assert.rejects(api.writeFile(dir,'../notes.pdf',bytes),/filename/);
});
test('direct Markdown writes retain mixed Persian/English UTF-8 bytes and reject traversal',async()=>{
  const {dir,files}=fixture();
  const note='## Speech AI — تشخیص گفتار\n\n$\\nabla_\\theta J$\n';
  const dataUrl='data:text/markdown;charset=utf-8,'+encodeURIComponent(note);
  const saved=await api.writeFile(dir,'notes.md',dataUrl);
  assert.equal(saved.fileSize,Buffer.byteLength(note));
  assert.equal(Buffer.from(files.get('notes.md')).toString('utf8'),note);
  await assert.rejects(api.writeFile(dir,'notes.md',dataUrl),/already exists/);
  await assert.rejects(api.writeFile(dir,'../notes.md',dataUrl),/filename/);
});
