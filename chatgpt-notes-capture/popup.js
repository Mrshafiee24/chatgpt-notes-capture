"use strict";
const $ = id => document.getElementById(id);
const statusKey = 'captureStatus';
const prefsKey = 'capturePreferences';
const fields = ['scope','segmentation','review','width','height','padding','folder','format'];
const sectionPrompt = 'Write complete academic notes in independent sections. Start each section with a level-2 Markdown heading (##). Target a rendered height of about 1150 CSS pixels at 1100 CSS pixels width, with a maximum of 1350 pixels as a layout goal, not a guarantee. Keep paragraphs short, preserve Persian RTL and English technical terms, use separate display equations, and avoid wide tables. If a section becomes long, continue under a new level-2 heading with a meaningful title. Never omit required concepts merely to meet the size target.';
async function savePreferences() {
  if (!$('settings').checkValidity()) return;
  await chrome.storage.local.set({[prefsKey]:Object.fromEntries(fields.map(id=>[id,$(id).value]))});
}
async function restorePreferences() {
  const data=await chrome.storage.local.get(prefsKey);
  const prefs=data[prefsKey]||{};
  for(const id of fields) if(typeof prefs[id]==='string') $(id).value=prefs[id];
  if(!$('settings').checkValidity() || fields.some(id=>$(id).tagName==='SELECT' && !$(id).value)) {for(const id of fields) {if($(id).tagName==='SELECT') {const options=[...$(id).options];$(id).selectedIndex=Math.max(0,options.findIndex(option=>option.defaultSelected));}else $(id).value=$(id).defaultValue;}}
}
async function request(type, extras={}) {
  const res = await chrome.runtime.sendMessage({type,...extras});
  if (!res || res.error) throw new Error(res?.error || 'Capture worker did not respond');
  return res;
}
async function refresh() {
  const {captureStatus: state} = await chrome.storage.local.get(statusKey);
  $('phase').textContent = state?.phase || 'Idle';
  $('message').textContent = state?.message || 'Open a ChatGPT conversation to begin.';
  const outputFormat=state?.settings?.format||'png';
  $('saved').textContent = state?.count ? `${state.count} page(s) captured${outputFormat==='pdf'?'':` · ${state.files?.length||0} PNG(s) saved`}${state.pdfSaved?' · PDF saved':''}` : '';
  const active=['Preparing','Capturing','Saving','Paused','Cancelling'].includes(state?.phase);
  $('startBtn').disabled = active;
  $('exportBtn').disabled = active || !state?.jobId;
  $('showOutputBtn').disabled=active || !state?.count || !!state?.destinationId;
  $('chooseFolderBtn').disabled=active;
  const {captureDestination}=await chrome.storage.local.get('captureDestination');
  $('destinationLabel').textContent=captureDestination?.name?`Selected folder: ${captureDestination.name}`:'Chrome downloads / ChatGPT_Notes';
  $('outputSession').textContent=state?.session?`Last session: ${state.session}`:'';
  $('progress').max=state?.totalReplies||1;
  $('progress').value=state?.completedReplies||0;
  $('replies').textContent=state?.totalReplies?`${state.completedReplies||0}/${state.totalReplies} selected replies completed · ${state.loadedReplies??'?'} loaded`:'';
  for(const id of [...fields,'presetBtn']) $(id).disabled=active;
  $('cancelBtn').disabled = !['Preparing','Capturing','Saving','Paused'].includes(state?.phase);
}
$('settings').addEventListener('submit',async event => {
  event.preventDefault();
  const width = Number($('width').value), maxHeight=Number($('height').value), startNumber=1,padding=Number($('padding').value);
  const folder = $('folder').value;
  if (![width,maxHeight,startNumber].every(Number.isInteger) || width<500 || width>2200 || maxHeight<300 || maxHeight>5000 || startNumber<1 || startNumber>999999 || !/^[A-Za-z0-9_-]+$/.test(folder)) {
    $('message').textContent='Check dimensions, numbering and folder label.';return;
  }
  const session = `${folder}_${new Date().toISOString().replace(/[-:.TZ]/g,'')}_${crypto.randomUUID().slice(0,8)}`;
  $('startBtn').disabled=true;
  try {await chrome.storage.local.set({[prefsKey]:Object.fromEntries(fields.map(id=>[id,$(id).value]))});const {captureDestination}=await chrome.storage.local.get('captureDestination');await request('START',{settings:{width,maxHeight,startNumber,padding,scope:$('scope').value,segmentation:$('segmentation').value,reviewSections:$('review').value==='on',format:$('format').value,session,destinationId:captureDestination?.id||null}});await refresh();window.close();}
  catch(error) {await refresh();$('message').textContent=error.message;}
});
$('cancelBtn').addEventListener('click',async()=>{try{await request('CANCEL');}catch(error){$('message').textContent=error.message;}});
$('settings').addEventListener('change',()=>savePreferences().catch(error=>{$('message').textContent=error.message;}));
$('presetBtn').addEventListener('click',async()=>{try{$('width').value='1100';$('height').value='1350';$('padding').value='24';$('segmentation').value='sections';await savePreferences();}catch(error){$('message').textContent=error.message;}});
$('exportBtn').addEventListener('click',async()=>{try{const result=await request('EXPORT_MANIFEST');$('message').textContent=result.completed?'Manifest saved in session folder.':'Manifest download requested. Check Downloads for completion.';}catch(error){$('message').textContent=error.message;}});
$('chooseFolderBtn').addEventListener('click',async()=>{try{await request('CHOOSE_FOLDER');window.close();}catch(error){$('message').textContent=error.message;}});
$('showOutputBtn').addEventListener('click',async()=>{try{await request('SHOW_OUTPUT');}catch(error){$('message').textContent=error.message;}});
$('downloadsBtn').addEventListener('click',async()=>{try{await request('SHOW_DOWNLOADS');}catch(error){$('message').textContent=error.message;}});
// Inspect only structural metadata, not conversation text, HTML, IDs or URLs.
function inspectPageStructure() {
  const selector='.markdown,[class*="prose"],[data-message-content]';
  const safeToken=value=>typeof value==='string' && /^[a-zA-Z0-9_:-]{1,100}$/.test(value) ? value : null;
  const describe=node=>({tag:node.localName,classes:[...node.classList].slice(0,20).map(safeToken).filter(Boolean),attributes:node.getAttributeNames().filter(name=>name.startsWith('data-')||name.startsWith('aria-')),markers:Object.fromEntries(['data-testid','data-turn','data-author-role','data-message-role','data-message-author-role','role'].map(name=>[name,safeToken(node.getAttribute(name))]).filter(([,value])=>value)),display:getComputedStyle(node).display,childTags:[...node.children].slice(0,15).map(child=>child.localName),actionMarkers:[...new Set([...node.querySelectorAll('button[data-testid]')].map(button=>safeToken(button.getAttribute('data-testid'))).filter(Boolean))].slice(0,20)});
  const candidates=[...document.querySelectorAll(selector)].filter(node=>!node.closest('#notes-capture-overlay'));
  return {candidateCount:candidates.length,mainCount:document.querySelectorAll('main').length,roleCount:document.querySelectorAll('[data-message-author-role]').length,candidates:candidates.slice(-12).map(node=>{const ancestors=[];for(let current=node;current&&ancestors.length<9;current=current.parentElement) ancestors.push(describe(current));return {ancestors};})};
}
$('diagnosticsBtn').addEventListener('click',async()=>{
  try {
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    if(!tab?.id || !/^https:\/\/chatgpt\.com\//i.test(tab.url||'')) throw new Error('Open the ChatGPT conversation first');
    const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:inspectPageStructure});
    $('diagnosticsOutput').value=JSON.stringify(result.result,null,2);
    $('diagnosticsPanel').hidden=false;
    $('message').textContent='Structure report ready. Copy diagnostics to share it.';
  } catch(error) {$('message').textContent=error.message;}
});
$('copyDiagnosticsBtn').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('diagnosticsOutput').value);$('message').textContent='Diagnostics copied.';}catch{$('diagnosticsOutput').focus();$('diagnosticsOutput').select();$('message').textContent='Press Ctrl+C to copy the selected report.';}});
$('promptBtn').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(sectionPrompt);$('message').textContent='Section prompt copied.';}catch(error){$('message').textContent=error.message;}});
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes[statusKey]||changes.captureDestination))refresh();});
restorePreferences().then(refresh).catch(error=>{$('message').textContent=error.message;});
