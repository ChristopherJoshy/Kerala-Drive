"""Exercise the actual native/FSR transitions with a throttled test browser."""
import sys
from playwright.sync_api import sync_playwright

origin = sys.argv[1].rstrip("/") if len(sys.argv)>1 else "http://127.0.0.1:8081"
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    for api,mode,touch in [("webgpu","Temporal",False),("webgl","Fast",True)]:
        errors=[]
        page=browser.new_page(viewport={"width":640,"height":360},device_scale_factor=2,
                              is_mobile=touch,has_touch=touch)
        def error(message):
            if len(errors)<3:
                print(api,message,flush=True)
            errors.append(message)
        page.on("pageerror",lambda e:error(str(e)))
        page.on("console",lambda m:error(m.text[:300]) if m.type=="error" else None)
        page.add_init_script("localStorage.graphics='"+mode+"';"+"""
          localStorage.mic='muted'
          document.cookie='kerala_driver=Pixels; Path=/'
          window.__THREE_DEVTOOLS__=new EventTarget()
          window.targets=[]
          __THREE_DEVTOOLS__.addEventListener('observe',e=>{
            const scene=e.detail
            if(!scene.isScene)return
            scene.onBeforeRender=renderer=>{
              const rt=renderer.getRenderTarget()
              if(rt?.texture?.name!=='output')return
              const width=rt.width
              if(targets.at(-1)?.width!==width)targets.push({width,height:rt.height,samples:rt.samples})
              window.backend=renderer.backend.isWebGPUBackend?'webgpu':'webgl'
            }
          })
          const raf=requestAnimationFrame.bind(window)
          window.requestAnimationFrame=callback=>window.slow?setTimeout(()=>raf(callback),39):raf(callback)
        """)
        page.goto(origin+"/?renderer="+api,wait_until="domcontentloaded")
        page.locator("#loading").wait_for(state="hidden",timeout=45000)
        print(api,'loaded',page.evaluate('targets'),flush=True)
        page.wait_for_function("targets.length>0 && parseInt(document.querySelector('#fps').textContent)>0")
        assert page.evaluate("backend")==api
        assert page.evaluate("localStorage.graphics")==("FSR 1" if mode=="Temporal" else mode)
        assert page.evaluate("targets[0].width===1280&&targets[0].height===720")
        page.evaluate("window.slow=true")
        page.wait_for_function("targets.at(-1).width<1280",timeout=12000)
        assert page.evaluate("world.width===1280&&world.height===720")
        page.evaluate("window.slow=false")
        page.wait_for_function("targets.at(-1).width===1280",timeout=30000)
        print(api,page.evaluate("targets"),errors,flush=True)
        assert not errors
        page.context.close()
    browser.close()
