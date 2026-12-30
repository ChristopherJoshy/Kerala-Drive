import type {LifeProfile} from './life'

type Brief=NonNullable<LifeProfile['pursuit']>
let panel:HTMLElement|undefined,bar:HTMLProgressElement|undefined,value:HTMLElement|undefined,caption:HTMLElement|undefined

export function pursuitDisplay(brief:Brief|undefined,units:number,stopped:number,now:number){
 if(!brief){if(panel)panel.hidden=true;return}
 if(!panel){
  panel=document.createElement('section')
  panel.className='pursuit-status'
  panel.setAttribute('aria-label','Police pursuit')
  panel.innerHTML='<strong></strong><span></span><progress max="1"></progress>'
  value=panel.querySelector('strong')!
  caption=panel.querySelector('span')!
  bar=panel.querySelector('progress')!
  document.body.append(panel)
 }
 panel.hidden=false
 const searching=brief.escapeAt!==undefined
 const detention=stopped>.08&&!searching
 const seconds=Math.max(0,((brief.escapeAt??brief.ends)-now)/1000)
 const text=detention?'Detaining':searching?'Search · '+Math.ceil(seconds)+' s':'Heat '+brief.tier+' / 3'
 const details=detention?'Move to interrupt the stop':searching?'Keep clear of the search units':
  units?units+' '+(units===1?'unit':'units')+' in pursuit':'Dispatching units'
 if(value!.textContent!==text)value!.textContent=text
 if(caption!.textContent!==details)caption!.textContent=details
 panel.classList.toggle('searching',searching)
 bar!.value=detention?Math.min(1,stopped/2):searching?Math.max(0,Math.min(1,1-seconds/12)):brief.tier/3
}
