// Gamepad API reports normalized travel, regardless of the USB driver's
// mechanical range. Set 900 degrees in the wheel driver for a 1:1 rim.
export const rimLock=2.5*Math.PI
export function wheelAxis(value:number,deadZone=.025){
 if(!Number.isFinite(value))return 0
 return Math.sign(value)*Math.min(1,Math.max(0,(Math.abs(value)-deadZone)/(1-deadZone)))
}
export function mouseAxis(x:number,width:number){
 const axis=wheelAxis(2*x/Math.max(1,width)-1,.045)
 return axis*(.54+.46*Math.abs(axis))
}
// Common non-standard wheels report separate pedals resting at +1.
// Never guess this mapping on a generic controller or a missing axis.
export function wheelPedal(value?:number){
 return value===undefined||!Number.isFinite(value)?0:Math.min(1,Math.max(0,(.95-value)/1.9))
}
export function assist(speed:number,angle:number,turn:number){
 // Keep low-speed lock. Reduce the initial keyboard input at highway
 // speeds and ease off the accelerator on a sharp turn.
 const fast=Math.min(1,Math.abs(speed)/22)
 return {turn:turn*(1-.23*fast),throttle:1-.6*fast*Math.min(1,Math.abs(angle)*5)}
}
