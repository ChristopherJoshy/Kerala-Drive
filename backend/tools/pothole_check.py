"""Drive the starter over the right-hand pothole at Mattupetty without teleporting.
Use a simulated Gamepad for deterministic steering, pedals and haptic capture.
"""
import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(channel="chrome",headless=True)
 p=b.new_page(viewport={'width':1040,'height':614},has_touch=True)
 p.set_default_timeout(60000)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.add_init_script("""document.cookie='kerala_driver=RoadFeel; Path=/';localStorage.mic='muted'; localStorage.graphics='Fast'
 window.testRig={hits:[],moves:[],steer:0,play:false,pans:[]}
 const pan=AudioContext.prototype.createStereoPanner
 AudioContext.prototype.createStereoPanner=function(){const node=pan.call(this);testRig.pans.push(node.pan);return node}
 window.WebSocket=class extends WebSocket{
   send(data){
    const m=JSON.parse(data)
    if(m.type==='move'){window.pose=m;if(testRig.play)testRig.moves.push(m)}
    super.send(data)
   }
 }
 window.sim={mapping:'',connected:true,axes:[0,1,1],buttons:[],vibrationActuator:{playEffect:async(_,m)=>testRig.hits.push([window.pose?.x,window.pose?.z,window.pose?.speed,m.duration,+m.strongMagnitude.toFixed(2)])}}
 Object.defineProperty(navigator,'getGamepads',{value:()=>{
  let d=window.pose
  if(testRig.play&&d){
   const o=testRig.origin, cs=Math.cos(o.a),sn=Math.sin(o.a)
   const run=(d.x-o.x)*sn-(d.z-o.z)*cs, cross=(d.x-o.x)*cs+(d.z-o.z)*sn
   const desired=Math.min(1,run/48)*1.27
   const turn=(desired-cross)*.09+(.026-(d.a-o.a))*1.4
   sim.axes[0]=Math.min(.18,Math.abs(turn))>.001?Math.sign(turn)*(.014+Math.min(.18,Math.abs(turn))):0
   sim.axes[1]=run<60?-1:1;sim.axes[2]=run<60?1:-1
  }
  return [sim]}})
 """)
 p.goto((sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8082').rstrip('/')+'/?renderer=webgl',wait_until="domcontentloaded")
 p.wait_for_function("window.pose?.model==='sundown' && !document.querySelector('#loading').offsetWidth")
 p.wait_for_timeout(1100)
 p.click('#menu');p.click('#tab2');p.check('#wheelMode');p.check('#pedalAxes')
 p.click('#close')
 print('start',p.evaluate('()=>{testRig.origin=pose;testRig.play=true;return pose}'))
 p.wait_for_timeout(5400)
 hits,voices=p.evaluate("""()=>[testRig.hits,testRig.pans.filter(a=>Math.abs(a.value-.34)<.005).length]""")
 assert len(hits)==2 and voices>=4,(hits,voices)
 spacing=((hits[1][0]-hits[0][0])**2+(hits[1][1]-hits[0][1])**2)**.5
 assert 1.2<spacing<4.8,spacing
 print("Two right-side impacts",hits,"panned layers",voices)
 assert not errors,errors
 p.screenshot(path='backend/data/road-feel.jpg')
 b.close()
