import {Pedestrians,walkingPerson} from './people'
import {contact,strike} from './contact'
import './style.css'
import * as T from 'three/webgpu'
import {Atlas,dist,start,coordinates,clamp,type Point} from './map'
import {WorldMap} from './worldMap'
import {Driver,step,type Mode} from './drive'
import {traction,slipstream,wheelContact} from './surface'
import {Traffic,loadModel,playerModel,removeModel,setPose,wheels,type NPC} from './vehicles'
import {Sound} from './audio'
import {Network} from './network'
import {View} from './view'
import {el,hud,notify} from './hud'
import {Replay} from './replay'
import {chooseName} from './driverName'

const profile=chooseName()
const atlas=new Atlas(),d=new Driver(),view=new View()
const land=await view.loadWorld(atlas).catch(e=>{
 el('progress').textContent='Unable to start graphics. Reload the page to retry.'
 throw e
})
const sound=new Sound(),traffic=new Traffic(view.scene,land,sound),net=new Network(view.scene,land,sound,notify,await profile)
const chart=new WorldMap(atlas,net)
const pedestrians=new Pedestrians(view.scene,land)
const playerWalk=walkingPerson(0),walker=playerWalk.body
walker.visible=false;view.scene.add(walker)
let thirdPerson=false
const panel=el('panel') as HTMLDialogElement
const keys=new Set<string>()
let car:T.Group,owned:Mode='gt',camera=0,orbit=0,tilt=0,angle=0,locality='',namedAt={x:Infinity,z:Infinity}
let occupant:T.Object3D|undefined
let busy=true,ride:NPC|undefined,parked:{x:number,z:number,a:number,y:number}|undefined
let destination:(Point&{name:string})|undefined
let credits=Number(localStorage.getItem('credits')??250),lastTravel=0
let entry:{x:number,z:number,level:number,power:number,age:number}|undefined
let roadPoint={x:0,z:0,a:0,y:0},anchor={x:Infinity,z:Infinity},fetching=false
let last=performance.now(),frames=0,sample=0,elapsed=0,acc=0,time=0,nextTraffic=0
let nextHit=0,lastThunder=-10
const titles={gt:'458 Italia',coast:'Mystery Machine',time:'DeLorean'}
const input={gas:0,brake:0,turn:0,slide:false,boost:false}
const replay=new Replay()
let recording=false,recordStep=0,ghost:T.Group|undefined,replayTime=0
let tiltSteering=false,tiltInput=0,neutral:number|undefined
function stopGhost(){
 if(!ghost)return
 removeModel(ghost)
 ghost.traverse(c=>{if(c instanceof T.Mesh)c.material.dispose()})
 ghost=undefined
}
function stopRecording(){
 if(!recording)return
 recording=false
 try{localStorage.setItem('ghost-v1',JSON.stringify([owned,btoa(String.fromCharCode(...replay.pack()))]))}
 catch{notify('Replay available for this session only')}
}
async function startGhost(){
 const saved=localStorage.getItem('ghost-v1')
 if(!saved&&!replay.count){notify('Record a drive first');return}
 let id=owned
 if(saved){
  const [model,data]=JSON.parse(saved)
  if(!Object.hasOwn(titles,model)||typeof data!=='string'||data.length>60500)throw Error('Invalid replay')
  id=model
  replay.restore(Uint8Array.from(atob(data),c=>c.charCodeAt(0)))
 }
 const body=await playerModel(id,true)
 body.traverse(c=>{
  if(!(c instanceof T.Mesh))return
  const m=c.material=c.material.clone()
  m.transparent=true;m.opacity*=.32;m.depthWrite=false
  m.color?.lerp(new T.Color(0x49dce6),.54)
  c.castShadow=false
 })
 stopGhost()
 ghost=body;replayTime=0;view.scene.add(body)
}
const holder=el('loading')
const forward=new T.Vector3(),pos=new T.Vector3(),target=new T.Vector3()
const temp=new T.Vector3()
function waitScreen(msg:string){busy=true;net.ready=false;keys.clear();el('progress').textContent=msg;holder.hidden=false}
function resetCamera(){
 orbit=tilt=0;angle=d.a
 if(view.temporal)view.temporal.setSize(1,1)
}
async function selectCar(id:keyof typeof titles){
 const selected=await playerModel(id,view.low)
 if(car)removeModel(car)
 owned=id;car=selected;view.scene.add(car)
 occupant=car.getObjectByName('occupant')
 d.mode=id;d.place(d.x,d.z,d.a);camera=0;resetCamera()
}
function placeName(){
 if(dist(namedAt,d)>90){
  namedAt={x:d.x,z:d.z}
  const t=atlas.locality(d.x,d.z)
  locality=t?t[2]:atlas.district(d.x,d.z)??'Kerala'
 }
 return locality
}
async function travel(point:Point,hospital?:[number,number,string],initial=false,name?:string){
 if(!car||busy&&!initial)return
 stopRecording();stopGhost()
 panel.close()
 const {x,z}=hospital?{x:hospital[0],z:hospital[1]}:point
 waitScreen(hospital?'Recovering at '+hospital[2]:'Loading roads · '+coordinates({x,z}))
 try{
  await atlas.around(x,z,1240)
  const spawn=atlas.nearest(x,z,initial)
  if(!spawn){
   if(initial)throw Error('Starting road unavailable')
   await atlas.around(d.x,d.z,1240)
   busy=false;net.ready=true;holder.hidden=true
   if(hospital)recover()
   notify('No nearby public road · Choose another pin')
   return
  }
  if(initial&&Math.cos(spawn.a)>0){
   const cross=(atlas.road(spawn.x,spawn.z).s?.road[1]??9.4)*.47
   spawn.x+=Math.cos(spawn.a)*cross;spawn.z+=Math.sin(spawn.a)*cross;spawn.a+=Math.PI
  }
  destination=name?{...point,name}:undefined
  ride=undefined;parked=undefined;traffic.clear();entry=undefined
  d.mode=owned;d.place(spawn.x,spawn.z,spawn.a);d.y=spawn.y
  roadPoint={...spawn};camera=0
  if(hospital){
   parked={...spawn};d.mode='walk';d.x+=Math.cos(d.a)*2;d.z+=Math.sin(d.a)*2
   setPose(car,parked,land)
  }
  resetCamera()
  land.reset(d.x,d.z)
  await land.archive.start(d.x,d.z,land.tiles,land.chunks)
  anchor={x:d.x,z:d.z}
  for(let i=0;land.update(d.x,d.z,view.low);i++){
   if(i%9===8)await new Promise(requestAnimationFrame)
  }
  traffic.populate(d,true);traffic.update(0,d)
  pedestrians.reset()
  pedestrians.update(d.x,d.z,0,view.wet,view.low)
  nextTraffic=time+3
  // Finish GPU work for the starting view before accepting the first input.
  if(initial){
   el('progress').textContent='Preparing terrain and lighting'
   draw(.016)
   await view.prepareDrive(pedestrians.shaderSamples,traffic.shaderSamples)
   await new Promise(requestAnimationFrame)
  }
  if(hospital)notify('Respawned · '+hospital[2]+' · Car recovered nearby')
  lastTravel=time
  sample=last=performance.now();frames=acc=0;busy=false;net.ready=true;holder.hidden=true
 }catch(e){fail(e)}
}
function fail(e:unknown){
 console.error(e);waitScreen(e instanceof Error?e.message:'Could not load this drive')
 const retry=document.createElement('button');retry.textContent='Reload';retry.onclick=()=>location.reload();holder.appendChild(retry)
}
function cycleCamera(){
 if(d.mode==='walk'){thirdPerson=!thirdPerson;return}
 if(ride)return
 camera=(camera+1)%4;resetCamera()
 notify(['Chase','Cockpit','Bonnet','Wide chase'][camera])
}
function recover(){
 ride=undefined;parked=undefined
 d.mode=owned;d.place(roadPoint.x,roadPoint.z,roadPoint.a);d.y=roadPoint.y;entry=undefined;resetCamera();notify('Back on the road')
}
function exit(){
 stopRecording()
 if(entry)return
 if(ride){
  d.x+=Math.cos(d.a)*-2.1;d.z+=Math.sin(d.a)*-2.1;ride=undefined;d.mode='walk';d.place(d.x,d.z,d.a)
 }else if(parked){
  if(dist(d,parked)>5){notify('Walk to your car or use Recover');return}
  d.mode=owned;d.place(parked.x,parked.z,parked.a);d.y=parked.y;parked=undefined
 }else{
  if(Math.abs(d.speed)>3){notify('Slow down to step out');return}
  parked={x:d.x,z:d.z,a:d.a,y:d.y};d.mode='walk';d.place(d.x-1.9*Math.cos(d.a),d.z-1.9*Math.sin(d.a),d.a)
 }
 resetCamera()
}
function nearby(){return traffic.cars.filter(c=>dist(c,d)<28&&Math.abs((c.y??d.y)-d.y)<2.8).sort((a,b)=>dist(a,d)-dist(b,d))[0]}
function offer(){
 if(entry)return
 const c=nearby()
 if(!c||d.mode!=='walk'){notify('Stand near a driver on foot');return}
 c.wait=25
 const price=c.id==='bus'?15:c.id==='taxi'?40:c.id==='auto'?25:0
 show('<h2>'+c.label+'</h2><p>നമസ്കാരം! കൂടെ വരുന്നോ?</p><p id="trip"></p><p>Wallet · ₹'+credits+' game credits</p><button id="board">Ride along · '+(price?'₹'+price:'Free')+'</button>')
 el('trip').textContent='Heading along '+(c.track[3]||'this local road')+'. Would you like a lift?'
 el('board').onclick=()=>{
  if(credits<price||!traffic.cars.includes(c)||dist(c,d)>30){panel.close();notify('Ride unavailable');return}
  credits-=price;localStorage.setItem('credits',String(credits))
  ride=c;c.wait=0;d.mode=c.id;panel.close();camera=0;resetCamera()
 }
}
function show(html:string){keys.clear();el('content').innerHTML=html;if(!panel.open)panel.showModal();panel.scrollTop=0}
function mapMenu(){
 keys.clear()
 chart.open(panel,d,(p,name)=>void travel(p,undefined,false,name))
}
function menu(){
 show(`<h2>Drive settings</h2><p>${coordinates(d)} &nbsp; / &nbsp; ₹${credits} game credits</p>
 <button id="rename"></button>
 <div class="grid"><button id="district">Explore Kerala · M</button><button id="recover">Recover car · F</button><button id="walk">${parked?ride?'Leave ride':'Enter car':'Walk around'} · E</button><button id="talk">Ask for a lift · B</button></div>
 <h4>Garage</h4><div class="grid">${Object.entries(titles).map(([id,name])=>`<button data-car="${id}" aria-pressed="${id===owned}">${name}</button>`).join('')}</div>
 <h4>Ghost drive · up to 3 minutes</h4>
 <div class="grid"><button id="record">${recording?'Save recording':'Record drive'}</button><button id="replay">${ghost?'Stop ghost':'Play last ghost'}</button></div>
 <h4>Driving</h4><label>Graphics<select id="quality">${['Auto','120 Hz','Fast','Native','Temporal','FSR 1'].map(v=>`<option value="${v}" ${v===view.mode?'selected':''}>${v==='Fast'?'Fast · Low graphics':v}</option>`).join('')}</select></label>
 <p>120 Hz targets 120 FPS with adaptive upscaling up to 1080p. Native prioritizes detail. Fast reduces shadows and reflections for phones.</p>
 <label>Bloom and colour grading<input style="width:auto" type="checkbox" id="cinematic" ${view.cinematic?'checked':''}></label>
 <label>Peripheral motion blur<input style="width:auto" type="checkbox" id="motion" ${view.motion?'checked':''}></label>
 ${matchMedia('(pointer:coarse)').matches?'<button id="tilt">'+(tiltSteering?'Disable tilt steering':'Enable tilt steering')+'</button>':''}
 <label>Powertrain<select id="power">${(['petrol','turbo','electric'] as const).map((v,i)=>`<option value="${v}" ${v===d.power?'selected':''}>${['Petrol','Turbo petrol','Electric · one pedal'][i]}</option>`).join('')}</select></label>
 <p>Weather · ${view.condition}</p>
 <label>Manual gearbox · Q / Z to shift<input style="width:auto" type="checkbox" id="manual" ${d.manual?'checked':''}></label>
 <p>Drive with WASD or arrows. S or ↓ brakes, then reverses after a short stop. Space holds the handbrake. Shift boosts or sprints. C changes views. Drag to look around.</p>
 <h4>Nearby · 25 m</h4><p>Open mic starts when you drive and allow access. Press V or tap the microphone to mute. Requires HTTPS or localhost.</p>
 <button id="voice"></button>
 <input id="chat" placeholder="Type a message and press Enter" maxlength="90" aria-label="Nearby text chat">
 <div class="grid">${net.peers.filter(p=>dist(p,d)<25).map(p=>`<button data-mute="${p.id}"></button>`).join('')}</div>
 <h4>Credits</h4><p>© <a target="_blank" href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · Google Open Buildings · Microsoft · ESA WorldCover · Meta and WRI · OpenAerialMap · AWS Terrain Tiles · Wikimedia Commons · Poly Haven · 3D models by <a href="https://3dcity.live" target="_blank">Michael van Bonn, 3dcity.live</a>, Kenney, vicent091036, vegzavr and Ddiaz Design. <a target="_blank" href="/credits.txt">Full credits and changes</a></p>`)
 el('district').onclick=mapMenu
 const rename=el('rename')
 rename.textContent='Change username · '+net.username
 rename.onclick=async()=>{
  const name=await chooseName(net.username)
  if(name!==net.username)net.rename(name)
  rename.textContent='Change username · '+net.username
 }
 el('recover').onclick=()=>{panel.close();recover()}
 el('walk').onclick=()=>{panel.close();exit()}
 el('talk').onclick=()=>{panel.close();offer()}
 const effects=['cinematic','motion'] as const
 const updateEffects=()=>{for(const k of effects)(el(k) as HTMLInputElement).disabled=view.low}
 updateEffects()
 el('quality').onchange=e=>{view.quality((e.target as HTMLSelectElement).value);updateEffects()}
 for(const key of effects)el(key).onchange=()=>{
  view[key]=(el(key) as HTMLInputElement).checked
  localStorage.setItem(key,view[key]?'on':'off')
  view.quality(view.mode)
 }
 el('record').onclick=()=>{
  if(parked){notify('Enter the car first');return}
  if(recording)stopRecording()
  else{stopGhost();replay.count=recordStep=0;recording=true}
  panel.close()
  notify(recording?'Recording drive':'Drive saved')
 }
 el('replay').onclick=()=>{
  stopRecording();panel.close()
  if(ghost)stopGhost()
  else void startGhost().catch(()=>notify('Could not load ghost'))
 }
 if(el('tilt'))el('tilt').onclick=async()=>{
  try{
   const sensor=DeviceOrientationEvent as typeof DeviceOrientationEvent&{requestPermission?:()=>Promise<string>}
   if(!tiltSteering&&sensor.requestPermission&&await sensor.requestPermission()!=='granted')throw Error()
   tiltSteering=!tiltSteering;neutral=undefined;tiltInput=0;panel.close()
  }catch{notify('Tilt sensor unavailable')}
 }
 el('power').onchange=e=>{
  const choice=(e.target as HTMLSelectElement).value
  if(choice==='electric'||choice==='turbo'||choice==='petrol'){
   d.power=choice
   if(d.power==='electric'){d.manual=false;d.gear=1}
   menu()
  }
 }
 ;(el('manual') as HTMLInputElement).disabled=d.power==='electric'
 el('manual').onchange=()=>d.manual=!d.manual
 el('chat').onkeydown=e=>{if(e.key==='Enter'){const data=(e.target as HTMLInputElement).value.trim();if(data)net.send({type:'say',data});panel.close()}}
 el('voice').onclick=toggleVoice
 micStatus()
 document.querySelectorAll<HTMLElement>('[data-mute]').forEach(b=>{
  const id=b.dataset.mute!
  b.textContent=peerLabel(id)
  b.onclick=()=>{net.toggleMute(id);b.textContent=peerLabel(id)}
 })
 document.querySelectorAll<HTMLElement>('[data-car]').forEach(b=>b.onclick=async()=>{
  if(parked){notify('Return to the driver’s seat first');panel.close();return}
  stopRecording();panel.close();waitScreen('Opening garage');try{await selectCar(b.dataset.car as keyof typeof titles);busy=false;net.ready=true;holder.hidden=true}catch(e){fail(e)}
 })
}
function radio(){
 void sound.toggleRadio(view.low).then(station=>{
  if(station===undefined)return
  if(station)notify('Radio · '+station)
  el('radio').classList.toggle('on',!!station)
 }).catch(()=>notify('Radio unavailable'))
}
function peerLabel(id:string){return (net.muted.has(id)?'Unmute ':'Mute ')+net.name(id)}
let wantsMic=localStorage.getItem('mic')!=='muted',started=false
let mic:'off'|'pending'|'live'|'blocked'='off'
function micStatus(){
 const label=mic==='pending'?'Cancel microphone request':mic==='live'?'Mute microphone':mic==='blocked'?'Retry microphone':'Enable microphone'
 const button=el('mic')
 button.title=label+' · V'
 button.setAttribute('aria-label',label)
 button.setAttribute('aria-pressed',String(mic==='live'))
 button.setAttribute('aria-busy',String(mic==='pending'))
 if(el('voice'))el('voice').textContent=label
}
function unavailable(){
 sound.stopTalk();mic='blocked';micStatus()
 notify('Microphone unavailable · V to retry')
}
function syncMic(){
 const open=started&&wantsMic&&net.admitted&&net.ready&&!busy&&!document.hidden
 if(!open){
  if(mic==='pending'||mic==='live'){sound.stopTalk();mic='off';micStatus()}
  return
 }
 if(mic!=='off')return
 mic='pending';micStatus()
 void sound.talk(data=>{
  if(net.ready&&net.admitted&&!busy&&net.peers.some(p=>dist(p,d)<25))net.send({type:'voice',data})
 },unavailable).then(active=>{
  if(active){mic='live';micStatus();notify('Mic on · 25 m · V to mute')}
 }).catch(unavailable)
}
function toggleVoice(){
 started=true
 wantsMic=mic==='off'||mic==='blocked'
 if(mic==='blocked')mic='off'
 localStorage.setItem('mic',wantsMic?'on':'muted')
 syncMic()
 if(!wantsMic)notify('Microphone muted')
}
function startDrive(){
 sound.start()
 if(!started){started=true;syncMic()}
}
el('mic').onclick=toggleVoice
micStatus()
el('map').onclick=mapMenu;el('camera').onclick=cycleCamera;el('menu').onclick=menu;el('radio').onclick=radio
el('close').onclick=()=>panel.close()
el('action').onclick=()=>ride||parked&&dist(parked,d)<5?exit():offer()
addEventListener('pointerdown',()=>sound.start(),{once:true})
const actions:Record<string,()=>void>={KeyM:mapMenu,KeyC:cycleCamera,Escape:menu,KeyR:radio,KeyE:exit,KeyB:offer,KeyF:recover,KeyV:toggleVoice,KeyQ:()=>{if(d.manual)d.gear=Math.min(6,d.gear+1)},KeyZ:()=>{if(d.manual)d.gear=Math.max(1,d.gear-1)}}
const driveKeys=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight','Space','ShiftLeft','ShiftRight'])
// Keep native editing, dialog navigation, links and the map's own zoom.
for(const event of ['contextmenu','auxclick','mousedown','dragstart','wheel']){
 addEventListener(event,e=>{
  if(panel.open&&e.target!==el('chart'))return
  if((event==='mousedown'||event==='auxclick')&&(e as MouseEvent).button===0)return
  e.preventDefault()
 },{passive:false})
}
addEventListener('keydown',e=>{
 const modified=e.ctrlKey||e.metaKey||e.altKey
 if(panel.open&&panel.classList.contains('atlas')&&!modified&&e.code==='KeyM'&&e.target!==el('search')){panel.close();return}
 if(panel.open||busy||!net.admitted)return
 if(!modified&&(e.code==='Tab'||e.code==='Enter'))return
 e.preventDefault()
 if(modified||e.repeat)return
 if(driveKeys.has(e.code)){
  keys.add(e.code)
  if(!e.code.startsWith('Shift'))startDrive()
 }else if(actions[e.code]){sound.start();actions[e.code]()}
})
addEventListener('keyup',e=>keys.delete(e.code))
addEventListener('blur',()=>keys.clear())
document.addEventListener('visibilitychange',()=>{
 keys.clear();acc=frames=0;last=sample=performance.now()
 sound.visibility(document.hidden)
 syncMic()
})
addEventListener('pagehide',()=>{sound.stopTalk();mic='off';micStatus();net.send({type:'exit'})})
for(const button of document.querySelectorAll<HTMLElement>('[data-key]')){
 const code=button.dataset.key!
 button.onpointerdown=e=>{
  if(e.button!==0||busy||!net.admitted)return
  button.setPointerCapture(e.pointerId);keys.add(code);button.classList.add('on');startDrive()
 }
 button.onlostpointercapture=()=>{keys.delete(code);button.classList.remove('on')}
}
el('world').onpointerdown=e=>{if(e.button===0)el('world').setPointerCapture(e.pointerId)}
el('world').onpointermove=e=>{if(el('world').hasPointerCapture(e.pointerId)){orbit-=e.movementX*.006;tilt=clamp(tilt+e.movementY*.005,-.45,.85)}}
el('world').onlostpointercapture=()=>{if(d.mode==='walk')d.a+=orbit;orbit=tilt=0}

addEventListener('deviceorientation',e=>{
 if(!tiltSteering||e.gamma===null||e.beta===null)return
 const angle=(screen.orientation?.angle??0)*Math.PI/180
 const reading=e.gamma*Math.cos(angle)+e.beta*Math.sin(angle)
 neutral??=reading
 tiltInput=clamp((reading-neutral)/29,-1,1)
})
function controls(){
 const pad=navigator.getGamepads?.()[0]
 const down=(a:string,b:string)=>Number(keys.has(a)||keys.has(b))
 const pedal=(index:number)=>Math.max(0,((pad?.buttons[index]?.value??0)-.04)/.96)
 input.brake=Math.max(down('KeyS','ArrowDown'),pedal(6))
 input.gas=Math.max(down('KeyW','ArrowUp'),pedal(7))
 input.turn=down('KeyD','ArrowRight')-down('KeyA','ArrowLeft')
 if(!input.turn&&tiltSteering&&Math.abs(tiltInput)>.065)input.turn=tiltInput
 const axis=pad?.axes[0]??0
 if(!input.turn&&Math.abs(axis)>.055)input.turn=Math.sign(axis)*clamp((Math.abs(axis)-.055)/.945,0,1)
 input.slide=keys.has('Space')||!!pad?.buttons[0]?.pressed
 input.boost=keys.has('ShiftLeft')||keys.has('ShiftRight')
}
function physics(dt:number){
 traffic.update(dt,d,ride,view.wet)
 if(ride){
  d.x=ride.x;d.z=ride.z;d.a=ride.a;d.y=ride.y??d.y;d.speed=ride.wait>0?0:ride.velocity
  return
 }
 controls()
 const draft=slipstream(d,traffic.cars)
 acc+=dt
 while(acc>=step){
  acc-=step
  if(!entry){
   const level=atlas.immersion(d.x,d.z,d.y)
   if(level!==undefined){
    const power=clamp(.34+Math.hypot(d.speed,d.side)*.032,.34,1)
    entry={x:d.x,z:d.z,level,power,age:0}
    sound.splash(power)
   }
  }
  if(entry){
   d.submerge()
   entry.age+=step
   if(entry.age>.38){void travel(d,atlas.hospital(entry.x,entry.z));return}
   continue
  }
  const {edge,s}=atlas.road(d.x,d.z,d.y)
  const off=edge>0,dirt=off||!!(s&&s.road[2]&2)
  const x=d.x,z=d.z,a=d.a
  const {pool,grade,bank,bump}=wheelContact(atlas,d,view.puddles,dirt)
  const {grip,drag}=traction(off,dirt,off?atlas.landuse(x,z):'',view.wet,pool)
  d.move(input,grip,grade,off,drag,pool,draft,bank,bump)
  if(recording&&recordStep++%10===0&&!replay.record(d,input)){stopRecording();notify('Three-minute drive saved')}
  const walk=d.mode==='walk'
  let impact=0
  if(!walk)for(const npc of traffic.cars){
   const hit=strike(d,npc)
   if(hit>0)setPose(npc.vehicle,npc,land)
   impact=Math.max(impact,hit)
  }
  const obstacles=walk?traffic.cars:[]
  if(contact(d,walk,land.blocked,obstacles)&&!contact({x,z,a,y:d.y},walk,land.blocked,obstacles)){
   impact=Math.max(impact,Math.hypot(d.speed,d.side))
   d.x=x;d.z=z;d.a=a;d.speed*=-.16;d.side=d.yaw=0
  }
  d.y=atlas.surface(d.x,d.z,d.y)
  if(!walk&&time>nextHit&&impact>.6){
    nextHit=time+.3;sound.impact(impact)
    d.damage=clamp(d.damage+Math.max(0,impact-3)*.016,0,1)
  }
 }
 const hit=atlas.road(d.x,d.z,d.y)
 if(!entry&&!parked&&hit.edge<-.7&&hit.s&&!(hit.s.road[2]&8))roadPoint={x:d.x,z:d.z,a:d.a,y:d.y}
}
function draw(dt:number){
 if(ghost){
  const q=replay.sample(replayTime)
  if(q){
   ghost.position.set(q.x-land.origin.x,q.y+.04,q.z-land.origin.z)
   ghost.rotation.set(q.pitch,-q.a,q.roll,'YXZ')
   replayTime+=dt
  }else stopGhost()
 }
 const walk=d.mode==='walk'
 if(occupant)occupant.visible=!parked&&camera!==1&&camera!==2
 if(parked)setPose(car,parked,land)
 else{
  car.position.set(d.x-land.origin.x,d.y+.04+d.compression,d.z-land.origin.z)
  car.rotation.set(d.pitch,-d.a,d.roll,'YXZ')
  if(d.mode==='gt')wheels(car,d.steer,d.spin,input.slide||input.brake>0&&d.speed>=0||d.regen>1)
 }
 pos.set(d.x-land.origin.x,d.y+.04,d.z-land.origin.z)
 if(entry){
  pos.y=entry.level+.07-entry.age*(1.15+entry.power)
  if(!walk)car.position.y=pos.y
 }
 view.splash(entry)
 angle+=Math.atan2(Math.sin(d.a-angle),Math.cos(d.a-angle))*(1-Math.exp(-dt*14))
 const a=(walk||camera===1||camera===2?d.a:angle)+orbit
 forward.set(Math.sin(a),0,-Math.cos(a))
 const cam=view.camera,speed=Math.abs(d.speed)
 cam.fov+=(clamp((camera===1?76:walk?72:56)+speed*.23,52,83)-cam.fov)*(1-Math.exp(-6*dt));cam.updateProjectionMatrix()
 walker.visible=walk&&thirdPerson
 if(walk&&thirdPerson){
  playerWalk.phase.value+=dt*d.speed*4.85
  playerWalk.pace.value=Math.min(1,speed*.75)
  walker.position.copy(pos)
  walker.rotation.y=-d.a
  cam.position.copy(pos).addScaledVector(forward,-3.5);cam.position.y+=1.94+tilt
  target.copy(pos).addScaledVector(forward,2.5);target.y+=1.1
 }else if(walk){
  cam.position.copy(pos);cam.position.y+=1.66+Math.sin(time*10)*.021*Math.min(speed,1)
  target.copy(cam.position).add(forward);target.y-=tilt
 }else if(camera===1||camera===2){
  const eye=owned==='coast'?[-.55,1.66,-.49]:owned==='time'?[-.34,.94,.14]:[-.35,1.01,.21]
  if(camera===1)temp.set(eye[0],eye[1],eye[2])
  else temp.set(0,owned==='coast'?2.6:1.05,-1.45)
  cam.position.copy(temp.applyQuaternion(car.quaternion)).add(pos)
  target.copy(cam.position).add(forward)
  target.y+=Math.sin(d.pitch)-.055-tilt
 }else{
  let range=ride?14:camera===3?12:owned==='coast'?9.2:8.35
  for(let t=2.6;t<range;t+=.45){
   const x=d.x-forward.x*t,z=d.z-forward.z*t
   const elevation=atlas.surface(x,z,d.y)
   if(elevation>pos.y+1+t*.22||land.blocked(x,z,.36,d.y)){range=Math.max(3.35,t-.85);break}
  }
  cam.position.copy(pos).addScaledVector(forward,-range)
  cam.position.y+=Math.max(2.12,range*.343)+range*tilt+Math.min(speed*.008,.45)-Math.sin(d.pitch)*range*.82
  for(let t=1;t<=4;t++){
   const k=t/4,x=d.x-forward.x*range*k,z=d.z-forward.z*range*k
   const ground=atlas.surface(x,z,d.y)
   cam.position.y=Math.max(cam.position.y,pos.y+1+(ground-pos.y+.12)/k)
  }
  target.copy(pos).addScaledVector(forward,10)
  target.y+=.38+clamp(atlas.surface(d.x+forward.x*10,d.z+forward.z*10,d.y)-pos.y,-2,2)*.8
 }
 cam.lookAt(target);net.draw(dt,cam.position,view.low)
 traffic.distant.draw(traffic.cars,cam,view.low)
 view.draw(pos,time,d.x,d.z,ride?.vehicle??(parked?undefined:car),walk||camera===1||orbit?0:speed)
 net.labels(cam)
 if(view.flash>.1&&time-lastThunder>5){lastThunder=time;sound.thunder()}
}
let publishAt=0
function frame(now:number){
 if(document.hidden){requestAnimationFrame(frame);return}
 if(started)syncMic()
 el('mic').classList.toggle('speaking',sound.speaking)
 const dt=clamp((now-last)/1000,.001,.1);last=now
 if(!busy&&net.admitted&&!panel.classList.contains('atlas')){
  time+=dt;elapsed+=dt
  physics(dt)
  if(busy){requestAnimationFrame(frame);return}
  if(!fetching&&dist(anchor,d)>180){
   fetching=true;const x=d.x,z=d.z
   void land.archive.prepare(x,z,land.tiles,land.chunks)
   atlas.around(x,z,1100,true).then(()=>{if(dist(d,{x,z})<350)anchor={x,z}}).catch(()=>notify('Map connection lost')).finally(()=>fetching=false)
  }
  land.update(d.x,d.z,view.low,true)
  pedestrians.update(d.x,d.z,dt,view.wet,view.low)
  if(time>nextTraffic){traffic.populate(d);traffic.update(0,d,ride);nextTraffic=time+3}
  draw(dt);frames++
  if(now-sample>=1000){
    let wall=Infinity
    if(sound.context)for(const side of [-1,1])for(let r=4;r<Math.min(wall,40);r+=4){
     const x=d.x+side*r*Math.cos(d.a),z=d.z+side*r*Math.sin(d.a)
     if(atlas.blocked(x,z)||atlas.height(x,z)>d.y+3){wall=r;break}
    }
    sound.echo(wall)
   const fps=Math.round(frames*1000/(now-sample))
   if(document.visibilityState==='visible'){
    el('fps').textContent=fps+' FPS'
    if(time-lastTravel>1&&now-sample<1550)view.measure(fps)
   }
   sample=now;frames=0
  }
   if(time>=publishAt){net.publish(d);publishAt=time+.05}
   if(elapsed>.09){
   elapsed=0
   if(destination&&dist(d,destination)>300)destination=undefined
   hud(d,atlas,traffic.cars,net,placeName(),parked,destination)
   const prompt=ride?'Leave ride · E':parked&&dist(d,parked)<5?'Enter car · E':parked&&nearby()?'Ask for a lift · B':''
   el('action').hidden=!prompt;el('action').textContent=prompt
   el('speedometer').hidden=d.mode==='walk'
    sound.update(d.rpm,input.gas>0&&!input.brake&&!input.slide,camera===1,!parked,Math.abs(d.speed),Math.abs(d.side),view.wet,d.power,d.boost,d.regen,d.damage)
  }
 }else if(!busy&&!net.admitted){holder.hidden=false;el('progress').textContent=net.queued?'World full · Queue position '+net.queued:'Connecting to Kerala…'}
 if(!busy&&net.admitted)holder.hidden=true
 requestAnimationFrame(frame)
}
async function main(){
 const resume=sessionStorage.getItem('gpuReturn')
 const saved=resume?JSON.parse(resume):undefined
 const retry=saved&&Date.now()-saved.time<60000
 view.renderer.onDeviceLost=()=>{
  if(retry){fail(Error('Graphics device disconnected. Reload to retry.'));return}
  sessionStorage.setItem('gpuReturn',JSON.stringify({...roadPoint,time:Date.now()}))
  location.reload()
 }
 net.connect()
 await Promise.all([atlas.load(),view.init(),land.ready,selectCar('gt'),...['sedan','bus','van','truck','suv','taxi'].flatMap(id=>[loadModel(id),loadModel(id+'-lod')])])
 await travel(retry&&saved.y?saved:start(),undefined,true)
 sessionStorage.removeItem('gpuReturn')
 sample=performance.now()
 requestAnimationFrame(frame)
}
main().catch(fail)
