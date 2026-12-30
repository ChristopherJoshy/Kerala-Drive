import type {Driver} from './drive'
import type {Network} from './network'
import {lifeLocations,lifeRoutes,type LifeCommand,type LifeLocation,type LifeKind} from './life'
import {busOperatorText,busService,closestActivities,teaRecipes} from './excursions'
import {el,notify} from './hud'
import {worldClock} from './clock'
import {selectedCar} from './vehicleCatalog'
import {dist} from './map'

export const kinds={pizza:'Pizza',chai:'Chai kada',bus:'Bus',fishing:'Fishing',police:'Police',dealer:'Dealers',dropoff:'Delivery'}
export const siteById=(id?:string)=>lifeLocations.find(l=>l.id===id)
export function distanceText(m:number){return m<1000?Math.ceil(m)+' m':(m/1000).toFixed(1)+' km'}
export const icon=(kind:LifeKind)=>'<svg aria-hidden="true"><use href="#'+kind+'"/></svg>'

export class Activities{
 constructor(private net:Network,private d:Driver,private show:(html:string)=>void,private map:(site:LifeLocation)=>void){}
 send(command:LifeCommand){
  if(!this.net.lifeAction(command)){notify('Waiting for the world server');return}
  ;(el('panel') as HTMLDialogElement).close()
 }
 nearby(){
  return closestActivities(lifeLocations,this.d).filter(p=>dist(p,this.d)<=p.radius)
 }
 interact(){
  const profile=this.net.life,goal=siteById(profile?.mission?.to)
  if(profile?.tea){this.open();return}
  if(profile?.fishing)this.send({action:'fish-reel'})
  else if(goal&&dist(this.d,goal)<=goal.radius)this.send({action:'complete'})
  else this.open()
 }
 tick(patrol?:{x:number,z:number,stopped:number}){
  const p=this.net.life
  if(!p)return
  const prompt=el('prompt'),near=this.nearby(),now=worldClock.now()
  const goal=siteById(p.mission?.to),ticket=p.ticket
  const work=el('work').querySelector('span')!
  const seconds=ticket?Math.max(0,Math.ceil((ticket.arrivesAt-now)/1000)):0
  el('work').classList.toggle('chased',p.wanted)
  const chase=patrol?patrol.stopped>.25?'Arrest · '+Math.max(0,2-patrol.stopped).toFixed(1)+' s':'Police · '+distanceText(dist(patrol,this.d)):'Wanted'
  const bus=busService(p)
  const label=ticket?busOperatorText(bus?.operator)+' · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):
   bus?busOperatorText(bus.operator)+' · '+p.mission?.stop+'/'+p.mission?.stops:
   goal?'Trip · ₹'+p.mission!.reward:p.tea?'Tea · '+p.tea.served+'/'+p.tea.total:p.police?'On duty':p.wanted?chase:p.fishing?'Fishing':'Jobs'
  if(work.textContent!==label)work.textContent=label
  let hint=''
  if(p.fishing)hint=now<p.fishing.biteAt?'Wait for a bite…':now<=p.fishing.endsAt?'Reel in!':'Missed it'
  else if(p.tea){
   const shop=siteById(p.tea.site)
   if(shop&&dist(shop,this.d)<=shop.radius&&this.d.mode==='walk'){
    const wait=Math.max(0,Math.ceil((p.tea.order.readyAt-now)/1000))
    hint=wait?'Tea brewing · '+wait+' s':'Serve tea'
   }
  }
  else if(goal&&dist(goal,this.d)<=goal.radius&&Math.abs(this.d.speed)<3){
   const job=p.mission!
   if(job.boardUntil)hint=now<job.boardUntil?'Boarding · '+Math.ceil((job.boardUntil-now)/1000)+' s':'Close doors'
   else hint=job.stop&&job.stops&&job.stop<job.stops?'Open bus doors':'Finish trip'
  }
  else if(!goal&&!ticket&&!p.wanted&&!p.police&&near.length&&Math.abs(this.d.speed)<3)hint=near.length===1?kinds[near[0].kind]:'Nearby · '+near.length
  prompt.classList.toggle('bite',!!p.fishing&&now>=p.fishing.biteAt&&now<=p.fishing.endsAt)
  prompt.hidden=!hint
  if(hint){
   const text=hint+(matchMedia('(pointer:coarse)').matches?'':'  ·  X')
   if(prompt.textContent!==text)prompt.textContent=text
  }
  const status=document.getElementById('tea-status')
  const readyAt=Number(status?.dataset.teaReady)
  if(p.tea&&status&&Number.isFinite(readyAt)){
   const waiting=Math.max(0,Math.ceil((readyAt-now)/1000))
   const text=waiting?'Brewing · '+waiting+' s':'Ready to serve'
   if(status.textContent!==text){
    status.textContent=text
    for(const item of document.querySelectorAll<HTMLButtonElement>('[data-tea-choice]'))item.disabled=waiting>0
   }
  }
  const boarding=document.getElementById('boarding')
  if(boarding instanceof HTMLButtonElement&&p.mission&&goal){
   const waiting=Math.max(0,Math.ceil(((p.mission.boardUntil??0)-now)/1000))
   boarding.disabled=waiting>0||dist(goal,this.d)>goal.radius||Math.abs(this.d.speed)>3
   const status=boarding.querySelector('small')!
   const text=waiting?waiting+' s boarding':'At the marked stop'
   if(status.textContent!==text)status.textContent=text
  }
 }
 open(preferred?:LifeLocation){
  const p=this.net.life
  if(!p){notify('Waiting for the world server');return}
  const entries=closestActivities(lifeLocations,this.d)
  if(preferred&&preferred.kind!=='dropoff'){
   const at=entries.findIndex(l=>l.kind===preferred.kind)
   if(at>=0)entries.splice(at,1)
   entries.unshift(preferred)
  }
  this.show('<section class="jobs"><h2>Out &amp; about</h2><strong>₹'+p.balance.toLocaleString('en-IN')+'</strong><div id="opportunities"></div></section>')
  const list=el('opportunities')
  const heading=(text:string)=>{
   const h=document.createElement('h4');h.textContent=text;list.append(h)
  }
  const button=(kind:LifeKind,label:string,info:string,click:()=>void,disabled=false)=>{
   const b=document.createElement('button')
   b.innerHTML=icon(kind)+'<span></span><small></small>'
   b.querySelector('span')!.textContent=label;b.querySelector('small')!.textContent=info
   b.onclick=click;b.disabled=disabled;list.append(b)
   return b
  }
  const trip=p.ticket??p.mission
  if(trip){
   const dest=siteById(trip.to)!
   const bus=busService(p)
   heading(p.ticket?busOperatorText(bus?.operator)+' · Passenger':bus?
    busOperatorText(bus.operator)+' · Stop '+p.mission!.stop+'/'+p.mission!.stops+' · '+p.mission!.passengers+' aboard':
    kinds[p.mission!.kind]+' · ₹'+p.mission!.reward)
   button(dest.kind,dest.name,distanceText(dist(dest,this.d)),()=>this.map(dest))
   if(p.ticket)button('bus','Get off here','Fare paid',()=>this.send({action:'alight'}))
   if(p.mission){
    const remaining=(p.mission.boardUntil??0)-worldClock.now()
    const pickup=p.mission.stop&&p.mission.stops&&p.mission.stop<p.mission.stops
    const action=pickup?p.mission.boardUntil?'Close doors':'Open doors':'Finish trip'
    const stop=button('dropoff',action,remaining>0?Math.ceil(remaining/1000)+' s boarding':'At the marked stop',()=>this.send({action:'complete'}),
     dist(dest,this.d)>dest.radius||remaining>0||Math.abs(this.d.speed)>3)
    if(bus)stop.id='boarding'
    button('dropoff','Cancel shift','',()=>this.send({action:'cancel'}))
   }
   return
  }
  if(p.tea){
   const shop=siteById(p.tea.site)!
   heading(shop.name+' · '+p.tea.served+'/'+p.tea.total+' served')
   if(dist(shop,this.d)>shop.radius||this.d.mode!=='walk')button('chai','Return to the counter','On foot',()=>this.map(shop))
   else{
    heading('Order · '+teaRecipes[p.tea.order.recipe])
    const status=document.createElement('p')
    status.id='tea-status'
    status.dataset.teaReady=String(p.tea.order.readyAt)
    status.setAttribute('role','status')
    status.textContent=worldClock.now()<p.tea.order.readyAt?'Brewing':'Ready to serve'
    list.append(status)
    for(const [recipe,label] of Object.entries(teaRecipes)){
     const b=button('chai',label,'Serve',()=>this.send({action:'tea-serve',target:recipe}),worldClock.now()<p.tea.order.readyAt)
     b.dataset.teaChoice=''
    }
   }
   button('chai','Clock out','End shift',()=>this.send({action:'cancel'}))
   return
  }
  if(p.fishing){
   button('fishing','Reel in','X',()=>this.send({action:'fish-reel'}))
   button('fishing','Put rod away','',()=>this.send({action:'cancel'}))
   return
  }
  if(p.police){
   heading('Patrol · Stop on foot within 8 m')
   for(const suspect of p.wantedNearby??[])button('police',suspect.name,'Arrest',()=>this.send({action:'arrest',target:suspect.id}))
   if(!p.wantedNearby?.length)heading('No suspects nearby. Even the tea is behaving.')
   button('police','End police shift','',()=>this.send({action:'police'}))
   return
  }
  const enforcement=()=>button('police','Traffic enforcement',p.pursuits?'On · Disable':'Off · Enable',()=>this.send({action:'pursuits'}))
  if(p.wanted){
   heading('Pursuit · Five minutes')
   heading('Keep moving · Arrest costs up to ₹300')
   enforcement()
   return
  }
  for(const place of entries){
   const {kind,id:site,name}=place,metres=dist(place,this.d)
   if(metres>place.radius)continue
   heading(name)
   if(kind==='bus'){
    for(const route of lifeRoutes.filter(r=>r.from===site)){
     const stop=siteById(route.to)!
     const operator=route.operator,service=busOperatorText(operator)
     button(kind,service+' · Drive to '+stop.name,'₹'+route.reward+' · '+route.stops+(route.stops===1?' stop':' stops'),()=>this.send({action:'bus',site,target:stop.id,operator}))
     button(kind,service+' · Ride to '+stop.name,'₹'+route.fare+' · '+Math.ceil(route.seconds/60)+' min',()=>this.send({action:'ticket',site,target:stop.id,operator}))
    }
   }else if(kind==='dealer'){
    for(const {id,price} of p.catalog){
     const car=selectedCar(id)
     if(!car)continue
     const have=p.owned.includes(id),current=p.vehicle===id
     const b=button(kind,car.name+' · '+car.topSpeed+' km/h',current?'Driving':have?'Drive':'Buy ₹'+price.toLocaleString('en-IN'),
      ()=>this.send({action:have?'equip':'buy',site,model:id}),current||!have&&p.balance<price)
     b.style.borderLeft='5px solid '+car.color
     b.title=car.description
    }
   }else if(kind==='fishing'){
    button(kind,'Cast a line',this.d.mode==='walk'?'Time the bite':'Exit car first',()=>this.send({action:'fish-cast',site}),this.d.mode!=='walk')
   }else if(kind==='police')button(kind,'Start patrol','Police',()=>this.send({action:'police',site}))
   else if(kind==='pizza')button(kind,'Deliver a pizza','Earn ₹420',()=>this.send({action:'pizza',site}))
   else if(kind==='chai'){
    button(kind,'Work the tea counter',this.d.mode==='walk'?'3 orders · ₹300':'Exit car first',()=>this.send({action:'tea-start',site}),this.d.mode!=='walk')
    button(kind,'Deliver fresh chai','Earn ₹280',()=>this.send({action:'chai',site}))
   }
  }
  heading('Find on map')
  for(const place of entries)button(place.kind,place.name,distanceText(dist(place,this.d)),()=>this.map(place))
  heading('Police · Arrest costs up to ₹300')
  enforcement()
  button('police','Join a pursuit as a suspect','5 min',()=>this.send({action:'wanted'}))
 }
}
