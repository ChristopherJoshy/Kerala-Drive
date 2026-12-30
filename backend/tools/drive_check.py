"""Opt-in real-browser route checks. Run from the project root with the Go server up."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import sys, json
root=Path('backend/data')
url=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8081'
remote = url.startswith('https://')
districts=['Idukki','Ernakulam','Kollam','Alappuzha','Wayanad','Kottayam','Kasaragod','Kannur','Kozhikode','Palakkad','Malappuram','Thrissur','Pathanamthitta','Thiruvananthapuram']
errors=[]
report=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="chrome",headless=True)
    page=b.new_page(viewport={"width":1180,"height":705})
    page.add_init_script("""localStorage.setItem('mic','muted');document.cookie='kerala_driver=RoadTest; Path=/'
    if(window.GPUCanvasContext){
        const configure=GPUCanvasContext.prototype.configure
        GPUCanvasContext.prototype.configure=function(options){
            if(this.canvas.id==='world')window.driveGPU=options.device
            return configure.call(this,options)
        }
    }""")
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text[:300]) if m.type=='error' else None)
    page.set_default_timeout(60000 if remote else 18000)
    page.on('requestfailed',lambda r:print('Request failed',r.url,r.failure,flush=True))
    page.on('response',lambda r:print('HTTP',r.status,r.url,flush=True) if r.status>=400 else None)
    page.goto(url,wait_until="domcontentloaded")
    try:
        # A cold HTTPS load fetches the terrain, textures and vehicle models.
        page.locator("#loading:visible, #transferStatus:visible").wait_for(state="hidden",timeout=300000 if remote else 45000)
    except Exception:
        print('Startup failed',page.locator('#loading').inner_text(),errors[:5],flush=True)
        raise
    page.wait_for_function("parseInt(document.querySelector('#fps').textContent,10)>0")
    print(page.evaluate("""()=>{
        const adapter=window.driveGPU?.adapterInfo
        const gl=world.getContext('webgl2')
        const ext=gl?.getExtension('WEBGL_debug_renderer_info')
        return {renderer:gl?'WebGL2':'WebGPU',mode:localStorage.graphics,viewport:[innerWidth,innerHeight],
                gpu:gl?gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER):[adapter.vendor,adapter.architecture]}
    }"""),flush=True)
    assert page.locator("#online, #sky, #weather, header").count()==0
    assert page.locator("#fps").is_visible()
    for i,name in enumerate(districts):
        try:
            if i:
                page.locator("#map").click()
                page.locator('#search').fill(name)
                page.locator('#results button').get_by_text(name+" district",exact=True).or_(page.get_by_role('button',name=name+" district",exact=True)).first.click()
                assert name.upper() in page.locator('#region').inner_text().upper()
                page.locator('#travel').click()
                page.locator("#loading:visible, #transferStatus:visible").wait_for(state='hidden',timeout=120000 if remote else 40000)
            page.wait_for_timeout(1300)
            page.keyboard.down('w')
            fps=page.evaluate('''async()=>{let a=performance.now(),last=a,ts=[];while(last-a<1400){await new Promise(requestAnimationFrame);let n=performance.now();ts.push(n-last);last=n}return [Math.round(1000*ts.length/(last-a)),Math.round(ts.sort((a,b)=>a-b)[Math.floor(ts.length*.95)])]}''')
            page.keyboard.up('w')
            assert int(page.locator('#fps').inner_text().split()[0])>0
            speed=int(page.locator('#speed').inner_text())
            page.screenshot(path=str(root/f'drive-{name}.jpg'),quality=86)
            result={'district':name,'place':page.locator('#place').inner_text(),'road':page.locator('#road').inner_text(),'kmh':speed,'fps':fps[0],'p95ms':fps[1]}
            report.append(result)
            print(result,flush=True)
            page.keyboard.down('Space')
            page.wait_for_timeout(180)
            page.keyboard.up('Space')
        except Exception as e:
            page.keyboard.up('w')
            errors.append(name+" "+str(e)[:200])
            print(errors[-1],flush=True)
            if page.locator('dialog[open]').count():
                page.keyboard.press('Escape')
    b.close()
print('Errors',errors[:5],flush=True)
(root/'drives.json').write_text(json.dumps(dict(drives=report,errors=errors)),encoding='utf-8')
assert len(report)==len(districts) and not errors and all(r['kmh'] for r in report)
