"""Near-real ChatGPT capture, using actual Chrome viewport screenshots.

No ChatGPT credentials or network. The active-tab capture and storage APIs are
simulated, while the shipped conversation/render/segment/content/PDF modules run
in Chrome against a realistic academic reply. Each screenshot is taken by
Chrome through Playwright, never replaced with an empty fixture image.
"""
import base64
import io
import re
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

HTML = '''<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<style>
 body {margin:0;background:#ffffff;font:19px/1.65 Tahoma,Arial,sans-serif}
 .markdown {width:780px;padding:0 12px;color:#192432}
 h2 {margin:36px 0 15px;font-size:27px}
 p {margin:16px 0}
 pre {direction:ltr;white-space:pre-wrap;background:#edf2f7;padding:15px;font:15px/1.5 monospace}
 .katex-display {direction:ltr;text-align:center;padding:14px;background:#eef5ff}
 table {width:90%;border-collapse:collapse;font-size:16px}
 td,th {border:1px solid #789;padding:8px}
 .mark {height:28px;width:160px;background:#ee3300}
 .mark.second {background:#09a02b}
 .mark.third {background:#224aff}
</style></head><body><main>
<div data-message-author-role="user"><div class="markdown">Explain Deep Learning in Persian</div></div>
<article data-message-author-role="assistant" data-message-id="academic-1">
<div class="markdown" dir="rtl">
<h2>فصل اول — Deep Learning</h2><div class="mark"></div>
<p>یادگیری عمیق (Deep Learning) روش آموزش مدل‌های شبکه عصبی است که شامل backpropagation و gradient descent می‌شود. در این جزوه مفاهیم دقیق به همراه مثال ارائه می‌شود.</p>
<p>تابع هزینه به شکل J(theta) تعریف می‌شود و به کمک مشتق‌گیری و به‌روزرسانی وزن‌ها کاهش می‌یابد.</p>
<div class="katex-display"><span class="katex">J(θ) = (1/m) Σ (y−ŷ)² ; ∇θJ(θ)</span></div>
<h2>فصل دوم — PyTorch and code</h2><div class="mark second"></div>
<pre><code>import torch\nmodel = torch.nn.Linear(8, 2)\noptimizer = torch.optim.Adam(model.parameters(), lr=1e-3)</code></pre>
<table><thead><tr><th>Architecture</th><th>دقت</th></tr></thead><tbody><tr><td>CNN</td><td>۸۳٫۸۷٪</td></tr><tr><td>Transformer</td><td>۸۲٫۱۰٪</td></tr></tbody></table>
<p>در تست‌های عملی نمودار، کد و جدول باید بدون از دست دادن هیچ سطری به PDF و PNG منتقل شوند.</p>
<h2>فصل سوم — Speech AI</h2><div class="mark third"></div>
<p>مدل‌های ASR مانند Whisper در تشخیص گفتار فارسی و جداسازی گویندگان استفاده می‌شوند.</p>
<img width="230" height="75" alt="vector demo" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='230' height='75'%3E%3Crect width='230' height='75' fill='%23f8db15'/%3E%3Ccircle cx='60' cy='38' r='21' fill='%233069b9'/%3E%3C/svg%3E">
<p>پایان جزوه — باید در خروجی آخر دیده شود.</p>
</div></article></main></body></html>'''


def build_page(browser, *, scale=1):
    page = browser.new_page(viewport={"width": 1000, "height": 700}, device_scale_factor=scale)
    page.set_content(HTML)

    def screenshot(_source):
        return "data:image/png;base64," + base64.b64encode(page.screenshot(type="png")).decode("ascii")

    page.expose_binding("captureRealViewport", screenshot)
    page.evaluate("""() => {
      window.savedPngs=[]; window.savedPdf=null; window.savedPdfParts=[]; window.savedMarkdown=null; window.finished=null;
      window.captureScreens=0; window.pauses=0;window.states=[];
      window.mockCancel=false;window.failPdf=false;
      window.revokeFinalPdf=false;window.permissionChecks=0;window.pdfSaveAttempts=0;
      window.chrome={runtime:{
        onMessage:{addListener(callback){window.captureListener=callback;}},
        async sendMessage(message){
          if(message.type==='WAIT_VISIBLE'){
            if(window.pauses===0){window.pauses++; return {paused:true};}
            return {ready:true};
          }
          if(message.type==='CAPTURE_SCREEN'){
            window.captureScreens++;
            return {dataUrl:await window.captureRealViewport()};
          }
          if(message.type==='SET_STATUS') {
            // Mirror the real service worker's strict status contract.
            if(!['Capturing','Saving'].includes(message.status?.phase))
              return {error:'Invalid progress phase'};
            window.states.push(message.status);return {ok:true};
          }
          if(message.type==='SAVE_PNG'){
            window.savedPngs.push(message);
            if(window.mockCancel){
              window.captureListener({type:'CANCEL_CAPTURE',jobId:'e2e'},null,()=>{});
            }
            return {ok:true};
          }
          if(message.type==='REGISTER_PAGE'){
            (window.pagesOnly??=[]).push(message);return {ok:true};
          }
          if(message.type==='SAVE_PDF'){
            window.pdfSaveAttempts++;
            if(window.revokeFinalPdf && window.pdfSaveAttempts===1){
              window.pendingPdf=message.dataUrl;
              window.screensAtPermissionFailure=window.captureScreens;
              return {error:'Folder permission is missing',code:'FOLDER_PERMISSION_REQUIRED'};
            }
            if(window.revokeFinalPdf && (window.pendingPdf!==message.dataUrl || window.captureScreens!==window.screensAtPermissionFailure))
              throw new Error('Pending PDF was regenerated or another screenshot was taken');
            if(window.failPdf) return {error:'Simulated PDF write failure'};
            window.savedPdf=message;return {ok:true};
          }
          if(message.type==='WAIT_FOLDER_ACCESS'){
            window.permissionChecks++;
            if(window.cancelDuringPermissionWait) {
              window.captureListener({type:'CANCEL_CAPTURE',jobId:'e2e'},null,()=>{});
              return {ready:false};
            }
            return {ready:window.permissionChecks>=2};
          }
          if(message.type==='SAVE_PDF_PART'){
            if(window.failPdf) return {error:'Simulated PDF volume write failure'};
            window.savedPdfParts.push(message);return {ok:true};
          }
          if(message.type==='SAVE_MARKDOWN'){
            window.savedMarkdown=message;return {ok:true};
          }
          if(message.type==='JOB_FINISHED'){window.finished=message.result;return {ok:true};}
          throw new Error('Unsupported mock request '+message.type);
        }
      }};
    }""")
    for file in ('segment.js', 'render.js', 'conversation.js', 'pdf.js', 'structured.js', 'content.js'):
        page.add_script_tag(path=str(ROOT / file))
    return page


def run_capture(page, format_name, *, fail_pdf=False, cancel=False, structured='none', review=False):
    page.evaluate("""([formatName,fail,cancel,structured,review]) => {
      window.failPdf=fail;window.mockCancel=cancel;
      window.captureListener({type:'START_CAPTURE',jobId:'e2e',settings:{
        width:800,maxHeight:450,padding:16,startNumber:1,session:'e2e',
        scope:'last',segmentation:'height',format:formatName,pdfLayout:'a4',structured,reviewSections:review
      }},null,()=>{});
    }""", [format_name,fail_pdf,cancel,structured,review])
    if review:
        page.locator('button[aria-label="Inspect end of page 2"]').wait_for(timeout=15000)
        page.locator('button[aria-label="Inspect start of page 2"]').click()
        assert 'start preview' in page.locator('p[role="status"]').inner_text()
        page.locator('button[aria-label="Inspect end of page 2"]').click()
        assert 'end preview' in page.locator('p[role="status"]').inner_text()
        page.locator('input[aria-label="Include page 2"]').uncheck()
        page.get_by_role('button',name='Capture 2 selected pages').click()
    page.wait_for_function('window.finished !== null', timeout=45000)
    return page.evaluate("""() => ({result:window.finished,
      pngs:window.savedPngs.map(x=>({filename:x.filename,base64:x.dataUrl.split(',')[1],height:x.height,page:x.page})),
      pdf:window.savedPdf?.dataUrl.split(',')[1]||null,
      parts:window.savedPdfParts.map(item=>({part:item.part,firstPage:item.firstPage,lastPage:item.lastPage,final:item.final,base64:item.dataUrl.split(',')[1]})),
      markdown:window.savedMarkdown?.content||null,
      pagesOnly:window.pagesOnly||[],screens:window.captureScreens,
      pauses:window.pauses,progress:window.states})""")


def verify_png_pages(run):
    assert run['result']['phase'] == 'Completed', run['result']
    names=[item['filename'].split('/')[-1] for item in run['pngs']]
    assert names == [f'{i+1}.png' for i in range(len(names))], names
    assert len(names)>=3, names
    pictures=[Image.open(io.BytesIO(base64.b64decode(item['base64']))).convert('RGB') for item in run['pngs']]
    assert all(im.size[0]==800 for im in pictures)
    assert all(im.size[1]<=450 for im in pictures)
    for r,g,b in [(238,51,0),(9,160,43),(34,74,255)]:
        matches=sum(1 for image in pictures if any(
          abs(pixel[0]-r)<25 and abs(pixel[1]-g)<25 and abs(pixel[2]-b)<25
          for pixel in image.resize((100, max(1,image.height//8))).get_flattened_data()))
        assert matches>=1, (r,g,b)
    return pictures


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True)
        try:
            for mode in ('png','both','pdf'):
                page=build_page(browser)
                run=run_capture(page,mode)
                assert run['result']['phase']=='Completed', (mode,run['result'])
                if mode!='pdf':verify_png_pages(run)
                else:
                    assert not run['pngs'] and len(run['pagesOnly'])>=3, run
                if mode!='png':
                    pdf=base64.b64decode(run['pdf'])
                    assert pdf.startswith(b'%PDF-1.4') and b'/MediaBox [0 0 595.28 841.89]' in pdf
                    assert re.search(rb'/Count (\d+)',pdf) and int(re.search(rb'/Count (\d+)',pdf).group(1))>=3
                assert run['pauses']==1
                assert run['screens']>=2
                print(f'E2E actual Chrome screenshot {mode}: {len(run["pngs"])} PNGs, {len(run["pagesOnly"])} registered PDF pages, {run["screens"]} screenshots, completed')
                page.close()

            page=build_page(browser)
            failed=run_capture(page,'both',fail_pdf=True)
            assert failed['result']['phase']=='Failed' and len(failed['pngs'])>=3 and failed['pdf'] is None,failed['result']
            print('E2E PDF write failure preserves saved PNGs')
            page.close()

            page=build_page(browser)
            page.evaluate("""() => {
              const formula=document.querySelector('.katex-display');
              formula.innerHTML='<span class="katex"><span class="hide-tail" style="display:block;width:120px;height:28px;position:relative;overflow:hidden"><svg width="8322" height="28" viewBox="0 0 8322 28" style="display:block"><path d="M0 0H8322V28H0Z" fill="#d000ad"/></svg></span></span>';
            }""")
            svg_capture=run_capture(page,'both')
            verify_png_pages(svg_capture)
            assert svg_capture['pdf'],svg_capture['result']
            has_formula=False
            for item in svg_capture['pngs']:
                image=Image.open(io.BytesIO(base64.b64decode(item['base64']))).convert('RGB')
                if sum(1 for pixel in image.getdata() if pixel==(208,0,173))>=1000:
                    has_formula=True
                    break
            assert has_formula,'Visible SVG formula pixels were lost during capture'
            print('E2E oversized clipped SVG retained in PNG + PDF capture')
            page.close()

            page=build_page(browser)
            page.evaluate("window.revokeFinalPdf=true")
            recovered=run_capture(page,'pdf')
            assert recovered['result']['phase']=='Completed',recovered['result']
            assert recovered['pdf'] and not recovered['pngs'] and len(recovered['pagesOnly'])>=3
            assert page.evaluate('window.permissionChecks')==2
            assert page.evaluate('window.pdfSaveAttempts')==2
            assert page.evaluate('window.savedPdf.dataUrl===window.pendingPdf')
            print('E2E final PDF permission renewal retries identical encoded bytes without another screenshot')
            page.close()

            page=build_page(browser)
            page.evaluate("window.revokeFinalPdf=true;window.cancelDuringPermissionWait=true")
            cancelled_wait=run_capture(page,'pdf')
            assert cancelled_wait['result']['phase']=='Cancelled',cancelled_wait['result']
            assert cancelled_wait['pdf'] is None and page.evaluate('window.pdfSaveAttempts')==1
            print('E2E cancellation while awaiting folder permission does not save or recapture')
            page.close()

            page=build_page(browser)
            page.evaluate("""() => {
              const add=notesPdf.Writer.prototype.addCanvas;
              let calls=0;
              notesPdf.Writer.prototype.addCanvas=async function(...args) {
                if(++calls===2) throw new Error('Simulated PDF compression limit');
                return add.call(this,...args);
              };
            }""")
            midway=run_capture(page,'both')
            assert midway['result']['phase']=='Failed' and len(midway['pngs'])==2,midway['result']
            assert midway['pngs'][-1]['filename'].endswith('/2.png') and midway['pdf'] is None
            print('E2E mid-capture PDF compression failure retains the triggering PNG page')
            page.close()

            page=build_page(browser)
            cancelled=run_capture(page,'both',cancel=True)
            assert cancelled['result']['phase']=='Cancelled',cancelled['result']
            assert len(cancelled['pngs'])>=1 and cancelled['pdf'] is None
            print('E2E cancellation interrupts after first saved page')
            page.close()

            page=build_page(browser)
            unsupported=run_capture(page,'both',structured='markdown')
            assert unsupported['result']['phase']=='Failed' and unsupported['screens']==0,unsupported['result']
            assert 'no recoverable TeX' in unsupported['result']['message']
            page.close()
            print('E2E structured export rejects unsupported equations before taking screenshots')

            page=build_page(browser)
            page.evaluate("""() => {
              const formula=document.querySelector('.katex-display');
              formula.innerHTML='<span class="katex"><math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">\\\\nabla_\\\\theta J</annotation></semantics></math></span>';
              const image=document.querySelector('img');
              const canvas=document.createElement('canvas');canvas.width=230;canvas.height=75;
              const context=canvas.getContext('2d');context.fillStyle='#ffdb15';context.fillRect(0,0,230,75);
              context.fillStyle='#3069b9';context.fillRect(40,20,40,30);
              image.src=canvas.toDataURL('image/png');
            }""")
            exported=run_capture(page,'both',structured='markdown')
            assert exported['result']['phase']=='Completed',exported['result']
            assert exported['markdown'] and 'یادگیری عمیق' in exported['markdown']
            assert '```' in exported['markdown'] and '| Architecture |' in exported['markdown']
            assert '$$' in exported['markdown'] and '![vector demo](data:image/png;base64,' in exported['markdown']
            assert exported['pdf'] and len(exported['pngs'])>=3
            print('E2E PNG + PDF + Markdown academic capture passed')
            page.close()

            page=build_page(browser)
            reviewed=run_capture(page,'both',review=True)
            assert reviewed['result']['phase']=='Completed',reviewed['result']
            assert [item['filename'].split('/')[-1] for item in reviewed['pngs']]==['1.png','2.png']
            assert int(re.search(rb'/Count (\d+)',base64.b64decode(reviewed['pdf'])).group(1))==2
            print('E2E page review start/end inspection, deselection and consecutive numbering passed')
            page.close()

            page=build_page(browser)
            page.evaluate("""() => {
              const tall=document.createElement('pre');
              tall.textContent=Array.from({length:45},(_,index)=>`long protected code block line ${index+1}`).join(String.fromCharCode(10));
              document.querySelector('article[data-message-author-role="assistant"] .markdown').append(tall);
              window.captureListener({type:'START_CAPTURE',jobId:'e2e',settings:{
                width:800,maxHeight:300,padding:16,startNumber:1,session:'e2e',
                scope:'last',segmentation:'height',format:'png',reviewSections:true
              }},null,()=>{});
            }""")
            page.locator('p[role="alert"]').wait_for(timeout=15000)
            warning=page.locator('p[role="alert"]').inner_text()
            assert 'forced split' in warning.lower(),warning
            page.get_by_role('button',name='Cancel',exact=True).click()
            page.wait_for_function('window.finished !== null',timeout=15000)
            assert page.evaluate('window.finished.phase')=='Cancelled'
            print('E2E forced-split warning displayed and review cancellation passed')
            page.close()

            for mode in ('pdf','both'):
                page=build_page(browser)
                page.evaluate("""() => {
                  const original=notesPdf.Writer.prototype.addCanvas;
                  let calls=0;
                  let tripped=false;
                  notesPdf.Writer.prototype.addCanvas=async function(...args){
                    calls++;
                    if(!tripped && calls===2){tripped=true;throw new notesPdf.PdfVolumeFullError();}
                    return original.call(this,...args);
                  };
                }""")
                result=run_capture(page,mode)
                assert result['result']['phase']=='Completed',result['result']
                assert result['pdf'] is None
                assert len(result['parts'])==2,[{key:part[key] for key in ('part','firstPage','lastPage','final')} for part in result['parts']]
                assert [(part['firstPage'],part['lastPage'],part['final']) for part in result['parts']]==[(1,1,False),(2,3,True)]
                for part in result['parts']:
                    blob=base64.b64decode(part['base64'])
                    assert b'/Count ' + str(part['lastPage']-part['firstPage']+1).encode() in blob
                assert len(result['pngs'])==(0 if mode=='pdf' else 3)
                print(f'E2E {mode} automatic PDF volume rollover retains all pages')
                page.close()
        finally:
            browser.close()
