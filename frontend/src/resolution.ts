// One sample per second. Ignore isolated compile / streaming stalls. Only
// reduce the scene buffer after two consecutive samples below the selected budget.
export class Resolution {
 scale=1
 private slow=0
 private smooth=0
 private shortFrames=0
 private fastDisplay=false
 // Consecutive samples under 12 ms distinguish high-refresh displays
 // from a single short frame when the browser regains focus.
 frameInterval(seconds:number){
  if(seconds>.004&&seconds<.012)this.shortFrames++
 }
 auto(fps:number){
  if(this.shortFrames>=8)this.fastDisplay=true
  this.shortFrames=0
  // Preserve fine detail above 60 fps. Keep the ordinary low-fps
  // fallback for sustained GPU pressure, regardless of refresh rate.
  const high=this.fastDisplay&&fps>=60&&this.scale>=.8
  return this.measure(fps,high?108:60,high?.8:.6)
 }
 measure(fps:number,target=0,floor=.6){
  // Do not bank slow seconds at the high-refresh floor. A single hitch
  // must not cross into the lower resolution band and resize all targets.
  this.slow=this.scale>floor&&fps<(target?target*.92:30)?this.slow+1:0
  this.smooth=this.scale<1&&fps>=(target?target-.5:36)?this.smooth+1:0
  // On high-refresh screens, a large sustained miss warrants a single
  // resize straight to the detail floor. Avoid allocating and discarding
  // another multisampled HDR scene for the intermediate two seconds.
  if(this.slow>=2)this.scale=Math.max(floor,this.scale-(fps<(target?target*(floor===.8?.81:.64):21)?.2:.1))
  else if(this.smooth>=4)this.scale=Math.min(1,this.scale+.1)
  else return false
  this.scale=Math.round(this.scale*10)/10
  this.slow=this.smooth=0
  return true
 }
}
