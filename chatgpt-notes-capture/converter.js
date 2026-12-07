"use strict";
(() => {
  const $=id=>document.getElementById(id);
  let downloadUrl=null;
  const update=(state,detail)=>{$('builderState').textContent=state;$('builderMessage').textContent=detail;};
  const clearDownload=()=>{
    $('downloadPdf').hidden=true;
    $('downloadPdf').removeAttribute('href');
    if(downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl=null;
  };
  $('pngFiles').addEventListener('change',clearDownload);
  $('layout').addEventListener('change',clearDownload);
  $('buildPdf').addEventListener('click',async()=>{
    clearDownload();
    const files=[...$('pngFiles').files];
    const numbered=files.map(file=>({file,match:/^([1-9]\d*)\.png$/i.exec(file.name)}));
    if(!files.length || numbered.some(entry=>!entry.match)) {
      update('Select numbered PNGs','Choose one or more files named 1.png, 2.png, and so on.');
      return;
    }
    numbered.sort((a,b)=>Number(a.match[1])-Number(b.match[1]));
    if(numbered.some((entry,i)=>i && Number(entry.match[1])===Number(numbered[i-1].match[1]))) {
      update('Duplicate page numbers','Choose PNGs from one output session only.');
      return;
    }
    if(numbered.some((entry,i)=>Number(entry.match[1])!==i+1)) {
      update('Missing page numbers','The selected PNG files must be a complete sequence starting at 1.png. Choose every page from the session.');
      return;
    }
    $('buildPdf').disabled=true;
    $('builderProgress').max=numbered.length;
    $('builderProgress').value=0;
    try {
      const writer=new notesPdf.Writer({layout:$('layout').value});
      for(let index=0;index<numbered.length;index++) {
        const {file}=numbered[index];
        update('Building PDF',`Page ${index+1}/${numbered.length}: ${file.name}`);
        const bitmap=await createImageBitmap(file);
        let canvas;
        try {
          if(bitmap.width>2200 || bitmap.height>5064 || bitmap.width<1 || bitmap.height<1) throw new Error(`Unsupported dimensions in ${file.name}`);
          canvas=document.createElement('canvas');
          canvas.width=bitmap.width;canvas.height=bitmap.height;
          const context=canvas.getContext('2d');
          if(!context) throw new Error('Cannot create canvas context');
          context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);
          context.drawImage(bitmap,0,0);
          await writer.addCanvas(canvas);
        } finally {
          bitmap.close();
          if(canvas) canvas.width=canvas.height=0;
        }
        $('builderProgress').value=index+1;
      }
      const blob=new Blob([writer.toBytes()],{type:'application/pdf'});
      downloadUrl=URL.createObjectURL(blob);
      $('downloadPdf').href=downloadUrl;
      $('downloadPdf').hidden=false;
      update('PDF ready',`${numbered.length} page(s), ${(blob.size/1024/1024).toFixed(2)} MiB. Select Save notes.pdf.`);
    } catch(error) {
      update('Conversion failed',String(error?.message||error));
    } finally { $('buildPdf').disabled=false; }
  });
  window.addEventListener('pagehide',clearDownload);
})();
