"""Real Chromium pixel regression for graphic content in the capture overlay.

Uses the extension's actual render/content/PDF pipeline and Chrome screenshots.
No ChatGPT account, remote pages, or network access is required.
"""
import base64
import io
import re
import zlib

from PIL import Image
from playwright.sync_api import sync_playwright

from e2e_capture_fixture import build_page, run_capture


COLORS = {
    'svg-css': (210, 30, 130),
    'svg-transform': (65, 200, 185),
    'animated-opacity': (15, 85, 215),
    'animated-transform': (215, 85, 115),
    'waapi-animation': (45, 175, 110),
    'shadow-svg': (25, 170, 55),
    'adopted-style': (202, 225, 35),
    'shadow-canvas': (235, 145, 20),
    'canvas': (25, 105, 225),
    'image': (185, 50, 15),
    'table': (120, 35, 195),
    'math': (10, 160, 175),
}


def install_graphics(page, dark, tall=False):
    return page.evaluate("""([dark,tall]) => {
      const root=document.querySelector('article[data-message-author-role="assistant"] .markdown');
      root.innerHTML=`
        <h2>Graphic capture fixture</h2>
        <div class="graphic-svg">
          <svg class="dynamic-chart" viewBox="0 0 360 75" width="360" height="75" role="img" aria-label="CSS-styled chart">
            <rect class="series" x="12" y="10" width="330" height="55" fill="none"/>
            <rect class="moved" x="-80" y="20" width="70" height="30" fill="none"/>
          </svg>
        </div>
        <div class="animated-plot" style="height:75px">
          <svg width="360" height="70" viewBox="0 0 360 70" role="img" aria-label="Finished CSS animated chart">
            <rect class="reveal-opacity" x="6" y="4" width="145" height="60" fill="rgb(15,85,215)"/>
            <rect class="reveal-transform" x="175" y="4" width="145" height="60" fill="rgb(215,85,115)"/>
          </svg>
        </div>
        <div class="waapi-plot" style="width:300px;height:30px;background:rgb(45,175,110);opacity:0"></div>
        <div class="responsive-host" style="height:140px;width:100%"></div>
        <canvas id="plain-canvas" width="360" height="65" style="display:block;width:360px;height:65px"></canvas>
        <img alt="stationary test image" width="350" height="55"
          src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='350' height='55'%3E%3Crect width='350' height='55' fill='%23b9320f'/%3E%3C/svg%3E">
        <table><tbody><tr><td style="background:rgb(120,35,195);color:white">Data table</td><td>120</td></tr></tbody></table>
        <div class="katex-display" style="background:rgb(10,160,175)">x² + y² = z²</div>
        <p>End of graphical fixture.</p>`;
      const sheet=document.createElement('style');
      if(tall){
        const spacer=document.createElement('div');
        spacer.style.height='800px';
        root.prepend(spacer);
      }
      sheet.textContent=`
        article[data-message-author-role="assistant"] .graphic-svg .series { fill: rgb(210,30,130); }
        article[data-message-author-role="assistant"] .graphic-svg .moved {
          fill:rgb(65,200,185);transform:translateX(120px);
        }
        .animated-plot {animation:chartFadeIn 350ms linear both}
        .animated-plot .reveal-transform {animation:chartScale 350ms linear both;transform-box:fill-box;transform-origin:bottom}
        @keyframes chartFadeIn {from{opacity:0}to{opacity:1}}
        @keyframes chartScale {from{transform:scaleY(0)}to{transform:scaleY(1)}}
        .markdown .dynamic-chart { display:block; }
      `;
      document.head.append(sheet);
      if(dark){
        document.documentElement.style.colorScheme='dark';
        document.body.style.background='#212121';
        root.style.background='#212121';
        root.style.color='#eeeeee';
      }
      const host=root.querySelector('.responsive-host');
      const shadow=host.attachShadow({mode:'open'});
      shadow.innerHTML=`
        <style>
          svg { display:block;width:100%;height:70px }
          .series { fill:rgb(25,170,55) }
          canvas { display:block;width:100%;height:60px }
        </style>
        <svg viewBox="0 0 360 70" width="360" height="70" role="img" aria-label="Shadow chart">
          <rect class="series" x="5" y="4" width="335" height="60"/>
          <rect class="adopted" x="245" y="15" width="75" height="35"/>
        </svg>
        <canvas width="360" height="60"></canvas>`;
      const adopted=new CSSStyleSheet();
      adopted.replaceSync('.adopted { fill:rgb(202,225,35) }');
      shadow.adoptedStyleSheets=[adopted];
      const fillCanvas=(canvas,color)=>{
        const ctx=canvas.getContext('2d');
        ctx.fillStyle=color;ctx.fillRect(8,6,330,45);
      };
      fillCanvas(shadow.querySelector('canvas'),'rgb(235,145,20)');
      fillCanvas(root.querySelector('#plain-canvas'),'rgb(25,105,225)');
      root.querySelector('.waapi-plot').animate([{opacity:0},{opacity:1}],{duration:300,fill:'forwards'});
      window.chartResizeCount=0;window.chartIntersected=false;
      const resize=new ResizeObserver(()=>{
        window.chartResizeCount++;
      });
      resize.observe(host);
      const intersection=new IntersectionObserver(entries=>{
        window.chartIntersected=entries.some(e=>e.isIntersecting);
      });
      intersection.observe(host);
      window.fixtureObservers={resize,intersection};
      if(tall) host.scrollIntoView({block:'center'});
      return {shadowChildren:shadow.children.length, sourceHeight:root.getBoundingClientRect().height};
    }""", [dark,tall])


def image_colors(encoded_pages):
    counts = {name: 0 for name in COLORS}
    for item in encoded_pages:
        image = Image.open(io.BytesIO(base64.b64decode(item['base64']))).convert('RGB')
        for pixel in image.get_flattened_data():
            for name,color in COLORS.items():
                if all(abs(pixel[i]-color[i]) <= 8 for i in range(3)):
                    counts[name]+=1
    return counts


def verify_pdf_pixels(run):
    """The PDF's embedded lossless images must retain the PNG's chart pixels."""
    pdf=base64.b64decode(run['pdf'])
    assert pdf.startswith(b'%PDF-1.4') and re.search(rb'/Count [1-9]',pdf)
    objects=list(re.finditer(
        rb'/Subtype /Image /Width (\d+) /Height (\d+) /ColorSpace /DeviceRGB '
        rb'/BitsPerComponent 8 /Filter /FlateDecode /DecodeParms .*? /Length (\d+) >>\nstream\n',
        pdf, re.DOTALL
    ))
    assert len(objects)==len(run['pngs']), 'PDF image/page count mismatch'
    preserved=set()
    for item,obj in zip(run['pngs'],objects):
        png=Image.open(io.BytesIO(base64.b64decode(item['base64']))).convert('RGB')
        width,height,length=map(int,obj.groups())
        assert width%png.width==0 and height%png.height==0
        scale=width//png.width
        assert scale==height//png.height and scale in (1,2)
        raster=zlib.decompress(pdf[obj.end():obj.end()+length])
        assert len(raster)==height*(width*3+1)
        for name,rgb in COLORS.items():
            position=next((index for index,pixel in enumerate(png.get_flattened_data()) if pixel==rgb),None)
            if position is None:continue
            x,y=position%png.width,position//png.width
            x=x*scale+scale-1
            y=y*scale+scale-1
            start=y*(width*3+1)
            assert raster[start]==1, 'Expected PNG Sub filter'
            pixel=tuple(sum(raster[start+1+3*k+channel] for k in range(x+1))%256 for channel in range(3))
            assert pixel==rgb,(name,pixel,rgb)
            preserved.add(name)
    assert preserved==set(COLORS),preserved


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True)
        try:
            for viewport_width,dark in ((880,False),(880,True),(1000,False),(1000,True),(1440,False),(1440,True)):
                page=build_page(browser)
                page.set_viewport_size({'width':viewport_width,'height':720})
                setup=install_graphics(page,dark)
                page.wait_for_function('window.chartResizeCount > 0 && window.chartIntersected')
                page.wait_for_function("getComputedStyle(document.querySelector('.animated-plot')).opacity==='1'")
                run=run_capture(page,'both')
                assert run['result']['phase']=='Completed',run['result']
                colors=image_colors(run['pngs'])
                print('Viewport:',viewport_width,'Theme:', 'dark' if dark else 'light', 'setup:',setup, 'PNG color counts:',colors,flush=True)
                assert all(count >= 450 for count in colors.values()),colors
                verify_pdf_pixels(run)
                page.close()
            # Force capture to scroll the fixed overlay by at least one viewport
            # before reaching the graphics, exercising translated screenshot tiles.
            page=build_page(browser)
            setup=install_graphics(page,False,tall=True)
            page.wait_for_function('window.chartResizeCount > 0 && window.chartIntersected')
            run=run_capture(page,'both')
            assert run['result']['phase']=='Completed',run['result']
            assert setup['sourceHeight']>page.viewport_size['height']
            assert all(count>=450 for count in image_colors(run['pngs']).values())
            verify_pdf_pixels(run)
            print('Translated multi-viewport graphics retained in PNG and PDF:',run['screens'],'actual Chrome screenshots',flush=True)
            page.close()
            page=build_page(browser,scale=2)
            install_graphics(page,True)
            page.wait_for_function('window.chartResizeCount > 0 && window.chartIntersected')
            run=run_capture(page,'both')
            assert run['result']['phase']=='Completed',run['result']
            assert all(count>=450 for count in image_colors(run['pngs']).values())
            verify_pdf_pixels(run)
            print('High-DPI graphics retained in PNG and 2x PDF images',flush=True)
            page.close()
        finally:
            browser.close()
