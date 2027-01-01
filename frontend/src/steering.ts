// Gamepad API reports normalized travel, regardless of the USB driver's
// mechanical range. Set 900 degrees in the wheel driver for a 1:1 rim.
export const rimLock=2.5*Math.PI
// A drag started on the rim can cross twelve o'clock repeatedly. Starting
// on the hub keeps the short horizontal swipe useful for quick corrections.
export class TouchWheel{
 value=0
 private last?:number
 private swipe=false
 start(x:number,y:number,walk:boolean){
  this.swipe=walk||Math.hypot(x,y)<.42
  this.last=undefined
  this.move(x,y)
 }
 move(x:number,y:number){
  if(this.swipe){this.value=Math.max(-1,Math.min(1,x));return}
  if(Math.hypot(x,y)<.26){this.last=undefined;return}
  const angle=Math.atan2(y,x)
  if(this.last!==undefined){
   const delta=angle-this.last
   this.value=Math.max(-1,Math.min(1,this.value+Math.atan2(Math.sin(delta),Math.cos(delta))/rimLock))
  }
  this.last=angle
 }
}
export function steerToward(current:number,target:number,dt:number){
 // Snappy NFS turn-in and even faster countersteer snapback across center.
 const step=dt*(current*target<=0&&current!==0?8.8:6.2)
 return current+Math.max(-step,Math.min(step,target-current))
}
// Keep the input path independent of the rendered rim. A signed, unwrapped
// angle takes the long way between locks even when a frame is missed.
export function displayWheel(current:number,input:number,dt:number,full=true){
 const target=input*(full?1:.4),delta=target-current
 if(Math.abs(delta)<.0004)return target
 const step=Math.min(32/450,dt*1.95)
 return current+Math.sign(delta)*Math.min(step,Math.abs(delta)*-Math.expm1(-dt*34))
}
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
 // Keep full low-speed lock for tight hairpins. Ease initial digital input
 // at high speed and modulate throttle only gently during deep steering.
 const fast=Math.min(1,Math.abs(speed)/24)
 return {turn:turn*(1-.19*fast),throttle:1-.54*fast*Math.min(1,Math.abs(angle)*4.2)}
}
