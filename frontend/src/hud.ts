import {Atlas,cell,siteTypes,siteColour,type Point} from './map'
import {type Driver} from './drive'
export const el=(id:string)=>document.getElementById(id)!
let timer=0
export function notify(s:string){
 el('toast').textContent=s;el('toast').classList.add('show');clearTimeout(timer)
 timer=window.setTimeout(()=>el('toast').classList.remove('show'),3000)
}
const dir=['N','NE','E','SE','S','SW','W','NW']
const radar=(el('radar') as HTMLCanvasElement).getContext('2d')!
for(let i=0;i<9;i++){
 const t=(-123+i*30.75)*Math.PI/180
 el('ticks').insertAdjacentHTML('beforeend',`<text x="${124+Math.sin(t)*89}" y="${129-Math.cos(t)*89}" fill="${i>6?'#ff834c':'white'}" font-size="13" font-weight="800" text-anchor="middle">${i}</text>`)
}
export function hud(d:Driver,atlas:Atlas,near:Point[],peers:Point[],location:string,car:Point|undefined,destination?:Point&{name:string}){
 const degrees=d.a*180/Math.PI
 let html=''
 for(let k=Math.round(degrees/9)-10;k<=Math.round(degrees/9)+10;k++){
  const l=(k*9-degrees)*.7+50
  html+='<i style="left:'+l+'%"></i>'
  if(k%5===0)html+='<b style="left:'+l+'%">'+dir[(k/5%8+8)%8]+'</b>'
 }
 el('directions').innerHTML=html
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
 const line=(a:number[])=>{c.moveTo(a[0],a[1]);for(let j=2;j<a.length;j+=2)c.lineTo(a[j],a[j+1])}
 for(const tile of tiles)for(const f of tile){
  if(f[0]==='f'||f[0]==='i'||f[0]==='t'||f[0]==='w'||f[0]==='o'||f[0]==='a'){
   c.fillStyle=f[0]==='i'?'#657b3e':f[0]==='t'?'#42663c':f[0]==='a'?'#365045':f[0]==='f'?'#243c31':'#297186'
   c.beginPath();f[1].forEach(line);c.fill('evenodd')
  }
 }
 c.lineJoin='round';c.lineCap='round'
 for(const tile of tiles)for(const f of tile){
  if(f[0]!=='r')continue
  c.strokeStyle=f[2]&1?'#fff8e6':'#91a295';c.lineWidth=f[2]&1?12:f[2]&8?1.5:5
  c.beginPath();line(f[5]);c.stroke()
 }
 function dot(p:Point,col:string,r:number){
  c.beginPath();c.arc(p.x,p.z,r,0,Math.PI*2);c.fillStyle=col;c.fill();c.strokeStyle='#122123';c.lineWidth=2;c.stroke()
 }
 for(const [x,z,,,kind] of atlas.nearSites(d.x,d.z,215))if(siteTypes.has(kind))dot({x,z},siteColour(kind),6)
 if(destination)dot(destination,'#ffca32',11)
 for(const p of near)dot(p,'#f0f2e6',5)
 for(const p of peers)dot(p,'#62f2ed',8)
 if(car)dot(car,'#ff704b',10)
 c.restore()
 el('north').style.left=50-Math.sin(d.a)*42+'%'
 el('north').style.top=50-Math.cos(d.a)*42+'%'
}
