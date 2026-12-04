"use strict";
const $ = id => document.getElementById(id);
const statusKey = 'captureStatus';
async function request(type, extras={}) {
  const res = await chrome.runtime.sendMessage({type,...extras});
  if (res?.error) throw new Error(res.error);
  return res;
}
async function refresh() {
  const {captureStatus: state} = await chrome.storage.local.get(statusKey);
  $('phase').textContent = state?.phase || 'Idle';
  $('message').textContent = state?.message || 'Open a ChatGPT conversation to begin.';
  $('saved').textContent = state?.count ? `${state.count} image(s) requested for download` : '';
  $('cancelBtn').disabled = !['Preparing','Capturing','Saving'].includes(state?.phase);
}
$('settings').addEventListener('submit',async event => {
  event.preventDefault();
  const width = Number($('width').value), maxHeight=Number($('height').value), startNumber=Number($('start').value);
  const folder = $('folder').value;
  if (![width,maxHeight,startNumber].every(Number.isInteger) || width<500 || width>2200 || maxHeight<300 || maxHeight>5000 || startNumber<1 || startNumber>999999 || !/^[A-Za-z0-9_-]+$/.test(folder)) {
    $('message').textContent='Check dimensions, numbering and folder label.';return;
  }
  const session = `${folder}_${new Date().toISOString().replace(/[-:.TZ]/g,'').slice(0,14)}`;
  $('startBtn').disabled=true;
  try {await request('START',{settings:{width,maxHeight,startNumber,scope:$('scope').value,session}});await refresh();}
  catch(error) {$('phase').textContent='Failed';$('message').textContent=error.message;}
  finally {$('startBtn').disabled=false;}
});
$('cancelBtn').addEventListener('click',async()=>{try{await request('CANCEL');}catch(error){$('message').textContent=error.message;}});
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes[statusKey])refresh();});
refresh();
