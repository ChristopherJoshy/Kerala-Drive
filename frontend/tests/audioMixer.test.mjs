import test from 'node:test'
import assert from 'node:assert/strict'
import {AudioMix,audioChannels} from '../src/audioMix.ts'
import {Sound} from '../src/audio.ts'
import {VoicePlayback} from '../src/voicePlayback.ts'
import {combustionSpectrum,driveAcoustics} from '../src/driveAudio.ts'

function storage(){
 const values=new Map()
 return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)}
}
function graph(){
 const nodes=[],node=(kind,fields={})=>{
  const n={kind,outputs:[],connect(other){this.outputs.push(other);return other},...fields}
  nodes.push(n)
  return n
 }
 const control=value=>({value,cancelScheduledValues(){},setTargetAtTime(...args){this.target=args}})
 const context={
  sampleRate:48000,state:'running',currentTime:4,destination:node('destination'),
  createGain:()=>node('gain',{gain:control(1)}),
  createDynamicsCompressor:()=>node('limiter',{threshold:{},knee:{},ratio:{},attack:{},release:{}}),
  createWaveShaper:()=>node('peak'),
  createBiquadFilter:()=>node('filter',{frequency:control(0),Q:control(0),gain:control(0)}),
  createDelay:()=>node('delay',{delayTime:control(0)}),
  createOscillator:()=>node('oscillator',{frequency:control(0),start(){}}),
  createPeriodicWave:(real,imag)=>({real,imag}),
  createBuffer:()=>({getChannelData:()=>new Float32Array(16)}),
  createBufferSource:()=>node('buffer',{playbackRate:control(1),start(){}}),
  createMediaElementSource:()=>node('media')
 }
 return {context,nodes}
}
test('mixer starts louder, clamps and persists individual channels and mute',()=>{
 const saved=storage()
 const mix=new AudioMix(saved)
 assert.ok(mix.level('master')>100)
 assert.ok(mix.level('engine')>100)
 assert.deepEqual(audioChannels.map(([id])=>id),['master','effects','engine','ambience','music','voice','chatter'])
 mix.set('engine',248)
 mix.set('effects',-8)
 mix.set('engine',Number.NaN)
 mix.mute(true)
 const reloaded=new AudioMix(saved)
 assert.equal(reloaded.level('engine'),200)
 assert.equal(reloaded.level('effects'),0)
 assert.equal(reloaded.silent,true)
 assert.equal(reloaded.chatterGain(),0)
 reloaded.mute(false)
 assert.ok(reloaded.chatterGain()>1)
})

test('driving layers respond to gears, throttle, speed, terrain, cabin and powertrain',()=>{
 const driving={rpm:4100,gear:2,throttle:.8,braking:false,cabin:false,moving:true,speed:28,slip:0,wet:0,power:'petrol',
  boost:0,regen:0,damage:0,model:'sundown',surface:'asphalt',pool:0,bump:0,grade:0}
 const dry=driveAcoustics(driving,.8,0)
 const wet=driveAcoustics({...driving,surface:'gravel',wet:.8,pool:.3},.8,0)
 const coast=driveAcoustics({...driving,gear:4},0,0)
 const cabin=driveAcoustics({...driving,cabin:true},.8,0)
 const idle=driveAcoustics({...driving,rpm:850,speed:0},0,0)
 const diesel=driveAcoustics({...driving,model:'bus'},.8,0)
 const electric=driveAcoustics({...driving,power:'electric',regen:.7},.8,0)
 assert.ok(wet.layers[3]>dry.layers[3]&&wet.layers[6]>dry.layers[6])
 assert.ok(dry.layers[1]<.125*(28/44)&&dry.layers[7]<.135*(28/44)**1.75)
 assert.ok(coast.gearbox>dry.gearbox&&coast.exhaust<dry.exhaust)
 assert.ok(cabin.roadCutoff<dry.roadCutoff&&cabin.engineCutoff<dry.engineCutoff)
 assert.ok(idle.firing<dry.firing&&idle.layers[0]<dry.layers[0])
 assert.ok(diesel.firing<dry.firing&&diesel.exhaust>dry.exhaust)
 assert.equal(electric.exhaust,0)
 assert.ok(electric.gearTone>dry.gearTone)
 assert.notDeepEqual(combustionSpectrum(true),combustionSpectrum(false))
})
test('playback buses ramp independently and cannot bypass the output limiter',()=>{
 const {context,nodes}=graph(),mix=new AudioMix()
 mix.connect(context)
 for(const channel of ['effects','engine','ambience','music','voice','chatter']){
  assert.deepEqual(mix.bus(channel).outputs,[mix.bus('master')])
 }
 mix.set('engine',200)
 assert.deepEqual(mix.bus('engine').gain.target,[2,4,.045])
 assert.equal(mix.bus('effects').gain.target,undefined)
 mix.mute(true)
 assert.deepEqual(mix.bus('master').gain.target,[0,4,.045])
 mix.set('master',175)
 mix.mute(false)
 assert.deepEqual(mix.bus('master').gain.target,[1.75,4,.045])
 const limiter=nodes.find(n=>n.kind==='limiter'),peak=nodes.find(n=>n.kind==='peak')
 assert.deepEqual(mix.bus('master').outputs,[limiter])
 assert.deepEqual(limiter.outputs,[peak])
 assert.deepEqual(peak.outputs,[context.destination])
 assert.equal(limiter.threshold.value,-11)
 assert.equal(limiter.ratio.value,8)
 const cap=Math.max(...peak.curve)
 assert.ok(cap<.9&&cap>.85)
 assert.ok(peak.curve[4095]>peak.curve[4094])
})
test('nearby speech uses the adjustable voice bus',()=>{
 const {context,nodes}=graph()
 globalThis.localStorage=storage()
 globalThis.Audio=class {}
 globalThis.AudioContext=function(){return context}
 try{
  const sound=new Sound()
  sound.start()
  assert.equal(nodes.some(n=>n.kind==='media'),false)
  assert.ok(nodes.find(n=>n.type==='highpass').outputs.includes(sound.mixer.bus('voice')))
  sound.setMixLevel('voice',200)
  assert.deepEqual(sound.mixer.bus('voice').gain.target,[2,4,.045])
  sound.muteMix(true)
  assert.equal(sound.mixer.silent,true)
 }finally{
  for(const name of ['localStorage','Audio','AudioContext'])delete globalThis[name]
 }
})

test('quiet player speech gets up to 12 dB of voice-only lift without clipping',()=>{
 const buffers=[]
 const context={state:'running',currentTime:0,
  createGain:()=>({gain:{value:1,setTargetAtTime(){}},connect(){},disconnect(){}}),
  createBuffer:(_channels,length)=>{const samples=new Float32Array(length);const buffer={getChannelData:()=>samples};buffers.push(buffer);return buffer},
  createBufferSource:()=>({connect(){},start(){},stop(){},disconnect(){}})}
 const output={}
 const packet=(amp)=>btoa(String.fromCharCode(...Array(120).fill(128+Math.round(amp*127))))
 const quietInput=(128+Math.round(.04*127)-128)/128
 const voice=new VoicePlayback(context,output)
 voice.play('quiet',packet(.04),1)
 const quiet=buffers[0].getChannelData(0),lift=quiet[60]/quietInput
 assert.ok(lift>3.9&&lift<=4.01,`measured quiet speech lift was ${lift.toFixed(2)}x`)
 assert.ok(Math.max(...quiet.map(Math.abs))<=.92)
 voice.play('loud',packet(.7),1)
 const loud=buffers[1].getChannelData(0)
 assert.ok(Math.abs(loud[60]-.7)<.01)
 const music=new VoicePlayback(context,output,24000)
 music.play('music',packet(.04),1)
 assert.ok(Math.abs(buffers[2].getChannelData(0)[60]-.04)<.01)
})
