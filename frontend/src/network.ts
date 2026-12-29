import {person} from './people'
import * as T from 'three/webgpu'
import {type Scenery} from './scenery'
import {type Driver} from './drive'
import {type Sound} from './audio'
import {model,removeModel,setPose} from './vehicles'
import {type Peer,interpolate,snapshot} from './snapshot'
import {gameURL} from './gameOrigin'

export class Network {
 ws?:WebSocket
 peers:Peer[]=[]
 muted=new Set<string>()
 ready=false
 admitted=false
 queued=0
 online=0
 private objects=new Map<string,{pos:Peer,obj:T.Group}>()
 private previous=new Map<string,Peer>()
 private tick=0
 private span=50
 private age=0
 constructor(private scene:T.Scene,private land:Scenery,private sound:Sound,private notify:(msg:string)=>void){}
 connect(){
  const url=new URL(gameURL('/world'),location.origin)
  url.protocol=url.protocol==='https:'?'wss:':'ws:'
  const ws=this.ws=new WebSocket(url)
  ws.binaryType='arraybuffer'
  ws.onopen=()=>this.send({type:'join',data:'motion-v1',token:sessionStorage.getItem('session')||''})
  ws.onmessage=e=>{
   if(e.data instanceof ArrayBuffer){
    const next=snapshot(e.data)
    if(!next)return
    this.previous.clear()
    for(const p of this.peers)this.previous.set(p.id,p)
    this.span=(next.tick-this.tick)>>>0
    this.age=0;this.tick=next.tick
    this.peers=next.peers;this.online=next.online
    return
   }
   const m=JSON.parse(e.data)
   if(m.type==='welcome'){
    this.admitted=true;this.queued=0;sessionStorage.setItem('session',m.token)
    this.muted=new Set(Object.keys(m.muted??{}))
   }
   if(m.type==='queue')this.queued=m.number
   if(m.type==='world'){this.peers=m.peers;this.online=m.online}
   if(this.muted.has(m.id))return
   if(m.type==='voice'&&this.ready&&!document.hidden)this.sound.play(m.id,m.data,m.gain)
   if(m.type==='say')this.notify(m.id.slice(0,4)+' · '+m.data)
  }
  ws.onclose=()=>{this.admitted=false;this.online=0;this.peers=[];setTimeout(()=>this.connect(),1800)}
 }
 send(m:object){if(this.ws?.readyState===1&&this.ws.bufferedAmount<32000)this.ws.send(JSON.stringify(m))}
 toggleMute(id:string){
  const muted=!this.muted.has(id)
  if(muted){this.muted.add(id);this.sound.silence(id)}
  else this.muted.delete(id)
  this.send({type:muted?'mute':'unmute',data:id})
 }
 publish(d:Driver){
  if(this.ready&&this.admitted)this.send({type:'move',x:d.x,z:d.z,y:d.y,a:d.a,model:d.mode==='auto'?'taxi':d.mode,
   speed:d.speed,steer:d.steer,spin:d.spin,pitch:d.pitch,roll:d.roll,yaw:d.yaw})
 }
 draw(dt:number){
  this.age+=dt*1000
  for(const [id,entry] of this.objects)if(!this.peers.some(p=>p.id===id&&p.model===entry.pos.model)){
   removeModel(entry.obj);this.objects.delete(id)
  }
  for(const p of this.peers){
   let v=this.objects.get(p.id)
   if(!v){
    const obj=p.model==='walk'?new T.Group():model(p.model==='coast'?'van':['time','gt'].includes(p.model)?'sedan':p.model)
    if(!obj)continue
    if(p.model==='walk'){
     obj.add(person(false,p.id.charCodeAt(0)%4))
    }
    v={pos:{...p},obj};this.objects.set(p.id,v);this.scene.add(obj)
   }
   const last=this.previous.get(p.id)
   if(last&&last.model===p.model&&p.speed!==undefined){
    interpolate(v.pos,last,p,Math.min(1,this.age/Math.max(1,this.span)),this.span*.001)
    v.obj.position.set(v.pos.x-this.land.origin.x,v.pos.y!+.04,v.pos.z-this.land.origin.z)
    v.obj.rotation.set(v.pos.pitch??0,-v.pos.a,v.pos.roll??0,'YXZ')
    continue
   }
   const k=1-Math.exp(-dt*13)
   v.pos.x+=(p.x-v.pos.x)*k;v.pos.z+=(p.z-v.pos.z)*k
   v.pos.y=this.land.atlas.surface(v.pos.x,v.pos.z,p.y)
   v.pos.a+=Math.atan2(Math.sin(p.a-v.pos.a),Math.cos(p.a-v.pos.a))*k
   setPose(v.obj,v.pos,this.land)
  }
 }
}
