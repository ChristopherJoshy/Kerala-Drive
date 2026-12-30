"""Start on a mapped Alappuzha road and walk out into the backwater and back."""
import math
import sys
from playwright.sync_api import sync_playwright

origin = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8084"
errors = []

with sync_playwright() as pw:
    b = pw.chromium.launch(channel='chrome', headless=True)
    p = b.new_page(viewport={'width': 960, 'height': 540})
    p.on("pageerror", lambda e: errors.append(str(e)[:250]))
    p.on("console", lambda m: errors.append(m.text[:250]) if m.type == 'error' and '503' not in m.text else None)
    p.set_default_timeout(60000)
    # Exercise a single temporary missing map response during cold startup.
    p.route('**/elevation/state.gz', lambda r: r.fulfill(status=503, body='Retry'), times=1)
    p.add_init_script("""document.cookie='kerala_driver=Swimmer; Path=/';localStorage.graphics='Fast';localStorage.mic='muted'
    sessionStorage.gpuReturn=JSON.stringify({x:36823.452974812324,z:55781.97599999998,y:6,time:Date.now()})
    window.WebSocket=class extends WebSocket{
     send(data){const m=JSON.parse(data);if(m.type==='move')window.pose=m;super.send(data)}
    }""")
    p.goto(origin, wait_until="domcontentloaded")
    try:
        p.wait_for_function("window.pose?.model==='sundown' && !loading.offsetWidth")
        print("Startup recovered from a temporary 503", p.evaluate("pose"), flush=True)
        p.keyboard.press('e')
        p.wait_for_function("pose.model==='walk'")
        p.mouse.move(735, 258)
        p.mouse.down()
        dx = math.remainder(3.084006725 - p.evaluate("pose.a"), 2*math.pi)
        p.mouse.move(735+round(dx/.0036), 300)
        p.mouse.up()
        p.wait_for_timeout(180)
        print("Bank", p.evaluate("pose"), flush=True)
        p.keyboard.down('w')
        p.wait_for_function("pose.y<3.6 && pose.speed>1.5 && pose.speed<1.93", timeout=7000)
        p.wait_for_timeout(850)
        print('Swimming', p.evaluate("pose"), flush=True)
        p.screenshot(path='backend/data/swimmer.jpg')
        p.keyboard.up('w')
        p.keyboard.down('s')
        p.wait_for_function('pose.y>5.7 && pose.speed < -2.9', timeout=8000)
        p.keyboard.up('s')
        print('Walked back to shore', p.evaluate("pose"), flush=True)
        assert not errors, errors
    except Exception:
        print(p.evaluate("()=>[window.pose,loading.innerText]"), errors)
        p.screenshot(path='backend/data/swim-fail.jpg')
        raise
    finally:
        b.close()
