"""Play a local test signal through two real game clients. No songs are needed."""
from io import BytesIO
import math
import sys
import wave
from playwright.sync_api import sync_playwright

origin = sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8088"
errors = []
signal = BytesIO()
with wave.open(signal, "wb") as out:
    out.setparams((1, 1, 24000, 0, "NONE", "NONE"))
    out.writeframes(bytes(int(128+48*math.sin(i*math.pi/30)) for i in range(60))*12000)


def client(browser, name, distance):
    p = browser.new_page(viewport={"width": 960, "height": 540})
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda m: errors.append(m.text[:220]) if m.type == "error" else None)
    p.add_init_script(f"document.cookie='kerala_driver={name}; Path=/';window.metres={distance};" + """
      localStorage.mic='muted';localStorage.graphics='Fast'
      window.packets=[];window.decoded=0;window.broadcast=0
      const begin=AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start=function(...args){
       if(this.buffer?.sampleRate===24000&&this.buffer.duration<.2&&
           this.buffer.getChannelData(0).some(x=>Math.abs(x)>.1))decoded++
       begin.apply(this,args)
      }
      const attach=AudioContext.prototype.createMediaElementSource
      AudioContext.prototype.createMediaElementSource=function(el){window.player=el;return attach.call(this,el)}
      window.WebSocket=class extends WebSocket{
       constructor(...args){super(...args);this.addEventListener('message',e=>{
        if(typeof e.data==='string'){
         const m=JSON.parse(e.data);if(m.type==='music')packets.push(m.gain)
        }
       })}
       send(data){
        const m=JSON.parse(data)
        if(m.type==='move'){m.x+=metres;window.pose=m;data=JSON.stringify(m)}
        if(m.type==='music')broadcast++
        super.send(data)
       }
      }
    """)
    p.goto(origin+'/?renderer=webgl',wait_until='domcontentloaded')
    p.wait_for_function('window.pose&&!loading.offsetWidth',timeout=60000)
    p.keyboard.press("r")
    p.locator('#tracks').wait_for()
    return p


def silent(p):
    p.wait_for_timeout(420)
    before = p.evaluate("packets.length")
    p.wait_for_timeout(460)
    assert p.evaluate("packets.length") == before


with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome", headless=True)
    try:
        host = client(b, "SoundCheck", 0)
        guest = client(b, "Listener", 750)
        host.locator("#tracks").set_input_files([
            {"name":name, "mimeType":"audio/wav", "buffer":signal.getvalue()}
            for name in ["Signal A.wav","WatE.wav","Signal B.wav"]])
        host.wait_for_function("window.player?.currentTime>.15")
        assert host.locator("#playlist option").count() == 2
        assert host.evaluate("broadcast===0")
        host.locator("#musicNext").click()
        host.wait_for_function("trackName.textContent==='Signal B.wav'&&player.currentTime>.1")
        host.locator("#shareMusic").check()
        guest.wait_for_function("decoded>2&&packets.length>2", timeout=6000)
        assert abs(guest.evaluate("packets.at(-1)")-.5)<.002
        guest.locator("[data-mute]").first.click()
        silent(guest)
        guest.locator("[data-mute]").first.click()
        guest.wait_for_function("n=>packets.length>n",arg=guest.evaluate("packets.length"),timeout=5000)
        guest.evaluate("metres=1501")
        silent(guest)
        guest.evaluate("metres=750")
        guest.wait_for_function("n=>packets.length>n",arg=guest.evaluate("packets.length"),timeout=5000)
        host.locator("#musicPlay").click()
        silent(guest)
        assert not host.locator("#shareMusic").is_checked()
        host.locator("#musicPlay").click()
        host.locator("#shareMusic").check()
        guest.wait_for_function("n=>packets.length>n",arg=guest.evaluate("packets.length"),timeout=5000)
        host.locator("#close").click()
        host.keyboard.press("e")
        host.wait_for_function("pose.model==='walk'&&player.paused")
        silent(guest)
        print("Two clients, local queue, private start, 750 m at half gain, mute, 1501 m cutoff, pause and exit passed",flush=True)
        assert not errors,errors
    finally:
        print(errors)
        b.close()
