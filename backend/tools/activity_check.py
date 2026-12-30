"""End-to-end smoke check against an isolated local player session."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")
origin = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://127.0.0.1:8081"
output = Path("backend/data")
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.set_default_timeout(20000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None)
    page.add_init_script("""document.cookie='kerala_driver=ActivityTest; Path=/';localStorage.mic='muted'
    window.WebSocket=class extends WebSocket{
      constructor(...args){super(...args)
        this.addEventListener('message',e=>{
          if(typeof e.data==='string'){
            const m=JSON.parse(e.data)
            if(m.profile)window.profile=m.profile
            if(m.type==='life')window.note=m.message
          }
        })
      }
      send(data){
        const m=JSON.parse(data)
        if(m.type==='move')window.pose=m
        if(m.action==='police-sample')window.unit=m
        super.send(data)
      }
    }""")
    page.goto(origin+"/?renderer=webgl",wait_until="domcontentloaded")
    page.locator("#loading:visible, #transferStatus:visible").wait_for(state="hidden",timeout=65000)
    page.wait_for_function("!!window.profile && !!window.pose")
    page.wait_for_timeout(600)
    def capture(name):
        page.screenshot(path=output/("activity-"+name+".jpg"),quality=92)
    def at(kind):
        page.locator("#map").click()
        page.locator('[data-kind="'+kind+'"]').click()
        print(kind, page.locator("#destination").inner_text(), flush=True)
        capture("map-"+kind)
        if page.locator("#travel").is_visible():
            page.locator("#travel").click()
            page.locator("#loading:visible, #transferStatus:visible").wait_for(state="hidden",timeout=60000)
        else:
            page.locator("#close").click()
        page.wait_for_timeout(600)
        page.locator("#work").click()
        print(page.locator("#opportunities").inner_text()[:360],flush=True)
    try:
        capture("start")
        page.keyboard.press("c")
        page.wait_for_timeout(650)
        capture("cabin")
        page.keyboard.press("c")
        page.keyboard.press("c")
        page.keyboard.press("c")
        at("dealer")
        capture("dealer")
        page.locator("#opportunities button",has_text="Lagoon Club").click()
        page.wait_for_function("profile.vehicle==='lagoon' && pose.model==='lagoon'")
        assert page.evaluate("profile.balance") == 2000
        page.wait_for_timeout(650)
        capture("lagoon")
        at("pizza")
        page.locator("#opportunities button",has_text="Deliver a pizza").click()
        page.wait_for_function("profile.mission?.kind==='pizza'")
        page.locator("#map").click()
        assert page.locator("#travel").is_hidden()
        capture("job")
        page.locator("#close").click()
        page.locator("#work").click()
        page.locator("#opportunities button",has_text="Cancel shift").click()
        page.wait_for_function("!profile.mission")
        at("chai")
        page.locator("#close").click()
        page.keyboard.press("e")
        page.wait_for_function("pose.model==='walk'")
        page.locator("#work").click()
        page.locator("#opportunities button",has_text="Work the tea counter").click()
        page.wait_for_function("profile.tea?.served===0")
        tea_balance=page.evaluate("profile.balance")
        dishes=[]
        for i in range(3):
            order=page.evaluate("profile.tea.order")
            dishes.append(order["recipe"])
            for n,step in enumerate(order["steps"]):
                page.locator(f'button[data-ingredient="{step}"]').click()
                page.wait_for_function(f"profile.tea?.order.step==={n+1}")
            capture("counter-"+order["recipe"])
            page.locator(f'button[data-ingredient="{order["recipe"]}"]').click()
            page.wait_for_function(f"profile.tea?.served==={i+1}" if i<2 else "!profile.tea")
        assert "porotta" in dishes and set(dishes)&{"dosa","masala"} and set(dishes)&{"milk","black","ginger"}
        assert tea_balance+300<=page.evaluate("profile.balance")<=tea_balance+375
        page.locator("#panel").wait_for(state="hidden")
        at("police")
        page.locator("#opportunities button",has_text="Start patrol").click()
        page.wait_for_function("profile.police")
        page.wait_for_timeout(350)
        page.locator("#work").click()
        page.locator("#opportunities button",has_text="End police shift").click()
        page.wait_for_function("!profile.police")
        at("fishing")
        page.locator("#close").click()
        page.keyboard.press("e")
        page.wait_for_function("pose.model==='walk'")
        page.wait_for_timeout(300)
        page.locator("#work").click()
        page.locator("#opportunities button",has_text="Cast a line").click()
        page.wait_for_selector("#prompt.bite")
        page.keyboard.press("x")
        page.wait_for_function("!profile.fishing && profile.balance>2000")
        at("bus")
        page.locator("#opportunities button",has_text="Private bus · Drive to").first.click()
        page.wait_for_function("profile.mission?.operator==='private' && pose.model==='bus'")
        page.locator("#work").click()
        page.locator("#opportunities button",has_text="Cancel shift").click()
        page.wait_for_function("!profile.mission && pose.model!=='bus'")
        page.locator("#work").click()
        page.locator("#opportunities button",has_text="KSRTC · Drive to").first.click()
        page.wait_for_function("profile.mission?.operator==='ksrtc' && pose.model==='bus'")
        page.locator("#work").click()
        page.locator("#opportunities button",has_text="Cancel shift").click()
        page.wait_for_function("!profile.mission && pose.model!=='bus'")
        page.locator("#work").click()
        page.locator("#opportunities button",has_text="KSRTC · Ride to").first.click()
        page.wait_for_function("!!profile.ticket && pose.model==='bus' && pose.speed>0")
        page.wait_for_timeout(1450)
        capture("bus")
        page.keyboard.press("c")
        page.keyboard.press("c")
        page.wait_for_timeout(650)
        capture("bus-chase")
        print("Paid trip",page.evaluate("profile.ticket.to"),page.evaluate("pose.speed"),"m/s",errors,flush=True)
        page.keyboard.press("e")
        page.wait_for_function("!profile.ticket && pose.model!=='bus'")
        page.locator("#loading:visible, #transferStatus:visible").wait_for(state="hidden",timeout=60000)
        page.wait_for_timeout(600)
        balance=page.evaluate("profile.balance")
        page.locator("#work").click()
        page.locator("#opportunities button",has_text="Join a pursuit").click()
        page.wait_for_function("profile.wanted && !!window.unit")
        page.wait_for_timeout(1600)
        capture("pursuit")
        page.wait_for_function("!profile.wanted",timeout=30000)
        assert page.evaluate("profile.balance") == balance-300
        page.locator("#loading:visible, #transferStatus:visible").wait_for(state="hidden",timeout=60000)
        print("Alighting, police pursuit, arrest and fine passed",flush=True)
        assert not errors,errors
    except Exception:
        capture("error")
        print(page.evaluate("({pose:window.pose,note:window.note,life:window.profile?.vehicle})"),errors,flush=True)
        raise
    finally:
        browser.close()
