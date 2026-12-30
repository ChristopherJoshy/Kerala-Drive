import type {LifeLocation,LifePoint,LifeTicket,LifeProfile,BusOperator,TeaRecipe} from './life.ts'

export const busOperatorText=(operator?:BusOperator)=>operator==='private'?'Private bus':'KSRTC'
export const teaRecipes={milk:'Milk chai',black:'Black tea',ginger:'Ginger chai',dosa:'Ghee roast',masala:'Masala dosa',porotta:'Kerala porotta'} satisfies Record<TeaRecipe,string>

export function busService(profile:Pick<LifeProfile,'ticket'|'mission'>){
 const {ticket,mission}=profile
 if(ticket){
  const operator=ticket.operator??'ksrtc'
  return {operator,destination:ticket.to,key:operator+'-'+ticket.from+'-'+ticket.to}
 }
 if(mission?.kind!=='bus')return
 const operator=mission.operator??'ksrtc',destination=mission.destination??mission.to
 return {operator,destination,key:mission.service??operator+'-'+mission.from+'-'+destination}
}

export function closestActivities(places:LifeLocation[],here:LifePoint){
 const distance=(p:LifePoint)=>Math.hypot(p.x-here.x,p.z-here.z)
 const nearest=new Map<string,LifeLocation>()
 for(const p of places){
  if(p.kind==='dropoff')continue
  const old=nearest.get(p.kind)
  if(!old||distance(p)<distance(old))nearest.set(p.kind,p)
 }
 return [...nearest.values()].sort((a,b)=>distance(a)-distance(b))
}

// Match the server's arc-length parameterization on unevenly spaced OSM nodes.
export class PassengerTrip{
 private lengths:number[]=[0]
 private index=1
 ticket:LifeTicket
 constructor(ticket:LifeTicket){
  this.ticket=ticket
  for(let i=1;i<ticket.path.length;i++){
   const [x,z]=ticket.path[i],prev=ticket.path[i-1]
   this.lengths.push(this.lengths[i-1]+Math.hypot(x-prev[0],z-prev[1]))
  }
 }
 position(now:number){
  const {departedAt,arrivesAt,path,holdAt=0,resumeAt=0,holdProgress}=this.ticket
  const total=this.lengths.at(-1)!,dwell=Math.max(0,resumeAt-holdAt),duration=arrivesAt-departedAt-dwell
  const holding=dwell>0&&now>=holdAt&&now<resumeAt
  const rideTime=now-departedAt-Math.min(dwell,Math.max(0,now-holdAt))
  const progress=holding&&holdProgress!==undefined?holdProgress:rideTime/duration
  const metres=total*Math.max(0,Math.min(1,progress))
  while(this.index>1&&this.lengths[this.index-1]>metres)this.index--
  while(this.index<path.length-1&&this.lengths[this.index]<metres)this.index++
  const j=this.index,l=this.lengths
  const t=(metres-l[j-1])/(l[j]-l[j-1]||1)
  const [x,z]=path[j-1],dx=path[j][0]-x,dz=path[j][1]-z
  return {x:x+dx*t,z:z+dz*t,a:Math.atan2(dx,-dz),speed:holding||now<departedAt||now>=arrivesAt?0:total*1000/duration}
 }
}
