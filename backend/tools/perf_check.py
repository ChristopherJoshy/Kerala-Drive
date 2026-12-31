"""Repeatable cold-start and driving samples. Run against a built game server."""
import argparse
import json
import math
from pathlib import Path
import time
from collections import Counter

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("url", nargs="?", default="http://127.0.0.1:8081/")
parser.add_argument("--discrete", action="store_true", help="Request the high performance GPU for this test process")
parser.add_argument("--uncapped", action="store_true", help="Request unlimited Chromium rendering for a throughput test")
parser.add_argument("--desktop", action="store_true", help="Compare desktop modes at 1920x1080")
parser.add_argument("--native", action="store_true", help="Compare fixed-resolution Native drives without Auto scaling")
parser.add_argument("--mobile-sim", action="store_true", help="Simulate a 3x density phone with 4x CPU throttling on the host GPU")
parser.add_argument("--sunset", action="store_true", help="Check both renderers near sunset")
parser.add_argument("--profile", action="store_true", help="Collect Chromium CPU samples and scene counts during the drive")
parser.add_argument("--baseline", help="Run each drive on a previous build URL first, using the same browser and settings")
args = parser.parse_args()
url = args.url
output = Path("backend/data")


def clock(wet):
    # Select two periods of daylight from the game's shared weather function.
    x = 1.114137 * 111330 * math.cos(math.radians(10.099304))
    z = -0.099304 * 110610
    for day in range(100):
        t = (920000 + day) * 1920 + (1256 if args.sunset else 630)
        front = math.sin(t / 77 + x / 40000) + .58 * math.cos(t / 51 + z / 36000)
        if (front > 1.38 if wet else front < -.5):
            return t * 1000
    raise RuntimeError("Weather sample unavailable")


def sample(browser, url, renderer, mode, width, height, wet):
    mobile = width == 844
    page = browser.new_page(viewport={"width": width, "height": height},
                            has_touch=mobile, is_mobile=mobile, device_scale_factor=3 if args.mobile_sim else 1)
    if args.mobile_sim:
        page.context.new_cdp_session(page).send("Emulation.setCPUThrottlingRate", {"rate": 4})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:200]))
    page.on("console", lambda m: errors.append(m.text[:200]) if m.type == "error" else None)
    # Start the shared weather clock at the same instant regardless of load time.
    page.add_init_script(f"""localStorage.mic='muted'; localStorage.graphics='{mode}';
        document.cookie='kerala_driver=TestDriver; Path=/';
        Date.now=()=>{clock(wet)+22000}""")
    # Translate test clock replies and remote sample times by the same
    # amount. Leave outgoing data and all production weather code intact.
    page.add_init_script("""window.WebSocket=class extends WebSocket{
        constructor(...args){
            super(...args)
            this.addEventListener('message',e=>{
                const offset=Date.now()-Math.round(performance.timeOrigin+performance.now())
                if(e.data instanceof ArrayBuffer){
                    const v=new DataView(e.data)
                    v.setUint32(4,v.getUint32(4,true)+offset,true)
                    return
                }
                const packet=JSON.parse(e.data)
                if(packet.type==='clock')packet.stamp+=offset
                else if(packet.type==='traffic')for(const c of packet.cars||[])c.stamp+=offset
                else return
                Object.defineProperty(e,'data',{value:JSON.stringify(packet)})
            })
        }
    }""")
    page.add_init_script("""if(window.GPUCanvasContext){
        const configure=GPUCanvasContext.prototype.configure
        GPUCanvasContext.prototype.configure=function(options){
            if(this.canvas.id==='world')window.driveGPU=options.device
            return configure.call(this,options)
        }
    }""")
    # Report internal pixel counts alongside the native canvas. The HUD
    # and canvas stay full size even when Auto changes the scene buffer.
    page.add_init_script("""window.__THREE_DEVTOOLS__=new EventTarget()
    window.sceneSizes=[]
    __THREE_DEVTOOLS__.addEventListener('observe',event=>{
        const scene=event.detail
        if(!scene.isScene)return
        const before=scene.onBeforeRender
        scene.onBeforeRender=function(renderer,...args){
            before.call(this,renderer,...args)
            const target=renderer.getRenderTarget()
            if(target?.texture?.name==='output'){
                window.driveRenderer=renderer
                window.driveScene=scene
                if(sceneSizes.at(-1)?.[0]!==target.width)sceneSizes.push([target.width,target.height])
            }
        }
    })""")
    start = time.monotonic()
    page.goto(url + "?renderer=" + renderer, wait_until="domcontentloaded", timeout=90000)
    page.locator("#loading").wait_for(state="hidden", timeout=300000)
    page.evaluate("()=>{const t=Date.now()-performance.now(); Date.now=()=>Math.floor(t+performance.now())}")
    page.wait_for_function("parseInt(document.querySelector('#fps').textContent)>0")
    startup = round(time.monotonic() - start, 2)
    gpu = page.evaluate("""async () => {
        const canvas=document.querySelector('#world')
        const gl=canvas.getContext('webgl2')
        if(gl){
            const ext=gl.getExtension('WEBGL_debug_renderer_info')
            return ['WebGL2',gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)]
        }
        const a=driveGPU.adapterInfo
        return ['WebGPU',[a.vendor,a.architecture,a.description].join(' ').trim()]
    }""")
    # Desktop runs include a warm-up long enough for two Auto adjustments.
    page.wait_for_timeout(5800 if args.desktop or args.native else 1200)
    page.evaluate("sceneSizes=sceneSizes.slice(-1)")
    if args.profile:
        session = page.context.new_cdp_session(page)
        session.send("Profiler.enable")
        session.send("Profiler.setSamplingInterval", {"interval": 300})
        session.send("Profiler.start")
    page.keyboard.down("w")
    timings, elapsed, size, sizes, calls, triangles = page.evaluate("""async duration=>{
        const tick=()=>new Promise(requestAnimationFrame)
        const canvas=document.querySelector('#world')
        let last=await tick(), start=last, a=[], wall=performance.now()
        let calls=0,triangles=0
        while(last-start<duration){
            const t=await tick()
            a.push(t-last);last=t
            const info=driveRenderer.info.render
            calls+=info.drawCalls;triangles+=info.triangles
        }
        // Drain queued GPU work once, outside the individual frame timings.
        if(window.driveGPU)await driveGPU.queue.onSubmittedWorkDone()
        else canvas.getContext('webgl2').finish()
        return [a,performance.now()-wall,[canvas.width,canvas.height],sceneSizes,calls/a.length,triangles/a.length]
    }""", 5000 if args.desktop or args.native else 2400)
    page.keyboard.up("w")
    if args.profile:
        profile = session.send("Profiler.stop")["profile"]
        names = {n["id"]: n["callFrame"]["functionName"] for n in profile["nodes"]}
        parents = {c: n["id"] for n in profile["nodes"] for c in n.get("children", [])}
        paths = Counter()
        inclusive = Counter()
        for node, us in zip(profile["samples"], profile["timeDeltas"]):
            stack = []
            while node:
                if names[node]:
                    stack.append(names[node])
                node = parents.get(node)
            paths[" ".join(stack[:5])] += us
            for name in set(stack):
                inclusive[name] += us
        def hot(samples):
            return [(key, round(us / len(timings) / 1000, 2)) for key, us in samples.most_common(18)]
        print("CPU ms/frame", hot(inclusive), "stacks", hot(paths), flush=True)
        print(page.evaluate("""()=>{
            const scene=window.driveScene, report={objects:0,visible:0,trees:0,blocks:0}
            scene.traverse(o=>{
                report.objects++
                if(o.userData.source)report.trees++
                if(o.parent?.userData.walls)report.blocks++
            })
            scene.traverseVisible(()=>report.visible++)
            return report
        }"""), flush=True)
    speed = int(page.locator("#speed").inner_text())
    tag='sunset' if args.sunset else 'perf'
    suffix = '-rain' if wet else ''
    page.screenshot(path=str(output / f"{tag}-{renderer}-{mode}{suffix}.jpg"), quality=88)
    memory = page.evaluate("""()=>({rendererBytes:window.driveRenderer?.info.memory.total,
                              heapBytes:performance.memory?.usedJSHeapSize})""")
    page.locator("#menu").click()
    condition = page.locator("#yourPlace").inner_text()
    print(json.dumps(dict(baseline=url==args.baseline, gpu=gpu, mode=mode, viewport=[width, height], canvas=size,
                          scene=sizes, rain=wet, calls=round(calls,1), triangles=round(triangles),
                          weather=condition, throttled=args.mobile_sim, **memory,
                          uncapped=args.uncapped, drained_fps=round(1000*len(timings)/elapsed, 1),
                          road=page.locator("#road").inner_text(), kmh=speed,
                          startup=startup, fps=round(1000*len(timings)/sum(timings), 1),
                          p95=round(sorted(timings)[int(.95*len(timings))], 2),
                          over50ms=sum(t > 50 for t in timings), errors=errors[:3])), flush=True)
    page.context.close()
    assert not errors and speed > 0 and gpu[0] == ("WebGPU" if renderer == "webgpu" else "WebGL2")


with sync_playwright() as pw:
    flags = ["--force-high-performance-gpu"] if args.discrete else []
    if args.uncapped:
        flags.extend(["--disable-frame-rate-limit", "--disable-gpu-vsync"])
    browser = pw.chromium.launch(channel="chrome", headless=True, args=flags)
    configs = [("webgpu", "Auto", 1920, 1080, False),
               ("webgl", "Auto", 1280, 720, True),
               ("webgl", "Fast", 844, 390, False)]
    if args.desktop:
        modes = ("Native",) if args.native else ("Auto", "Fast")
        configs = [("webgpu", mode, 1920, 1080, wet) for mode in modes for wet in (False, True)]
    if args.sunset:
        configs = [(renderer, "Auto", 1280, 720, False) for renderer in ("webgpu", "webgl")]
    if args.mobile_sim:
        configs = [("webgl", "Auto", 844, 390, wet) for wet in (False, True)]
    for config in configs:
        if args.native:
            config = (config[0], "Native", *config[2:])
        if args.baseline:
            sample(browser, args.baseline, *config)
        sample(browser, url, *config)
    browser.close()
