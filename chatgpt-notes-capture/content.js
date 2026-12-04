"use strict";

(() => {
  if (globalThis.__notesCaptureListenerInstalled) return;
  globalThis.__notesCaptureListenerInstalled = true;
  let running = false;
  let cancelled = false;
  let jobId = null;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function rpc(type, extras = {}) {
    const result = await chrome.runtime.sendMessage({type, jobId, ...extras});
    if (!result || result.error) throw new Error(result?.error || 'Capture worker did not respond');
    return result;
  }
  function getMessages() {
    return [...document.querySelectorAll('[data-message-author-role="assistant"]')]
      .filter(el => el.getBoundingClientRect().width > 0 && el.querySelector('.markdown, [class*="prose"]'));
  }
  function relevantContent(el) { return el.querySelector('.markdown, [class*="prose"]') || el; }
  function layoutBoundaries(content) {
    const root = content.getBoundingClientRect();
    const boundaries = [Math.ceil(root.height)];
    const protectedRanges = [];
    const selector = 'h1,h2,h3,h4,h5,h6,p,li,pre,table,blockquote,figure,hr,.katex-display,ul,ol,img,svg,canvas';
    const protectedSelector = 'p,li,pre,table,blockquote,figure,.katex-display,img,svg,canvas';
    for (const el of content.querySelectorAll(selector)) {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const top = Math.floor(rect.top - root.top);
      const bottom = Math.ceil(rect.bottom - root.top);
      if (bottom > 0 && bottom <= Math.ceil(root.height)) boundaries.push(bottom);
      if (el.matches(protectedSelector)) protectedRanges.push({start:top,end:bottom});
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
    return {boundaries,protectedRanges};
  }
  async function waitForAssets(root) {
    await Promise.all([...root.querySelectorAll('img')].map(img => {
      if (img.complete) return Promise.resolve();
      return Promise.race([new Promise(resolve => {img.addEventListener('load', resolve, {once:true}); img.addEventListener('error', resolve, {once:true});}), sleep(5000)]);
    }));
    if (document.fonts?.ready) await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }
  function setupOverlay(source, width, viewportHeight) {
    const overlay = document.createElement('div');
    overlay.id = 'notes-capture-overlay';
    overlay.style.cssText = 'position:fixed!important;inset:0!important;z-index:2147483647!important;background:white!important;overflow:hidden!important;pointer-events:auto!important;';
    const frame = document.createElement('div');
    frame.style.cssText = `position:absolute!important;left:0!important;top:0!important;width:${width}px!important;height:${viewportHeight}px!important;overflow:hidden!important;background:white!important;`;
    const content = source.cloneNode(true);
    content.style.cssText += `;box-sizing:border-box!important;width:${width}px!important;max-width:none!important;margin:0!important;padding:12px 24px!important;overflow:visible!important;position:relative!important;`;
    content.querySelectorAll('button,[contenteditable],textarea,input,video,audio').forEach(el => {if (el.matches('button,[contenteditable],textarea,input')) el.remove();});
    frame.append(content);
    overlay.append(frame);
    document.documentElement.append(overlay);
    return {overlay, frame, content};
  }
  async function decode(dataUrl) {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    return image;
  }
  async function captureReply(source, settings, sequence, setProgress) {
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const dpr = window.devicePixelRatio;
    const assertViewport = () => {
      if (cancelled) throw new Error('Cancelled');
      if (document.visibilityState !== 'visible' || window.innerWidth !== viewportW || window.innerHeight !== viewportH || window.devicePixelRatio !== dpr) throw new Error('Viewport or zoom changed during capture');
      if (!source.isConnected) throw new Error('Source reply is no longer loaded');
    };
    if (settings.width > viewportW) throw new Error(`Chrome viewport is ${viewportW}px wide; increase window width to at least ${settings.width}px`);
    if (viewportH < 300) throw new Error('Chrome viewport is too short (minimum 300px)');
    const {overlay, content} = setupOverlay(source, settings.width, viewportH);
    try {
      await waitForAssets(content);
      const height = Math.ceil(content.getBoundingClientRect().height);
      if (height <= 0 || height > 250000) throw new Error('Reply height is invalid or exceeds the 250,000 CSS-pixel safety limit');
      const layout = layoutBoundaries(content);
      const plans = planSegments(height, layout.boundaries, settings.maxHeight, 0.35, layout.protectedRanges);
      // Retain one viewport tile and one output canvas at a time.
      let scale = null;
      let tile = null;
      async function getTile(y) {
        if (tile?.y === y) return tile;
        tile = null;
        assertViewport();
        content.style.transform = `translateY(-${y}px)`;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await sleep(650); // captureVisibleTab is rate limited by Chrome.
        assertViewport();
        const screenshot = await rpc('CAPTURE_SCREEN');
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
      for (const plan of plans) {
        assertViewport();
        const canvas = document.createElement('canvas');
        canvas.width = settings.width;
        canvas.height = plan.end - plan.start;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Cannot create canvas context');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await rpc('SET_STATUS',{status:{phase:'Capturing',message:`Capturing image ${sequence}`}});
        for (let y = Math.floor(plan.start / viewportH) * viewportH; y < plan.end; y += viewportH) {
          const current = await getTile(y);
          const part = tileIntersection(plan,y,viewportH);
          if (!part) continue;
          const sy = Math.round(part.sourceY * scale);
          const sh = Math.round((part.sourceY + part.height) * scale) - sy;
          ctx.drawImage(current.image,0,sy,Math.round(settings.width*scale),sh,0,part.destinationY,settings.width,part.height);
        }
        const png = canvas.toDataURL('image/png');
        const pageHeight = canvas.height;
        canvas.width = canvas.height = 0;
        await rpc('SAVE_PNG', {dataUrl: png, filename: `ChatGPT_Notes/${settings.session}/${sequence}.png`});
        results.push({number: sequence, height: pageHeight, forcedSplit: plan.forced});
        sequence += 1;
        await setProgress(sequence - settings.startNumber, plan.forced);
      }
      return {sequence, results};
    } finally {overlay.remove();}
  }
  async function run(settings) {
    const sourceMessages = getMessages();
    if (!sourceMessages.length) throw new Error('No loaded assistant replies found. Open a conversation and scroll to load older messages if capturing all.');
    const selected = settings.scope === 'all' ? sourceMessages : [sourceMessages.at(-1)];
    let number = settings.startNumber;
    let forcedSplits = 0;
    await rpc('SET_STATUS', {status: {phase:'Capturing', count:0, totalReplies:selected.length, message:'Capturing visible replies'}});
    for (let i=0; i<selected.length; i++) {
      if (cancelled) throw new Error('Cancelled');
      const result = await captureReply(relevantContent(selected[i]), settings, number, async (count, forced) => {
        if (forced) forcedSplits++;
        await rpc('SET_STATUS', {status:{phase:'Saving', count, message:`Saved ${count} image(s); reply ${i+1}/${selected.length}`}});
      });
      number = result.sequence;
    }
    return {count:number-settings.startNumber, forcedSplits, replies:selected.length};
  }
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === 'CANCEL_CAPTURE') {if (running && message.jobId === jobId) {cancelled = true;sendResponse({ok:true});} else sendResponse({error:'No matching job'});return;}
    if (message.type !== 'START_CAPTURE') return;
    if (running) {sendResponse({error:'Capture already active'});return;}
    const settings = message.settings;
    if (!settings || !['all','last'].includes(settings.scope) || !Number.isInteger(settings.width) || settings.width < 500 || settings.width > 2200 || !Number.isInteger(settings.maxHeight) || settings.maxHeight < 300 || settings.maxHeight > 5000 || !Number.isInteger(settings.startNumber) || settings.startNumber < 1 || settings.startNumber > 999999 || !/^[a-zA-Z0-9_-]+$/.test(settings.session)) {
      sendResponse({error:'Invalid capture settings'});return;
    }
    if (typeof message.jobId !== 'string') {sendResponse({error:'Missing job ID'});return;}
    running = true;cancelled = false;jobId = message.jobId;
    sendResponse({ok:true});
    run(settings).then(async result => {
      await rpc('JOB_FINISHED', {result:{phase:cancelled?'Cancelled':'Completed',count:result.count,message:`${result.replies} replies; ${result.count} PNGs; ${result.forcedSplits} forced splits`}});
    }).catch(async error => {
      await rpc('JOB_FINISHED', {result:{phase:cancelled?'Cancelled':'Failed',message:String(error.message || error)}}).catch(()=>{});
    }).finally(() => {running=false;jobId=null;});
  });
})();
