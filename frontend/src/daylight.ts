import {clamp} from './map.ts'

// One 32-minute game day. Long driving afternoons and shorter nights.
export const daySeconds=1920
export const lunarDays=29.53059
const tau=2*Math.PI
function smooth(a:number,b:number,x:number){
 const t=clamp((x-a)/(b-a),0,1)
 return t*t*(3-2*t)
}
function direction(angle:number){
 const y=Math.sin(angle)
 return {x:Math.cos(angle),y:y*.978,z:y*.208}
}
export function daylight(seconds:number){
 const day=seconds/daySeconds
 const progress=day-Math.floor(day)
 const angle=progress<.68?progress*Math.PI/.68:Math.PI+(progress-.68)*Math.PI/.32
 const phase=(day/lunarDays%1)*tau
 const sun=direction(angle),moon=direction(angle-phase)
 const light=smooth(-.16,.18,sun.y)
 const warm=smooth(-.16,.035,sun.y)*(1-smooth(.05,.51,sun.y))
 const night=1-smooth(-.13,.15,sun.y)
 const moonlight=(1-Math.cos(phase))*.5*smooth(0,.42,moon.y)
 return {sun,moon,phase,light,warm,night,moonlight,progress}
}
