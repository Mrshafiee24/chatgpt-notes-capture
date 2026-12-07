const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const context={atob,TextEncoder,crypto:require('node:crypto').webcrypto};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../output.js'),'utf8'),context);
const api=context.notesOutput;
test('directory distinguishes a renewable write grant from a missing saved handle',async()=>{
  const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  let permission='prompt',handle={kind:'directory',async queryPermission(){return permission;}};
  const db={
    transaction(){
      const tx={objectStore(){return {get(){const request={result:handle};queueMicrotask(()=>tx.oncomplete());return request;}};}};
      return tx;
    },close(){}
  };
  context.indexedDB={open(){const request={result:db};queueMicrotask(()=>request.onsuccess());return request;}};
  try {
    for(const value of ['prompt','denied']) {
      permission=value;
      await assert.rejects(api.directory(id),error=>error.code==='FOLDER_PERMISSION_REQUIRED');
    }
    permission='granted';
    assert.equal(await api.directory(id),handle);
    handle=null;
    await assert.rejects(api.directory(id),error=>!error.code && /reference is missing/.test(error.message));
  } finally {delete context.indexedDB;}
});
function fixture(){
  const files=new Map();
  const missing=()=>Object.assign(new Error('Missing'),{name:'NotFoundError'});
  const dir={async getFileHandle(name,options){
    if(!files.has(name)){if(!options?.create)throw missing();files.set(name,new Uint8Array());}
    return {async createWritable(){let pending;return {async write(data){pending=data;},async close(){files.set(name,pending);},async abort(){}};},async getFile(){return {size:files.get(name).length};}};
  },async removeEntry(name){files.delete(name);}};
  return {dir,files};
}
test('preflight performs actual two-byte write and removes its probe without touching other files',async()=>{
  const {dir,files}=fixture();
  files.set('1.png',new Uint8Array([9]));
  await api.verifyWritable(dir);
  assert.deepEqual([...files.keys()],['1.png']);
  const original=dir.getFileHandle;
  dir.getFileHandle=async(name,options)=>{
    const handle=await original(name,options);
    return {...handle,async createWritable(){throw Object.assign(Error('Write denied'),{name:'NotAllowedError'});}};
  };
  await assert.rejects(api.verifyWritable(dir),/Write denied/);
  assert.deepEqual([...files.keys()],['1.png']);
});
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
test('a failed or size-mismatched write removes only its own incomplete output',async()=>{
  const {dir,files}=fixture();
  files.set('1.png',new Uint8Array([9,8,7]));
  const original=dir.getFileHandle;
  dir.getFileHandle=async(name,options)=>{
    const handle=await original(name,options);
    if(name==='2.png') return {
      ...handle,
      async createWritable(){return {
        async write(){files.set(name,new Uint8Array([1]));throw Error('Disk write interrupted');},
        async abort(){throw Error('Cannot abort after interrupted write');}
      };}
    };
    if(name==='3.png') return {
      ...handle,
      async createWritable(){return {
        async write(){},
        async close(){files.set(name,new Uint8Array([1]));},
        async abort(){}
      };}
    };
    return handle;
  };
  await assert.rejects(api.writeFile(dir,'2.png','data:image/png;base64,YWJj'),/Disk write interrupted/);
  await assert.rejects(api.writeFile(dir,'3.png','data:image/png;base64,YWJj'),/size mismatch/);
  assert.deepEqual([...files.keys()],['1.png']);
  assert.deepEqual([...files.get('1.png')],[9,8,7]);
});
test('failed cleanup reports the remaining incomplete file without claiming success',async()=>{
  const {dir,files}=fixture();
  files.set('1.png',new Uint8Array([5,4,3]));
  const original=dir.getFileHandle;
  dir.getFileHandle=async(name,options)=>{
    const handle=await original(name,options);
    if(name!=='2.png') return handle;
    return {...handle,async createWritable(){return {
      async write(){files.set(name,new Uint8Array([1]));throw Error('Disk full');},
      async abort(){}
    };}};
  };
  dir.removeEntry=async()=>{throw Error('Write permission revoked');};
  await assert.rejects(api.writeFile(dir,'2.png','data:image/png;base64,YWJj'),error=>{
    assert.match(error.message,/Disk full/);
    assert.match(error.message,/incomplete file could not be removed/);
    assert.match(error.message,/Write permission revoked/);
    assert.match(error.message,/Remove it manually before retrying/);
    return true;
  });
  assert.deepEqual([...files.get('1.png')],[5,4,3]);
  assert.deepEqual([...files.get('2.png')],[1]);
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
