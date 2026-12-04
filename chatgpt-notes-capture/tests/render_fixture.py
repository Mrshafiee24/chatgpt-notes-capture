"""Local synthetic rendering regression test using installed Google Chrome.

No ChatGPT login, network, or personal browser profile is used.
Run with: python tests/render_fixture.py
"""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

HTML = '''<!doctype html><meta charset="utf-8"><style>
body { background:#202020; color:#eee; font:18px Arial; }
.conversation { direction:rtl; text-align:right; width:600px; }
.conversation .formula { direction:ltr; unicode-bidi:isolate; text-align:center; }
.conversation p { color:rgb(200, 220, 240); }
table { border-collapse:collapse; } td { border:1px solid #aaa; }
pre { white-space:pre; } .wide { width:900px; }
</style><main class="conversation"><article id="source">
<h2>یادگیری ماشین</h2><p>تابع خطا و Gradient Descent</p>
<div class="formula katex-display">L = (y − ŷ)²</div>
<table><tr><td>ویژگی</td><td>Feature</td></tr></table>
<pre><code>'''+('long_identifier_'*50)+'''</code></pre>
<canvas width="40" height="30"></canvas>
</article></main><script>const c=document.querySelector('canvas').getContext('2d');c.fillStyle='red';c.fillRect(0,0,40,30);</script>'''

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    try:
        page = browser.new_page(viewport={'width': 1100, 'height': 800})
        page.set_content(HTML)
        page.add_script_tag(path=str(ROOT / 'render.js'))
        result = page.evaluate('''async () => {
          const source=document.querySelector('#source');
          const {clone,background}=notesRender.cloneReply(source);
          clone.id='copy';clone.style.width='600px';document.body.append(clone);
          await notesRender.waitForAssets(clone);
          notesRender.assertNoOverflow(clone);
          const check = {direction:getComputedStyle(clone).direction,
            align:getComputedStyle(clone).textAlign,
            mathDirection:getComputedStyle(clone.querySelector('.formula')).direction,
            textColor:getComputedStyle(clone.querySelector('p')).color,
            background, canvasPixel:[...clone.querySelector('canvas').getContext('2d').getImageData(1,1,1,1).data],
            codeWrap:getComputedStyle(clone.querySelector('pre')).whiteSpace};
          const wide=document.createElement('div');wide.style.width='900px';wide.textContent='wide';clone.append(wide);
          try{notesRender.assertNoOverflow(clone);check.overflowRejected=false;}catch{check.overflowRejected=true;}
          wide.remove();
          const img=document.createElement('img');img.src='data:image/png;base64,invalid';img.width=30;img.height=30;clone.append(img);
          try{await notesRender.waitForAssets(clone,1000);check.brokenImageRejected=false;}catch{check.brokenImageRejected=true;}
          return check;
        }''')
        assert result == {'direction':'rtl','align':'right','mathDirection':'ltr','textColor':'rgb(200, 220, 240)','background':'rgb(32, 32, 32)','canvasPixel':[255,0,0,255],'codeWrap':'pre-wrap','overflowRejected':True,'brokenImageRejected':True}, result
        print('Chrome synthetic rendering fixture passed:', result)
        page.set_content('''<article id="source" style="width:1400px"><div style="display:flex"><div style="min-width:1200px"><p>'''+('long_identifier_'*100)+'''</p><table><tr><td>'''+('long_cell_'*100)+'''</td><td>Other cell</td></tr></table></div></div></article>''')
        page.add_script_tag(path=str(ROOT / 'render.js'))
        page.evaluate('''() => {const {clone}=notesRender.cloneReply(document.querySelector('#source')); clone.style.width='600px';document.body.append(clone);notesRender.assertNoOverflow(clone);}''')
        print('Wide prose, flex and table reflow passed')
        page.goto((ROOT / 'popup.html').as_uri())
        validity=page.evaluate('''() => {const field=document.querySelector('#folder');return ['ML_Notes','ML-Notes','bad/name','bad name'].map(value=>{field.value=value;return field.checkValidity();});}''')
        assert validity == [True,True,False,False], validity
        print('Chrome HTML folder pattern validation passed')
    finally:
        browser.close()
