"""Near-real end-to-end 5/20/50-page Chrome Capture+PDF+disk benchmark.

Uses real Playwright Chrome viewport screenshots, the production capture and
PDF modules, and Python's actual file writes. Privileged Chrome extension APIs
are simulated; results are NOT a measurement of native downloads or the user's
logged-in ChatGPT tab. JSON remains ignored under dist/.
"""
import base64
import json
import os
import platform
import re
import tempfile
import threading
import time
from datetime import datetime,timezone
from pathlib import Path

import psutil
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[2]
EXT=ROOT/'chatgpt-notes-capture'
DESTINATION=ROOT/'dist'/'capture_benchmark_UNRELEASED.json'


def chrome_rss(exclude):
    total=0
    for process in psutil.process_iter(['pid','name']):
        try:
            if process.info['pid'] not in exclude and (process.info['name'] or '').lower() in ('chrome.exe','chrome'):
                total+=process.memory_info().rss
        except (psutil.NoSuchProcess,psutil.AccessDenied):pass
    return total


class RSS:
    def __init__(self,exclude):
        self.exclude=exclude;self.peak=0;self.running=True
        self.thread=threading.Thread(target=self.sample,daemon=True)
    def sample(self):
        while self.running:
            self.peak=max(self.peak,chrome_rss(self.exclude))
            time.sleep(.15)
    def __enter__(self):self.thread.start();return self
    def __exit__(self,*_):self.running=False;self.thread.join(timeout=3)


def sections(count):
    blocks=[]
    for i in range(count):
        color=f'hsl({(i*47)%360} 45% 45%)'
        blocks.append(f'''<section style="height:400px;box-sizing:border-box;border-top:2px solid {color};padding:8px 12px">
          <h2 style="font-size:23px;margin:6px 0">فصل {i+1} — Speech AI / Deep Learning</h2>
          <p style="margin:7px 0">یادگیری عمیق، ASR and Transformers — سناریوی تست شماره {i+1}</p>
          <pre style="margin:9px 0;padding:10px;background:#edf3fa;white-space:pre-wrap;direction:ltr">import torch\nmodel = torch.nn.Linear(8, 2)\n# Section {i+1}</pre>
          <div style="height:80px;background:linear-gradient(90deg,{color},#fff);border:1px solid #bbb"></div>
          <p style="margin:10px 0">پایان بخش {i+1}: متن فارسی و English موجود است.</p>
        </section>''')
    return '<!doctype html><html lang="fa"><head><meta charset="utf-8"></head><body style="margin:0;background:#fff"><article data-message-author-role="assistant" data-message-id="bench"><div class="markdown" style="width:780px;font:18px/1.35 Tahoma,Arial,sans-serif;direction:rtl">'+''.join(blocks)+'</div></article></body></html>'


with sync_playwright() as pw:
    before={p.pid for p in psutil.process_iter(['pid','name']) if (p.info['name'] or '').lower() in ('chrome.exe','chrome')}
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--enable-precise-memory-info'])
    report={'timestampUTC':datetime.now(timezone.utc).isoformat(),'host':platform.platform(),
      'scope':'Actual Chrome viewport screenshots -> production capture PDF/PNG -> Python-disk writes; privileged extension APIs simulated',
      'memory':'Peak sampled RSS of newly launched Chrome processes, including overhead, not isolated extension heap',
      'results':[]}
    try:
        for desired in (5,20,50):
            page=browser.new_page(viewport={'width':1000,'height':800},device_scale_factor=1)
            page.set_content(sections(desired))
            with tempfile.TemporaryDirectory() as output_dir:
                folder=Path(output_dir)
                records=[]
                def take(_source):
                    return 'data:image/png;base64,'+base64.b64encode(page.screenshot(type='png')).decode('ascii')
                def write(_source,info):
                    name=info['name']; data=info['url'];
                    if not re.fullmatch(r'(?:[1-9]\d*\.png|notes(?:_part_\d{3})?\.pdf)',name):raise ValueError('Unsafe filename')
                    raw=base64.b64decode(data.split(',',1)[1])
                    target=folder/name
                    if target.exists():raise ValueError('Duplicate output')
                    target.write_bytes(raw)
                    records.append({'filename':name,'bytes':len(raw)})
                    return len(raw)
                page.expose_binding('benchCaptureViewport',take)
                page.expose_binding('benchWriteFile',write)
                page.evaluate('''() => {
                  window.benchmark={status:[],finished:null,screens:0,bytes:0};
                  window.chrome={runtime:{onMessage:{addListener(listener){window.captureListener=listener;}},
                    async sendMessage(message){
                      if(message.type==='WAIT_VISIBLE')return {ready:true};
                      if(message.type==='CAPTURE_SCREEN'){
                        window.benchmark.screens++;
                        return {dataUrl:await window.benchCaptureViewport()};
                      }
                      if(message.type==='SAVE_PNG'||message.type==='SAVE_PDF'||message.type==='SAVE_PDF_PART'){
                        const name=message.type==='SAVE_PNG'?message.filename.split('/').pop():
                          message.type==='SAVE_PDF'?'notes.pdf':`notes_part_${String(message.part).padStart(3,'0')}.pdf`;
                        window.benchmark.bytes+=await window.benchWriteFile({name,url:message.dataUrl});
                        return {ok:true};
                      }
                      if(message.type==='SET_STATUS') {window.benchmark.status.push(message.status.message);return {ok:true};}
                      if(message.type==='JOB_FINISHED'){window.benchmark.finished=message.result;return {ok:true};}
                      if(message.type==='REGISTER_PAGE')return {ok:true};
                      throw new Error('Unsupported request '+message.type);
                    }} };
                }''')
                for script in ('segment.js','render.js','conversation.js','pdf.js','content.js'):
                    page.add_script_tag(path=str(EXT/script))
                start=time.perf_counter()
                with RSS(before) as sampler:
                    page.evaluate('''() => window.captureListener({type:'START_CAPTURE',jobId:'benchmark',settings:{
                      width:800,maxHeight:432,padding:16,startNumber:1,session:'benchmark',scope:'last',
                      segmentation:'height',format:'both',pdfLayout:'a4'
                    }},null,()=>{})''')
                    page.wait_for_function('window.benchmark.finished !== null',timeout=300000)
                elapsed=time.perf_counter()-start
                browser_result=page.evaluate('''() => ({result:window.benchmark.finished,screens:window.benchmark.screens,
                   bytes:window.benchmark.bytes,heap:performance.memory?.usedJSHeapSize??null})''')
                assert browser_result['result']['phase']=='Completed',browser_result['result']
                pngs=sorted([record for record in records if record['filename'].endswith('.png')],key=lambda item:int(item['filename'][:-4]))
                pdfs=[record for record in records if record['filename'].endswith('.pdf')]
                assert len(pngs)==browser_result['result']['count']>=desired-1,(desired,len(pngs),browser_result)
                assert [item['filename'] for item in pngs]==[f'{i+1}.png' for i in range(len(pngs))]
                assert pdfs
                result={'requestedSections':desired,'capturedPages':len(pngs),'pdfVolumes':len(pdfs),
                  'screenshots':browser_result['screens'],'elapsedSeconds':round(elapsed,2),
                  'diskBytes':sum(record['bytes'] for record in records),
                  'pdfBytes':sum(record['bytes'] for record in pdfs),
                  'peakChromeRSSMB':round(sampler.peak/1048576,1),
                  'reportedJSHeapMB':round(browser_result['heap']/1048576,1) if browser_result['heap'] is not None else None}
                report['results'].append(result)
                print('Capture+save benchmark:',json.dumps(result,ensure_ascii=False),flush=True)
            page.close()
    finally:browser.close()

DESTINATION.parent.mkdir(exist_ok=True)
DESTINATION.write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
print('Machine-local report saved to',DESTINATION)
