"""Play the on-foot controls in Chromium. Use an isolated local preview."""
from playwright.sync_api import sync_playwright
import sys
origin=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8088'
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',headless=True)
 p=b.new_page(viewport={'width':1180,'height':690})
 errors=[]
 p.set_default_timeout(45000)
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda m:errors.append(m.text[:180]) if m.type=='error' else None)
 p.add_init_script("""document.cookie='kerala_driver=CameraTest; Path=/';localStorage.mic='muted';localStorage.duels='on'
 window.logs=[];window.long=[];window.events=[];window.PeerSocket=WebSocket
 new PerformanceObserver(o=>o.getEntries().forEach(e=>long.push([Math.round(e.startTime),Math.round(e.duration)]))).observe({type:'longtask'})
 document.addEventListener('DOMContentLoaded',()=>new MutationObserver(()=>logs.push([Math.round(performance.now()),progress.innerText])).observe(progress,{childList:true}))
 window.WebSocket=class extends WebSocket{
 constructor(...args){super(...args);window.server=this;this.addEventListener('message',e=>{
  if(typeof e.data==='string'){const m=JSON.parse(e.data);if(m.type==='combat')events.push(m)}
 })}
 send(data){const m=JSON.parse(data);if(m.type==='move')window.pose=m;super.send(data)}
 }""")
 try:
  p.goto(origin+'/?renderer=webgl',wait_until='domcontentloaded')
  p.wait_for_function('window.pose&&!loading.offsetWidth')
  print('ready',p.evaluate('[Math.round(performance.now()),logs,long.sort((a,b)=>b[1]-a[1]).slice(0,8)]'),flush=True)
  p.keyboard.press('w')
  p.wait_for_timeout(500)
  p.keyboard.press('e')
  p.wait_for_function("pose.model==='walk'")
  p.wait_for_timeout(650)
  print('fullscreen, captured',p.evaluate("[!!document.fullscreenElement,document.pointerLockElement===world]"),flush=True)
  assert p.evaluate("!!document.fullscreenElement&&document.pointerLockElement===world")
  p.screenshot(path='backend/data/shooter-walk.jpg')
  p.mouse.move(460,348)
  p.wait_for_timeout(240)
  before=p.evaluate('pose.a')
  p.mouse.move(537,315,steps=4)
  p.wait_for_timeout(360)
  after=p.evaluate('pose.a')
  print('turned',after-before,flush=True)
  assert abs(after-before)>.05
  for key in ['a','d','ArrowLeft','ArrowRight']:
   p.keyboard.down(key);p.wait_for_timeout(300);p.keyboard.up(key)
  assert abs(p.evaluate('pose.a')-after)<.001
  p.keyboard.press('1')
  p.wait_for_function('!sight.hidden')
  ground=p.evaluate('pose.y')
  p.keyboard.press('Space')
  p.wait_for_function("y=>pose.y>y+.55",arg=ground,timeout=2500)
  p.wait_for_function("y=>Math.abs(pose.y-y)<.05",arg=ground,timeout=2500)
  assert p.evaluate('!sight.hidden')
  print('Jumped and landed with pistol equipped',flush=True)
  p.mouse.down(button='right');p.wait_for_timeout(490)
  p.screenshot(path='backend/data/shooter-aim.jpg')
  p.mouse.click(539,316)
  p.wait_for_function("events.some(e=>e.action==='fire')",timeout=5000)
  # Place a second opted-in client on the sight line of the first shot.
  p.evaluate("""()=>{
   const {start,end}=events.find(e=>e.action==='fire')
   const t=5/Math.hypot(end[0]-start[0],end[2]-start[2])
   if(t>=1)throw Error('Test needs a clear line of sight')
   const peerPose={...pose,x:start[0]+t*(end[0]-start[0]),z:start[2]+t*(end[2]-start[2]),
     y:start[1]+t*(end[1]-start[1])-1}
   window.other=new PeerSocket('ws://'+location.host+'/world')
   window.health=[]
   other.onopen=()=>other.send(JSON.stringify({type:'join',name:'DuelTest'}))
   other.onmessage=e=>{
    if(typeof e.data!=='string')return
    const m=JSON.parse(e.data)
    if(m.type==='welcome'){
     window.otherID=m.id
     other.send(JSON.stringify({type:'combat',action:'duels',data:'on'}))
     const move=()=>other.send(JSON.stringify(peerPose))
     move();window.refreshPose=setInterval(move,300)
    }
    if(m.type==='combat'&&m.target===otherID)health.push(m.health)
   }
  }""")
  p.wait_for_function("window.otherID")
  p.wait_for_timeout(360)
  for i in range(4):
   p.mouse.down();p.mouse.up()
   p.wait_for_timeout(320)
  assert p.evaluate("health")==[75,50,25,0],p.evaluate("[health,events]")
  p.wait_for_function("!targetHealth.hidden && targetHealth.querySelector('meter').value===0",timeout=1000)
  p.evaluate("clearInterval(refreshPose);other.close()")
  p.mouse.up(button='right')
  p.keyboard.press('r')
  p.wait_for_function("document.getElementById('fire').innerText==='…'",timeout=2000)
  p.wait_for_function("document.getElementById('fire').innerText==='8'",timeout=3000)
  print('shot, strafe and reload',p.evaluate('events'),flush=True)
  p.keyboard.press('e')
  p.wait_for_function("pose.model!=='walk'&&!document.pointerLockElement",timeout=5000)
  p.evaluate("document.exitFullscreen()")
  p.wait_for_function("!document.fullscreenElement")
  p.keyboard.press('c')
  p.wait_for_function("!!document.fullscreenElement",timeout=3000)
  p.keyboard.press('/')
  p.wait_for_function("panel.open && document.getElementById('tab2').getAttribute('aria-selected')==='true'")
  print('Keyboard fullscreen return and controls help passed',flush=True)
  assert not errors,errors
 finally:
  print(errors,flush=True)
  b.close()
