"use strict";
(() => {
  const $=id=>document.getElementById(id);
  let downloadUrl=null;
  let htmlUrl=null;
  const volumeUrls=[];
  let building=false;
  // Both converters share progress and download links. Prevent a second
  // conversion or layout/selection edits while a conversion is running.
  function setBuilding(value) {
    building=value;
    for(const id of ['pngFiles','layout','buildPdf','buildHtml']) $(id).disabled=value;
  }
  const update=(state,detail)=>{$('builderState').textContent=state;$('builderMessage').textContent=detail;};
  const clearDownload=()=>{
    $('downloadPdf').hidden=true;
    $('downloadPdf').removeAttribute('href');
    if(downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl=null;
    $('downloadHtml').hidden=true;
    $('downloadHtml').removeAttribute('href');
    if(htmlUrl) URL.revokeObjectURL(htmlUrl);
    htmlUrl=null;
    for(const url of volumeUrls) URL.revokeObjectURL(url);
    volumeUrls.length=0;
    $('volumeList').replaceChildren();
    $('volumeDownloads').hidden=true;
  };
  $('pngFiles').addEventListener('change',()=>{if(!building) clearDownload();});
  $('layout').addEventListener('change',()=>{if(!building) clearDownload();});
  function chosenFiles() {
    const files=[...$('pngFiles').files];
    const numbered=files.map(file=>({file,match:/^([1-9]\d*)\.png$/i.exec(file.name)}));
    if(!files.length || numbered.some(entry=>!entry.match)) throw new Error('Select one or more files named 1.png, 2.png, and so on.');
    numbered.sort((a,b)=>Number(a.match[1])-Number(b.match[1]));
    if(numbered.some((entry,i)=>i && Number(entry.match[1])===Number(numbered[i-1].match[1]))) throw new Error('Duplicate page numbers. Choose PNGs from one output session.');
    if(numbered.some((entry,i)=>Number(entry.match[1])!==i+1)) throw new Error('Missing page numbers. Choose the complete sequence starting at 1.png.');
    return numbered.map(item=>item.file);
  }
  $('buildHtml').addEventListener('click',async()=>{
    if(building) return;
    clearDownload();
    setBuilding(true);
    try {
      const files=chosenFiles();
      $('builderProgress').max=files.length;
      $('builderProgress').value=0;
      const blob=await notesOfflineHtml.create(files,async done=>{
        $('builderProgress').value=done;
        update('Building offline HTML',`Embedding page ${done}/${files.length}`);
      });
      htmlUrl=URL.createObjectURL(blob);
      $('downloadHtml').href=htmlUrl;
      $('downloadHtml').hidden=false;
      update('Offline HTML ready',`${files.length} pages embedded in ${(blob.size/1048576).toFixed(2)} MiB. Save notes.html for fully offline visual reading.`);
    } catch(error) {update('HTML conversion failed',String(error?.message||error));}
    finally {setBuilding(false);}
  });
  $('buildPdf').addEventListener('click',async()=>{
    if(building) return;
    clearDownload();
    let files;
    try {files=chosenFiles();} catch(error) {update('Invalid selection',error.message);return;}
    const layout=$('layout').value;
    setBuilding(true);
    $('builderProgress').max=files.length;
    $('builderProgress').value=0;
    try {
      let writer=new notesPdf.Writer({layout});
      const volumes=[];
      let firstPage=1;
      for(let index=0;index<files.length;index++) {
        const file=files[index];
        update('Building PDF',`Page ${index+1}/${files.length}: ${file.name}`);
        const bitmap=await createImageBitmap(file);
        let canvas;
        try {
          if(bitmap.width>2200 || bitmap.height>5064 || bitmap.width<1 || bitmap.height<1) throw new Error(`Unsupported dimensions in ${file.name}`);
          canvas=document.createElement('canvas');
          canvas.width=bitmap.width;canvas.height=bitmap.height;
          const context=canvas.getContext('2d',{willReadFrequently:true});
          if(!context) throw new Error('Cannot create canvas context');
          context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);
          context.drawImage(bitmap,0,0);
          try {await writer.addCanvas(canvas);}
          catch(error) {
            if(!(error instanceof notesPdf.PdfVolumeFullError)) throw error;
            volumes.push({blob:new Blob([writer.toBytes()],{type:'application/pdf'}),firstPage,lastPage:index});
            firstPage=index+1;
            writer=new notesPdf.Writer({layout});
            await writer.addCanvas(canvas);
          }
        } finally {
          bitmap.close();
          if(canvas) canvas.width=canvas.height=0;
        }
        $('builderProgress').value=index+1;
      }
      volumes.push({blob:new Blob([writer.toBytes()],{type:'application/pdf'}),firstPage,lastPage:files.length});
      if(volumes.length===1) {
        downloadUrl=URL.createObjectURL(volumes[0].blob);
        $('downloadPdf').href=downloadUrl;
        $('downloadPdf').hidden=false;
        update('PDF ready',`${files.length} page(s), ${(volumes[0].blob.size/1048576).toFixed(2)} MiB. Select Save notes.pdf.`);
      } else {
        const total=volumes.reduce((sum,volume)=>sum+volume.blob.size,0);
        $('volumeDownloads').hidden=false;
        volumes.forEach(({blob,firstPage,lastPage},index)=>{
          const name=`notes_part_${String(index+1).padStart(3,'0')}.pdf`;
          const link=document.createElement('a');
          link.href=URL.createObjectURL(blob);volumeUrls.push(link.href);
          link.download=name;link.textContent=`Save ${name} — pages ${firstPage}–${lastPage}`;
          const item=document.createElement('li');item.append(link);$('volumeList').append(item);
        });
        update('PDF volumes ready',`${files.length} pages in ${volumes.length} PDFs (${(total/1048576).toFixed(2)} MiB). Save every volume.`);
      }
    } catch(error) {
      update('Conversion failed',String(error?.message||error));
    } finally {setBuilding(false);}
  });
  window.addEventListener('pagehide',clearDownload);
})();
