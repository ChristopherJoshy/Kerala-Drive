import {Atlas,cell,siteTypes,siteColour,type Feature,type Point} from './map'
import {type Driver} from './drive'
import type {Network} from './network'
export const el=(id:string)=>document.getElementById(id)!
let timer=0
export function notify(s:string){
 el('toast').textContent=s;el('toast').classList.add('show');clearTimeout(timer)
 timer=window.setTimeout(()=>el('toast').classList.remove('show'),3000)
}
const dir=['N','NE','E','SE','S','SW','W','NW']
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
const strip=document.createElement('div')
strip.style.position='absolute'
strip.style.inset='0'
el('directions').append(strip)
let compassTick=NaN
for(let i=0;i<9;i++){
 const t=(-123+i*30.75)*Math.PI/180
 el('ticks').insertAdjacentHTML('beforeend',`<text x="${124+Math.sin(t)*89}" y="${129-Math.cos(t)*89}" fill="${i>6?'#ff834c':'white'}" font-size="13" font-weight="800" text-anchor="middle">${i}</text>`)
}
export function hud(d:Driver,atlas:Atlas,near:Point[],net:Network,location:string,car:Point|undefined,destination?:Point&{name:string}){
 const degrees=d.a*180/Math.PI
 const tick=Math.round(degrees/9)
 if(tick!==compassTick){
  compassTick=tick
  let html=''
  for(let k=tick-10;k<=tick+10;k++){
   const l=(k-tick)*6.3+50
   html+='<i style="left:'+l+'%"></i>'
   if(k%5===0)html+='<b style="left:'+l+'%">'+dir[(k/5%8+8)%8]+'</b>'
  }
  strip.innerHTML=html
 }
 strip.style.transform='translateX('+(tick*9-degrees)*.7+'%)'
 el('speed').textContent=String(Math.round(Math.abs(d.speed)*3.6)).padStart(3,'0')
 el('gear').textContent=d.speed<-.1?'R':d.power==='electric'?'D':String(d.gear)
 el('distance').textContent=(d.odo/1000).toFixed(1)+' KM'
 el('rev').setAttribute('stroke-dasharray',Math.max(1,d.rpm/(d.power==='electric'?155:84))+' 100')
 let closest=86,landmark=''
 for(const [x,z,name,,kind] of atlas.nearSites(d.x,d.z,90)){
  if(!siteTypes.has(kind)||name===kind)continue
  const metres=Math.hypot(d.x-x,d.z-z)
  if(metres<closest){closest=metres;landmark=name}
 }
 el('place').textContent=location
 el('landmark').textContent=destination?.name??landmark
 const road=atlas.road(d.x,d.z,d.y)
 el('road').textContent=road.edge>1?'Off road':road.s?.road[3]||'Local road'
 const c=radar;c.fillStyle='#172927';c.fillRect(0,0,420,420)
 c.save();c.translate(210,210);c.rotate(-d.a);c.scale(.96,.96);c.translate(-d.x,-d.z)
 const tiles=[]
 for(let i=cell(d.x-310);i<=cell(d.x+310);i++)for(let j=cell(d.z-310);j<=cell(d.z+310);j++){
  const a=atlas.cells.get(i+'_'+j);if(a)tiles.push(a)
 }
 for(const tile of tiles)for(const f of tile){
  if(f[0]==='f'||f[0]==='i'||f[0]==='t'||f[0]==='w'||f[0]==='o'||f[0]==='a'){
   c.fillStyle=f[0]==='i'?'#657b3e':f[0]==='t'?'#42663c':f[0]==='a'?'#365045':f[0]==='f'?'#243c31':'#297186'
   c.fill(path(f,f[1]),'evenodd')
  }
 }
 c.lineJoin='round';c.lineCap='round'
 for(const tile of tiles)for(const f of tile){
  if(f[0]!=='r')continue
  c.strokeStyle=f[2]&1?'#fff8e6':'#91a295';c.lineWidth=f[2]&1?12:f[2]&8?1.5:5
  c.stroke(path(f,[f[5]]))
 }
 function dot(p:Point,col:string,r:number){
  c.beginPath();c.arc(p.x,p.z,r,0,Math.PI*2);c.fillStyle=col;c.fill();c.strokeStyle='#122123';c.lineWidth=2;c.stroke()
 }
 for(const [x,z,,,kind] of atlas.nearSites(d.x,d.z,215))if(siteTypes.has(kind))dot({x,z},siteColour(kind),6)
 if(destination)dot(destination,'#ffca32',11)
 for(const p of near)dot(p,'#f0f2e6',5)
 for(const p of net.peers){
  if((p.x-d.x)**2+(p.z-d.z)**2>218**2)continue
  dot(p,net.speaking(p.id)?'#76f4a3':'#62f2ed',8)
  c.save();c.translate(p.x,p.z);c.rotate(d.a)
  c.font='800 22px Manrope';c.textAlign='center';c.strokeStyle='#06151b';c.lineWidth=6
  const name=net.name(p.id)
  c.strokeText(name,0,-14,152);c.fillStyle='#fff';c.fillText(name,0,-14,152);c.restore()
 }
 if(car)dot(car,'#ff704b',10)
 c.restore()
 el('north').style.left=50-Math.sin(d.a)*42+'%'
 el('north').style.top=50-Math.cos(d.a)*42+'%'
}
