"""Independent PDFium rendering and visual geometry checks in installed Chrome.

PDF files are built by notesPdf but decoded and rasterized by Chromium's PDFium
viewer. Pillow inspects the actual screenshot of PDFium's rendered document.
No OCR, downloads, external PDF libraries or ChatGPT access required.
"""
import base64
import io
from pathlib import Path

from PIL import Image,ImageChops,ImageStat
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
COLORS={'red':(230,40,30),'green':(20,170,60),'blue':(30,75,225)}
# Three unambiguous swatches at different x/y positions.
RECTS={'red':(25,30,90,45),'green':(275,150,90,45),'blue':(80,455,90,45)}


def bbox_for_color(image,rgb):
    pix=image.convert('RGB')
    # PDFium can resample but should not change large solid regions' colors.
    stride=3
    found=[]
    for y in range(0,pix.height,stride):
        for x in range(0,pix.width,stride):
            if x<350: continue  # Ignore PDFium's thumbnail sidebar.
            color=pix.getpixel((x,y))
            if max(abs(color[i]-rgb[i]) for i in range(3))<=14:
                found.append((x,y))
    if not found: raise AssertionError(f'Color {rgb} missing in independently rendered PDF')
    return min(x for x,_ in found),min(y for _,y in found),max(x for x,_ in found),max(y for _,y in found)


def mid(box):
    return ((box[0]+box[2])/2,(box[1]+box[3])/2)


with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    try:
        builder=browser.new_page()
        builder.set_content('<meta charset="utf-8"><p>PDF visual builder</p>')
        builder.add_script_tag(path=str(ROOT/'pdf.js'))
        for layout in ('screen','a4'):
            generated=builder.evaluate('''async ({layout,rects,colors})=>{
              const c=document.createElement('canvas');c.width=400;c.height=550;
              const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,400,550);
              for(const [name,box] of Object.entries(rects)) {
                const color=colors[name];ctx.fillStyle=`rgb(${color.join(',')})`;
                ctx.fillRect(...box);
              }
              ctx.font='25px sans-serif';ctx.fillStyle='#000';
              ctx.fillText('Persian / فارسی / Math: ∇θJ(θ)',30,370);
              const writer=new notesPdf.Writer({layout});await writer.addCanvas(c);
              return {pdf:writer.toDataUrl(),reference:c.toDataURL('image/png')};
            }''',{'layout':layout,'rects':RECTS,'colors':COLORS})
            url=generated['pdf']
            reference_image=Image.open(io.BytesIO(base64.b64decode(generated['reference'].split(',',1)[1]))).convert('RGB')
            raw=base64.b64decode(url.split(',',1)[1])
            if layout=='a4': assert b'/MediaBox [0 0 595.28 841.89]' in raw
            else: assert b'/MediaBox [0 0 300.00 412.50]' in raw
            viewer=browser.new_page(viewport={'width':1400,'height':1550})
            try:
                viewer.goto(url,wait_until='commit',timeout=20000)
                # The PDF plugin's first paint is asynchronous. Retry raster
                # inspection rather than treating an unloaded frame as a fail.
                for attempt in range(12):
                    viewer.wait_for_timeout(350)
                    screen=Image.open(io.BytesIO(viewer.screenshot())).convert('RGB')
                    try:
                        boxes={name:bbox_for_color(screen,rgb) for name,rgb in COLORS.items()}
                        break
                    except AssertionError:
                        if attempt==11:raise
                # The distances between the center of drawn swatches must
                # agree with the source image up to one uniform PDF zoom.
                centers={name:mid(box) for name,box in boxes.items()}
                reference={name:(r[0]+r[2]/2,r[1]+r[3]/2) for name,r in RECTS.items()}
                dx=centers['green'][0]-centers['red'][0]
                dy=centers['green'][1]-centers['red'][1]
                scale_x=dx/(reference['green'][0]-reference['red'][0])
                scale_y=dy/(reference['green'][1]-reference['red'][1])
                assert 0.4<scale_x<4.0 and abs(scale_x-scale_y)/scale_x<0.035,(layout,scale_x,scale_y,boxes)
                actual_blue=(centers['blue'][0]-centers['red'][0],centers['blue'][1]-centers['red'][1])
                expected_blue=((reference['blue'][0]-reference['red'][0])*scale_x,(reference['blue'][1]-reference['red'][1])*scale_y)
                assert abs(actual_blue[0]-expected_blue[0])<8 and abs(actual_blue[1]-expected_blue[1])<8,(layout,actual_blue,expected_blue)
                # Align the independent PDFium bitmap to the original source
                # PNG using swatch centers, then check an actual pixel-level
                # difference (including Persian/LTR text and image geometry).
                left=centers['red'][0]-reference['red'][0]*scale_x
                top=centers['red'][1]-reference['red'][1]*scale_y
                aligned=screen.transform(reference_image.size,Image.Transform.AFFINE,
                    (scale_x,0,left,0,scale_y,top),resample=Image.Resampling.BILINEAR)
                mean=ImageStat.Stat(ImageChops.difference(aligned,reference_image)).mean
                assert max(mean)<12,(layout,mean)
                if layout=='a4':
                    # The 36pt print margins must keep the colored artwork
                    # clear of the viewer's page border.
                    assert centers['red'][0]>40 and centers['red'][1]>40
                print(f'PDFium independent visual {layout}: aligned PNG difference {max(mean):.2f}/255, scale {scale_x:.3f}; file {len(raw)} bytes')
            finally:
                viewer.close()
    finally:
        browser.close()
