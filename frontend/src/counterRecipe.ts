import type {TeaOrder} from './life.ts'

export const actions:Record<string,string>={
 crush:'Crush ginger',leaves:'Brew tea',milk:'Pour milk',sugar:'Add sugar',pull:'Pull chai',strain:'Strain',
 batter:'Pour batter',spread:'Spread thin',ghee:'Brush ghee',masala:'Add masala',fold:'Fold dosa',
 stretch:'Stretch dough',coil:'Coil layers',flip:'Flip porotta',fluff:'Clap layers'
}
export function menuActions(order:TeaOrder){
 const key=order.steps[order.step]
 if(!key)return []
 const options=order.steps.includes('leaves')?['leaves','milk','sugar','crush','pull','strain']:
  order.recipe==='porotta'?['stretch','coil','flip','fluff']:['batter','spread','ghee','masala','fold']
 const index=options.indexOf(key)
 const choices=[key,options[(index+1)%options.length],options[(index+2)%options.length]]
 const shift=(order.customer.length+order.step)%3
 return [...choices.slice(shift),...choices.slice(0,shift)]
}
export function preparation(order:TeaOrder,now:number){
 const wait=order.readyAt-now
 const pouring=order.step===order.steps.length
 const bonus=order.tipUntil-now
 const ready=wait<=0
 const timer=(ms:number)=>(Math.ceil(ms/100)/10).toFixed(1)+' s'
 return {ready,pouring,progress:!ready?Math.max(0,1-wait/3000):pouring?Math.max(0,bonus/2500):1,
  label:!ready?'Cooking · '+timer(wait):!pouring?actions[order.steps[order.step]]:
   bonus>0?'Hot! +₹'+order.tip+' · '+timer(bonus):'Ready to serve'}
}
