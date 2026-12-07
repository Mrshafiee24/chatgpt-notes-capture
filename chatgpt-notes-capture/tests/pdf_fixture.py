"""Synthetic, installed-Chrome PDF export smoke test; no user profile or network.

Run with: python tests/pdf_fixture.py
"""
import base64
import re
import struct
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    try:
        page = browser.new_page()
        page.set_content('<meta charset="utf-8"><p>PDF browser fixture</p>')
        page.add_script_tag(path=str(ROOT / "pdf.js"))
        data_url = page.evaluate("""async () => {
          const writer = new notesPdf.Writer();
          for (const [label,color] of [['صفحه اول — Speech AI','#112233'],['Page 2 — ML','#224466']]) {
            const canvas = document.createElement('canvas');
            canvas.width = 320; canvas.height = 140;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,320,140);
            ctx.fillStyle = color; ctx.fillRect(0,0,320,15);
            ctx.fillStyle = '#111111'; ctx.font = '20px sans-serif';
            ctx.fillText(label,16,75);
            await writer.addCanvas(canvas);
          }
          return writer.toDataUrl();
        }""")
        assert data_url.startswith("data:application/pdf;base64,")
        pdf = base64.b64decode(data_url.split(",", 1)[1])
        assert pdf.startswith(b"%PDF-1.4\n")
        assert b"/Count 2" in pdf
        assert b"/Subtype /Image" in pdf
        # Confirm the browser can hold the exported document as a PDF Blob.
        rendered = page.evaluate("""async (url) => {
          const bytes = Uint8Array.from(atob(url.split(',')[1]), c=>c.charCodeAt(0));
          const blob = new Blob([bytes],{type:'application/pdf'});
          return {size:blob.size,header:new TextDecoder().decode(bytes.slice(0,8))};
        }""", data_url)
        assert rendered["size"] == len(pdf) and rendered["header"].startswith("%PDF-1.4")
        print(f"Chrome PDF encoding fixture passed: 2 pages, {len(pdf)} bytes")

        # Run the actual content capture script against a synthetic 2x Chrome
        # screenshot. Verify the PDF keeps detail and PNG stays CSS-sized.
        page.set_viewport_size({"width": 1100, "height": 800})
        page.set_content('<article id="source"><h2>Speech AI</h2><p>یادگیری عمیق و Deep Learning</p></article>')
        page.evaluate("""() => {
          const screenshot = document.createElement('canvas');
          screenshot.width=2200; screenshot.height=1600;
          const ctx=screenshot.getContext('2d');
          ctx.fillStyle='#fff';ctx.fillRect(0,0,2200,1600);
          ctx.fillStyle='#101010';ctx.fillRect(0,0,2000,4);
          window.captureScreenshot=screenshot.toDataURL('image/png');
          window.chrome={runtime:{
            onMessage:{addListener(fn){window.captureListener=fn;}},
            async sendMessage(message){
              if(message.type==='WAIT_VISIBLE')return {ready:true};
              if(message.type==='CAPTURE_SCREEN')return {dataUrl:window.captureScreenshot};
              if(message.type==='SAVE_PDF')window.pdfOutput=message.dataUrl;
              if(message.type==='SAVE_PNG')window.pngOutput=message.dataUrl;
              if(message.type==='JOB_FINISHED')window.captureFinished=message.result;
              return {ok:true};
            }
          }};
          window.notesConversation={prepare:async()=>({snapshot:[{content:document.querySelector('#source')}],loaded:1}),assertUnchanged(){}};
          window.notesRender={cloneReply:source=>({clone:source.cloneNode(true),background:'#ffffff'}),waitForAssets:async()=>{},assertNoOverflow(){}};
        }""")
        for script in ("segment.js", "pdf.js", "content.js"):
            page.add_script_tag(path=str(ROOT / script))
        page.evaluate("""() => window.captureListener({type:'START_CAPTURE',jobId:'test-pdf',settings:{
          width:500,maxHeight:1350,startNumber:1,padding:24,
          session:'test',scope:'last',segmentation:'height',format:'both'
        }},null,()=>{})""")
        page.wait_for_function('window.captureFinished !== undefined', timeout=15000)
        result = page.evaluate('''() => ({result:window.captureFinished,pdf:window.pdfOutput,png:window.pngOutput})''')
        assert result["result"]["phase"] == "Completed", result["result"]
        image = base64.b64decode(result["png"].split(",", 1)[1])
        assert struct.unpack(">I", image[16:20])[0] == 500
        high_res_pdf = base64.b64decode(result["pdf"].split(",", 1)[1])
        assert re.search(rb"/Subtype /Image /Width 1000 /Height [0-9]+", high_res_pdf)
        assert b"/MediaBox [0 0 375.00 " in high_res_pdf
        print("Chrome 2x screenshot -> PDF at 1000px, PNG at 500px: passed")
    finally:
        browser.close()
