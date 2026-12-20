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
        popup=page.evaluate('''() => ({startTop:document.querySelector('#startBtn').getBoundingClientRect().top,
          advancedClosed:!document.querySelector('#advancedSettings').open,
          format:document.querySelector('#format').value})''')
        assert popup['startTop'] < 390 and popup['advancedClosed'] and popup['format']=='png', popup
        page.locator('#advancedSettings summary').click()
        page.locator('#pdfLayout').select_option('a4')
        assert page.locator('#width').input_value() == '800'
        assert page.locator('#height').input_value() == '1130'
        print('Compact popup and A4 capture preset passed:',popup)
        page.locator('#scope').select_option('range')
        assert page.locator('#rangeFields').is_visible()
        page.locator('#scope').select_option('last')
        assert not page.locator('#rangeFields').is_visible()
        print('Loaded reply range controls passed')
        page.goto((ROOT / 'folder.html').as_uri()+'?session=Test_2026')
        folders=page.evaluate('''async () => {
          window.chrome={storage:{local:{async get(){return {captureDestination:{id:'valid-folder',name:'Notes'}};}}}};
          window.notesOutput={
            validSession:s=>s==='Test_2026',
            validFolderId:s=>typeof s==='string' && s.length>0,
            lookup:async()=>({kind:'directory'}),
            sessionDirectory:async()=>({async *entries(){
              for(const name of ['2.png','notes.pdf','1.png','unrelated.txt']) {
                yield [name,{kind:'file',getFile:async()=>new File(['test'],name)}];
              }
            }})
          };
          await loadExisting();
          return [...document.querySelectorAll('#sessionList li')].map(e=>e.textContent);
        }''')
        assert len(folders)==3 and folders[0].startswith('Open 1.png') and folders[1].startswith('Open 2.png') and folders[2].startswith('Open notes.pdf'), folders
        print('Chosen-folder session file browser passed')
        # Regression cases from actual capture bugs. All checks use the
        # installed Chrome layout engine, with no ChatGPT account or network.
        page.set_content('''<style>
          .chat .prefix::before { content:"★"; color:rgb(8, 24, 48); font-weight:bold; }
          .chat img { width:320px; height:100px; object-fit:cover; }
        </style><main class="chat" style="background:rgba(20,40,60,.5)">
          <article id="source" style="width:340px">
            <h2 style="margin-top:40px">Important first heading</h2>
            <p class="prefix">A generated icon and Persian text: یادگیری ماشین</p>
            <label><input type="checkbox" checked disabled> Done</label>
            <label><input type="checkbox" disabled> Pending</label>
            <img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'%3E%3Crect width='20' height='20' fill='red'/%3E%3C/svg%3E">
          </article></main>''')
        page.add_script_tag(path=str(ROOT / 'render.js'))
        regression = page.evaluate('''() => {
          const source=document.querySelector('#source');
          const {clone,background}=notesRender.cloneReply(source);
          const overlay=document.createElement('div');
          overlay.style.cssText='position:fixed;left:0;top:0;width:170px;height:800px';
          clone.style.cssText+=';width:170px!important;margin:0!important;padding:0!important;display:flow-root!important';
          overlay.append(clone);document.body.append(overlay);
          const root=clone.getBoundingClientRect();
          const last=clone.querySelector('img').getBoundingClientRect();
          const pseudo=getComputedStyle(clone.querySelector('.prefix'),'::before').content;
          const checks=[...clone.querySelectorAll('span[role="img"]')].map(e=>e.textContent);
          const img=clone.querySelector('img');
          const imageHeight=img.getBoundingClientRect().height;
          notesRender.assertNoOverflow(clone);
          const value={marginContained:last.bottom<=root.bottom+1,
            pseudo,checks,imageHeight,objectFit:getComputedStyle(img).objectFit,
            background,rootHeight:root.height};
          overlay.remove();
          return value;
        }''')
        assert regression['marginContained'], regression
        assert regression['pseudo'] == '"★"', regression
        assert regression['checks'] == ['☑','☐'], regression
        assert abs(regression['imageHeight'] - 53.125) < 2, regression
        assert regression['objectFit'] == 'cover', regression
        assert regression['background'] == 'rgb(138, 148, 158)', regression
        print('Margin, CSS pseudo, task checkbox, image crop and translucent background regression passed')

        # A translucent root should paint exactly once above the opaque
        # ancestor backdrop, without being pre-composited into that backdrop.
        page.set_content('''<div style="background:rgb(200, 200, 200)">
          <article id="source" style="background:rgba(20,40,60,.5)">Text</article>
        </div>''')
        page.add_script_tag(path=str(ROOT / 'render.js'))
        color=page.evaluate('''() => {
          const source=document.querySelector('#source');
          const {clone,background}=notesRender.cloneReply(source);
          const frame=document.createElement('div');frame.style.background=background;
          frame.append(clone);document.body.append(frame);
          return {background,alpha:getComputedStyle(clone).backgroundColor};
        }''')
        assert color['background']=='rgb(200, 200, 200)' and color['alpha']=='rgba(20, 40, 60, 0.5)',color
        print('Translucent source background composites only once')

        page.set_content('<article id="source" style="width:320px;height:40px"><div style="height:150px">Clipped child</div></article>')
        page.add_script_tag(path=str(ROOT / 'render.js'))
        overflow=page.evaluate('''() => {
          const clone=notesRender.cloneReply(document.querySelector('#source')).clone;
          document.body.append(clone);
          try{notesRender.assertNoOverflow(clone);return false;}
          catch(error){return /Vertical overflow/.test(error.message);}
        }''')
        assert overflow, 'Vertical overflow was silently accepted'
        print('Vertical overflow regression passed')

        # Hidden accessibility duplicates have scroll geometry but no ink.
        # KaTeX's visible HTML branch intentionally uses aria-hidden=true.
        page.set_content('''<style>
          .chat .katex-mathml {position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(1px,1px,1px,1px);white-space:nowrap;}
          .chat .sr-only {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}
          .nowrap-content {white-space:nowrap;}
        </style><main class="chat"><article id="source" style="width:1100px;position:relative">
          <p>فرمول <span class="katex"><span class="katex-mathml"><span style="display:inline-block;width:193px">Accessible equation</span></span><span class="katex-html" aria-hidden="true">∇θJ</span></span></p>
          <span class="sr-only"><span style="display:inline-block;width:1400px">Accessible label</span></span>
          <p><span id="long-prose">'''+('long_identifier_'*100)+'''</span></p>
        </article></main>''')
        page.add_script_tag(path=str(ROOT / 'render.js'))
        result=page.evaluate('''() => {
          const source=document.querySelector('#source');
          const {clone}=notesRender.cloneReply(source);
          clone.style.width='1100px';document.body.append(clone);
          notesRender.assertNoOverflow(clone);
          const check={hiddenMath:getComputedStyle(clone.querySelector('.katex-mathml')).display,
            hiddenLabel:getComputedStyle(clone.querySelector('.sr-only')).display,
            visibleMath:clone.querySelector('.katex-html').getBoundingClientRect().width>0,
            originalUnchanged:getComputedStyle(source.querySelector('.katex-mathml')).display!=='none',
            wrapping:getComputedStyle(clone.querySelector('#long-prose')).overflowWrap};
          const outside=document.createElement('span');outside.style.cssText='position:absolute;left:1050px;top:10px;width:193px;height:20px';outside.textContent='Visible content';clone.append(outside);
          try{notesRender.assertNoOverflow(clone);check.outsideRejected=false;}catch(error){check.outsideRejected=/extends 143px outside/.test(error.message);}
          outside.remove();
          const clipped=document.createElement('span');clipped.style.cssText='display:block;width:60px;height:20px;overflow:hidden;white-space:nowrap';clipped.innerHTML='<span style="display:inline-block;width:193px">Visible clipped text</span>';clone.append(clipped);
          try{notesRender.assertNoOverflow(clone);check.clippingRejected=false;}catch(error){check.clippingRejected=/Horizontal clipping in span: 193px/.test(error.message);}
          return check;
        }''')
        assert result=={'hiddenMath':'none','hiddenLabel':'none','visibleMath':True,'originalUnchanged':True,'wrapping':'anywhere','outsideRejected':True,'clippingRejected':True},result
        print('Hidden accessibility duplicates, visible KaTeX, inline wrapping and real horizontal clipping regression passed')

        # A clipped SVG path can have a huge geometric bounding box while
        # painting only within its viewport. Reproduce the reported 7222px
        # excess at 1100px, plus KaTeX's wide stretchy-accent SVG wrapper.
        page.set_content('''<style>
          body {margin:0;background:white}
          .chat .hide-tail {overflow:hidden}
          .chat .visible-svg {overflow:visible}
        </style><main class="chat"><article id="source" style="width:1100px;height:120px;position:relative;background:white">
          <svg width="220" height="28" viewBox="0 0 220 28" style="display:block">
            <defs><path id="unused" d="M0 0H12000V28H0Z"/></defs>
            <path id="long-path" d="M0 0H8322V28H0Z" fill="#d00000"/>
          </svg>
          <span class="katex"><span class="hide-tail" style="display:block;position:relative;width:120px;height:28px">
            <svg width="8322" height="28" viewBox="0 0 8322 28" style="display:block">
              <path d="M0 0H8322V28H0Z" fill="#009900"/>
            </svg>
          </span></span>
          <svg width="100" height="20" style="display:block;overflow:visible"><svg width="100" height="20" viewBox="0 0 100 20" style="overflow:hidden"><path d="M0 0H8322V9000H0Z" fill="blue"/></svg></svg>
        </article></main>''')
        page.add_script_tag(path=str(ROOT / 'render.js'))
        geometry=page.evaluate('''() => {
          const source=document.querySelector('#source');
          const bounds=source.getBoundingClientRect();
          const excess=source.querySelector('#long-path').getBoundingClientRect().right-bounds.right;
          const clone=notesRender.cloneReply(source).clone;
          clone.id='svg-copy';document.body.append(clone);
          notesRender.assertNoOverflow(clone);
          const wrapper=clone.querySelector('.hide-tail');
          const mathSvg=wrapper.querySelector('svg');
          const effective=notesRender.visualBounds(mathSvg,clone);
          const check={excess,mathWidth:effective.width,clipPreserved:getComputedStyle(wrapper).overflowX==='hidden',
            definitionsSkipped:notesRender.visualBounds(clone.querySelector('defs path'),clone)===null};
          function rejected(element,pattern) {
            clone.append(element);
            try {notesRender.assertNoOverflow(clone);return false;}
            catch(error){return pattern.test(error.message);}
            finally {element.remove();}
          }
          const svg=(width,height,style,path)=> {
            const node=document.createElementNS('http://www.w3.org/2000/svg','svg');
            node.setAttribute('width',width);node.setAttribute('height',height);
            node.style.cssText=style;
            const p=document.createElementNS(node.namespaceURI,'path');p.setAttribute('d',path);node.append(p);
            return node;
          };
          check.visiblePathRejected=rejected(svg(220,28,'position:absolute;left:0;top:80px;overflow:visible','M0 0H8322V28H0Z'),/Horizontal overflow in path/);
          check.wideViewportRejected=rejected(svg(1200,28,'position:absolute;left:0;top:80px;overflow:hidden','M0 0H1200V28H0Z'),/Horizontal overflow in svg/);
          check.verticalPathRejected=rejected(svg(220,28,'position:absolute;left:0;top:80px;overflow:visible','M0 0H220V9000H0Z'),/Vertical overflow/);
          const text=document.createElement('span');
          text.style.cssText='position:absolute;left:0;top:80px;width:60px;height:20px;display:block;overflow:hidden;white-space:nowrap';
          text.textContent='This ordinary clipped text must still be rejected.';
          check.textClippingRejected=rejected(text,/Horizontal clipping/);
          return check;
        }''')
        assert geometry=={'excess':7222,'mathWidth':120,'clipPreserved':True,'definitionsSkipped':True,'visiblePathRejected':True,'wideViewportRejected':True,'verticalPathRejected':True,'textClippingRejected':True},geometry
        # The source and cloned painted pixels must match, not just pass
        # geometry validation. This also catches accidentally hidden artwork.
        assert page.locator('#source').screenshot()==page.locator('#svg-copy').screenshot(), 'Clipped SVG pixels changed'
        print('SVG 7222px overflow regression, KaTeX stretchy clipping, nested SVG, visible overflow and pixel comparison passed')
        page.set_content("""<article id="source"><div class="cm-editor"><div class="cm-content" contenteditable="true"><span style="color:rgb(200,40,90)">import torch</span><div>return self.network(state)</div></div></div><div contenteditable="true">private draft</div><pre><code>torch.Size([32, 2])</code></pre></article>""")
        page.add_script_tag(path=str(ROOT / 'render.js'))
        result=page.evaluate("""() => {
          const source=document.querySelector('#source');
          const clone=notesRender.cloneReply(source).clone;
          document.body.append(clone);
          const code=clone.querySelector('.cm-content');
          return {text:code?.textContent, color:code&&getComputedStyle(code.querySelector('span')).color,
            editable:clone.querySelector('[contenteditable]')!==null,
            draft:clone.textContent.includes('private draft'),
            simple:clone.querySelector('pre').textContent};
        }""")
        assert result=={'text':'import torchreturn self.network(state)','color':'rgb(200, 40, 90)','editable':False,'draft':False,'simple':'torch.Size([32, 2])'},result
        print('Editable code surface preservation and private draft exclusion passed')
    finally:
        browser.close()
