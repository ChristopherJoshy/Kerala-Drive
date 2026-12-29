// One sample per second. Ignore isolated compile / streaming stalls. Only
// reduce the scene buffer after two consecutive samples below 30 FPS.
export class Resolution {
 scale=1
 private slow=0
 private smooth=0
 measure(fps:number){
  this.slow=fps<30?this.slow+1:0
  this.smooth=fps>=36?this.smooth+1:0
  if(this.slow>=2&&this.scale>.6)this.scale=Math.max(.6,this.scale-(fps<21?.2:.1))
  else if(this.smooth>=4&&this.scale<1)this.scale=Math.min(1,this.scale+.1)
  else return false
  this.scale=Math.round(this.scale*10)/10
  this.slow=this.smooth=0
  return true
 }
}
