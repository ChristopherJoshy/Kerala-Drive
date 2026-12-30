// Only speak authored lines. Player names, chat and mapped labels never
// reach the speech engine. Prefer an installed Malayalam voice.
const lines={
 horn:[['ഒന്ന് വഴി കൊടുക്കണേ!','Give them some room!'],['പതുക്കെ, പതുക്കെ!','Slow down a bit!']],
 rain:[['മഴ കനക്കുന്നുണ്ട്.','The rain’s picking up.'],['റോഡിൽ വെള്ളമുണ്ട്, സൂക്ഷിക്കണേ.','Watch out for standing water.']],
 shore:[['ഇന്ന് കടലിന് നല്ല ഇരമ്പലാണല്ലോ.','Hear those waves today?'],['നല്ല കാറ്റുണ്ടല്ലോ!','Quite a sea breeze!']],
 hill:[['മുകളിലൊക്കെ കോടയുണ്ട്.','There’s mist up the hill.'],['വളവിൽ സൂക്ഷിക്കണേ.','Careful on the bends.']],
 town:[['ബസ് വന്നോ?','Has the bus come yet?'],['ചായ കുടിച്ചാലോ?','How about a tea?']],
 walk:[['എങ്ങോട്ടാ?','Where are you off to?'],['സുഖമാണോ?','How’s it going?']],
 drive:[['യാത്ര എങ്ങനെയുണ്ട്?','How’s the drive?'],['നല്ല വണ്ടിയാണല്ലോ!','Nice car!']]
}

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
 private current?:SpeechSynthesisUtterance
 private gain=1
 private enabled=localStorage.getItem('chatter')!=='off'
 get active(){return this.enabled}
 set active(value:boolean){
  this.enabled=value
  if(!value)this.stop()
  localStorage.setItem('chatter',value?'on':'off')
 }
 stop(){
  if(this.current){speechSynthesis.cancel();this.current=undefined}
 }
 volume(gain:number){
  this.gain=gain
  if(gain===0)this.stop()
 }
 hear(t:number,person:{distance:number,seed:number}|undefined,walking:boolean,speed:number,place:ReturnType<typeof topic>){
  if(!this.enabled||this.gain===0||!person||t<this.next||speed>13||this.current||!window.speechSynthesis)return
  const reach=walking?24:15
  if(person.distance>=reach)return
  this.next=t+2
  const synth=window.speechSynthesis
  if(synth.speaking||synth.pending)return
  const installed=synth.getVoices().filter(v=>v.localService)
  const voices=[/^ml\b/i,/^en-IN$/i,/^en\b/i].map(pattern=>installed.filter(v=>pattern.test(v.lang.replace('_','-')))).find(v=>v.length)
  if(!voices)return
  const voice=voices[person.seed%voices.length],language=/^ml/i.test(voice.lang)?0:1
  const mode=walking?'walk':'drive'
  const category=place==='rain'||place==='horn'||Math.random()<.68?place:mode
  const choices=lines[category].filter(pair=>pair[language]!==this.last)
  const text=choices[Math.floor(Math.random()*choices.length)][language]
  const line=new SpeechSynthesisUtterance(text)
  line.voice=voice;line.lang=voice.lang
  line.pitch=.91+(person.seed%11)*.017+Math.random()*.04
  line.rate=.94+Math.random()*.13
  line.volume=Math.min(1,this.gain*(walking?.52:.34)*(1-person.distance/reach))
  line.onend=line.onerror=()=>{if(this.current===line)this.current=undefined}
  this.last=text;this.current=line
  this.next=t+13+Math.random()*17
  synth.speak(line)
 }
}
