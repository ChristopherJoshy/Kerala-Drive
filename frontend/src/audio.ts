import {VoicePlayback,encodeVoice,musicRate} from './voicePlayback.ts'
import {Chatter,topic} from './chatter.ts'
import {AudioMix,type AudioChannel} from './audioMix.ts'
import {combustionSpectrum,driveAcoustics,type DriveAudio} from './driveAudio.ts'

export class Sound {
 readonly chatter=new Chatter()
 readonly mixer=new AudioMix(localStorage)
 context?:AudioContext
 private partials:OscillatorNode[]=[]
 private noise?:AudioBuffer
 private layers:GainNode[]=[]
 private volume?:GainNode
 private effects?:GainNode
 private engineTone?:BiquadFilterNode
 private roadTone?:BiquadFilterNode
 private exhaustTone?:BiquadFilterNode
 private induction?:{level:GainNode,filter:BiquadFilterNode}
 private gravelTone?:BiquadFilterNode
 private oscillatorLevels:GainNode[]=[]
 private engineWaves:PeriodicWave[]=[]
 private engineFlavor=''
 private voice?:VoicePlayback
 private music?:VoicePlayback
 private voiceWall?:GainNode
 private voiceDelay?:DelayNode
 private surroundings:GainNode[]=[]
 private nextStep=0
 private nextCue=0
 private delayed?:DelayNode
 private wall?:GainNode
 private lastGear=-1
 private lastLoad=0
 private nextGrit=0
 private nextVoiceCue=0
 private nextWeather=0
 private shiftUntil=0
 private skidding=false
 private turbo=0
 private cabin=false
 visibility(hidden:boolean){
  if(hidden){
   this.chatter.stop()
   this.voice?.clear()
   this.music?.clear()
   void this.context?.suspend()
  }else{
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
 setMixLevel(channel:AudioChannel,value:number){
  this.mixer.set(channel,value)
  this.chatter.volume(this.mixer.chatterGain())
 }
 muteMix(muted:boolean){
  this.mixer.mute(muted)
  this.chatter.volume(this.mixer.chatterGain())
 }
 constructor(){
  this.chatter.volume(this.mixer.chatterGain())
 }
 startle(dog:boolean){
  const a=this.context
  if(!a||a.state!=='running')return
  const t=a.currentTime
  for(let i=0;i<2;i++){
   const voice=a.createOscillator(),formant=a.createBiquadFilter(),gain=a.createGain()
   const onset=t+i*(dog?.23:.035),length=dog?.18:.59
   voice.type='sawtooth'
   const base=(dog?240:360)+Math.random()*72
   voice.frequency.setValueAtTime(base*.66,onset)
   voice.frequency.exponentialRampToValueAtTime(base*1.42,onset+.06)
   voice.frequency.exponentialRampToValueAtTime(base*.8,onset+length)
   formant.type='bandpass';formant.frequency.value=dog?740:i?1340:830;formant.Q.value=3
   gain.gain.setValueAtTime(0,onset)
   gain.gain.linearRampToValueAtTime(.16,onset+.03)
   gain.gain.exponentialRampToValueAtTime(.001,onset+length)
   voice.connect(formant).connect(gain).connect(this.mixer.bus('effects'))
   voice.start(onset);voice.stop(onset+length)
  }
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
  this.mixer.connect(a)
  this.chatter.connect(a,this.mixer.bus('chatter'))
  this.effects=this.mixer.bus('effects')
  const engine=this.mixer.bus('engine'),ambience=this.mixer.bus('ambience'),voice=this.mixer.bus('voice')
  const speech=a.createBiquadFilter()
  speech.type='highpass';speech.frequency.value=135;speech.Q.value=.7
  speech.connect(voice)
  this.voice=new VoicePlayback(a,speech)
  this.music=new VoicePlayback(a,this.mixer.bus('music'),musicRate)
  this.voiceDelay=a.createDelay(.12)
  this.voiceWall=a.createGain();this.voiceWall.gain.value=0
  speech.connect(this.voiceDelay).connect(this.voiceWall).connect(voice)
  this.volume=a.createGain();this.volume.gain.value=0
  this.volume.connect(engine)
  this.delayed=a.createDelay(.3)
  this.wall=a.createGain();this.wall.gain.value=0
  this.volume.connect(this.delayed).connect(this.wall).connect(engine)
  const filter=this.engineTone=a.createBiquadFilter();filter.type='lowpass';filter.frequency.value=530
  filter.Q.value=.7
  filter.connect(this.volume)
  const exhaust=this.exhaustTone=a.createBiquadFilter()
  exhaust.type='lowpass';exhaust.frequency.value=670;exhaust.Q.value=.92
  exhaust.connect(engine)
  this.engineWaves=[false,true].map(diesel=>{
   const {real,imag}=combustionSpectrum(diesel)
   return a.createPeriodicWave(real,imag)
  })
  for(const [index,level] of [1,.34,.2,.1].entries()){
   const wave=a.createOscillator(),gain=a.createGain()
   wave.type=index===0?'triangle':'sine';gain.gain.value=index===0?level:0
   wave.connect(gain).connect(index===2?exhaust:index===3?engine:filter);wave.start()
   this.partials.push(wave);this.oscillatorLevels.push(gain)
  }
  const noise=this.noise=a.createBuffer(1,a.sampleRate*3,a.sampleRate)
  const pcm=noise.getChannelData(0)
  for(let i=0;i<pcm.length;i++)pcm[i]=Math.random()*2-1
  const roadTone=this.roadTone=a.createBiquadFilter()
  roadTone.type='lowpass';roadTone.frequency.value=9200;roadTone.Q.value=.7
  roadTone.connect(engine)
  const grit=this.gravelTone=a.createBiquadFilter()
  grit.type='peaking';grit.gain.value=5.5;grit.Q.value=.74;grit.connect(roadTone)
  this.layers=[221,1190,2440,4400,3600,165,880,560,1980].map((hz,i)=>this.noiseBed(hz,i===6?grit:roadTone))
  const intake=a.createBiquadFilter()
  intake.type='bandpass';intake.Q.value=1.8;intake.frequency.value=870;intake.connect(filter)
  this.induction={level:this.noiseBed(1350,intake),filter:intake}
  this.surroundings=[240,510,3950,1140].map(hz=>this.noiseBed(hz,ambience))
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
 update(drive:DriveAudio){
  if(!this.context)return
  const now=this.context.currentTime
  const {rpm,gear,throttle,braking,cabin,moving,speed,slip,wet,boost,bump}=drive
  this.cabin=cabin
  const load=braking?0:throttle
  const shifted=moving&&this.lastGear>=0&&gear!==this.lastGear
  if(shifted)this.shiftUntil=now+.105
  const discharge=Math.max(0,this.turbo-boost)
  const mix=driveAcoustics({...drive,shifting:now<this.shiftUntil},load,discharge)
  if(shifted&&now>this.nextVoiceCue){
   this.nextVoiceCue=now+.14
   this.shortNoise(mix.electric?810:260+Math.random()*160,.075,.085,.003,'engine')
  }else if(moving&&!mix.electric&&this.lastLoad>.75&&load<.12&&rpm>3150&&now>this.nextVoiceCue){
   this.nextVoiceCue=now+.45+Math.random()*.18
   this.shortNoise(140+Math.random()*130,.09+Math.random()*.095,.15,.009,'engine')
  }
  if(moving&&slip>3.2&&!this.skidding)this.shortNoise(2010+Math.random()*790,.24,.20*(1-.56*wet),.034,'engine')
  this.skidding=slip>1.4
  if(moving&&speed>3&&now>this.nextGrit&&(mix.grit>.15||Math.abs(bump)>.067)){
   this.nextGrit=now+(.08+Math.random()*.32)/(1+speed*.035)
   this.shortNoise(490+Math.random()*1700,.035+Math.random()*.09,.044+mix.grit*.10,.004,'engine')
  }
  if(moving&&discharge>.21&&this.turbo>.43&&load<.2)this.shortNoise(2100+Math.random()*930,.19,.13,.03,'engine')
  this.turbo=boost;this.lastGear=gear;this.lastLoad=load
  const flavor=mix.electric?'electric':mix.diesel?'diesel':'petrol'
  if(this.engineFlavor!==flavor){
   this.engineFlavor=flavor
   if(mix.electric)this.partials[0].type=this.partials[2].type='sine'
   else{
    const wave=this.engineWaves[Number(mix.diesel)]
    this.partials[0].setPeriodicWave(wave);this.partials[2].setPeriodicWave(wave)
   }
  }
  const idleVariation=1+(Math.sin(now*8.3)+Math.sin(now*3.1))*(rpm<1250?.004:.0014)
  const pitch=[mix.firing*idleVariation,mix.firing*(mix.electric?1.502:.501),mix.firing*.502,mix.gearbox]
  this.partials.forEach((p,i)=>p.frequency.setTargetAtTime(pitch[i],now,shifted?.034:.067))
  const cage=cabin?.62:1
  const gains=[1,mix.electric?.22:.11,mix.exhaust*cage,mix.gearTone*cage]
  this.oscillatorLevels.forEach((g,i)=>g.gain.setTargetAtTime(gains[i],now,.067))
  this.engineTone!.frequency.setTargetAtTime(mix.engineCutoff,now,.14)
  this.exhaustTone!.frequency.setTargetAtTime(mix.exhaustCutoff*cage,now,.15)
  this.roadTone!.frequency.setTargetAtTime(mix.roadCutoff,now,.15)
  this.gravelTone!.frequency.setTargetAtTime(mix.gravelFrequency,now,.18)
  this.induction!.filter.frequency.setTargetAtTime(mix.intakeFrequency,now,.10)
  this.induction!.level.gain.setTargetAtTime(mix.induction,now,.083)
  this.layers.forEach((g,i)=>{
   const wind=cabin&&(i===1||i===7) ? .62 : 1
   g.gain.setTargetAtTime(mix.layers[i]*cage*wind,now,.13)
  })
  this.volume!.gain.setTargetAtTime(mix.core*cage,now,.079)
 }
 ambience(walking:boolean,speed:number,wet:number,terrain:string,coast:number,height:number,person?:{distance:number,seed:number}){
  const a=this.context
  if(!a||a.state!=='running')return
  const t=a.currentTime
  const built=terrain==='u'||terrain==='i'||terrain==='yard'
  const forest=terrain==='f'||terrain==='scrub'||terrain==='wetland'
  const shelter=walking?1:this.cabin?.42:.61
  const gust=.80+.10*Math.sin(t*.57)+.08*Math.sin(t*1.29)
  const surf=.66+.25*Math.sin(t*.74)+.09*Math.sin(t*1.41)
  const ocean=Math.max(0,1-Math.abs(coast)/1800)*Math.max(0,1-height/85)
  const levels=[(.014+.025*Math.min(1,height/950)+.018*Math.min(1,speed/34))*gust,
   .20*ocean*surf,.075*wet*wet*(.93+.07*Math.sin(t*1.67)),
   (forest?.052:built?.012:.026)*gust*(1-.58*wet)]
  this.surroundings.forEach((layer,i)=>layer.gain.setTargetAtTime(levels[i]*shelter,t,.35))
  if(t>=this.nextWeather){
   this.nextWeather=t+.37+Math.random()*1.75
   if(wet>.34){
    this.shortNoise(1250+Math.random()*1800,.035+Math.random()*.08,wet*wet*.032*shelter,.006,'ambience')
   }else if(forest&&walking&&Math.random()<.48){
    this.shortNoise(740+Math.random()*1650,.13+Math.random()*.32,.057*gust,.03,'ambience')
   }
  }
  if(!this.speaking)this.chatter.hear(t,person,walking,speed,topic(t<this.nextHorn,wet,coast,height,built,walking))
  if(!walking||speed<.35){this.nextStep=t;return}
  if(t<this.nextStep)return
  this.nextStep=t+Math.max(.25,.57-.081*speed)+Math.random()*.036
  const frequency=(built?1380:forest?590:865)*(1+wet*.38)*(.8+Math.random()*.4)
  const step=Math.min(1,.54+speed*.16)
  this.shortNoise(frequency,.075+Math.random()*.035,(built?.24:.31)*step,.01)
  this.shortNoise(110+Math.random()*105,.044,.12*step,.003)
  if(!built)this.shortNoise(2150+Math.random()*1700,.07+Math.random()*.082,.09*step,.014)
 }
 cue(kind:'open'|'select'|'ready'){
  const a=this.context
  if(!a||a.state!=='running'||a.currentTime<this.nextCue)return
  this.nextCue=a.currentTime+.065
  const frequency=kind==='open'?1150:kind==='select'?2060:1570
  const length=kind==='ready'?.17:.077
  this.shortNoise(frequency,length,kind==='ready'?.19:.13,.008)
 }
 pothole(strength:number,side:number,rear:boolean,cabin:boolean,water:number){
  if(!this.context||!this.noise)return
  const pan=side*(cabin?.57:.34),level=Math.sqrt(strength)*(rear?.91:1)
  this.shortNoise((rear?155:181)+Math.random()*23,.19,level*1.25,.005,'engine',pan)
  this.shortNoise((cabin?490:870)+Math.random()*180,.085,level*.39,.002,'engine',pan)
  if(water>.04)this.shortNoise(2100+Math.random()*600,.25,level*.19*water,.019,'engine',pan)
 }
 private shortNoise(frequency:number,length:number,level:number,attack:number,channel:AudioChannel='effects',pan=0){
  const a=this.context!,t=a.currentTime
  const source=a.createBufferSource(),filter=a.createBiquadFilter(),gain=a.createGain()
  source.buffer=this.noise!
  filter.type='bandpass';filter.Q.value=1.15
  filter.frequency.setValueAtTime(frequency,t)
  filter.frequency.exponentialRampToValueAtTime(frequency*.36,t+length)
  gain.gain.setValueAtTime(.001,t)
  gain.gain.linearRampToValueAtTime(level,t+attack)
  gain.gain.exponentialRampToValueAtTime(.001,t+length)
  source.connect(filter).connect(gain)
  const panner=pan&&a.createStereoPanner?a.createStereoPanner():undefined
  if(panner){panner.pan.value=pan;gain.connect(panner)}
  ;(panner??gain).connect(this.mixer.bus(channel))
  source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();panner?.disconnect()}
  source.start(t,Math.random());source.stop(t+length+.015)
 }
 private sweepTone(startHz:number,endHz:number,length:number,level:number,type:OscillatorType='sine',delay=0){
  const a=this.context
  if(!a||!this.effects)return
  const t=a.currentTime+delay,osc=a.createOscillator(),gain=a.createGain(),filter=a.createBiquadFilter()
  osc.type=type;osc.frequency.setValueAtTime(Math.max(1,startHz),t)
  osc.frequency.exponentialRampToValueAtTime(Math.max(1,endHz),t+length)
  filter.type='lowpass';filter.frequency.setValueAtTime(Math.max(140,startHz*4),t)
  filter.frequency.exponentialRampToValueAtTime(Math.max(140,endHz*3),t+length)
  gain.gain.setValueAtTime(.0001,t);gain.gain.linearRampToValueAtTime(level,t+Math.min(.045,length*.2))
  gain.gain.exponentialRampToValueAtTime(.0001,t+length)
  osc.connect(filter).connect(gain).connect(this.effects)
  osc.onended=()=>{osc.disconnect();filter.disconnect();gain.disconnect()}
  osc.start(t);osc.stop(t+length+.015)
 }
 private noiseSweep(startHz:number,endHz:number,length:number,level:number,delay=0,attack=.04){
  const a=this.context
  if(!a||!this.noise||!this.effects)return
  const t=a.currentTime+delay,src=a.createBufferSource(),filter=a.createBiquadFilter(),gain=a.createGain()
  src.buffer=this.noise;src.playbackRate.value=.72+Math.random()*.35
  filter.type='bandpass';filter.Q.value=.7
  filter.frequency.setValueAtTime(Math.max(45,startHz),t)
  filter.frequency.exponentialRampToValueAtTime(Math.max(45,endHz),t+length)
  gain.gain.setValueAtTime(.0001,t);gain.gain.linearRampToValueAtTime(level,t+Math.min(attack,length*.35))
  gain.gain.exponentialRampToValueAtTime(.0001,t+length)
  src.connect(filter).connect(gain).connect(this.effects)
  src.onended=()=>{src.disconnect();filter.disconnect();gain.disconnect()}
  src.start(t,Math.random()*2);src.stop(t+length+.02)
 }
 private alert?:{tone:OscillatorNode,gain:GainNode,sweep:OscillatorNode}
 siren(strength:number){
  const a=this.context
  if(!a)return
  if(!this.alert&&strength>0){
   const tone=a.createOscillator(),gain=a.createGain(),sweep=a.createOscillator(),depth=a.createGain()
   tone.frequency.value=745;tone.type='triangle'
   sweep.frequency.value=.86;depth.gain.value=274;gain.gain.value=0
   sweep.connect(depth).connect(tone.frequency);tone.connect(gain).connect(this.effects!)
   tone.start();sweep.start()
   tone.onended=()=>{tone.disconnect();gain.disconnect();sweep.disconnect();depth.disconnect()}
   this.alert={tone,gain,sweep}
  }
  const current=this.alert
  if(!current)return
  current.gain.gain.setTargetAtTime(strength*.065,a.currentTime,.09)
  if(strength<=0){
   current.tone.stop(a.currentTime+.42);current.sweep.stop(a.currentTime+.42)
   this.alert=undefined
  }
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
   src.connect(filter).connect(gain).connect(this.mixer.bus('ambience'))
   src.start(start,Math.random()*.3);src.stop(start+3.3)
  }
 }
 snap(speed:number){
  if(!this.context||this.context.state!=='running')return
  this.shortNoise(970,.13,.54,.004)
  this.shortNoise(234,.62,.55,.048)
  this.shortNoise(4120,.84,Math.min(.26,speed*.013),.12)
 }
 action(kind:'wave'|'take'|'throw'|'pop'|'cuff'|'burst'|'land'|'hit'|'rope'|'grab'|'ritual'|'summon'|'claw'|'banish'|'down'|'reload'|'equip'|'wound'){
  if(!this.context||!this.noise||this.context.state!=='running')return
  const n=(hz:number,duration:number,volume:number,attack=.005)=>this.shortNoise(hz*(.94+Math.random()*.12),duration,volume,attack)
  switch(kind){
   case 'wave':n(1140,.19,.11,.065);n(4300,.21,.05,.08);break
   case 'take':for(let i=0;i<4;i++)n(4100+i*370,.07+i*.055,.16,.006+i*.043);break
   case 'throw':this.noiseSweep(190,1450,.34,.21,0,.12);n(635,.23,.21,.028);n(1350,.2,.10,.08);break
   case 'pop':n(2420,.08,.41);n(510,.19,.35);n(5150,.58,.15,.12);break
   case 'cuff':n(3700,.08,.39);n(5250,.25,.4,.128);n(1350,.32,.22,.135);break
   case 'burst':n(130,.86,.92);n(390,.41,.61);n(3800,.82,.31,.02);break
   case 'land':n(112,.29,.47,.003);n(240,.19,.26,.009);n(820,.16,.10,.02);n(126,.22,.2,.07);break
   case 'hit':n(235,.22,.5);n(1730,.1,.25);break
   case 'rope':this.noiseSweep(2600,510,.32,.17,0,.08);n(1120,.17,.23,.018);n(2450,.2,.17,.035);n(740,.21,.09,.08);break
   case 'grab':n(260,.42,.62);n(980,.36,.25,.03);break
   case 'ritual':
    this.noiseSweep(170,1850,1.72,.20,0,.65);this.sweepTone(48,104,1.7,.15,'sine')
    this.sweepTone(96,196,1.45,.045,'triangle',.12);n(620,.7,.045,.35);break
   case 'summon':
    // A sharp broadband crack opens into two heavy, descending low roars.
    n(1900,.12,.72,.002);n(4600,.2,.35,.002);this.noiseSweep(270,48,1.25,.47,.035,.025)
    this.sweepTone(82,39,1.5,.24,'sawtooth',.025);this.sweepTone(55,31,1.7,.17,'sine',.10);break
   case 'claw':
    this.noiseSweep(3400,410,.24,.29,0,.008);this.noiseSweep(2400,320,.29,.20,.045,.008)
    n(115,.16,.14,.005);break
   case 'banish':
    this.noiseSweep(1050,70,1.18,.24,0,.12);this.sweepTone(220,42,1.24,.16,'sine')
    this.sweepTone(720,120,1.05,.065,'triangle',.08);break
   case 'down':
    // Two muffled double-beats slow down as the body settles, then fade.
    for(let i=0;i<3;i++){
     const at=i*.48,level=.17-i*.043
     this.sweepTone(68,49,.22,level,'sine',at);this.sweepTone(54,42,.19,level*.62,'sine',at+.12)
     this.noiseSweep(180,75,.24,level*.18,at,.012)
    }
    break
   case 'reload':
    n(1150,.12,.19,.004);n(2400,.09,.13,.02);n(610,.2,.16,.075)
    n(3200,.08,.20,.16);break
   case 'equip':
    n(1850,.08,.16,.003);n(760,.18,.19,.03);n(2950,.1,.12,.075);break
   case 'wound':
    this.noiseSweep(1550,150,.32,.24,0,.006);this.sweepTone(116,63,.42,.16,'sine')
    n(530,.14,.13,.045);break
  }
 }
 practiceShot(hit:boolean){
  if(!this.context||!this.noise)return
  this.shortNoise(1320+Math.random()*300,.06,.31,.002)
  this.shortNoise(hit?178:248,hit?.22:.13,hit?.31:.22,.005)
  if(hit){this.shortNoise(3250,.16,.19,.014);this.shortNoise(680,.12,.13,.028)}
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
  this.music?.silence(id)
 }
 play(id:string,data:string,gain:number,music=false){
  (music?this.music:this.voice)?.play(id,data,gain)
 }
}
