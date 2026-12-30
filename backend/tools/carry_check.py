"""Real keyboard and touch interaction between two local Chrome profiles."""
from playwright.sync_api import sync_playwright
import math
import sys

origin = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8084"
errors = []


def enter(browser, name, touch=False):
    p = browser.new_page(viewport={'width': 960, 'height': 540}, has_touch=touch)
    p.set_default_timeout(12000)
    p.on("pageerror", lambda e: errors.append(str(e)[:250]))
    p.on("console", lambda m: errors.append(m.text[:250]) if m.type == 'error' else None)
    p.add_init_script(f"document.cookie='kerala_driver={name}; Path=/';" + """
        localStorage.graphics="Fast";localStorage.mic="muted";window.events=[]
        window.WebSocket=class extends WebSocket{
         constructor(...args){super(...args);window.conn=this
          this.addEventListener('message',e=>{
           if(typeof e.data!=='string')return
           const m=JSON.parse(e.data)
           if(m.profile)window.wallet=m.profile.balance
           if(m.type==='gesture')events.push(m.action)
           if(m.type==='carry')events.push(m.action==='error'?m.message:m.action)
          })
         }
         send(data){const m=JSON.parse(data);if(m.type==='move')window.pose=m;super.send(data)}
        }""")
    p.goto(origin + '/?renderer=webgl', wait_until='domcontentloaded')
    p.wait_for_function("window.pose?.model==='sundown' && !document.querySelector('#loading').offsetWidth", timeout=80000)
    p.keyboard.press('e')
    p.wait_for_function("pose.model==='walk'")
    return p


def pickup(a, b):
    a.locator('#carryActions button', has_text="Ask").wait_for()
    a.keyboard.press('g')
    b.locator('#carryActions button', has_text="Allow").tap()
    a.locator('#carryActions button[title^="Hold and drag"]').wait_for()
    b.locator('#carryActions button', has_text="Get free").wait_for()


def position(p):
    return p.evaluate("()=>[pose.x,pose.z]")


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    a, b = enter(browser, 'Manu'), enter(browser, 'Nila', True)
    try:
        pickup(a, b)
        start = position(a)
        a.wait_for_timeout(300)
        a.screenshot(path="backend/data/carry.jpg")
        a.keyboard.down('y')
        a.wait_for_function("!throwRange.hidden")
        initial=a.evaluate("pose.a")
        a.mouse.move(460,265)
        a.wait_for_timeout(180)
        a.mouse.move(510,265,steps=3)
        a.wait_for_timeout(450)
        assert abs(a.evaluate('pose.a')-initial)>.05
        a.screenshot(path="backend/data/throw-aim.jpg")
        a.keyboard.up('y')
        b.wait_for_function("events.includes('throw')")
        b.wait_for_timeout(1100)
        travel = math.dist(start, position(b))
        assert 4.3 < travel <= 8.01, travel
        print('Accepted and threw', round(travel, 2), 'm', flush=True)
        b.keyboard.press('f')
        b.wait_for_function("pose.model==='sundown'")
        b.keyboard.press('e')
        b.wait_for_timeout(2100)
        pickup(a, b)
        wallet = a.evaluate('wallet')
        a.keyboard.press('t')
        b.wait_for_function("events.includes('tie')")
        a.wait_for_function('v=>wallet===v-100',arg=wallet)
        b.wait_for_timeout(260)
        b.screenshot(path="backend/data/tie.jpg")
        a.keyboard.press('e')
        a.wait_for_function("pose.model==='sundown'")
        a.keyboard.down('w')
        a.wait_for_timeout(2000)
        a.keyboard.up('w')
        dist = math.dist(start, position(b))
        separation = math.dist(position(a), position(b))
        assert dist > 4 and separation < 6, (dist, separation)
        b.locator('#carryActions button', has_text="Get free").tap()
        a.wait_for_function("events.includes('release')")
        b.wait_for_function("events.includes('release')")
        b.wait_for_timeout(250)
        released = position(b)
        b.wait_for_timeout(750)
        assert math.dist(released, position(b)) < 1
        print('Tethered and rode', round(dist, 2), 'm, released from passenger touch', flush=True)
        # Recovery follows each driver's last safe road, now tens of metres apart.
        a.close()
        b.close()
        a, b = enter(browser, 'Aju'), enter(browser, 'Rani', True)
        a.keyboard.press('e')
        a.wait_for_function("pose.model==='sundown'")
        a.wait_for_timeout(2350)
        a.keyboard.press("g")
        b.locator('#carryActions button', has_text='Accept ride').tap()
        a.wait_for_function("events.includes('seat')")
        b.locator('#carryActions button', has_text='Leave ride').tap()
        a.wait_for_function("events.filter(e=>e==='release').length>=1")
        a.keyboard.press('e')
        a.wait_for_function("pose.model==='walk'")
        b.keyboard.press('f')
        b.wait_for_function("pose.model==='sundown'")
        b.keyboard.press('e')
        b.wait_for_function("pose.model==='walk'")
        for p in [a,b]:
            p.evaluate("""()=>{localStorage.chaos='on';conn.send(JSON.stringify({type:'carry',action:'chaos',data:'on'}))}""")
        a.wait_for_timeout(2300)
        a.keyboard.press('n')
        b.wait_for_function("events.includes('wave')")
        a.wait_for_timeout(1400)
        a.keyboard.press('p')
        b.wait_for_function("events.includes('pop')")
        a.wait_for_timeout(800)
        a.keyboard.press('g')
        b.wait_for_function("sceneCue.dataset.kind==='grab'&&!sceneCue.hidden")
        b.screenshot(path='backend/data/grab26.jpg')
        a.keyboard.press('t')
        b.wait_for_function("events.filter(e=>e==='tie').length>=1")
        for key in 'adda':
            b.wait_for_timeout(310)
            b.keyboard.press(key)
        a.wait_for_function("events.filter(e=>e==='release').length>=2")
        print("Ride, shared wave, confetti, first grab, kidnapping scene, paid rope, ADDA escape passed", flush=True)
        # The mobile throw button owns its touch until release.
        a.close()
        b.close()
        a,b=enter(browser,'Asha',True),enter(browser,'Vinu',True)
        pickup(a,b)
        btn=a.locator('#carryActions button[title^="Hold and drag"]').bounding_box()
        x,y=btn['x']+btn['width']/2,btn['y']+btn['height']/2
        touch=a.context.new_cdp_session(a)
        start=position(a)
        angle=a.evaluate("pose.a")
        for event,dx,dy in [('touchStart',0,0),('touchMove',25,-65)]:
            touch.send("Input.dispatchTouchEvent",dict(type=event,touchPoints=[dict(x=x+dx,y=y+dy)]))
            a.wait_for_timeout(320)
        assert a.evaluate("!throwRange.hidden") and abs(a.evaluate("pose.a")-angle)>.05
        touch.send("Input.dispatchTouchEvent",dict(type="touchEnd",touchPoints=[]))
        b.wait_for_function("events.includes('throw')")
        b.wait_for_timeout(1100)
        travel=math.dist(start,position(b))
        assert 3<travel<=8.01,travel
        print("Touch throw",round(travel,2),"m",flush=True)
        assert not errors, errors
    except Exception:
        for p in (a, b):
            print(p.evaluate("()=>[pose,events,document.querySelector('#carryActions').innerText]"))
        print(errors)
        raise
    finally:
        browser.close()
