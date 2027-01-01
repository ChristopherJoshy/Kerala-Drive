import {RearView} from './rearView'
import {StreetEffects,Cutscenes} from './streetEffects'
import {Haunting} from './haunting'
import {StreetPlay} from './streetPlay'
import {Carry} from './carry'
import {shoreCrossing} from './pedestrianContact'
import {WalkCamera} from './walkCamera'
import {CameraBoom,chaseFov,releaseOrbit} from './cameraBoom'
import {BodyDamage,crush} from './damage'
import {assist,mouseAxis,wheelAxis,wheelPedal,rimLock,TouchWheel,steerToward,displayWheel} from './steering'
import {openLeaderboard} from './leaderboard'
import './leaderboard.css'
import {alignShade} from './vehicleSurfaces'
import {dispatch,pursuitRange,pursuitSlots,type Pursuit} from './pursuit'
import {pursuitDisplay} from './pursuitDisplay'
import './pursuit.css'
import {Activities,siteById} from './activities'
import {practice} from './practice'
import {busService,PassengerTrip} from './excursions'
import {playerCars,selectedCar,vehicleScale,type PlayerCarId} from './vehicleCatalog'
import {lifeLocations,type LifeLocation,type LifePoint,type LifeProfile,type LifeRide} from './life'
import {Pedestrians,walkingPerson,walkPace,footContact,groundFeet} from './people'
import {contact,strike,walkingImpact} from './contact'
import './style.css'
import './street.css'
import './emotes.css'
import * as T from 'three/webgpu'
import {Atlas,dist,start,clamp,type Point} from './map'
import {WorldMap} from './worldMap'
import {Navigation} from './navigation'
import {TravelBook} from './discoveries'
import {Driver,step} from './drive'
import {traction,slipstream,wheelContact,wheelRoadContact} from './surface'
import {Traffic,model,playerModel,removeModel,setPose,wheels,type NPC} from './vehicles'
import {Sound} from './audio'
import {CarMusic} from './carMusic'
import {audioChannels} from './audioMix'
import './audioMixer.css'
import './menus.css'
import {Network,type Pin} from './network'
import {View} from './view'
import {el,hud,notify} from './hud'
import {Replay} from './replay'
import {chooseName} from './driverName'
import {worldClock} from './clock'
import {stage,readMap} from './downloads'
import {driveLead} from './driveStreaming'

const sound=new Sound()
addEventListener('pointerdown',()=>{sound.start();sound.cue('open')},{once:true})
let autoFullscreen=localStorage.autoFullscreen!=='off',fullscreenPending=false
async function startFullscreen(){
 if(!autoFullscreen||fullscreenPending||document.fullscreenElement||!document.fullscreenEnabled||document.hidden)return
 if(navigator.userActivation&&!navigator.userActivation.isActive)return
 fullscreenPending=true
 try{await document.documentElement.requestFullscreen()}
 catch{/* Embedded views and some mobile browsers deny fullscreen. */}
 finally{fullscreenPending=false}
}
document.addEventListener('submit',e=>{if(e.target===el('driverForm')&&!el('identity').hasAttribute('open'))startFullscreen()})
const profile=chooseName()
stage('Loading Kerala')
const atlas=new Atlas(readMap,true),d=new Driver(),view=new View()
const [land]=await Promise.all([
 view.loadWorld(atlas),atlas.load()
]).catch(e=>{
 stage(e instanceof Error?e.message:'Could not load the game')
 el('loading').classList.add('failed')
 const retry=document.createElement('button')
 retry.textContent='Retry';retry.onclick=()=>location.reload();el('progress').append(' ',retry)
 if(new URLSearchParams(location.search).get('renderer')!=='webgl'){
  const alternate=document.createElement('button')
  alternate.textContent='Use WebGL2'
  alternate.onclick=()=>{const url=new URL(location.href);url.searchParams.set('renderer','webgl');location.replace(url)}
  el('progress').append(' ',alternate)
 }
 throw e
})
const traffic=new Traffic(view.scene,land,sound),net=new Network(view.scene,land,sound,notify,await profile,traffic,d)
const rearView=new RearView()
const navigation=new Navigation(),book=new TravelBook()
const chart=new WorldMap(atlas,net,navigation,book)
let arrivedAt:Point={x:0,z:0}
net.onDriver=pin=>{if(!busy&&!panel.open)mapMenu(undefined,pin)}
const pedestrians=new Pedestrians(view.scene,land)
const playerWalk=walkingPerson(0),walker=playerWalk.body
const feet=footContact()
feet.visible=false;view.scene.add(feet)
walker.visible=false;view.scene.add(walker)
const footCamera=new WalkCamera()
let thirdPerson=true
const panel=el('panel') as HTMLDialogElement
const keys=new Set<string>()
let mouseSteer=localStorage.mouseSteer==='on',mouseTurn=0
let keyboard900=localStorage.keyboard900!=='off'
let wheelMode=localStorage.wheelMode==='on',assisted=localStorage.assisted==='on'
let pedalAxes=localStorage.pedalAxes==='on'
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)')
let tactile=localStorage.tactile!=='off',jolt=0,joltSide=0,joltAt=-1
let car:T.Group,owned:PlayerCarId|'bus'='sundown',camera=0,orbit=0,tilt=0,angle=0,locality='',namedAt={x:Infinity,z:Infinity}
let occupant:T.Object3D|undefined,hands:T.Object3D|undefined,shade:T.Object3D|undefined
let instruments:T.Object3D|undefined,shifter:T.Object3D|undefined
let busy=true,ride:NPC|undefined,parked:{x:number,z:number,a:number,y:number}|undefined
const music=new CarMusic(sound,net,()=>!busy&&net.ready&&net.admitted&&d.mode!=='walk'&&!trip&&!ride&&!parked&&!carry.riding,notify)
const carry=new Carry(view.scene,land,net,d,pedestrians,notify,()=>parked,()=>car,dog=>sound.startle(dog))
carry.onLanded=()=>{thirdPerson=true;blend=false}
const effects=new StreetEffects(view.scene),scenes=new Cutscenes(view.scene,sound,effects,reducedMotion)
const haunting=new Haunting(view.scene,land,net,d,sound,effects,reducedMotion)
const street=new StreetPlay(view.scene,land,net,pedestrians,traffic,haunting,playerWalk,sound,effects,d,view.camera,notify,
 ()=>!busy&&!panel.open&&!scenes.locked&&!haunting.watching&&net.admitted&&d.mode==='walk'&&!d.swimming&&(d.grounded||d.verticalSpeed>-4.8)&&!carry.active)
street.beforeEmote=()=>{resetControls();releaseMouse()}
street.afterEmote=()=>{if(!manualUnlock)captureMouse()}
street.onLook=(dx,dy)=>{d.a+=dx;tilt=clamp(tilt+dy,-1.27,1.29)}
function die(){
 if(scenes.locked)return
 document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(dialog=>dialog.close())
 resetControls();carry.detach()
 d.speed=d.side=0;acc=0;blend=false;ride=undefined;trip=undefined
 scenes.start('burst',d,()=>{street.restore();void travel(d,atlas.hospital(d.x,d.z))})
}
street.onDown=die
pedestrians.onBlood=p=>{effects.burst({...p,y:p.y+.91},'blood');sound.action('wound')}
pedestrians.memory.open(net.username)
carry.onAction=action=>{
 if(action==='grab'){keys.clear();scenes.start('grab',d)}
 else sound.action(action)
}
pedestrians.onHit=()=>traffic.onConfrontation('hit')
pedestrians.onRoadKill=(seed,x,y,z)=>net.roadHit(seed,x,y,z)
let destination:(Point&{name:string})|undefined
let lastTravel=0,trip:PassengerTrip|undefined,arrivalSent=0
const jobs=new Activities(net,d,show,mapMenu,()=>{
 tilt=0;thirdPerson=false
 practice(view.scene,view.camera,sound,show)
})
let pendingLife:[LifeProfile,string?,LifePoint?,LifeRide?,boolean?]|undefined
net.onLife=(profile,message,spawn,receipt,arrested)=>{
 pendingLife=[profile,message??pendingLife?.[1],spawn??pendingLife?.[2],receipt??pendingLife?.[3],arrested||pendingLife?.[4]]
}
let entry:{x:number,z:number,level:number,power:number,age:number}|undefined
let roadPoint={x:0,z:0,a:0,y:0},anchor={x:Infinity,z:Infinity},fetching=false
let streamAhead={x:Infinity,z:Infinity},streamAgain=0
let last=performance.now(),frames=0,sample=0,elapsed=0,acc=0,time=0,nextTraffic=0
let nextHit=0,lastThunder=-10,nearMissAt=-10
traffic.onConfrontation=kind=>{
 if(!sound.speaking)sound.chatter.react(kind)
 if(kind==='warning')notify('Watch it! The driver noticed that.')
 if(kind==='chase')notify('Angry driver behind you · Lose them or keep moving')
 if(kind==='escape')notify('The driver gave up')
 if(kind==='flee')notify('Hit and run · The driver is taking off')
 if(kind==='swing')notify('Step back!')
 if(kind==='hit'&&!scenes.locked&&d.mode==='walk'&&time>=nextHit){
  nextHit=time+.52
  d.speed=0
  street.perform('flinch');sound.action('hit');net.send({type:'combat',action:'hurt'})
  effects.burst({x:d.x,y:d.y+1.3,z:d.z},'hit')
 }
}
let patrol:Pursuit|undefined,nextPatrolSample=0
const patrolUnits:Pursuit[]=[],cruisers:T.Group[]=[],nextDispatch=[0,0,0]
const ground=(x:number,z:number,y:number)=>atlas.surface(x,z,y)
function updatePolice(dt:number){
 const brief=net.life?.wanted?net.life.pursuit:undefined
 land.roadblock.update(view.scene,land.origin,atlas,d,time,!!brief&&brief.tier>=2&&brief.escapeAt===undefined)
 if(!brief){
  if(patrolUnits.length){
   patrolUnits.length=0;nextDispatch.fill(0)
   for(const cruiser of cruisers)cruiser.visible=false
   sound.siren(0)
  }
  patrol=undefined
  pursuitDisplay(undefined,0,0,0)
  return
 }
 const searching=brief.escapeAt!==undefined
 const sendSample=time>=nextPatrolSample
 if(sendSample)nextPatrolSample=time+.18
 if(!searching)for(let slot=patrolUnits.length;slot<brief.tier;slot++){
  if(time<nextDispatch[slot])break
  nextDispatch[slot]=time+1.5
  const newUnit=dispatch(atlas,d,slot,patrolUnits)
  if(!newUnit)break
  patrolUnits.push(newUnit)
  if(!cruisers[slot]){
   cruisers[slot]=model('police',slot)!
   view.scene.add(cruisers[slot])
  }
 }
 let nearest=Infinity,detained=0
 for(const unit of patrolUnits){
  const cruiser=cruisers[unit.slot]
  unit.advance(d,dt,ground,land.blocked,patrolUnits,searching)
  const distance=pursuitRange(unit,d)
  if(d.mode!=='walk'&&distance<10&&Math.abs(unit.y-d.y)<2.9){
   const hit=strike(d,unit)
   if(hit>3&&time>nextHit){sound.impact(hit);nextHit=time+.35}
  }
  if(distance<nearest){nearest=distance;patrol=unit}
  detained=Math.max(detained,unit.stopped)
  cruiser.visible=distance<165
  if(cruiser.visible){
   setPose(cruiser,unit,land)
   wheels(cruiser,unit.steer,unit.spin,unit.velocity<3)
  }
  if(sendSample)net.send({type:'life',action:'police-sample',target:pursuitSlots[unit.slot],x:unit.x,y:unit.y,z:unit.z})
 }
 if(sendSample)sound.siren(nearest<150?Math.min(1,24/Math.max(1,nearest)):0)
 pursuitDisplay(brief,patrolUnits.length,detained,worldClock.now())
}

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
  if(typeof model!=='string'||!selectedCar(model)||typeof data!=='string'||data.length>60500)throw Error('Invalid replay')
  id=selectedCar(model)!.id
  replay.restore(Uint8Array.from(atob(data),c=>c.charCodeAt(0)))
 }
 if(id==='bus')return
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
const holder=el('loading'),transferStatus=el('transferStatus')
function transfer(label=''){
 transferStatus.hidden=!label
 if(label!==transferStatus.textContent)transferStatus.textContent=label
}
const forward=new T.Vector3(),pos=new T.Vector3(),target=new T.Vector3()
const boom=new CameraBoom()
const bodyDamage=new BodyDamage()
let lookUntil=0
const temp=new T.Vector3()
function waitScreen(msg:string){busy=true;net.ready=false;keys.clear();holder.hidden=false;stage(msg);sound.chatter.stop();sound.cue('open')}
function resetCamera(viewOnly=false){
 if(!viewOnly){releaseWheel();rimTurn=wheelTurn=0;steer.style.transform=''}
 if(d.mode!=='walk')releaseMouse()
 boom.reset();footCamera.reset()
 jolt=0
 blend=false;acc=0
 orbit=tilt=0;angle=d.a
}
let serviceKey:string|undefined
async function selectCar(id:PlayerCarId|'bus',service?:ReturnType<typeof busService>){
 const privateBus=service?.operator==='private'
 const selected=id==='bus'?model('bus',privateBus?2:0,!privateBus,siteById(service?.destination)?.name)!:await playerModel(id,view.low)
 carry.detach()
 serviceKey=service?.key
 d.power=selectedCar(id)?.power??'petrol'
 if(d.power==='electric')d.manual=false
 bodyDamage.attach(selected,view.low)
 if(car){rearView.set();removeModel(car)}
 owned=id;car=selected;view.scene.add(car)
 occupant=car.getObjectByName('occupant')
 hands=car.getObjectByName('cockpit_hands')
 instruments=car.getObjectByName('instrument_cluster')
 shifter=car.getObjectByName('cockpit_shifter')
 shade=car.getObjectByName('contactShade')
 d.tyreRadius=car.userData.tyreRadius
 parked=undefined;ride=undefined
 d.mode=id;d.place(d.x,d.z,d.a);camera=0;resetCamera()
 if(id!=='bus')bodyDamage.apply(net.life?.market?.dents?.[id])
 d.damage=bodyDamage.severity
 pedals()
}
async function applyLife([profile,message,spawn,receipt,arrested]:NonNullable<typeof pendingLife>){
 if(arrested&&spawn&&!scenes.locked){
  panel.close();keys.clear();carry.detach();updatePolice(0)
  d.speed=d.side=0;blend=false
  scenes.start('arrest',d,()=>{void applyLife([net.life??profile,message,spawn,receipt]).catch(fail)})
  return
 }
 if(message)notify(message)
 if(!profile.wanted)updatePolice(0)
 if(receipt){
  const c=traffic.cars.find(c=>c.uid===receipt.id)
  if(c&&parked){ride=c;c.wait=0;d.mode=c.id;camera=0;resetCamera()}
 }
 const oldTrip=trip
 const ticket=profile.ticket
 if(ticket&&ticket.departedAt!==trip?.ticket.departedAt){
  trip=new PassengerTrip(ticket);arrivalSent=0
 }else if(!ticket)trip=undefined
 const service=busService(profile),next=service?'bus':profile.vehicle
 if(next!==owned||serviceKey!==service?.key){
  stopRecording();stopGhost()
  await selectCar(next,service)
  if(trip)camera=1
 }
 if(owned!=='bus'&&profile.market){
  bodyDamage.apply(profile.market.dents?.[owned])
  d.damage=bodyDamage.severity
 }
 const goal=siteById(profile.mission?.to??ticket?.to)
 const pickup=trip?.position(worldClock.now())
 if(spawn){
  if(!(profile.mission||profile.tea)||dist(d,spawn)>70)await travel(spawn)
  if(profile.tea&&d.mode!=='walk')exit()
 }else if(pickup&&dist(pickup,d)>300){
  await travel(pickup)
  camera=1
 }
 // Travel clears ordinary pins. Reattach mission guidance afterwards.
 if(goal){destination=goal;navigation.set(d)}
 else if(oldTrip||destination&&'id' in destination)destination=undefined
 jobs.receive(profile,message)

}
function placeName(){
 if(dist(namedAt,d)>90){
  namedAt={x:d.x,z:d.z}
  const t=atlas.locality(d.x,d.z)
  locality=t?t[2]:atlas.district(d.x,d.z)??'Kerala'
 }
 return locality
}
async function travel(point:Point,hospital?:[number,number,string],initial=false,name?:string,resume=false):Promise<void>{
 if(!car||busy&&!initial||scenes.locked||carry.restrained&&!hospital)return
 carry.detach()
 net.resetTravel()
 stopRecording();stopGhost()
 panel.close()
 const {x,z}=hospital?{x:hospital[0],z:hospital[1]}:point
 const local=!initial&&dist(anchor,{x,z})<175&&land.tiles.size>0
 busy=true;net.ready=false;keys.clear()
 sound.chatter.stop()
 if(initial)stage('Loading local roads')
 else if(!local)transfer(hospital?'Recovering at '+hospital[2]:name??atlas.district(x,z)??'Travelling')
 try{
  if(!local)await atlas.around(x,z,1240)
  const spawn=atlas.nearest(x,z,initial&&!resume)
  if(!spawn){
   if(initial&&resume)return travel(start(),undefined,true)
   if(initial)throw Error('Starting road unavailable')
   await atlas.around(d.x,d.z,1240)
   busy=false;net.ready=true;holder.hidden=true;transfer()
   if(hospital)recover()
   notify('No nearby public road · Choose another pin')
   return
  }
  if(initial&&!resume&&Math.cos(spawn.a)>0){
   const cross=spawn.shift*2
   spawn.x+=Math.cos(spawn.a)*cross;spawn.z+=Math.sin(spawn.a)*cross;spawn.a+=Math.PI
  }
  destination=name?{...point,name}:undefined
  navigation.set(d)
  arrivedAt={x:spawn.x,z:spawn.z}
  ride=undefined;parked=undefined;entry=undefined
  if(!local)traffic.clear()
  d.mode=owned;d.place(spawn.x,spawn.z,spawn.a);d.y=spawn.y
  roadPoint={...spawn};camera=0
  if(hospital){
   parked={...spawn};d.mode='walk';d.x+=Math.cos(d.a)*2;d.z+=Math.sin(d.a)*2
   setPose(car,parked,land)
  }
  resetCamera()
  if(!local){
   if(initial||dist(anchor,d)>1350)land.reset(d.x,d.z)
   stage('Streaming terrain')
   await land.archive.start(d.x,d.z,land.tiles,land.chunks)
   stage('Building the route')
   anchor={x:d.x,z:d.z}
   await land.buildRoute(d.x,d.z,view.low)
   traffic.populate(d,true)
   pedestrians.reset()
  }
  traffic.update(0,d)
  pedestrians.update(d.x,d.z,0)
  nextTraffic=time+3
  // A district change can introduce new building, terrain and reflection
  // pipelines. Submit the destination before resuming the driving clock,
  // so a first-use upload cannot become a large physics catch-up step.
  if(!local){
   if(initial)stage('Preparing lighting')
   renderAt=worldClock.renderTime()
   // Set camera, weather and LOD before compiling. Drawing the scene here
   // would synchronously link its shaders before compileAsync can batch them.
   draw(.016,displayPose(),initial)
   if(initial){
    rearView.set(car)
    await view.prepareDrive(pedestrians.shaderSamples,traffic.shaderSamples,rearView)
    rearView.set(car,false)
    view.render()
   }
   await new Promise(requestAnimationFrame)
  }
  if(hospital)notify('Respawned · '+hospital[2]+' · Car recovered nearby')
  lastTravel=time
  transfer()
  sound.cue('ready')
  sample=last=performance.now();frames=acc=0;busy=false;net.ready=true;holder.hidden=true
 }catch(e){fail(e)}
}
function fail(e:unknown){
 transfer();console.error(e);waitScreen(e instanceof Error?e.message:'Could not load this drive')
 holder.classList.add('failed')
 const retry=document.createElement('button');retry.textContent='Reload';retry.onclick=()=>location.reload();el('progress').append(' ',retry)
}
function cycleCamera(){
 if(d.mode==='walk'){thirdPerson=!thirdPerson;return}
 if(ride)return
 camera=(camera+1)%4;resetCamera(true)
 notify(['Chase','Cockpit','Bonnet','Wide chase'][camera])
}
function recover(){
 if(trip||carry.restrained||scenes.locked)return
 carry.detach()
 net.resetTravel()
 ride=undefined;parked=undefined
 d.mode=owned;d.place(roadPoint.x,roadPoint.z,roadPoint.a);d.y=roadPoint.y;entry=undefined;resetCamera();notify('Back on the road')
}
function exit(){
 if(scenes.locked)return
 if(carry.lifting||carry.riding){notify('Release first · U');return}
 if(trip){jobs.send({action:'alight'});return}
 stopRecording()
 if(entry||d.mode==='walk'&&!d.grounded)return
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
 if(d.mode==='walk'&&matchMedia('(pointer:fine)').matches)captureMouse()
}
function nearby(){return traffic.cars.filter(c=>dist(c,d)<28&&Math.abs((c.y??d.y)-d.y)<2.8).sort((a,b)=>dist(a,d)-dist(b,d))[0]}
function offer(){
 if(entry||trip)return
 if(carry.active){notify('Release first · U');return}
 const c=nearby()
 if(!c||d.mode!=='walk'){notify('Stand near a driver on foot');return}
 c.wait=25
 if(c.remote)net.send({type:'hail',ride:c.uid})
 const price=c.id==='bus'?15:c.id==='taxi'?40:c.id==='auto'?25:0
 show('<h2>'+c.label+'</h2><p>നമസ്കാരം! കൂടെ വരുന്നോ?</p><p id="trip"></p><p>Wallet · ₹'+(net.life?.balance??0)+' game credits</p><button id="board">Ride along · '+(price?'₹'+price:'Free')+'</button>')
 el('trip').textContent='Heading along '+(c.track[3]||'this local road')+'. Would you like a lift?'
 el('board').onclick=()=>{
  if(!c.uid||!traffic.cars.includes(c)||dist(c,d)>30){panel.close();notify('Ride unavailable');return}
  jobs.send({action:'hail',target:c.uid})

 }
}
function show(html:string){resetControls();panel.classList.remove('settings');el('content').innerHTML=html;if(!panel.open)panel.showModal();panel.scrollTop=0}
function mapMenu(initial?:LifeLocation,driver?:Pin){
 resetControls()
 panel.addEventListener('close',()=>{
  sample=last=performance.now();frames=acc=0
 },{once:true})
 panel.classList.remove('settings')
 chart.open(panel,d,(p,name)=>void travel(p,undefined,false,name),p=>{
  destination=p
  const road=atlas.road(d.x,d.z,d.y).s
  navigation.set(d,p,road?!!(road.road[2]&4):undefined)
 },site=>jobs.open(site),initial,driver)
}
function jobsDealer(){
 return lifeLocations.filter(l=>l.kind==='dealer').sort((a,b)=>dist(a,d)-dist(b,d))[0]
}
function menuTile(id:string,glyph:string,label:string,key=''){
 return '<button id="'+id+'"><svg aria-hidden="true"><use href="#'+glyph+'"/></svg><span>'+label+'</span>'+(key?'<kbd>'+key+'</kbd>':'')+'</button>'
}
function menu(){
 sound.cue('open')
 const sections=[['Drive','wheel'],['Garage','car'],['Controls','cog'],['Graphics','screen'],['Audio','sound'],['Credits','info']]
 show(`<div class="deck">
 <div class="brand">KERALA<span>DRIVE</span><small>₹${(net.life?.balance??0).toLocaleString('en-IN')}</small></div>
 <div role="tablist" aria-label="Drive menu">${sections.map(([title,icon],i)=>`<button role="tab" id="tab${i}" aria-controls="section${i}" aria-label="${title}"><svg aria-hidden="true"><use href="#${icon}"/></svg><span>${title}</span></button>`).join('')}</div>
 <section class="roam"><div class="roam-title"><div><h2>Free roam</h2><p id="yourPlace"></p></div><button id="rename" title="Change username"></button></div>
 <div class="destinations">
 ${menuTile('district','atlas','World map','M')}
 ${menuTile('jobmenu','bag','Jobs','J')}
 ${menuTile('jobmap','car','Dealer & meet')}
 </div>
 <div class="drive-tools">
 ${menuTile('walk','walkicon',parked?ride?'Leave ride':'Enter car':'Walk','E')}
 ${menuTile('talk','voiceGlyph','Ask for a lift','B')}
 ${menuTile('leaderboard','trophy','Leaderboards')}
 ${menuTile('recover','restore','Recover','F')}
 </div></section>
 <section><h2>Garage</h2><div class="grid">${playerCars.filter(c=>net.life?.owned.includes(c.id)).map(({id,name})=>`<button data-car="${id}" aria-pressed="${id===owned}">${name}</button>`).join('')}</div>
 <label>Powertrain<select id="power">${(['petrol','turbo','electric'] as const).map((v,i)=>`<option value="${v}" ${v===d.power?'selected':''}>${['Petrol','Turbo','Electric · one pedal'][i]}</option>`).join('')}</select></label>
 <h4>Ghost drive · 3 min</h4>
 <div class="grid"><button id="record">${recording?'Save recording':'Record drive'}</button><button id="replay">${ghost?'Stop ghost':'Play last ghost'}</button></div>
 </section><section><h2>Controls</h2>
 ${matchMedia('(pointer:coarse)').matches?'<button id="tilt">'+(tiltSteering?'Disable tilt steering':'Enable tilt steering')+'</button>':''}
 <label>Manual gearbox · Q / Z<input type="checkbox" id="manual" ${d.manual?'checked':''}></label>
 <label>Mouse steering · drag to look<input type="checkbox" id="mouseSteer" ${mouseSteer?'checked':''}></label>
 <label>900° keyboard steering · A / D or ← / →<input type="checkbox" id="keyboard900" ${keyboard900?'checked':''}></label>
 <p>450° each way. Switch off for a shorter 180° turn each way. Touch and USB wheels keep the full range.</p>
 <label>USB wheel · Gamepad axis 1<input type="checkbox" id="wheelMode" ${wheelMode?'checked':''}></label>
 <label>Gas / brake · axes 2 / 3, rest +1<input type="checkbox" id="pedalAxes" ${pedalAxes?'checked':''} ${wheelMode?'':'disabled'}></label>
 <label>Auto fullscreen<input type="checkbox" id="autoFullscreen" ${autoFullscreen?'checked':''}></label>
 <label>Gentle steering &amp; throttle<input type="checkbox" id="assisted" ${assisted?'checked':''}></label>
 <label>Player duels<input type="checkbox" id="duels" ${localStorage.duels!=='off'?'checked':''}></label>
 <label>Kidnapping & pranks · 45 s max<input type="checkbox" id="chaos" ${localStorage.chaos!=='off'?'checked':''}></label>
 <p>When both players enable this, the first grab wins. Pull the highlighted knots to escape. Switch off to leave.</p>
 <label>Road vibration &amp; camera feedback<input type="checkbox" id="tactile" ${tactile?'checked':''}></label>
 ${[['Drive','WASD / ↑ ← ↓ →'],['Brake / reverse','S'],['Jump / handbrake','Space'],['Boost / sprint','Shift'],['Camera','C'],['Look around','Drag'],['Wave / popper','N / P'],['Take / return snacks','K'],['Emotes','H'],['Punch','Left click / L'],['Pistol','1 or I'],['Aim / fire','Right / left click'],['Fire / reload','L / R'],['Enter / exit','E'],['Lift / release','G / U'],['Aim & throw','Hold Y'],['Tie to car / scenery','T / O'],['Dark magic · tied NPC','X'],['Ask for a lift / carry','B'],['Jobs / interact','J / X'],['Map / recover','M / F'],['Horn / music','H / R'],['Shift up / down','Q / Z'],['Microphone','V'],['Unlock mouse','Backquote'],['Controls','/']].map(([label,key])=>`<div class="binding">${label}<kbd>${key}</kbd></div>`).join('')}
 </section><section><h2>Graphics</h2>
 <label>Quality<select id="quality">${['Auto','Fast','Native','FSR 1'].map(v=>`<option ${v===view.mode?'selected':''}>${v}</option>`).join('')}</select></label>
 <label>Bloom &amp; colour<input type="checkbox" id="cinematic" ${view.cinematic?'checked':''}></label>
 <label>Motion blur<input type="checkbox" id="motion" ${view.motion?'checked':''}></label>
 <p id="qualityNote"></p>
 </section><section><h2>Audio</h2>
 <button id="voice"></button>
 <fieldset class="audio-mixer car-music"><legend>Car radio · R</legend>
 <span id="trackName" role="status"></span>
 <input id="tracks" type="file" multiple accept="audio/*" aria-label="Add your music">
 <select id="playlist" aria-label="Play from queue" hidden></select>
 <div class="grid"><button id="musicPlay"></button><button id="musicNext">Next</button><button id="musicClear">Clear</button></div>
 <label>Share within 1.5 km<input id="shareMusic" type="checkbox"></label>
 <small>Files stay on this device. Share only audio you have permission to broadcast.</small>
 </fieldset>
 <label>Mute game audio<input type="checkbox" id="muteMix" ${sound.mixer.silent?'checked':''}></label>
 <label>NPC voices<input type="checkbox" id="chatter" ${sound.chatter.active?'checked':''}></label>
 <label>NPC captions · മലയാളം + English<input type="checkbox" id="npcCaptions" ${sound.chatter.captions?'checked':''}></label>
 <fieldset class="audio-mixer"><legend>Volume</legend>
 ${audioChannels.map(([channel,label])=>`<div class="audio-mixer-row"><label for="mix-${channel}">${label}</label>
 <input type="range" id="mix-${channel}" min="0" max="200" value="${sound.mixer.level(channel)}" aria-valuetext="${sound.mixer.level(channel)}%">
 <output id="mix-value-${channel}" for="mix-${channel}">${sound.mixer.level(channel)}%</output></div>`).join('')}
 </fieldset>
 <h4>Voice & music · 1.5 km</h4>
 <div class="grid" id="listeners"></div>
 <h4>Text · 25 m</h4>
 <input id="chat" placeholder="Message nearby drivers" maxlength="90" aria-label="Nearby text chat">
 </section><section><h2>Credits</h2><p>Built by <a href="https://github.com/christopherjoshy" target="_blank" rel="noopener noreferrer">Christopher Joshy</a> · SJCET</p><p>© <a target="_blank" href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · Google Open Buildings · Microsoft · ESA WorldCover · Meta and WRI · OpenAerialMap · Copernicus WorldDEM-30 · AWS Terrain Tiles · Wikimedia Commons · Poly Haven</p><p>3D models by <a href="https://3dcity.live" target="_blank">Michael van Bonn, 3dcity.live</a>, Kenney, vicent091036, vegzavr and Ddiaz Design.</p><a target="_blank" href="/credits.txt">Full credits and changes ↗</a></section>
 </div>`)
 panel.classList.add('settings')
 el('yourPlace').textContent=placeName()+'   ·   '+view.condition
 const tabs=[...panel.querySelectorAll<HTMLButtonElement>('[role=tab]')]
 const pages=[...panel.querySelectorAll('section')]
 function switchTo(index:number){
  tabs.forEach((tab,i)=>{
   tab.tabIndex=index===i?0:-1
   tab.setAttribute('aria-selected',String(i===index))
   pages[i].hidden=i!==index
  })
  if(index===4)net.send({type:'listeners'})
  tabs[index].focus()
  pages[index].scrollTop=0
 }
 tabs.forEach((tab,i)=>{
  pages[i].id='section'+i;pages[i].setAttribute('role','tabpanel');pages[i].setAttribute('aria-labelledby',tab.id)
  tab.onclick=()=>switchTo(i)
  tab.onkeydown=e=>{
   const next=({ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:tabs.length-1} as Record<string,number>)[e.key]
   if(next!==undefined){e.preventDefault();switchTo((next+tabs.length)%tabs.length);sound.cue('select')}
  }
 })
 switchTo(0)
 el('duels').onchange=e=>{
  localStorage.duels=(e.target as HTMLInputElement).checked?'on':'off'
  net.send({type:'combat',action:'duels',data:localStorage.duels})
 }
 el('chaos').onchange=e=>{
  localStorage.chaos=(e.target as HTMLInputElement).checked?'on':'off'
  net.send({type:'carry',action:'chaos',data:localStorage.chaos})
 }
 el('muteMix').onchange=e=>{sound.muteMix((e.target as HTMLInputElement).checked)}
 for(const [channel] of audioChannels){
  const input=el('mix-'+channel) as HTMLInputElement
  const percent=el('mix-value-'+channel)
  input.oninput=()=>{
   sound.setMixLevel(channel,input.valueAsNumber)
   percent.textContent=sound.mixer.level(channel)+'%'
   input.setAttribute('aria-valuetext',percent.textContent)
  }
 }
 el('jobmenu').onclick=()=>jobs.open()
 el('leaderboard').onclick=()=>openLeaderboard(net,show,menu)
 el('jobmap').onclick=()=>jobs.meet(jobsDealer())
 const chatter=el('chatter') as HTMLInputElement
 chatter.onchange=()=>{sound.chatter.active=chatter.checked}
 el('npcCaptions').onchange=e=>{sound.chatter.captions=(e.target as HTMLInputElement).checked}
 el('district').onclick=()=>mapMenu()
 const rename=el('rename')
 rename.textContent=net.username
 rename.onclick=async()=>{
  const name=await chooseName(net.username)
  if(name!==net.username)net.rename(name)
  rename.textContent=net.username
 }
 el('recover').onclick=()=>{panel.close();recover()}
 el('walk').onclick=()=>{panel.close();exit()}
 el('talk').onclick=()=>{panel.close();offer()}
 const effects=['cinematic','motion'] as const
 const updateEffects=()=>{
  for(const k of effects)(el(k) as HTMLInputElement).disabled=view.low
  el('qualityNote').textContent=(view.low?'': '4× MSAA · ')+(view.mode==='Native'?'Native resolution':'Adaptive resolution')

 }
 updateEffects()
 el('quality').onchange=e=>{view.quality((e.target as HTMLSelectElement).value);updateEffects()}
 for(const key of effects)el(key).onchange=()=>{
  view[key]=(el(key) as HTMLInputElement).checked
  localStorage.setItem(key,view[key]?'on':'off')
  view.quality(view.mode)
 }
 el('record').onclick=()=>{
  if(parked||owned==='bus'){notify('Enter your car first');return}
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
   const manual=el('manual') as HTMLInputElement
   manual.disabled=d.power==='electric';manual.checked=d.manual;pedals()
  }
 }
 ;(el('manual') as HTMLInputElement).disabled=d.power==='electric'
 el('manual').onchange=()=>{d.manual=!d.manual;pedals()}
 el('keyboard900').onchange=()=>{keyboard900=!keyboard900;localStorage.keyboard900=keyboard900?'on':'off'}
 el('mouseSteer').onchange=()=>{mouseSteer=!mouseSteer;mouseTurn=0;localStorage.mouseSteer=mouseSteer?'on':'off'}
 const pedalsInput=el('pedalAxes') as HTMLInputElement
 el('wheelMode').onchange=()=>{wheelMode=!wheelMode;pedalsInput.disabled=!wheelMode;localStorage.wheelMode=wheelMode?'on':'off'}
 pedalsInput.onchange=()=>{pedalAxes=pedalsInput.checked;localStorage.pedalAxes=pedalAxes?'on':'off'}
 el('autoFullscreen').onchange=()=>{autoFullscreen=!autoFullscreen;localStorage.autoFullscreen=autoFullscreen?'on':'off';if(autoFullscreen)void startFullscreen()}
 el('assisted').onchange=()=>{assisted=!assisted;localStorage.assisted=assisted?'on':'off'}
 el('tactile').onchange=()=>{tactile=!tactile;localStorage.tactile=tactile?'on':'off';jolt=0}
 el('chat').onkeydown=e=>{if(e.key==='Enter'){const data=(e.target as HTMLInputElement).value.trim();if(data)net.send({type:'say',data});panel.close()}}
 music.bind()
 el('voice').onclick=toggleVoice
 micStatus()
 const roster=el('listeners')
 net.onListeners=ids=>{
  roster.replaceChildren()
  if(!ids.length)roster.textContent='No drivers in range'
  for(const id of ids){
   const b=document.createElement('button')
   b.dataset.mute=id;b.textContent=peerLabel(id)
   b.onclick=()=>{net.toggleMute(id);b.textContent=peerLabel(id)}
   roster.append(b)
  }
 }
 net.onListeners(net.peers.map(p=>p.id))
 document.querySelectorAll<HTMLElement>('[data-car]').forEach(b=>b.onclick=async()=>{
  if(parked){notify('Return to the driver’s seat first');panel.close();return}
  jobs.send({action:'equip',model:b.dataset.car})
 })
}
function peerLabel(id:string){return (net.muted.has(id)?'Unmute ':'Mute ')+net.name(id)}
let wantsMic=localStorage.getItem('mic')==='on',started=false
let mic:'off'|'pending'|'live'|'blocked'='off'
function micStatus(){
 const label=mic==='pending'?'Cancel microphone request':mic==='live'?'Mute microphone':mic==='blocked'?'Retry microphone':'Enable microphone'
 const button=el('mic')
 button.title=label+' · 1.5 km · V'
 button.setAttribute('aria-label',label)
 button.setAttribute('aria-pressed',String(mic==='live'))
 button.setAttribute('aria-busy',String(mic==='pending'))
 if(el('voice'))el('voice').textContent=label+' · 1.5 km'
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
  // Voice delivery is determined by the server's proximity grid. A delayed
  // traffic packet must never leave an otherwise live mic disconnected.
  if(net.ready&&net.admitted&&!busy)net.send({type:'voice',data})
 },unavailable).then(active=>{
  if(active){mic='live';micStatus();notify('Mic on · 1.5 km · V to mute')}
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
el('work').onclick=()=>jobs.open()
el('prompt').onclick=()=>jobs.interact()
el('leave').onclick=exit
function honk(){if(!parked&&!trip){sound.start();sound.horn(owned==='bus',0,0)}}
el('horn').onclick=honk
el('map').onclick=()=>mapMenu();el('camera').onclick=cycleCamera;el('menu').onclick=menu
el('close').onclick=()=>panel.close()
panel.addEventListener('close',()=>{if(!panel.open){panel.classList.remove('settings');net.onListeners=undefined;if(!manualUnlock)captureMouse()}})
panel.addEventListener('click',e=>{if((e.target as Element).closest('button'))sound.cue('select')})
el('action').onclick=()=>ride||parked&&dist(parked,d)<5?exit():offer()
const actions:Record<string,()=>void>={KeyJ:()=>jobs.open(),KeyX:()=>jobs.interact(),KeyH:honk,KeyM:mapMenu,KeyC:cycleCamera,Escape:menu,KeyE:exit,KeyB:offer,KeyF:recover,KeyV:toggleVoice,KeyQ:()=>{if(d.manual)d.gear=Math.min(6,d.gear+1)},KeyZ:()=>{if(d.manual)d.gear=Math.max(1,d.gear-1)}}
for(const key of ['KeyG','KeyT','KeyU','KeyO'])actions[key]=()=>carry.act(key)
actions.KeyX=()=>carry.active?carry.act('KeyX'):jobs.interact()
actions.KeyB=()=>d.mode==='walk'&&net.peers.some(p=>p.model==='walk'&&dist(p,d)<3)?carry.act('KeyB'):offer()
actions.KeyH=()=>d.mode==='walk'?street.emotes():honk()
actions.KeyY=()=>carry.beginThrow()
actions.KeyR=()=>{
 if(d.mode==='walk'){street.reload();return}
 if(music.loaded)music.toggle()
 else{menu();el('tab4').click()}
}
for(const key of ['N','P','K','I','L'])actions['Key'+key]=()=>street.act(key)
actions.Digit1=actions.KeyI
actions.Slash=()=>{releaseMouse();menu();el('tab2').click()}
actions.Backquote=()=>{if(document.pointerLockElement){manualUnlock=true;releaseMouse()}else captureMouse()}
function jump(){
 if(!ride&&!trip&&!entry&&!carry.active&&!net.life?.fishing)d.jump()
}
function pedals(){
 el('lower').hidden=el('higher').hidden=!d.manual||d.power==='electric'
}
el('lower').onclick=actions.KeyZ
el('higher').onclick=actions.KeyQ
const steer=el('steer')
const touchControls=matchMedia('(pointer:coarse), (max-width:880px)')
const touchWheel=new TouchWheel(),space=el('space')
let wheelPointer=-1,wheelX=0,wheelY=0,wheelRadius=1,wheelTurn=0,rimTurn=0,keyboardTurn=false
function releaseWheel(){
 wheelPointer=-1;touchWheel.value=0
}
function resetControls(){
 keys.clear();mouseTurn=rimTurn=wheelTurn=0;releaseWheel()
 steer.style.transform=''
 for(const button of document.querySelectorAll('[data-key].on'))button.classList.remove('on')
}
steer.onpointerdown=e=>{
 if(busy||scenes.locked||!net.admitted||wheelPointer!==-1)return
 startDrive()
 wheelPointer=e.pointerId;steer.setPointerCapture(wheelPointer)
 const r=steer.getBoundingClientRect()
 wheelX=r.left+r.width/2;wheelY=r.top+r.height/2;wheelRadius=steer.clientWidth*.46
 touchWheel.value=wheelTurn
 touchWheel.start((e.clientX-wheelX)/wheelRadius,(e.clientY-wheelY)/wheelRadius,d.mode==='walk')
}
steer.onpointermove=e=>{
 if(e.pointerId===wheelPointer)touchWheel.move((e.clientX-wheelX)/wheelRadius,(e.clientY-wheelY)/wheelRadius)
}
steer.onlostpointercapture=e=>{if(e.pointerId===wheelPointer)releaseWheel()}
const driveKeys=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight','Space','ShiftLeft','ShiftRight'])
// Only resume fullscreen on a gameplay gesture. Escape still releases the mouse.
const world=el('world')
let lockPending=false,manualUnlock=false
function captureMouse(){
 if(d.mode!=='walk'||document.pointerLockElement||lockPending||busy||document.querySelector('dialog[open]')||scenes.locked||carry.riding||!matchMedia('(pointer:fine)').matches)return
 // A browser can decline immediately after Escape. Drag look stays available.
 manualUnlock=false
 try{
  const request=world.requestPointerLock?.()
  if(request){lockPending=true;void request.catch(()=>{}).finally(()=>lockPending=false)}
 }catch{lockPending=false}
}
function releaseMouse(){
 if(document.pointerLockElement===world)document.exitPointerLock()
}
document.addEventListener('pointerlockchange',()=>{
 lockPending=false
 if(document.pointerLockElement!==world){carry.cancelThrow();street.focus(false)}
 else{lookPointer=-1;world.style.cursor=''}
})
// Changing fullscreen between a touch release and its synthesized click
// cancels the click on Android. Let HUD buttons run their action first.
addEventListener('pointerup',e=>{
 if(e.button!==0||busy||panel.open||!net.admitted)return
 if(e.target===world||e.target instanceof Element&&e.target.closest('#steer,[data-key]'))void startFullscreen()
})
addEventListener('click',e=>{
 if(e.button===0&&!busy&&!panel.open&&net.admitted&&e.isTrusted)void startFullscreen()
})
// Keep native editing, dialog navigation, links and the map's own zoom.
for(const event of ['contextmenu','auxclick','mousedown','dragstart','selectstart','wheel']){
 addEventListener(event,e=>{
  if((panel.open&&e.target!==el('chart'))||e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement)return
  if((event==='mousedown'||event==='auxclick')&&(e as MouseEvent).button===0)return
  e.preventDefault()
 },{passive:false})
}
addEventListener('keydown',e=>{
 const modified=e.ctrlKey||e.metaKey||e.altKey
 if(panel.open&&panel.classList.contains('atlas')&&!modified&&e.code==='KeyM'&&e.target!==el('search')){panel.close();return}
 if(document.querySelector('dialog[open]')||busy||scenes.locked||haunting.watching||!net.admitted)return
 if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement)return
 if(!modified&&(e.code==='Tab'||e.code==='Enter'))return
 if(e.code==='Escape'&&document.pointerLockElement===world)return
 e.preventDefault()
 if(modified||e.repeat)return
 if(e.code==='Escape'&&carry.aiming){carry.cancelThrow();return}
 if(e.code!=='Escape'&&(driveKeys.has(e.code)||actions[e.code])){
  if(!manualUnlock&&d.mode==='walk'&&(driveKeys.has(e.code)||['KeyI','KeyL','Digit1'].includes(e.code)))captureMouse()
  if(e.code!=='KeyE'&&e.code!=='KeyY')startFullscreen()
  if(e.code==='KeyY'&&matchMedia('(pointer:fine)').matches)captureMouse()
 }
 if(carry.restrained&&e.code!=='Escape'){carry.act(e.code);return}
 if(driveKeys.has(e.code)){
  if(e.code==='Space')jump()
  keys.add(e.code)
  if(!e.code.startsWith('Shift'))startDrive()
 }else if(actions[e.code]){sound.start();actions[e.code]()}
})
addEventListener('keyup',e=>{
 keys.delete(e.code)
 if(e.code==='KeyY'){
  if(panel.open||busy||scenes.locked||document.hidden)carry.cancelThrow()
  else carry.finishThrow()
 }
 if(e.code==='KeyE'&&!panel.open&&!busy&&net.admitted)startFullscreen()
})
addEventListener('blur',()=>{resetControls();carry.cancelThrow();street.focus(false)})
document.addEventListener('visibilitychange',()=>{
 resetControls();carry.cancelThrow();acc=frames=0;last=sample=performance.now()
 if(document.hidden)music.stop()
 sound.visibility(document.hidden)
 syncMic()
})
addEventListener('pagehide',()=>{sound.stopTalk();mic='off';micStatus()
 // Preserve active work for the server's two-minute reconnect window.
 if(!net.life?.mission&&!net.life?.tea&&!net.life?.ticket)net.send({type:'exit'})
 else net.ws?.close()})
for(const button of document.querySelectorAll<HTMLElement>('[data-key]')){
 const code=button.dataset.key!
 button.onpointerdown=e=>{
  if(e.button!==0||busy||scenes.locked||!net.admitted)return
  if(code==='Space')jump()
  button.setPointerCapture(e.pointerId);keys.add(code);button.classList.add('on');startDrive()
 }
 button.onlostpointercapture=()=>{keys.delete(code);button.classList.remove('on')}
}
let lookPointer=-1,lastX=0,lastY=0
world.onpointerenter=e=>{
 if(lookPointer===-1){lastX=e.clientX;lastY=e.clientY}
}
// Pointer events only report the first button down and last button up.
// Use mouse events for firing while the aim button is still held.
world.onmousedown=e=>{
 if(busy||panel.open||d.mode!=='walk'||scenes.locked||carry.active)return
 if(e.button===2){street.focus(true);captureMouse()}
 if(e.button===0&&(street.aiming||document.pointerLockElement===world)){street.act('L');captureMouse()}
}
world.onpointerdown=e=>{
 if(e.button!==0||lookPointer!==-1||busy||panel.open)return
 if(e.pointerType==='mouse'&&d.mode==='walk'){
  if(document.pointerLockElement===world||street.aiming)return
  captureMouse()
 }
 lookPointer=e.pointerId;lastX=e.clientX;lastY=e.clientY
 world.style.cursor='grabbing'
 world.setPointerCapture(lookPointer)
}
function walkLook(dx:number,dy:number,mouse:boolean){
 if(carry.aiming){
  const unit=mouse?800:Math.max(320,Math.min(innerWidth,innerHeight))
  carry.adjustAim(dx*5/unit,-dy*16/unit)
  return
 }
 const gain=(mouse?.0036:3.3/Math.max(375,Math.min(innerWidth,innerHeight)))*(street.focused?.55:1)
 d.a+=dx*gain
 if(blend)previousPose.a+=dx*gain
 tilt=clamp(tilt+dy*gain,-1.27,1.29)
}
document.addEventListener('mousemove',e=>{
 if(document.pointerLockElement===world&&d.mode==='walk'&&!busy&&!panel.open&&!scenes.locked&&!carry.riding)
  walkLook(e.movementX,e.movementY,true)
})
world.onpointermove=e=>{
 if(document.pointerLockElement===world)return
 const walk=d.mode==='walk',drag=e.pointerId===lookPointer
 if(!busy&&!panel.open&&!scenes.locked&&carry.aiming&&e.pointerType==='mouse'&&!drag){
  walkLook(e.movementX,e.movementY,true)
  return
 }
 if(mouseSteer&&!busy&&!panel.open&&!walk&&!drag&&e.pointerType==='mouse'){
  mouseTurn=mouseAxis(e.clientX,innerWidth)
  return
 }
 if(busy||panel.open||!drag||scenes.locked)return
 // Touch movementX/Y can both be zero. Keep the finger that began on
 // the world separate from pointers holding a pedal or steering wheel.
 const dx=e.clientX-lastX,dy=e.clientY-lastY
 lastX=e.clientX;lastY=e.clientY
 if(walk){
  walkLook(dx,dy,e.pointerType==='mouse')
 }else{
  const gain=e.pointerType==='touch'?3.8/Math.max(360,Math.min(innerWidth,innerHeight)):.006
  orbit+=dx*gain*(camera===1||camera===2?1:-1)
  tilt=clamp(tilt+dy*gain,-.45,.85)
 }
}
addEventListener('mouseup',e=>{if(e.button===2)street.focus(false)})
world.onpointerleave=()=>{mouseTurn=0}
world.onlostpointercapture=e=>{
 if(e.pointerId!==lookPointer)return
 lookPointer=-1
 world.style.cursor=''
 // Keep a short inspection drag visible even if down, move and up all
 // arrive before the next frame. Parked players can look around freely.
 lookUntil=performance.now()+950
}

addEventListener('deviceorientation',e=>{
 if(!tiltSteering||e.gamma===null||e.beta===null)return
 const angle=(screen.orientation?.angle??0)*Math.PI/180
 const reading=e.gamma*Math.cos(angle)+e.beta*Math.sin(angle)
 neutral??=reading
 tiltInput=clamp((reading-neutral)/29,-1,1)
})
function activePad(){
 const pads=navigator.getGamepads?.()
 return wheelMode?pads?.find(p=>p?.connected&&p.mapping!=='standard')??pads?.[0]:pads?.[0]
}
function roadFeedback(pool:number){
 const hit=d.roadHit
 sound.pothole(hit,d.hitSide,d.hitRear,camera===1,pool)
 if(!tactile)return
 jolt=hit*(d.hitRear?.78:1);joltAt=time;joltSide=d.hitSide
 const motor=activePad()?.vibrationActuator
 if(motor?.playEffect)void motor.playEffect('dual-rumble',{
  duration:Math.round(32+hit*64),weakMagnitude:hit*.63,strongMagnitude:hit*.91
 }).catch(()=>{})
 else if(hit>.28&&navigator.userActivation?.hasBeenActive)navigator.vibrate?.(Math.round(15+hit*34))
}
function controls(dt:number){
 if(panel.open||document.hidden){
  input.brake=input.gas=input.turn=0
  input.slide=input.boost=false
  return
 }
 const pad=activePad()
 const down=(a:string,b:string)=>Number(keys.has(a)||keys.has(b))
 const pedal=(index:number)=>Math.max(0,((pad?.buttons[index]?.value??0)-.04)/.96)
 input.brake=Math.max(down('KeyS','ArrowDown'),pedal(6))
 input.gas=Math.max(down('KeyW','ArrowUp'),pedal(7))
 if(wheelMode&&pedalAxes&&pad&&pad.mapping!=='standard'&&d.mode!=='walk'){
  input.gas=Math.max(input.gas,wheelPedal(pad.axes[1]))
  input.brake=Math.max(input.brake,wheelPedal(pad.axes[2]))
 }
 const walking=d.mode==='walk',held=wheelPointer!==-1
 const digital=down('KeyD','ArrowRight')-down('KeyA','ArrowLeft')
 const tiltAxis=tiltSteering&&Math.abs(tiltInput)>.065?tiltInput:0
 const analog=tiltAxis||wheelAxis(pad?.axes[0]??0,wheelMode?.014:.055)||(mouseSteer&&!walking?mouseTurn:0)
 const target=held?touchWheel.value:digital||analog
 const turn=walking||held||(!digital&&analog)?target:steerToward(wheelTurn,target,dt)
 if(held||digital||analog)keyboardTurn=!held&&!!digital
 const display=walking?turn:displayWheel(rimTurn,turn,dt,!keyboardTurn||keyboard900)
 if(display!==rimTurn&&touchControls.matches){
  steer.style.transform=display?'rotate('+display*(walking?90:rimLock*180/Math.PI)+'deg)':''
 }
 rimTurn=display
 input.turn=wheelTurn=turn
 if(assisted&&d.mode!=='walk'){
  const setting=assist(d.speed,d.steer,input.turn)
  input.turn=setting.turn;input.gas*=setting.throttle
 }
 if(carry.aiming){
  const turn=Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft'))
  const reach=Number(keys.has('ArrowUp'))-Number(keys.has('ArrowDown'))
  carry.adjustAim(turn*dt*2.4,reach*dt*5)
  if(turn)input.turn=0
  if(reach)input.gas=input.brake=0
 }
 input.slide=keys.has('Space')||!!pad?.buttons[0]?.pressed
 input.boost=keys.has('ShiftLeft')||keys.has('ShiftRight')
}
let renderAt=0
const previousPose={x:0,y:0,z:0,a:0,side:0,pitch:0,roll:0,compression:0,steer:0,spin:0,roadPitch:0,roadRoll:0,roadOffset:0}
const visualPose={...previousPose,mode:d.mode,speed:0,regen:0,gear:d.gear,power:d.power,wheelTravel:d.wheelTravel,swimming:false,grounded:true,weight:0,speedKmh:0,slipAngle:0,driftRatio:0,driftKind:d.driftKind,ebrakeTap:0,trailBrake:0,nitro:d.nitro,boosting:false,exitTurbo:0,airborne:false,airTime:0,landingImpact:0,nearMiss:0}
const poseKeys=Object.keys(previousPose) as (keyof typeof previousPose)[]
let blend=false
let drivingSurface:'asphalt'|'gravel'|'earth'|'grass'='asphalt',wheelWater=0,wheelBump=0,roadGrade=0
function physics(dt:number){
 if(scenes.locked||carry.follow()||haunting.watching&&!trip&&!ride){
  blend=false;acc=0
  traffic.update(dt,d,undefined,view.wet,net.peers,renderAt)
  return
 }
 if(trip){
  const now=worldClock.now(),pose=trip.position(now)
  d.x=pose.x;d.z=pose.z;d.y=atlas.surface(d.x,d.z,d.y)
  d.a+=Math.atan2(Math.sin(pose.a-d.a),Math.cos(pose.a-d.a))*(1-Math.exp(-dt*10))
  d.speed=pose.speed;d.spin+=dt*d.speed/.46
  d.pitch=Math.atan((atlas.surface(d.x+Math.sin(d.a)*3,d.z-Math.cos(d.a)*3,d.y)-d.y)/3)
  traffic.update(dt,d,undefined,view.wet,net.peers,renderAt)
  if(now>=trip.ticket.arrivesAt&&now-arrivalSent>1200){
   net.lifeAction({action:'ticket-arrive'});arrivalSent=now
  }
  return
 }
 if(ride&&!traffic.cars.includes(ride))exit()
 traffic.update(dt,d,ride,view.wet,net.peers,renderAt)
 if(ride){
  d.x=ride.x;d.z=ride.z;d.a=ride.a;d.y=ride.y??d.y;d.speed=ride.wait>0?0:ride.velocity
  return
 }
 controls(dt)
 if(d.mode==='walk'&&time>=nextHit&&!entry){
  for(const npc of traffic.cars){
   const hit=walkingImpact(d,npc,dt,land.blocked)
   if(!hit)continue
   nextHit=time+.55
   sound.impact(hit*.6);street.perform('flinch');net.send({type:'combat',action:'hurt'})
   effects.burst({x:d.x,y:d.y+.91,z:d.z},'hit')
   d.y=atlas.surface(d.x,d.z,d.y)
   d.speed=0
   break
  }
 }
 const draft=slipstream(d,traffic.cars)
 const modelWheelbase=Number(car?.userData.wheelbase)||(d.mode==='bus'?6.7:2.69)
 const modelTrack=Number(car?.userData.track)||(d.mode==='bus'?1.18:.81)
 acc+=dt
 while(acc>=step){
  acc-=step
  for(const key of poseKeys)previousPose[key]=d[key]
  blend=true
  if(!entry&&d.mode!=='walk'){
   const level=atlas.immersion(d.x,d.z,d.y)
   if(level!==undefined&&d.y<=level+.24){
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
  const x=d.x,z=d.z,a=d.a,y=d.y,walk=d.mode==='walk'
  const ground=edge>-(modelTrack+modelWheelbase*.55)?atlas.landuse(x,z):''
  const patch=walk?undefined:wheelContact(atlas,d,view.puddles,dirt,modelWheelbase,modelTrack,car.userData.frontAxle)
  const {pool,grade,bank,bump}=patch??{pool:0,grade:0,bank:0,bump:0}
  const surface=traction(off,dirt,ground,view.wet,pool)
  if(patch&&s&&Math.abs(edge)<modelTrack+modelWheelbase*.55){
   const tyres=wheelRoadContact(s,d,modelWheelbase,modelTrack,car.userData.frontAxle)
   const road=traction(false,!!(s.road[2]&2),'',view.wet,pool)
   const verge=traction(true,true,ground,view.wet,pool)
   patch.frontGrip=verge.grip+(road.grip-verge.grip)*tyres.front
   patch.rearGrip=verge.grip+(road.grip-verge.grip)*tyres.rear
   surface.grip=(patch.frontGrip+patch.rearGrip)*.5
   surface.drag=verge.drag+(road.drag-verge.drag)*(tyres.front+tyres.rear)*.5
  }
  drivingSurface=off?(ground==='f'||ground==='a'||ground==='i'||ground==='e'?'grass':'earth'):dirt?'gravel':'asphalt'
  wheelWater=pool;wheelBump=bump;roadGrade=grade
  d.move(input,surface.grip,grade,off,surface.drag,pool,draft,bank,bump,patch,dirt)
  if(d.roadHit>.075)roadFeedback(pool)
  if(recording&&recordStep++%10===0&&!replay.record(d,input)){stopRecording();notify('Three-minute drive saved')}
  const reversing=d.speed<0,sideHit=clamp(d.side/6,-1,1)
  let impact=0
  if(!walk)for(const npc of traffic.cars){
   const v=npc.velocity,dx=npc.slideX??0,dz=npc.slideZ??0
   const drivingSpeed=Math.hypot(d.speed,d.side)
   const hit=strike(d,npc)
   if(hit>5&&net.life?.pursuits&&!net.life.wanted&&time>nextHit&&npc.uid)net.lifeAction({action:'hit-run',target:npc.uid})
   if(hit>.6&&npc.uid&&time>nextHit){
    const collision=hit>2.4
    if(collision&&drivingSpeed>2.5&&drivingSpeed>=v-2.5&&!npc.reaction)traffic.onConfrontation('warning')
    const dv=npc.velocity-v
    if(npc.remote||collision)net.send({type:'impact',ride:npc.uid,speed:collision?hit:0,
     x:(npc.slideX??0)-dx+Math.sin(npc.a)*dv,z:(npc.slideZ??0)-dz-Math.cos(npc.a)*dv})
    if(npc.remote)npc.slideX=npc.slideZ=0
   }
   if(hit>0)traffic.ground(npc,0)
   impact=Math.max(impact,hit)
  }
  const obstacles=walk?traffic.cars:[]
  const postHit=walk?0:land.breakPosts(d)
  if(postHit){sound.snap(postHit);impact=Math.max(impact,postHit*.42)}
  if(!walk)impact=Math.max(impact,land.breakFixtures(d,time))
  const crossing=walk?shoreCrossing(atlas,d.x,d.z,d.y):undefined
  const blocked=crossing?land.crossingBank:land.blocked
  const stall=walk&&street.blocks(d.x,d.z,d.y)&&!street.blocks(x,z,y)
  if(stall||contact(d,walk,blocked,obstacles)&&!contact({x,z,a,y,mode:d.mode},walk,blocked,obstacles)){
   impact=Math.max(impact,Math.hypot(d.speed,d.side))
   const right=Math.cos(d.a),forward=Math.sin(d.a)
   let vx=forward*d.speed+right*d.side,vz=-right*d.speed+forward*d.side
   const slideX=!stall&&!contact({x:d.x,z,a,y:d.y,mode:d.mode},walk,blocked,obstacles)
   const slideZ=!stall&&!contact({x,z:d.z,a,y:d.y,mode:d.mode},walk,blocked,obstacles)
   if(slideX&&(!slideZ||Math.abs(d.x-x)>Math.abs(d.z-z))){d.z=z;vx*=walk?0:.97;vz*=walk?0:-.22}
   else if(slideZ){d.x=x;vx*=walk?0:-.22;vz*=walk?0:.97}
   else{
    // Glancing corner/angled-wall fallback: try deflecting along wall tangent
    // instead of stopping dead or wedging nose-first.
    let nudged=false
    if(!walk){
     const spd=Math.hypot(vx,vz)
     if(spd>1.5){
      const ux=vx/spd,uz=vz/spd
      for(const turn of [Math.PI/4,-Math.PI/4,Math.PI/2,-Math.PI/2]){
       const ca=Math.cos(turn),sa=Math.sin(turn)
       const tx=x+(ux*ca-uz*sa)*Math.max(.08,spd*step*.85)
       const tz=z+(ux*sa+uz*ca)*Math.max(.08,spd*step*.85)
       if(!contact({x:tx,z:tz,a,y:d.y,mode:d.mode},walk,blocked,obstacles)){
        d.x=tx;d.z=tz
        vx=(ux*ca-uz*sa)*spd*.88;vz=(ux*sa+uz*ca)*spd*.88
        nudged=true;break
       }
      }
     }
    }
    if(!nudged){d.x=x;d.z=z;vx*=walk?0:-.28;vz*=walk?0:-.28}
   }
   d.a=a
   if(!walk&&Math.hypot(vx,vz)>2.5){
    const slideHeading=Math.atan2(vx,-vz)
    const deflect=Math.atan2(Math.sin(slideHeading-a),Math.cos(slideHeading-a))
    if(Math.abs(deflect)<1.15)d.a=a+deflect*.12
   }
   d.speed=vx*Math.sin(d.a)-vz*Math.cos(d.a)
   d.side=vx*Math.cos(d.a)+vz*Math.sin(d.a)
   d.yaw*=walk?.42:.58
  }
  if(!walk&&time-nearMissAt>.95&&Math.hypot(d.speed,d.side)>14){
   for(const npc of traffic.cars){
    if(Math.abs((npc.y??d.y)-d.y)>2.4)continue
    const gap=dist(d,npc)
    if(gap>2.7&&gap<4.5){
     d.addNearMiss(clamp((4.5-gap)/1.8,.45,1))
     nearMissAt=time;break
    }
   }
  }
  if(walk){
   const water=atlas.immersion(d.x,d.z,d.y)
   const swim=water!==undefined&&(crossing?.swimming??!!atlas.waterArea(d.x,d.z))
   if(swim!==d.swimming){
    sound.splash(swim?.51:.27)
    if(swim)carry.detach()
   }
   d.swimming=swim
   const floor=(crossing?.y??(swim?water-1.56:atlas.surface(d.x,d.z,d.y)))+(swim?.045*Math.cos(time*4):0)
   const landed=d.walkFloor(floor,!!crossing)
   if(landed>=14){
    net.send({type:'combat',action:'fall'})
    die()
    return
   }
   if(landed>3.5)sound.action('land')
   if(landed>5)street.perform('flinch')
  }
  if(!walk&&time>nextHit&&impact>.6){
    nextHit=time+.3;sound.impact(impact)
    if(impact>4){
     const tip=(reversing?-1:1)*car.userData.length*.47
     effects.burst({x:d.x+Math.sin(d.a)*tip,y:d.y+.72,z:d.z-Math.cos(d.a)*tip},'spark')
    }
    if(impact>4&&owned!=='bus'&&!ride){
     const damage=crush(bodyDamage.zones,impact,sideHit,reversing,view.low)
     if(damage.some((n,i)=>n!==bodyDamage.zones[i])){
      bodyDamage.apply(damage)
      d.damage=bodyDamage.severity
      if(net.life?.market)net.lifeAction({action:'dent',revision:net.life.market.revision,model:owned,damage})
     }
    }
  }
 }
 if(d.mode!=='walk'){
  const hit=pedestrians.impact(d,dt)
  if(hit>2){
   sound.impact(hit*.3)
   if(net.life?.pursuits&&!net.life.wanted)net.lifeAction({action:'hit-run'})
  }
 }
 const hit=atlas.road(d.x,d.z,d.y)
 if(!entry&&!parked&&d.grounded&&hit.edge<-.7&&hit.s&&!(hit.s.road[2]&8))roadPoint={x:d.x,z:d.z,a:d.a,y:d.y}
}
function displayPose(){
 if(!blend||ride||entry||trip)return d
 const fraction=acc/step
 for(const key of poseKeys){
  let delta=d[key]-previousPose[key]
  if(key==='spin')delta=Math.atan2(Math.sin(delta),Math.cos(delta))
  visualPose[key]=previousPose[key]+fraction*delta
 }
 if(carry.aiming||street.aiming)visualPose.a=d.a
 visualPose.mode=d.mode;visualPose.speed=d.speed;visualPose.regen=d.regen;visualPose.swimming=d.swimming;visualPose.grounded=d.grounded
 visualPose.gear=d.gear;visualPose.power=d.power;visualPose.wheelTravel=d.wheelTravel
 visualPose.weight=d.weight;visualPose.speedKmh=d.speedKmh;visualPose.slipAngle=d.slipAngle;visualPose.driftRatio=d.driftRatio
 visualPose.driftKind=d.driftKind;visualPose.ebrakeTap=d.ebrakeTap;visualPose.trailBrake=d.trailBrake
 visualPose.nitro=d.nitro;visualPose.boosting=d.boosting;visualPose.exitTurbo=d.exitTurbo
 visualPose.airborne=d.airborne;visualPose.airTime=d.airTime;visualPose.landingImpact=d.landingImpact;visualPose.nearMiss=d.nearMiss
 return visualPose
}
function draw(dt:number,d=displayPose(),preparing=false){
 const swimActive=d.mode==='walk'&&d.swimming
 playerWalk.swim.value=swimActive?1:0
 playerWalk.carry.value=carry.lifting?1:0
 if(ghost){
  const q=replay.sample(replayTime)
  if(q){
   ghost.position.set(q.x-land.origin.x,q.y+.04,q.z-land.origin.z)
   ghost.rotation.set(q.pitch,-q.a,q.roll,'YXZ')
   replayTime+=dt
  }else stopGhost()
 }
 const walk=d.mode==='walk'
 const cockpit=!parked&&camera===1
 rearView.set(car,cockpit)
 if(hands)hands.visible=cockpit
 if(instruments)instruments.visible=cockpit||walk||!!orbit
 if(shifter)shifter.visible=cockpit||walk||!!orbit
 if(occupant)occupant.visible=!parked&&camera!==1&&camera!==2
 if(parked){setPose(car,parked,land);wheels(car,0,d.spin,false,0,d.gear,0,d.power==='electric')}
 else{
  car.position.set(d.x-land.origin.x,d.y+.006+d.compression,d.z-land.origin.z)
  car.rotation.set(d.pitch,-d.a,d.roll,'YXZ')
  wheels(car,d.steer,d.spin,input.slide||input.brake>0&&d.speed>=0||d.regen>1,d.speed,d.gear,dt,d.power==='electric',d.wheelTravel,rimTurn,input.gas,input.brake)
 }
 land.rearView=cockpit?rearView.bounds():undefined
 if(shade)alignShade(shade,car,parked||trip?undefined:d)
 pos.set(d.x-land.origin.x,d.y+.04,d.z-land.origin.z)
 if(entry){
  pos.y=entry.level+.07-entry.age*(1.15+entry.power)
  if(!walk)car.position.y=pos.y
 }
 view.splash(entry)
 angle+=Math.atan2(Math.sin(d.a-angle),Math.cos(d.a-angle))*(1-Math.exp(-dt*14))
 if(!walk&&!parked&&!trip&&!ride)boom.feel(dt,d.slipAngle,d.driftRatio,d.weight,d.boosting,d.exitTurbo)
 if(!walk&&lookPointer===-1&&Math.abs(d.speed)>1&&performance.now()>lookUntil){
  orbit=releaseOrbit(orbit,dt);tilt=releaseOrbit(tilt,dt)
 }
 const a=(walk||camera===1||camera===2?d.a:angle+(camera===0||camera===3?boom.driftSwing:0))+orbit
 forward.set(Math.sin(a),0,-Math.cos(a))
 const cam=view.camera,speed=walk?Math.hypot(d.speed,d.side):Math.hypot(d.speed,d.side)
 cam.fov+=((walk?(street.focused?49:69):chaseFov(camera===1?76:56,speed,boom.fovBoost))-cam.fov)*(1-Math.exp(-7.5*dt));cam.updateProjectionMatrix()
 cam.up.set(0,1,0)
 walker.visible=false
 if(walk){
  playerWalk.phase.value=d.spin
  playerWalk.pace.value=walkPace(speed)
  walker.position.copy(pos)
  walker.position.y=d.y-.013
  walker.rotation.y=-d.a
  const third=thirdPerson||swimActive||carry.active||street.showing||!d.grounded||street.aiming
  walker.visible=footCamera.update(dt,land,pos,forward,cam.position,target,tilt,third,street.focused,carry.aiming,swimActive)
   &&!carry.riding&&!scenes.locked
 }else if(camera===1||camera===2){
  const eye=camera===1?car.userData.eye:car.userData.bonnet
  temp.set(eye[0],eye[1],eye[2])
  cam.position.copy(temp.applyQuaternion(car.quaternion)).add(car.position)
  // Mount the view and steering column in the same suspension frame.
  if(cockpit){
   cam.up.applyQuaternion(car.quaternion)
   temp.set(Math.sin(orbit),-.164-tilt,-Math.cos(orbit)).applyQuaternion(car.quaternion)
   target.copy(cam.position).add(temp)
  }else{
   target.copy(cam.position).add(forward)
   target.y+=Math.sin(d.pitch)-.055-tilt
  }
 }else{
  const nitroPull=d.boosting?.85:d.exitTurbo*.3
  const length=vehicleScale*(ride||owned==='bus'?15:camera===3?12:owned==='coconut'?9.2:7.35)+nitroPull
  const rise=Math.max(2.12,length*.343)+length*tilt+Math.min(speed*.008,.45)-Math.sin(d.pitch)*length*.82+boom.squat
  const range=boom.update(d.x,pos.y,d.z,forward.x,forward.z,length,rise,dt,(x,z)=>atlas.surface(x,z,d.y),land.blocked)
  cam.position.copy(pos).addScaledVector(forward,-range)
  cam.position.y+=boom.height
  if(range<(owned==='bus'?6.4:3.05)){
   cam.position.y=Math.max(cam.position.y,pos.y+(car.userData.height??1.7)+.6)
  }
  target.copy(pos).addScaledVector(forward,10)
  target.y+=.38+boom.squat*.35+clamp(atlas.surface(d.x+forward.x*10,d.z+forward.z*10,d.y)-pos.y,-2,2)*.8
 }
 feet.visible=walker.visible&&!swimActive&&!entry&&d.grounded
 if(feet.visible)groundFeet(feet,land,d.x,d.y,d.z,d.a,d.spin,playerWalk.pace.value)
 cam.lookAt(target)
 scenes.camera(cam,d,land)
 haunting.draw(dt,cam,scenes.locked||preparing)
 street.draw(dt);effects.draw(dt,cam,land)
 if(!walk&&!reducedMotion.matches&&tactile){
  if(jolt&&time-joltAt<.28){
   const t=time-joltAt
   const shock=jolt*Math.sin(t*47)*Math.exp(-t*16)
   cam.position.y+=shock*(cockpit?.054:.085)
   cam.rotateX(shock*(cockpit?.021:.01))
   cam.rotateZ(-shock*joltSide*.012)
  }
  if(d.landingImpact>.08)cam.position.y-=d.landingImpact*.11
  if(d.boosting)cam.position.x+=Math.sin(time*61)*.012
 }
 view.draw(pos,time,d.x,d.z,ride?.vehicle??(parked?undefined:car),walk||camera===1||orbit?0:speed,walk||parked||ride?undefined:d)
 net.draw(renderAt,cam.position,view.low)
 carry.draw()
 traffic.distant.draw(traffic.cars,cam,view.low,land)
 if(preparing)return
 const extraPass=view.render()
 if(cockpit)rearView.draw(view.renderer,view.scene,time,view.low,extraPass)
 net.labels(cam)
 if(view.flash>.1&&time-lastThunder>5){lastThunder=time;sound.thunder()}
}
let publishAt=0
function frame(now:number){
 if(document.hidden){requestAnimationFrame(frame);return}
 if(!busy&&net.admitted&&!scenes.locked&&pendingLife){
  const update=pendingLife;pendingLife=undefined
  void applyLife(update).catch(fail)
 }
 if(panel.open||busy||scenes.locked||carry.riding||d.mode!=='walk'){
  releaseMouse()
  if(carry.aiming)carry.cancelThrow()
 }
 music.update()
 if(started)syncMic()
 el('mic').classList.toggle('speaking',sound.speaking)
 const dt=clamp((now-last)/1000,.001,.1);last=now
 if(!busy&&net.admitted&&!panel.classList.contains('atlas')){
  view.frameInterval(dt)
  time+=dt;elapsed+=dt
  scenes.update(dt,carry.restrained)
  if(busy){requestAnimationFrame(frame);return}
  renderAt=worldClock.renderTime()
  physics(dt)
  if(busy){requestAnimationFrame(frame);return}
  const lead=driveLead(d,d.a,d.speed,d.side)
  if(!fetching&&now>=streamAgain&&(dist(anchor,d)>145||dist(streamAhead,lead)>105||atlas.pendingFinalization)){
   fetching=true
   const x=d.x,z=d.z
   anchor={x,z};streamAhead=lead;streamAgain=now+350
   void land.archive.prepare(x,z,land.tiles,land.chunks,lead)
   atlas.around(x,z,1000,true,lead).catch(()=>{
    streamAhead={x:Infinity,z:Infinity};streamAgain=performance.now()+1200
   }).finally(()=>fetching=false)
  }
  land.update(d.x,d.z,view.low,lead)
  updatePolice(dt)
  pedestrians.update(d.x,d.z,dt,d.mode==='walk'&&!d.swimming&&!carry.riding&&!scenes.locked?d.y:undefined)
  street.animate(dt,d.mode==='walk'&&!d.grounded&&!carry.riding)
  if(!carry.riding&&!scenes.locked&&!entry)effects.trail(d,drivingSurface,view.wet,dt,()=>atlas.coastDistance(d.x,d.z),car)
  if(time>nextTraffic){traffic.populate(d);traffic.update(0,d,ride,view.wet,net.peers,renderAt);nextTraffic=time+3}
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
   if(now>=publishAt){net.publish(d,ride?.uid);publishAt=Math.max(now+25,publishAt+50)}
   if(elapsed>.09){
   elapsed=0
   jobs.tick(patrol)
   carry.buttons();street.tick()
   const following=net.following&&!net.life?.mission&&!trip?net.locate(net.following):undefined
   if(dist(arrivedAt,d)>12&&!trip&&!ride){
    const landmark=book.visit(d)
    if(landmark){notify('Discovered · '+landmark.name);sound.cue('ready')}
   }
   hud(d,atlas,traffic.cars,net,placeName(),parked,following??destination,patrol,following?undefined:navigation)
   const prompt=ride?'Leave ride · E':parked&&dist(d,parked)<5?'Enter car · E':parked&&nearby()?'Ask for a lift · B':''
   el('action').hidden=!prompt||!!net.life?.fishing||d.swimming||carry.lifting||carry.riding;el('action').textContent=prompt
   const walking=d.mode==='walk'
   el('speedometer').hidden=walking
   if(space.classList.contains('walking')!==walking){
    space.classList.toggle('walking',walking)
    space.setAttribute('aria-label',walking?'Jump':'Handbrake')
   }
   space.hidden=walking&&(d.swimming||carry.active||!!net.life?.fishing)
   const passenger=!!(trip||ride),speed=Math.abs(d.speed),bus=d.mode==='bus'
   const passengerGear=Math.min(6,1+Math.floor(speed/6))
   sound.update({
    rpm:passenger?810+(speed%6)*320+passengerGear*85:d.rpm,gear:passenger?passengerGear:d.gear,
    throttle:passenger?Math.min(.78,.21+speed*.027):input.gas,braking:!passenger&&(input.brake>0||input.slide),
    cabin:camera===1,moving:d.mode!=='walk',speed,slip:passenger?0:Math.abs(d.side),wet:view.wet,
    power:passenger||bus?'petrol':d.power,boost:passenger?0:d.boost,regen:passenger?0:d.regen,damage:d.damage,
    model:d.mode,surface:passenger?'asphalt':drivingSurface,pool:passenger?0:wheelWater,bump:passenger?0:wheelBump,
    grade:passenger?0:roadGrade,
    nitro:passenger?0:d.nitro,boosting:!passenger&&d.boosting,driftRatio:passenger?0:d.driftRatio,
    exitTurbo:passenger?0:d.exitTurbo,ebrakeTap:passenger?0:d.ebrakeTap
   })
   sound.ambience(d.mode==='walk',Math.abs(d.speed),view.wet,atlas.landuse(d.x,d.z),atlas.coastDistance(d.x,d.z),d.y,
    panel.open?undefined:pedestrians.nearestPerson(d.x,d.y,d.z))
  }
 }else if(!busy&&!net.admitted)transfer(net.queued?'Queue · '+net.queued:'Reconnecting…')
 if(!busy&&net.admitted&&!transferStatus.hidden)transfer()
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
 const arrival=new Promise<LifePoint|undefined>(resolve=>{net.onReturn=resolve})
 net.connect()
 await Promise.all([land.ready,selectCar('sundown')])
 const resumePoint=retry?undefined:await Promise.race([arrival,new Promise<undefined>(resolve=>setTimeout(resolve,900))])
 net.onReturn=undefined
 await travel(retry?saved:resumePoint??start(),undefined,true,undefined,!!resumePoint)
 sessionStorage.removeItem('gpuReturn')
 sample=performance.now()
 requestAnimationFrame(frame)
}
main().catch(fail)
