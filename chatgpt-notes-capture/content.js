"use strict";

(() => {
  if (globalThis.__notesCaptureListenerInstalled) return;
  globalThis.__notesCaptureListenerInstalled = true;
  let running = false;
  let cancelled = false;
  let jobId = null;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function rpc(type, extras = {}) {
    const message={type,jobId,...extras};
    for (;;) {
      const result = await chrome.runtime.sendMessage(message);
      if(result?.code==='FOLDER_PERMISSION_REQUIRED' && ['SAVE_PNG','SAVE_PDF','SAVE_PDF_PART','SAVE_MARKDOWN'].includes(type)) {
        // Retain the encoded payload here; only small status messages cross
        // the worker while waiting. The user can authorize in the popup
        // without repeating a capture or regenerating the PDF.
        for (;;) {
          if(cancelled) throw new Error('Cancelled');
          await sleep(1000);
          if(cancelled) throw new Error('Cancelled');
          const access=await rpc('WAIT_FOLDER_ACCESS');
          if(access.ready) break;
        }
        if(cancelled) throw new Error('Cancelled');
        continue;
      }
      if (!result || result.error) throw new Error(result?.error || 'Capture worker did not respond');
      return result;
    }
  }
  function layoutBoundaries(content) {
    const root = content.getBoundingClientRect();
    const boundaries = [Math.ceil(root.height)];
    const protectedRanges = [];
    const sectionStarts = [];
    const elements=[...notesRender.descendants(content)];
    const sections = elements.filter(el=>el.matches('h2') && !el.closest('blockquote,table,li,pre,figure') && el.getBoundingClientRect().height>0);
    for (const heading of sections) {
      // Include introductory material and initial padding in the first section.
      if (heading === sections[0] && !elements.some(el=>el.matches('p,h1,h3,pre,table,figure') && el.getBoundingClientRect().height>0 && el.getBoundingClientRect().bottom<=heading.getBoundingClientRect().top)) continue;
      sectionStarts.push(Math.floor(heading.getBoundingClientRect().top-root.top));
    }
    const selector = 'h1,h2,h3,h4,h5,h6,p,li,pre,table,blockquote,figure,hr,.katex-display,ul,ol,img,svg,canvas';
    const protectedSelector = 'p,li,pre,table,blockquote,figure,.katex-display,img,svg,canvas';
    for (const el of elements.filter(node=>node.matches(selector) || node.shadowRoot)) {
      const rect = notesRender.visualBounds ? notesRender.visualBounds(el,content) : el.getBoundingClientRect();
      if (!rect || !rect.width || !rect.height) continue;
      const top = Math.floor(rect.top - root.top);
      const bottom = Math.ceil(rect.bottom - root.top);
      if (bottom > 0 && bottom <= Math.ceil(root.height)) boundaries.push(bottom);
      if (el.matches(protectedSelector) || (el.shadowRoot && [...notesRender.descendants(el.shadowRoot)].some(node=>node.matches('svg,canvas,img')))) protectedRanges.push({start:top,end:bottom});
      if (el.matches('h1,h2,h3,h4,h5,h6') && el.nextElementSibling) {
        const next = el.nextElementSibling;
        const first = next.matches('ul,ol') ? next.querySelector('li') || next : next;
        const end = Math.ceil(first.getBoundingClientRect().bottom-root.top);
        if (end > bottom) protectedRanges.push({start:top,end});
      }
    }
    for (const el of content.children) {
      const rect = el.getBoundingClientRect();
      boundaries.push(Math.ceil(rect.bottom - root.top));
    }
    return {boundaries,protectedRanges,sectionStarts};
  }
  function setupOverlay(source, width, viewportHeight, padding, graphicSnapshots=null) {
    const {clone:content,background} = notesRender.cloneReply(source,graphicSnapshots);
    const overlay = document.createElement('div');
    overlay.id = 'notes-capture-overlay';
    overlay.style.cssText = 'position:fixed!important;inset:0!important;z-index:2147483647!important;background:white!important;overflow:hidden!important;pointer-events:auto!important;';
    const frame = document.createElement('div');
    frame.style.cssText = `position:absolute!important;left:0!important;top:0!important;width:${width}px!important;height:${viewportHeight}px!important;overflow:hidden!important;background:white!important;`;
    overlay.style.setProperty('background',background,'important');
    frame.style.setProperty('background',background,'important');
    content.style.cssText += `;box-sizing:border-box!important;width:${width}px!important;max-width:none!important;margin:0!important;padding:0 ${padding}px!important;overflow:visible!important;position:relative!important;`;
    // A block formatting context contains the first child's top margin;
    // otherwise its ink can begin below y=0 but root.height omits the margin.
    if(getComputedStyle(source).display==='block') content.style.setProperty('display','flow-root','important');
    frame.append(content);
    overlay.append(frame);
    document.documentElement.append(overlay);
    return {overlay, frame, content, background};
  }
  async function decode(dataUrl) {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    return image;
  }
  async function captureReply(source, settings, sequence, setProgress, verifySource, replyNumber, pdfWriter) {
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const dpr = window.devicePixelRatio;
    const assertViewport = () => {
      if (cancelled) throw new Error('Cancelled');
      if (window.innerWidth !== viewportW || window.innerHeight !== viewportH || window.devicePixelRatio !== dpr) throw new Error('Viewport or zoom changed during capture');
      if (!source.isConnected) throw new Error('Source reply is no longer loaded');
      verifySource();
    };
    async function waitVisible() {
      for (;;) {
        assertViewport();
        const status=await rpc('WAIT_VISIBLE',{hidden:document.visibilityState!=='visible'});
        if(status.ready && document.visibilityState==='visible') return;
        await sleep(500);
      }
    }
    if (settings.width > viewportW) throw new Error(`Chrome viewport is ${viewportW}px wide; increase window width to at least ${settings.width}px`);
    if (viewportH < 300) throw new Error('Chrome viewport is too short (minimum 300px)');
    const padding=settings.padding??24;
    // A cloned SVG/Canvas can lose its paint even while retaining its layout
    // box. Capture large rendered graphics from the live page before moving
    // anything into the overlay; ordinary text, equations and inline icons
    // retain the existing DOM cloning path.
    const graphicSnapshots=new Map();
    const graphicSelector='svg,canvas,figure,[role="img"],.recharts-wrapper,.recharts-responsive-container,[data-chart]';
    const candidates=[...notesRender.descendants(source)].filter(el=>{
      if(!el.matches(graphicSelector)) return false;
      if(el.closest('.katex,.katex-display,math') || el.parentElement?.closest('svg')) return false;
      const computed=getComputedStyle(el),rect=el.getBoundingClientRect();
      return computed.display!=='none' && computed.visibility!=='hidden' &&
        rect.width>=160 && rect.height>=85;
    });
    const candidateSet=new Set(candidates);
    const graphics=candidates.filter(el=>{
      for(let parent=el.parentElement||el.getRootNode().host;parent;parent=parent.parentElement||parent.getRootNode().host)
        if(candidateSet.has(parent)) return false;
      return true;
    });
    if(graphics.length>50) throw new Error('Too many graphical regions (over 50) in one reply; capture fewer sections at once');
    if(graphics.length) {
      const scrollerCandidates=new Set([document.scrollingElement]);
      for(const graphic of graphics) {
        for(let parent=graphic.parentElement||graphic.getRootNode().host;parent;parent=parent.parentElement||parent.getRootNode().host) scrollerCandidates.add(parent);
      }
      const scrollers=[...scrollerCandidates].filter(el=>el && (el.scrollHeight>el.clientHeight || el.scrollWidth>el.clientWidth));
      const savedScroll=scrollers.map(el=>({el,left:el.scrollLeft,top:el.scrollTop}));
      try {
        // The worker permits only Capturing/Saving in SET_STATUS. The job is
        // already capturing; source-graphic preservation is part of that phase.
        await rpc('SET_STATUS',{status:{phase:'Capturing',message:`Preserving ${graphics.length} rendered graphic(s)`}});
        for(const graphic of graphics) {
          await waitVisible();
          graphic.scrollIntoView({behavior:'auto',block:'center',inline:'nearest'});
          // IntersectionObserver-based chart rendering and animation need time
          // to paint once the real source is inside the viewport.
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          await sleep(650);
          await waitVisible();
          const rect=graphic.getBoundingClientRect();
          if(rect.width>viewportW-4 || rect.height>viewportH-96 ||
            rect.left<1 || rect.right>viewportW-1 || rect.top<1 || rect.bottom>viewportH-1) {
            throw new Error(`A graphical region (${Math.ceil(rect.width)} × ${Math.ceil(rect.height)}px) cannot fit visibly in the browser window. Maximize Chrome or reduce zoom, then retry.`);
          }
          let screenshot;
          for(;;) {
            await waitVisible();
            screenshot=await rpc('CAPTURE_SCREEN');
            if(!screenshot.paused) break;
          }
          const image=await decode(screenshot.dataUrl);
          assertViewport();
          const scale=image.width/viewportW;
          if(Math.abs(image.height-viewportH*scale)>2) throw new Error('Graphic source screenshot changed dimensions');
          const x=Math.round(rect.left*scale),y=Math.round(rect.top*scale);
          const w=Math.round(rect.right*scale)-x,h=Math.round(rect.bottom*scale)-y;
          if(w<1 || h<1 || x<0 || y<0 || x+w>image.width || y+h>image.height) throw new Error('Graphic lies outside the visible screenshot');
          const cropped=document.createElement('canvas');
          cropped.width=w;cropped.height=h;
          const context=cropped.getContext('2d',{willReadFrequently:true});
          if(!context) throw new Error('Could not prepare graphic image');
          context.drawImage(image,x,y,w,h,0,0,w,h);
          // Reject a uniformly blank graphical region instead of exporting
          // a successful-looking PDF with an empty chart.
          const pixels=context.getImageData(0,0,w,h).data;
          let painted=false;
          for(let i=4;i<pixels.length;i+=4) {
            if(Math.abs(pixels[i]-pixels[0])+Math.abs(pixels[i+1]-pixels[1])+Math.abs(pixels[i+2]-pixels[2])>24) {painted=true;break;}
          }
          if(!painted) {
            // A solid-color graphic is valid if it differs from the adjacent
            // page background (e.g. a heatmap or a filled SVG).
            const adjacent=document.createElement('canvas');
            adjacent.width=adjacent.height=1;
            const sample=adjacent.getContext('2d');
            sample.drawImage(image,x-1,y+Math.floor(h/2),1,1,0,0,1,1);
            const bg=sample.getImageData(0,0,1,1).data;
            if(Math.abs(pixels[0]-bg[0])+Math.abs(pixels[1]-bg[1])+Math.abs(pixels[2]-bg[2])<=24)
              throw new Error('A graphical region is blank in the source screenshot. Wait for the chart to render and retry.');
          }
          graphicSnapshots.set(graphic,{bitmap:cropped,width:rect.width,height:rect.height});
          verifySource();
        }
      } finally {
        for(const {el,left,top} of savedScroll.reverse()) {el.scrollLeft=left;el.scrollTop=top;}
      }
    }
    let captureSetup;
    try {captureSetup=setupOverlay(source, settings.width, viewportH,padding,graphicSnapshots);}
    finally {
      for(const item of graphicSnapshots.values()) item.bitmap.width=item.bitmap.height=0;
      graphicSnapshots.clear();
    }
    const {overlay, content, background} = captureSetup;
    try {
      await notesRender.waitForAssets(content);
      notesRender.freezeAnimations?.(content);
      notesRender.assertNoOverflow(content);
      const height = Math.ceil(content.getBoundingClientRect().height);
      if (height <= 0 || height > 250000) throw new Error('Reply height is invalid or exceeds the 250,000 CSS-pixel safety limit');
      const layout = layoutBoundaries(content);
      const origin=content.getBoundingClientRect();
      const preservedGraphics=[...notesRender.descendants(content)].filter(el=>el.matches('canvas[data-nc-rasterized]')).map(bitmap=>{
        const rect=bitmap.getBoundingClientRect();
        return {bitmap,x:rect.left-origin.left,y:rect.top-origin.top,width:rect.width,height:rect.height};
      });
      let plans = planSegments(height, layout.boundaries, settings.maxHeight-2*padding, 0.35, layout.protectedRanges, settings.segmentation === 'height' ? [] : layout.sectionStarts).map((plan,index)=>({...plan,page:index+1}));
      if(settings.reviewSections) {
        // Review the actual measured plan in the page, not the short-lived popup.
        plans=await reviewPlans(overlay,plans,content,background,padding,replyNumber);
        assertViewport();
      }
      await rpc('SET_STATUS',{status:{phase:'Capturing',currentReplyPages:plans.length,currentReplyDone:0,message:`Reply ${replyNumber}: ${plans.length} page(s) selected`}});
      // Retain one viewport tile and one output canvas at a time.
      let scale = null;
      let tile = null;
      async function getTile(y) {
        if (tile?.y === y) return tile;
        tile = null;
        let screenshot;
        for (;;) {
          await waitVisible();
          content.style.transform = `translateY(-${y}px)`;
          // Hidden tabs suspend animation frames; bound the paint wait so the
          // visibility handshake can publish Paused instead of hanging.
          await Promise.race([new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))),sleep(300)]);
          await sleep(650); // captureVisibleTab is rate limited by Chrome.
          await waitVisible();
          screenshot=await rpc('CAPTURE_SCREEN');
          if(!screenshot.paused) break;
        }
        const image = await decode(screenshot.dataUrl);
        assertViewport();
        const thisScale = image.width / viewportW;
        if (Math.abs(image.height - viewportH * thisScale) > 2) throw new Error('Screenshot dimensions do not match viewport');
        if (scale === null) scale = thisScale;
        if (Math.abs(thisScale - scale) > 0.01) throw new Error('Screenshot scale changed mid-capture');
        tile = {y,image};
        return tile;
      }
      const results = [];
      for (const [pageIndex,plan] of plans.entries()) {
        await waitVisible();
        const pageHeight = plan.end - plan.start + 2*padding;
        await rpc('SET_STATUS',{status:{phase:'Capturing',message:`Capturing page ${sequence}`}});
        // Resolve screenshot pixel density before allocating the PDF canvas.
        // A 2x screen can carry twice the real text detail of a CSS-sized PNG.
        if (pdfWriter) await getTile(Math.floor(plan.start / viewportH) * viewportH);
        const pdfScale = pdfWriter ? notesPdf.pagePixelScale(scale,settings.width,pageHeight) : 1;
        const canvas = document.createElement('canvas');
        // Floor both dimensions so the 12 MP memory guard cannot be exceeded
        // by rounding when a page is near the pixel budget.
        canvas.width = Math.floor(settings.width*pdfScale);
        canvas.height = Math.floor(pageHeight*pdfScale);
        const ctx = canvas.getContext('2d',pdfWriter?{willReadFrequently:true}:undefined);
        if (!ctx) throw new Error('Cannot create canvas context');
        ctx.setTransform(canvas.width/settings.width,0,0,canvas.height/pageHeight,0,0);
        ctx.fillStyle = background;
        ctx.imageSmoothingQuality='high';
        ctx.fillRect(0, 0, settings.width, pageHeight);
        for (let y = Math.floor(plan.start / viewportH) * viewportH; y < plan.end; y += viewportH) {
          const current = await getTile(y);
          const part = tileIntersection(plan,y,viewportH);
          if (!part) continue;
          const sy = Math.round(part.sourceY * scale);
          const sh = Math.round((part.sourceY + part.height) * scale) - sy;
          ctx.drawImage(current.image,0,sy,Math.round(settings.width*scale),sh,0,part.destinationY+padding,settings.width,part.height);
        }
        // Composite the preserved source pixels directly into the output,
        // independent of whether Chrome painted the translated overlay.
        ctx.save();
        ctx.beginPath();
        ctx.rect(0,padding,settings.width,plan.end-plan.start);
        ctx.clip();
        for(const graphic of preservedGraphics) {
          if(graphic.y+graphic.height<=plan.start || graphic.y>=plan.end) continue;
          ctx.drawImage(graphic.bitmap,graphic.x,graphic.y-plan.start+padding,graphic.width,graphic.height);
        }
        ctx.restore();
        await waitVisible();
        // In combined mode write the recoverable PNG before encoding its PDF
        // page. A size-limit or memory failure must not discard this page.
        let png = null;
        if (settings.format!=='pdf') {
          if (pdfScale===1) {
            png=canvas.toDataURL('image/png');
          } else {
            // Combined output retains the original CSS-pixel PNG dimensions.
            const pngCanvas=document.createElement('canvas');
            pngCanvas.width=settings.width;
            pngCanvas.height=pageHeight;
            const pngContext=pngCanvas.getContext('2d');
            if(!pngContext) throw new Error('Cannot create PNG canvas context');
            pngContext.imageSmoothingQuality='high';
            pngContext.drawImage(canvas,0,0,pngCanvas.width,pngCanvas.height);
            png=pngCanvas.toDataURL('image/png');
            pngCanvas.width=pngCanvas.height=0;
          }
        }
        if (png) {
          await rpc('SAVE_PNG', {dataUrl: png, filename: `ChatGPT_Notes/${settings.session}/${sequence}.png`,height:pageHeight,reply:replyNumber,page:plan.page,forcedSplit:plan.forced});
        }
        if (pdfWriter) {
          try {
            await pdfWriter.current.addCanvas(canvas,settings.width,pageHeight);
          } catch(error) {
            if(!(error instanceof notesPdf.PdfVolumeFullError)) throw error;
            const first=pdfWriter.completedPages+1;
            const last=pdfWriter.completedPages+pdfWriter.current.pages.length;
            await rpc('SET_STATUS',{status:{phase:'Saving',message:`Saving PDF volume ${pdfWriter.parts.length+1}, pages ${first}–${last}`}});
            await rpc('SAVE_PDF_PART',{dataUrl:pdfWriter.current.toDataUrl(),part:pdfWriter.parts.length+1,firstPage:first,lastPage:last,final:false});
            pdfWriter.completedPages=last;
            pdfWriter.parts.push({first,last});
            pdfWriter.current=new notesPdf.Writer({layout:settings.pdfLayout||'screen'});
            await pdfWriter.current.addCanvas(canvas,settings.width,pageHeight);
          }
        }
        canvas.width = canvas.height = 0;
        if (!png) {
          await rpc('REGISTER_PAGE', {number:sequence,height:pageHeight,reply:replyNumber,page:plan.page,forcedSplit:plan.forced});
        }
        results.push({number: sequence, height: pageHeight, forcedSplit: plan.forced});
        sequence += 1;
        await setProgress(sequence - settings.startNumber, plan.forced,pageIndex+1,plans.length);
      }
      return {sequence, results};
    } finally {overlay.remove();}
  }
  async function reviewPlans(overlay,plans,content,background,padding,replyNumber) {
    const panel=document.createElement('div');
    panel.style.cssText='position:absolute;inset:0;z-index:10;background:#111e;color:#fff;display:flex;align-items:center;justify-content:center;font:14px system-ui;direction:ltr;';
    const dialog=document.createElement('div');dialog.style.cssText='background:#20252d;color:white;width:min(540px,90vw);max-height:85vh;overflow:auto;padding:24px;border-radius:12px;box-sizing:border-box;';
    dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Review capture pages');
    const title=document.createElement('h2');title.textContent=`Review reply ${replyNumber}`;dialog.append(title);
    const help=document.createElement('p');help.textContent='Choose pages to export. Inspect the start and end of any page before confirming. Selected pages are numbered consecutively from 1 across this session.';dialog.append(help);
    const forcedCount=plans.filter(plan=>plan.forced).length;
    if(forcedCount) {
      const warning=document.createElement('p');
      warning.setAttribute('role','alert');
      warning.style.cssText='padding:10px;border:1px solid #e8ad51;background:#553d1a;color:#fff4d9;border-radius:6px;';
      warning.textContent=`Warning: ${forcedCount} forced split(s) cross oversized content. Inspect both ends of those pages carefully.`;
      dialog.append(warning);
    }
    const previewInfo=document.createElement('p');
    previewInfo.setAttribute('role','status');
    previewInfo.style.cssText='color:#dbeafe;font-size:12px;';
    previewInfo.textContent='Select a page preview. The content is shown behind this panel.';
    dialog.append(previewInfo);
    const list=document.createElement('div');
    const checks=[];
    const confirm=document.createElement('button');confirm.type='button';confirm.style.cssText='padding:12px;background:#1664b4;color:white;border:0;border-radius:6px;margin:8px;';
    const refresh=()=>{const count=checks.filter(c=>c.checked).length;confirm.textContent=`Capture ${count} selected pages`;confirm.disabled=count===0;};
    const toggle=document.createElement('button');toggle.type='button';toggle.textContent='Select / clear all';toggle.onclick=()=>{const next=!checks.every(c=>c.checked);checks.forEach(c=>c.checked=next);refresh();};dialog.append(toggle);
    plans.forEach((plan,i)=>{
      const row=document.createElement('div');
      row.style.cssText='display:flex;gap:6px;align-items:center;margin:6px 0;flex-wrap:wrap';
      const check=document.createElement('input');check.type='checkbox';check.checked=true;
      check.setAttribute('aria-label',`Include page ${i+1}`);check.onchange=refresh;checks.push(check);
      const label=document.createElement('span');label.textContent=`Page ${i+1} · ${plan.end-plan.start+2*padding}px${plan.forced?' · FORCED SPLIT':''}`;
      label.style.cssText='flex:1;min-width:130px;color:white';
      const inspect=(position)=>{
        const viewportHeight=window.innerHeight;
        const y=position==='end'?Math.max(plan.start,plan.end-viewportHeight):plan.start;
        content.style.transform=`translateY(-${y}px)`;
        panel.style.background='#1118';dialog.style.marginLeft='auto';
        previewInfo.textContent=`Page ${i+1} · ${position==='end'?'end':'start'} preview · captured CSS pixels ${plan.start}–${plan.end}${plan.forced?' · forced split warning':''}`;
      };
      for(const position of ['start','end']) {
        const button=document.createElement('button');button.type='button';button.textContent=position==='start'?'Inspect start':'Inspect end';
        button.setAttribute('aria-label',`Inspect ${position} of page ${i+1}`);
        button.style.cssText='padding:8px;background:#374151;color:white;border:1px solid #64748b;border-radius:6px;';
        button.addEventListener('click',()=>inspect(position));row.append(button);
      }
      row.prepend(check,label);list.append(row);
    });dialog.append(list);refresh();
    const cancel=document.createElement('button');cancel.textContent='Cancel';cancel.style.cssText='padding:12px;background:#374151;color:white;border:0;border-radius:6px;margin:8px;';dialog.append(confirm,cancel);panel.append(dialog);overlay.append(panel);
    try {return await new Promise((resolve,reject)=>{const stop=()=>{clearInterval(timer);reject(new Error('Cancelled'));};const timer=setInterval(()=>{if(cancelled||!overlay.isConnected)stop();},200);confirm.onclick=()=>{const selected=plans.filter((_,i)=>checks[i].checked);if(!selected.length)return;clearInterval(timer);resolve(selected);};cancel.onclick=()=>{cancelled=true;stop();};confirm.focus();});}
    finally {panel.remove();content.style.transform='none';}
  }
  async function run(settings) {
    const format=settings.format||'png';
    const pdfWriter=format==='png'?null:{current:new notesPdf.Writer({layout:settings.pdfLayout||'screen'}),parts:[],completedPages:0};
    const range=settings.scope==='range'?{start:settings.rangeStart,end:settings.rangeEnd}:null;
    const {snapshot:selected,loaded} = await notesConversation.prepare(settings.scope,()=>{if(cancelled) throw new Error('Cancelled');},undefined,undefined,range);
    const verify = () => notesConversation.assertUnchanged(selected,settings.scope,range);
    // Validate semantic conversion before spending time taking screenshots.
    // Unsupported KaTeX, charts or tables must never silently lose content.
    const markdown=settings.structured==='markdown'?notesStructured.serialize(selected):null;
    if(markdown && new TextEncoder().encode(markdown.text).length>5*1024*1024) throw new Error('Markdown exceeds 5 MiB. Use PNG/PDF or select fewer replies.');
    let number = settings.startNumber;
    let forcedSplits = 0;
    await rpc('SET_STATUS', {status: {phase:'Capturing', count:0, totalReplies:selected.length,loadedReplies:loaded, message:`Capturing ${selected.length} of ${loaded} loaded replies; full conversation coverage unknown`}});
    for (let i=0; i<selected.length; i++) {
      if (cancelled) throw new Error('Cancelled');
      verify();
      const result = await captureReply(selected[i].content, settings, number, async (count, forced, completedPages, totalPages) => {
        if (forced) forcedSplits++;
        await rpc('SET_STATUS', {status:{phase:'Saving',currentReplyDone:completedPages,currentReplyPages:totalPages,message:`${format==='pdf'?'Captured':'Saved'} ${count} page(s); reply ${i+1}/${selected.length}`}});
      },verify,i+1,pdfWriter);
      number = result.sequence;
      await rpc('SET_STATUS',{status:{phase:'Capturing',completedReplies:i+1,currentReplyDone:0,currentReplyPages:0,message:`Finished reply ${i+1}/${selected.length}`}});
    }
    verify();
    if(pdfWriter) {
      await rpc('SET_STATUS',{status:{phase:'Saving',message:`Building PDF (${number-settings.startNumber} pages)`}});
      if(pdfWriter.parts.length) {
        await rpc('SAVE_PDF_PART',{dataUrl:pdfWriter.current.toDataUrl(),part:pdfWriter.parts.length+1,firstPage:pdfWriter.completedPages+1,lastPage:number-settings.startNumber,final:true});
      } else {
        await rpc('SAVE_PDF',{dataUrl:pdfWriter.current.toDataUrl(),pageCount:number-settings.startNumber});
      }
    }
    if(markdown) {
      await rpc('SET_STATUS',{status:{phase:'Saving',message:'Saving academic Markdown'}});
      await rpc('SAVE_MARKDOWN',{content:markdown.text,hasExternalAssets:markdown.hasExternalAssets});
    }
    return {count:number-settings.startNumber, forcedSplits, replies:selected.length,loaded,pdfVolumes:pdfWriter?.parts.length?pdfWriter.parts.length+1:pdfWriter?1:0};
  }
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === 'CANCEL_CAPTURE') {if (running && message.jobId === jobId) {cancelled = true;sendResponse({ok:true});} else sendResponse({error:'No matching job'});return;}
    if (message.type !== 'START_CAPTURE') return;
    if (running) {sendResponse({error:'Capture already active'});return;}
    const settings = message.settings;
    if (!settings || !['all','last','range'].includes(settings.scope) || (settings.structured && !['none','markdown'].includes(settings.structured)) || (settings.scope==='range' && (!Number.isInteger(settings.rangeStart) || !Number.isInteger(settings.rangeEnd) || settings.rangeStart<1 || settings.rangeEnd<settings.rangeStart || settings.rangeEnd>10000)) || !Number.isInteger(settings.width) || settings.width < 500 || settings.width > 2200 || !Number.isInteger(settings.maxHeight) || settings.maxHeight < 300 || settings.maxHeight > 5000 || !Number.isInteger(settings.startNumber) || settings.startNumber < 1 || settings.startNumber > 999999 || !/^[a-zA-Z0-9_-]+$/.test(settings.session)) {
      sendResponse({error:'Invalid capture settings'});return;
    }
    if (typeof message.jobId !== 'string') {sendResponse({error:'Missing job ID'});return;}
    running = true;cancelled = false;jobId = message.jobId;
    sendResponse({ok:true});
    run(settings).then(async result => {
      await rpc('JOB_FINISHED', {result:{phase:cancelled?'Cancelled':'Completed',count:result.count,message:`${result.replies}/${result.loaded} loaded replies; ${result.count} pages; ${result.pdfVolumes>1?`${result.pdfVolumes} PDF volumes`:settings.format==='pdf'?'PDF':settings.format==='both'?'PNG + PDF':'PNG'} output; ${result.forcedSplits} forced splits. Full conversation coverage unknown.`}});
    }).catch(async error => {
      await rpc('JOB_FINISHED', {result:{phase:cancelled?'Cancelled':'Failed',message:String(error.message || error)}}).catch(()=>{});
    }).finally(() => {running=false;jobId=null;});
  });
})();
