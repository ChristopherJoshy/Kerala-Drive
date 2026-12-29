// Original instrumental for Fast mode. Render once off the game clock,
// then loop one buffer instead of scheduling synth voices while driving.
export async function synthRadio(){
 const rate=24000,beat=60/96
 const mix=new OfflineAudioContext(1,rate*beat*32,rate)
 const bus=mix.createGain()
 bus.gain.value=.32
 bus.connect(mix.destination)
 function note(midi:number,start:number,duration:number,level:number,type:OscillatorType='sine'){
  const osc=mix.createOscillator(),gain=mix.createGain()
  const t=start*beat,end=t+duration*beat
  osc.type=type
  osc.frequency.value=440*2**((midi-69)/12)
  gain.gain.setValueAtTime(0,t)
  gain.gain.linearRampToValueAtTime(level,t+.014)
  gain.gain.exponentialRampToValueAtTime(.0001,end)
  osc.connect(gain).connect(bus)
  osc.start(t);osc.stop(end)
 }
 const harmony=[[38,53,60,64,69],[43,55,59,64,69],[36,52,59,62,67],[41,52,57,60,67]]
 for(let bar=0;bar<8;bar++){
  const [bass,...chord]=harmony[bar%4],t=bar*4
  for(const pitch of chord)note(pitch,t,3.98,.09,'triangle')
  note(bass,t,1.7,.4)
  note(bass+7,t+2.5,1.4,.26)
  for(const [i,offset] of [.5,1.25,2.75,3.5].entries()){
   const pitch=chord[(i*3+bar+(bar>3?1:0))%4]+12
   note(pitch,t+offset,Math.min(1.5,4-offset),.17)
   note(pitch+12,t+offset,.32,.05)
  }
  for(const offset of [0,1.75,2.5])note(34,t+offset,.33,.37)
  for(const offset of [1,3])note(77,t+offset,.13,.055,'triangle')
 }
 return mix.startRendering()
}
