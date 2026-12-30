export const audioChannels=[
 ['master','Master'],['effects','Effects'],['engine','Engine and tyres'],['ambience','Ambience'],
 ['radio','Radio'],['voice','Nearby players'],['chatter','NPC dialogue']
] as const
export type AudioChannel=(typeof audioChannels)[number][0]
export type AudioLevels=Record<AudioChannel,number>
const defaults:AudioLevels={master:115,effects:125,engine:145,ambience:135,radio:58,voice:125,chatter:135}
const storageKey='kerala-audio-mix'
export function audioLevel(value:unknown,fallback:number){
 return typeof value==='number'&&Number.isFinite(value)?Math.round(Math.min(200,Math.max(0,value))):fallback
}

export class AudioMix {
 private levels:AudioLevels={...defaults}
 private buses=new Map<AudioChannel,GainNode>()
 private context?:AudioContext
 private muted=false
 private storage?:Pick<Storage,'getItem'|'setItem'>
 constructor(storage?:Pick<Storage,'getItem'|'setItem'>){
  this.storage=storage
  try{
   const legacy=storage?.getItem('radioLevel')
   if(legacy!=null&&legacy.trim()!=='')this.levels.radio=audioLevel(Number(legacy),this.levels.radio)
   const saved=JSON.parse(storage?.getItem(storageKey)??'null')
   if(!saved||typeof saved!=='object')return
   for(const [key] of audioChannels)this.levels[key]=audioLevel(saved[key],this.levels[key])
   this.muted=saved.muted===true
  }catch{}
 }
 get silent(){return this.muted}
 level(channel:AudioChannel){return this.levels[channel]}
 gain(channel:AudioChannel){return this.levels[channel]*.01}
 private store(){
  try{this.storage?.setItem(storageKey,JSON.stringify({...this.levels,muted:this.muted}))}catch{}
 }
 set(channel:AudioChannel,value:number){
  this.levels[channel]=audioLevel(value,this.levels[channel])
  this.apply(channel)
  this.store()
 }
 mute(muted:boolean){
  this.muted=muted
  this.apply('master')
  this.store()
 }
 chatterGain(){return this.muted?0:this.gain('master')*this.gain('chatter')}
 private target(channel:AudioChannel){
  return channel==='master'&&this.muted?0:this.gain(channel)
 }
 private apply(channel:AudioChannel){
  const node=this.buses.get(channel)
  if(!node||!this.context)return
  const now=this.context.currentTime
  node.gain.cancelScheduledValues(now)
  node.gain.setTargetAtTime(this.target(channel),now,.045)
 }
 connect(context:AudioContext){
  this.context=context
  const master=this.bus('master')
  const limiter=context.createDynamicsCompressor()
  limiter.threshold.value=-5
  limiter.knee.value=6
  limiter.ratio.value=16
  limiter.attack.value=.003
  limiter.release.value=.16
  const peak=context.createWaveShaper()
  peak.curve=Float32Array.from({length:4097},(_,index)=>Math.max(-.98,Math.min(.98,index/2048-1)))
  peak.oversample='2x'
  master.connect(limiter).connect(peak).connect(context.destination)
  for(const [channel] of audioChannels){
   if(channel!=='master'&&channel!=='chatter')this.bus(channel).connect(master)
  }
 }
 bus(channel:AudioChannel){
  const existing=this.buses.get(channel)
  if(existing)return existing
  const node=this.context!.createGain()
  node.gain.value=this.target(channel)
  this.buses.set(channel,node)
  return node
 }
}
