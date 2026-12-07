"use strict";

// Optional semantic Markdown export. Preserve text and academic structure;
// reject unsupported visual components instead of losing content silently.
globalThis.notesStructured = (() => {
  const normalize = text => String(text || '').replace(/\u00a0/g,' ').replace(/[ \t]+/g,' ').trim();
  const escape = text => String(text || '').replace(/\u00a0/g,' ').replace(/[ \t]+/g,' ').replace(/([\\`*_\[\]<>])/g,'\\$1');
  function latex(node) {
    const annotation=node.querySelector('annotation[encoding="application/x-tex"]');
    const source=annotation?.textContent?.trim();
    if(!source) throw new Error('A rendered equation has no recoverable TeX annotation. Use the lossless PNG/PDF output instead.');
    return source;
  }
  function inline(node) {
    if(node.nodeType===Node.TEXT_NODE) return escape(node.nodeValue);
    if(node.nodeType!==Node.ELEMENT_NODE) return '';
    const tag=node.localName;
    if(['script','style','button'].includes(tag)) return '';
    if(tag==='br') return '  \n';
    if(node.classList.contains('katex') || (tag==='math' && !node.closest('.katex'))) {
      const source=latex(node);
      return `$${source}$`;
    }
    if(tag==='img') {
      const src=node.currentSrc||node.src||'';
      if(!src || !/^(?:data:image\/(?:png|jpeg|webp|gif);base64,|https:\/\/)/i.test(src)) throw new Error('An image cannot be represented safely in Markdown. Use PNG/PDF output.');
      const alt=escape(node.alt||'image');
      return `![${alt}](${src.replace(/\)/g,'%29')})`;
    }
    if(['svg','canvas','iframe','video','audio','object','embed'].includes(tag)) throw new Error(`Unsupported visual element <${tag}> in Markdown export. Use PNG/PDF output.`);
    const content=[...node.childNodes].map(inline).join('');
    if(tag==='code') return `\`${(node.textContent||'').replace(/`/g,'\\`')}\``;
    if(tag==='strong'||tag==='b') return `**${content}**`;
    if(tag==='em'||tag==='i') return `*${content}*`;
    if(tag==='a') {
      const target=node.href;
      if(target && /^https:\/\//.test(target)) return `[${content}](${target.replace(/\)/g,'%29')})`;
      return content;
    }
    if(tag==='input' && node.type==='checkbox') return node.checked?'☑':'☐';
    return content;
  }
  function list(node,depth=0) {
    if(depth>8) throw new Error('List nesting exceeds Markdown export limit');
    let result='';
    const items=[...node.children].filter(child=>child.localName==='li');
    items.forEach((item,index)=>{
      const nested=[...item.children].filter(child=>['ul','ol'].includes(child.localName));
      const children=[...item.childNodes].filter(child=>!nested.includes(child));
      const content=normalize(children.map(inline).join(''));
      const prefix=node.localName==='ol'?`${index+Number(node.start||1)}.`:'-';
      result+=`${'  '.repeat(depth)}${prefix} ${content}\n`;
      for(const sublist of nested) result+=list(sublist,depth+1);
    });
    return result+'\n';
  }
  function table(node) {
    const rows=[...node.querySelectorAll('tr')];
    if(!rows.length) return '';
    if(rows.some(row=>[...row.cells].some(cell=>cell.colSpan!==1 || cell.rowSpan!==1))) {
      throw new Error('Merged table cells require visual PNG/PDF output; Markdown would change their structure.');
    }
    const values=rows.map(row=>[...row.cells].map(cell=>{
      if(cell.querySelector('table,pre,ul,ol,svg,canvas')) throw new Error('Nested or visual table content is not supported in Markdown');
      return normalize([...cell.childNodes].map(inline).join('')).replace(/\|/g,'\\|').replace(/\n/g,' ');
    }));
    const width=values[0].length;
    if(!width || values.some(row=>row.length!==width)) throw new Error('Irregular table dimensions cannot be exported reliably as Markdown');
    const row=values.map(cells=>`| ${cells.join(' | ')} |`);
    row.splice(1,0,`| ${Array.from({length:width},()=>'---').join(' | ')} |`);
    return row.join('\n')+'\n\n';
  }
  function block(node) {
    if(node.nodeType===Node.TEXT_NODE) return normalize(node.nodeValue)?escape(node.nodeValue)+'\n\n':'';
    if(node.nodeType!==Node.ELEMENT_NODE) return '';
    const tag=node.localName;
    if(['script','style','button'].includes(tag) || node.closest('[aria-hidden="true"],[hidden]')) return '';
    if(['iframe','video','audio','object','embed','canvas'].includes(tag)) throw new Error(`Cannot reliably export <${tag}> into Markdown; use PNG/PDF.`);
    if(tag==='svg') throw new Error('SVG artwork needs PNG/PDF export');
    if(/^h[1-6]$/.test(tag)) return `${'#'.repeat(Number(tag[1]))} ${normalize([...node.childNodes].map(inline).join(''))}\n\n`;
    if(tag==='pre') {
      const code=node.querySelector('code')||node;
      const lang=/\blanguage-([A-Za-z0-9_+-]+)/.exec(code.className||'')?.[1]||'';
      const source=(code.innerText||code.textContent||'').replace(/\r\n?/g,'\n').replace(/\n+$/,'');
      const ticks='`'.repeat(Math.max(3, ...[...source.matchAll(/`+/g)].map(match=>match[0].length+1)));
      return `${ticks}${lang}\n${source}\n${ticks}\n\n`;
    }
    if(tag==='table') return table(node);
    if(tag==='ul'||tag==='ol') return list(node);
    if(tag==='blockquote') return [...node.childNodes].map(block).join('').trimEnd().split('\n').map(line=>'> '+line).join('\n')+'\n\n';
    if(node.classList.contains('katex-display')) {
      const katex=node.querySelector('.katex')||node;
      return `$$\n${latex(katex)}\n$$\n\n`;
    }
    if(tag==='p'||tag==='figcaption') return normalize([...node.childNodes].map(inline).join(''))+'\n\n';
    if(tag==='img') return inline(node)+'\n\n';
    if(tag==='hr') return '\n---\n\n';
    if(tag==='br') return '\n';
    const meaningfulChildren=[...node.children].some(child=>['p','h1','h2','h3','h4','h5','h6','pre','blockquote','ul','ol','table','figure','div'].includes(child.localName));
    if(!meaningfulChildren) return normalize([...node.childNodes].map(inline).join(''))+'\n\n';
    return [...node.childNodes].map(block).join('');
  }
  function serialize(replies) {
    if(!Array.isArray(replies) || !replies.length) throw new Error('No assistant replies selected for Markdown');
    const pages=replies.map(reply=>{
      const root=reply?.content||reply;
      if(!(root instanceof Element)) throw new Error('Invalid Markdown source');
      // Generated text from ancestor-dependent CSS is not present in the DOM
      // and cannot be reconstructed as Markdown from textContent alone.
      for(const element of [root,...root.querySelectorAll('*')]) {
        if(element.closest('[hidden],[aria-hidden="true"]') || getComputedStyle(element).display==='none') continue;
        const style=getComputedStyle(element);
        if(style.backgroundImage && style.backgroundImage!=='none') {
          throw new Error('CSS background images or charts cannot be exported faithfully as Markdown. Use PNG/PDF or the offline visual HTML export.');
        }
        for(const pseudo of ['before','after']) {
          const value=getComputedStyle(element,`::${pseudo}`).content;
          if(value && value!=='none' && value!=='normal' && value!=='""' && value!=="''" && value!=='" "') {
            throw new Error(`CSS-generated content (::${pseudo}) requires visual PNG/PDF output; Markdown would omit it.`);
          }
        }
      }
      return [...root.childNodes].map(block).join('').trim();
    });
    const markdown=pages.join('\n\n---\n\n').trim()+'\n';
    if(markdown.trim().length<2) throw new Error('Markdown export would be empty');
    return {text:markdown,hasExternalAssets:/!\[[^\]]*\]\(https:\/\//.test(markdown)};
  }
  return {serialize};
})();
