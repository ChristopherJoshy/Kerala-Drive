import {VoicePlayback,encodeVoice} from './voicePlayback.ts'
import {Chatter,topic} from './chatter.ts'

export class Sound {
 readonly chatter=new Chatter()
 context?:AudioContext
 private partials:OscillatorNode[]=[]
 private noise?:AudioBuffer
 private layers:GainNode[]=[]
 private volume?:GainNode
 private effects?:GainNode
 private engineTone?:BiquadFilterNode
 private roadTone?:BiquadFilterNode
 private voice?:VoicePlayback
 private voiceWall?:GainNode
 private voiceDelay?:DelayNode
 private surroundings:GainNode[]=[]
 private nextStep=0
 private nextCue=0
 private delayed?:DelayNode
 private wall?:GainNode
 private turbo=0
 private playing=false
 visibility(hidden:boolean){
  if(hidden){
   this.chatter.stop()
   this.playing=!this.radio.paused
   this.radio.pause()
   this.voice?.clear()
   void this.context?.suspend()
  }else{
   if(this.playing)void this.radio.play().catch(()=>{})
   void this.context?.resume().catch(()=>{})
  }
 }
 echo(metres:number){
  if(!this.wall||!this.delayed||!this.context)return
  const t=this.context.currentTime
  this.delayed.delayTime.setTargetAtTime(Math.min(40,metres)*2/343,t,.12)
  this.wall.gain.setTargetAtTime(.28*Math.max(0,1-metres/40),t,.15)
  this.voiceDelay!.delayTime.setTargetAtTime(Math.min(14,metres)*2/343,t,.2)
  this.voiceWall!.gain.setTargetAtTime(.085*Math.max(0,1-metres/19),t,.2)
 }
 private radio=new Audio()
 private loop?:AudioBufferSourceNode
 private music?:Promise<AudioBuffer>
 private tuning=false
 constructor(){
  this.radio.preload='none'
  this.radio.src='/monsoon.mp3'
 }
 async toggleRadio(fast:boolean){
  if(this.tuning)return
  if(this.loop){
   this.loop.stop();this.loop.disconnect();this.loop=undefined
   return ''
  }
  if(!this.radio.paused){this.radio.pause();return ''}
  this.start()
  this.tuning=true
  try{
   if(!fast){await this.radio.play();return 'Monsoon FM'}
   const context=this.context!
   this.music??=import('./synthRadio').then(m=>m.synthRadio())
   const buffer=await this.music
   const source=context.createBufferSource()
   source.buffer=buffer;source.loop=true
   source.connect(context.destination);source.start()
   this.loop=source
   return 'Backwater FM'
  }catch(error){
   this.music=undefined
   throw error
  }finally{this.tuning=false}
 }
 private mic?:MediaStream
 private processor?:ScriptProcessorNode
 private micRequest=0
 private speakingUntil=0
 get speaking(){return this.speakingUntil>performance.now()}
 private source?:MediaStreamAudioSourceNode
 start(){
  if(this.context){if(this.context.state==='suspended')void this.context.resume().catch(()=>{});return}
  const a=this.context=new AudioContext()
  const compressor=a.createDynamicsCompressor()
  compressor.threshold.value=-13;compressor.knee.value=10;compressor.ratio.value=9
  compressor.attack.value=.004;compressor.release.value=.17
  const peak=a.createWaveShaper()
  peak.curve=Float32Array.from({length:1025},(_,i)=>.66*Math.tanh(1.5*(i/512-1)))
  compressor.connect(peak).connect(a.destination)
  const effects=this.effects=a.createGain(),speech=a.createBiquadFilter()
  effects.gain.value=.86;effects.connect(compressor)
  speech.type='highpass';speech.frequency.value=135;speech.Q.value=.7
  speech.connect(compressor)
  this.voice=new VoicePlayback(a,speech)
  this.voiceDelay=a.createDelay(.12)
  this.voiceWall=a.createGain();this.voiceWall.gain.value=0
  speech.connect(this.voiceDelay).connect(this.voiceWall).connect(compressor)
  this.volume=a.createGain();this.volume.gain.value=0
  this.volume.connect(effects)
  this.delayed=a.createDelay(.3)
  this.wall=a.createGain();this.wall.gain.value=0
  this.volume.connect(this.delayed).connect(this.wall).connect(effects)
  const filter=this.engineTone=a.createBiquadFilter();filter.type='lowpass';filter.frequency.value=530
  filter.Q.value=.7
  filter.connect(this.volume)
  for(const [index,level] of [1,.34,.2,.1].entries()){
   const wave=a.createOscillator(),gain=a.createGain()
   wave.type=index===0?'triangle':'sawtooth';gain.gain.value=level
   wave.connect(gain).connect(filter);wave.start()
   this.partials.push(wave)
  }
  const noise=this.noise=a.createBuffer(1,a.sampleRate*3,a.sampleRate)
  const pcm=noise.getChannelData(0)
  for(let i=0;i<pcm.length;i++)pcm[i]=Math.random()*2-1
  const roadTone=this.roadTone=a.createBiquadFilter()
  roadTone.type='lowpass';roadTone.frequency.value=9200;roadTone.Q.value=.7
  roadTone.connect(effects)
  this.layers=[270,1120,2440,4400,3600,165].map(hz=>this.noiseBed(hz,roadTone))
  this.surroundings=[240,510,3950,1140].map(hz=>this.noiseBed(hz,effects))
  this.radio.loop=true;this.radio.volume=.33
 }
 private noiseBed(hz:number,output:AudioNode){
  const a=this.context!
  const source=a.createBufferSource(),filter=a.createBiquadFilter(),gain=a.createGain()
  source.buffer=this.noise!;source.loop=true;source.playbackRate.value=.89+Math.random()*.22
  filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=hz===2440?1.8:.72
  gain.gain.value=0;source.connect(filter).connect(gain).connect(output)
  source.start(0,Math.random()*2)
  return gain
 }
 update(rpm:number,gas:boolean,inside:boolean,running:boolean,speed:number,slip:number,wet:number,power:string,boost:number,regen:number,damage:number){
  if(!this.context)return
  const now=this.context.currentTime
  const ev=power==='electric'
  const hz=ev?78+rpm*.084:23+rpm/47
  const harmonics=ev?[1,1.49,2.01,3.02]:[1,2,3.02,4.07]
  this.partials.forEach((p,i)=>{
   const wave=ev?'sine':i?'sawtooth':'triangle'
   if(p.type!==wave)p.type=wave
   p.frequency.setTargetAtTime(hz*harmonics[i],now,.066)
  })
  const engineCutoff=ev?1750:390+rpm*.076+(gas?235:0)
  this.engineTone!.frequency.setTargetAtTime(engineCutoff*(inside?.64:1),now,.14)
  this.roadTone!.frequency.setTargetAtTime(inside?1700:9200,now,.15)
  const level=inside?.59:1
  const discharge=Math.max(0,this.turbo-boost)
  this.turbo=boost
  const road=Math.min(1,speed/55)
  const mix=[.19*Math.pow(road,.76),.107*road,Math.min(.17,Math.max(0,slip-.8)*.023),wet*(.026+.115*road),
   running?.044*boost+.20*discharge:0,running?damage*Math.min(.14,speed*.007):0]
  this.layers.forEach((g,i)=>g.gain.setTargetAtTime(mix[i]*level,now,.13))
  const engine=ev?Math.min(1,speed*.6)*(.012+(gas?.024:.016*regen)):gas?.092:.043
  this.volume!.gain.setTargetAtTime(running?engine*(inside?.72:1):0,now,.086)
 }
 ambience(walking:boolean,speed:number,wet:number,terrain:string,coast:number,height:number,person?:{distance:number,seed:number}){
  const a=this.context
  if(!a||a.state!=='running')return
  const t=a.currentTime
  const built=terrain==='u'||terrain==='i'||terrain==='yard'
  const forest=terrain==='f'||terrain==='scrub'||terrain==='wetland'
  const shelter=walking?1:.61
  const gust=.64+.19*Math.sin(t*.57)+.17*Math.sin(t*1.29)
  const surf=.66+.25*Math.sin(t*.74)+.09*Math.sin(t*1.41)
  const ocean=Math.max(0,1-Math.abs(coast)/1800)*Math.max(0,1-height/85)
  const levels=[(.017+.045*Math.min(1,height/950)+.039*Math.min(1,speed/34))*gust,
   .26*ocean*surf,.18*wet*wet*(.89+.11*Math.sin(t*1.67)),
   (forest?.061:built?.015:.031)*gust*(1-.58*wet)]
  this.surroundings.forEach((layer,i)=>layer.gain.setTargetAtTime(levels[i]*shelter,t,.35))
  if(!this.speaking)this.chatter.hear(t,person,walking,speed,topic(t<this.nextHorn,wet,coast,height,built,walking))
  if(!walking||speed<.35){this.nextStep=t;return}
  if(t<this.nextStep)return
  this.nextStep=t+Math.max(.25,.57-.081*speed)+Math.random()*.036
  const frequency=(built?1380:forest?590:865)*(1+wet*.38)*(.8+Math.random()*.4)
  this.shortNoise(frequency,.075+Math.random()*.035,(built?.24:.31)*Math.min(1,.54+speed*.16),.01)
 }
 cue(kind:'open'|'select'|'ready'){
  const a=this.context
  if(!a||a.state!=='running'||a.currentTime<this.nextCue)return
  this.nextCue=a.currentTime+.065
  const frequency=kind==='open'?1150:kind==='select'?2060:1570
  const length=kind==='ready'?.17:.077
  this.shortNoise(frequency,length,kind==='ready'?.19:.13,.008)
 }
 private shortNoise(frequency:number,length:number,level:number,attack:number){
  const a=this.context!,t=a.currentTime
  const source=a.createBufferSource(),filter=a.createBiquadFilter(),gain=a.createGain()
  source.buffer=this.noise!
  filter.type='bandpass';filter.Q.value=1.15
  filter.frequency.setValueAtTime(frequency,t)
  filter.frequency.exponentialRampToValueAtTime(frequency*.36,t+length)
  gain.gain.setValueAtTime(.001,t)
  gain.gain.linearRampToValueAtTime(level,t+attack)
  gain.gain.exponentialRampToValueAtTime(.001,t+length)
  source.connect(filter).connect(gain).connect(this.effects!)
  source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect()}
  source.start(t,Math.random());source.stop(t+length+.015)
 }
 private nextHorn=0
 horn(heavy:boolean,distance:number,pan:number){
  const a=this.context
  if(!a||a.state!=='running'||distance>=62||a.currentTime<this.nextHorn)return
  this.nextHorn=a.currentTime+1.15
  const length=heavy?.29+Math.random()*.14:.15+Math.random()*.13
  const range=distance/62,level=(1-range*range)/(1+distance/16)
  const panner=a.createStereoPanner()
  const filter=a.createBiquadFilter()
  filter.type='lowpass';filter.frequency.value=3100-1800*range;filter.Q.value=.7
  panner.pan.value=Math.max(-1,Math.min(1,pan));filter.connect(panner).connect(this.effects!)
  let playing=2
  const tuning=.951+Math.random()*.098
  for(const hz of heavy?[185,249]:[410,494]){
   const tone=a.createOscillator(),gain=a.createGain(),t=a.currentTime
   tone.type=heavy?'sawtooth':'triangle';tone.frequency.value=hz*tuning
   gain.gain.setValueAtTime(.0001,t)
   gain.gain.linearRampToValueAtTime(.12*level,t+.026)
   gain.gain.setTargetAtTime(.088*level,t+.026,.024)
   gain.gain.setTargetAtTime(0,t+length,.025)
   tone.connect(gain).connect(filter)
   tone.onended=()=>{tone.disconnect();gain.disconnect();if(!--playing){filter.disconnect();panner.disconnect()}}
   tone.start();tone.stop(t+length+.14)
  }
 }
 splash(power:number){
  const a=this.context
  if(!a||!this.noise)return
  for(const hz of [240,1200,4600]){
   const src=a.createBufferSource(),filter=a.createBiquadFilter(),gain=a.createGain()
   const start=a.currentTime+Math.random()*.048
   src.buffer=this.noise
   filter.type='bandpass';filter.frequency.setValueAtTime(hz,start)
   filter.frequency.exponentialRampToValueAtTime(hz*.38,start+.54)
   gain.gain.setValueAtTime(.001,start)
   gain.gain.linearRampToValueAtTime(power*(hz===240?.57:.28),start+.023)
   gain.gain.exponentialRampToValueAtTime(.001,start+.53+power*.37)
   src.connect(filter).connect(gain).connect(this.effects!)
   src.start(start,Math.random());src.stop(start+1)
  }
 }
 thunder(){
  const a=this.context
  if(!a||!this.noise)return
  const delay=.72+Math.random()*1.6
  for(let i=0;i<3;i++){
   const start=a.currentTime+delay+i*.44
   const src=a.createBufferSource(),filter=a.createBiquadFilter(),gain=a.createGain()
   src.buffer=this.noise;src.playbackRate.value=.32+Math.random()*.23
   filter.type='lowpass';filter.frequency.value=320-i*75
   gain.gain.setValueAtTime(.001,start)
   gain.gain.linearRampToValueAtTime(.72/(1+i),start+.11+i*.08)
   gain.gain.exponentialRampToValueAtTime(.001,start+2+i*.5)
   src.connect(filter).connect(gain).connect(this.effects!)
   src.start(start,Math.random()*.3);src.stop(start+3.3)
  }
 }
 impact(speed:number){
  const a=this.context
  if(!a||!this.noise)return
  const source=a.createBufferSource(),gain=a.createGain(),filter=a.createBiquadFilter()
  source.buffer=this.noise;source.playbackRate.value=.55+Math.random()*.5
  const start=a.currentTime
  filter.type='lowpass';filter.frequency.setValueAtTime(620+Math.min(2800,speed*95),start)
  filter.frequency.exponentialRampToValueAtTime(165,start+.23)
  gain.gain.setValueAtTime(.001,start)
  gain.gain.linearRampToValueAtTime(Math.min(.61,.11+speed*.032),start+.012)
  gain.gain.exponentialRampToValueAtTime(.001,start+.2+Math.random()*.12)
  source.connect(filter).connect(gain).connect(this.effects!);source.start(0,Math.random());source.stop(start+.38)
 }
 stopTalk(){
  this.speakingUntil=0
  this.micRequest++
  this.mic?.getTracks().forEach(t=>t.stop())
  this.source?.disconnect()
  if(this.processor){this.processor.onaudioprocess=null;this.processor.disconnect()}
  this.mic=undefined;this.source=undefined;this.processor=undefined
 }
 async talk(send:(data:string)=>void,ended:()=>void){
  this.stopTalk()
  const request=this.micRequest
  this.start()
  const a=this.context!
  let mic:MediaStream
  try{mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}})}
  catch(error){if(request!==this.micRequest)return false;throw error}
  if(request!==this.micRequest){mic.getTracks().forEach(t=>t.stop());return false}
  this.mic=mic
  mic.getAudioTracks()[0].onended=()=>{if(request===this.micRequest)ended()}
  const node=this.processor=a.createScriptProcessor(a.sampleRate<12000?2048:4096,1,1)
  this.source=a.createMediaStreamSource(mic)
  this.source.connect(node);node.connect(a.destination)
  let hangover=0
  node.onaudioprocess=e=>{
   if(request!==this.micRequest||document.hidden)return
   const pcm=e.inputBuffer.getChannelData(0)
   let energy=0
   for(let i=0;i<pcm.length;i++)energy+=pcm[i]*pcm[i]
   if(energy>pcm.length*.000012)hangover=a.currentTime+.32
   else if(a.currentTime>hangover)return
   this.speakingUntil=performance.now()+230
   send(encodeVoice(pcm,e.inputBuffer.sampleRate))
  }
  return true
 }
 silence(id:string){
  this.voice?.silence(id)
 }
 play(id:string,data:string,gain:number){
  this.voice?.play(id,data,gain)
 }
}
