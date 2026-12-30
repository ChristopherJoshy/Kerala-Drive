"""Check touch driving, landmark photographs and local voice using a fake device."""
import math
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright

origin = sys.argv[1].rstrip("/") if len(sys.argv)>1 else "http://127.0.0.1:8081"
output = Path("backend/data")

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome", headless=True,
                                         args=["--use-fake-device-for-media-stream"])
    page = browser.new_page(viewport={"width": 844, "height": 390}, is_mobile=True,
                            has_touch=True, device_scale_factor=1)
    page.context.grant_permissions(["microphone"], origin=origin)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text[:250]) if m.type == "error" else None)
    page.add_init_script("""
        localStorage.graphics='Fast'
        localStorage.mic='on'
        const send=WebSocket.prototype.send
        WebSocket.prototype.send=function(data){
            const m=JSON.parse(data)
            if(this!==window.peer && m.type==='move')window.position=m
            return send.call(this,data)
        }
    """)
    page.goto(origin + "/?renderer=webgl")
    page.locator("#username").fill("<script>")
    page.locator("#join").tap()
    assert page.locator("#identity").is_visible()
    page.locator("#username").fill("Test Pilot")
    page.locator("#join").tap()
    assert any(c["name"] == "kerala_driver" and c["value"] == "Test%20Pilot" and c["expires"] > 0
               for c in page.context.cookies())
    page.reload()
    page.locator("#loading:visible, #transferStatus:visible").wait_for(state="hidden", timeout=60000)
    assert not page.locator("#identity").is_visible()
    page.wait_for_function("window.position!==undefined")
    # Use an independent local client to check received frames, not just UI state.
    page.evaluate("""async()=>{
        window.heard=0
        window.peer=new WebSocket('ws://'+location.host+'/world')
        await new Promise(resolve=>{
            peer.onopen=()=>peer.send(JSON.stringify({type:'join',name:'HillDriver'}))
            peer.onmessage=e=>{
                if(typeof e.data!=='string')return
                const m=JSON.parse(e.data)
                if(m.type==='welcome'){
                    window.peerID=m.id
                    const a=position.a
                    window.other={...position,model:'gt',x:position.x+12*Math.sin(a),z:position.z-12*Math.cos(a)}
                    peer.send(JSON.stringify(other))
                    resolve()
                }
                if(m.type==='voice')heard++
            }
        })
    }""")
    tag = page.locator(".nameplate", has_text="HillDriver")
    tag.wait_for(state="visible")
    page.evaluate("peer.send(JSON.stringify({type:'voice',data:btoa('voice'.repeat(160))}))")
    page.wait_for_selector(".nameplate.speaking")
    page.wait_for_selector(".nameplate:not(.speaking)")
    page.screenshot(path=output / "touch-driver.jpg", quality=90)
    for model in ("coast", "time", "gt"):
        # Legacy wire aliases now use the procedural fleet, including at low detail.
        page.evaluate("model=>peer.send(JSON.stringify({...other,model}))", model)
        page.wait_for_timeout(350)
        tag.wait_for(state="visible")
        page.screenshot(path=output / ("touch-driver-" + model + ".jpg"), quality=90)
    assert not page.evaluate("performance.getEntriesByType('resource').some(r=>/\\/(coast|time|gt)\\.glb$/.test(r.name))")
    tag.tap()
    assert page.locator("#locality").inner_text() == "HillDriver"
    assert page.locator("#waypoint").inner_text().lower() == "track driver"
    page.locator("#waypoint").tap()
    page.wait_for_selector(".nameplate.tracking")
    page.locator("#guide").wait_for()
    assert "HillDriver" in page.locator("#landmark").text_content()
    page.evaluate("peer.send(JSON.stringify({...other,x:other.x+55}))")
    page.wait_for_function("parseInt(document.querySelector('#guide span').textContent)>35")
    page.evaluate("peer.send(JSON.stringify(other))")
    page.wait_for_function("parseInt(document.querySelector('#guide span').textContent)<18")
    page.locator("#map").tap()
    page.locator("#findDriver").tap()
    page.locator("#results button", has_text="HillDriver").tap()
    page.locator("#unfollow").tap()
    page.locator("#guide").wait_for(state="hidden")
    page.locator("#map").tap()
    page.locator("#search").fill("HillDriver")
    page.get_by_role("button", name="HillDriver · Online driver").tap()
    page.screenshot(path=output / "touch-drivers-map.jpg", quality=90)
    page.locator("#close").tap()
    session = page.context.new_cdp_session(page)

    def finger(code, n):
        rect = page.locator(f'[data-key="{code}"]').bounding_box()
        assert rect
        return dict(id=n, x=rect["x"]+rect["width"]/2, y=rect["y"]+rect["height"]/2)

    def touch(*points):
        session.send("Input.dispatchTouchEvent", dict(type="touchStart" if points else "touchEnd",
                                                     touchPoints=list(points)))

    wheel = page.locator("#steer").bounding_box()
    def rim(angle):
        return dict(id=3, x=wheel["x"]+wheel["width"]*(.5+.4*math.cos(angle)),
                    y=wheel["y"]+wheel["height"]*(.5+.4*math.sin(angle)))
    touch(rim(0))
    for step in range(1, 23):
        session.send("Input.dispatchTouchEvent", dict(type="touchMove", touchPoints=[rim(step*math.pi/8)]))
    page.wait_for_function("parseFloat(steer.style.transform.slice(7))>449",timeout=3000)
    touch()
    page.wait_for_function("!steer.style.transform",timeout=3000)
    page.wait_for_function("!!document.fullscreenElement",timeout=3000)
    page.evaluate("document.exitFullscreen()")
    # Chromium suppresses taps during the browser's fullscreen transition.
    page.wait_for_function("!document.fullscreenElement")
    page.wait_for_timeout(600)
    page.locator("#leave").tap()
    page.wait_for_function("position.model==='walk' && !!document.fullscreenElement",timeout=4000)
    page.wait_for_timeout(400)
    ground=page.evaluate('position.y')
    page.get_by_role("button", name="Jump", exact=True).tap()
    page.wait_for_function("y=>position.y>y+.5",arg=ground,timeout=2500)
    page.wait_for_function("y=>Math.abs(position.y-y)<.05",arg=ground,timeout=2500)
    page.locator("#leave").tap()
    page.wait_for_function("position.model!=='walk'")
    print("Touch wheel, jump and fullscreen return passed.",flush=True)
    gas, brake = finger("KeyW", 1), finger("KeyS", 2)
    touch(gas)
    page.wait_for_function("position.speed>5")
    touch(gas, brake)
    page.wait_for_function("position.speed===0")
    touch()
    page.wait_for_function("heard>0", timeout=10000)
    page.wait_for_selector("#mic.speaking")
    assert page.locator("#mic").get_attribute("aria-pressed") == "true"
    page.locator("#mic").tap()
    page.wait_for_timeout(250)
    received = page.evaluate("heard")
    page.wait_for_timeout(1500)
    assert page.evaluate("heard") == received
    assert page.evaluate("localStorage.mic") == "muted"
    page.locator("#mic").tap()
    page.wait_for_function("n=>heard>n", arg=received, timeout=10000)
    page.locator("#mic").tap()
    assert page.locator('#radio').count() == 0
    assert not page.evaluate("performance.getEntriesByType('resource').some(r=>r.name.endsWith('/monsoon.mp3'))")
    page.screenshot(path=output / "touch-drive.jpg", quality=92)
    page.locator("#menu").tap()
    assert page.locator("#quality").input_value() == "Fast"
    assert page.locator("#rename").inner_text().endswith("Test Pilot")
    page.locator("#rename").tap()
    page.locator("#username").fill("Anu 21")
    page.locator("#join").tap()
    assert page.locator("#rename").inner_text().endswith("Anu 21")
    page.get_by_role("tab", name="Audio").tap()
    peer = page.locator('[data-mute="'+page.evaluate("peerID")+'"]')
    peer.tap()
    assert peer.inner_text().lower().startswith("unmute")
    peer.tap()
    assert peer.inner_text().lower().startswith("mute")
    page.locator("#close").tap()
    page.evaluate("peer.send(JSON.stringify({type:'exit'}));peer.close()")
    page.locator("#map").tap()
    page.locator("#search").fill("31085")
    page.locator("#results button").first.tap()
    assert "St. Thomas High School Pala" in page.locator("#locality").inner_text()
    assert page.locator("#directory").get_attribute("href") == "https://maps.kite.kerala.gov.in/ui/map/school/31085"
    page.locator('#photo img[src="/places/176198878.jpg"]').wait_for()
    page.screenshot(path=output / "touch-school.jpg", quality=92)
    page.locator("#search").fill("General Hospital, Kottayam")
    page.locator("#results button").first.tap()
    assert page.locator("#directory").get_attribute("href") == "https://sha.kerala.gov.in/?page_id=1507"
    page.locator('#photo img[src="/places/131724605.jpg"]').wait_for()
    page.locator("#search").fill("9.9676, 76.3202")
    page.locator("#results button").first.tap()
    assert page.locator("#directory").is_hidden()
    assert page.locator("#photo").is_hidden()
    assert "9.96760" in page.locator("#position").inner_text()
    assert "Ernakulam" in page.locator("#region").text_content()
    page.locator("#search").fill("Pala church")
    page.locator("#results button").first.tap()
    page.locator("#photo img").wait_for()
    assert "Baburaj V" in page.locator("#photo").inner_text()
    page.screenshot(path=output / "touch-map.jpg", quality=92)
    page.locator("#travel").tap()
    page.locator("#loading:visible, #transferStatus:visible").wait_for(state="hidden", timeout=50000)
    page.wait_for_function("document.querySelector('#landmark').textContent.includes('St. Thomas')")
    page.screenshot(path=output / "touch-pala.jpg", quality=92)
    browser.close()
    assert not errors, errors
    print("Username, return cookie, nameplate, map, speaking icons, rename, touch pedals, voice, mutes and travel passed.")
