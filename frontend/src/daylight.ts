import {clamp} from './map.ts'

// One 32-minute game day. Long driving afternoons and shorter nights.
export const daySeconds=1920
export const lunarDays=29.53059
const tau=2*Math.PI
// Sea-level Rayleigh coefficients per metre for red, green and blue,
// integrated through an exponential atmosphere of scale height 8 km.
export const rayleighDepth=[5.8e-6*8000,13.5e-6*8000,33.1e-6*8000] as const
export const horizonCurvature=2*8000/(Math.PI*6371000)
export function atmosphere(sunHeight:number,altitude:number){
 const density=Math.exp(-Math.max(0,altitude)/8000)
 // Sunlight incident on the midpoint of the scattering column. The
 // curved horizon limits the slant path even at grazing incidence.
 const mass=.5*density/Math.sqrt(Math.max(0,sunHeight)**2+horizonCurvature)
 return {density,red:Math.exp(-mass*rayleighDepth[0]),green:Math.exp(-mass*rayleighDepth[1]),blue:Math.exp(-mass*rayleighDepth[2])}
}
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
 // Keep the shadow caster on the visible disc, including the last few
 // degrees of sunset. Lifting the light shortens every evening shadow.
 const moonlit=sun.y<-.09
 return {sun,moon,phase,light,warm,night,moonlight,progress,moonlit,source:moonlit?moon:sun}
}

// Forward scattering grows along the longer path near the horizon. A
// dense rain curtain blocks the direct beam even when the air is bright.
export function shaftStrength(elevation:number,rain:number,mist:number){
 const lowSun=1-smooth(.07,.64,elevation)
 return smooth(0,.105,elevation)*(.29+.67*lowSun+.25*mist)*(1-smooth(.12,.88,rain))
}
