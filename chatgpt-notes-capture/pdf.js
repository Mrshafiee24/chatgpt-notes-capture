"use strict";

// Compose image-only PDF pages locally. Screenshot pixels are stored losslessly
// as RGB Flate streams with PNG/Sub prediction, with no external dependencies.
globalThis.notesPdf = (() => {
  const encoder = new TextEncoder();
  const MAX_COMPRESSED_BYTES = 32 * 1024 * 1024;
  const MAX_PAGE_PIXELS = 12_000_000;
  const SCALE = 0.75; // 96 CSS pixels per inch -> 72 PDF points per inch.
  const A4 = {width:595.28,height:841.89,margin:36};

  // Use real screenshot detail where available; enlarging a 1x screenshot
  // cannot create new detail. Limit large pages to control browser memory.
  function pagePixelScale(screenScale,cssWidth,cssHeight) {
    if (!Number.isFinite(screenScale) || screenScale<=0 || !Number.isInteger(cssWidth) || !Number.isInteger(cssHeight) || cssWidth<1 || cssHeight<1 || cssWidth*cssHeight>MAX_PAGE_PIXELS) {
      throw new Error('Invalid PDF capture dimensions or screenshot scale');
    }
    return Math.min(2,Math.max(1,screenScale),Math.sqrt(MAX_PAGE_PIXELS/(cssWidth*cssHeight)));
  }

  class PdfVolumeFullError extends Error {
    constructor() {
      super('PDF volume is full; save completed pages before continuing.');
      this.name='PdfVolumeFullError';
    }
  }

  class Writer {
    constructor({layout='screen',maxCompressedBytes=MAX_COMPRESSED_BYTES}={}) {
      if(!['screen','a4'].includes(layout)) throw new Error('Unsupported PDF layout');
      if(!Number.isInteger(maxCompressedBytes) || maxCompressedBytes<1 || maxCompressedBytes>MAX_COMPRESSED_BYTES) throw new Error('Invalid PDF volume size limit');
      this.layout=layout;
      this.maxCompressedBytes=maxCompressedBytes;
      this.pages = [];
      this.compressedBytes = 0;
    }

    async addCanvas(canvas,cssWidth=canvas.width,cssHeight=canvas.height) {
      const {width,height} = canvas;
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 4400 || height > 10128 || width*height>MAX_PAGE_PIXELS || !Number.isInteger(cssWidth) || !Number.isInteger(cssHeight) || cssWidth < 1 || cssWidth > 2200 || cssHeight < 1 || cssHeight > 5064 || width<cssWidth || height<cssHeight) {
        throw new Error('Invalid PDF page dimensions');
      }
      // PDF encoding repeatedly reads small strips with getImageData. When
      // the context has not yet been created, request a readback-friendly one.
      const context = canvas.getContext('2d',{willReadFrequently:true});
      if (!context) throw new Error('Cannot read PDF page pixels');
      // Process bounded 64-row strips instead of materializing a full 12 MP
      // RGBA readback and RGB filter buffer at the same time.
      const stride = width * 3 + 1;
      const compressor=new CompressionStream('deflate');
      const compressedResult=new Response(compressor.readable).arrayBuffer();
      const streamWriter=compressor.writable.getWriter();
      let compressed;
      try {
        for(let top=0;top<height;top+=64) {
          const rows=Math.min(64,height-top);
          const rgba=context.getImageData(0,top,width,rows).data;
          const filtered=new Uint8Array(stride*rows);
          for(let y=0;y<rows;y++) {
            let out=y*stride;
            filtered[out++]=1; // PNG Sub predictor resets each scanline.
            for(let x=0;x<width;x++) {
              const pos=(y*width+x)*4;
              if(rgba[pos+3]!==255) throw new Error('PDF capture page is not opaque');
              for(let channel=0;channel<3;channel++) {
                filtered[out++]=(rgba[pos+channel]-(x ? rgba[pos+channel-4] : 0)+256)&255;
              }
            }
          }
          await streamWriter.write(filtered);
        }
        await streamWriter.close();
        compressed=new Uint8Array(await compressedResult);
      } catch(error) {
        await streamWriter.abort(error).catch(()=>{});
        await compressedResult.catch(()=>{});
        throw error;
      }
      if (this.compressedBytes + compressed.length > this.maxCompressedBytes) {
        if(this.pages.length) throw new PdfVolumeFullError();
        throw new Error('A single PDF page exceeds the volume safety limit. Reduce page width/height or use PNG + PDF to retain its image.');
      }
      this.compressedBytes += compressed.length;
      this.pages.push({width,height,cssWidth,cssHeight,compressed});
    }

    toBytes() {
      if (!this.pages.length) throw new Error('Cannot export an empty PDF');
      const parts=[];
      const offsets=[0];
      let size=0;
      const append=bytes=>{parts.push(bytes);size+=bytes.length;};
      const write=value=>append(encoder.encode(value));
      const object=(id,body)=>{offsets[id]=size;write(`${id} 0 obj\n`);body();write('endobj\n');};
      write('%PDF-1.4\n');
      append(Uint8Array.from([37,226,227,207,211,10]));
      object(1,()=>write('<< /Type /Catalog /Pages 2 0 R >>\n'));
      object(2,()=>write(`<< /Type /Pages /Kids [${this.pages.map((_,i)=>`${3+i*3} 0 R`).join(' ')}] /Count ${this.pages.length} >>\n`));
      this.pages.forEach((page,i)=>{
        const pageId=3+i*3;
        const imageId=pageId+1;
        const contentId=pageId+2;
        // Screen layout retains CSS page size. A4 uses a true 210x297mm page
        // with 12.7mm margins and fits the entire image without cropping.
        const sourceWidth=page.cssWidth*SCALE,sourceHeight=page.cssHeight*SCALE;
        const factor=this.layout==='a4'?Math.min((A4.width-2*A4.margin)/sourceWidth,(A4.height-2*A4.margin)/sourceHeight):1;
        const width=(sourceWidth*factor).toFixed(2);
        const height=(sourceHeight*factor).toFixed(2);
        const mediaWidth=this.layout==='a4'?A4.width.toFixed(2):width;
        const mediaHeight=this.layout==='a4'?A4.height.toFixed(2):height;
        const x=this.layout==='a4'?((A4.width-Number(width))/2).toFixed(2):'0';
        const y=this.layout==='a4'?((A4.height-Number(height))/2).toFixed(2):'0';
        object(pageId,()=>write(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${mediaWidth} ${mediaHeight}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\n`));
        object(imageId,()=>{
          write(`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${page.width} >> /Length ${page.compressed.length} >>\nstream\n`);
          append(page.compressed);
          write('\nendstream\n');
        });
        const content=encoder.encode(`q\n${width} 0 0 ${height} ${x} ${y} cm\n/Im0 Do\nQ\n`);
        object(contentId,()=>{
          write(`<< /Length ${content.length} >>\nstream\n`);
          append(content);
          write('endstream\n');
        });
      });
      const xref=size;
      write(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
      for(let id=1;id<offsets.length;id++) write(`${String(offsets[id]).padStart(10,'0')} 00000 n \n`);
      write(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
      const result=new Uint8Array(size);
      let offset=0;
      for(const part of parts) {result.set(part,offset);offset+=part.length;}
      return result;
    }

    toDataUrl() {
      const bytes=this.toBytes();
      const chunks=[];
      // 12 KiB is divisible by 3, so each chunk can be base64-encoded alone.
      for(let i=0;i<bytes.length;i+=12288) {
        chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+12288))));
      }
      return 'data:application/pdf;base64,'+chunks.join('');
    }
  }

  return {Writer,PdfVolumeFullError,pagePixelScale,MAX_COMPRESSED_BYTES};
})();
