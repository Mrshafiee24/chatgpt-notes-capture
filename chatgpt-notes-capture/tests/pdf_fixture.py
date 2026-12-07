"""Synthetic, installed-Chrome PDF export smoke test; no user profile or network.

Run with: python tests/pdf_fixture.py
"""
import base64
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    try:
        page = browser.new_page()
        page.set_content('<meta charset="utf-8"><p>PDF browser fixture</p>')
        page.add_script_tag(path=str(ROOT / "pdf.js"))
        data_url = page.evaluate("""async () => {
          const writer = new notesPdf.Writer();
          for (const [label,color] of [['صفحه اول — Speech AI','#112233'],['Page 2 — ML','#224466']]) {
            const canvas = document.createElement('canvas');
            canvas.width = 320; canvas.height = 140;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,320,140);
            ctx.fillStyle = color; ctx.fillRect(0,0,320,15);
            ctx.fillStyle = '#111111'; ctx.font = '20px sans-serif';
            ctx.fillText(label,16,75);
            await writer.addCanvas(canvas);
          }
          return writer.toDataUrl();
        }""")
        assert data_url.startswith("data:application/pdf;base64,")
        pdf = base64.b64decode(data_url.split(",", 1)[1])
        assert pdf.startswith(b"%PDF-1.4\n")
        assert b"/Count 2" in pdf
        assert b"/Subtype /Image" in pdf
        # Confirm the browser can hold the exported document as a PDF Blob.
        rendered = page.evaluate("""async (url) => {
          const bytes = Uint8Array.from(atob(url.split(',')[1]), c=>c.charCodeAt(0));
          const blob = new Blob([bytes],{type:'application/pdf'});
          return {size:blob.size,header:new TextDecoder().decode(bytes.slice(0,8))};
        }""", data_url)
        assert rendered["size"] == len(pdf) and rendered["header"].startswith("%PDF-1.4")
        print(f"Chrome PDF encoding fixture passed: 2 pages, {len(pdf)} bytes")
    finally:
        browser.close()
