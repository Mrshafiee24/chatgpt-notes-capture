const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {inflateSync}=require('node:zlib');
const context={TextEncoder,Blob,Response,CompressionStream,btoa};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../pdf.js'),'utf8'),context);
const {Writer}=context.notesPdf;

function canvas(width,height,rgb) {
  const rgba=Uint8ClampedArray.from(Array.from({length:width*height},()=>[...rgb,255]).flat());
  return {width,height,getContext(type){assert.equal(type,'2d');return {getImageData(){return {data:rgba};}};}};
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
