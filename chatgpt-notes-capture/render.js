"use strict";

// Copy presentation properties whose inheritance or ancestor selectors can
// change when a reply is moved out of the conversation layout.
globalThis.notesRender = (() => {
  const properties = ['direction','unicode-bidi','writing-mode','text-align','font-family','font-size','font-weight','font-style','font-variant','line-height','letter-spacing','word-spacing','white-space','word-break','overflow-wrap','color','background-color','text-decoration-line','text-decoration-color','text-decoration-style','vertical-align','list-style-type','list-style-position','border-top-color','border-right-color','border-bottom-color','border-left-color'];
  // Chart libraries frequently style paths via selectors on conversation
  // ancestors. Those selectors no longer match in the detached capture frame.
  const svgProperties = ['display','visibility','opacity','fill','fill-opacity','fill-rule','stroke','stroke-opacity','stroke-width','stroke-linecap','stroke-linejoin','stroke-miterlimit','stroke-dasharray','stroke-dashoffset','paint-order','vector-effect','marker-start','marker-mid','marker-end','clip-path','clip-rule','filter','mask','shape-rendering','text-anchor','dominant-baseline','stop-color','stop-opacity','flood-color','flood-opacity','color-interpolation','color-interpolation-filters','transform','transform-box','transform-origin'];
  const pseudoProperties = ['content','display','position','inset','top','right','bottom','left','width','height','min-width','min-height','max-width','max-height','font-family','font-size','font-weight','font-style','line-height','letter-spacing','color','background','background-color','background-image','background-size','background-position','opacity','transform','vertical-align','margin','padding','border','border-radius','box-sizing','text-decoration','white-space','direction','unicode-bidi','list-style-type'];
  const pseudoExpectations=new WeakMap();
  const SVG_NS='http://www.w3.org/2000/svg';
  const svgDefinitions='defs,clipPath,mask,marker,pattern,symbol,linearGradient,radialGradient,filter';
  const mathClipSelector='.hide-tail,.stretchy,.halfarrow-left,.halfarrow-right,.brace-left,.brace-center,.brace-right';
  const clipsAxis=value=>value==='hidden'||value==='clip';
  const animationMetadata=new Set(['offset','computedOffset','easing','composite']);
  function preserveAnimationFrame(original,copy,computed) {
    // A DOM clone starts every CSS/WAAPI animation over at t=0. Pausing the
    // clone then freezes opacity/scale/clip animations at their hidden first
    // frame, even when the source chart had already finished rendering.
    // Preserve the source's instantaneous computed paint instead.
    for(const animation of original.getAnimations?.({subtree:false})||[]) {
      if(animation.effect?.target!==original || animation.effect?.pseudoElement) continue;
      for(const frame of animation.effect.getKeyframes?.()||[]) {
        for(const key of Object.keys(frame)) {
          if(animationMetadata.has(key)) continue;
          const property=key.startsWith('--')?key:key.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase());
          const value=computed.getPropertyValue(property);
          if(value) copy.style.setProperty(property,value,'important');
        }
      }
    }
    // Disable animation restart on every cloned node, including animated
    // descendants with no active source animation at snapshot time.
    copy.style.setProperty('animation','none','important');
    copy.style.setProperty('transition','none','important');
  }
  // querySelectorAll does not cross Shadow DOM boundaries. Visual charts can
  // live inside open shadow roots even when their light DOM host has no nodes.
  function* descendants(root) {
    if(root.shadowRoot) yield* descendants(root.shadowRoot);
    for(const child of root.children) {
      yield child;
      yield* descendants(child);
    }
  }
  function cloneTreePairs(source,copy) {
    const pairs=[];
    function visit(original,cloned) {
      pairs.push([original,cloned]);
      if(original.shadowRoot) {
        let shadow=cloned.shadowRoot;
        if(!shadow) {
          try {shadow=cloned.attachShadow({mode:'open',delegatesFocus:original.shadowRoot.delegatesFocus});}
          catch {throw new Error('Cannot preserve the chart Shadow DOM during capture');}
        }
        shadow.replaceChildren(...[...original.shadowRoot.childNodes].map(node=>node.cloneNode(true)));
        // Constructable stylesheets are not included in cloneNode().
        shadow.adoptedStyleSheets=original.shadowRoot.adoptedStyleSheets;
        const originals=[...original.shadowRoot.children],copies=[...shadow.children];
        originals.forEach((element,i)=>visit(element,copies[i]));
      }
      const originals=[...original.children],copies=[...cloned.children];
      originals.forEach((element,i)=>visit(element,copies[i]));
    }
    visit(source,copy);
    return pairs;
  }
  function isMathSvgClip(node) {
    // KaTeX deliberately draws very wide SVG paths, then reveals a slice
    // for stretchy accents, braces and arrows. Do not treat arbitrary
    // clipped HTML containers as intentional: they can hide text.
    return node.namespaceURI!==SVG_NS && node.matches(mathClipSelector) &&
      Boolean(node.closest('.katex') && node.querySelector('svg'));
  }
  function onlyMathSvgContent(node) {
    return [...node.childNodes].every(child=>
      child.nodeType===Node.COMMENT_NODE ||
      (child.nodeType===Node.TEXT_NODE && !child.textContent.trim()) ||
      (child.nodeType===Node.ELEMENT_NODE &&
        (child.namespaceURI===SVG_NS && child.localName==='svg' ||
          isMathSvgClip(child) && onlyMathSvgContent(child))));
  }
  function svgViewportBounds(node) {
    // An outer SVG has a CSS layout box. For nested SVGs Chromium instead
    // reports the descendant geometry from getBoundingClientRect(), which
    // may extend far beyond the nested viewport. Recover the viewport from
    // its user-space size and the inverse of its viewBox mapping.
    const fallback=node.getBoundingClientRect();
    if(!node.ownerSVGElement) return fallback;
    const matrix=node.getScreenCTM();
    if(!matrix) return fallback;
    const width=node.width.baseVal.value,height=node.height.baseVal.value;
    if(!(width>0 && height>0)) return fallback;
    let x=0,y=0,w=width,h=height;
    const view=node.viewBox.baseVal;
    if(view.width>0 && view.height>0) {
      let sx=width/view.width,sy=height/view.height,dx=0,dy=0;
      const aspect=node.preserveAspectRatio.baseVal;
      if(aspect.align>=2 && aspect.align<=10) {
        sx=sy=aspect.meetOrSlice===2?Math.max(sx,sy):Math.min(sx,sy);
        dx=(width-view.width*sx)*((aspect.align-2)%3)/2;
        dy=(height-view.height*sy)*Math.floor((aspect.align-2)/3)/2;
      }
      x=view.x-dx/sx;y=view.y-dy/sy;w=width/sx;h=height/sy;
    }
    const points=[[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([px,py])=>({
      x:matrix.a*px+matrix.c*py+matrix.e,y:matrix.b*px+matrix.d*py+matrix.f
    }));
    const left=Math.min(...points.map(p=>p.x)),right=Math.max(...points.map(p=>p.x));
    const top=Math.min(...points.map(p=>p.y)),bottom=Math.max(...points.map(p=>p.y));
    return {left,right,top,bottom,width:right-left,height:bottom-top};
  }
  function visualBounds(node,root) {
    const rect=node.namespaceURI===SVG_NS && node.localName==='svg'?svgViewportBounds(node):node.getBoundingClientRect();
    if(node.namespaceURI!==SVG_NS) return rect;
    // Definition nodes do not paint independently. Their rendered instances
    // (for example <use>) still participate in overflow checks.
    if(node.closest(svgDefinitions)) return null;
    // Groups and links paint through their children. A group bounding box
    // can include the unclipped geometry of a nested SVG viewport.
    if(['g','a','switch'].includes(node.localName)) return null;
    let {left,right,top,bottom}=rect;
    for(let ancestor=node.parentElement;ancestor && ancestor!==root;ancestor=ancestor.parentElement) {
      if(!(ancestor.namespaceURI===SVG_NS && ancestor.localName==='svg') && !isMathSvgClip(ancestor)) continue;
      const style=getComputedStyle(ancestor);
      const viewport=ancestor.namespaceURI===SVG_NS?svgViewportBounds(ancestor):ancestor.getBoundingClientRect();
      // Only intersect with a real clipped viewport. A visible-overflow
      // SVG remains subject to ordinary capture-boundary checks.
      if(clipsAxis(style.overflowX)) {left=Math.max(left,viewport.left);right=Math.min(right,viewport.right);}
      if(clipsAxis(style.overflowY)) {top=Math.max(top,viewport.top);bottom=Math.min(bottom,viewport.bottom);}
      if(right<=left || bottom<=top) return null;
    }
    return {left,right,top,bottom,width:right-left,height:bottom-top};
  }
  // Screen-reader-only content (notably KaTeX's MathML duplicate) can
  // have large scroll/bounding boxes even though its CSS clips all ink.
  // Preserve the DOM, but exclude these explicitly zero-area clipped boxes
  // from the visual clone's layout. Never use aria-hidden as a visual test:
  // KaTeX's actual visible HTML formula has aria-hidden="true".
  function fullyClipped(style) {
    if(!['absolute','fixed'].includes(style.position)) return false;
    const clip=/^rect\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)$/.exec(style.clip);
    if(clip) {
      const [top,right,bottom,left]=clip.slice(1).map(Number);
      if([top,right,bottom,left].every(Number.isFinite) && (right<=left || bottom<=top)) return true;
    }
    return /^inset\(50%(?:\s+50%){0,3}\)$/.test(style.clipPath) &&
      parseFloat(style.width)<=2 && parseFloat(style.height)<=2 &&
      ['hidden','clip'].includes(style.overflowX) && ['hidden','clip'].includes(style.overflowY);
  }
  function opaqueColor(elements) {
    const rootDark = getComputedStyle(document.documentElement).colorScheme.includes('dark');
    let result = rootDark ? [33,33,33] : [255,255,255];
    for (const element of elements) {
      const color=getComputedStyle(element).backgroundColor;
      const match=/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(color);
      if (!match) continue;
      const alpha=match[4]===undefined?1:Number(match[4]);
      if (!Number.isFinite(alpha)) continue;
      result=result.map((value,i)=>Math.round(Number(match[i+1])*alpha+value*(1-alpha)));
    }
    return `rgb(${result.join(', ')})`;
  }
  function backgroundOf(node) {
    const ancestors=[];
    // The clone paints its own background. Only composite ancestor colors
    // beneath it, otherwise translucent root backgrounds get applied twice.
    for (let el=node.parentElement;el;el=el.parentElement) ancestors.unshift(el);
    return opaqueColor(ancestors);
  }
  function preserveGeneratedContent(original,copy,index,rules) {
    for (const pseudo of ['before','after','marker']) {
      const style=getComputedStyle(original,`::${pseudo}`);
      const content=style.content;
      if(!content || content==='none' || content==='normal') continue;
      const selector=`[data-nc-pseudo="${index}"]::${pseudo}`;
      // Copy the computed declaration so ancestor-specific selectors are not
      // needed after the reply is moved out of the conversation layout.
      const declarations=pseudoProperties.map(name=>{
        const value=style.getPropertyValue(name);
        return value ? `${name}:${value} !important;` : '';
      }).join('');
      copy.setAttribute('data-nc-pseudo',String(index));
      rules.push(`${selector}{${declarations}animation:none!important;transition:none!important;}`);
      const expected=pseudoExpectations.get(copy)||[];
      expected.push(pseudo);
      pseudoExpectations.set(copy,expected);
    }
  }
  function cloneReply(source,graphicSnapshots=null) {
    const clone=source.cloneNode(true);
    const pairs=cloneTreePairs(source,clone);
    const pseudoRules=new Map();
    for (let i=0;i<pairs.length;i++) {
      const [original,copy]=pairs[i];
      const computed=getComputedStyle(original);
      if (computed.display==='none' || fullyClipped(computed)) {copy.style.setProperty('display','none','important');continue;}
      for (const prop of properties) {
        const value=computed.getPropertyValue(prop);
        if (value) copy.style.setProperty(prop,value,'important');
      }
      if(original.namespaceURI===SVG_NS) {
        for(const prop of svgProperties) {
          const value=computed.getPropertyValue(prop);
          if(value) copy.style.setProperty(prop,value,'important');
        }
      }
      if(original.namespaceURI===SVG_NS && original.localName==='svg' || isMathSvgClip(original)) {
        // Preserve the source clipping semantics when ancestor-dependent
        // styles stop matching in the capture overlay.
        for(const prop of ['overflow-x','overflow-y']) copy.style.setProperty(prop,computed.getPropertyValue(prop),'important');
      }
      preserveAnimationFrame(original,copy,computed);
      const scope=copy.getRootNode();
      if(!pseudoRules.has(scope)) pseudoRules.set(scope,[]);
      preserveGeneratedContent(original,copy,i,pseudoRules.get(scope));
      if (original instanceof HTMLImageElement) {
        copy.removeAttribute('srcset');copy.removeAttribute('sizes');
        copy.loading='eager';
        if (original.currentSrc) copy.src=original.currentSrc;
      }
      if (original instanceof HTMLCanvasElement && !graphicSnapshots?.has(original)) {
        const context=copy.getContext('2d');
        if (!context) throw new Error('Unable to copy rendered canvas');
        context.drawImage(original,0,0);
      }
      if (original instanceof HTMLIFrameElement && original.getBoundingClientRect().height>0) throw new Error('Embedded iframe content is not supported');
      if (original instanceof HTMLVideoElement && original.getBoundingClientRect().height>0) throw new Error('Visible videos require a still frame and cannot be captured reliably');
    }
    // Keep visual meaning of Markdown task-list checkboxes, including checked
    // state, while excluding arbitrary form values from captured material.
    const sourceCheckboxes=[...source.querySelectorAll('input[type="checkbox"]')];
    clone.querySelectorAll('input[type="checkbox"]').forEach((el,index)=>{
      const checked=sourceCheckboxes[index]?.checked??el.checked;
      const marker=document.createElement('span');
      marker.textContent=checked?'☑':'☐';
      marker.setAttribute('role','img');
      marker.setAttribute('aria-label',checked?'Checked':'Unchecked');
      marker.style.cssText='display:inline-block!important;font:inherit!important;vertical-align:baseline!important;margin-inline-end:0.35em!important;color:inherit!important;';
      el.replaceWith(marker);
    });
    // Read-only code editors can expose their rendered code through a
    // contenteditable surface. Preserve code text, not editing capability.
    for(const [original,copy] of pairs) {
      if(!original.matches('[contenteditable]')) continue;
      if(original.closest('pre,code,[data-language],.cm-editor,.monaco-editor,[data-testid*="code-block"]') ||
         original.matches('.cm-content,.view-lines')) {
        copy.removeAttribute('contenteditable');
        copy.removeAttribute('tabindex');
        copy.style.setProperty('caret-color','transparent','important');
      }
    }
    clone.querySelectorAll('button,[contenteditable],textarea,input').forEach(el=>el.remove());
    // Code wraps to prevent silent loss of text. Math stays in its native direction.
    clone.querySelectorAll('pre,pre code').forEach(el=>{
      el.style.setProperty('white-space','pre-wrap','important');
      el.style.setProperty('overflow-wrap','anywhere','important');
      el.style.setProperty('max-width','100%','important');
    });
    for(const [original,el] of pairs) {
      if(original.matches('img,canvas')) {
        const rect=original.getBoundingClientRect();
        if(rect.width>0 && rect.height>0) {
          el.style.setProperty('width',`${rect.width}px`,'important');
          el.style.setProperty('aspect-ratio',`${rect.width} / ${rect.height}`,'important');
          const fit=getComputedStyle(original).objectFit;
          el.style.setProperty('object-fit',fit,'important');
          el.style.setProperty('object-position',getComputedStyle(original).objectPosition,'important');
        }
        el.style.setProperty('max-width','100%','important');
        el.style.setProperty('height','auto','important');
      }
    }
    // Reflow prose and shrink flex/grid children whose intrinsic minimum
    // width was inherited from the original conversation layout.
    clone.querySelectorAll('div,section,article,main,p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,figure,table').forEach(el=>{
      if(el.closest('.katex,math,svg')) return;
      el.style.setProperty('min-width','0','important');
      el.style.setProperty('max-width','100%','important');
      el.style.setProperty('box-sizing','border-box','important');
    });
    clone.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,td,th,a,span,strong,em,b,i,code').forEach(el=>{
      if(el.closest('.katex,math,svg,pre')) return;
      el.style.setProperty('overflow-wrap','anywhere','important');
    });
    clone.querySelectorAll('table').forEach(el=>{
      el.style.setProperty('width','100%','important');
      el.style.setProperty('table-layout','fixed','important');
    });
    for(const [scope,rules] of pseudoRules) {
      if(!rules.length) continue;
      const sheet=document.createElement('style');
      sheet.textContent=rules.join('\n');
      (scope instanceof ShadowRoot?scope:clone).append(sheet);
    }
    if(graphicSnapshots?.size) {
      for(const [original,copy] of pairs) {
        const snapshot=graphicSnapshots.get(original);
        if(!snapshot || !clone.contains(copy) && !(copy.getRootNode() instanceof ShadowRoot)) continue;
        // A canvas bitmap does not depend on page img-src CSP, SVG URL
        // references or external CSS once the capture overlay is installed.
        const bitmap=document.createElement('canvas');
        bitmap.width=snapshot.bitmap.width;
        bitmap.height=snapshot.bitmap.height;
        const context=bitmap.getContext('2d');
        if(!context) throw new Error('Unable to preserve source graphic bitmap');
        context.drawImage(snapshot.bitmap,0,0);
        bitmap.setAttribute('role','img');
        bitmap.setAttribute('aria-label',original.getAttribute('aria-label')||'Captured graphic');
        bitmap.setAttribute('data-nc-rasterized',original.localName);
        bitmap.style.cssText=`display:block!important;width:${snapshot.width}px!important;max-width:100%!important;height:auto!important;aspect-ratio:${snapshot.width} / ${snapshot.height}!important;margin:0!important;`;
        copy.replaceWith(bitmap);
      }
    }
    return {clone,background:backgroundOf(source)};
  }
  async function waitForAssets(root,timeout=10000) {
    let timer;
    const nodes=[...descendants(root)];
    const ready=Promise.all([
      ...nodes.filter(node=>node.localName==='img' && getComputedStyle(node).display!=='none' && node.getClientRects().length).map(async img=>{
        await img.decode();
        if (!img.naturalWidth) throw new Error('Image did not load');
        if (/^(?:data:image\/gif;|.*\.gif(?:[?#]|$))/i.test(img.currentSrc||img.src||'')) throw new Error('Animated GIF images cannot be captured consistently; use a still image');
      }),
      document.fonts?.ready || Promise.resolve()
    ]);
    try {await Promise.race([ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Rendering assets timed out')),timeout);})]);}
    finally {clearTimeout(timer);}
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    for(const node of [root,...nodes.filter(node=>node.hasAttribute('data-nc-pseudo'))]) {
      for(const pseudo of pseudoExpectations.get(node)||[]) {
        const content=getComputedStyle(node,`::${pseudo}`).content;
        if(!content || content==='none' || content==='normal') throw new Error(`Generated CSS content (::${pseudo}) was lost during capture`);
      }
    }
    if(nodes.some(el=>{
      if(el.namespaceURI!==SVG_NS || !['animate','animateMotion','animateTransform'].includes(el.localName)) return false;
      const svg=el.closest('svg');
      return svg?.getClientRects().length && getComputedStyle(svg).display!=='none';
    })) throw new Error('Animated SVG content cannot be captured consistently');
  }
  function freezeAnimations(root) {
    for(const scope of [root,...[...descendants(root)].filter(node=>node.shadowRoot).map(node=>node.shadowRoot)]) {
      for(const animation of scope.getAnimations?.({subtree:true})||[]) {
        try { animation.pause(); } catch { /* Detached or completed animation. */ }
      }
    }
  }
  function assertNoOverflow(root) {
    const bounds=root.getBoundingClientRect();
    const rootOverflow=root.scrollWidth>root.clientWidth+2;
    if(root.scrollHeight>root.clientHeight+2) throw new Error('Vertical overflow: content exceeds measured capture height');
    for(const node of descendants(root)) {
      const rect=visualBounds(node,root);
      if(!rect || !rect.width || !rect.height) continue;
      if(rect.top<bounds.top-2 || rect.bottom>bounds.bottom+2) throw new Error(`Vertical overflow in ${node.localName}; content extends beyond capture bounds`);
      const label=node.matches('.katex-display')?'equation':node.localName;
      const outside=Math.max(bounds.left-rect.left,rect.right-bounds.right,0);
      if(outside>2) throw new Error(`Horizontal overflow in ${label}: extends ${Math.ceil(outside)}px outside the ${root.clientWidth}px capture. Increase Width or shorten this element.`);
      const overflow=getComputedStyle(node).overflowX;
      const intendedClip=clipsAxis(overflow) && (node.namespaceURI===SVG_NS && node.localName==='svg' ||
        isMathSvgClip(node) && onlyMathSvgContent(node));
      if(!intendedClip && node.clientWidth>0 && node.scrollWidth>node.clientWidth+2 && ['auto','scroll','hidden','clip'].includes(overflow)) throw new Error(`Horizontal clipping in ${label}: ${node.scrollWidth}px of content inside a ${node.clientWidth}px element (capture ${root.clientWidth}px). Expand the element or adjust its content.`);
    }
    if(rootOverflow) throw new Error(`Content requires ${root.scrollWidth}px; capture width is ${root.clientWidth}px. Increase Width.`);
  }
  return {cloneReply,waitForAssets,assertNoOverflow,freezeAnimations,visualBounds,descendants};
})();
