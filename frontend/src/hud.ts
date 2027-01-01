import {Atlas,cell,siteTypes,siteColour,type Feature,type Point} from './map'
import {type Driver} from './drive'
import type {Network} from './network'
import {DriveRoute,metres,type Navigation} from './navigation'
export const el=(id:string)=>document.getElementById(id)!
let timer=0
export function notify(s:string){
 el('toast').textContent=s;el('toast').classList.add('show');clearTimeout(timer)
 timer=window.setTimeout(()=>el('toast').classList.remove('show'),3000)
}
const radar=(el('radar') as HTMLCanvasElement).getContext('2d')!
// Tile features are immutable for the life of a loaded cell. Let the
// browser retain their paths between HUD ticks and release them on eviction.
const paths=new WeakMap<Feature,Path2D>()
function path(feature:Feature,rings:number[][]){
 let p=paths.get(feature)
 if(!p){
  p=new Path2D()
  for(const points of rings){
   p.moveTo(points[0],points[1])
   for(let i=2;i<points.length;i+=2)p.lineTo(points[i],points[i+1])
  }
  paths.set(feature,p)
 }
 return p
}
let arcadeRefs:{wrap:HTMLDivElement,fill:HTMLElement,badge:HTMLElement,label:HTMLElement}|undefined
function updateArcadeHud(d:Driver){
 const host=document.getElementById('speedometer')
 if(!host)return
 if(!arcadeRefs||!host.contains(arcadeRefs.wrap)){
  const wrap=document.createElement('div')
  wrap.id='arcadeHud'
  wrap.style.cssText='margin-top:4px;display:flex;flex-direction:column;align-items:flex-end;gap:3px'
  const badge=document.createElement('div')
  badge.style.cssText="font:italic 700 9cqw/1 'Barlow Condensed',sans-serif;letter-spacing:.06em;padding:1px 6px;border-radius:3px;transform:skew(-9deg);text-shadow:none;opacity:0;transition:opacity .12s,background .12s"
  const barRow=document.createElement('div')
  barRow.style.cssText='display:flex;align-items:center;gap:5px;width:100%'
  const label=document.createElement('span')
  label.textContent='NOS'
  label.style.cssText="font:italic 700 7cqw/1 'Barlow Condensed',sans-serif;letter-spacing:.08em;opacity:.85"
  const track=document.createElement('div')
  track.style.cssText='flex:1;height:3.1cqw;min-height:4px;transform:skew(-19deg);background:#19253ba6;overflow:hidden;border-radius:1px'
  const fill=document.createElement('i')
  fill.style.cssText='display:block;height:100%;width:100%;transform-origin:left;transform:scaleX(.65);background:linear-gradient(90deg,#1ea7ff 0%,#5ef2ff 75%,#ffffff 100%);transition:filter .1s'
  track.append(fill);barRow.append(label,track);wrap.append(badge,barRow);host.append(wrap)
  arcadeRefs={wrap,fill,badge,label}
 }
 const {fill,badge,label}=arcadeRefs
 const nitro=Math.min(1,Math.max(0,d.nitro))
 fill.style.transform='scaleX('+nitro.toFixed(3)+')'
 fill.style.background=d.boosting
  ?'linear-gradient(90deg,#64e8ff 0%,#e0ffff 65%,#ffffff 100%)'
  :d.exitTurbo>.15
   ?'linear-gradient(90deg,#ffb830 0%,#ffde54 75%,#fff8c4 100%)'
   :'linear-gradient(90deg,#1ea7ff 0%,#5ef2ff 78%,#c9fbff 100%)'
 fill.style.filter=d.boosting?'drop-shadow(0 0 6px #5ef2ff)':'none'
 label.style.color=d.boosting?'#b9fbff':d.exitTurbo>.15?'#ffde54':'#9beeff'
 const deg=Math.round(Math.abs(d.slipAngle)*180/Math.PI)
 let text='',bg='#ffde54',fg='#102235'
 if(d.boosting){text='NITRO';bg='#5ef2ff';fg='#052432'}
 else if(d.exitTurbo>.22){text='EXIT BOOST';bg='#ffde54';fg='#102235'}
 else if(d.driftKind==='ebrake'){text='E-BRAKE'+(deg>=4?' '+deg+'°':'');bg='#ff8a4c';fg='#1a0d05'}
 else if(d.driftKind==='handbrake'){text='HANDBRAKE'+(deg>=4?' '+deg+'°':'');bg='#ff704b';fg='#1a0d05'}
 else if(d.driftKind==='drift'&&deg>=4){text='DRIFT '+deg+'°';bg='#ffde54';fg='#102235'}
 else if(d.driftKind==='trail'){text='TRAIL BRAKE';bg='#ffe680';fg='#102235'}
 else if(d.nearMiss>.1){text='NEAR MISS +NOS';bg='#66ffe6';fg='#06272a'}
 else if(d.airborne&&d.airTime>.2){text='AIRTIME';bg='#9beeff';fg='#062332'}
 badge.style.opacity=text?'1':'0'
 if(text){badge.textContent=text;badge.style.background=bg;badge.style.color=fg}
}
let jobRoute:DriveRoute|undefined,jobIndex=0
export function hud(d:Driver,atlas:Atlas,near:Point[],net:Network,location:string,car:Point|undefined,destination?:Point&{name:string},patrol?:Point,navigation?:Navigation){
 const road=atlas.road(d.x,d.z,d.y)
 const route=net.life?.mission?.path??net.life?.ticket?.path
 if(route||navigation?.target!==destination)navigation=undefined
 navigation?.update(d,road.s?!!(road.s.road[2]&4):undefined)
 const assigned=net.life?.mission?.path
 if(jobRoute?.path!==assigned){
  jobRoute=assigned&&assigned.length>1?new DriveRoute(assigned):undefined
  jobIndex=0
 }
 const pos=jobRoute?.locate(d,jobIndex)??navigation?.position,plan=jobRoute??navigation?.route
 jobIndex=pos?.index??0
 const guide=el('guide')
 guide.hidden=!destination
 if(destination){
  const direct=Math.hypot(destination.x-d.x,destination.z-d.z)
  const bend=pos&&pos.gap<28&&pos.remaining>12?pos:undefined
  const arrow=guide.querySelector('i')!,turn=guide.querySelector('svg')!,remaining=guide.querySelector('small')!
  guide.querySelector('span')!.textContent=bend?bend.distance<1?'Now':metres(bend.distance):metres(direct)
  arrow.hidden=!!bend;turn.toggleAttribute('hidden',!bend)
  remaining.hidden=!jobRoute&&!navigation?.target
  if(bend){
   const a=Math.abs(bend.angle)
   turn.style.transform=bend.angle<0?'scaleX(-1)':''
   turn.querySelector('path')!.setAttribute('d',a>2.4?'M6 26V13a9 9 0 0 1 18 0v8m-5-5 5 6 5-6':
    a>1.1?'M9 26V15Q9 10 14 10H26M20 4l6 6-6 6':a>.1?'M8 26V17L21 4H12M21 4V13':'M15 26V4M7 12l8-8 8 8')
   remaining.textContent=metres(bend.remaining)+' left'
  }else{
   arrow.style.transform='rotate('+(Math.atan2(destination.x-d.x,d.z-destination.z)-d.a)+'rad)'
   remaining.textContent=navigation?.loading?'Routing…':pos&&pos.remaining<=12?'To pin':'Direct'
  }
 }
 el('speed').textContent=String(Math.round(Math.abs(d.speed)*3.6))
 el('abs').hidden=!d.absActive
 el('gear').textContent=d.speed<-.1?'R':d.power==='electric'?'D':String(d.gear)
 el('distance').textContent=(d.odo/1000).toFixed(1)+' KM'
 el('rev').style.transform='scaleX('+Math.min(1,d.rpm/(d.power==='electric'?15500:8400))+')'
 updateArcadeHud(d)
 let closest=86,landmark=''
 for(const [x,z,name,,kind] of atlas.nearSites(d.x,d.z,90)){
  if(!siteTypes.has(kind)||name===kind)continue
  const metres=Math.hypot(d.x-x,d.z-z)
  if(metres<closest){closest=metres;landmark=name}
 }
 el('place').textContent=location
 el('landmark').textContent=destination?.name??landmark
 el('road').textContent=road.edge>1?'Off road':road.s?.road[3]||'Local road'
 const c=radar;c.fillStyle='#536e6c';c.fillRect(0,0,420,420)
 c.save();c.translate(210,210);c.rotate(-d.a);c.scale(.96,.96);c.translate(-d.x,-d.z)
 const tiles=[]
 for(let i=cell(d.x-310);i<=cell(d.x+310);i++)for(let j=cell(d.z-310);j<=cell(d.z+310);j++){
  const a=atlas.cells.get(i+'_'+j);if(a)tiles.push(a)
 }
 for(const tile of tiles)for(const f of tile){
  if(f[0]==='f'||f[0]==='i'||f[0]==='t'||f[0]==='w'||f[0]==='o'||f[0]==='a'){
   c.fillStyle=f[0]==='i'?'#657b3e':f[0]==='t'?'#42663c':f[0]==='a'?'#365045':f[0]==='f'?'#3c695a':'#318fc0'
   c.fill(path(f,f[1]),'evenodd')
  }
 }
 c.lineJoin='round';c.lineCap='round'
 for(const tile of tiles)for(const f of tile){
  if(f[0]!=='r')continue
  c.strokeStyle=f[2]&1?'#fffacf':'#d1dbcf';c.lineWidth=f[2]&1?12:f[2]&8?1.5:5
  c.stroke(path(f,[f[5]]))
 }
 if(route?.length||plan&&pos){
  c.beginPath()
  if(route)for(const [x,z] of route)c.lineTo(x,z)
  else if(plan&&pos){
   const p=plan.point(pos.at)
   c.moveTo(p.x,p.z)
   for(let i=pos.index+1;i<plan.path.length&&plan.station[i-1]<pos.at+420;i++)c.lineTo(...plan.path[i])
  }
  c.lineWidth=16;c.strokeStyle='#20365a';c.stroke()
  c.lineWidth=10;c.strokeStyle=route?'#66e8ff':'#55ffe0';c.stroke()
 }
 function dot(p:Point,col:string,r:number){
  c.beginPath();c.arc(p.x,p.z,r,0,Math.PI*2);c.fillStyle=col;c.fill();c.strokeStyle='#122123';c.lineWidth=2;c.stroke()
 }
 for(const [x,z,,,kind] of atlas.nearSites(d.x,d.z,215))if(siteTypes.has(kind))dot({x,z},siteColour(kind),6)
 if(destination){
  const pin=plan&&pos&&pos.remaining>12?plan.point(plan.length):destination
  const dx=pin.x-d.x,dz=pin.z-d.z,t=Math.min(1,186/Math.hypot(dx,dz))
  dot({x:d.x+t*dx,z:d.z+t*dz},'#ffdb44',14)
 }
 for(const p of near)dot(p,'#f0f2e6',5)
 for(const p of net.peers){
  if((p.x-d.x)**2+(p.z-d.z)**2>218**2)continue
  dot(p,net.speaking(p.id)?'#76f4a3':'#62f2ed',8)
  c.save();c.translate(p.x,p.z);c.rotate(d.a)
  c.font='800 22px Manrope';c.textAlign='center';c.strokeStyle='#06151b';c.lineWidth=6
  const name=net.name(p.id)
  c.strokeText(name,0,-14,152);c.fillStyle='#fff';c.fillText(name,0,-14,152);c.restore()
 }
 if(patrol)dot(patrol,Math.floor(performance.now()/380)%2?'#ff3656':'#4794ff',15)
 if(car)dot(car,'#ff704b',10)
 c.restore()
 el('north').style.left=50-Math.sin(d.a)*42+'%'
 el('north').style.top=50-Math.cos(d.a)*42+'%'
}
