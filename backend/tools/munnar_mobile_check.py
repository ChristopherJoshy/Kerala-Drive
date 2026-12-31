"""Portrait replay at the Munnar hairpin from the minimap, including a cold no-pack drive."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

url=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8094'
output=Path('backend/data')
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',headless=True)
    for renderer in ('webgl','webgpu'):
        p=b.new_page(viewport={'width':390,'height':730},is_mobile=True,has_touch=True,device_scale_factor=2.625)
        p.set_default_timeout(95000)
        errors=set()
        p.on('pageerror',lambda e:errors.add(str(e)))
        p.on('console',lambda m:errors.add(m.text[:240]) if m.type=='error' else None)
        # Map cells and the full local elevation raster must work even if the
        # CDN cannot serve prebuilt byte ranges. Keep the other run unmodified.
        if renderer=='webgl':
            p.route('**/*.pak',lambda route:route.fulfill(status=503))
        p.add_init_script("""document.cookie='kerala_driver=HillCheck; Path=/';localStorage.graphics='Auto';localStorage.mic='muted'
        window.__THREE_DEVTOOLS__=new EventTarget()
        __THREE_DEVTOOLS__.addEventListener('observe',({detail:s})=>{if(s.isScene)window.activeScene=s})
        const send=WebSocket.prototype.send
        WebSocket.prototype.send=function(d){
            if(typeof d==='string'){const m=JSON.parse(d);if(m.type==='move')window.pos=m}
            send.call(this,d)
        }""")
        p.goto(url+'/?renderer='+renderer,wait_until='domcontentloaded')
        p.wait_for_function('loading.hidden&&window.pos')
        p.locator('#map').tap()
        p.locator('#search').fill('10.086735, 77.056501')
        p.locator('#results button').first.tap()
        p.locator('#travel').tap()
        p.wait_for_function('loading.hidden&&transferStatus.hidden&&Math.abs(pos.x-115802)<10')
        p.wait_for_timeout(1200)
        p.keyboard.down('w')
        p.wait_for_timeout(570)
        p.keyboard.up('w')
        report=p.evaluate("""()=>{
            const bands={}, road=pos.y
            let closest=Infinity,level
            for(const g of activeScene.children){
                const band=g.userData.band
                if(!band||!g.visible)continue
                const geo=g.children[0].geometry
                if(!geo.drawRange.count)continue
                bands[band.step]=(bands[band.step]||0)+1
                if(band.step!==4)continue
                const a=geo.attributes
                for(let i=0;i<a.position.count;i++){
                    const x=g.userData.x+a.position.getX(i),z=g.userData.z+a.position.getZ(i)
                    const d=(x-pos.x)**2+(z-pos.z)**2
                    if(d<closest){closest=d;level=a.position.getY(i)}
                    if(!Number.isFinite(a.position.getY(i)+a.parentGrid.getW(i)))throw Error('Invalid terrain vertex')
                }
            }
            return {bands,road,level,closest,kmh:pos.speed*3.6,api:world.getContext('webgl2')?'webgl':'webgpu'}
        }""")
        print(renderer,report,errors,flush=True)
        p.screenshot(path=str(output/f'munnar-phone-{renderer}.jpg'),quality=91,scale='css')
        assert not errors and len(report['bands'])==4 and report['kmh']>4
        assert report['closest']<=8.01 and abs(report['road']-report['level'])<3
        assert 1507<report['road']<1514
        p.close()
    b.close()
