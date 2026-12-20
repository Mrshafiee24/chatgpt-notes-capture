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
          window.notesRender={
            cloneReply:source=>({clone:source.cloneNode(true),background:'#ffffff'}),
            descendants:root=>root.querySelectorAll('*'),
            waitForAssets:async()=>{},assertNoOverflow(){}
          };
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

        # A4 output is a genuine page size, independent of screenshot pixels.
        page.set_content('<p>True A4 output</p>')
        page.add_script_tag(path=str(ROOT / 'pdf.js'))
        a4_url=page.evaluate('''async () => {
          const writer=new notesPdf.Writer({layout:'a4'});
          const canvas=document.createElement('canvas');canvas.width=800;canvas.height=1130;
          const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,800,1130);
          await writer.addCanvas(canvas);return writer.toDataUrl();
        }''')
        a4_pdf=base64.b64decode(a4_url.split(',',1)[1])
        assert b'/MediaBox [0 0 595.28 841.89]' in a4_pdf
        print('True A4 PDF geometry passed')

        # Exercise the recovery tool with real PNG File objects in Chrome.
        page.goto((ROOT / 'converter.html').as_uri())
        source_png=base64.b64decode(page.evaluate('''() => {
          const c=document.createElement('canvas');c.width=12;c.height=8;
          const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,12,8);
          ctx.fillStyle='#247';ctx.fillRect(1,1,7,5);
          return c.toDataURL('image/png').split(',')[1];
        }'''))
        page.locator('#pngFiles').set_input_files([
          {'name':'2.png','mimeType':'image/png','buffer':source_png},
          {'name':'1.png','mimeType':'image/png','buffer':source_png},
        ])
        page.locator('#layout').select_option('a4')
        page.locator('#buildPdf').click()
        page.locator('#downloadPdf').wait_for(state='visible',timeout=15000)
        converted=page.evaluate('''async () => {
          const data=await fetch(document.querySelector('#downloadPdf').href).then(r=>r.arrayBuffer());
          return {length:data.byteLength,base64:btoa(String.fromCharCode(...new Uint8Array(data)))};
        }''')
        recovered=base64.b64decode(converted['base64'])
        assert b'/Count 2' in recovered
        assert b'/MediaBox [0 0 595.28 841.89]' in recovered
        print(f'PNG-to-PDF recovery in installed Chrome passed: {converted["length"]} bytes')
        # Both builders share the same progress and links; a second build or
        # layout change must not affect a conversion already in progress.
        locked=page.evaluate('''async () => {
          const Original=notesPdf.Writer;
          let unblock,entered;
          const waiting=new Promise(resolve=>unblock=resolve);
          const ready=new Promise(resolve=>entered=resolve);
          let calls=0;
          notesPdf.Writer=class extends Original {
            async addCanvas(...args) {if(++calls===1){entered();await waiting;}return super.addCanvas(...args);}
          };
          document.querySelector('#buildPdf').click();
          await ready;
          const ids=['pngFiles','layout','buildPdf','buildHtml'];
          const disabled=ids.every(id=>document.getElementById(id).disabled);
          document.querySelector('#buildHtml').dispatchEvent(new Event('click'));
          document.querySelector('#layout').value='screen';
          unblock();
          while(document.querySelector('#buildPdf').disabled) await new Promise(resolve=>setTimeout(resolve,10));
          notesPdf.Writer=Original;
          const data=await fetch(document.querySelector('#downloadPdf').href).then(r=>r.arrayBuffer());
          const text=new TextDecoder().decode(data);
          const restored=ids.every(id=>!document.getElementById(id).disabled);
          document.querySelector('#layout').value='a4';
          return {disabled,restored,htmlHidden:document.querySelector('#downloadHtml').hidden,
            a4:text.includes('/MediaBox [0 0 595.28 841.89]')};
        }''')
        assert all(locked.values()),locked
        print('Recovery conversion lock and fixed PDF layout passed')
        page.locator('#pngFiles').set_input_files([
          {'name':'1.png','mimeType':'image/png','buffer':source_png},
          {'name':'3.png','mimeType':'image/png','buffer':source_png},
        ])
        page.locator('#buildPdf').click()
        assert 'Missing page numbers' in page.locator('#builderMessage').inner_text()
        assert page.locator('#downloadPdf').is_hidden()
        print('Missing PNG page recovery guard passed')

        # Force the exact PDF rollover path with a tiny test-only capacity.
        # Production remains capped at 32 MiB per lossless PDF volume.
        page.evaluate('''async () => {
          const Original=notesPdf.Writer;
          const bitmap=await createImageBitmap(document.querySelector('#pngFiles').files[0]);
          const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
          const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0);
          const trial=new Original();await trial.addCanvas(canvas);
          bitmap.close();
          const limit=trial.compressedBytes+1;
          notesPdf.Writer=class extends Original {
            constructor(options) {super({...options,maxCompressedBytes:limit});}
          };
        }''')
        page.locator('#pngFiles').set_input_files([
          {'name':'1.png','mimeType':'image/png','buffer':source_png},
          {'name':'2.PNG','mimeType':'image/png','buffer':source_png},
        ])
        page.locator('#buildPdf').click()
        page.locator('#volumeDownloads').wait_for(state='visible',timeout=15000)
        volume_info=page.evaluate('''async () => {
          const links=[...document.querySelectorAll('#volumeList a')];
          return await Promise.all(links.map(async link=>{
            const buffer=await fetch(link.href).then(response=>response.arrayBuffer());
            const bytes=new Uint8Array(buffer);
            return {name:link.download,label:link.textContent,header:new TextDecoder().decode(bytes.slice(0,8)),length:bytes.length};
          }));
        }''')
        assert [item['name'] for item in volume_info]==['notes_part_001.pdf','notes_part_002.pdf'],volume_info
        assert all(item['header'].startswith('%PDF-1.4') for item in volume_info)
        assert 'pages 1–1' in volume_info[0]['label'] and 'pages 2–2' in volume_info[1]['label']
        print('PNG recovery rolls over to ordered PDF volumes without losing pages')

        # Generate a standalone visual HTML archive from the same PNGs.
        # Verify that a file:// re-open with all network requests denied still
        # displays both images and never executes embedded source scripts.
        page.locator('#pngFiles').set_input_files([
          {'name':'2.PNG','mimeType':'image/png','buffer':source_png},
          {'name':'1.png','mimeType':'image/png','buffer':source_png},
        ])
        page.locator('#buildHtml').click()
        page.locator('#downloadHtml').wait_for(state='visible',timeout=15000)
        standalone=page.evaluate('''async () => {
          const bytes=await fetch(document.querySelector('#downloadHtml').href).then(r=>r.arrayBuffer());
          return new TextDecoder().decode(bytes);
        }''')
        assert standalone.count('data:image/png;base64,')==2
        assert "default-src 'none'" in standalone and "script-src 'none'" in standalone
        assert '<script' not in standalone and 'http://' not in standalone and 'https://' not in standalone
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as temp_dir:
            archive=Path(temp_dir)/'notes.html'
            archive.write_text(standalone,encoding='utf-8')
            offline=browser.new_page()
            requests=[]
            offline.route('**/*',lambda route:(requests.append(route.request.url),route.abort()) if route.request.url.startswith(('http://','https://')) else route.continue_())
            offline.goto(archive.as_uri())
            images=offline.locator('figure.page img')
            assert images.count()==2
            assert all(images.nth(i).evaluate('(image)=>image.complete && image.naturalWidth===12 && image.naturalHeight===8') for i in range(2))
            assert not requests
            offline.close()
        print('Standalone offline HTML preserves both PNG pages with no network or scripts')
        # Header-only fake PNGs must be rejected even when the expected magic
        # bytes and IHDR marker are present: the image cannot be decoded.
        corrupted=b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01'
        page.locator('#pngFiles').set_input_files([{'name':'1.png','mimeType':'image/png','buffer':corrupted}])
        page.locator('#buildHtml').click()
        page.wait_for_function("document.querySelector('#builderState').textContent==='HTML conversion failed'",timeout=15000)
        assert page.locator('#builderState').inner_text()=='HTML conversion failed'
        assert page.locator('#downloadHtml').is_hidden()
        print('Incomplete PNG archive is rejected before HTML export')

        # Multi-page compression smoke test. These are synthetic pages, not an
        # extrapolated guarantee about large live ChatGPT conversations.
        page.set_content('<p>PDF multi-page compression smoke test</p>')
        page.add_script_tag(path=str(ROOT / 'pdf.js'))
        bulk=page.evaluate('''async () => {
          const writer=new notesPdf.Writer({layout:'a4'});
          const canvas=document.createElement('canvas');canvas.width=800;canvas.height=1130;
          const ctx=canvas.getContext('2d');const start=performance.now();
          for(let index=0;index<20;index++) {
            ctx.fillStyle='#fff';ctx.fillRect(0,0,800,1130);
            ctx.fillStyle='#123456';ctx.font='20px sans-serif';
            for(let row=0;row<30;row++)ctx.fillText(`Page ${index+1} section ${row} / تست فارسی`,25,35+row*34);
            await writer.addCanvas(canvas);
          }
          const pdf=writer.toBytes();return {size:pdf.length,pages:writer.pages.length,elapsedMs:performance.now()-start};
        }''')
        assert bulk['pages']==20 and bulk['size']>1000,bulk
        print('20-page Chrome PDF smoke test passed:', bulk)
    finally:
        browser.close()
