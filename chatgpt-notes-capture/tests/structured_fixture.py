"""Chrome regression for opt-in, guarded academic Markdown serialization."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    try:
        page=browser.new_page()
        page.set_content('''<meta charset="utf-8"><main><article id="reply" dir="rtl">
          <h2>یادگیری عمیق — Deep Learning</h2>
          <p>فارسی and <strong>English</strong> with <em>attention</em> and <code>Adam()</code>.</p>
          <div class="katex-display"><span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">\\nabla_\\theta J</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">∇θJ</span></span></div>
          <pre><code class="language-python">import torch\nmodel = torch.nn.Linear(8, 2)</code></pre>
          <table><tr><th>Architecture</th><th>دقت</th></tr><tr><td>CNN</td><td>۸۳٫۸۷٪</td></tr></table>
          <ul><li>one <input type="checkbox" checked></li><li>two <input type="checkbox"></li></ul>
          <img alt="chart" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==">
        </article></main>''')
        page.add_script_tag(path=str(ROOT/'structured.js'))
        output=page.evaluate("""() => notesStructured.serialize([document.querySelector('#reply')])""")
        md=output['text']
        assert md.startswith('## یادگیری عمیق — Deep Learning'),md
        assert '**English**' in md and '*attention*' in md
        assert '`Adam()`' in md
        assert '$$\n\\nabla_\\theta J\n$$' in md
        assert '```python\nimport torch' in md
        assert '| Architecture | دقت |' in md
        assert '☑' in md and '☐' in md
        assert '![chart](data:image/png;base64,' in md
        assert output['hasExternalAssets'] is False
        print('Structured Markdown Chrome: RTL/LTR, LaTeX, code, table, checkbox and embedded PNG passed')

        checks=page.evaluate("""() => {
          const source=document.querySelector('#reply');
          const errors={};
          const add=(name,markup)=>{
            const node=document.createElement('div');node.innerHTML=markup;source.append(node);
            try {notesStructured.serialize([source]); errors[name]='unexpected success';}
            catch(error){errors[name]=error.message;}
            node.remove();
          };
          add('canvas','<canvas width="50" height="50"></canvas>');
          add('table','<table><tr><td colspan="2">Merged</td></tr></table>');
          add('formula','<span class="katex">Formula without TeX</span>');
          add('svg','<svg width="10" height="10"><circle cx="5" cy="5" r="3"/></svg>');
          const sheet=document.createElement('style');sheet.textContent='#reply p::before { content:"IMPORTANT"; }';document.head.append(sheet);
          try{notesStructured.serialize([source]);errors.generated='unexpected success';}
          catch(error){errors.generated=error.message;}
          sheet.remove();
          source.style.backgroundImage='linear-gradient(red, blue)';
          try{notesStructured.serialize([source]);errors.background='unexpected success';}
          catch(error){errors.background=error.message;}
          source.style.backgroundImage='none';
          return errors;
        }""")
        for key in ('canvas','table','formula','svg','generated','background'):
            assert checks[key]!='unexpected success' and checks[key],checks
        print('Structured Markdown unsupported content rejected explicitly:',checks)
    finally:
        browser.close()
