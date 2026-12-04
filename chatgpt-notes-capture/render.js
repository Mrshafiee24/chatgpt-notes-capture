"use strict";

// Copy presentation properties whose inheritance or ancestor selectors can
// change when a reply is moved out of the conversation layout.
globalThis.notesRender = (() => {
  const properties = ['direction','unicode-bidi','writing-mode','text-align','font-family','font-size','font-weight','font-style','font-variant','line-height','letter-spacing','word-spacing','white-space','word-break','overflow-wrap','color','background-color','text-decoration-line','text-decoration-color','text-decoration-style','vertical-align','list-style-type','list-style-position','border-top-color','border-right-color','border-bottom-color','border-left-color'];
  function backgroundOf(node) {
    for (let el=node;el;el=el.parentElement) {
      const color=getComputedStyle(el).backgroundColor;
      if (color && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') return color;
    }
    return getComputedStyle(document.documentElement).colorScheme.includes('dark') ? '#212121' : '#ffffff';
  }
  function cloneReply(source) {
    const clone=source.cloneNode(true);
    const originals=[source,...source.querySelectorAll('*')];
    const copies=[clone,...clone.querySelectorAll('*')];
    for (let i=0;i<originals.length;i++) {
      const original=originals[i], copy=copies[i];
      const computed=getComputedStyle(original);
      if (computed.display==='none') {copy.style.setProperty('display','none','important');continue;}
      for (const prop of properties) {
        const value=computed.getPropertyValue(prop);
        if (value) copy.style.setProperty(prop,value,'important');
      }
      if (original instanceof HTMLImageElement) {
        copy.removeAttribute('srcset');copy.removeAttribute('sizes');
        copy.loading='eager';
        if (original.currentSrc) copy.src=original.currentSrc;
      }
      if (original instanceof HTMLCanvasElement) {
        const context=copy.getContext('2d');
        if (!context) throw new Error('Unable to copy rendered canvas');
        context.drawImage(original,0,0);
      }
      if (original instanceof HTMLIFrameElement && original.getBoundingClientRect().height>0) throw new Error('Embedded iframe content is not supported');
    }
    clone.querySelectorAll('button,[contenteditable],textarea,input').forEach(el=>el.remove());
    // Code wraps to prevent silent loss of text. Math stays in its native direction.
    clone.querySelectorAll('pre,pre code').forEach(el=>{
      el.style.setProperty('white-space','pre-wrap','important');
      el.style.setProperty('overflow-wrap','anywhere','important');
      el.style.setProperty('max-width','100%','important');
    });
    clone.querySelectorAll('img,canvas').forEach(el=>{
      el.style.setProperty('max-width','100%','important');
      el.style.setProperty('height','auto','important');
    });
    // Reflow prose and shrink flex/grid children whose intrinsic minimum
    // width was inherited from the original conversation layout.
    clone.querySelectorAll('div,section,article,main,p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,figure,table').forEach(el=>{
      if(el.closest('.katex,math,svg')) return;
      el.style.setProperty('min-width','0','important');
      el.style.setProperty('max-width','100%','important');
      el.style.setProperty('box-sizing','border-box','important');
    });
    clone.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,td,th,a').forEach(el=>{
      if(el.closest('.katex,math,svg,pre')) return;
      el.style.setProperty('overflow-wrap','anywhere','important');
    });
    clone.querySelectorAll('table').forEach(el=>{
      el.style.setProperty('width','100%','important');
      el.style.setProperty('table-layout','fixed','important');
    });
    return {clone,background:backgroundOf(source)};
  }
  async function waitForAssets(root,timeout=10000) {
    let timer;
    const ready=Promise.all([
      ...[...root.querySelectorAll('img')].filter(img=>getComputedStyle(img).display!=='none' && img.getClientRects().length).map(async img=>{
        await img.decode();
        if (!img.naturalWidth) throw new Error('Image did not load');
      }),
      document.fonts?.ready || Promise.resolve()
    ]);
    try {await Promise.race([ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Rendering assets timed out')),timeout);})]);}
    finally {clearTimeout(timer);}
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  }
  function assertNoOverflow(root) {
    const bounds=root.getBoundingClientRect();
    const rootOverflow=root.scrollWidth>root.clientWidth+2;
    for(const node of root.querySelectorAll('p,pre,table,.katex-display,img,canvas,figure,svg,div')) {
      const rect=node.getBoundingClientRect();
      if(!rect.width || !rect.height) continue;
      if(rect.left<bounds.left-2 || rect.right>bounds.right+2 || (node.clientWidth>0 && node.scrollWidth>node.clientWidth+2 && ['auto','scroll','hidden','clip'].includes(getComputedStyle(node).overflowX))) throw new Error(`Horizontal overflow in ${node.matches('.katex-display')?'equation':node.localName} (${Math.ceil(Math.max(rect.width,node.scrollWidth))}px; capture ${root.clientWidth}px). Increase Width or shorten this element.`);
    }
    if(rootOverflow) throw new Error(`Content requires ${root.scrollWidth}px; capture width is ${root.clientWidth}px. Increase Width.`);
  }
  return {cloneReply,waitForAssets,assertNoOverflow};
})();
