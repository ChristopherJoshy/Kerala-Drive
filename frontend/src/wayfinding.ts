import * as T from 'three/webgpu'
import {Atlas,siteTypes,siteHeight,type Segment} from './map.ts'
import {landmark} from './landmarkFronts.ts'
import {finishes} from './materials.ts'
import type {Barriers} from './contact.ts'

// A single mipmapped atlas per street tile carries both languages.
export function* streetBoards(atlas:Atlas,key:string,ox:number,oz:number,group:T.Group){
 const poles=group.userData.barriers as Barriers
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
   for(const sign of [-1,1]){
    quad(x+dx*sign*.035,base+1.87,z+dz*sign*.035,dz*sign,-dx*sign,half,half*.5,boards.length)
    const a=x-dz*sign*1.07,b=z+dx*sign*1.07
    poles.add(a,b,a,b,.064,base,base,base+2.64)
    quad(a,base-1.35,b,-dz,dx,.052,3.27)
    quad(a,base-1.35,b,dx,dz,.052,3.27)
   }
   boards.push({x,z,name,second,kind})
   return
  }
 }
 // Anchor large fascia signs on the street-facing walls of mapped sites.
 for(const f of atlas.cells.get(key)??[]){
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
  const road=atlas.frontage(x,z,110)
  if(!road)continue
  const side=(z-road.z)*road.s.dx-(x-road.x)*road.s.dz<0?-1:1
  place(road.x,road.z,road.s,side,name,ml&&ml!==name?ml:kind,kind)
 }
 yield
 // Identify actual junctions by shared endpoints and distinct bearings.
 const used=new Set<string>()
 for(const f of atlas.cells.get(key)??[]){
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
 if(!boards.length)return
 const canvas=document.createElement('canvas')
 const cells=main+Math.ceil((boards.length-main)/4),cols=cells>32?2:1
 canvas.width=512*cols;canvas.height=128*Math.ceil(cells/cols)
 function slot(i:number){
  const small=i>=main,sub=small?(i-main)%4:0
  const cell=small?main+Math.floor((i-main)/4):i
  return [(cell%cols)*512+(sub%2)*256,Math.floor(cell/cols)*128+Math.floor(sub/2)*64,small?.5:1]
 }
 const c=canvas.getContext('2d')!
 for(const [i,{name,second,kind}] of boards.entries()){
  if(i%8===7)yield
  c.save()
  const [col,row,size]=slot(i)
  c.translate(col,row);c.scale(size,size)
  const y=0
  if(i>=main){
   const ink=kind==='Clinic'||kind==='Pharmacy'?'#08695e':kind==='Bank'?'#164987':
    kind==='Bakery'||kind==='Restaurant'||kind==='Cafe'?'#8b3020':
    kind==='Jewellery'||kind==='Clothing'?'#5c2434':kind==='Post Office'?'#a22025':
    ['#1c3948','#493343','#25494d','#343949','#365531'][name.charCodeAt(0)%5]
   const accent=kind==='Clinic'||kind==='Pharmacy'?'#c8f2df':'#ffda86'
   c.fillStyle=ink;c.fillRect(0,0,512,128)
   c.fillStyle=accent;c.fillRect(0,111,512,6)
   c.textAlign='center'
   c.font='800 52px Manrope, "Noto Sans Malayalam", sans-serif'
   c.fillStyle='#fffdf2';c.fillText(name,256,58,482)
   c.font='700 32px Manrope, "Noto Sans Malayalam", sans-serif'
   c.fillStyle=accent;c.fillText(second,256,99,470)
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
 geometry.addEventListener('dispose',()=>{map.dispose();material.dispose()})
 const board=new T.Mesh(geometry,material)
 board.name='Local signs'
 board.receiveShadow=true
 group.add(board)
}
