import './counter.css'
import type {LifeCommand,TeaShift} from './life'
import {teaRecipes} from './excursions'
import {actions,menuActions,preparation} from './counterRecipe'
import {worldClock} from './clock'

function artwork({order:o}:TeaShift){
 const stage=o.step,done=stage===o.steps.length
 const drink=o.steps.includes('leaves'),milk=o.steps.slice(0,stage).includes('milk')
 const layers=o.recipe==='porotta'
 let food=''
 if(drink){
  food=`<path fill="none" stroke="#849aa0" stroke-width="10" d="M166 88C228 82 198 128 165 122"/>
  <path fill="url(#steel-pot)" d="M62 73L68 139Q116 161 165 139L171 73Z"/>
  <ellipse cx="116" cy="73" rx="55" ry="16" fill="#f8edd8"/>
  <ellipse cx="116" cy="73" rx="49" ry="12" fill="${milk?'#e39a52':stage?'#8a3a1c':'#82a1a3'}"/>
  ${stage?'<path fill="none" stroke="#ffedbe" stroke-width="3" d="M76 73Q110 89 155 72M124 68q19 1 17 5"/>':''}
  ${done?'<path fill="#ffe6a4" stroke="#fff9e9" stroke-width="3" d="M158 103L165 157H192L198 103Z"/><ellipse cx="178" cy="103" rx="20" ry="6" fill="#c47833" stroke="#fff8de" stroke-width="3"/>':''}`
 }else if(stage){
  const radius=stage===1?39:79
  food=done&&!layers?
   '<path fill="#eda044" stroke="#ffe08c" stroke-width="5" d="M43 94L168 54Q204 64 193 100L70 132Q36 132 43 94Z"/><path fill="#ae5827" d="M48 96Q66 91 70 127Q42 119 48 96"/><path fill="#ffdf82" d="M68 94L179 63L91 94Z"/>':
   `<ellipse cx="118" cy="96" rx="${radius}" ry="${radius*.57}" fill="${stage>=3?'#eb9d36':'#ffdf92'}" stroke="#fce9b0" stroke-width="4"/>
    ${stage>1?'<path d="M167 105Q164 66 104 71Q61 74 63 100T125 126Q191 118 179 89Q170 64 122 60M91 100Q73 77 119 79T151 104Q117 124 94 106L130 96" fill="none" stroke="#ad582a" opacity=".7" stroke-width="4" stroke-linecap="round"/>':''}
    ${o.recipe==='masala'&&stage===3?'<ellipse cx="115" cy="96" rx="44" ry="17" fill="#eeb221"/><path stroke="#71812e" stroke-width="7" d="M86 90l8 4m20 9 9-6m15-7 5 1"/>':''}`
 }
 return `<svg class="tawa" aria-hidden="true" viewBox="0 0 250 178">
 <defs><linearGradient id="steel-pot"><stop stop-color="#61737b"/><stop offset=".32" stop-color="#d3e5df"/><stop offset=".8" stop-color="#81939b"/><stop offset="1" stop-color="#41525f"/></linearGradient></defs>
 <ellipse cx="118" cy="117" rx="94" ry="51" fill="#ec7650"/>
 <path d="M186 81L242 55" stroke="#201734" stroke-width="18" stroke-linecap="round"/>
 <ellipse cx="118" cy="101" rx="97" ry="58" fill="#202139" stroke="#a7bec5" stroke-width="5"/>
 <ellipse cx="118" cy="94" rx="91" ry="48" fill="#364054"/>
 <g class="dish">${food}</g>
 ${stage?'<g class="steam" fill="none" stroke="#fffbe3" stroke-linecap="round" stroke-width="5"><path d="M95 50q-15-12 1-32M118 45q-15-18 2-36M141 50q-12-10 0-27"/></g>':''}
 </svg>`
}

export function counter(list:HTMLElement,shift:TeaShift,send:(cmd:LifeCommand)=>boolean,feedback?:string){
 const o=shift.order
 const pane=document.createElement('div')
 pane.className='counter'
 pane.innerHTML=`<div class="ticket"><small></small><b></b><span></span></div>
 <div class="plate">${artwork(shift)}
 <ol>${o.steps.map((s,i)=>'<li class="'+(i===o.step?'next':i<o.step?'done':'')+'">'+actions[s]+'</li>').join('')}</ol></div>
 <div class="heat"><i></i><strong id="tea-status"></strong></div>
 <div class="ingredients"></div><div class="counter-note" role="status"></div>`
 list.append(pane)
 pane.querySelector('.ticket small')!.textContent=o.customer+' · Order '+(shift.served+1)+' / '+shift.total
 pane.querySelector('.ticket b')!.textContent=teaRecipes[o.recipe]
 pane.querySelector('.ticket span')!.textContent='₹'+o.price+' + ₹'+o.tip+' hot tip'
 const msg=pane.querySelector('.counter-note')!
 msg.textContent=feedback||'Serve hot for a tip · ₹70 extra for all three'
 const options=menuActions(o),serve=!options.length
 const buttons=(serve?[o.recipe]:options).map(key=>{
  const button=document.createElement('button')
  button.dataset.ingredient=key
  button.textContent=serve?'Serve '+teaRecipes[o.recipe]:actions[key]
  button.onclick=()=>{
   if(send({action:serve?'tea-serve':'tea-step',target:key})){
    pendingUntil=worldClock.now()+4000
    update(worldClock.now())
   }else msg.textContent='Waiting for the world server'
  }
  pane.querySelector('.ingredients')!.append(button)
  return button
 })
 const status=pane.querySelector('#tea-status')!,bar=pane.querySelector<HTMLElement>('.heat i')!
 let pendingUntil=0
 function update(now:number){
  const state=preparation(o,now)
  const pending=now<pendingUntil
  for(const button of buttons)button.disabled=pending||!state.ready
  const label=pending?'One moment…':state.label
  if(status.textContent!==label)status.textContent=label
  bar.style.transform='scaleX('+state.progress+')'
  pane.classList.toggle('plated',state.pouring&&state.ready)
 }
 update(worldClock.now())
 return update
}
