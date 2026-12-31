import type {Gesture} from './gestures.ts'

const choices=[
 ['wave','👋','Wave'],['row','🚣','Row'],['whistle','🎵','Whistle'],['drum','🥁','Drum'],
 ['point','👉','Point'],['pour','🫖','Pour'],['shade','☂️','Shade'],['serve','🍽️','Serve'],
 ['clap','👏','Clap'],['catch','🙌','Catch'],['kick','🦶','Kick'],['taste','😋','Taste'],
 ['salute','🫡','Salute'],['stretch','🙆','Stretch'],['jump','🕴️','Jump'],['cheer','🎉','Cheer'],
 ['dance','💃','Dance'],['bow','🙇','Bow'],['heart','🫶','Heart'],['victory','✌️','Victory']
] as const satisfies readonly (readonly [Gesture,string,string])[]
const emotes=new Set<string>(choices.map(([kind])=>kind))
export function isEmote(value:string):value is Gesture{return emotes.has(value)}

export function emoteMenu(play:(gesture:Gesture)=>void,closed:()=>void){
 const dialog=document.createElement('dialog')
 dialog.className='emote-menu'
 dialog.setAttribute('aria-labelledby','emote-title')
 dialog.innerHTML='<div class="emote-header"><div><h2 id="emote-title">Emotes</h2><p>Pick a gesture</p></div><button class="emote-close" type="button" aria-label="Close emotes">×</button></div><div class="emote-grid" role="group" aria-label="Choose an emote"></div><p class="emote-help">Use arrow keys to move · 1–9 for quick picks · Esc to close</p>'
 const grid=dialog.querySelector<HTMLDivElement>('.emote-grid')!
 choices.forEach(([kind,icon,label],index)=>{
  const button=document.createElement('button')
  button.type='button';button.className='emote-choice'
  button.dataset.emote=kind
  button.setAttribute('aria-label',`${label}${index<9?`, shortcut ${index+1}`:''}`)
  button.innerHTML=`<span aria-hidden="true">${icon}</span><b>${label}</b>${index<9?`<kbd>${index+1}</kbd>`:''}`
  button.addEventListener('click',()=>{dialog.close();play(kind)})
  grid.append(button)
 })
 document.body.append(dialog)
 let restoreFocus:HTMLElement|null=null
 dialog.querySelector('.emote-close')!.addEventListener('click',()=>dialog.close())
 dialog.addEventListener('close',()=>{if(restoreFocus?.isConnected)restoreFocus.focus();closed()})
 dialog.addEventListener('keydown',event=>{
  const buttons=[...grid.querySelectorAll<HTMLButtonElement>('button')]
  const current=buttons.indexOf(document.activeElement as HTMLButtonElement)
  if(/^[1-9]$/.test(event.key)){event.preventDefault();buttons[Number(event.key)-1]?.click();return}
  if(!['ArrowRight','ArrowLeft','ArrowDown','ArrowUp','Home','End'].includes(event.key))return
  event.preventDefault()
  const columns=Math.max(1,getComputedStyle(grid).gridTemplateColumns.split(' ').length)
  let next=current<0?0:current
  if(event.key==='Home')next=0
  else if(event.key==='End')next=buttons.length-1
  else if(event.key==='ArrowRight')next=(next+1)%buttons.length
  else if(event.key==='ArrowLeft')next=(next+buttons.length-1)%buttons.length
  else if(event.key==='ArrowDown')next=(next+columns)%buttons.length
  else next=(next-columns+buttons.length)%buttons.length
  buttons[next].focus()
 })
 return ()=>{
  if(dialog.open)dialog.close()
  else{restoreFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;dialog.showModal();grid.querySelector('button')?.focus()}
 }
}
