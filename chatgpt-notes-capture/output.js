"use strict";

// Directory handles remain local to the extension origin. Never store file paths
// or conversation data in the handle database.
globalThis.notesOutput = (() => {
  const validSession = name => typeof name === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(name);
  const validFolderId = id => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id);
  const validName = name => /^(?:[1-9][0-9]*\.png|notes\.(?:pdf|md)|notes_part_[0-9]{3}\.pdf|capture_manifest(?:_[1-9][0-9]*)?\.json)$/.test(name);
  function database() {
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('notesCaptureOutput',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('directories');
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  }
  async function access(mode,operation) {
    const db=await database();
    try {return await new Promise((resolve,reject)=>{
      const tx=db.transaction('directories',mode);
      const request=operation(tx.objectStore('directories'));
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error||new Error('Directory storage transaction aborted'));
      tx.onerror=()=>reject(tx.error||request.error);
    });} finally {db.close();}
  }
  async function remember(id,handle) {
    if(!validFolderId(id)||handle?.kind!=='directory') throw new Error('Invalid directory handle');
    await access('readwrite',store=>store.put(handle,id));
  }
  async function requireWritePermission(handle) {
    if(await handle.queryPermission({mode:'readwrite'})!=='granted') {
      const error=new Error('Folder permission is missing. Open the extension and allow folder access again.');
      error.code='FOLDER_PERMISSION_REQUIRED';
      throw error;
    }
    return handle;
  }
  async function directory(id) {
    if(!validFolderId(id)) throw new Error('Invalid destination. Choose a folder again.');
    const handle=await access('readonly',store=>store.get(id));
    if(!handle) throw new Error('Saved folder reference is missing. Choose the folder again.');
    return requireWritePermission(handle);
  }
  async function lookup(id) {
    if(!validFolderId(id)) return null;
    return access('readonly',store=>store.get(id));
  }
  async function sessionDirectory(id,session,create=false,rootHandle=null) {
    if(!validSession(session)) throw new Error('Invalid output session');
    const root=rootHandle?await requireWritePermission(rootHandle):await directory(id);
    if(create) {
      try {await root.getDirectoryHandle(session);throw new Error('Output session already exists; start a new capture');}
      catch(error) {if(error.name!=='NotFoundError') throw error;}
    }
    return root.getDirectoryHandle(session,{create});
  }
  // Verify an actual write before taking any screenshots. The fresh session
  // directory belongs to this job; the randomly named probe is never output.
  async function verifyWritable(dir) {
    const name='.notes-capture-write-check-'+crypto.randomUUID();
    let file,writer;
    try {
      try {await dir.getFileHandle(name);throw new Error('Folder write-check filename already exists');}
      catch(error) {if(error.name!=='NotFoundError') throw error;}
      file=await dir.getFileHandle(name,{create:true});
      writer=await file.createWritable();
      await writer.write(new Uint8Array([0x4e,0x43]));
      await writer.close();
      writer=null;
      if((await file.getFile()).size!==2) throw new Error('Folder write check returned an unexpected file size');
    } finally {
      if(writer) await writer.abort().catch(()=>{});
      if(file) {
        try {await dir.removeEntry(name);}
        catch(error) {
          if(error.name!=='NotFoundError') throw new Error(`Folder write check could not remove ${name}: ${error.message}. Remove this test file manually before retrying.`);
        }
      }
    }
  }
  function bytesFromDataUrl(url) {
    if(typeof url!=='string') throw new Error('Invalid file data');
    const comma=url.indexOf(',');
    if(comma<0) throw new Error('Invalid data URL');
    const header=url.slice(0,comma),data=url.slice(comma+1);
    if(header==='data:image/png;base64') return Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    if(header==='data:application/pdf;base64') return Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    if(header==='data:text/markdown;charset=utf-8') return new TextEncoder().encode(decodeURIComponent(data));
    if(header==='data:application/json;charset=utf-8') return new TextEncoder().encode(decodeURIComponent(data));
    throw new Error('Unsupported output format');
  }
  async function writeFile(dir,name,dataUrl,beforeCommit=async()=>{}) {
    if(!validName(name)) throw new Error('Invalid output filename');
    // Fresh session directories prevent normal collisions; never overwrite an
    // existing file, including manually added files in the chosen directory.
    try {await dir.getFileHandle(name);throw new Error(`Output file already exists: ${name}`);}
    catch(error) {if(error.name!=='NotFoundError') throw error;}
    const bytes=bytesFromDataUrl(dataUrl);
    if(!bytes.length) throw new Error('Empty output file');
    await beforeCommit();
    const file=await dir.getFileHandle(name,{create:true});
    let writer;
    try {
      writer=await file.createWritable();
      await writer.write(bytes);
      await beforeCommit();
      await writer.close();
      writer=null;
      const saved=await file.getFile();
      if(saved.size!==bytes.length) throw new Error('Saved file size mismatch');
      return {filename:name,fileSize:saved.size};
    } catch(error) {
      if(writer) await writer.abort().catch(()=>{});
      // This call created the file after confirming it did not exist. Remove
      // failed or mismatched output even if a writer partially committed data:
      // a nonempty truncated PNG/PDF must not be left as a recoverable page.
      // Previously completed, unrelated files are never touched.
      try {await dir.removeEntry(name);}
      catch(cleanupError) {
        if(cleanupError.name!=='NotFoundError') {
          throw new Error(`Saving ${name} failed: ${error.message||error}. The incomplete file could not be removed (${cleanupError.message||cleanupError}). Remove it manually before retrying.`,{cause:error});
        }
      }
      throw error;
    }
  }
  return {validSession,validFolderId,remember,lookup,directory,requireWritePermission,sessionDirectory,verifyWritable,bytesFromDataUrl,writeFile};
})();
