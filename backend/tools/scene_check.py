"""Run a real local pursuit, the new camera sequence and player return with Chrome."""
from playwright.sync_api import sync_playwright
import sys, math

base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8086"
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(channel='chrome', headless=True)
    page = b.new_page(viewport={'width': 1152, 'height': 684})
    page.set_default_timeout(65000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None)
    page.context.route("https://www.radiomango.fm/**",lambda r: r.fulfill(body="Official link test stub"))
    page.add_init_script("""document.cookie='kerala_driver=SceneTest; Path=/';localStorage.mic='muted'
    window.WebSocket=class extends WebSocket{
      constructor(...args){super(...args)
        this.addEventListener('message',e=>{
          if(typeof e.data!=='string')return
          let m=JSON.parse(e.data)
          if(m.profile)window.profile=m.profile
          if(m.arrested)window.station=m.spawn
          if(m.resume)window.resume=m.resume
        })
      }
      send(data){let m=JSON.parse(data);if(m.type==='move')window.pose=m;super.send(data)}
    }""")
    page.goto(base+'/?renderer=webgl',wait_until="domcontentloaded")
    try:
        page.wait_for_function("!!window.pose&&!loading.offsetWidth")
        with page.expect_popup() as popup:
            page.locator("#mangoListen").click()
        assert popup.value.url.startswith("https://www.radiomango.fm/")
        popup.value.close()
        page.keyboard.press("r")
        page.locator("#mangoHide").click()
        assert page.evaluate("localStorage.mangoJoin==='off'")
        page.wait_for_timeout(800)
        balance=page.evaluate("profile.balance")
        page.locator("#work").click()
        page.locator("#opportunities button",has_text="Join a pursuit").click()
        page.wait_for_function("profile.wanted")
        page.wait_for_function("window.station&&!sceneCue.hidden&&sceneCue.dataset.kind==='arrest'",timeout=40000)
        page.wait_for_timeout(1370)
        page.screenshot(path="backend/data/cuffs26.jpg")
        assert page.evaluate("profile.balance") == balance-300
        page.wait_for_function("sceneCue.hidden && Math.hypot(pose.x-station.x,pose.z-station.z)<100")
        xy = page.evaluate("[pose.x,pose.z]")
        page.wait_for_timeout(500)
        print("Radio link, disable, pursuit, cuff scene, fine, station",xy,flush=True)
        page.reload(wait_until="domcontentloaded")
        page.wait_for_function("window.pose&&window.resume&&!loading.offsetWidth&&mangoPrompt.hidden")
        moved=math.dist(xy,page.evaluate("[pose.x,pose.z]"))
        assert moved<40,moved
        print("Returned to nearest road",round(moved,1),"m from previous stop",flush=True)
        assert not errors,errors
    except Exception:
        print(errors, page.evaluate("()=>[window.pose,window.profile?.wanted,window.station,window.resume]"))
        page.screenshot(path="backend/data/scene-error.jpg")
        raise
    finally:
        b.close()
