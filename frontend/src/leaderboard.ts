import type {Network} from './network'

type DistanceRow={rank:number,name:string,metres:number,you?:boolean}
export type DistanceBoard={top:DistanceRow[],self?:DistanceRow}
const number=new Intl.NumberFormat('en-IN')

export function formatDistance(metres:number){
 if(metres<1000)return number.format(metres)+' m'
 return number.format(Math.floor(metres/1000))+'.'+String(metres%1000).padStart(3,'0')+' km'
}

export function openLeaderboard(net:Network,show:(html:string)=>void,back:()=>void){
 show(`<section class="rankings" aria-labelledby="rank-title">
  <header><button type="button" aria-label="Back to menu">‹ Menu</button>
   <h2 id="rank-title">Most travelled</h2></header>
  <div class="rank-self" aria-live="polite" hidden></div>
  <p role="status">Fetching distances…</p>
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
 function render({self,top}:DistanceBoard){
  if(!root.isConnected)return stop()
  summary.hidden=!self
  if(self){
   const rank=document.createElement('strong'),label=document.createElement('span'),distance=document.createElement('b')
   rank.textContent='#'+number.format(self.rank)
   label.textContent='Your rank'
   distance.textContent=formatDistance(self.metres)
   summary.replaceChildren(rank,label,distance)
  }
  status.textContent=!self?'Your profile is unavailable.':!top.length?'Travel one metre to start the leaderboard.':''
  status.hidden=!status.textContent
  table.hidden=!top.length
  const body=table.tBodies[0]
  body.replaceChildren()
  for(const player of top){
   const row=body.insertRow()
   if(player.you)row.setAttribute('aria-current','true')
   row.insertCell().textContent='#'+number.format(player.rank)
   row.insertCell().textContent=player.name+(player.you?' · You':'')
   row.insertCell().textContent=formatDistance(player.metres)
  }
 }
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
