import type {walkingPerson} from './people.ts'

export type Gesture='wave'|'row'|'whistle'|'drum'|'point'|'pour'|'shade'|'serve'|'clap'|'catch'|'kick'|'taste'|'salute'|'stretch'|'flinch'|'grab'|'jump'|'fall'|'death'|'struggle'|'cuff'|'arrest'|'shoot'|'punch'|'cheer'|'dance'|'bow'|'heart'|'victory'
const clamp=(t:number)=>Math.min(1,Math.max(0,t))

// Signed shoulder and elbow angles layer over the existing stride, independent
// of frame rate. A short ease-in prevents a one-frame snap out of locomotion.
export function pose(actor:ReturnType<typeof walkingPerson>,kind:Gesture,seconds:number,weight=1){
 const t=Math.max(0,seconds),s=Math.sin(t*8),c=Math.cos(t*8)
 let right=0,left=0,fore=0,other=0,lean=0,spread=0,kick=0
 switch(kind){
  case 'shoot':right=1.4;left=1.34;fore=.28;other=.39;spread=-.21;break
  case 'punch':right=1.67+.16*s;fore=.11;lean=.08;break
  case 'wave':right=1.95+s*.25;fore=.76;spread=.1*c;lean=.04*c;break
  case 'row':right=1.18+.68*s;left=right-.26;fore=other=.41-.35*c;lean=.25*c;break
  case 'whistle':right=.74;fore=1.94;left=.53;lean=.12;break
  case 'drum':right=.67+.43*s;left=.67-.43*s;fore=other=.58;lean=.1+.05*c;break
  case 'point':right=1.54+s*.12;fore=.12;left=-.2;lean=.17;break
  case 'pour':right=1.89+s*.23;left=.88;fore=.75;other=.53;lean=.12;break
  case 'shade':right=1.39;fore=1.56;lean=-.09;break
  case 'serve':right=left=.92;fore=other=.52+.25*s;lean=.16;break
  case 'clap':right=left=1;fore=other=.87;spread=-.19*(.5+.5*s);break
  case 'catch':right=left=1.7+.38*c;fore=other=.28;lean=-.09;break
  case 'kick':right=-.7;left=.88;kick=1.05*Math.sin(Math.PI*clamp((t-.14)/.66));lean=-kick*.14;break
  case 'taste':left=.68;other=2.17;lean=.08+.04*s;break
  case 'salute':right=1.09;fore=1.83;spread=-.05;break
  case 'stretch':right=left=2.75;spread=.11;lean=-.09;break
  case 'flinch':right=1.12;left=1.32;fore=other=1.45;lean=-.3;break
  case 'grab':right=1.45;fore=.17;left=.32;lean=.21;break
  case 'jump':right=-.52;left=.86;fore=.74;other=.93;spread=.14;kick=.84;lean=.13;break
  case 'fall':right=1.9+.54*s;left=1.9-.54*s;spread=.23;kick=.63*c;lean=-.12;break
  case 'death':{
   const settle=clamp(t/1.15),ease=settle*settle*(3-2*settle)
   right=1.85-.55*ease;left=1.72-.42*ease;fore=.8-.55*ease;other=.72-.48*ease
   spread=.18+.08*ease;kick=.68*(1-ease);lean=-.28*ease;break
  }
  case 'cheer':right=left=2.72+.1*s;fore=other=.2;spread=.1;lean=-.08;break
  case 'dance':right=1.28+.58*s;left=1.28-.58*s;fore=other=.62;spread=.2*c;kick=.65*s;lean=.12*c;break
  case 'bow':right=left=-.38;fore=other=.32;lean=.37;break
  case 'heart':right=1.52;left=1.47;fore=other=1.16;spread=-.12;lean=-.08;break
  case 'victory':right=2.7;left=1.85;fore=.22;other=.38;spread=.12;lean=-.06;break
  case 'struggle':right=1.16+s;left=1.16-s;fore=.92+c*.7;other=.92-c*.7;lean=.13*c;break
  case 'cuff':right=left=-.65;fore=other=.44;spread=-.174;lean=.16;break
  case 'arrest':right=left=.57;fore=other=.31;spread=-.14;lean=.16;break
 }
 const w=clamp(weight)*clamp(t*6)
 actor.arms.value.set(right*w,left*w,fore*w,other*w)
 actor.posture.value.set(lean*w,spread*w,kick*w,w)
}
export function oneShot(actor:ReturnType<typeof walkingPerson>,kind:Gesture,age:number){
 if(age<0||age>=1.35){
  actor.arms.value.setScalar(0);actor.posture.value.setScalar(0)
  return false
 }
 pose(actor,kind,age,(1.35-age)*4)
 return true
}

// A short-lived memory only influences the NPC that witnessed the interaction.
// Storage is scoped to this browser profile, never published to other players.
type Memory={seed:number,x:number,z:number,until:number,attitude:number}
export class Encounters{
 private recent=new Map<number,Memory>()
 private key=''
 open(profile:string){
  this.recent.clear()
  this.key='street-memory:'+profile
  try{
   const saved=JSON.parse(localStorage.getItem(this.key)??'[]')
   if(Array.isArray(saved))for(const m of saved.slice(-64)){
    if(m&&[m.seed,m.x,m.z,m.until,m.attitude].every(Number.isFinite)&&m.until>Date.now())this.recent.set(m.seed,m)
   }
  }catch{}
 }
 remember(seed:number,x:number,z:number,attitude:number,now=Date.now()){
  this.recent.delete(seed)
  if(this.recent.size>=64)this.recent.delete(this.recent.keys().next().value!)
  this.recent.set(seed,{seed,x,z,until:now+30*60*1000,attitude})
  if(this.key)try{localStorage.setItem(this.key,JSON.stringify([...this.recent.values()]))}catch{}
 }
 get(seed:number,now=Date.now()){
  const m=this.recent.get(seed)
  if(m&&m.until<=now){this.recent.delete(seed);return}
  return m
 }
}
