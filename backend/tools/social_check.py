"""Exercise the driver's seat, two passenger connections and the shared ritual on an isolated local server."""
import sys
from playwright.sync_api import sync_playwright

url=sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8093"
assert url.startswith("http://127.0.0.1:"), "Use an isolated local world"
with sync_playwright() as pw:
 b=pw.chromium.launch(channel="chrome",headless=True)
 p=b.new_page(viewport={"width":1180,"height":705})
 p.set_default_timeout(6500)
 errors=set()
 p.on("pageerror",lambda e:errors.add(str(e)))
 p.on("console",lambda m:errors.add(m.text[:240]) if m.type=="error" else None)
 p.add_init_script("""document.cookie='kerala_driver=RoadCrew; Path=/';localStorage.mic='muted'
 window.log=[];window.Peer=WebSocket;window.peers=[]
 window.WebSocket=class extends WebSocket{
  constructor(...args){super(...args);window.sock=this;this.addEventListener('message',e=>{
   if(typeof e.data!=='string')return
   const m=JSON.parse(e.data)
   if(m.type==='welcome')window.me=m.id
   if(['carry','combat','gesture','spirit'].includes(m.type)&&m.action!=='move')log.push(m)
  })}
  send(d){if(typeof d==='string'){const m=JSON.parse(d);if(m.type==='move')window.pose=m}super.send(d)}
 }
 window.rider=(n)=>{
  const s=new Peer('ws://'+location.host+'/world')
  const send=(m)=>s.send(JSON.stringify(m))
  const at={...pose,model:'walk',x:pose.x+2*Math.sin(pose.a)+n*.6,z:pose.z-2*Math.cos(pose.a)}
  s.onopen=()=>send({type:'join',name:'Rider'+n})
  s.onmessage=e=>{
   if(typeof e.data!=='string')return
   const m=JSON.parse(e.data)
   if(m.type==='welcome'){s.id=m.id;send(at);s.keep=setInterval(()=>send(at),300)}
   if(m.action==='rideInvite')send({type:'carry',action:'accept',target:m.target})
  }
  s.onclose=()=>clearInterval(s.keep)
  peers.push(s)
 }""")
 try:
  p.goto(url+"/?renderer=webgl",wait_until="domcontentloaded")
  p.wait_for_function("window.pose&&loading.hidden",timeout=60000)
  p.keyboard.press("w")
  p.wait_for_timeout(1800)
  for i in range(2):
   p.evaluate("n=>rider(n)",i)
   p.wait_for_function("document.querySelector('#carryActions').innerText.includes('Offer ride')")
   p.wait_for_timeout(450)
   p.keyboard.press("g")
   p.wait_for_function("n=>log.some(m=>m.action==='seat'&&m.seat===n)",arg=i+1)
   p.wait_for_timeout(2100)
  p.wait_for_function("document.querySelectorAll('.nameplate:not([hidden])').length===2")
  print('Both rider tags',p.locator('.nameplate').all_inner_texts())
  p.screenshot(path='backend/data/ride-duo.jpg')
  p.evaluate("peers[0].close()")
  p.wait_for_function("log.some(e=>e.action==='release'&&e.seat===1)")
  assert not p.evaluate("log.some(e=>e.action==='release'&&e.seat===2)")
  p.keyboard.press("u")
  p.wait_for_function("log.some(e=>e.action==='release'&&e.seat===2)")
  p.evaluate('peers[1].close()')
  p.keyboard.press('e')
  p.wait_for_function("pose.model==='walk'")
  p.wait_for_timeout(1200)
  p.keyboard.press('h')
  p.wait_for_selector('.emote-menu[open]')
  assert p.locator('.emote-choice').count()==20
  p.locator('[data-emote=dance]').click()
  p.wait_for_timeout(850)
  assert p.evaluate('document.pointerLockElement===world')
  p.evaluate("sock.send(JSON.stringify({type:'carry',action:'pickup',target:'npc:4',x:pose.x,y:pose.y,z:pose.z}))")
  p.wait_for_function("log.some(e=>e.action==='hold')")
  p.keyboard.press('t')
  p.wait_for_function("log.some(e=>e.action==='tie')")
  p.keyboard.press('x')
  p.wait_for_function("log.some(e=>e.action==='ritual')")
  p.wait_for_timeout(1150)
  p.screenshot(path='backend/data/ritual1.jpg')
  p.wait_for_timeout(1530)
  p.screenshot(path='backend/data/ritual2.jpg')
  p.wait_for_timeout(2300)
  p.screenshot(path='backend/data/ritual3.jpg')
  p.wait_for_selector('.defeat',timeout=20000)
  p.screenshot(path='backend/data/defeat.jpg')
  p.wait_for_function("!document.querySelector('.defeat')?.offsetWidth&&transferStatus.hidden&&vitals.querySelector('meter').value===100",timeout=35000)
  print("Recovery",p.evaluate("[pose,log.filter(m=>m.action==='hurt').map(m=>m.health)]"),errors)
  assert p.evaluate("log.filter(e=>e.action==='hurt').map(e=>e.health)")==[75,50,25,0]
  assert not errors
 except Exception:
  print('failed',p.evaluate("[window.pose,window.log.slice(-10),document.body.innerText.slice(-360)]"),errors)
  p.screenshot(path='backend/data/failedsocial.jpg')
  raise
 finally:
  b.close()
