const sampleRate=12000
export const musicRate=24000
const maxFrame=4096
const playbackLead=.035
const maxQueuedLead=.14

type Stream={gain:GainNode,sources:Set<AudioBufferSourceNode>,next:number,agc:number}

export class VoicePlayback {
 private streams=new Map<string,Stream>()
 private context:AudioContext
 private output:AudioNode
 private rate:number
 private normalizeQuiet:boolean
 constructor(context:AudioContext,output:AudioNode,rate=sampleRate,normalizeQuiet=rate===sampleRate){
  this.rate=rate
  this.normalizeQuiet=normalizeQuiet
  this.context=context
  this.output=output
 }

 play(id:string,data:string,gain:number){
  const a=this.context
  if(a.state!=='running'||!Number.isFinite(gain)||gain<=0||data.length>Math.ceil(maxFrame/3)*4)return
  const now=a.currentTime
  let stream=this.streams.get(id)
  const start=stream&&stream.next>now+.005?stream.next:now+playbackLead
  if(start-now>maxQueuedLead)return
  let bytes:string
  try{bytes=atob(data)}catch{return}
  if(!bytes.length||bytes.length>maxFrame)return

  if(!stream){
   const level=a.createGain()
   level.gain.value=Math.min(1,gain)
   level.connect(this.output)
   stream={gain:level,sources:new Set(),next:0,agc:0}
   this.streams.set(id,stream)
  }else stream.gain.gain.setTargetAtTime(Math.min(1,gain),now,.055)

  const buffer=a.createBuffer(1,bytes.length,this.rate),samples=buffer.getChannelData(0)
  let energy=0,peak=0
  for(let i=0;i<bytes.length;i++){
   const edge=Math.min(1,i/12,(bytes.length-1-i)/12)
   const raw=(bytes.charCodeAt(i)-128)*edge/128
   samples[i]=raw;energy+=raw*raw;peak=Math.max(peak,Math.abs(raw))
  }
  if(this.normalizeQuiet){
   const rms=Math.sqrt(energy/bytes.length)
   // Ignore the room floor, lift quiet speech by up to 12 dB, then ease the
   // per-speaker gain toward its next frame to avoid audible pumping.
   const target=rms>.012?Math.min(4,Math.max(1,.18/rms)):1
   stream.agc=stream.agc===0?target:stream.agc+(target-stream.agc)*(target>stream.agc?.7:.18)
   const gain=peak>0?Math.min(stream.agc,.92/peak):1
   if(gain!==1)for(let i=0;i<samples.length;i++)samples[i]*=gain
  }
  const source=a.createBufferSource(),current=stream
  source.buffer=buffer
  source.connect(current.gain)
  current.sources.add(source)
  current.next=start+buffer.duration
  source.onended=()=>{
   source.disconnect()
   current.sources.delete(source)
   if(!current.sources.size&&this.streams.get(id)===current){
    current.gain.disconnect()
    this.streams.delete(id)
   }
  }
  source.start(start)
 }

 silence(id:string){
  const stream=this.streams.get(id)
  if(!stream)return
  this.streams.delete(id)
  stream.gain.disconnect()
  for(const source of stream.sources)source.stop()
 }

 clear(){for(const id of this.streams.keys())this.silence(id)}
}

export function encodeVoice(input:Float32Array,rate:number,outputRate=sampleRate){
 const length=Math.min(maxFrame,Math.round(input.length*outputRate/rate))
 const ratio=input.length/length
 let bytes=''
 for(let i=0;i<length;i++){
  // Average over the source interval before decimating to avoid aliasing speech.
  const start=i*ratio,end=(i+1)*ratio
  let sample=0
  for(let frame=Math.floor(start);frame<end&&frame<input.length;frame++){
   sample+=input[frame]*(Math.min(end,frame+1)-Math.max(start,frame))
  }
  bytes+=String.fromCharCode(128+Math.round(Math.max(-1,Math.min(1,sample/ratio))*127))
 }
 return btoa(bytes)
}
