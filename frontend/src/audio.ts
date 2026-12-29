export class Sound {
 context?:AudioContext
 private partials:OscillatorNode[]=[]
 private noise?:AudioBuffer
 private layers:GainNode[]=[]
 private volume?:GainNode
 private delayed?:DelayNode
 private wall?:GainNode
 private turbo=0
 private playing=false
 visibility(hidden:boolean){
  if(hidden){
   this.playing=!this.radio.paused
   this.radio.pause()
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
 private voices=new Map<string,Set<AudioBufferSourceNode>>()
 private next=new Map<string,number>()
 start(){
  if(this.context){if(this.context.state==='suspended')void this.context.resume();return}
  const a=this.context=new AudioContext()
  this.volume=a.createGain();this.volume.gain.value=0
  this.volume.connect(a.destination)
  this.delayed=a.createDelay(.3)
  this.wall=a.createGain();this.wall.gain.value=0
  this.volume.connect(this.delayed).connect(this.wall).connect(a.destination)
  const filter=a.createBiquadFilter();filter.type='lowpass';filter.frequency.value=530
  filter.connect(this.volume)
  for(const [index,level] of [1,.51,.21,.15].entries()){
   const wave=a.createOscillator(),gain=a.createGain()
   wave.type=index===0?'triangle':'sawtooth';gain.gain.value=level
   wave.connect(gain).connect(filter);wave.start()
   this.partials.push(wave)
  }
  const noise=this.noise=a.createBuffer(1,a.sampleRate*3,a.sampleRate)
  const pcm=noise.getChannelData(0)
  for(let i=0;i<pcm.length;i++)pcm[i]=Math.random()*2-1
  for(const frequency of [380,1500,3050,7400,5200,220]){
   const source=a.createBufferSource(),filter=a.createBiquadFilter(),gain=a.createGain()
   source.buffer=noise;source.loop=true;source.playbackRate.value=.88+Math.random()*.24
   filter.type='bandpass';filter.frequency.value=frequency
   gain.gain.value=0;source.connect(filter).connect(gain).connect(a.destination)
   this.layers.push(gain);source.start(0,Math.random()*2)
  }
  this.radio.loop=true;this.radio.volume=.33
 }
 update(rpm:number,gas:boolean,inside:boolean,running:boolean,speed:number,slip:number,wet:number,power:string,boost:number,regen:number,damage:number){
  if(!this.context)return
  const now=this.context.currentTime
  const jitter=.99+Math.random()*.02
  const ev=power==='electric'
  const hz=ev?96+rpm*.085:21+rpm/51
  this.partials.forEach((p,i)=>{
   const wave=ev?'sine':i?'sawtooth':'triangle'
   if(p.type!==wave)p.type=wave
   p.frequency.setTargetAtTime(hz*[1,2,3.02,4.04][i]*(ev?1:jitter),now,.045)
  })
  const level=inside?.46:1
  const discharge=Math.max(0,this.turbo-boost)
  this.turbo=boost
  const mix=[Math.min(.25,speed*.005),Math.min(.08,speed*.002),Math.min(.13,slip*.018),wet*(.055+speed*.001),
   running?.027*boost+.18*discharge:0,running?damage*Math.min(.12,speed*.006):0]
  this.layers.forEach((g,i)=>g.gain.setTargetAtTime(mix[i]*level,now,.13))
  const engine=ev?Math.min(1,speed*.6)*(.007+(gas?.019:.003*regen)):gas?.075:.032
  this.volume!.gain.setTargetAtTime(running?engine*(inside?.6:1):0,now,.055)
 }
 private nextHorn=0
 horn(heavy:boolean,distance:number,pan:number){
  const a=this.context
  if(!a||distance>62||a.currentTime<this.nextHorn)return
  this.nextHorn=a.currentTime+1.6
  const length=heavy?.32:.17+Math.random()*.11
  const panner=a.createStereoPanner()
  panner.pan.value=Math.max(-1,Math.min(1,pan));panner.connect(a.destination)
  for(const hz of heavy?[293,363]:[405,502]){
   const tone=a.createOscillator(),gain=a.createGain(),t=a.currentTime
   tone.type='triangle';tone.frequency.value=hz*(.99+Math.random()*.02)
   gain.gain.setValueAtTime(.0001,t)
   gain.gain.linearRampToValueAtTime(.115/(1+distance*.09),t+.012)
   gain.gain.exponentialRampToValueAtTime(.0001,t+length+.067)
   tone.connect(gain).connect(panner);tone.start();tone.stop(t+length+.08)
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
   gain.gain.setValueAtTime(power*(hz===240?.94:.36),start)
   gain.gain.exponentialRampToValueAtTime(.001,start+.53+power*.37)
   src.connect(filter).connect(gain).connect(a.destination)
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
   filter.type='lowpass';filter.frequency.value=195-i*49
   gain.gain.setValueAtTime(.94/(1+i),start)
   gain.gain.exponentialRampToValueAtTime(.001,start+2+i*.5)
   src.connect(filter).connect(gain).connect(a.destination)
   src.start(start,Math.random()*.3);src.stop(start+3.3)
  }
 }
 impact(speed:number){
  const a=this.context
  if(!a||!this.noise)return
  const source=a.createBufferSource(),gain=a.createGain(),filter=a.createBiquadFilter()
  source.buffer=this.noise;source.playbackRate.value=.55+Math.random()*.5
  filter.type='lowpass';filter.frequency.value=340+Math.random()*670
  gain.gain.setValueAtTime(Math.min(.76,.15+speed*.032),a.currentTime)
  gain.gain.exponentialRampToValueAtTime(.001,a.currentTime+.23+Math.random()*.12)
  source.connect(filter).connect(gain).connect(a.destination);source.start(0,Math.random());source.stop(a.currentTime+.42)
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
  try{mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})}
  catch(error){if(request!==this.micRequest)return false;throw error}
  if(request!==this.micRequest){mic.getTracks().forEach(t=>t.stop());return false}
  this.mic=mic
  mic.getAudioTracks()[0].onended=()=>{if(request===this.micRequest)ended()}
  const node=this.processor=a.createScriptProcessor(4096,1,1)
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
   let bytes=''
   for(let t=0;t<pcm.length;t+=a.sampleRate/12000)bytes+=String.fromCharCode(128+Math.round(Math.max(-1,Math.min(1,pcm[Math.floor(t)]))*127))
   send(btoa(bytes))
  }
  return true
 }
 silence(id:string){
  this.voices.get(id)?.forEach(source=>source.stop())
  this.next.delete(id)
 }
 play(id:string,data:string,gain:number){
  const a=this.context
  if(!a||a.state!=='running')return
  const bytes=atob(data),buf=a.createBuffer(1,bytes.length,12000)
  const vals=buf.getChannelData(0)
  for(let i=0;i<bytes.length;i++)vals[i]=(bytes.charCodeAt(i)-128)*gain/128
  const source=a.createBufferSource();source.buffer=buf;source.connect(a.destination)
  const start=Math.max(a.currentTime+.015,this.next.get(id)??0)
  if(start>a.currentTime+.32)return
  let playing=this.voices.get(id)
  if(!playing){playing=new Set();this.voices.set(id,playing)}
  playing.add(source)
  source.onended=()=>{
   playing.delete(source)
   if(!playing.size){this.voices.delete(id);this.next.delete(id)}
  }
  source.start(start);this.next.set(id,start+buf.duration)
 }
}
