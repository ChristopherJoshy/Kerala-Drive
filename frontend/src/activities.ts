import type {Driver} from './drive'
import type {Network} from './network'
import {lifeLocations,lifeRoutes,type LifeCommand,type LifeLocation,type LifeProfile,type LifeKind} from './life'
import {counter} from './counter'
import {busOperatorText,busService,closestActivities} from './excursions'
import {el,notify} from './hud'
import {worldClock} from './clock'
import {selectedCar} from './vehicleCatalog'
import {dist} from './map'
import {openMarket} from './market'

export const kinds={pizza:'Pizza',chai:'Chai kada',bus:'Bus',fishing:'Fishing',police:'Police',dealer:'Dealers',dropoff:'Delivery'}
export const siteById=(id?:string)=>lifeLocations.find(l=>l.id===id)
export function distanceText(m:number){return m<1000?Math.ceil(m)+' m':(m/1000).toFixed(1)+' km'}
export const icon=(kind:LifeKind)=>'<svg aria-hidden="true"><use href="#'+kind+'"/></svg>'

export class Activities{
 constructor(private net:Network,private d:Driver,private show:(html:string)=>void,private map:(site:LifeLocation)=>void,private practice:()=>void){}
 private updateCounter?:(now:number)=>void
 receive(profile:LifeProfile,message?:string){
  const panel=el('panel') as HTMLDialogElement
  if(panel.open&&document.getElementById('pendingSale')&&profile.offer){
   openMarket(this.net,this.d,this.show,()=>this.open())
   return
  }
  if(!panel.open||!document.getElementById('opportunities'))return
  if(profile.tea)this.open(undefined,message)
  else if(this.updateCounter){this.updateCounter=undefined;panel.close()}
 }
 send(command:LifeCommand){
  if(!this.net.lifeAction(command)){notify('Waiting for the world server');return}
  if(command.action!=='tea-start')(el('panel') as HTMLDialogElement).close()
 }
 nearby(){
  return closestActivities(lifeLocations,this.d).filter(p=>dist(p,this.d)<=p.radius)
 }
 meet(site:LifeLocation){
  const here=dist(site,this.d)<=site.radius
  this.show(`<section class="market"><header><h2>Car meet</h2><b id="meetPlace"></b></header>
   <p>Park at the dealership to join the line-up. Trade within 30 m.</p>
   <button id="meetMap">Show on map</button>
   ${here?'<button id="meetGarage">Motor shop</button> <button id="meetTrade">Trade</button>':''}
   <h3 id="meetCount" aria-live="polite"></h3><div id="lineup"></div></section>`)
  el('meetPlace').textContent=site.name+' · '+distanceText(dist(site,this.d))
  el('meetMap').onclick=()=>this.map(site)
  if(here){
   el('meetGarage').onclick=()=>this.open(site)
   el('meetTrade').onclick=()=>openMarket(this.net,this.d,this.show,()=>this.meet(site))
  }
  const list=el('lineup'),count=el('meetCount')
  const refresh=()=>{
   if(!list.isConnected||!(el('panel') as HTMLDialogElement).open)return
   const rows:HTMLElement[]=[]
   const add=(name:string,model:string,speed:number)=>{
    const car=selectedCar(model)
    if(!car||Math.abs(speed)>=1)return
    const row=document.createElement('article'),label=document.createElement('span'),spec=document.createElement('b')
    label.textContent=name;spec.textContent=car.name
    row.style.borderLeft='5px solid '+car.color
    row.append(label,spec);rows.push(row)
   }
   if(here)add('You',this.d.mode,this.d.speed)
   for(const c of this.net.peers)if(dist(c,site)<=site.radius)add(this.net.name(c.id),c.model,c.speed??0)
   count.textContent=here?rows.length+' parked':'Drive here to see the line-up'
   if(here){list.replaceChildren(...rows);setTimeout(refresh,1200)}
  }
  refresh()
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
    hint='Chai kada · Order '+(p.tea.served+1)+'/'+p.tea.total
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
  if(p.tea&&(el('panel') as HTMLDialogElement).open)this.updateCounter?.(now)
  const boarding=document.getElementById('boarding')
  if(boarding instanceof HTMLButtonElement&&p.mission&&goal){
   const waiting=Math.max(0,Math.ceil(((p.mission.boardUntil??0)-now)/1000))
   boarding.disabled=waiting>0||dist(goal,this.d)>goal.radius||Math.abs(this.d.speed)>3
   const status=boarding.querySelector('small')!
   const text=waiting?waiting+' s boarding':dist(goal,this.d)>goal.radius?distanceText(dist(goal,this.d))+' away':
    Math.abs(this.d.speed)>3?'Stop here':'At the marked stop'
   if(status.textContent!==text)status.textContent=text
  }
 }
 open(preferred?:LifeLocation,feedback?:string){
  this.updateCounter=undefined
  const p=this.net.life
  if(!p&&this.net.profileConflict){
   this.show('<section class="jobs"><h2>Choose a wallet</h2><div id="opportunities"><p>Your saved progress is open in another tab.</p><button id="guest">Play as guest <small>Separate wallet for this tab</small></button><button id="retryWallet">Retry saved wallet <small>Close the other tab first</small></button></div></section>')
   const choose=(guest:boolean)=>{
    this.net.resolveProfile(guest)
    ;(el('panel') as HTMLDialogElement).close()
   }
   el('guest').onclick=()=>choose(true)
   el('retryWallet').onclick=()=>choose(false)
   return
  }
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
    stop.id='boarding'
    button('dropoff','Cancel shift','',()=>this.send({action:'cancel'}))
   }
   return
  }
  if(p.tea){
   const shop=siteById(p.tea.site)!
   list.parentElement!.querySelector('h2')!.textContent='Chai kada'
   if(dist(shop,this.d)>shop.radius||this.d.mode!=='walk')button('chai','Return to the counter','On foot',()=>this.map(shop))
   else if(p.tea.order.steps)this.updateCounter=counter(list,p.tea,cmd=>this.net.lifeAction(cmd),feedback)
   else heading('This shop needs the updated world server. Clock out and reconnect.')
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
  if(p.market)button('dealer',p.offer&&p.offer.expires>worldClock.now()?'Review trade offer':'Market & inventory','Trade within 30 m',()=>openMarket(this.net,this.d,this.show,()=>this.open()))
  const venue=entries.find(v=>v.kind==='dealer')
  if(venue)button('dealer','Car meet',venue.place+' · '+distanceText(dist(venue,this.d)),()=>this.meet(venue))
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
    if(p.market){
     const damage=p.market.dents?.[p.vehicle]?.some(Boolean)
     button(kind,'Motor shop',damage?'Repair · ₹120':'No damage',()=>this.send({action:'repair',site,model:p.vehicle,revision:p.market!.revision}),!damage||p.balance<120)
    }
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
   }else if(kind==='police'){
    button(kind,'Start patrol','Police',()=>this.send({action:'police',site}))
    button(kind,'Target practice',this.d.mode==='walk'?'Training pistol · 25 s':'Exit car first',this.practice,this.d.mode!=='walk')
   }
   else if(kind==='pizza')button(kind,'Deliver a pizza','Earn ₹420',()=>this.send({action:'pizza',site}))
   else if(kind==='chai'){
    button(kind,'Work the tea counter',this.d.mode==='walk'?'3 orders · ₹300 + tips':'Exit car first',()=>this.send({action:'tea-start',site}),this.d.mode!=='walk')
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
