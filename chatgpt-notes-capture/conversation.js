"use strict";

globalThis.notesConversation = (() => {
  const ROLE = '[data-message-author-role="assistant"]';
  const MODERN = '[data-chatgpt-assistant-response]';
  const BODY = '[data-response-body]';
  const TURN = '[data-turn="assistant"],[data-author-role="assistant"],[data-message-role="assistant"]';
  const CONTENT = '.markdown,[class*="prose"],[data-message-content]';
  const STOP = '[data-testid="stop-button"],button[aria-label="Stop generating"],button[aria-label="Stop streaming"]';
  const visible = el => el.isConnected && !el.closest('[hidden],[aria-hidden="true"],#notes-capture-overlay') && getComputedStyle(el).visibility !== 'hidden' && (el.getClientRects().length > 0 || (getComputedStyle(el).display==='contents' && [...el.children].some(visible)));
  const generating = () => [...document.querySelectorAll(STOP)].some(visible) || [...document.querySelectorAll(`${ROLE}[aria-busy="true"],${ROLE} [aria-busy="true"],${MODERN}[aria-busy="true"],${MODERN} [aria-busy="true"]`)].some(visible);
  function discover() {
    // ChatGPT layouts may have multiple main landmarks or put turns outside main.
    // Prefer explicit message roles; use explicitly assistant-marked turn wrappers
    // only where no assistant message node is present. Never infer role by text.
    const messages = [...document.querySelectorAll(`${MODERN},${ROLE},${TURN}`)].filter(el=>{
      if (!visible(el)) return false;
      if (el.matches(MODERN)) return !el.parentElement?.closest(MODERN);
      if (el.closest(MODERN) || el.querySelector(MODERN)) return false;
      if (el.matches(ROLE)) return !el.parentElement?.closest(ROLE);
      return !el.closest(ROLE) && !el.querySelector(ROLE) && !el.parentElement?.closest(TURN) && !el.querySelector('[data-message-author-role="user"]');
    });
    const entries = [];
    const ids = new Set();
    for (const node of messages) {
      const modern = node.matches(MODERN);
      const id = node.getAttribute('data-message-id') || node.closest('[data-message-id]')?.getAttribute('data-message-id') || (modern ? node.querySelector('[data-chatgpt-selection-message-id]')?.getAttribute('data-chatgpt-selection-message-id') : null) || null;
      if (id && ids.has(id)) continue;
      if (id) ids.add(id);
      const candidates = (modern ? [...node.querySelectorAll(BODY)] : node.matches(CONTENT) ? [node] : [...node.querySelectorAll(CONTENT)]).filter(visible);
      const blocks = candidates.filter(el=>!candidates.some(other=>other!==el && other.contains(el)));
      // Multiple disjoint content blocks cannot safely be reduced to the first.
      const content = blocks.length===1 ? blocks[0] : null;
      const ready = !!content && (!!content.textContent.trim() || !!content.querySelector('img,svg,canvas,table,math'));
      entries.push({node,id,content,ready,reason:ready?null:blocks.length>1?'multiple content blocks':'missing or empty content'});
    }
    return entries;
  }
  function select(entries,scope,range=null) {
    if (!entries.length) throw new Error(`No loaded assistant replies found (modern response nodes: ${document.querySelectorAll(MODERN).length}, response bodies: ${document.querySelectorAll(BODY).length}, role nodes: ${document.querySelectorAll(ROLE).length}, assistant turn nodes: ${document.querySelectorAll(TURN).length}, content nodes: ${document.querySelectorAll(CONTENT).length}).`);
    let selected;
    if(scope==='range') {
      const start=range?.start,end=range?.end;
      if(!Number.isInteger(start) || !Number.isInteger(end) || start<1 || end<start || end>entries.length) {
        throw new Error(`Reply range ${start ?? '?'}–${end ?? '?'} is unavailable; only ${entries.length} loaded assistant replies were found. Scroll through the conversation or change the range.`);
      }
      selected=entries.slice(start-1,end);
    } else selected=scope==='all' ? entries : [entries.at(-1)];
    const missing = selected.filter(entry=>!entry.ready);
    if (missing.length) throw new Error(`${missing.length} selected assistant reply(s) cannot be captured: ${missing[0].reason}`);
    return selected;
  }
  const signature = entry => entry.content.innerHTML;
  const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
  function assertUnchanged(snapshot, scope, range=null) {
    if (generating()) throw new Error('ChatGPT is generating a response');
    for (const item of snapshot) {
      if (!item.node.isConnected || !item.content.isConnected || !item.node.contains(item.content) || signature(item)!==item.signature) throw new Error('Selected assistant content changed or was unloaded during capture');
    }
    if (scope) {
      const current = select(discover(),scope,range);
      if (current.length !== snapshot.length || current.some((item,i)=>item.node!==snapshot[i].node || item.content!==snapshot[i].content)) throw new Error('Selected conversation scope changed during capture');
    }
  }
  async function prepare(scope,checkCancelled=()=>{},quietMs=1200,timeoutMs=15000,range=null) {
    const deadline=Date.now()+timeoutMs;
    let previous=null,quietSince=0,lastError=null;
    while(Date.now()<deadline) {
      checkCancelled();
      if(generating()) {previous=null;lastError=null;await delay(200);continue;}
      const entries=discover();
      let selected;
      try {selected=select(entries,scope,range);lastError=null;} catch(error) {previous=null;lastError=error;await delay(200);continue;}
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
