import clip,{type Polygon,type Ring} from 'polygon-clipping'
import {Satellite} from './satellite.ts'
import {gameURL} from './gameOrigin.ts'
import {worldClock} from './clock.ts'
import {streamCells} from './driveStreaming.ts'
export type Town=[x:number,z:number,name:string,ml:string,rank:number]
export type Site=[x:number,z:number,name:string,ml:string,kind:string,aliases:string,district:string,source?:string,directoryPin?:boolean]
export function directoryLink(source?:string){
 if(!source)return
 if(/^\d{5}$/.test(source))return {label:'KITE · School '+source,url:'https://maps.kite.kerala.gov.in/ui/map/school/'+source}
 if(/^Q[1-9]\d*$/.test(source))return {label:'Wikidata · '+source,url:'https://www.wikidata.org/wiki/'+source}
 if(source==='sha-private'||source==='sha-public')return {label:'Kerala State Health Agency',url:'https://sha.kerala.gov.in/?page_id='+(source==='sha-private'?1509:1507)}
}
type Plot=[kind:string,x:number,z:number,X:number,Z:number,ring:number[],holes:number[][]]
type Trees=Record<string,[number,number,'tree'|'palm',number][]>
export const siteTypes=new Set(['Church','College','School','Petrol pump','Garage','Charging station','Mall','Hospital','Bus stand','Railway station','Landmark','Temple','Mosque','Airport'])
// A shop pin is evidence of a tenant, not an additional building. Limit
// inferred entrances to ground-floor uses on a surveyed street frontage.
const frontageTypes=new Set(['Shop','Grocery','Restaurant','Cafe','Bank','Bakery','Clothing','Clinic','Pharmacy',
 'Supermarket','Salon','Jewellery','Mobile shop','Electronics','Hardware','Bookshop','Optician','Post Office',
 'Government office','Education office','Library','Hotel','Childcare'])
// OSM can label both the building and a tenant node ("PJJ Super Market"
// and "PJJ"). Merge local spelling variants only on the same footprint.
function sameTenant(a:Site,b:Site){
 const name=(s:Site)=>normalize(s[2]).replace(/([a-z])\1+/g,'$1').replace(/\b(super ?market|restaurant|hotel|textiles)\b/g,'').trim()
 const x=name(a),y=name(b)
 if(!x||!y)return normalize(a[2])===normalize(b[2])
 if(x===y||x.startsWith(y+' ')||y.startsWith(x+' ')||x.startsWith(y+',')||y.startsWith(x+','))return true
 if(a[4]!==b[4]||Math.min(x.length,y.length)<8||Math.abs(x.length-y.length)!==1)return false
 let k=0
 while(x[k]===y[k])k++
 return x.slice(k+Number(x.length>y.length))===y.slice(k+Number(y.length>x.length))
}
const premises=new Set(['','yes','shop','commercial','retail','restaurant','cafe','bank','clothes','pharmacy',
 'doctors','clinic','fast_food','ice_cream','supermarket','office','government','public','public_building',
 'post_office','hotel','library','childcare'])
export type Storefront={face:number,x:number,z:number,dx:number,dz:number,width:number,side:number,depth:number,tenants:Site[]}
type Boundary=[finish:'stone'|'plaster'|'brick'|'wood'|'rail',height:number,path:number[]]
export function siteColour(kind:string){
 return kind==='Church'?'#f7e2b8':kind==='Hospital'?'#ff828b':
  kind==='Petrol pump'||kind==='Garage'||kind==='Charging station'?'#7be4b3':
  kind==='School'||kind==='College'?'#9ddaff':kind==='Bus stand'?'#ffba75':'#dac8ff'
}
const normalize=(v:string)=>v.toLowerCase().replace(/[’'.-]/g,'').replace(/\s+/g,' ').trim()
export function findSites(sites:Map<string,Site[]>,query:string,from:Point){
 const q=normalize(query).replace(/\bchurches\b/,'church').replace(/\b(college|school|hospital|garage|pump|mall|stand)s\b/g,'$1')
 if(q.length<2)return []
 // School codes are unique within Sametham. A direct lookup also avoids
 // matching the same five digits inside unrelated eleven-digit UDISE IDs.
 if(/^\d{5}$/.test(q)){
  for(const list of sites.values())for(const s of list)if(s[7]===q)return [s]
 }
 const words=q.split(' ').filter(Boolean)
 if(!words.length)return []
 const whole=words.filter(w=>w==='pala'||w==='palai'||w==='ksrtc')
 // Search the longest term first. Avoid allocating five lowercase strings
 // per site or rejecting abbreviations such as K.S.R.T.C. before scoring.
 const first=words.reduce((a,b)=>b.length>a.length?b:a)
 const match=new RegExp(Array.from(first,c=>'\\u{'+c.codePointAt(0)!.toString(16)+'}').join("[’'.-]*"),'iu')
 const category=[...siteTypes,...frontageTypes].map(t=>t.toLowerCase()).find(t=>(' '+q+' ').includes(' '+t+' '))
 const result:{s:Site,score:number}[]=[]
 for(const list of sites.values())for(const s of list){
  if(!(s[7]&&match.test(s[7]))&&!match.test(s[2])&&!match.test(s[3])&&!match.test(s[4])&&!match.test(s[5])&&!match.test(s[6]))continue
  const name=normalize(s[2]),kind=s[4].toLowerCase()
  const text=name+' '+s[3]+' '+kind+' '+normalize(s[5])+' '+s[6].toLowerCase()+' '+(s[7]?.toLowerCase()??'')
  if(!words.every(w=>text.includes(w)))continue
  if(whole.length&&!whole.every(w=>text.split(/[ ,()/]/).includes(w)))continue
  const distance=Math.hypot(s[0]-from.x,s[1]-from.z)
  const score=(category&&kind!==category?8:0)+(name===kind||name===category?6:name===q?-10:name.startsWith(q)?-5:name.includes(q)?-2:0)
   +(kind==='building'?2:0)+(name.includes('cathedral')||name.includes('international shopping mall')?-1.4:0)
   -(kind==='bus stand'&&words.includes('ksrtc')?3:0)-(words.includes(kind)?1:0)
   -(words.every(w=>name.includes(w))?1:0)
   -(name===q&&s[7]?0.1:0)
   +Math.log1p(distance/1500)
  if(result.length===10&&score>=result[9].score)continue
  result.push({s,score})
  result.sort((a,b)=>a.score-b.score)
  if(result.length>10)result.pop()
 }
 return result.map(r=>r.s)
}
export type Overview={
 state:number[][],districts:Record<string,number[][]>,towns:Town[],
 highways:number[][],major:number[][],minor:number[][],local:number[][],
 coast:number[][],rivers:number[][],lakes:number[][]
}
export function coordinates({x,z}:Point){
 const lat=10-z/110610,lon=x/(111330*Math.cos(lat*rad))+76
 return lat.toFixed(5)+'° N  '+lon.toFixed(5)+'° E'
}
// Accept decimal GPS pairs and the north/east format printed on a pin.
// Check the district boundary separately before offering a destination.
export function gpsPoint(query:string){
 const match=/^\s*(\d{1,2}(?:\.\d+)?)\s*(?:°\s*)?n?(?:\s*,\s*|\s+)(\d{1,3}(?:\.\d+)?)\s*(?:°\s*)?e?\s*$/i.exec(query)
 if(!match)return
 const lat=Number(match[1]),lon=Number(match[2])
 if(lat>90||lon>180)return
 return xy(lat,lon)
}
export const start=()=>xy(10.099304,77.114137)
export const rad=Math.PI/180
export const xy=(lat:number,lon:number)=>({x:(lon-76)*111330*Math.cos(lat*rad),z:(10-lat)*110610})
export type Point={x:number,z:number}
export type Waterfall=[x:number,z:number,name:string,height:number]
export const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(v,b))
export const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z)
export const cell=(v:number)=>Math.floor(v/1024)
type RoofSurvey={height?:number,measured?:boolean,levels?:number,azimuth?:number,shape?:string}
type Architecture=[roof:string,wall:string,rise:number,orientation:string,x?:number|null,z?:number|null,survey?:RoofSurvey]
// All points in a part are x, z, height above a common foundation.
export type BuildingPart=[base:number,wallColour:string,roofColour:string,wallMaterial:string,roofMaterial:string,rim:number[],planes:number[][]]
type Survey=[width:number,lanes:number,markings:number]
export type Road=[kind:'r',width:number,flags:number,name:string,id:number,points:number[]]&{widths?:Map<number,number>}
export type Poly=['o'|'w'|'f'|'a'|'t'|'i'|'e'|'u'|'yard',number[][]]
export type House=['b',number,number[],use?:string,roof?:string,wallColour?:string,roofColour?:string,name?:string,courtyards?:number[][]]
export function openShelter(h:House){
 return h[3]==='roof'||h[3]==='carport'||h[3]==='shelter'||h[3]==='bicycle_parking'
}
export function buildingKind(h:House,site?:Site){
 switch(h[3]){
  case 'church':case 'chapel':case 'cathedral':case 'basilica':return 'Church'
  case 'kindergarten':case 'school':return 'School'
  case 'college':case 'university':return 'College'
  case 'hospital':return 'Hospital'
  case 'bus_station':return 'Bus stand'
  case 'car_repair':return 'Garage'
  case 'mall':return 'Mall'
  default:return site?.[4]??''
 }
}
export function siteHeight(kind:string,scale:number){
 if(kind==='Church')return clamp(scale*.53,5.2,14)
 if(kind==='Mall')return clamp(scale*.44,8,24)
 if(kind==='Garage')return 4.6
 if(kind==='Hospital')return clamp(Math.round(scale/8),1,6)*3.7
 if(kind==='School'||kind==='College')return clamp(Math.round(scale/9),1,3)*3.6
 if(kind==='Bus stand')return 5.8
 return 0
}
export type Stream=['s',number,number[]]
export type Feature=Road|Poly|House|Stream|['p',number,number,string,string]
export type Segment={x:number,z:number,dx:number,dz:number,length:number,road:Road,index:number}
export type Edge={x:number,z:number,dx:number,dz:number,length:number}
type Area={shape:Poly|House,minX:number,maxX:number,minZ:number,maxZ:number}
export type Stop=[number,number,string,string]
export function signalPhase(dx:number,dz:number,now=worldClock.now()){
 const phase=(now/1000+(Math.abs(dx)>Math.abs(dz)?24:0))%48
 return phase<20?2:phase<23?1:0
}
type Bucket={stops:Stop[],roads:Segment[],streams:(Edge&{width:number,source:Stream})[],areas:Area[]}
const key=(i:number,j:number)=>i*50000+j
const bin=(x:number)=>Math.floor(x/32)
const empty:Bucket={stops:[],roads:[],streams:[],areas:[]}
// Width at a station along the segment. The base survey stays intact.
export function roadWidth(road:Road,index:number,t=0){
 const widths=road.widths
 if(!widths)return road[1]
 const a=widths.get(index)??road[1],b=widths.get(index+2)??road[1]
 return a+(b-a)*t
}
// Only variable-width approaches need a filled outline on the atlas.
// Use the same bounded miter as the road mesh, including on sharp turns.
export function roadOutline(road:Road){
 const p=road[5],outline:number[]=[]
 for(const side of [1,-1]){
  for(let i=side>0?0:p.length-2;i>=0&&i<p.length;i+=2*side){
   const x=p[i],z=p[i+1],prev=i===0?i:i-2,next=i===p.length-2?i:i+2
   const l=Math.hypot(x-p[prev],z-p[prev+1])||1,r=Math.hypot(p[next]-x,p[next+1]-z)||1
   const a=(x-p[prev])/l,b=(z-p[prev+1])/l,c=(p[next]-x)/r,d=(p[next+1]-z)/r
   const scale=side*roadWidth(road,i)*.5/Math.max(.8,1+a*c+b*d)
   outline.push(x-(b+d)*scale,z+(a+c)*scale)
  }
 }
 outline.push(outline[0],outline[1])
 return outline
}
// Match only opposite ends of consecutive ways. A flyover crossing the
// street or a side road branching away must never narrow the approach.
function joinBridge(s:Segment,others:Segment[],index:number){
 const path=s.road[5],x=path[index],z=path[index+1]
 const dir=index===s.index?1:-1
 for(const b of others){
  if(!((b.road[2]^s.road[2])&4)||(s.road[2]|b.road[2])&40)continue
  const other=b.road[5]
  const sign=b.x===x&&b.z===z?1:other[b.index+2]===x&&other[b.index+3]===z?-1:0
  if(sign*dir*(s.dx*b.dx+s.dz*b.dz)>-.86)continue
  const approach=s.road[2]&4?b:s,deck=approach===s?b:s
  const at=approach===s?index:b.index+(sign<0?2:0)
  if(at!==0&&at!==approach.road[5].length-2)continue
  if(approach.road[1]<=deck.road[1])continue
  const widths=approach.road.widths??=new Map()
  const points=approach.road[5],step=at===0?2:-2
  // Carry the taper through short survey segments, limiting each side
  // to 1 m of lateral travel per 5 m driven. Keep all grade stations.
  let w=deck.road[1]
  for(let k=at;k>=0&&k<points.length&&w<approach.road[1];k+=step){
   widths.set(k,Math.min(widths.get(k)??Infinity,w))
   const next=k+step
   if(next<0||next>=points.length)break
   w+=.4*Math.hypot(points[next]-points[k],points[next+1]-points[k+1])
  }
 }
}
// Remote atlas previews do not use the driving collision index. Connect
// matching ends within their own tile without indexing buildings or yards.
function previewBridges(tile:Feature[]){
 const decks=new Map<string,Segment[]>()
 function end(road:Road,i:number):Segment{
  const path=road[5],x=path[i],z=path[i+1],dx=path[i+2]-x,dz=path[i+3]-z,length=Math.hypot(dx,dz)||1
  return {road,x,z,dx:dx/length,dz:dz/length,length,index:i}
 }
 for(const road of tile)if(road[0]==='r'&&road[2]&4){
  const p=road[5]
  for(const k of [0,p.length-2]){
   const key=p[k]+','+p[k+1],list=decks.get(key)??[]
   list.push(end(road,k?k-2:0));decks.set(key,list)
  }
 }
 if(decks.size)for(const road of tile)if(road[0]==='r'&&!(road[2]&44)){
  const p=road[5]
  for(const k of [0,p.length-2]){
   const others=decks.get(p[k]+','+p[k+1])
   if(others)joinBridge(end(road,k?k-2:0),others,k)
  }
 }
}
export function project(e:Edge,x:number,z:number) {
 const t=clamp((x-e.x)*e.dx+(z-e.z)*e.dz,0,e.length)
 const px=e.x+e.dx*t,pz=e.z+e.dz*t
 return {x:px,z:pz,d:Math.hypot(x-px,z-pz),t}
}
export function inside(p:number[],x:number,z:number,stride=2){
 let hit=false
 for(let i=0,j=p.length-stride;i<p.length;j=i,i+=stride){
  if((p[i+1]>z)!=(p[j+1]>z)&&x<(p[j]-p[i])*(z-p[i+1])/(p[j+1]-p[i+1])+p[i])hit=!hit
 }
 return hit
}
// Vertex tests alone miss footprints that cross each other like a plus sign,
// or a detection containing a whole smaller mapped building.
function intersects(p:number[],q:number[]){
 for(let i=0,j=q.length-2;i<q.length;j=i,i+=2){
  const x=q[j],z=q[j+1],dx=q[i]-x,dz=q[i+1]-z
  if(inside(p,x,z))return true
  for(let a=0,b=p.length-2;a<p.length;b=a,a+=2){
   const u=p[b]-x,v=p[b+1]-z,du=p[a]-p[b],dv=p[a+1]-p[b+1]
   const den=dx*dv-dz*du
   if(!den)continue
   const t=(u*dv-v*du)/den,s=(u*dz-v*dx)/den
   if(t>0&&t<1&&s>0&&s<1)return true
  }
 }
 return false
}
export function contains(a:Area,x:number,z:number){
 if(x<a.minX||x>a.maxX||z<a.minZ||z>a.maxZ)return false
 if(a.shape[0]==='b')return inside(a.shape[2],x,z)&&!a.shape[8]?.some(p=>inside(p,x,z))
 return a.shape[1].reduce((v,p)=>inside(p,x,z)!==v,false)
}
export function segments(line:number[],cb:(s:Edge,i:number)=>void){
 for(let i=0;i<line.length-2;i+=2){
  const x=line[i],z=line[i+1],dx=line[i+2]-x,dz=line[i+3]-z,length=Math.hypot(dx,dz)
  if(length>.01)cb({x,z,dx:dx/length,dz:dz/length,length},i)
 }
}
// Leave mapped centrelines, distances and paths intact. Give two-way roads
// passing clearance for buses, and never narrow an existing wider carriageway.
export function drivingWidth(width:number,flags:number,survey?:Survey){
 // Widen the carriageway once, before indexing, clipping buildings or
 // baking. Bridge decks and footpaths keep their original clearance.
 return (flags&12?1:2)*baseWidth(width,flags,survey)
}
function baseWidth(width:number,flags:number,survey?:Survey){
 if(survey?.[0])return survey[0]
 if(survey?.[1]&&!(flags&8))return survey[1]*3.25
 if(flags&8)return width
 if(flags&1)return Math.max(width,flags&16?7.6:9.4)
 if(width<3.5)return Math.max(width,3.9)
 return Math.max(width,flags&16?4.8:6.4)
}
export function laneOffset(width:number,flags:number){
 return flags&16&&width<10?0:width*.235
}
export const valiyazheekkal=691681452
export type Deck={length:number,stations:number[],a:number,b:number,arch:boolean}
// A station is the distance along the whole structure, including preceding
// ways and cells. Reverse-digitised pieces have decreasing station numbers.
export function bridgeDeck(road:Road,profile:number[]|undefined,height:(x:number,z:number)=>number):Deck{
 const path=road[5],stations=[0]
 let direction=1
 if(profile){
  for(let i=6;i<profile.length;i+=3){
   if(profile[i]===path[0]&&profile[i+1]===path[1]){
    stations[0]=profile[i+2];direction=profile[5];break
   }
  }
 }
 for(let i=2;i<path.length;i+=2)
  stations.push(stations.at(-1)!+direction*Math.hypot(path[i]-path[i-2],path[i+1]-path[i-1]))
 const [sx,sz,ex,ez,length]=profile??[path[0],path[1],path.at(-2)!,path.at(-1)!,stations.at(-1)!]
 return {length,stations,a:height(sx,sz),b:height(ex,ez),arch:road[4]===valiyazheekkal}
}
export function station(deck:Deck,index:number,along:number){
 const start=deck.stations[index/2]
 return start+(deck.stations[index/2+1]<start?-along:along)
}
// Rounded vertical curves ease into a constant-grade climb and a level crest.
// The terrain raster represents land, not the elevation of the bridge deck.
export function deckHeight(deck:Deck,at:number,ground:number){
 const {a,b,length,arch}=deck
 const s=clamp(at,0,length)
 if(s<.0001)return a
 if(s>length-.0001)return b
 const run=arch?(length-330)/2:Math.min(length*.45,190)
 const t=Math.min(1,Math.min(s,length-s)/run)
 const ease=(t<.2?2.5*t*t:t>.8?.8-2.5*(1-t)**2:t-.1)/.8
 const baseline=a+(b-a)*(s/length)
 // Valiyazheekkal has a reported deck 15 m above estuary water and three
 // 110 m central spans. Elsewhere estimate rise, limiting ramp gradients.
 const rise=Math.min(run*.053,7.4)
 const center=arch?15:length>900?Math.max(baseline,ground)+rise:baseline+rise
 return baseline+(center-baseline)*ease
}
export type Spillway={x:number,z:number,dx:number,dz:number,run:number,low:number,high:number,drop:number}
export function spillLevel(p:Spillway,t:number){
 const approach=clamp((t+96)/96,0,1)
 const fall=clamp(t/p.run,0,1)
 return p.high-(p.high-p.low-p.drop)*approach-p.drop*fall*fall
}
export function downhill(map:Atlas,x:number,z:number){
 const gx=map.height(x-34,z)-map.height(x+34,z),gz=map.height(x,z-34)-map.height(x,z+34)
 const slope=Math.hypot(gx,gz)
 const river=map.at(x,z).streams.slice().sort((a,b)=>project(a,x,z).d-project(b,x,z).d)[0]
 if(river&&project(river,x,z).d<river.width/2+4){
  const sign=river.dx*gx+river.dz*gz<0?-1:1
  return {dx:sign*river.dx,dz:sign*river.dz}
 }
 return {dx:slope?gx/slope:1,dz:slope?gz/slope:0}
}
// Both the offline raster and the overlapping streaming tiles sample
// pixel centres in Web Mercator at zoom 12.
const reliefPixels=256*4096
function reliefPixel(x:number,z:number){
 const lat=(10-z/110610)*rad
 return {u:(x/(111330*Math.cos(lat))+256)*reliefPixels/360-.5,
  v:(1-Math.asinh(Math.tan(lat))/Math.PI)*(reliefPixels/2)-.5}
}
export class Atlas{
 readonly read:(path:string,priority?:number)=>Promise<Response>
 private tiled=false
 constructor(read:(path:string,priority?:number)=>Promise<Response>=path=>fetch(gameURL(path)),tiled=false){
  this.read=read;this.tiled=tiled
 }
 private grades=new Int32Array(0)
 private elevations=new WeakMap<Road,number[]>()
 private vertexHeight(x:number,z:number){
  // Binary search the compact sorted triples once per road vertex. Avoid
  // allocating a statewide JS Map on memory-constrained phones.
  const a=Math.round(x*10),b=Math.round(z*10),g=this.grades
  let lo=0,hi=g.length/3
  while(lo<hi){
   const mid=(lo+hi)>>>1,i=mid*3
   if(g[i]===a&&g[i+1]===b)return g[i+2]/100
   if(g[i]<a||g[i]===a&&g[i+1]<b)lo=mid+1
   else hi=mid
  }
  return this.height(x,z)
 }
 private async loadGrades(){
  const r=await this.read('/grades.gz')
  if(!r.ok||!r.body)throw Error('Missing road grades')
  const levels=new Int32Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  if(levels.length%3)throw Error('Invalid road grades')
  this.grades=levels
 }
 private bridges:Record<string,number[]>={}
 private decks=new WeakMap<Road,Deck>()
 stops=new Map<string,Stop[]>()
 falls:Waterfall[]=[]
 sites=new Map<string,Site[]>();
 *nearSites(x:number,z:number,range:number){
  for(let i=cell(x-range);i<=cell(x+range);i++)for(let j=cell(z-range);j<=cell(z+range);j++){
   const list=this.sites.get(i+'_'+j)
   if(list)for(const s of list)if(Math.abs(s[0]-x)<=range&&Math.abs(s[1]-z)<=range)yield s
  }
 }
 private plots:Record<string,Plot[]>={}
 private campuses:Record<string,Plot[]>={}
 // Apply a surveyed compound only to unnamed, unclassified wings fully
 // inside it. Keep houses, hostels, shops and neighbouring lots intact.
 private campusWing(h:House){
  if(h[3]||h[7])return
  const p=h[2],x=p[0],z=p[1]
  const plots=this.campuses[cell(x)+'_'+cell(z)]
  if(!plots)return
  let area=0
  for(let i=2;i<p.length;i+=2)area+=(p[i-2]-x)*(p[i+1]-z)-(p[i]-x)*(p[i-1]-z)
  if(Math.abs(area)<150)return
  for(const [kind,l,t,r,b,outer,holes] of plots){
   if(x<l||x>r||z<t||z>b||!inside(outer,x,z)||intersects(p,outer))continue
   if(holes.some(hole=>inside(hole,x,z)||intersects(p,hole)))continue
   h[3]=kind
   return
  }
 }
 trees:Trees={}
 readonly buildingSites=new WeakMap<House,Site>()
 private newCells=new Set<string>()
 private supplemental=new Set<string>()
 private pendingHouses=new Map<string,House[]>()
 private clearances=new WeakMap<House,boolean>()
 // Paving projects beyond a centreline buffer on the outside of a
 // bend. Include the bounded miter, and the actual width of a bridge's
 // footway and parapet, when fitting walls, balconies and canopies.
 private buildingRadius(s:Segment,end:boolean){
  const i=s.index+(end?2:0),path=s.road[5],j=i+(end?2:-2)
  const width=roadWidth(s.road,i)/2+(s.road[2]&4?this.footway(s.road)+.14:0)
  if(j<0||j>=path.length)return width
  const x=path[j]-path[i],z=path[j+1]-path[i+1]
  const dot=(end?1:-1)*(x*s.dx+z*s.dz)/(Math.hypot(x,z)||1)
  return width*Math.max(1,Math.sqrt(Math.max(0,2+2*dot))/Math.max(.8,1+dot))
 }
 private buildingGap(s:Segment,x:number,z:number){
  const p=project(s,x,z),u=p.t/s.length
  let gap=p.d-roadWidth(s.road,s.index,u)/2
  if(gap>12)return gap
  if(s.road[2]&4)gap-=this.footway(s.road)+.14
  return Math.min(gap,Math.hypot(x-s.x,z-s.z)-this.buildingRadius(s,false),
   Math.hypot(x-s.x-s.dx*s.length,z-s.z-s.dz*s.length)-this.buildingRadius(s,true))
 }
 facadeDepth(x:number,z:number,X:number,Z:number){
  const n=Math.max(1,Math.ceil(Math.hypot(X-x,Z-z)/1.5))
  let gap=Infinity
  for(let i=0;i<=n;i++){
   const u=x+(X-x)*i/n,v=z+(Z-z)*i/n
   for(const s of this.at(u,v).roads)if(!(s.road[2]&8))gap=Math.min(gap,this.buildingGap(s,u,v))
  }
  return Math.max(0,gap-.28)
 }
 // Use the widened road footprint for both visual and collision filtering.
 // Sample entire walls, including those spanning a lane between corners.
 clearOfRoad(house:House){
  if(openShelter(house))return true
  const saved=this.clearances.get(house)
  if(saved!==undefined)return saved
  const margin=['shop','commercial','retail','restaurant'].includes(house[3]??'')?1.55:.55
  // An upper floor can overhang an access lane. Test each section that
  // could reach a vehicle, without the extra space for generated awnings.
  const parts=this.parts(house)
  const clear=parts?parts.every(part=>this.sectionClear(part)):this.wallClear(house[2],2,margin)&&!house[8]?.some(p=>!this.wallClear(p,2,margin))
  this.clearances.set(house,clear)
  return clear
 }
 private sectionClear([base,,,,,rim]:BuildingPart){
  return base>=3.4||this.wallClear(rim,3,.12)
 }
 private wallClear(p:number[],stride:number,margin:number){
  for(let i=0,j=p.length-stride;i<p.length;j=i,i+=stride){
   const dx=p[i]-p[j],dz=p[i+1]-p[j+1]
   const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/1.8))
   for(let a=0;a<n;a++){
    const x=p[j]+dx*a/n,z=p[j+1]+dz*a/n
    for(const s of this.at(x,z).roads){
     if(s.road[2]&8)continue
     if(this.buildingGap(s,x,z)<margin)return false
    }
   }
  }
  return true
 }
 private details=new Map<string,{ring:number[],fields:Architecture}[]>()
 architecture=new WeakMap<House,Architecture>()
 carriageways=new Map<number,Survey>()
 private fittedParts=new WeakMap<House,BuildingPart[]>()
 private assemblies=new Map<string,[number[],BuildingPart[]]>()
 private async loadParts(){
  const r=await this.read('/parts.gz')
  if(!r.ok||!r.body)return
  const records:[number[],BuildingPart[]][]=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json()
  for(const record of records)this.assemblies.set(record[0][0]+','+record[0][1],record)
 }
 parts(h:House){
  const fitted=this.fittedParts.get(h)
  if(fitted)return fitted
  const ring=h[2],record=this.assemblies.get(ring[0]+','+ring[1])
  // A changed extract, clipped frontage or adjoining outline can share
  // the same corner. Only replace the exact surveyed parent.
  if(record&&record[0].length===ring.length&&record[0].every((v,i)=>v===ring[i]))return record[1]
 }
 private async buildingSurveys(){
  const r=await this.read('/architecture.gz')
  if(!r.ok||!r.body)return
  const records:[number[],...Architecture][]=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json()
  for(const [ring,...fields] of records){
   const key=ring[0]+','+ring[1],list=this.details.get(key)??[]
   list.push({ring,fields})
   this.details.set(key,list)
  }
 }
 private async roadSurveys(){
  const r=await this.read('/carriageways.gz')
  if(!r.ok||!r.body)return
  const ways=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json()
  for(const [id,width,lanes,paint] of ways)this.carriageways.set(id,[width,lanes,paint])
 }
 boundaries:Record<string,Boundary[]>={}
 private async loadBoundaries(){
  const r=await this.read('/walls.gz')
  if(r.ok&&r.body)this.boundaries=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json()
 }
 private async optionalData(){
  const [stops,extra,decks,falls,sites,plants]=await Promise.all([this.read('/stops.gz'),this.read('/buildings/index.json'),this.read('/bridges.gz'),this.read('/falls.gz'),this.read('/landmarks.gz'),this.read('/vegetation.gz')])
  if(plants.ok&&plants.body){
   const data=await new Response(plants.body.pipeThrough(new DecompressionStream('gzip'))).json()
   this.trees=data[0];this.plots=data[1];this.campuses=data[2]??{}
  }
  if(sites.ok&&sites.body){
   const data:Site[]=await new Response(sites.body.pipeThrough(new DecompressionStream('gzip'))).json()
   for(const s of data){
    const k=cell(s[0])+'_'+cell(s[1])
    let list=this.sites.get(k)
    if(!list){list=[];this.sites.set(k,list)}
    list.push(s)
   }
  }
  if(falls.ok&&falls.body)this.falls=await new Response(falls.body.pipeThrough(new DecompressionStream('gzip'))).json()
  if(decks.ok&&decks.body)this.bridges=await new Response(decks.body.pipeThrough(new DecompressionStream('gzip'))).json()
  if(extra.ok)this.supplemental=new Set(await extra.json())
  if(stops.ok&&stops.body){
   const values:Stop[]=await new Response(stops.body.pipeThrough(new DecompressionStream('gzip'))).json()
   for(const value of values){
    const k=cell(value[0])+'_'+cell(value[1])
    let list=this.stops.get(k)
    if(!list){list=[];this.stops.set(k,list)}
    list.push(value)
   }
  }
 }
 private indexStops(k:string,buckets=this.buckets,touched?:Set<number>){
  for(const stop of this.stops.get(k)??[]){
   if(stop[2]!=='traffic_signals'&&stop[2]!=='bus_stop')continue
   for(let i=bin(stop[0]-35);i<=bin(stop[0]+35);i++)for(let j=bin(stop[1]-35);j<=bin(stop[1]+35);j++){
    const bucket=key(i,j)
    touched?.add(bucket)
    if(!buckets.has(bucket))buckets.set(bucket,{stops:[],roads:[],areas:[],streams:[]})
    buckets.get(bucket)!.stops.push(stop)
   }
  }
 }
 private acceptHouse(f:House){
  const p=f[2]
  let x=0,z=0,left=Infinity,right=-Infinity,near=Infinity,far=-Infinity
  for(let i=0;i<p.length;i+=2){
   x+=p[i];z+=p[i+1]
   left=Math.min(left,p[i]);right=Math.max(right,p[i])
   near=Math.min(near,p[i+1]);far=Math.max(far,p[i+1])
   if(this.blocked(p[i],p[i+1])||this.road(p[i],p[i+1]).edge<.6||this.water(p[i],p[i+1]))return false
  }
  x*=2/p.length;z*=2/p.length
  const land=this.landuse(x,z)
  if(this.blocked(x,z)||this.water(x,z)||this.road(x,z).edge<=1.2||['t','i','a','e','yard','pitch'].includes(land))return false
  for(let u=cell(left);u<=cell(right);u++)for(let v=cell(near);v<=cell(far);v++){
   const areas=this.plots[u+'_'+v]
   if(areas)for(const [kind,l,t,r,b,outer,holes] of areas){
    if(kind!=='pitch'||left>=r||right<=l||near>=b||far<=t)continue
    if(holes.some(hole=>inside(hole,p[0],p[1])&&!intersects(p,hole)))continue
    if(inside(outer,p[0],p[1])||intersects(p,outer))return false
   }
  }
  for(let i=bin(left);i<=bin(right);i++)for(let j=bin(near);j<=bin(far);j++){
   for(const a of (this.buckets.get(key(i,j))??empty).areas){
    if(a.shape[0]!=='b'||left>=a.maxX||right<=a.minX||near>=a.maxZ||far<=a.minZ)continue
    if(this.clearOfRoad(a.shape)&&(intersects(p,a.shape[2])||a.shape[8]?.some(hole=>inside(hole,p[0],p[1])||intersects(p,hole))))return false
   }
  }
  return true
 }
 private cover=new Map<string,Uint8Array>()
 satellite=new Satellite()
 private buildingEstimates=new WeakMap<House,ReturnType<Satellite['building']>>()
 buildingProfile(h:House){
  let value=this.buildingEstimates.get(h)
  if(!value){
   const holes=h[8]
   value=this.satellite.building(h[2],holes?(ring,x,z)=>inside(ring,x,z)&&!holes.some(p=>inside(p,x,z)):inside)
   this.buildingEstimates.set(h,value)
  }
  return value
 }
 // A level floor on a sloping lot needs a plinth at the downhill end.
 // Ignore isolated high vertices on large campuses and sample the walls
 // again at construction time for the bottoms of their foundations.
 foundation(h:House){
  const ring=h[2],levels:number[]=[]
  // A shop on a slope can have its rear wall nearly a storey uphill.
  // Measure the public threshold on the approach side of the facade.
  const shop=this.storefront(h)
  if(shop){
   const {x,z,dx,dz,width,side}=shop
   for(const u of [.17,.5,.83])
    levels.push(this.surface(x+dx*width*u-dz*side*.48,z+dz*width*u+dx*side*.48,-Infinity))
   levels.sort((a,b)=>a-b)
   return levels[1]+.17
  }
  // At Mar Sleeva the eastern drop-off is about 12 m below the uphill
  // wings. Follow the actual entrance segment between the angled blocks.
  if(ring[0]===70618.8&&ring[1]===35381.9&&ring[12]===70709.2&&ring[15]===35429.2)
   return this.height((ring[12]+ring[14])/2,(ring[13]+ring[15])/2)+.23
  // Ananthapuri's long back wing extends uphill. Anchor the lobby to the
  // drop-off side as seen in Commons 169343153, not the uphill roof return.
  if(ring[0]===101997.3&&ring[1]===167445.9&&ring[6]===102039.3&&ring[7]===167378.3)
   return this.height((ring[6]+ring[8])/2,(ring[7]+ring[9])/2)+.23
  for(let i=0;i<ring.length;i+=2)levels.push(this.height(ring[i],ring[i+1]))
  levels.sort((a,b)=>a-b)
  return levels[Math.floor(levels.length*.85)]+.23
 }
 buildingHeight(h:House,kind:string,area:number){
  if(h[1])return h[1]
  // LuLu Kottayam environmental clearance, chapter 2. The satellite
  // scene predates construction. Use the planned block heights instead.
  const [x,z]=h[2]
  // Three visible levels at St Thomas High School (Commons 176198878).
  if(x===74500.5&&z===32035.5&&h[7]==='St. Thomas High School, Palai')return 10.5
  // The main school building in Commons 52574037 has three levels.
  if(x===47936.8&&z===76609.2&&h[7]==='MGM Senior Secondary School')return 9.9
  if(x===56899.9&&z===48297.6&&h[7]==='Lulu Hypermarket')return 14.2
  if(x===56948.7&&z===48226.1&&h[3]==='parking')return 10.2
  if(openShelter(h)){
   if(h[3]==='shelter'||h[3]==='bicycle_parking')return 3.05
   if(x===56907.2&&z===48262.1)return 5.5
   return clamp(this.buildingProfile(h).height||4.2,3.4,9)
  }
  const estimate=this.buildingProfile(h).height
  // A long classroom block may be only one storey. A height observation
  // is better evidence than the footprint's area on a school campus.
  if(estimate&&(kind==='School'||kind==='College'||kind==='Hospital'))return Math.max(3.1,estimate)
  const fallback=siteHeight(kind,Math.sqrt(Math.abs(area)))
  // A roof return on a single-storey annexe cannot support the portico
  // of a church or an entire shopping centre.
  if(estimate&&estimate>=fallback*.55)return Math.max(3.1,estimate)
  return fallback
 }
 private horizon=new Map<number,Uint8Array>()
 private async loadHorizon(){
  const response=await this.read('/horizon.gz')
  if(!response.ok||!response.body)throw Error('Missing distant land cover')
  const bytes=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  if(bytes.byteLength%4100)throw Error('Invalid distant land cover')
  const view=new DataView(bytes)
  for(let offset=0;offset<bytes.byteLength;offset+=4100){
   const id=key(view.getInt16(offset,true),view.getInt16(offset+2,true))
   this.horizon.set(id,new Uint8Array(bytes,offset+4,4096))
  }
 }
 coverCode(x:number,z:number,coarse=false){
  const i=Math.floor(x/4096),j=Math.floor(z/4096)
  const a=x-i*4096,b=z-j*4096
  const grid=!coarse&&this.cover.get(i+'_'+j)
  if(grid)return grid[Math.floor(b/10.24)*400+Math.floor(a/10.24)]
  return this.horizon.get(key(i,j))?.[Math.floor(b/64)*64+Math.floor(a/64)]
 }
 private missingCover=new Set<string>()
 private async coverTile(i:number,j:number,priority=0){
  const key=i+'_'+j
  if(this.cover.has(key)){const grid=this.cover.get(key)!;this.cover.delete(key);this.cover.set(key,grid);return}
  if(this.missingCover.has(key))return
  const r=await this.read('/cover/'+key+'.gz',priority)
  if(r.status===404||!r.body){
   this.missingCover.add(key)
   if(this.missingCover.size>40)this.missingCover.delete(this.missingCover.values().next().value!)
   return
  }
  if(!r.ok)throw Error('Land cover unavailable')
  const grid=new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  if(grid.length!==160000)throw Error('Invalid cover grid')
  this.cover.set(key,grid)
  if(this.cover.size>18)this.cover.delete(this.cover.keys().next().value!)
 }
 hasPlot(x:number,z:number,crop:string){
  return this.plots[cell(x)+'_'+cell(z)]?.some(([kind,a,b,c,d])=>kind===crop&&a<x+128&&b<z+128&&c>=x&&d>=z)
 }
 landuse(x:number,z:number){
  const code=this.coverCode(x,z)
  const plots=this.plots[cell(x)+'_'+cell(z)]
  if(plots)for(const [kind,a,b,c,d,ring,holes] of plots){
   if(x>=a&&x<=c&&z>=b&&z<=d&&inside(ring,x,z)&&!holes.some(p=>inside(p,x,z)))return kind
  }
  let mapped=''
  for(const a of this.at(x,z).areas){
   const k=a.shape[0]
   if(k==='b'||k==='o'||k==='w'||!contains(a,x,z))continue
   if(k==='yard'||k==='i'||k==='t'||k==='e')return k
   if(k!=='u'||!mapped)mapped=k
  }
  if(mapped&&mapped!=='u')return mapped
  if(code===40)return 'a'
  if(code===10)return 'f'
  if(code===60)return 'e'
  if(code===80||code===90||code===95)return 'wetland'
  if(code===20)return 'scrub'
  if(code===30)return 'grassland'
  return code===50||mapped==='u'?'u':''
 }

 cells=new Map<string,Feature[]>()
 streamRevision=0
 private retryStreets=Infinity
 get pendingFinalization(){return this.newCells.size>0||performance.now()>=this.retryStreets}
 drawableTile(k:string){return this.newCells.has(k)?undefined:this.cells.get(k)}
 // A centreline can extend 75 m past its owning cell. Include the widest
 // verge and the neighbour samples used for rim normals.
 streetsReady(x:number,z:number,size:number){
  for(let i=cell(x-104);i<=cell(x+size+104);i++)
   for(let j=cell(z-104);j<=cell(z+size+104);j++)
    if(!this.drawableTile(i+'_'+j))return false
  return true
 }
 buckets=new Map<number,Bucket>()
 hospitals:[number,number,string][]=[]
 overview!:Overview
 // Crossings of the simplified coast every 16 m. Use only for distant
 // ocean where detailed polygons and WorldCover no longer exist.
 private offshore=new Map<number,number>()
 private indexCoast(){
  const line=this.overview.coast[0]
  for(let i=2;i<line.length;i+=2){
   const x=line[i-2],z=line[i-1],X=line[i],Z=line[i+1]
   for(let k=Math.ceil(Math.min(z,Z)/16);k*16<Math.max(z,Z);k++){
    const west=x+(X-x)*(k*16-z)/(Z-z)
    this.offshore.set(k,Math.min(west,this.offshore.get(k)??Infinity))
   }
  }
 }
 coastDistance(x:number,z:number){
  return x-(this.offshore.get(Math.round(z/16))??-Infinity)
 }
 private elevation!:Int16Array
 private grids=new Map<number,Int16Array>()
 private left=0;private top=0;private width=0
 private async raster(path:string,priority=0){
  const r=await this.read(path,priority)
  if(!r.ok||!r.body)throw Error('Elevation unavailable')
  const raw=path.endsWith('.gz')?new Response(r.body.pipeThrough(new DecompressionStream('gzip'))):r
  const bytes=new Int16Array(await raw.arrayBuffer()),w=bytes[2]
  if(bytes[0]<2048||w<2||bytes[3]<2||bytes.length!==4+w*bytes[3])throw Error('Invalid terrain grid')
  for(let i=4;i<bytes.length;i+=w)for(let j=i+1;j<i+w;j++)bytes[j]+=bytes[j-1]
  return bytes
 }
 private async elevationsAround(x:number,z:number,id:number,priority=0){
  if(!this.tiled)return
  const {u,v}=reliefPixel(x,z),a=u-this.left,b=v-this.top
  const wanted=new Set<number>(),jobs=[]
  // Cover the 14 km horizon and its outer tile corners. Only the inner
  // grids affect road grades. Give those precedence over distant ridges.
  const radius=832
  for(let i=Math.max(0,Math.floor((a-radius)/512));i*512<=a+radius&&i*512<this.width*4;i++)
   for(let j=Math.max(0,Math.floor((b-radius)/512));j*512<=b+radius&&j*512<this.elevation.length/this.width*4;j++){
    const k=key(i,j)
    wanted.add(k)
    const near=Math.max(Math.abs(i*512+256-a),Math.abs(j*512+256-b))<384
    if(this.grids.has(k))continue
    const load=this.raster('/elevation/'+i+'_'+j+'.gz',near?priority:1800).then(data=>{
     if(data[2]!==513||data[3]!==513||data[0]*256!==this.left||data[1]*256!==this.top)throw Error('Invalid elevation tile')
     if(id===this.coverGeneration)this.grids.set(k,data.subarray(4))
    })
    // A distant ridge can use the overview while its grid is in flight.
    // Keep the full-resolution road and bridge neighbourhood mandatory.
    if(near)jobs.push(load)
    else void load.catch(()=>{}) // requested again at the next cover update
   }
  await Promise.all(jobs)
  if(id!==this.coverGeneration)return
  for(const k of this.grids.keys())if(!wanted.has(k))this.grids.delete(k)
 }
 async load(){
  const [bytes,h,o]=await Promise.all([this.raster(this.tiled?'/elevation/state.gz':'/relief.bin'),this.read('/hospitals.json'),this.read('/kerala.gz'),this.optionalData(),this.loadHorizon(),this.loadGrades(),this.roadSurveys(),this.buildingSurveys(),this.loadParts(),this.loadComplexes(),this.loadBoundaries(),this.satellite.load(this.read)])
  if(!o.ok||!o.body)throw Error('Missing Kerala map')
  this.overview=await new Response(o.body.pipeThrough(new DecompressionStream('gzip'))).json()
  this.indexCoast()
  this.falls=this.falls.filter(([x,z])=>this.district(x,z))
  if(!h.ok)throw Error('Map data unavailable')
  this.hospitals=await h.json()
  this.left=bytes[0]*256;this.top=bytes[1]*256;this.width=bytes[2];this.elevation=bytes.subarray(4)
 }
 district(x:number,z:number){
  return Object.entries(this.overview.districts).find(([,polys])=>polys.some(p=>inside(p,x,z)))?.[0]
 }
 locality(x:number,z:number){
  let best:Town|undefined,min=Infinity
  for(const town of this.overview.towns){
   const dx=x-town[0],dz=z-town[1],d=dx*dx+dz*dz
   if(d<min&&d<(town[4]<=3?1600:850)**2){min=d;best=town}
  }
  return best
 }
 height(x:number,z:number,waterClearance=true){
  const pixel=reliefPixel(x,z)
  let a=pixel.u-this.left,b=pixel.v-this.top
  let w=this.width,e=this.elevation
  if(this.tiled){
   if(a<0||b<0||a>=w*4-1||b>=e.length/w*4-1)return 0
   const grid=this.grids.get(key(Math.floor(a/512),Math.floor(b/512)))
   if(grid){e=grid;w=513;a%=512;b%=512}
   else{a/=4;b/=4}
  }
  const i=Math.floor(a),j=Math.floor(b),t=a-i,u=b-j,p=i+j*w
  if(i<0||i+1>=w||j<0||p+w+1>=e.length)return 0
  const v=((e[p]*(1-t)+e[p+1]*t)*(1-u)+(e[p+w]*(1-t)+e[p+w+1]*t)*u)*.25
  // Retain the physical bank clearance for driving and terrain meshes.
  // Map contours and profiles can show the actual lowland samples.
  return waterClearance?Math.max(1.45,v):v
 }
 // Use the same centreline for road rendering, steering, NPCs and collision.
 deck(road:Road){
  let deck=this.decks.get(road)
  if(!deck){
   deck=bridgeDeck(road,this.bridges[road[4]],(x,z)=>this.vertexHeight(x,z))
   this.decks.set(road,deck)
  }
  return deck
 }
 roadLevel(road:Road,index:number,t:number){
  let levels=this.elevations.get(road)
  if(!levels){
   levels=[]
   const path=road[5]
   for(let i=0;i<path.length;i+=2)levels.push(this.vertexHeight(path[i],path[i+1]))
   this.elevations.set(road,levels)
  }
  return levels[index/2]*(1-t)+levels[index/2+1]*t
 }
 roadHeight(s:Segment,x:number,z:number){
  const t=project(s,x,z).t
  const level=this.roadLevel(s.road,s.index,t/s.length)
  if(!(s.road[2]&4))return level
  const deck=this.deck(s.road)
  return deckHeight(deck,station(deck,s.index,t),level)
 }
 // At a skew junction the two corners of a side road meet different
 // stations on the through road. Match that profile across the overlap
 // and blend back onto the branch over the next few metres.
 junctionLevel(road:Road,dx:number,dz:number,x:number,z:number,base:number,width=road[1]){
  let hit:Segment|undefined,edge=3
  const priority=width+(road[2]&1)*20
  let total=0,weight=0,parallel=0,multiple=0,first=-1,firstWeight=0
  for(const s of this.at(x,z).roads){
   const other=s.road
   if(other[2]&12)continue
   const p=project(s,x,z),otherWidth=roadWidth(other,s.index,p.t/s.length)
   const d=p.d-otherWidth/2
   if(d>=6)continue
   const h=this.roadLevel(other,s.index,p.t/s.length)
   if(Math.abs(h-base)>1.65)continue
   // A dual carriageway or a cluster of short connectors has no single
   // through plane. Evaluate a common grade on both sides of every seam.
   // The influence of a short connector is proportional to its length.
   const influence=clamp(1-d/6,0,1)
   const w=influence*influence*(3-2*influence)
   const f=w*Math.min(1,s.length/8)
   weight+=f;total+=f*h
   if(other[4]===road[4])continue
   // The two strongest different approaches, independent of tile load order.
   if(other[4]===first)firstWeight=Math.max(firstWeight,w)
   else if(w>firstWeight){multiple=firstWeight;first=other[4];firstWeight=w}
   else multiple=Math.max(multiple,w)
   if(Math.abs(dx*s.dx+dz*s.dz)>.97){parallel=Math.max(parallel,w);continue}
   const rank=otherWidth+(other[2]&1)*20
   if(rank<priority||rank===priority&&other[4]>road[4])continue
   if(d<edge){edge=d;hit=s}
  }
  const level=hit?this.roadHeight(hit,x,z):base
  const t=clamp(edge/3,0,1),grade=level+(base-level)*t*t*(3-2*t)
  return weight>0?grade+(total/weight-grade)*Math.max(multiple,parallel):grade
 }
 surface(x:number,z:number,y?:number){
  const {s,edge}=this.road(x,z,y),bed=this.height(x,z)
  if(!s||edge>=8)return bed
  const p=project(s,x,z),mid=this.roadHeight(s,p.x,p.z)
  if(s.road[2]&4)return edge<=0?mid:edge<=this.footway(s.road)?mid+.19:bed
  const h=this.junctionLevel(s.road,s.dx,s.dz,x,z,mid,roadWidth(s.road,s.index,p.t/s.length))
  const t=clamp((edge-2.5)/5.5,0,1)
  return h+(bed-h)*t*t*(3-2*t)
 }
 private index(f:Feature,buckets=this.buckets,touched?:Set<number>){
  const add=(x:number,z:number,X:number,Z:number,apply:(b:Bucket)=>void)=>{
   for(let i=bin(x);i<=bin(X);i++)for(let j=bin(z);j<=bin(Z);j++){
    const k=key(i,j)
    touched?.add(k)
    let b=buckets.get(k)
    if(!b){b={stops:[],roads:[],streams:[],areas:[]};buckets.set(k,b)}
    apply(b)
   }
  }
  if(f[0]==='p')return
  if(f[0]==='r'||f[0]==='s'){
   const p=f[0]==='r'?f[5]:f[2],w=f[1]/2+8
   segments(p,(s,i)=>{
    const x=p[i],z=p[i+1],X=p[i+2],Z=p[i+3]
    const store=(f[0]==='r'?{...s,road:f,index:i}:{...s,width:f[1],source:f})
    if('road'in store){
     if(i===0)joinBridge(store,(buckets.get(key(bin(x),bin(z)))??empty).roads,i)
     if(i+4===p.length)joinBridge(store,(buckets.get(key(bin(X),bin(Z)))??empty).roads,i+2)
    }
    add(Math.min(x,X)-w,Math.min(z,Z)-w,Math.max(x,X)+w,Math.max(z,Z)+w,b=>{
      if('road'in store){
       b.roads.push(store)
       // A road from a later streamed cell can reach an existing lot.
       for(const a of b.areas)if(a.shape[0]==='b')this.clearances.delete(a.shape)
      }else b.streams.push(store)
    })
   })
  }else{
   const p=f[0]==='b'?f[2]:f[1][0]
   let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity
   for(let i=0;i<p.length;i+=2){minX=Math.min(minX,p[i]);minZ=Math.min(minZ,p[i+1]);maxX=Math.max(maxX,p[i]);maxZ=Math.max(maxZ,p[i+1])}
   const area={shape:f,minX,minZ,maxX,maxZ}
   add(minX,minZ,maxX,maxZ,b=>b.areas.push(area))
  }
 }
 private pending=new Map<string,Promise<void>>()
 private tileBuckets=new Map<string,Set<number>>()
 private indexDeadline=0
 private indexFrame?:Promise<void>
 private nextIndexFrame(){
  return this.indexFrame??=new Promise<void>(resolve=>requestAnimationFrame(()=>{
   this.indexFrame=undefined
   this.indexDeadline=performance.now()+1.05
   resolve()
  }))
 }
 private complexes:Record<string,[number[][],House[]]>={}
 private indoorWays=new Set<number>()
 private async loadComplexes(){
  const r=await this.read('/complexes.gz')
  if(!r.ok||!r.body)return
  const {cells,indoor}=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json()
  this.complexes=cells
  this.indoorWays=new Set(indoor)
 }
 // Apply the same surveyed outlines in the map preview, driving tiles and
 // offline bake. Each visit owns its copy because frontage fitting changes it.
 tileFeatures(k:string,raw:Feature[],preview=true){
  const patch=this.complexes[k]
  let tile=raw.filter(f=>f[0]!=='r'||!this.indoorWays.has(f[4]))
  if(k==='36_53'){
   // St Michael's, Thathampally. The school grounds were also mapped as
   // a second solid building. Only discard that outline when both exact
   // source geometries are present. The court is visible in Commons 167726652.
   const wing=[37792.6,54640.8,37791.9,54654.6,37826.9,54650.3,37827.1,54611,37819.3,54611,37819.2,54641]
   const grounds=[37786.4,54612,37791.9,54654.6,37836.8,54655.7,37832,54607.6]
   const match=(f:Feature,r:number[])=>f[0]==='b'&&f[3]==='school'&&f[2].length===r.length&&r.every((v,i)=>f[2][i]===v)
   if(tile.some(f=>match(f,wing))&&tile.some(f=>match(f,grounds))){
    tile=tile.filter(f=>!match(f,grounds))
    // Keep the schoolyard as open hardscape. Otherwise the secondary
    // satellite pass immediately replaces it with two houses.
    tile.push(['yard',[grounds]])
   }
  }
  if(patch){
   const [remove,add]=patch
   tile=tile.filter(f=>f[0]!=='b'||!remove.some(r=>r.length===f[2].length&&r.every((v,i)=>v===f[2][i])))
   tile.push(...structuredClone(add))
  }
  for(let i=0;i<tile.length;i++){
   const f=tile[i]
   if(f[0]==='r')tile[i]=['r',drivingWidth(f[1],f[2],this.carriageways.get(f[4])),f[2],f[3],f[4],f[5]]
   else if(f[0]==='b'){
    const path=f[2],matches=this.details.get(path[0]+','+path[1])
    const detail=matches?.find(({ring})=>ring.length===path.length&&ring.every((n,i)=>n===path[i]))?.fields
    if(detail){
     this.architecture.set(f,detail)
     const survey=detail[6]
     if(survey?.height!==undefined)f[1]=survey.height
     if(survey?.shape&&!f[4])f[4]=survey.shape
    }
    this.campusWing(f)
   }
  }
  if(preview)previewBridges(tile)
  return tile
 }
 loadTile(i:number,j:number,driving=false,priority=0){
  const k=i+'_'+j
  if(this.cells.has(k))return Promise.resolve()
  let request=this.pending.get(k)
  if(!request){
   const optional=(path:string)=>this.read(path,driving?Math.min(950,priority+95):priority).catch(()=>undefined)
   const base=this.read('/tiles/'+k,priority)
   const supplementary=this.supplemental.has(k)?optional('/buildings/'+k+'.gz'):undefined
   const infill=optional('/infill/'+k)
   request=base.then(async r=>{
    if(!r.ok&&r.status!==404)throw Error('Missing map tile '+k)
    const arr=r.status===404?[]:this.tileFeatures(k,await r.json(),false)
    const touched=new Set<number>()
    if(driving&&performance.now()>=this.indexDeadline)await this.nextIndexFrame()
    this.indexStops(k,this.buckets,touched)
    for(const f of arr){
     this.index(f,this.buckets,touched)
     if(driving&&performance.now()>=this.indexDeadline)await this.nextIndexFrame()
    }
    const [h,extra]=await Promise.all([supplementary,infill])
    const houses:House[]=h?.ok&&h.body?await new Response(h.body.pipeThrough(new DecompressionStream('gzip'))).json().catch(()=>[]):[]
    if(extra?.ok)houses.push(...await extra.json().catch(()=>[]))
    if(houses.length)this.pendingHouses.set(k,houses)
    this.cells.set(k,arr)
    this.streamRevision++
    this.tileBuckets.set(k,touched)
    this.newCells.add(k)
   }).finally(()=>this.pending.delete(k))
   this.pending.set(k,request)
  }
  return request
 }
 private generation=0
 private coverGeneration=0
 private coverAnchor={x:Infinity,z:Infinity}
 // Keep the largest usable portion when widening cuts into a mapped wall.
 // The original spatial bounds still contain it. Collision and rendering
 // use the same ring, including for concave buildings on service roads.
 private fitFrontage(h:House){
  if(this.clearOfRoad(h))return
  // Preserve the rest of a surveyed building if a driveway only
  // intersects a flat lower section. Never deform its sloping roof.
  const parts=this.parts(h)
  if(parts){
   const fitted=parts.map(part=>{
    const [base,wall,roof,material,cover,rim]=part
    if(this.sectionClear(part)||rim.some((y,i)=>i%3===2&&y!==rim[2]))return part
    const clipped=this.clipFrontage(rim.filter((_,i)=>i%3!==2),.2)
    if(!clipped)return part
    const path=clipped.flatMap((v,i)=>i%2?[v,rim[2]]:[v])
    return [base,wall,roof,material,cover,path,[path]] as BuildingPart
   })
   if(fitted.every(part=>this.sectionClear(part))){
    this.fittedParts.set(h,fitted)
    this.clearances.set(h,true)
    return
   }
  }
  const ring=h[2]
  if(h[8]?.length){
   // A driveway cut can connect an inner court to the street. Keep the
   // resulting hole topology rather than shrinking just the outside wall.
   const cut=this.clipFootprint(ring,.62,h[8])
   if(cut){
    const candidate:House=[...h]
    candidate[2]=cut[0];candidate[8]=cut.slice(1)
    if(this.clearOfRoad(candidate)){
     h[2]=candidate[2];h[8]=candidate[8]
     this.clearances.set(h,true)
    }
   }
   return
  }
  let x=0,z=0
  for(let i=0;i<ring.length;i+=2){x+=ring[i];z+=ring[i+1]}
  x*=2/ring.length;z*=2/ring.length
  const named=!!h[7]||!!h[3]&&h[3]!=='house'
  // A wider road can now reach a home's centroid. Preserve whatever
  // usable part remains behind the setback, even on unnamed homes.
  const insettable=named||inside(ring,x,z)&&this.road(x,z,-Infinity).edge>=1.5
  if(insettable)for(const scale of named?[.98]:[.95]){
   const inset=ring.map((v,i)=>v*scale+(1-scale)*(i%2?z:x))
   const candidate:House=[...h]
   candidate[2]=inset
   if(!this.clearOfRoad(candidate))continue
   h[2]=inset
   this.clearances.set(h,true)
   return
  }
  const piece=this.clipFrontage(ring,['shop','commercial','retail','restaurant'].includes(h[3]??'')?1.62:.62)
  if(piece){
   const candidate:House=[...h]
   candidate[2]=piece
   if(this.clearOfRoad(candidate)){h[2]=piece;this.clearances.set(h,true)}
  }
 }
 private clipFrontage(ring:number[],margin:number){
  return this.clipFootprint(ring,margin)?.[0]
 }
 private clipFootprint(ring:number[],margin:number,holes:number[][]=[]){
  const cuts:Polygon[]=[],roads=new Set<Segment>()
  const shape=[ring,...holes].map(path=>{
   const wall:Ring=[]
   for(let i=0,j=path.length-2;i<path.length;j=i,i+=2){
    wall.push([path[i],path[i+1]])
    const dx=path[i]-path[j],dz=path[i+1]-path[j+1]
    const n=Math.ceil(Math.hypot(dx,dz)/2)
    for(let k=0;k<n;k++){
     const u=path[j]+dx*k/n,v=path[j+1]+dz*k/n
     for(const s of this.at(u,v).roads){
      if(s.road[2]&8||roads.has(s))continue
      if(this.buildingGap(s,u,v)<margin+1.25)roads.add(s)
     }
    }
   }
   return wall
  })
  for(const s of roads){
   const r=this.buildingRadius(s,false)+margin,end=this.buildingRadius(s,true)+margin
   const at=(t:number,d:number):[number,number]=>[s.x+s.dx*t-s.dz*d,s.z+s.dz*t+s.dx*d]
   cuts.push([[at(-r,-r),at(0,-r),at(s.length,-end),at(s.length+end,-end),
    at(s.length+end,end),at(s.length,end),at(0,r),at(-r,r)]])
  }
  if(!cuts.length)return
  const area=(p:Ring)=>Math.abs(p.reduce((sum,[x,z],k)=>{const [a,b]=p[(k+1)%p.length];return sum+x*b-a*z},0))*.5
  try{
   const size=(p:Polygon)=>p.reduce((s,path,i)=>s+(i?-1:1)*area(path),0)
   const parts=clip.difference(shape,...cuts).filter(p=>holes.length||p.length===1).sort((a,b)=>size(b)-size(a))
   if(!parts.length||size(parts[0])<Math.max(12,size(shape)*.24))return
   return parts[0].map(r=>r.slice(0,-1).flat())
  }catch{/* Invalid source polygons stay excluded from render and collision. */}
 }
 // A campus polygon, a building and a POI node can all refer to one
 // institution. Reuse a mapped footprint before estimating any new walls.
 private attachSites(k:string){
  const tile=this.cells.get(k)!
  for(const site of this.sites.get(k)??[]){
   const [x,z,,,kind]=site
   if(!siteTypes.has(kind))continue
   let best:House|undefined,score=Infinity
   const limit=kind==='College'||kind==='Hospital'||kind==='School'||kind==='Mall'?38:12
   for(let i=bin(x-limit);i<=bin(x+limit);i++)for(let j=bin(z-limit);j<=bin(z+limit);j++){
    const bucket=this.buckets.get(key(i,j))
    if(!bucket)continue
    for(const a of bucket.areas){
     const h=a.shape
     if(h[0]!=='b'||h[3]==='house'||h[3]==='residential'||openShelter(h)&&kind!=='Petrol pump')continue
     const gap=Math.hypot(x-clamp(x,a.minX,a.maxX),z-clamp(z,a.minZ,a.maxZ))
     if(gap>limit||!this.clearOfRoad(h))continue
     const same=h[7]&&h[7]===site[2],inside=contains(a,x,z)
     const use=buildingKind(h)
     if(use&&use!==kind)continue
     // A directory coordinate might be a gate, compound, or shared
     // address. Never claim a neighbouring house or another named wing.
     if(site[8]&&(!inside||h[7]&&!same||use!==kind&&!same))continue
     if(!inside&&!same&&h[3]&&use!==kind&&h[3]!==kind.toLowerCase()&&h[3]!=='place_of_worship')continue
     // Repeated school names often identify separate wings. Prefer the
     // wing containing this pin, then an identically named nearby wing.
     const cost=inside?(same?-4:use===kind?-3:-2):same?-1+gap/(limit+1):gap
     if(cost<score){best=h;score=cost}
    }
   }
   if(best){
    const prev=this.buildingSites.get(best)
    if(!prev||best[7]===site[2]||prev[2]===prev[4])this.buildingSites.set(best,site)
    continue
   }
   if(site[8]||!['School','Hospital','College','Church','Garage','Mall'].includes(kind))continue
   const dir=this.road(x,z).s
   const dx=dir?.dx??1,dz=dir?.dz??0
   const span=kind==='Garage'?4:kind==='Church'?7:kind==='Mall'?22:12
   for(const scale of [1,.66,.42]){
    const w=span*scale,l=w*(kind==='Church'?1.6:.6)
    if(w<2.5)break
    const ring=[[-w,-l],[w,-l],[w,l],[-w,l]].flatMap(([u,v])=>[x+dx*u-dz*v,z+dz*u+dx*v])
    const h:House=['b',0,ring,kind.toLowerCase(),'','','',site[2]]
    // A place pin can mark the gate, a car park or an open yard. A
    // separate infill structure there needs supporting roof observations.
    if(!this.buildingProfile(h).height||!this.acceptHouse(h)||!this.clearOfRoad(h))continue
    this.buildingSites.set(h,site)
    tile.push(h);this.index(h,this.buckets,this.tileBuckets.get(k))
    break
   }
  }
 }
 // All institutions are assigned first, including those with pins across
 // a tile edge. Never convert their wings or an indoor mall to shop rows.
 private attachTenants(k:string){
  for(const site of this.sites.get(k)??[]){
   const [x,z,name,,kind]=site
   if(site[8]||!frontageTypes.has(kind)||!name||name.toLowerCase()===kind.toLowerCase())continue
   const area=this.at(x,z).areas.find(a=>a.shape[0]==='b'&&contains(a,x,z)&&this.clearOfRoad(a.shape))
   const h=area?.shape
   if(!area||!h||h[0]!=='b'||this.buildingSites.has(h)||this.parts(h)||!premises.has(h[3]??''))continue
   if((area.maxX-area.minX)*(area.maxZ-area.minZ)>2400||/\bmall\b/i.test(h[7]??''))continue
   const list=this.tenants.get(h)??[]
   const duplicate=list.findIndex(s=>sameTenant(s,site))
   if(duplicate<0)list.push(site)
   else if(name.length>list[duplicate][2].length)list[duplicate]=site
   else continue
   this.tenants.set(h,list)
   this.fronts.delete(h)
  }
 }
 private tenants=new WeakMap<House,Site[]>()
 private fronts=new WeakMap<House,Storefront>()
 storefront(h:House){
  const tenants=this.tenants.get(h)
  if(!tenants||this.buildingSites.has(h)||h[1]&&h[1]<3||tenants.length>8)return
  const cached=this.fronts.get(h)
  if(cached)return cached
  const p=h[2],door=this.architecture.get(h)
  let signed=0
  for(let i=0,j=p.length-2;i<p.length;j=i,i+=2)signed+=p[j]*p[i+1]-p[i]*p[j+1]
  const side=signed<0?1:-1
  let best:Storefront|undefined,cost=Infinity
  for(let i=0;i<p.length;i+=2){
   const j=(i+2)%p.length,x=p[i],z=p[i+1],width=Math.hypot(p[j]-x,p[j+1]-z)
   if(width<2.8*tenants.length||width>66)continue
   const dx=(p[j]-x)/width,dz=(p[j+1]-z)/width
   const a=x+dx*width/2,b=z+dz*width/2,street=this.frontage(a,b,46)
   if(!street)continue
   const facing=side*(dx*(street.z-b)-dz*(street.x-a))/Math.max(.1,street.d)
   if(facing<.38||this.blocked(a-side*dz*.4,b+side*dx*.4))continue
   const entry=door?.[4]!=null&&door[5]!=null?project({x,z,dx,dz,length:width},door[4],door[5]).d:undefined
   const score=street.d-facing*6-Math.min(18,width)*.25-(entry!==undefined&&entry<.45?32:0)
   if(score>=cost)continue
   let depth=1.22
   for(let n=0;n<=Math.ceil(width/2);n++){
    const u=.12+(width-.24)*n/Math.ceil(width/2)
    const X=x+dx*u-dz*side*depth,Z=z+dz*u+dx*side*depth
    if(this.road(X,Z,-Infinity).edge<.35||this.blocked(X,Z)){depth=.24;break}
   }
   cost=score
   best={face:i/2,x,z,dx,dz,width,side,depth,tenants}
  }
  if(best){
   const {dx,dz}=best
   tenants.sort((a,b)=>(a[0]-b[0])*dx+(a[1]-b[1])*dz)
   this.fronts.set(h,best)
  }
  return best
 }
 async around(x:number,z:number,r=760,driving=false,lead:Point={x,z}){
  const id=++this.generation
  this.retryStreets=Infinity
  const area=streamCells({x,z},r,lead)
  const required=area.map(({i,j,priority})=>this.loadTile(i,j,driving,driving?Math.min(850,priority):0))
  // Register handlers immediately, even while the elevation grids load.
  // Retry failed neighbours without requiring the player to move again.
  const roadRequests=Promise.allSettled(required).then(results=>{
   if(id===this.generation&&results.some(r=>r.status==='rejected'))this.retryStreets=performance.now()+1600
   return results
  })
  if(!driving||dist({x,z},this.coverAnchor)>600){
   const coverCycle=++this.coverGeneration
   this.coverAnchor={x,z}
   const auxiliary=driving?(path:string)=>this.read(path,2500):this.read
   const jobs=[this.satellite.around(auxiliary,x,z),this.elevationsAround(x,z,coverCycle,driving?75:0)]
   // The canopy and distant terrain need the surrounding 8 km square,
   // independent of the smaller radius used for detailed streets.
   for(let i=Math.floor(x/4096)-1;i<=Math.floor(x/4096)+1;i++)
    for(let j=Math.floor(z/4096)-1;j<=Math.floor(z/4096)+1;j++)jobs.push(this.coverTile(i,j,driving?2400:0))
   const optional=Promise.allSettled(jobs)
   if(!driving){
    await optional
    // Do not build and cache road alignments from the coarse overview.
    await jobs[1]
   }else void optional.then(outcomes=>{
    if(coverCycle===this.coverGeneration&&outcomes[1].status==='rejected'){
     this.coverAnchor={x:Infinity,z:Infinity}
     this.retryStreets=performance.now()+1600
    }
   })
  }
  let streets:PromiseSettledResult<void>[]
  if(driving){
   let timer:ReturnType<typeof setTimeout>|undefined
   streets=await Promise.race([roadRequests,new Promise<[]>(resolve=>{timer=setTimeout(()=>resolve([]),850)})])
   clearTimeout(timer)
  }else streets=await roadRequests
  if(id!==this.generation)return
  const fresh=[...this.newCells].sort()
  if(fresh.length)this.spillways=new WeakMap()
  for(const k of fresh)for(const f of this.cells.get(k)??[]){
   if(f[0]!=='b')continue
   this.fitFrontage(f)
   if(driving&&performance.now()>=this.indexDeadline){
    await this.nextIndexFrame()
    if(id!==this.generation)return
   }
  }
  for(const k of fresh){
   const houses=this.pendingHouses.get(k)??[]
   const tile=this.cells.get(k)
   if(tile)for(const f of houses){
    if(this.acceptHouse(f)&&this.clearOfRoad(f)){this.campusWing(f);tile.push(f);this.index(f,this.buckets,this.tileBuckets.get(k))}
    if(driving&&performance.now()>=this.indexDeadline){
     await this.nextIndexFrame()
     if(id!==this.generation)return
    }
   }
   this.pendingHouses.delete(k)
  }
  for(const k of fresh){
   this.attachSites(k)
   if(driving&&performance.now()>=this.indexDeadline)await this.nextIndexFrame()
   if(id!==this.generation)return
  }
  for(const k of fresh){
   this.attachTenants(k)
   if(driving&&performance.now()>=this.indexDeadline)await this.nextIndexFrame()
   if(id!==this.generation)return
  }
  for(const k of fresh)this.newCells.delete(k)
  if(fresh.length)this.streamRevision++
  if(this.cells.size>28){
   const keep=new Set(area.map(({i,j})=>i+'_'+j))
   const features=new Set<Feature>(),stops=new Set<Stop>(),touched=new Set<number>()
   for(const [k,tile] of this.cells){
    if(keep.has(k))continue
    for(const f of tile)features.add(f)
    for(const stop of this.stops.get(k)??[])stops.add(stop)
    for(const bucket of this.tileBuckets.get(k)??[])touched.add(bucket)
    this.cells.delete(k);this.tileBuckets.delete(k)
   }
   for(const k of touched){
    const bucket=this.buckets.get(k)!
    if(!bucket)continue
    bucket.roads=bucket.roads.filter(s=>!features.has(s.road))
    bucket.streams=bucket.streams.filter(s=>!features.has(s.source))
    bucket.areas=bucket.areas.filter(a=>!features.has(a.shape))
    bucket.stops=bucket.stops.filter(s=>!stops.has(s))
    if(!bucket.roads.length&&!bucket.streams.length&&!bucket.areas.length&&!bucket.stops.length)this.buckets.delete(k)
   }
  }
  const failed=streets.find(outcome=>outcome.status==='rejected')
  if(failed&&!this.cells.has(cell(x)+'_'+cell(z)))throw failed.reason
 }
 at(x:number,z:number){return this.buckets.get(key(bin(x),bin(z)))??empty}
 // Continue the miter across clipped segments and separate ways. Leave a
 // junction untouched unless a single matching carriageway continues it.
 continuation(road:Road,index:number,dir:number,dx:number,dz:number){
  const p=road[5],x=p[index],z=p[index+1]
  let match:Point|undefined
  for(const s of this.at(x,z).roads){
   if(s.road===road)continue
   const path=s.road[5]
   const sign=s.x===x&&s.z===z?dir:path[s.index+2]===x&&path[s.index+3]===z?-dir:0
   if(sign*(s.dx*dx+s.dz*dz)<.65||roadWidth(s.road,s.index,sign===dir?0:1)!==roadWidth(road,index))continue
   if(match)return
   match={x:s.dx*sign,z:s.dz*sign}
  }
  return match
 }
 // Retain the travelled level through grade-separated crossings. Ground
 // mesh generation can pass -Infinity to exclude all elevated spans.
 road(x:number,z:number,y?:number){
  let nearest:Segment|undefined,edge=Infinity
  let above=false
  for(const s of this.at(x,z).roads){
   const p=project(s,x,z),d=p.d-roadWidth(s.road,s.index,p.t/s.length)/2
   let deck=false
   if(y!==undefined&&s.road[2]&4){
    if(y===-Infinity)continue
    const height=this.roadHeight(s,x,z)
    if(height>y+2.5)continue
    deck=d<=this.footway(s.road)&&Math.abs(height-y)<2.5&&height>this.height(x,z)+1.4
   }
   if(deck&&!above||deck===above&&d<edge){edge=d;nearest=s;above=deck}
  }
  return {edge,s:nearest}
 }
 private levels=new WeakMap<Poly,number>()
 waterLevel(shape:Poly){
  if(shape[0]==='o')return 0
  let level=this.levels.get(shape)
  if(level===undefined){
   const p=shape[1][0]
   let bank=Infinity
   for(let i=0;i<p.length;i+=2)bank=Math.min(bank,this.height(p[i],p[i+1]))
   level=bank<4?0:bank-.8
   this.levels.set(shape,level)
  }
  return level
 }
 private spillways=new WeakMap<Poly,Spillway|null>()
 spillway(area:Poly){
  if(this.spillways.has(area))return this.spillways.get(area)
  let result:Spillway|null=null
  for(const [x,z,,tag] of this.falls){
   if(!inside(area[1][0],x,z)||this.waterArea(x,z)!==area)continue
   const {dx,dz}=downhill(this,x,z)
   const low=this.waterLevel(area)
   // River polygons are clipped to source tiles. The neighbouring
   // upstream pool provides the actual water level at the shared edge.
   let high=low
   for(let d=8;d<=480;d+=4){
    const X=x-d*dx,Z=z-d*dz,other=this.waterArea(X,Z)
    if(other===area)continue
    if(other)high=this.waterLevel(other)
    break
   }
   if(high<=low+.4)continue
   const drop=Math.min(high-low,tag||high-low)
   const run=Math.max(3,Math.sqrt(drop)*1.45)
   result={x,z,dx,dz,run,low,high,drop}
   break
  }
  this.spillways.set(area,result)
  return result
 }
 waterArea(x:number,z:number){
  for(const a of this.at(x,z).areas){
   const f=a.shape
   if((f[0]==='o'||f[0]==='w')&&contains(a,x,z))return f
  }
 }
 // A narrow stream follows the graded bank rather than the uncut DEM.
 // A ground-level crossing carries it through a culvert. Exclude decks
 // from this query so a bridge never lifts the channel to its own level.
 streamLevel(x:number,z:number){
  return this.surface(x,z,-Infinity)-.12
 }
 waterSurface(x:number,z:number,bedStep=0){
  const area=this.waterArea(x,z)
  if(area){
   const profile=this.spillway(area)
   if(!profile)return this.waterLevel(area)
   const t=(x-profile.x)*profile.dx+(z-profile.z)*profile.dz
   // A terrain triangle can span an entire waterfall. Its corners must
   // clear the lowest point touched by that cell, even on the oblique
   // diagonal. Water geometry and player contact use the exact station.
   return spillLevel(profile,t+bedStep*(Math.abs(profile.dx)+Math.abs(profile.dz)))
  }
  for(const s of this.at(x,z).streams){
   if(s.width<=1)continue
   const p=project(s,x,z)
   if(p.d>=s.width/2||this.road(x,z,-Infinity).edge<1.1)continue
   return this.streamLevel(p.x,p.z)
  }
 }
 water(x:number,z:number){return this.waterSurface(x,z)!==undefined}
 immersion(x:number,z:number,y?:number){
  // Roads take precedence over map water, including narrow causeways and
  // bridge footways where the centreline stops short of the parapet.
  const {edge,s}=this.road(x,z,y)
  if(edge<=0||s&&s.road[2]&4&&edge<=this.footway(s.road))return
  return this.waterSurface(x,z)
 }
 footway(road:Road){
  const deck=this.deck(road)
  return deck.arch?1.9:road[1]>=5.5&&road[2]&1&&deck.length>65?1.05:.32
 }
 blocked(x:number,z:number,allowUnderRoof=false){
  return this.at(x,z).areas.some(a=>{
   const h=a.shape
   if(h[0]!=='b'||!contains(a,x,z)||!this.clearOfRoad(h))return false
   if(!allowUnderRoof)return true
   if(openShelter(h))return false
   const parts=this.parts(h)
   if(!parts)return true
   return parts.some(([base,,,,,rim])=>base<2.35&&inside(rim,x,z,3))
  })
 }
 // Find the nearest surface street, ignoring elevated through traffic.
 frontage(x:number,z:number,radius=96){
  let best:Segment|undefined,limit=radius
  for(let i=bin(x-radius);i<=bin(x+radius);i++)for(let j=bin(z-radius);j<=bin(z+radius);j++){
   const bucket=this.buckets.get(key(i,j))
   if(!bucket)continue
   for(const s of bucket.roads){
    if(s.road[2]&44)continue
    const d=project(s,x,z).d
    if(d<limit){limit=d;best=s}
   }
  }
  if(best)return {...project(best,x,z),s:best}
 }
 nearest(x:number,z:number,prefer=true){
  let cost=Infinity,best:Segment|undefined,px=x,pz=z
  for(const b of this.buckets.values())for(const s of b.roads){
   if(Math.abs(s.x-x)>1800||Math.abs(s.z-z)>1800)continue
   if(s.road[2]&40)continue
   const p=project(s,x,z),score=p.d+(prefer&&!(s.road[2]&1)?240:0)+(prefer&&s.road[1]<5?100:0)
   if(score<cost){cost=score;best=s;px=p.x;pz=p.z}
  }
  if(!best)return
  const width=roadWidth(best.road,best.index,project(best,px,pz).t/best.length)
  const shift=laneOffset(width,best.road[2])
  return {x:px+best.dz*shift,z:pz-best.dx*shift,a:Math.atan2(best.dx,-best.dz),y:this.roadHeight(best,px,pz),shift}
 }
 hospital(x:number,z:number){
  let near=this.hospitals[0],min=Infinity
  for(const h of this.hospitals){const d=Math.hypot(x-h[0],z-h[1]);if(d<min){near=h;min=d}}
  return near
 }
}
