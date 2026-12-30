import {project,roadWidth,type Atlas,type Point,type Segment,type Site} from './map.ts'

type Ground={atlas:Atlas,blocked(x:number,z:number,radius:number):boolean}
type Station={s:Segment,at:number,side:number,dir?:number}
export type WalkRoute={points:Point[],end:Station,site?:Site,length:number}
const services=new Set(['Shop','Grocery','Restaurant','Cafe','Bakery','Clothing','Clinic','Pharmacy',
 'Supermarket','Salon','Mall','Petrol pump','Bus stand','Railway station','Church','Temple','Mosque','Hospital'])
const apart=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z)
const unit=(seed:number)=>(Math.imul(seed,1664525)+1013904223>>>0)/4294967296

export function walkableRoad(s:Segment){return s.length>=1.2&&!(s.road[2]&36)}

export function sidewalk(s:Segment,at:number,side:number){
 const width=roadWidth(s.road,s.index,at/s.length)
 const gap=s.road[2]&8?0:side*(width*.5+1.13)
 return {x:s.x+at*s.dx-gap*s.dz,z:s.z+at*s.dz+gap*s.dx}
}

function clear(land:Ground,p:Point,footway:boolean,connector=false){
 const {atlas}=land
 if(atlas.blocked(p.x,p.z)||atlas.water(p.x,p.z)||land.blocked(p.x,p.z,.22))return false
 if(connector)return true
 const {s,edge}=atlas.road(p.x,p.z,-Infinity)
 return edge>.40||footway&&!!(s&&s.road[2]&8)
}

function stationKey(s:Segment){return s.road[4]+'/'+s.index}

export function walkRoute(land:Ground,start:Station,seed:number,previous?:Site):WalkRoute|undefined{
 const {atlas}=land,{s:startRoad,side}=start,origin=sidewalk(startRoad,start.at,side)
 if(!clear(land,origin,!!(startRoad.road[2]&8)))return
 // Each walker picks a nearby public destination, then follows mapped road
 // shoulders and footways toward it through the actual joined endpoints.
 const choices=[...atlas.nearSites(origin.x,origin.z,138)].filter(s=>{
  const range=Math.hypot(s[0]-origin.x,s[1]-origin.z)
  return services.has(s[4])&&s!==previous&&range>20&&range<148
 }).sort((a,b)=>Math.hypot(a[0]-origin.x,a[1]-origin.z)-Math.hypot(b[0]-origin.x,b[1]-origin.z))
 const site=choices[Math.floor(unit(seed*111)*Math.min(5,choices.length))]
 const goal=site?{x:site[0],z:site[1]}:undefined
 const travel=33+58*unit(seed*57)
 const points=[origin],seen=new Set<string>()
 let s=startRoad,at=start.at,wantedSide=side,length=0,facing=start.dir??(unit(seed*92)>.5?1:-1),reached:Site|undefined
 if(goal&&(!start.dir||previous))facing=project(s,goal.x,goal.z).t>=at?1:-1
 for(let n=0;n<18&&length<travel;n++){
  const footway=!!(s.road[2]&8)
  const arrival=goal&&site?project(s,goal.x,goal.z):undefined
  const wanted=arrival&&arrival.d<31&&arrival.t>.35&&arrival.t<s.length-.35
   &&Math.abs(arrival.t-at)>1.8&&Math.sign(arrival.t-at)===facing
  const target=wanted?arrival.t:facing>0?s.length:0
  const endAt=Math.abs(target-at)<=travel-length?target:at+facing*(travel-length)
  const stopHere=wanted&&endAt===target
  const steps=Math.max(1,Math.ceil(Math.abs(endAt-at)/2.25))
  let last=at,blocked=false
  for(let i=1;i<=steps;i++){
   const next=at+(endAt-at)*i/steps
   const point=sidewalk(s,next,wantedSide)
   if(!clear(land,point,footway,i===steps&&(next===0||next===s.length))){
    blocked=true
    break
   }
   length+=apart(points.at(-1)!,point)
   if(apart(points.at(-1)!,point)>.04)points.push(point)
   last=next
  }
  at=last
  if(blocked||length>=travel-.04)break
  if(stopHere&&site){reached=site;break}
  const key=stationKey(s)
  seen.add(key)
  const center={x:s.x+s.dx*at,z:s.z+s.dz*at}
  const incoming={x:s.dx*facing,z:s.dz*facing}
  const corner=points.at(-1)!
  let bestScore=-Infinity,next:Station|undefined,heading=0
  for(const route of atlas.at(center.x,center.z).roads){
   const key=stationKey(route)
   if(seen.has(key)||!walkableRoad(route))continue
   for(const sign of [-1,1]){
    const entry=sign>0?0:route.length
    const point={x:route.x+route.dx*entry,z:route.z+route.dz*entry}
    if(apart(point,center)>1.6)continue
    for(const nextSide of [wantedSide,-wantedSide]){
     const start=sidewalk(route,entry,nextSide),ahead=sidewalk(route,entry+sign*Math.min(2.5,route.length*.7),nextSide)
     const turn=apart(start,corner)
     if(turn>8.3||!clear(land,start,!!(route.road[2]&8),true)||!clear(land,ahead,!!(route.road[2]&8)))continue
     const midpoint={x:(start.x+corner.x)*.5,z:(start.z+corner.z)*.5}
     if(!clear(land,midpoint,false,true))continue
     const headingScore=sign*(incoming.x*route.dx+incoming.z*route.dz)*2
     const progress=goal?Math.max(-8,Math.min(8,(apart(center,goal)-apart(ahead,goal))*1.12)):0
     const score=headingScore+progress-turn*.5+(route.road[2]&8?.82:0)+unit(seed+route.index+route.road[4])*1.05
     if(score<=bestScore)continue
     bestScore=score;next={s:route,at:entry,side:nextSide};heading=sign
    }
   }
  }
  if(!next||length>=travel)break
  const join=sidewalk(next.s,next.at,next.side),gap=apart(corner,join)
  if(gap>.04){length+=gap;points.push(join)}
  s=next.s;at=next.at;wantedSide=next.side;facing=heading
 }
 if(points.length<2||length<5)return
 return {points,end:{s,at,side:wantedSide,dir:facing},site:reached,length}
}
