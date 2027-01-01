export type DriveAudio={
 rpm:number
 gear:number
 throttle:number
 braking:boolean
 cabin:boolean
 moving:boolean
 speed:number
 slip:number
 wet:number
 power:string
 boost:number
 regen:number
 damage:number
 model:string
 surface:'asphalt'|'gravel'|'earth'|'grass'
 pool:number
 bump:number
 grade:number
 shifting?:boolean
 nitro?:number
 boosting?:boolean
 driftRatio?:number
 exitTurbo?:number
 ebrakeTap?:number
}
const cap=(v:number)=>Math.min(1,Math.max(0,v))
export const driveAcoustics=(drive:DriveAudio,load:number,discharge:number)=>{
 const {rpm,gear,braking,cabin,moving,speed,slip,wet,power,boost,regen,damage,model,surface,pool,grade,shifting,boosting,driftRatio=0,exitTurbo=0,ebrakeTap=0}=drive
 const electric=power==='electric',diesel=model==='bus'||model==='truck'||model==='van'||model==='coconut'
 const pitch=diesel?rpm/34:(model==='scarlet'||model==='nilgiri'||model==='kaveri')?rpm/15:rpm/22
 const firing=electric?190+rpm*.089:Math.max(19,pitch)
 const road=cap(speed/44),traction=cap(Math.max(slip/5.4,driftRatio*1.1,ebrakeTap*.92)),M=Number(moving)
 const ground=surface==='asphalt'?0:surface==='gravel'?1:surface==='earth'?.69:.45
 const pressure=cap(load+Math.max(0,grade)*1.45+(boosting?.35:exitTurbo*.18))
 const idle=cap(rpm/13000)
 const nosWhoosh=boosting?.22+road*.14:exitTurbo*.11
 return {
  electric,diesel,firing,
  gearbox:(electric?176:78+Math.max(0,gear)*18)+speed*(electric?8.7:4.1+gear*.23)+(boosting?42:0),
  core:M*(electric?road*(.013+pressure*.048+regen*.023):(.067+pressure*.094+idle*.019))*(shifting?.53:1),
  exhaust:M*(electric?0:(diesel?.054:.028)+pressure*(diesel?.12:.084))*(shifting?.27:1),
  induction:M*(electric?0:pressure*(.026+idle*.11)+(boosting?.045:0)),
  gearTone:M*(electric?.075*(pressure+regen+.12):.027*(.24+pressure)*road)*(shifting?.5:1),
  engineCutoff:(electric?3600:diesel?310+rpm*.16:420+rpm*.22)*(cabin?.59:1)*(boosting?1.22:1),
  exhaustCutoff:(diesel?305:440)+pressure*780,
  intakeFrequency:380+rpm*.53+(boosting?220:0),
  roadCutoff:(cabin?2300:8200)*(1-.30*ground),
  gravelFrequency:850+road*1380-ground*320,
  layers:[M*(.024+.13*road)*road*(1-ground*.2),
   M*.078*road*(1-.59*ground),
   M*.28*traction*(1-.22*wet)*(1-.52*ground),
   M*(.12*wet*road+.22*pool*road),
   M*((power==='turbo'?boost*.08+discharge*.2:0)+nosWhoosh),
   M*damage*Math.min(.16,speed*.012),
   M*ground*(.045+.24*road)*road,
   M*(.073+.038*Number(!!boosting))*road**1.75,
   M*(braking?.076*cap((speed-1)/18)*(1-.52*wet):0)],
  grit:M*ground*road,
 }
}

export function combustionSpectrum(diesel:boolean){
 const real=new Float32Array(21),imag=new Float32Array(21)
 for(let harmonic=1;harmonic<real.length;harmonic++){
  const frequency=harmonic*.48
  const amplitude=(harmonic%2===0?.65:1)*Math.exp(-(diesel?.30:.18)*harmonic)/harmonic**.35
  real[harmonic]=amplitude*Math.cos(frequency)
  imag[harmonic]=amplitude*Math.sin(frequency)
 }
 return {real,imag}
}
