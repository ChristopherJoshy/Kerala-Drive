import * as T from 'three/webgpu'
import {Assembly,vehicleLabel,type Vec} from './vehicleSurfaces.ts'
import {electricBody,highClearance,openCabin,type Shape} from './vehicleCoachwork.ts'
import {placeMirror} from './vehicleMirrors.ts'

const dark=0x252834,metal=0x9da8b6

export function cabinTrim(s:Shape){
 if(openCabin(s.style))return {dash:0x313448,skin:0xd2b596,trim:0x7b5d50,seats:0xc8a58b,stitch:0xddc9ad}
 if(s.style==='classic'||s.style==='tourer')return {dash:0x342c31,skin:0xac7461,trim:0x755146,seats:0x964c41,stitch:0xeab485}
 if(highClearance(s.style))return {dash:0x2c3034,skin:0x716955,trim:0x444e52,seats:0x6e6154,stitch:0xcaa26b}
 if(electricBody(s.style))return {dash:0x30364a,skin:0x72828e,trim:0x51576d,seats:0x517184,stitch:0xa8d9dc}
 if(s.style==='rally')return {dash:0x303345,skin:0x695363,trim:0x424957,seats:0x61566b,stitch:0xd46e5f}
 return {dash:0x323744,skin:0x586377,trim:0x424859,seats:0x535c72,stitch:0xa3afc5}
}

export function premiumDashboard(a:Assembly,body:T.Group,s:Shape,eye:Vec,y:number,z:number,f:number,p:number,floor:number){
 const [x0,,eyeZ]=eye
 const width=s.width*.445,palette=cabinTrim(s)
 const profile=[-1,-.82,-.57,-.32,-.08,.19,.45,.72,1]
 const cross=(t:number):{x:number,rise:number,reach:number}=>({
  x:t*width,rise:y+Math.cos(t*Math.PI*.5)*.034,reach:z+.17-.064*t*t
 })
 a.loft('rubber',palette.dash,profile.map(t=>{
  const {x,rise,reach}=cross(t)
  return [[x,rise+.042,Math.max(f+.037,z-.163)],[x,rise+.078,z-.102],
   [x,rise+.065,reach-.116],[x,rise+.017,reach-.029],[x,rise-.035,reach]]
 }),[0,1,.04])
 a.loft('textile',palette.skin,profile.map(t=>{
  const {x,rise,reach}=cross(t)
  return [[x,rise-.124,reach+.011],[x,rise-.086,reach+.023],[x,rise-.035,reach+.001]]
 }),[0,0,1])
 a.loft('rubber',palette.trim,profile.map(t=>{
  const {x,rise,reach}=cross(t)
  return [[x,floor+.038,reach-.106],[x,rise-.153,reach-.018],[x,rise-.124,reach+.009]]
 }),[0,0,1])
 a.loft('trim',palette.stitch,profile.map(t=>{
  const {x,rise,reach}=cross(t)
  return [[x,rise-.036,reach+.003],[x,rise-.026,reach+.002]]
 }),[0,0,1])

 // The old cab-over binnacle rose into the centre of the windscreen.
 const gaugeY=y+.100,gaugeZ=z+.105
 // Close the gap from the windscreen foot down to the fascia, including
 // short cab-over noses where the dashboard used to float above the road.
 a.loft('rubber',palette.dash,profile.map(t=>{
  const {x,rise}=cross(t)
  return [[x,s.belt-.082,f+.008],[x,rise+.042,Math.max(f+.037,z-.163)]]
 }),[0,1,1])
 const hood=[-.197,-.168,-.124,0,.124,.168,.197]
 a.loft('rubber',palette.dash,hood.map(dx=>{
  const crest=gaugeY+.095-.071*(Math.abs(dx)/.198)**4
  return [[x0+dx,y+.054,gaugeZ-.216],[x0+dx,crest-.044,gaugeZ-.145],
   [x0+dx,crest,gaugeZ-.037],[x0+dx,crest-.005,gaugeZ+.018]]
 }),[0,1,0])
 a.loft('rubber',0x1c2230,hood.map(dx=>{
  const crown=gaugeY+.095-.071*(Math.abs(dx)/.198)**4
  return [[x0+dx,y-.017,gaugeZ+.019],[x0+dx,crown-.006,gaugeZ+.019]]
 }),[0,0,1])
 a.loft('trim',0x515c6c,hood.map(dx=>{
  const crown=gaugeY+.095-.071*(Math.abs(dx)/.198)**4
  return [[x0+dx,crown-.013,gaugeZ+.020],[x0+dx,crown-.009,gaugeZ+.024]]
 }),[0,0,1])

 const saddleZ=z+.204
 a.box('rubber',0x313947,[0,y-.15,saddleZ+.03],[.258,.325,.161],.045,.16)
 a.box('trim',0x6b7585,[0,y-.044,saddleZ+.121],[.199,.079,.049],.016,.15)
 const dial=vehicleLabel(electricBody(s.style)?'EV   •   READY':highClearance(s.style)?'4 × 4':s.style.toUpperCase(),'#122634','#80ffe0',.177,.052,true)
 dial.name='console_display';dial.rotation.x=.15;dial.position.set(0,y-.045,saddleZ+.149);body.add(dial)
 for(const side of [-1,1]){
  const ventX=side*width*.750,ventY=y-.008,ventZ=z+.133
  a.box('rubber',dark,[ventX,ventY,ventZ],[.179,.071,.058],.020,-.07)
  a.box('trim',0x708096,[ventX,ventY-.023,ventZ+.031],[.134,.009,.016],.004)
  for(let i=0;i<3;i++)a.box('trim',0x56647a,[ventX,ventY+(i-1)*.014,ventZ+.031],[.126,.004,.009],.002)
  a.rod('trim',metal,[side*.069,y-.108,saddleZ+.094],[side*.069,y-.108,saddleZ+.117],.023,12)
  a.rod('rubber',dark,[side*.069,y-.108,saddleZ+.114],[side*.069,y-.108,saddleZ+.124],.016,10)
 }
 a.box('paint',0x9b2d43,[0,y-.105,saddleZ+.123],[.025,.019,.014],.004)
 for(let i=0;i<5;i++){
  a.box('trim',0x758198,[(i-2)*.030,y-.159,saddleZ+.112],[.022,.016,.016],.004)
 }
 for(const side of [-1,1]){
  const matZ=(z+eyeZ)*.5
  a.box('rubber',0x171e27,[side*x0,floor+.073,matZ],[s.width*.224,.012,eyeZ-z-.26],.006)
  for(let i=0;i<7;i++)a.box('rubber',0x303946,[side*x0+(i-3)*.04,floor+.08,matZ],[.012,.004,eyeZ-z-.34])
 }

 // Size the offset from the actual eye to the left edge of the housing.
 // Reserve room for its yaw and the camera's downward pitch at 16:9.
 const mirrorZ=p+Math.min(.058,Math.max(.006,eyeZ-p-.62))
 const mx=Math.max(0,x0+.29-1.27*(eyeZ-mirrorZ-.046))
 const mirrorY=s.height-(openCabin(s.style)?.146:.166)
 a.rod('rubber',dark,[mx,mirrorY+.102,p],
  [mx,mirrorY+.034,mirrorZ-.032],.014,8)
 placeMirror(body,'mirror_rear',[mx,mirrorY,mirrorZ],.289,.073,.041,dark,.15,-.046)
 return [x0,gaugeY,gaugeZ+.039] as Vec
}
