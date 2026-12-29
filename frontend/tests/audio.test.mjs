import test from 'node:test'
import assert from 'node:assert/strict'
import {VoicePlayback,encodeVoice} from '../src/voicePlayback.ts'
import {Chatter,topic} from '../src/chatter.ts'

test('pedestrians react to the surroundings, prefer local Malayalam and respect their independent mute',()=>{
 assert.equal(topic(false,.9,0,3,true,true),'rain')
 assert.equal(topic(true,.9,0,3,true,true),'horn')
 assert.equal(topic(false,0,190,3,false,false),'shore')
 assert.equal(topic(false,0,54000,1230,false,false),'hill')
 assert.equal(topic(false,0,54000,88,false,true),'walk')
 assert.equal(topic(false,0,54000,88,false,false),'drive')
 const heard=[],prefs=new Map()
 globalThis.localStorage={getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v)}
 globalThis.SpeechSynthesisUtterance=class{constructor(text){this.text=text}}
 globalThis.window={speechSynthesis:globalThis.speechSynthesis={
  getVoices:()=>[{lang:'ml-IN',localService:false},{lang:'en-IN',localService:true},{lang:'ml-IN',localService:true}],
  speak:line=>heard.push(line),cancel(){this.cancelled=true}
 }}
 try{
  const chatter=new Chatter(),near={distance:3,seed:2}
  chatter.hear(5,undefined,true,1,'walk')
  chatter.hear(5,{...near,distance:19},false,2,'drive')
  chatter.hear(5,near,false,25,'drive')
  assert.equal(heard.length,0)
  chatter.hear(5,near,true,1,'rain')
  assert.equal(heard[0].lang,'ml-IN')
  assert.equal(heard[0].voice.localService,true)
  heard[0].onend()
  chatter.hear(6,near,true,1,'rain')
  assert.equal(heard.length,1)
  chatter.hear(36,near,true,1,'rain')
  assert.notEqual(heard[0].text,heard[1].text)
  chatter.active=false
  assert.ok(speechSynthesis.cancelled)
  new Chatter().hear(80,near,true,1,'walk')
  assert.equal(heard.length,2)
 }finally{
  for(const key of ['localStorage','SpeechSynthesisUtterance','speechSynthesis','window'])delete globalThis[key]
 }
})

function playback(){
 const sources=[],gains=[]
 const context={
  state:'running',currentTime:10,
  createGain(){
   const gain={gain:{setTargetAtTime(...args){this.target=args}},connect(){},disconnect(){this.disconnected=true}}
   gains.push(gain)
   return gain
  },
  createBuffer(_channels,length,rate){
   const samples=new Float32Array(length)
   return {duration:length/rate,getChannelData:()=>samples}
  },
  createBufferSource(){
   const source={connect(){},disconnect(){},start(at){this.started=at},stop(){this.onended()}}
   sources.push(source)
   return source
  }
 }
 return {context,sources,gains,voice:new VoicePlayback(context,{})}
}

const frame=btoa(String.fromCharCode(138).repeat(960))

test('voice gain changes smoothly and simultaneous speakers are all scheduled',()=>{
 const {voice,sources,gains,context}=playback()
 for(let i=0;i<24;i++)voice.play(String(i),frame,.78)
 assert.equal(sources.length,24)
 assert.equal(gains[0].gain.value,.78)
 context.currentTime+=.092
 voice.play('0',frame,.38)
 assert.deepEqual(gains[0].gain.target,[.38,context.currentTime,.055])
 assert.ok(Math.abs(sources[24].started-sources[0].started-.08)<1e-9)
})

test('a burst from one speaker drops stale frames without blocking other speakers',()=>{
 const {voice,sources,gains}=playback()
 for(let i=0;i<6;i++)voice.play('bursty',frame,1)
 assert.equal(sources.length,2)
 voice.play('other',frame,.3)
 assert.equal(sources.length,3)
 voice.silence('bursty')
 assert.equal(gains[0].disconnected,true)
 assert.equal(gains[1].disconnected,undefined)
 voice.clear()
 assert.equal(gains[1].disconnected,true)
})

test('speech encoding averages source samples before reducing the sample rate',()=>{
 const waveform=Float32Array.from([1,-1,1,-1,.5,.5,.5,.5])
 assert.deepEqual([...atob(encodeVoice(waveform,48000))].map(c=>c.charCodeAt(0)),[128,192])
 const {voice,sources}=playback()
 voice.play('invalid','not base64?',1)
 voice.play('empty','',1)
 voice.play('nan',frame,NaN)
 assert.equal(sources.length,0)
})
