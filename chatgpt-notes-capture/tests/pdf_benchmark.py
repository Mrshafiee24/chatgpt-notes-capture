"""Reproducible 5/20/50-page Chrome PDF processing benchmark.

Measures PDF encoding duration and approximate Chrome process working set.
It does NOT include active-tab screenshot latency, disk writes or browser UI
memory owned by unrelated Chrome windows. No credentials or network access.
Requires: playwright, psutil, installed Google Chrome.
"""
import json
import platform
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

import psutil
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[2]
EXTENSION=ROOT/'chatgpt-notes-capture'
DESTINATION=ROOT/'dist'/'pdf_benchmark_UNRELEASED.json'


def chrome_processes():
    result={}
    for process in psutil.process_iter(['pid','name']):
        try:
            if (process.info['name'] or '').lower() in ('chrome.exe','chrome'):
                result[process.pid]=process
        except (psutil.AccessDenied,psutil.NoSuchProcess):
            continue
    return result


class RSSSampler:
    def __init__(self,existing):
        self.existing=existing
        self.peak=0
        self.first=None
        self.running=True
        self.thread=threading.Thread(target=self.sample,daemon=True)

    def sample(self):
        while self.running:
            total=0
            for pid,process in chrome_processes().items():
                if pid in self.existing:continue
                try:total+=process.memory_info().rss
                except (psutil.AccessDenied,psutil.NoSuchProcess):continue
            if self.first is None:self.first=total
            self.peak=max(self.peak,total)
            time.sleep(.15)

    def __enter__(self):self.thread.start();return self
    def __exit__(self,*args):self.running=False;self.thread.join(timeout=3)


with sync_playwright() as pw:
    before=set(chrome_processes())
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--enable-precise-memory-info'])
    report={'timestampUTC':datetime.now(timezone.utc).isoformat(),
            'chromeChannel':'installed Chrome','platform':platform.platform(),
            'scope':'PDF encode only; excludes screenshot/download and page reload overhead',
            'memoryMethod':'Peak sampled RSS of newly launched Chrome processes; approximate, not private heap',
            'results':[]}
    try:
        for count in (5,20,50):
            page=browser.new_page(viewport={'width':1100,'height':820})
            page.set_content('<meta charset="utf-8"><p>PDF stress fixture</p>')
            page.add_script_tag(path=str(EXTENSION/'pdf.js'))
            with RSSSampler(before) as sampler:
                result=page.evaluate('''async (count)=>{
                  const writer=new notesPdf.Writer({layout:'a4'});
                  const canvas=document.createElement('canvas');canvas.width=1100;canvas.height=1350;
                  const context=canvas.getContext('2d',{willReadFrequently:true});
                  const chart=context.createImageData(440,260);
                  let peakHeap=performance.memory?.usedJSHeapSize||null;
                  const start=performance.now();
                  let seed=0x9e3779b9;
                  for(let i=0;i<count;i++){
                    context.fillStyle='#fff';context.fillRect(0,0,1100,1350);
                    context.fillStyle='#1f2c46';context.font='25px sans-serif';
                    for(let row=0;row<34;row++)context.fillText(`Page ${i+1}, text line ${row} / فارسی و Speech AI — ∇θJ(θ)`,38,45+row*34);
                    // A moderately high-entropy spectrogram-like chart ensures
                    // that the 50-page benchmark tests nontrivial PDF sizes.
                    for(let pixel=0;pixel<chart.data.length;pixel+=4){
                      seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
                      chart.data[pixel]=(seed>>>0)&255;
                      chart.data[pixel+1]=(seed>>>8)&255;
                      chart.data[pixel+2]=(seed>>>16)&255;
                      chart.data[pixel+3]=255;
                    }
                    context.putImageData(chart,615,990);
                    await writer.addCanvas(canvas);
                    const used=performance.memory?.usedJSHeapSize||null;
                    if(used!=null)peakHeap=Math.max(peakHeap||0,used);
                  }
                  const assembled=writer.toBytes();
                  return {count,bytes:assembled.length,compressedBytes:writer.compressedBytes,
                    elapsedMs:performance.now()-start,
                    maxHeapMB:peakHeap==null?null:Math.round(peakHeap/1048576*10)/10,
                    pdfHeader:new TextDecoder().decode(assembled.subarray(0,8))};
                }''',count)
            result['chromeRSSPeakMB']=round(sampler.peak/1048576,1)
            assert result['count']==count and result['pdfHeader'].startswith('%PDF-1.4'),result
            assert result['bytes']>1000 and result['chromeRSSPeakMB']>0,result
            result.pop('pdfHeader')
            report['results'].append(result)
            print(f"{count} pages: {result['elapsedMs']:.0f} ms; {result['bytes']/1048576:.2f} MiB PDF; peak Chrome RSS {result['chromeRSSPeakMB']:.1f} MiB; peak JS heap {result['maxHeapMB']} MiB",flush=True)
            page.close()
    finally:
        browser.close()

DESTINATION.parent.mkdir(exist_ok=True)
DESTINATION.write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
print(f'Untracked machine-specific measurements saved to: {DESTINATION}')
