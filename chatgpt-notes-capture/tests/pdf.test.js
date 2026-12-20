const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {inflateSync}=require('node:zlib');
const context={TextEncoder,Blob,Response,CompressionStream,btoa};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../pdf.js'),'utf8'),context);
const {Writer,pagePixelScale}=context.notesPdf;

function canvas(width,height,rgb) {
  const rgba=Uint8ClampedArray.from(Array.from({length:width*height},()=>[...rgb,255]).flat());
  return {width,height,getContext(type){assert.equal(type,'2d');return {getImageData(x,y,w,h){return {data:rgba.slice(y*width*4,(y+h)*width*4)};}};}};
}

test('PDF pages retain ordered lossless RGB pixels and page dimensions',async()=>{
  const writer=new Writer();
  await writer.addCanvas(canvas(2,1,[250,20,30]));
  await writer.addCanvas(canvas(1,2,[10,220,40]));
  const bytes=writer.toBytes();
  const pdf=Buffer.from(bytes).toString('latin1');
  assert.match(pdf,/^%PDF-1\.4/);
  assert.match(pdf,/\/Count 2/);
  assert.match(pdf,/\/MediaBox \[0 0 1\.50 0\.75\]/);
  assert.match(pdf,/\/MediaBox \[0 0 0\.75 1\.50\]/);
  const streams=[];
  for(const match of pdf.matchAll(/\/Subtype \/Image[^]*?\/Length (\d+) >>\nstream\n/g)) {
    const start=match.index+match[0].length;
    streams.push(inflateSync(Buffer.from(bytes.subarray(start,start+Number(match[1])))));
  }
  assert.equal(streams.length,2);
  assert.deepEqual([...streams[0]],[1,250,20,30,0,0,0]);
  assert.deepEqual([...streams[1]],[1,10,220,40,1,10,220,40]);
  assert.equal(Buffer.from(writer.toDataUrl().split(',')[1],'base64').compare(Buffer.from(bytes)),0);
  const xref=Number(pdf.match(/startxref\n(\d+)\n%%EOF/)[1]);
  assert.equal(pdf.slice(xref,xref+4),'xref');
});

test('PDF rejects invalid dimensions, transparency and empty documents',async()=>{
  const writer=new Writer();
  assert.throws(()=>writer.toBytes(),/empty PDF/);
  await assert.rejects(writer.addCanvas(canvas(0,1,[1,2,3])),/dimensions/);
  await assert.rejects(writer.addCanvas({width:1,height:1,getContext:()=>({getImageData:()=>({data:[0,0,0,100]})})}),/not opaque/);
});
test('high-density PDF preserves source pixels while keeping CSS-sized page geometry',async()=>{
  const writer=new Writer();
  assert.equal(pagePixelScale(1,1100,1350),1);
  assert.equal(pagePixelScale(2,1100,1350),2);
  assert.equal(pagePixelScale(3,1100,1350),2);
  assert.ok(pagePixelScale(2,2200,5000) < 1.1);
  await assert.rejects(writer.addCanvas(canvas(3,2,[10,20,30]),5,1),/dimensions/);
  await writer.addCanvas(canvas(4,2,[10,20,30]),2,1);
  const pdf=Buffer.from(writer.toBytes()).toString('latin1');
  assert.match(pdf,/\/MediaBox \[0 0 1\.50 0\.75\]/);
  assert.match(pdf,/\/Subtype \/Image \/Width 4 \/Height 2/);
});
test('A4 uses real page size and fits the entire image into margins',async()=>{
  const writer=new Writer({layout:'a4'});
  await writer.addCanvas(canvas(4,4,[20,30,40]),2,2);
  const pdf=Buffer.from(writer.toBytes()).toString('latin1');
  assert.match(pdf,/\/MediaBox \[0 0 595\.28 841\.89\]/);
  assert.match(pdf,/\/Im0 Do/);
  assert.throws(()=>new Writer({layout:'not-a-page'}),/Unsupported PDF layout/);
});
test('compression streams long pages in bounded image strips',async()=>{
  const writer=new Writer();
  const tall=canvas(2,130,[17,89,201]);
  const calls=[];
  const original=tall.getContext;
  tall.getContext=function(type){const context=original.call(this,type);const getter=context.getImageData;context.getImageData=(x,y,w,h)=>{calls.push([y,h]);return getter(x,y,w,h);};return context;};
  await writer.addCanvas(tall);
  assert.deepEqual(calls,[[0,64],[64,64],[128,2]]);
  const bytes=writer.toBytes(),pdf=Buffer.from(bytes).toString('latin1');
  const match=/\/Subtype \/Image[^]*?\/Length (\d+) >>\nstream\n/.exec(pdf);
  const start=match.index+match[0].length;
  const decoded=inflateSync(Buffer.from(bytes.subarray(start,start+Number(match[1]))));
  assert.equal(decoded.length,130*(1+2*3));
});
test('PDF requests a readback-optimized context for repeated getImageData calls',async()=>{
  const writer=new Writer();
  const calls=[];
  const input=canvas(2,2,[31,85,123]);
  const getContext=input.getContext;
  input.getContext=function(type,options){
    calls.push({type,options});
    return getContext.call(this,type);
  };
  await writer.addCanvas(input);
  assert.equal(calls.length,1);
  assert.equal(calls[0].type,'2d');
  assert.equal(calls[0].options?.willReadFrequently,true);
});
test('full PDF volume throws a recoverable boundary error without discarding existing pages',async()=>{
  const first=new Writer();
  await first.addCanvas(canvas(64,64,[12,25,48]));
  const singleBytes=first.compressedBytes;
  const writer=new Writer({maxCompressedBytes:singleBytes+1});
  await writer.addCanvas(canvas(64,64,[12,25,48]));
  await assert.rejects(writer.addCanvas(canvas(64,64,[12,25,48])),error=>error.name==='PdfVolumeFullError');
  assert.equal(writer.pages.length,1);
  assert.match(Buffer.from(writer.toBytes()).toString('latin1'),/\/Count 1/);
  const second=new Writer({maxCompressedBytes:singleBytes+1});
  await second.addCanvas(canvas(64,64,[12,25,48]));
  assert.match(Buffer.from(second.toBytes()).toString('latin1'),/\/Count 1/);
});
