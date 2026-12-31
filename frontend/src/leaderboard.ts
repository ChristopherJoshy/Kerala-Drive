import type {Network} from './network'

type Row={rank:number,name:string,metres:number,score?:number,you?:boolean}
type Ranking={top:Row[],self?:Row}
const categories=[
 {key:'distance',label:'Distance',title:'Most travelled',empty:'Travel one metre to join the board.'},
 {key:'caught',label:'Busted',title:'Most times caught',empty:'No drivers caught by police yet.'},
 {key:'arrests',label:'Arrests',title:'Most arrests made',empty:'No arrests by player officers yet.'},
 {key:'roadKills',label:'Road kills',title:'Fatal NPC collisions',empty:'No fatal pedestrian collisions yet.'}
] as const
type Category=typeof categories[number]['key']
export type Leaderboard=Ranking&Partial<Record<Exclude<Category,'distance'>,Ranking>>
const number=new Intl.NumberFormat('en-IN')

export function formatDistance(metres:number){
 if(metres<1000)return number.format(metres)+' m'
 return number.format(Math.floor(metres/1000))+'.'+String(metres%1000).padStart(3,'0')+' km'
}

export function formatScore(key:Category,player:Row){
 return key==='distance'?formatDistance(player.metres):number.format(player.score??0)
}

export function openLeaderboard(net:Network,show:(html:string)=>void,back:()=>void){
 show(`<section class="rankings" aria-labelledby="rank-title">
  <header><button type="button" aria-label="Back to menu">‹ Menu</button>
   <h2 id="rank-title">Most travelled</h2></header>
  <div class="rank-switch" role="group" aria-label="All-time leaderboards">
   ${categories.map(({key,label,title},i)=>`<button type="button" data-rank="${key}" aria-pressed="${i===0}" title="${title}">${label}</button>`).join('')}
  </div>
  <div class="rank-self" aria-live="polite" hidden></div>
  <p role="status">Loading ranks…</p>
  <div class="rank-scroll" tabindex="0">
   <table aria-label="All-time distance leaderboard" hidden>
    <thead><tr><th>Rank</th><th>Player</th><th>Distance</th></tr></thead>
    <tbody></tbody>
   </table>
  </div>
 </section>`)
 const root=document.querySelector<HTMLElement>('#content .rankings')!
 const dialog=root.closest('dialog')!
 const summary=root.querySelector<HTMLElement>('.rank-self')!
 const status=root.querySelector('p')!
 const table=root.querySelector('table')!
 const menu=root.querySelector('button')!
 const switches=root.querySelectorAll<HTMLButtonElement>('[data-rank]')
 let selected=categories[0] as typeof categories[number]
 let latest:Leaderboard|undefined
 function display(){
  const {key,label,title,empty}=selected
  root.querySelector('h2')!.textContent=title
  for(const button of switches)button.setAttribute('aria-pressed',String(button.dataset.rank===key))
  const board=key==='distance'?latest:latest?.[key]
  if(!board){
   summary.hidden=table.hidden=true
   status.hidden=false
   status.textContent=latest?'Waiting for the server update…':'Loading ranks…'
   return
  }
  const {self,top}=board
  table.setAttribute('aria-label','All-time · '+title)
  table.tHead!.rows[0].cells[2].textContent=key==='caught'?'Times caught':label
  summary.hidden=!self
  if(self){
   const rank=document.createElement('strong'),caption=document.createElement('span'),value=document.createElement('b')
   const ranked=(self.score??self.metres)>0
   rank.textContent=ranked?'#'+number.format(self.rank):'—'
   caption.textContent=ranked?'Your rank':'Unranked'
   value.textContent=formatScore(key,self)
   summary.replaceChildren(rank,caption,value)
  }
  status.textContent=!self?'Your profile is unavailable.':!top.length?empty:''
  status.hidden=!status.textContent
  table.hidden=!top.length
  const body=table.tBodies[0]
  body.replaceChildren()
  for(const player of top){
   const row=body.insertRow()
   if(player.you)row.setAttribute('aria-current','true')
   row.insertCell().textContent='#'+number.format(player.rank)
   row.insertCell().textContent=player.name+(player.you?' · You':'')
   row.insertCell().textContent=formatScore(key,player)
  }
 }
 function render(data:Leaderboard){
  if(!root.isConnected)return stop()
  latest=data
  display()
 }
 switches.forEach((button,i)=>button.onclick=()=>{
  selected=categories[i]
  root.querySelector('.rank-scroll')!.scrollTop=0
  display()
 })
 function request(){
  if(!root.isConnected||!dialog.open)return stop()
  if(document.hidden)return
  if(!net.admitted||!net.send({type:'leaderboard'})){
   status.textContent='Waiting for the game server…'
   status.hidden=false
  }
 }
 function stop(){
  clearInterval(timer)
  if(net.onLeaderboard===render)net.onLeaderboard=undefined
  dialog.removeEventListener('close',stop)
 }
 const timer=setInterval(request,3000)
 net.onLeaderboard=render
 menu.onclick=()=>{stop();back()}
 dialog.addEventListener('close',stop)
 menu.focus()
 request()
}
