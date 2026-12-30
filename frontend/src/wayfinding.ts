import * as T from 'three/webgpu'
import {Atlas,siteTypes,siteHeight,type Segment} from './map.ts'
import {landmark} from './landmarkFronts.ts'
import {finishes} from './materials.ts'
import {trade} from './shopArt.ts'
import {breakKmh,impactSpeed,type MovingCar,type Barriers,type Obstacle} from './contact.ts'

type Sign={x:number,y:number,z:number,dx:number,dz:number,start:number,end:number,posts:Obstacle[]}
type Knockdown={direction:number,at:number}
// Only the vertices of a freestanding sign move. Fascias and unharmed
// signs share the same material, atlas and single draw call as before.
export class StreetSigns{
 private history=new Map<string,Knockdown>()
 private moving=new Set<(now:number)=>boolean>()
 attach(group:T.Group,geometry:T.BufferGeometry,signs:Sign[],ox:number,oz:number){
  const pos=geometry.getAttribute('position'),normal=geometry.getAttribute('normal')
  const fall=(s:Sign,hit:Knockdown)=>{
   for(const b of s.posts)b.broken=true
   const axis=new T.Vector3(s.dz,0,-s.dx),pivot=new T.Vector3(s.x-ox,s.y,s.z-oz)
   const p=new T.Vector3(),q=new T.Quaternion()
   const positions=pos.array.slice(s.start*3,s.end*3),normals=normal.array.slice(s.start*3,s.end*3)
   const cancel=()=>this.moving.delete(pose)
   const pose=(now:number)=>{
    const t=Math.max(0,Math.min(1,(now-hit.at)/.62))
    q.setFromAxisAngle(axis,hit.direction*(1.54*(1-(1-t)**2)-.12*Math.sin(t*Math.PI*3)*(1-t)))
    for(let i=s.start,j=0;i<s.end;i++,j+=3){
     p.fromArray(positions,j).sub(pivot)
     if(p.y<0)p.y*=1-t
     p.applyQuaternion(q).add(pivot)
     pos.setXYZ(i,p.x,p.y+.06*t,p.z)
     p.fromArray(normals,j).applyQuaternion(q)
     normal.setXYZ(i,p.x,p.y,p.z)
    }
    pos.needsUpdate=normal.needsUpdate=true
    if(t===1)geometry.removeEventListener('dispose',cancel)
    return t<1
   }
   if(pose(performance.now()*.001)){
    this.moving.add(pose)
    geometry.addEventListener('dispose',cancel)
   }
  }
  for(const s of signs){
   const hit=this.history.get(s.x+','+s.z)
   if(hit)fall(s,hit)
  }
  group.userData.hitSign=(car:MovingCar,now:number)=>{
   let impact=0
   for(const s of signs){
    if(s.posts[0].broken||Math.abs(s.x-car.x)>10||Math.abs(s.z-car.z)>10||Math.abs(s.y-car.y)>2.5)continue
    for(const b of s.posts){
     const speed=impactSpeed(car,b.x,b.z,b.radius)
     if(speed*3.6<breakKmh.sign)continue
     const a=Math.sin(car.a),c=Math.cos(car.a)
     const direction=(car.speed*a+car.side*c)*s.dx+(car.side*a-car.speed*c)*s.dz
     const hit={at:now,direction:direction<0?-1:1}
     this.history.set(s.x+','+s.z,hit)
     if(this.history.size>512)this.history.delete(this.history.keys().next().value!)
     fall(s,hit)
     impact=Math.max(impact,speed)
     break
    }
   }
   return impact
  }
 }
 update(now:number){
  for(const pose of this.moving)if(!pose(now))this.moving.delete(pose)
 }
}

// A single mipmapped atlas per street tile carries both languages.
export function* streetBoards(atlas:Atlas,key:string,ox:number,oz:number,group:T.Group,damage:StreetSigns){
 const poles=group.userData.barriers as Barriers
 const signs:Sign[]=[]
 const positions:number[]=[],uv:number[]=[],indices:number[]=[]
 const boards:{x:number,z:number,name:string,second:string,kind:string}[]=[]
 const half=1.55
 function quad(x:number,y:number,z:number,dx:number,dz:number,width:number,height:number,slot=-1){
  const k=positions.length/3
  for(const [s,t] of [[-1,0],[1,0],[1,1],[-1,1]]){
   positions.push(x-ox+s*dx*width,y+t*height,z-oz+s*dz*width)
   uv.push(slot<0?.004:s<0?.009:.991,slot<0?.01:slot+(t?.025:.975))
  }
  indices.push(k,k+1,k+2,k,k+2,k+3)
 }
 function place(X:number,Z:number,s:Segment,side:number,name:string,second:string,kind:string){
  const {dx,dz}=s,lateral=(s.road[1]/2+half+1.12)*side
  for(const offset of [-18,18,-25,25,-11,11]){
   const x=X-dz*lateral+dx*offset,z=Z+dx*lateral+dz*offset
   if(boards.some(b=>(b.x-x)**2+(b.z-z)**2<(b.name===name?96:13)**2))continue
   const base=atlas.surface(x,z,-Infinity)
   if([-half,-1,0,1,half].some(v=>{
    const a=x-dz*v,b=z+dx*v
    return atlas.blocked(a,b)||atlas.water(a,b)||atlas.road(a,b).edge<.6||Math.abs(atlas.surface(a,b,-Infinity)-base)>1.15
   }))continue
   const start=positions.length/3,posts:Obstacle[]=[]
   for(const sign of [-1,1]){
    quad(x+dx*sign*.035,base+1.87,z+dz*sign*.035,dz*sign,-dx*sign,half,half*.5,boards.length)
    const a=x-dz*sign*1.07,b=z+dx*sign*1.07
    posts.push(poles.add(a,b,a,b,.064,base,base,base+2.64))
    quad(a,base-1.35,b,-dz,dx,.052,3.27)
    quad(a,base-1.35,b,dx,dz,.052,3.27)
   }
   signs.push({x,y:base,z,dx,dz,start,end:positions.length/3,posts})
   boards.push({x,z,name,second,kind})
   return
  }
 }
 // Dense urban tiles can contain thousands of sites and storefronts.
 let scanned=0
 // Anchor large fascia signs on the street-facing walls of mapped sites.
 for(const f of atlas.cells.get(key)??[]){
  if(++scanned%64===0)yield
  if(f[0]!=='b')continue
  const site=atlas.buildingSites.get(f)
  if(!site||site[2]===site[4])continue
  const [,,name,ml,kind]=site
  if(kind==='Church'&&/cathedral|basilica/i.test(name))continue
  const points:T.Vector2[]=[]
  for(let k=0;k<f[2].length;k+=2)points.push(new T.Vector2(f[2][k],f[2][k+1]))
  const area=T.ShapeUtils.area(points),side=area<0?1:-1
  const height=atlas.buildingHeight(f,kind,area)
  if(height<3.2||!siteHeight(kind,20))continue
  const mall=kind==='Mall',church=kind==='Church'
  const front=landmark(f)
  // Keep the clock, classroom galleries and timber verandah unobstructed.
  if(front&&['fort-school','sunrise','br-hospital','mgm'].includes(front.kind)){
   const a=points[front.face],b=points[(front.face+1)%points.length]
   const dir=b.clone().sub(a).normalize().multiplyScalar(side),mid=a.clone().lerp(b,.5)
   const base=atlas.foundation(f)-.1
   const [title,y,span,h,d]=front.kind==='fort-school'?['ഫോർട്ട് ഹൈസ്കൂൾ',2.3,6.6,.97,.23] as const:
    front.kind==='sunrise'?['SUNRISE',3.19,2.33,1.27,.72] as const:
    front.kind==='br-hospital'?['B.R. HOSPITAL',height+.16,7.23,1.13,.35] as const:
    ['MAR GREGORIOS MEMORIAL',3.42,3.44,.98,.22] as const
   quad(mid.x-dir.y*d,base+y,mid.y+dir.x*d,dir.x,dir.y,span,h,boards.length)
   boards.push({x:site[0],z:site[1],name:title,second:front.kind==='fort-school'?'':front.kind==='sunrise'?'EYE CARE HOSPITAL':front.kind==='mgm'?'SENIOR SECONDARY SCHOOL':'& Research Centre',kind:front.kind})
   if(boards.length>=18)break
   continue
  }
  if(front&&['dental','research','sjcet','thathampally','vadakkekara','palai-school','sleeva','aruvithura'].includes(front.kind))continue
  const walls=points.map((a,i)=>{
   const b=points[i===front?.face&&front.end?front.end:(i+1)%points.length],mid=a.clone().lerp(b,.5)
   return {mid,dir:b.clone().sub(a).normalize().multiplyScalar(side),width:a.distanceTo(b)}
  }).filter((w,k)=>w.width>4.8&&(!front||front.face===k)).sort((a,b)=>b.width-a.width)
  let faces=0
  for(const {mid,dir,width} of walls){
   if(faces>=(mall?5:1))break
   const road=atlas.frontage(mid.x,mid.y,112)
   if(!road||dir.x*(road.z-mid.y)-dir.y*(road.x-mid.x)<0)continue
   const kottayam=front?.kind==='kottayam-lulu'
   const span=Math.min(kottayam?8:mall?11:church?3.7:5.5,width*.43,height*1.25)
   if(kottayam)mid.addScaledVector(dir,width*.29)
   const h=atlas.foundation(f)+height
   const y=front?.kind==='ananthapuri'?h+.16:kottayam?h-span*.35:h-span*.5-(church?.45:mall?.25:0)
   quad(mid.x-dir.y*.58,y,mid.y+dir.x*.58,dir.x,dir.y,span,span*.5,boards.length)
   if(mall&&/lulu/i.test(name)&&width>18&&!/hypermarket/i.test(name)){
    quad(mid.x-dir.y*1.76,h-height+4.25,mid.y+dir.x*1.76,dir.x,dir.y,4,2,boards.length)
   }
   faces++
  }
  if(faces){
   const lulu=mall&&/lulu/i.test(name)
   boards.push({x:site[0],z:site[1],name:lulu?'LuLu MALL':name,second:ml||kind,kind})
  }
  if(boards.length>=18)break
 }
 for(const [x,z,name,ml,kind] of atlas.sites.get(key)??[]){
  if(boards.length>=30)break
  if(!siteTypes.has(kind)||name===kind)continue
  yield
  const road=atlas.frontage(x,z,110)
  if(!road)continue
  const side=(z-road.z)*road.s.dx-(x-road.x)*road.s.dz<0?-1:1
  place(road.x,road.z,road.s,side,name,ml&&ml!==name?ml:kind,kind)
 }
 yield
 // Identify actual junctions by shared endpoints and distinct bearings.
 const used=new Set<string>()
 for(const f of atlas.cells.get(key)??[]){
  if(++scanned%32===0)yield
  if(boards.length>=32)break
  if(f[0]!=='r'||!f[3]||f[2]&44||used.has(f[3]))continue
  const [x,z]=f[5],roads=atlas.at(x,z).roads
  const s=roads.find(s=>s.road===f&&s.index===0)
  if(!s||!roads.some(t=>t.road!==f&&!(t.road[2]&44)&&Math.abs(t.dx*s.dx+t.dz*s.dz)<.8&&
    (Math.hypot(t.x-x,t.z-z)<1||Math.hypot(t.x+t.dx*t.length-x,t.z+t.dz*t.length-z)<1)))continue
  const along=Math.min(16,s.length*.78)
  place(x+s.dx*along,z+s.dz*along,s,-1,f[3],atlas.locality(x,z)?.[2]??'Kerala','Road')
  used.add(f[3])
 }
 // Keep large route and institution signs at full resolution. Up to four
 // shop fascias fit in the same atlas space as one direction sign.
 const main=boards.length
 for(const f of atlas.cells.get(key)??[]){
  if(++scanned%32===0)yield
  if(f[0]!=='b')continue
  const store=atlas.storefront(f)
  if(!store)continue
  const {side,x,z,dx,dz,width,tenants}=store
  const bay=width/tenants.length,base=atlas.foundation(f)
  for(const [k,site] of tenants.entries()){
   if(boards.length>=main+128)break
   const mid=(k+.5)*bay,half=Math.min(3.9,bay*.5-.14)
   const [,,name,ml,kind]=site
   quad(x+dx*mid-side*dz*.19,base+2.17,z+dz*mid+side*dx*.19,dx*side,dz*side,half,.71,boards.length)
   boards.push({x:site[0],z:site[1],name,second:ml&&name!==ml?ml:kind,kind})
  }
  if(boards.length>=main+128)break
 }
 // Some mapped shopping blocks have no individual tenant nodes. Fit a
 // folded fabric awning to the street wall and use only the building's
 // recorded name or its actual street for the fascia.
 const shades:{x:number,y:number,z:number,dx:number,dz:number,half:number,depth:number,slot:number}[]=[]
 for(const f of atlas.cells.get(key)??[]){
  if(++scanned%32===0)yield
  if(boards.length>=main+128)break
  if(f[0]!=='b'||!['retail','shop','commercial','restaurant'].includes(f[3]??'')||
     atlas.storefront(f)||atlas.buildingSites.has(f)||!atlas.clearOfRoad(f)||atlas.parts(f)||landmark(f))continue
  const path=f[2]
  let signed=0
  for(let i=0,j=path.length-2;i<path.length;j=i,i+=2)signed+=path[j]*path[i+1]-path[j+1]*path[i]
  const side=signed<0?1:-1
  const height=atlas.buildingHeight(f,'',signed/2)
  if(height&&height<3.21)continue
  const bays=Math.max(1,Math.round((height||6.7)/3.35))
  const base=atlas.foundation(f)-.1
  const head=base+Math.min(2.46,((height||6.7)+.1)/bays*.78)-.09
  for(let i=0;i<path.length&&boards.length<main+128;i+=2){
   const j=(i+2)%path.length,ax=path[i],az=path[i+1],bx=path[j],bz=path[j+1]
   const width=Math.hypot(bx-ax,bz-az)
   if(width<4.6)continue
   const dx=side*(bx-ax)/width,dz=side*(bz-az)/width
   const x=(ax+bx)*.5,z=(az+bz)*.5,street=atlas.frontage(x,z,28)
   if(!street||dx*(street.z-z)-dz*(street.x-x)<street.d*.55)continue
   const depth=Math.min(1.34,atlas.facadeDepth(ax,az,bx,bz))
   if(depth<1.02||atlas.blocked(x-depth*dz,z+depth*dx))continue
   const name=f[7]||street.s.road[3]
   if(!name)continue
   const kind=f[3]==='restaurant'?'Restaurant':'Shop'
   const slot=boards.length
   const second=f[7]?street.s.road[3]:(atlas.locality(x,z)?.[3]||'')
   boards.push({x,z,name,second,kind})
   const half=Math.min(3.2,width*.48)
   quad(x-dz*.26,head+.012,z+dx*.26,dx,dz,half,.54,slot)
   shades.push({x,y:head+.01,z,dx,dz,half:width*.49,depth,slot})
  }
 }
 if(!boards.length)return
 const canvas=document.createElement('canvas')
 const cells=main+Math.ceil((boards.length-main)/4),cols=cells>32?2:1
 canvas.width=512*cols;canvas.height=128*Math.ceil(cells/cols)
 function slot(i:number){
  const small=i>=main,sub=small?(i-main)%4:0
  const cell=small?main+Math.floor((i-main)/4):i
  return [(cell%cols)*512+(sub%2)*256,Math.floor(cell/cols)*128+Math.floor(sub/2)*64,small?.5:1]
 }
 // The upper and lower hems use two solid swatches from that same
 // shop's lettering atlas. No photograph is projected onto a facade.
 for(const {x,y,z,dx,dz,half,depth,slot} of shades){
  if(++scanned%12===0)yield
  const point=(u:number,d:number,h:number)=>[x+dx*u-dz*d-ox,y+h,z+dz*u+dx*d-oz]
  const stripes=Math.ceil(half*2/.48)|1
  for(let j=0;j<stripes;j++){
   const l=half*(2*j/stripes-1),r=half*(2*(j+1)/stripes-1)
   const first=positions.length/3
   for(const [d,h] of [[.19,0],[depth,-.22],[depth,-.36]]){
    positions.push(...point(l,d,h),...point(r,d,h))
    const u=j%2?.958:.042
    uv.push(u,slot+.5,u+.009,slot+.5)
   }
   for(const n of [first,first+2])indices.push(n,n+1,n+2,n+1,n+3,n+2)
  }
 }
 const c=canvas.getContext('2d')!
 for(const [i,{name,second,kind}] of boards.entries()){
  if(i%8===7)yield
  c.save()
  const [col,row,size]=slot(i)
  c.translate(col,row);c.scale(size,size)
  const y=0
  if(i>=main){
   const style=trade(kind)
   const ink=kind==='Post Office'?'#ac202a':style.index===13?
    ['#243856','#983d4f','#25494d','#4f3886','#376330'][name.charCodeAt(0)%5]:style.ink
   const accent=style.accent
   c.fillStyle=ink;c.fillRect(0,0,512,128)
   c.fillStyle=accent
   if(style.index%3===1){
    c.fillRect(0,0,512,8);c.fillRect(0,120,512,8)
   }else if(style.index%3===2){
    c.strokeStyle=accent;c.lineWidth=4;c.strokeRect(9,9,494,110)
   }else{
    c.beginPath();c.moveTo(0,128);c.lineTo(0,97);c.lineTo(512,118);c.lineTo(512,128);c.fill()
   }
   c.textAlign='center'
   c.font='800 54px Manrope, "Noto Sans Malayalam", sans-serif'
   c.fillStyle='#fffdf2';c.fillText(name,256,60,472)
   c.font='700 32px Manrope, "Noto Sans Malayalam", sans-serif'
   c.fillStyle=accent;c.fillText(second,256,99,435)
   c.fillStyle=ink;c.fillRect(13,49,20,30)
   c.fillStyle='#fff0ce';c.fillRect(483,49,20,30)
   c.restore()
   continue
  }
  if(['fort-school','sunrise','br-hospital','mgm'].includes(kind)){
   const fort=kind==='fort-school'
   c.fillStyle=fort?'#17253b':'#fff9e2';c.fillRect(0,0,512,128)
   c.textAlign='center';c.font=fort?'900 84px "Noto Sans Malayalam", sans-serif':'900 52px Manrope, sans-serif'
   c.fillStyle=fort?'#fffaeb':kind==='br-hospital'?'#165445':kind==='sunrise'?'#d05c17':'#221b16'
   c.fillText(name,256,fort?91:61,475)
   c.fillStyle='#192541';c.font='800 36px Manrope, sans-serif'
   c.fillText(second,256,105,480)
   c.restore()
   continue
  }
  if(name==='LuLu MALL'){
   c.fillStyle='#173448';c.fillRect(0,y,512,128)
   c.textAlign='center';c.font='italic 800 72px Manrope, sans-serif'
   c.fillStyle='#fffeef';c.fillText(name,256,y+89,453);c.restore()
   continue
  }
  c.fillStyle=kind==='Bus stand'?'#842228':kind==='Road'?'#006245':
   kind==='Church'?'#54352d':kind==='Hospital'?'#126465':kind==='Mall'?'#6d2442':'#133c63'
  c.fillRect(0,y,512,128)
  c.strokeStyle='#f9f6ee';c.lineWidth=3;c.strokeRect(9,y+8,494,112)
  c.textAlign='center'
  c.font='800 40px Manrope, "Noto Sans Malayalam", sans-serif'
  c.fillStyle='#ffffff';c.fillText(name,256,y+58,465)
  c.font='600 29px Manrope, "Noto Sans Malayalam", sans-serif'
  c.fillStyle='#ffe9b1';c.fillText(second,256,y+101,458);c.restore()
 }
 for(let i=0;i<uv.length;i+=2){
  const id=Math.floor(uv[i+1])
  const [x,y,size]=slot(id)
  uv[i]=(x+uv[i]*512*size)/canvas.width
  uv[i+1]=1-(y+(uv[i+1]-id)*128*size)/canvas.height
 }
 const map=new T.CanvasTexture(canvas)
 map.colorSpace=T.SRGBColorSpace;map.anisotropy=8
 const material=new T.MeshStandardMaterial({map,side:T.DoubleSide,roughness:.48,
  roughnessMap:finishes.paint.roughnessMap,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.115})
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
 geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geometry.setIndex(indices);geometry.computeVertexNormals()
 if(signs.length)damage.attach(group,geometry,signs,ox,oz)
 geometry.addEventListener('dispose',()=>{map.dispose();material.dispose()})
 const board=new T.Mesh(geometry,material)
 board.name='Local signs'
 board.receiveShadow=true
 group.add(board)
}
