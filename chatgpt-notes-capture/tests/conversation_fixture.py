"""Synthetic conversation discovery tests in installed Chrome (no network/login)."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HTML = '''<main>
<div data-message-author-role="user"><div class="markdown">User</div></div>
<div data-message-author-role="assistant" data-message-id="a"><div class="markdown"><p>First</p><div class="prose">Nested</div></div></div>
<div data-message-author-role="assistant" data-message-id="a"><div class="markdown">Duplicate</div></div>
<div data-message-author-role="assistant" hidden><div class="markdown">Hidden</div></div>
<div data-message-author-role="assistant" data-message-id="b"><div data-message-content>Second</div></div>
</main>'''

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    try:
        page = browser.new_page()
        page.set_content(HTML)
        page.add_script_tag(path=str(ROOT / 'conversation.js'))
        result = page.evaluate('''async () => {
          const api=notesConversation;
          const main=document.querySelector('main');
          const entries=api.discover();
          const checks={ids:entries.map(x=>x.id),last:api.select(entries,'last')[0].id,
            outer:entries[0].content.className,all:api.select(entries,'all').length,
            range:api.select(entries,'range',{start:2,end:2})[0].id};
          const reject=fn=>{try{fn();return false;}catch{return true;}};
          checks.invalidRange=reject(()=>api.select(entries,'range',{start:1,end:3}));
          const extra=document.createElement('div');extra.dataset.messageAuthorRole='assistant';extra.dataset.messageId='c';main.append(extra);
          checks.missingLast=reject(()=>api.select(api.discover(),'last'));
          checks.missingAll=reject(()=>api.select(api.discover(),'all'));
          extra.innerHTML='<div class="markdown">One</div><div class="markdown">Two</div>';
          checks.multipleBlocks=reject(()=>api.select(api.discover(),'last'));
          extra.remove();
          const stop=document.createElement('button');stop.dataset.testid='stop-button';stop.textContent='Stop';document.body.append(stop);
          checks.streaming=api.generating();
          try{await api.prepare('all',()=>{},100,450);checks.streamingTimeout=false;}catch{checks.streamingTimeout=true;}
          stop.remove();
          const target=entries[1].content;
          setTimeout(()=>target.textContent='Updated',100);
          const prepared=await api.prepare('all',()=>{},350,2000);
          checks.stable=prepared.snapshot[1].signature==='Updated';
          checks.loaded=prepared.loaded;
          target.textContent='Changed';checks.mutation=reject(()=>api.assertUnchanged(prepared.snapshot,'all'));
          target.textContent='Updated';
          extra.innerHTML='<div class="markdown">Third</div>';main.append(extra);
          checks.scopeChange=reject(()=>api.assertUnchanged(prepared.snapshot,'all'));
          extra.remove();entries[0].node.remove();
          checks.detached=reject(()=>api.assertUnchanged(prepared.snapshot,'all'));
          let cancelled=false;try{await api.prepare('all',()=>{throw Error('Cancelled');},100,500);}catch(e){cancelled=e.message==='Cancelled';}
          checks.cancelled=cancelled;
          return checks;
        }''')
        expected = {'ids':['a','b'],'last':'b','outer':'markdown','all':2,'range':'b','invalidRange':True,'missingLast':True,'missingAll':True,'multipleBlocks':True,'streaming':True,'streamingTimeout':True,'stable':True,'loaded':2,'mutation':True,'scopeChange':True,'detached':True,'cancelled':True}
        assert result == expected, result
        print('Chrome conversation fixture passed:', result)
        # Regression: the first main landmark need not contain the conversation.
        # Explicit assistant turn wrappers and display:contents role nodes must
        # still work, without treating user text or nested duplicate roles as replies.
        page.set_content('''<main><p>Project navigation</p></main>
        <main><article data-turn="assistant"><div class="markdown">Turn fallback</div></article>
        <article data-turn="assistant"><div data-message-author-role="assistant" data-message-id="nested" style="display:contents"><div class="markdown">Nested primary role</div></div></article>
        <article data-turn="user"><div class="markdown">User message</div></article>
        </main><section><div data-message-role="assistant"><div data-message-content>Outside main</div></div></section>''')
        page.add_script_tag(path=str(ROOT / 'conversation.js'))
        fallback = page.evaluate('''() => notesConversation.discover().map(x=>({text:x.content?.textContent,id:x.id,ready:x.ready}))''')
        assert fallback == [{'text':'Turn fallback','id':None,'ready':True},{'text':'Nested primary role','id':'nested','ready':True},{'text':'Outside main','id':None,'ready':True}], fallback
        page.set_content('<main><div data-message-author-role="assistant" hidden>Hidden</div></main>')
        page.add_script_tag(path=str(ROOT / 'conversation.js'))
        error = page.evaluate('''() => {try{notesConversation.select(notesConversation.discover(),'last');return '';}catch(e){return e.message;}}''')
        assert 'role nodes: 1' in error and 'assistant turn nodes: 0' in error, error
        print('Chrome discovery fallback and diagnostic regression passed')
        page.set_content('''<main><div data-chatgpt-assistant-response data-final-response><h4>Assistant</h4><div data-response-body><div data-chatgpt-selection-message-id="modern-1"><div data-markdown-copy><h2>Section 1</h2><p>First</p></div><div data-markdown-copy><h2>Section 2</h2><p>Second</p></div></div></div></div></main>''')
        page.add_script_tag(path=str(ROOT / 'conversation.js'))
        modern = page.evaluate('''() => notesConversation.discover().map(x=>({id:x.id,ready:x.ready,sections:x.content?.querySelectorAll('h2').length,body:x.content?.hasAttribute('data-response-body')}))''')
        assert modern == [{'id':'modern-1','ready':True,'sections':2,'body':True}], modern
        print('Modern ChatGPT response-body regression passed')
    finally:
        browser.close()
