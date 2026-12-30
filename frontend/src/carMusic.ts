import type {Sound} from './audio.ts'
import type {Network} from './network.ts'
import {encodeVoice,musicRate} from './voicePlayback.ts'

// Local stereo goes directly to the mixer. Only the selected file can feed
// the optional mono relay. Never capture the tab, microphone or game output.
export class CarMusic{
 private player=new Audio()
 private source?:MediaElementAudioSourceNode
 private relay?:ScriptProcessorNode
 private tracks:File[]=[]
 private index=0
 private url=''
 private shared=false
 private sound:Sound
 private net:Network
 private driving:()=>boolean
 private notify:(message:string)=>void
 constructor(sound:Sound,net:Network,driving:()=>boolean,notify:(message:string)=>void){
  this.sound=sound;this.net=net;this.driving=driving;this.notify=notify
  this.player.onended=()=>{
   if(this.index+1<this.tracks.length)this.select(this.index+1)
   else this.stop()
  }
  this.player.onerror=()=>{this.stop();this.notify('Cannot play this file')}
  this.player.onplaying=this.player.onpause=()=>this.refresh()
 }
 private refresh(){
  const play=document.querySelector<HTMLButtonElement>('#musicPlay')
  if(!play)return
  const file=this.tracks[this.index]
  document.getElementById('trackName')!.textContent=file?(this.shared?'On air · ':'')+file.name:'Add music from this device'
  const list=document.querySelector<HTMLSelectElement>('#playlist')!
  if(list.length!==this.tracks.length)list.replaceChildren(...this.tracks.map((f,i)=>new Option(f.name,String(i))))
  list.hidden=list.length<2
  list.selectedIndex=this.index
  document.querySelector<HTMLButtonElement>('#musicClear')!.disabled=!file
  play.disabled=!file;play.textContent=this.player.paused?'Play · R':'Pause · R'
  document.querySelector<HTMLButtonElement>('#musicNext')!.disabled=this.tracks.length<2
  const share=document.querySelector<HTMLInputElement>('#shareMusic')!
  share.disabled=!file||!this.driving();share.checked=this.shared
 }
 bind(){
  const input=document.querySelector<HTMLInputElement>('#tracks')!
  input.onchange=()=>{
   if(!input.files?.length)return
   const files=Array.from(input.files).filter(f=>!/^wate$/i.test(f.name.replace(/\.[^.]+$/,'').trim()))
   input.value=''
   if(!files.length){this.notify('No tracks added');return}
   const start=this.tracks.length
   this.tracks.push(...files)
   // Adding more files must never silently extend a broadcast.
   this.stop()
   this.select(start)
  }
  document.getElementById('playlist')!.onchange=e=>this.select((e.target as HTMLSelectElement).selectedIndex)
  document.getElementById('musicClear')!.onclick=()=>{
   this.stop()
   this.tracks=[];this.index=0
   this.player.removeAttribute('src');this.player.load()
   URL.revokeObjectURL(this.url);this.url=''
   this.refresh()
  }
  document.getElementById('musicPlay')!.onclick=()=>this.toggle()
  document.getElementById('musicNext')!.onclick=()=>this.select((this.index+1)%this.tracks.length)
  document.getElementById('shareMusic')!.onchange=e=>{
   this.shared=(e.target as HTMLInputElement).checked&&this.driving()
   this.route()
   this.refresh()
  }
  this.refresh()
 }
 private select(index:number){
  this.player.pause()
  if(this.url)URL.revokeObjectURL(this.url)
  this.index=index
  this.player.src=this.url=URL.createObjectURL(this.tracks[index])
  this.refresh()
  this.toggle()
 }
 get loaded(){return this.tracks.length>0}
 toggle(){
  if(!this.tracks.length){this.notify('Audio · Choose music');return}
  if(!this.driving()){this.notify('Get in your car to play');return}
  if(!this.player.paused){this.stop();return}
  this.sound.start()
  const a=this.sound.context!
  if(!this.source){
   this.source=a.createMediaElementSource(this.player)
   this.source.connect(this.sound.mixer.bus('music'))
  }
  void this.player.play().then(()=>this.route()).catch(e=>{
   if(e.name!=='AbortError')this.stop()
  })
  this.refresh()
 }
 private route(){
  if(!this.source)return
  if(!this.shared||this.player.paused){
   if(this.relay){
    this.source.disconnect(this.relay);this.relay.disconnect()
    this.relay.onaudioprocess=null;this.relay=undefined
   }
   return
  }
  if(this.relay)return
  const a=this.sound.context!
  const node=this.relay=a.createScriptProcessor(a.sampleRate<32000?2048:4096,1,1)
  this.source.connect(node);node.connect(a.destination)
  node.onaudioprocess=e=>{
   if(this.relay!==node||!this.shared||!this.driving()||!this.net.listeners||this.player.paused||document.hidden)return
   this.net.send({type:'music',data:encodeVoice(e.inputBuffer.getChannelData(0),e.inputBuffer.sampleRate,musicRate)})
  }
 }
 stop(){
  this.shared=false
  this.player.pause()
  this.route();this.refresh()
 }
 update(){
  if((this.shared||!this.player.paused)&&!this.driving())this.stop()
 }
}
