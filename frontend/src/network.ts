import {person} from './people'
import * as T from 'three/webgpu'
import {type Scenery} from './scenery'
import {type Driver} from './drive'
import {type Sound} from './audio'
import {remoteModel,removeModel,setPose,wheels} from './vehicles'
import {type Peer,interpolate,snapshot} from './snapshot'
import {gameURL} from './gameOrigin'
import {driverName} from './driverName'

type Pin={id:string,name:string,x:number,z:number}
function nameplate(id:string){
 const tag=document.createElement('div')
 tag.className='nameplate'
 tag.dataset.player=id
 tag.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#voiceGlyph"/><path d="M3 3l18 18"/></svg><span></span>'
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
 private objects=new Map<string,{pos:Peer,obj:T.Group,tag:HTMLDivElement}>()
 private names=new Map<string,string>()
 private talking=new Map<string,number>()
 private projected=new T.Vector3()
 pins:Pin[]=[]
 name(id:string){return this.names.get(id)??'Driver '+id.slice(0,4)}
 speaking(id:string){return !this.muted.has(id)&&(this.talking.get(id)??0)>performance.now()}
 rename(name:string){
  this.username=name
  this.send({type:'rename',name})
 }
 private previous=new Map<string,Peer>()
 private current=new Map<string,Peer>()
 private tick=0
 private span=50
 private age=0
 constructor(private scene:T.Scene,private land:Scenery,private sound:Sound,private notify:(msg:string)=>void,public username:string){}
 connect(){
  const url=new URL(gameURL('/world'),location.origin)
  url.protocol=url.protocol==='https:'?'wss:':'ws:'
  const ws=this.ws=new WebSocket(url)
  ws.binaryType='arraybuffer'
  ws.onopen=()=>this.send({type:'join',name:this.username,data:'motion-v1',token:sessionStorage.getItem('session')||''})
  ws.onmessage=e=>{
   if(e.data instanceof ArrayBuffer){
    const next=snapshot(e.data)
    if(!next)return
    const reusable=this.previous
    this.previous=this.current;this.current=reusable
    this.current.clear()
    for(const p of next.peers)this.current.set(p.id,p)
    this.span=(next.tick-this.tick)>>>0
    this.age=0;this.tick=next.tick
    this.peers=next.peers;this.online=next.online
    return
   }
   const m=JSON.parse(e.data)
   if(m.type==='names'){
    for(const [id,name] of Object.entries<string>(m.names)){
     if(driverName(name))this.names.set(id,name)
    }
    return
   }
   if(m.type==='map'){this.pins=m.players;return}
   if(m.type==='welcome'){
    this.admitted=true;this.queued=0;sessionStorage.setItem('session',m.token)
    this.muted=new Set(Object.keys(m.muted??{}))
   }
   if(m.type==='queue')this.queued=m.number
   if(m.type==='world'){
    this.peers=m.peers;this.online=m.online
    this.current.clear()
    for(const p of this.peers)this.current.set(p.id,p)
   }
   if(this.muted.has(m.id))return
   if(m.type==='voice'&&this.ready&&!document.hidden){
    this.talking.set(m.id,performance.now()+230)
    this.sound.play(m.id,m.data,m.gain)
   }
   if(m.type==='say')this.notify((m.name||this.name(m.id))+' · '+m.data)
  }
  ws.onclose=()=>{
   this.admitted=false;this.online=0;this.peers=[];this.pins=[]
   this.names.clear();this.talking.clear()
   this.previous.clear();this.current.clear()
   setTimeout(()=>this.connect(),1800)
  }
 }
 send(m:object){if(this.ws?.readyState===1&&this.ws.bufferedAmount<32000)this.ws.send(JSON.stringify(m))}
 toggleMute(id:string){
  const muted=!this.muted.has(id)
  if(muted){this.muted.add(id);this.sound.silence(id);this.talking.delete(id)}
  else this.muted.delete(id)
  this.send({type:muted?'mute':'unmute',data:id})
 }
 publish(d:Driver){
  if(this.ready&&this.admitted)this.send({type:'move',x:d.x,z:d.z,y:d.y,a:d.a,model:d.mode==='auto'?'taxi':d.mode,
   speed:d.speed,steer:d.steer,spin:d.spin,pitch:d.pitch,roll:d.roll,yaw:d.yaw})
 }
 draw(dt:number,camera:T.Vector3,low:boolean){
  this.age+=dt*1000
  for(const [id,entry] of this.objects)if(this.current.get(id)?.model!==entry.pos.model){
   removeModel(entry.obj);entry.tag.remove();this.objects.delete(id)
   if(!this.current.has(id))this.talking.delete(id)
  }
  for(const p of this.peers){
   let v=this.objects.get(p.id)
   const dx=p.x-this.land.origin.x-camera.x,dz=p.z-this.land.origin.z-camera.z
   const distanceSq=dx*dx+dz*dz+((p.y??0)-camera.y)**2
   const obj=p.model==='walk'?v?.obj??new T.Group():remoteModel(p.model,v?.obj,distanceSq,low)
   if(!obj)continue
   if(!v){
    if(p.model==='walk'){
     obj.add(person(false,p.id.charCodeAt(0)%4))
    }
    v={pos:{...p},obj,tag:nameplate(p.id)};this.objects.set(p.id,v);this.scene.add(obj)
   }
   const last=this.previous.get(p.id)
   if(last&&last.model===p.model&&p.speed!==undefined){
    interpolate(v.pos,last,p,Math.min(1,this.age/Math.max(1,this.span)),this.span*.001)
    v.obj.position.set(v.pos.x-this.land.origin.x,v.pos.y!+.04,v.pos.z-this.land.origin.z)
    v.obj.rotation.set(v.pos.pitch??0,-v.pos.a,v.pos.roll??0,'YXZ')
    if(p.model==='gt'&&distanceSq<60*60)wheels(obj,v.pos.steer??0,v.pos.spin??0)
    continue
   }
   const k=1-Math.exp(-dt*13)
   v.pos.x+=(p.x-v.pos.x)*k;v.pos.z+=(p.z-v.pos.z)*k
   v.pos.y=this.land.atlas.surface(v.pos.x,v.pos.z,p.y)
   v.pos.a+=Math.atan2(Math.sin(p.a-v.pos.a),Math.cos(p.a-v.pos.a))*k
   setPose(v.obj,v.pos,this.land)
  }
 }
 labels(camera:T.PerspectiveCamera){
  // Use the same interpolated pose and floating origin as the rendered car.
  // Project into CSS pixels so dynamic resolution cannot blur the lettering.
  for(const [id,{pos,obj,tag}] of this.objects){
   const p=this.projected.copy(obj.position)
   p.y+=pos.model==='bus'?3.85:pos.model==='coast'||pos.model==='van'||pos.model==='truck'?2.95:2.32
   p.project(camera)
   const visible=p.z>=0&&p.z<1&&Math.abs(p.x)<1&&Math.abs(p.y)<1
   if(tag.hidden===visible)tag.hidden=!visible
   if(!visible)continue
   const label=tag.lastElementChild!,name=this.name(id)
   if(label.textContent!==name)label.textContent=name
   tag.classList.toggle('speaking',this.speaking(id))
   tag.classList.toggle('muted',this.muted.has(id))
   tag.style.transform='translate('+Math.round((1+p.x)*innerWidth/2)+'px,'+Math.round((1-p.y)*innerHeight/2)+'px) translate(-50%,-100%)'
  }
 }
}
