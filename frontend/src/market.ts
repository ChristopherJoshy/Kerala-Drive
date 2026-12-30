import {lifeLocations,type LifeCommand} from './life'
import {worldClock} from './clock'
import {dist,type Point} from './map'
import {selectedCar} from './vehicleCatalog'
import {el,notify} from './hud'
import type {Network} from './network'
import './market.css'

const goods=[
 ['tea-tin','Munnar tea','chai','chai kada',75],
 ['cardamom','Idukki cardamom','pizza','pizza shop',145],
 ['coir','Alappuzha coir','dealer','motor shop',95]
] as const
const title=(id:string)=>goods.find(v=>v[0]===id)?.[1]??selectedCar(id)?.name??'Unknown'
export function openMarket(net:Network,d:Point,show:(html:string)=>void,back:()=>void){
 const p=net.life
 if(!p?.market){notify('Connect to the world to trade');return}
 const {stock,revision}=p.market
 const near=lifeLocations.filter(site=>dist(d,site)<=site.radius)
 const peers=net.peers.filter(peer=>dist(d,peer)<=30)
 const spare=p.owned.filter(id=>id!=='sundown'&&id!==p.vehicle)
 const items=[...spare,...goods.filter((_,i)=>stock[i]>0).map(v=>v[0])]
 show(`<section class="market"><header><button id="marketBack">‹ Jobs</button><h2>Market</h2><b>₹${p.balance.toLocaleString('en-IN')}</b></header>
 <div id="pendingSale"></div><h3>Trade with a nearby driver</h3>
 <form id="exchange"><label>Buyer<select id="buyer"></select></label>
 <label>Offer<select id="product"></select></label>
 <label>Price in ₹<input id="ask" inputmode="numeric" required type="number" min="1"></label>
 <button>Send offer</button></form><p id="hint"></p>
 <h3>Supplies</h3><div id="goods"></div><p>Buy at the listed supplier. Other counters buy back at 90%. Carry up to ten of each.</p></section>`)
 el('marketBack').onclick=back
 const send=(command:LifeCommand)=>{
  if(!net.lifeAction({...command,revision})){notify('Waiting for the world server');return}
  ;(el('panel') as HTMLDialogElement).close()
 }
 const action=(root:HTMLElement,text:string,command:LifeCommand)=>{
  const b=document.createElement('button')
  b.textContent=text;b.onclick=()=>send(command);root.append(b)
  return b
 }
 const offer=p.offer
 if(offer&&offer.expires>worldClock.now()){
  const root=el('pendingSale')
  const name=document.createElement('b')
  name.textContent=offer.name+' offers '+title(offer.item)+' for ₹'+offer.price+(offer.damaged?' · Needs repair':'')
  root.append(name)
  action(root,'Accept',{action:'accept',target:offer.id}).disabled=p.balance<offer.price
  action(root,'Decline',{action:'decline',target:offer.id})
 }
 const buyer=el('buyer') as HTMLSelectElement,product=el('product') as HTMLSelectElement,price=el('ask') as HTMLInputElement
 const form=el('exchange') as HTMLFormElement
 form.hidden=!peers.length||!items.length
 el('hint').textContent=!items.length?'Buy supplies or park a spare car to list it. Your starter and active car stay with you.':
  !peers.length?'Park within 30 m of another driver.':'Both players must stay parked. Offers expire after 45 seconds.'
 for(const peer of peers)buyer.add(new Option(net.name(peer.id),peer.id))
 for(const id of items)product.add(new Option(title(id),id))
 const quote=()=>{
  const base=goods.find(v=>v[0]===product.value)?.[4]??p.catalog.find(c=>c.id===product.value)?.price??0
  price.max=String(2*base);price.value=String(base)
 }
 product.onchange=quote;quote()
 form.onsubmit=e=>{
  e.preventDefault()
  if(!form.hidden)send({action:'offer',price:price.valueAsNumber,target:buyer.value,model:product.value})
 }
 goods.forEach(([model,name,kind,source,cost],i)=>{
  const row=document.createElement('article')
  row.innerHTML=`<span><b>${name} × ${stock[i]}</b><small>₹${cost} · ${source}</small></span>`
  const supplier=near.find(v=>v.kind===kind),shop=near.find(v=>v.kind!==kind&&goods.some(g=>g[2]===v.kind))
  if(supplier)action(row,'Buy',{action:'purchase',model,site:supplier.id}).disabled=stock[i]>=10||cost>p.balance
  if(shop&&stock[i])action(row,'Sell ₹'+Math.floor(cost*.9),{action:'sell',model,site:shop.id})
  el('goods').append(row)
 })
}
