import lines from './dialogue.json' with {type:'json'}
import times from './dialogueTimes.json' with {type:'json'}
import type {localLife} from './districtLife.ts'

type Scene=keyof typeof lines
type Speaker={distance:number,seed:number,local?:ReturnType<typeof localLife>}

export function topic(honk:boolean,wet:number,coast:number,height:number,built:boolean,walking:boolean){
 if(honk)return 'horn'
 if(wet>.56)return 'rain'
 if(Math.abs(coast)<550&&height<45)return 'shore'
 if(height>650)return 'hill'
 if(built)return 'town'
 return walking?'walk':'drive'
}

export class Chatter{
 private next=3
 private last=''
 private enabled=localStorage.getItem('chatter')!=='off'
 private subtitles=localStorage.getItem('npcCaptions')!=='off'
 private gain=1
 private context?:AudioContext
 private output?:AudioNode
 private banks=new Map<number,AudioBuffer>()
 private current?:SpeechSynthesisUtterance
 private playing?:AudioBufferSourceNode
 private generation=0
 private caption?:HTMLElement
 private hide?:ReturnType<typeof setTimeout>
 private driver=0
 private reacted=-Infinity
 get active(){return this.enabled}
 set active(value:boolean){
  this.enabled=value
  if(!value)this.stop()
  localStorage.setItem('chatter',value?'on':'off')
 }
 get captions(){return this.subtitles}
 set captions(value:boolean){
  this.subtitles=value
  if(!value&&this.caption)this.caption.hidden=true
  localStorage.setItem('npcCaptions',value?'on':'off')
 }
 connect(context:AudioContext,output:AudioNode){
  this.context=context
  this.output=output
 }
 stop(){
  this.generation++
  if(this.current){window.speechSynthesis.cancel();this.current=undefined}
  if(this.playing){this.playing.stop();this.playing=undefined}
  if(this.caption)this.caption.hidden=true
  clearTimeout(this.hide)
 }
 volume(gain:number){
  this.gain=gain
  if(gain===0)this.stop()
 }
 private show(pair:string[],duration:number){
  if(!this.subtitles||typeof document==='undefined')return
  const hud=document.getElementById('hud')
  if(!hud)return
  if(!this.caption){
   this.caption=document.createElement('div')
   this.caption.id='npcCaption'
   this.caption.setAttribute('role','status')
   hud.append(this.caption)
  }
  const ml=document.createElement('span')
  ml.lang='ml';ml.textContent=pair[0]
  this.caption.replaceChildren(ml,pair[1])
  this.caption.hidden=false
  clearTimeout(this.hide)
  this.hide=setTimeout(()=>{if(this.caption)this.caption.hidden=true},Math.max(3000,duration+700))
 }
 // Web Speech is the offline fallback only. Player names, chat, coordinates
 // and mapped labels never go to a speech service.
 private fallback(pair:string[],seed:number,level:number){
  const synth=window.speechSynthesis
  if(!synth||synth.speaking||synth.pending||typeof SpeechSynthesisUtterance==='undefined')return
  const voices=synth.getVoices().filter(v=>v.localService&&/^ml([-_]|$)/i.test(v.lang))
  if(!voices.length)return
  const voice=voices[seed%voices.length],line=new SpeechSynthesisUtterance(pair[0])
  line.voice=voice;line.lang=voice.lang
  line.volume=Math.min(1,this.gain*level)
  line.onend=line.onerror=()=>{if(this.current===line)this.current=undefined}
  this.current=line
  try{synth.speak(line)}catch{this.current=undefined}
 }
 private async speak(scene:Scene,seed:number,level:number){
  this.stop()
  const generation=this.generation
  const options=lines[scene]
  let index=Math.random()<.5?0:1
  if(options[index][0]===this.last)index=1-index
  const pair=options[index]
  this.last=pair[0]
  const speaker=(seed>>>0)%times.ms.length
  const offsets=times.ms[speaker],slot=times.topics.indexOf(scene)*2+index
  const start=offsets[slot],duration=offsets[slot+1]-start
  this.show(pair,duration)
  if(!this.enabled||!this.gain)return
  const a=this.context
  if(!a||!this.output){this.fallback(pair,speaker,level);return}
  if(a.state!=='running')return
  try{
   let bank=this.banks.get(speaker)
   if(!bank){
    const r=await fetch('/dialogue/'+speaker+'.mp3',{signal:AbortSignal.timeout(2000),priority:'low'})
    if(!r.ok)throw Error('No NPC audio')
    const bytes=await r.arrayBuffer()
    if(generation!==this.generation)return
    bank=await a.decodeAudioData(bytes)
    if(generation!==this.generation||a.state!=='running')return
    if(bank.duration+.03<offsets[offsets.length-1]/1000)throw Error('Incomplete NPC audio')
    // One bank per speaker. At 48 kHz two mono banks use at most 14 MiB.
    if(this.banks.size===2)this.banks.delete(this.banks.keys().next().value!)
    this.banks.set(speaker,bank)
    this.show(pair,duration)
   }
   const source=a.createBufferSource(),volume=a.createGain()
   source.buffer=bank
   volume.gain.value=level
   source.connect(volume).connect(this.output)
   source.onended=()=>{
    source.disconnect();volume.disconnect()
    if(this.playing===source)this.playing=undefined
   }
   source.start(0,start/1000,duration/1000)
   this.playing=source
  }catch{
   if(generation===this.generation){
    this.show(pair,duration)
    this.fallback(pair,speaker,level)
   }
  }
 }
 react(kind:string){
  if(kind!=='warning'&&kind!=='chase')return
  const t=this.context?.currentTime
  if(t===undefined||t-this.reacted<1.4)return
  if(kind==='warning'||t-this.reacted>30)this.driver=Math.floor(Math.random()*times.ms.length)
  this.reacted=t;this.next=t+10
  void this.speak(kind,this.driver,.8)
 }
 hear(t:number,person:Speaker|undefined,walking:boolean,speed:number,place:ReturnType<typeof topic>){
  if(!this.enabled&&!this.subtitles||!person||t<this.next||speed>13||this.current||this.playing)return
  const reach=walking?24:15
  if(person.distance>=reach)return
  const mode=walking?'walk':'drive'
  const category=place==='rain'||place==='horn'||Math.random()<.68?place:mode
  this.next=t+13+Math.random()*17
  const distance=person.distance/reach
  if(person.local&&walking&&this.last!==person.local.ml){
   const pair=[person.local.ml,person.local.line]
   this.last=pair[0]
   this.show(pair,3900)
   if(this.enabled&&this.gain>0)this.fallback(pair,person.seed,.67)
   return
  }
  void this.speak(category,person.seed,(walking?.76:.55)*(1-distance*distance))
 }
}
