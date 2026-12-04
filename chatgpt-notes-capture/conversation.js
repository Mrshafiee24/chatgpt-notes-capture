"use strict";

globalThis.notesConversation = (() => {
  const ROLE = '[data-message-author-role="assistant"]';
  const CONTENT = '.markdown,[class*="prose"],[data-message-content]';
  const STOP = '[data-testid="stop-button"],button[aria-label="Stop generating"],button[aria-label="Stop streaming"]';
  const visible = el => el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[hidden],[aria-hidden="true"],#notes-capture-overlay');
  const generating = () => [...document.querySelectorAll(STOP)].some(visible) || [...document.querySelectorAll(ROLE+'[aria-busy="true"],'+ROLE+' [aria-busy="true"]')].some(visible);
  function discover() {
    const root = document.querySelector('main') || document.body;
    const messages = [...root.querySelectorAll(ROLE)].filter(el=>visible(el) && !el.parentElement?.closest(ROLE));
    const entries = [];
    const ids = new Set();
    for (const node of messages) {
      const id = node.getAttribute('data-message-id') || node.closest('[data-message-id]')?.getAttribute('data-message-id') || null;
      if (id && ids.has(id)) continue;
      if (id) ids.add(id);
      const candidates = (node.matches(CONTENT) ? [node] : [...node.querySelectorAll(CONTENT)]).filter(visible);
      const blocks = candidates.filter(el=>!candidates.some(other=>other!==el && other.contains(el)));
      // Multiple disjoint content blocks cannot safely be reduced to the first.
      const content = blocks.length===1 ? blocks[0] : null;
      const ready = !!content && (!!content.textContent.trim() || !!content.querySelector('img,svg,canvas,table,math'));
      entries.push({node,id,content,ready,reason:ready?null:blocks.length>1?'multiple content blocks':'missing or empty content'});
    }
    return entries;
  }
  function select(entries,scope) {
    if (!entries.length) throw new Error('No loaded assistant replies found');
    const selected = scope==='all' ? entries : [entries.at(-1)];
    const missing = selected.filter(entry=>!entry.ready);
    if (missing.length) throw new Error(`${missing.length} selected assistant reply(s) cannot be captured: ${missing[0].reason}`);
    return selected;
  }
  const signature = entry => entry.content.innerHTML;
  const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
  function assertUnchanged(snapshot, scope) {
    if (generating()) throw new Error('ChatGPT is generating a response');
    for (const item of snapshot) {
      if (!item.node.isConnected || !item.content.isConnected || !item.node.contains(item.content) || signature(item)!==item.signature) throw new Error('Selected assistant content changed or was unloaded during capture');
    }
    if (scope) {
      const current = select(discover(),scope);
      if (current.length !== snapshot.length || current.some((item,i)=>item.node!==snapshot[i].node || item.content!==snapshot[i].content)) throw new Error('Selected conversation scope changed during capture');
    }
  }
  async function prepare(scope,checkCancelled=()=>{},quietMs=1200,timeoutMs=15000) {
    const deadline=Date.now()+timeoutMs;
    let previous=null,quietSince=0,lastError=null;
    while(Date.now()<deadline) {
      checkCancelled();
      if(generating()) {previous=null;lastError=null;await delay(200);continue;}
      const entries=discover();
      let selected;
      try {selected=select(entries,scope);lastError=null;} catch(error) {previous=null;lastError=error;await delay(200);continue;}
      const current=selected.map(entry=>({...entry,signature:signature(entry)}));
      const same=previous && previous.length===current.length && previous.every((item,i)=>item.node===current[i].node && item.content===current[i].content && item.signature===current[i].signature);
      if(!same) quietSince=Date.now();
      previous=current;
      if(Date.now()-quietSince>=quietMs) return {snapshot:current,loaded:entries.length,scope};
      await delay(200);
    }
    if(lastError) throw lastError;
    throw new Error('Conversation did not become stable; finish generation and retry');
  }
  return {discover,select,prepare,assertUnchanged,generating};
})();
