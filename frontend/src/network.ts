import {walkingPerson} from './people'
import * as T from 'three/webgpu'
import {type Scenery} from './scenery'
import {type Driver} from './drive'
import {type Sound} from './audio'
import {remoteModel,removeModel,wheels,type Traffic} from './vehicles'
import {type Peer,MotionTrack,animatedWheels,snapshot} from './snapshot'
import {worldClock} from './clock'
import {gameURL} from './gameOrigin'
import {driverName} from './driverName'
import {lifeCatalog,loadLifeDirectory,type LifeCommand,type LifePoint,type LifeProfile,type LifeRide,type WantedPlayer} from './life'

export type Pin={id:string,name:string,x:number,z:number}
function nameplate(id:string){
 const tag=document.createElement('button')
 tag.className='nameplate'
 tag.dataset.player=id
 tag.innerHTML='<b></b><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#voiceGlyph"/><path d="M3 3l18 18"/></svg><span></span><small></small>'
 tag.hidden=true
 document.getElementById('nameplates')!.append(tag)
 return tag
}

export class Network {
 ws?:WebSocket
 peers:Peer[]=[]
 muted=new Set<string>()
 ready=false
 admitted=false
 queued=0
 online=0
 listeners=false
 onListeners?:(ids:string[])=>void
 life?:LifeProfile
 onLife?:(profile:LifeProfile,message?:string,spawn?:LifePoint,ride?:LifeRide)=>void
 private objects=new Map<string,{pos:Peer,obj:T.Group,tag:HTMLButtonElement,walker?:ReturnType<typeof walkingPerson>}>()
 private names=new Map<string,string>()
 private talking=new Map<string,number>()
 private projected=new T.Vector3()
 pins:Pin[]=[]
 following?:string
 onDriver?:(pin:Pin)=>void
 private mapAt=0
 private reservations:{x:number,y:number}[]=[]
 requestPins(){
  const now=performance.now()
  if(now-this.mapAt>=930&&this.send({type:'map'}))this.mapAt=now
 }
 locate(id:string):Pin|undefined{
  const peer=this.current.get(id)
  if(peer)return {id,x:peer.x,z:peer.z,name:this.name(id)}
  return this.pins.find(pin=>pin.id===id)
 }
 follow(id?:string){
  this.following=id
  if(id)this.requestPins()
 }
 name(id:string){return this.names.get(id)??'Driver '+id.slice(0,4)}
 speaking(id:string){return !this.muted.has(id)&&(this.talking.get(id)??0)>performance.now()}
 rename(name:string){
  this.username=name
  this.send({type:'rename',name})
 }
 private current=new Map<string,Peer>()
 private motion=new Map<string,MotionTrack>()
 private riders:Record<string,string>={}
 private pingAt=-Infinity
 private ping=0
 private self=''
 private nextFleet=0
 constructor(private scene:T.Scene,private land:Scenery,private sound:Sound,private notify:(msg:string)=>void,public username:string,private traffic:Traffic,private driver:Driver){}
 connect(){
  const url=new URL(gameURL('/world'),location.origin)
  url.protocol=url.protocol==='https:'?'wss:':'ws:'
  const progressKey='kerala-progress:'+url.origin
  let profileToken=''
  try{profileToken=localStorage.getItem(progressKey)??''}catch{}
  const ws=this.ws=new WebSocket(url)
  ws.binaryType='arraybuffer'
  ws.onopen=()=>this.send({type:'join',name:this.username,data:'motion-v2',token:sessionStorage.getItem('session')||'',life:true,profileToken})
  ws.onmessage=e=>{
   if(e.data instanceof ArrayBuffer){
    const next=snapshot(e.data)
    if(!next)return
    const stamp=worldClock.timestamp(next.tick)
    worldClock.observe(worldClock.now(),stamp)
    this.receivePlayers(next.peers,next.online,stamp)
    return
   }
   const m=JSON.parse(e.data)
   if(m.type==='clock'){
    if(m.seq===this.ping)worldClock.sync(m.stamp,this.pingAt,performance.now())
    return
   }
   if(m.type==='impact'||m.type==='hail'||m.type==='board'){
    this.traffic.action(m.ride,m.type,m.x,m.z)
    return
   }
   if(m.type==='traffic'){
    if(this.ready&&Math.hypot(m.x-this.driver.x,m.z-this.driver.z)<100){
     this.traffic.sync(this.self,m.ack,m.cars??[],this.driver)
     this.riders=m.riders??{}
     this.listeners=m.listeners
    }
    return
   }
   if(m.type==='names'||m.type==='listeners'){
    for(const [id,name] of Object.entries<string>(m.names)){
     if(driverName(name))this.names.set(id,name)
    }
    if(m.type==='listeners')this.onListeners?.(Object.keys(m.names))
    return
   }
   if(m.type==='map'){
    this.pins=m.players
    if(this.following&&!this.locate(this.following)){this.notify('Driver left the world');this.follow()}
    return
   }
   if(m.type==='life'){
    this.receiveLife(m.profile,m.message,m.spawn,m.ride)
    return
   }
   if(m.type==='life-wanted'){
    this.receiveWanted(m.list??[])
    return
   }
   if(m.type==='welcome'){
    this.self=m.id
    this.pingClock()
    this.admitted=true;this.queued=0;sessionStorage.setItem('session',m.token)
    this.muted=new Set(Object.keys(m.muted??{}))
    if(m.lifeWorld&&m.profile){
     if(m.profileToken)try{localStorage.setItem(progressKey,m.profileToken)}catch{}
     loadLifeDirectory(m.lifeWorld)
     this.receiveLife(m.profile,undefined,m.spawn)
    }else{
     this.life=undefined
     if(m.lifeError)this.notify(m.lifeError)
    }
   }
   if(m.type==='queue')this.queued=m.number
   if(m.type==='world'){
    this.receivePlayers(m.peers,m.online,worldClock.now())
   }
   if(this.muted.has(m.id))return
   if(m.type==='voice'&&this.ready&&!document.hidden){
    this.talking.set(m.id,performance.now()+230)
    this.sound.play(m.id,m.data,m.gain)
   }
   if(m.type==='say')this.notify((m.name||this.name(m.id))+' · '+m.data)
  }
  ws.onclose=()=>{
   this.listeners=false;this.traffic.resetNetwork()
   this.admitted=false;this.online=0;this.peers=[];this.pins=[]
   this.names.clear();this.talking.clear()
   this.motion.clear();this.current.clear();this.riders={}
   setTimeout(()=>this.connect(),1800)
  }
 }
 private receiveLife(profile:Omit<LifeProfile,'catalog'>,message?:string,spawn?:LifePoint,ride?:LifeRide){
  this.life={...profile,catalog:lifeCatalog}
  this.onLife?.(this.life,message,spawn,ride)
 }
 private receiveWanted(list:WantedPlayer[]){
  if(!this.life)return
  this.life={...this.life,wantedNearby:list}
  this.onLife?.(this.life)
 }
 lifeAction(command:LifeCommand){
  return !!this.life&&this.admitted&&this.send({type:'life',...command})
 }
 private pingClock(){
  this.pingAt=performance.now()
  this.send({type:'clock',seq:++this.ping})
 }
 private receivePlayers(peers:Peer[],online:number,stamp:number){
  this.peers=peers;this.online=online
  this.current.clear()
  for(const p of peers){
   this.current.set(p.id,p)
   let track=this.motion.get(p.id)
   if(!track)this.motion.set(p.id,track=new MotionTrack())
   track.push(p,stamp-(p.age??0))
  }
  for(const id of this.motion.keys())if(!this.current.has(id))this.motion.delete(id)
 }
 send(m:object){
  if(this.ws?.readyState!==1||this.ws.bufferedAmount>=32000)return false
  this.ws.send(JSON.stringify(m))
  return true
 }
 toggleMute(id:string){
  const muted=!this.muted.has(id)
  if(muted){this.muted.add(id);this.sound.silence(id);this.talking.delete(id)}
  else this.muted.delete(id)
  this.send({type:muted?'mute':'unmute',data:id})
 }
 publish(d:Driver,ride?:string){
  if(!this.ready||!this.admitted)return
  const now=performance.now(),stamp=Math.round(worldClock.now(now))
  if(this.following)this.requestPins()
  if(now-this.pingAt>(this.ping<4?500:5000))this.pingClock()
  this.send({type:'move',ride,stamp,x:d.x,z:d.z,y:d.y,a:d.a,model:d.mode==='auto'?'taxi':d.mode,
   speed:d.speed,steer:d.steer,spin:d.spin,pitch:d.pitch,roll:d.roll,yaw:d.yaw})
  if(this.traffic.shared&&now>=this.nextFleet){
   this.nextFleet=Math.max(now+65,this.nextFleet+100)
   this.send({...this.traffic.publish(this.self),stamp})
  }
 }
 draw(at:number,camera:T.Vector3,low:boolean){
  for(const [id,entry] of this.objects)if(this.current.get(id)?.model!==entry.pos.model){
   removeModel(entry.obj);entry.walker?.material.dispose();entry.tag.remove();this.objects.delete(id)
   if(!this.current.has(id))this.talking.delete(id)
  }
  for(const p of this.peers){
   let v=this.objects.get(p.id)
   const dx=p.x-this.land.origin.x-camera.x,dz=p.z-this.land.origin.z-camera.z
   const distanceSq=dx*dx+dz*dz+((p.y??0)-camera.y)**2
   const margin=Math.min(24,Math.abs(p.speed??0)*.3)
   if(!this.land.visible(dx+camera.x,(p.y??0)+1,dz+camera.z,(p.model==='bus'?7:4)+margin)){
    if(v){v.obj.visible=false;v.tag.hidden=true}
    continue
   }
   const obj=p.model==='walk'?v?.obj??new T.Group():remoteModel(p.model,v?.obj,distanceSq,low)
   if(!obj)continue
   if(!v){
    const walker=p.model==='walk'?walkingPerson(p.id.charCodeAt(0)%4):undefined
    if(walker)obj.add(walker.body)
    const tag=nameplate(p.id)
    tag.onclick=()=>{const point=this.locate(p.id);if(point)this.onDriver?.(point)}
    tag.querySelector('b')!.textContent=p.id.slice(0,3).toUpperCase()
    v={pos:{...p},obj,walker,tag};this.objects.set(p.id,v);this.scene.add(obj)
   }
   this.motion.get(p.id)!.sample(v.pos,at)
   if(v.walker){
    v.walker.phase.value=v.pos.spin??0
    v.walker.pace.value=Math.min(1,Math.abs(v.pos.speed??0)*.75)
   }
   const ride=this.riders[p.id],car=ride&&this.traffic.cars.find(c=>c.uid===ride)
   obj.visible=!car
   if(car)obj.position.copy(car.vehicle.position)
   else obj.position.set(v.pos.x-this.land.origin.x,(v.pos.y??0)+.04,v.pos.z-this.land.origin.z)
   obj.rotation.set(v.pos.pitch??0,-v.pos.a,v.pos.roll??0,'YXZ')
   if(animatedWheels(p.model)&&distanceSq<60*60)wheels(obj,v.pos.steer??0,v.pos.spin??0)
  }
 }
 labels(camera:T.PerspectiveCamera){
  // Use the same interpolated pose and floating origin as the rendered car.
  // Project into CSS pixels so dynamic resolution cannot blur the lettering.
  this.reservations.length=0
  for(const [id,{pos,obj,tag}] of this.objects){
   if(!obj.visible&&(!this.riders[id]||!this.land.visible(obj.position.x,obj.position.y+1,obj.position.z,7))){tag.hidden=true;continue}
   const p=this.projected.copy(obj.position)
   const metres=Math.round(Math.hypot(pos.x-this.driver.x,pos.z-this.driver.z,(pos.y??this.driver.y)-this.driver.y))
   p.y+=pos.model==='walk'?2.46:(obj.userData.height??(pos.model==='bus'?3.72:2.32))+.51
   p.project(camera)
   const visible=p.z>=0&&p.z<1&&Math.abs(p.x)<1&&Math.abs(p.y)<1
   if(tag.hidden===visible)tag.hidden=!visible
   if(!visible)continue
   const label=tag.querySelector('span')!,name=this.name(id)
   const sub=tag.lastElementChild!,distance=metres+' m'
   if(sub.textContent!==distance)sub.textContent=distance
   tag.classList.toggle('tracking',this.following===id)
   const x=Math.round((1+p.x)*innerWidth/2)
   let y=Math.round((1-p.y)*innerHeight/2)
   for(let row=0;row<4&&this.reservations.some(r=>Math.abs(r.x-x)<155&&Math.abs(r.y-y)<29);row++)y-=30
   if(y<32){tag.hidden=true;continue}
   this.reservations.push({x,y})
   if(label.textContent!==name)label.textContent=name
   tag.classList.toggle('speaking',this.speaking(id))
   tag.classList.toggle('muted',this.muted.has(id))
   tag.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-100%) scale('+Math.max(.74,1-metres/1200)+')'
  }
 }
}
