"use strict";

// Self-contained, pixel-faithful visual HTML: only verified PNG bytes are
// embedded. Never copy untrusted ChatGPT markup, CSS, JS or external URLs.
globalThis.notesOfflineHtml = (() => {
  const MAX_PNG_BYTES = 64 * 1024 * 1024;
  const header = `<!doctype html>\n<html lang="fa"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; script-src 'none'"><title>Academic Notes — Offline Visual Archive</title><style>html{background:#e5e9ef;color:#17233a;font:16px system-ui}body{max-width:1000px;margin:0 auto;padding:24px}h1{font-size:20px;text-align:center}p{text-align:center}.page{margin:22px auto;background:#fff;box-shadow:0 2px 14px #0002}.page img{display:block;width:100%;height:auto}figcaption{text-align:center;padding:8px;color:#52637b;font-size:12px}@media print{html{background:#fff}body{padding:0;max-width:none}h1,p,figcaption{display:none}.page{box-shadow:none;margin:0;break-after:page;page-break-after:always}.page:last-child{break-after:auto;page-break-after:auto}.page img{width:100%;height:auto}}</style></head><body><h1>Academic Notes</h1><p>Offline visual archive · image-only, not searchable or selectable</p>\n`;
  async function create(files,update=()=>{}) {
    if(!Array.isArray(files)||!files.length) throw new Error('Select at least one PNG page');
    const pieces=[header];
    let total=0;
    for(let index=0;index<files.length;index++) {
      const file=files[index];
      if(file.name.toLowerCase()!==`${index+1}.png` || file.type!=='image/png') throw new Error('PNG pages must be in consecutive numeric order');
      total+=file.size;
      if(total>MAX_PNG_BYTES) throw new Error('Offline HTML exceeds the 64 MiB image safety limit. Export smaller sessions.');
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(bytes.length<24 || bytes.some((value,j)=>j<8 && value!==[137,80,78,71,13,10,26,10][j]) ||
        String.fromCharCode(...bytes.slice(12,16))!=='IHDR') throw new Error(`Invalid PNG content in ${file.name}`);
      // Check the whole image through Chrome's PNG decoder, not just its
      // signature: a truncated but recognizable PNG is not a valid archive.
      let bitmap;
      try {
        bitmap=await createImageBitmap(file);
        if(bitmap.width<1 || bitmap.height<1 || bitmap.width>4400 || bitmap.height>10128 || bitmap.width*bitmap.height>12_000_000) {
          throw new Error(`Unsupported PNG dimensions in ${file.name}`);
        }
      } catch(error) {
        throw new Error(`PNG image ${file.name} is corrupt or unsupported: ${error.message}`);
      } finally {bitmap?.close();}
      const chunks=[];
      for(let offset=0;offset<bytes.length;offset+=12288) chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset,offset+12288))));
      const base64=chunks.join('');
      pieces.push(`<figure class="page"><img loading="eager" decoding="sync" alt="Page ${index+1}" src="data:image/png;base64,${base64}"><figcaption>Page ${index+1} of ${files.length}</figcaption></figure>\n`);
      await update(index+1,files.length);
    }
    pieces.push('</body></html>');
    return new Blob(pieces,{type:'text/html;charset=utf-8'});
  }
  return {create,MAX_PNG_BYTES};
})();
