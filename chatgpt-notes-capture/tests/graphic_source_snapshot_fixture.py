"""Regression: graphics styled by live ancestor CSS disappear in capture clones.

The source contains a chart painted by a CSS gradient inside SVG foreignObject.
The chart wrapper survives cloneNode, but the ancestor-dependent CSS no longer
matches inside the capture overlay. Compare actual Chromium screenshots.
"""
import base64
import io
import re
import zlib
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
from e2e_capture_fixture import build_page,run_capture

ROOT=Path(__file__).resolve().parents[1]


def green_pixels(png):
    image=Image.open(io.BytesIO(png)).convert("RGB")
    return sum(1 for r,g,b in image.get_flattened_data() if 40<r<110 and g>155 and b<120)


def pdf_green_pixels(pdf):
    """Read the actual RGB bitmap embedded by notesPdf (PNG Sub predictor)."""
    count=0
    for match in re.finditer(
        rb'/Subtype /Image /Width (\d+) /Height (\d+) /ColorSpace /DeviceRGB '
        rb'/BitsPerComponent 8 /Filter /FlateDecode /DecodeParms .*? /Length (\d+) >>\nstream\n',
        pdf,re.DOTALL
    ):
        width,height,size=map(int,match.groups())
        data=zlib.decompress(pdf[match.end():match.end()+size])
        stride=1+3*width
        assert len(data)==height*stride
        for y in range(height):
            start=y*stride
            assert data[start]==1
            previous=[0,0,0]
            for x in range(width):
                offset=start+1+x*3
                for channel in range(3):
                    previous[channel]=(previous[channel]+data[offset+channel])%256
                if 40<previous[0]<110 and previous[1]>155 and previous[2]<120:
                    count+=1
    return count


if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="chrome",headless=True)
        try:
            page=browser.new_page(viewport={"width":1050,"height":760})
            page.set_content("""<!DOCTYPE html><style>
              body{background:rgb(12,12,12);color:white;margin:0}
              article .viz-surface{background-image:linear-gradient(90deg,rgb(70,195,75),rgb(70,195,75));}
              svg{display:block}
              </style>
              <article data-message-author-role="assistant"><div class="markdown" style="width:800px">
              <h2>Action-value convergence</h2>
              <svg id="dynamic-viz" width="600" height="280" viewBox="0 0 600 280">
                <foreignObject width="600" height="280">
                  <div xmlns="http://www.w3.org/1999/xhtml" class="viz-surface" style="width:600px;height:280px"></div>
                </foreignObject>
              </svg>
              <p>Illustrative Convergence of Action-Value Estimation</p>
              </div></article>""")
            page.add_script_tag(path=str(ROOT/"render.js"))
            original=page.locator("#dynamic-viz").screenshot()
            page.evaluate("""() => {
              const source=document.querySelector(".markdown");
              const {clone}=notesRender.cloneReply(source);
              clone.id="capture-copy";
              clone.style="width:800px";
              const overlay=document.createElement("div");
              overlay.id="notes-capture-overlay";
              overlay.style="position:fixed;inset:0;background:rgb(12,12,12)";
              overlay.append(clone);
              document.documentElement.append(overlay);
            }""")
            copied=page.locator("#capture-copy #dynamic-viz").screenshot()
            assert green_pixels(original)>10000 and green_pixels(copied)==0
            print("Before full-capture fallback: source pixels",green_pixels(original),
                  "clone pixels",green_pixels(copied),flush=True)
            page.close()
            for theme,tall,scale,output in (("light",False,1,"both"),("dark",False,1,"both"),
                                            ("dark",True,1,"both"),("light",False,2,"both"),
                                            ("dark",False,1,"pdf")):
                page=build_page(browser,scale=scale)
                page.evaluate("""({theme,tall})=>{
                  const content=document.querySelector("article[data-message-author-role=assistant] .markdown");
                  content.innerHTML=`<h2>Responsive chart regression</h2>
                    <svg id="dynamic-viz" width="600" height="280" viewBox="0 0 600 280">
                      <foreignObject width="600" height="280">
                        <div xmlns="http://www.w3.org/1999/xhtml" class="viz-surface" style="width:600px;height:280px"></div>
                      </foreignObject>
                    </svg>
                    <p>Illustrative Convergence of Action-Value Estimation</p>`;
                  if(tall){
                    const spacer=document.createElement('div');
                    spacer.style.height='1100px';
                    content.prepend(spacer);
                  }
                  const css=document.createElement('style');
                  css.textContent='article .viz-surface{background-image:linear-gradient(90deg,rgb(70,195,75),rgb(70,195,75))} #notes-capture-overlay canvas[data-nc-rasterized]{opacity:0!important}';
                  document.head.append(css);
                  if(theme==='dark'){
                    document.body.style.background='rgb(12,12,12)';
                    content.style.background='rgb(12,12,12)';
                    content.style.color='white';
                  }
                }""",{"theme":theme,"tall":tall})
                assert green_pixels(page.locator("#dynamic-viz").screenshot())>10000
                if tall:
                    page.evaluate("window.scrollTo(0,0)")
                    assert page.evaluate("window.scrollY")==0
                run=run_capture(page,output)
                assert run['result']['phase']=='Completed',run['result']
                assert any('Preserving' in (status.get('message') or '') and status.get('phase')=='Capturing'
                           for status in run['progress']),run['progress']
                assert all(status.get('phase') in ('Capturing','Saving') for status in run['progress'])
                if tall:
                    assert page.evaluate("window.scrollY")==0,"Capture changed the source page's scroll position"
                pngs=[base64.b64decode(item['base64']) for item in run['pngs']]
                count=sum(green_pixels(data) for data in pngs)
                if output=='both':
                    assert count>10000,(theme,count,run['result'])
                else:
                    assert not pngs
                assert run['pdf'],'Expected PDF in combined output'
                pdf=base64.b64decode(run['pdf'])
                if output=='pdf':
                    count=pdf_green_pixels(pdf)
                    assert count>10000,(theme,count,run['result'])
                    print(f"PDF-only source chart pixels preserved: {count}",flush=True)
                    page.close()
                    continue
                objects=list(re.finditer(
                    rb'/Subtype /Image /Width (\d+) /Height (\d+) /ColorSpace /DeviceRGB '
                    rb'/BitsPerComponent 8 /Filter /FlateDecode /DecodeParms .*? /Length (\d+) >>\nstream\n',
                    pdf,re.DOTALL
                ))
                assert len(objects)==len(pngs)
                found=False
                for png,obj in zip(pngs,objects):
                    image=Image.open(io.BytesIO(png)).convert('RGB')
                    width,height,size=map(int,obj.groups())
                    assert width%image.width==0 and height%image.height==0
                    ratio=width//image.width
                    assert ratio==height//image.height and ratio in (1,2)
                    matching=next(((index,pixel) for index,pixel in enumerate(image.get_flattened_data())
                                   if 40<pixel[0]<110 and pixel[1]>155 and pixel[2]<120),None)
                    if matching:
                        index,color=matching
                        data=zlib.decompress(pdf[obj.end():obj.end()+size])
                        x=index%image.width*ratio
                        y=index//image.width*ratio
                        row=y*(width*3+1)
                        assert data[row]==1
                        actual=tuple(sum(data[row+1+3*i+channel] for i in range(x+1))%256 for channel in range(3))
                        assert actual==color,(actual,color)
                        found=True
                assert found,'PDF lost source chart color'
                print(f"Capture from original DOM: {theme}, scrolled={tall}, scale={scale} source chart preserved in PNG and PDF ({count} pixels)",flush=True)
                page.close()
        finally:
            browser.close()
