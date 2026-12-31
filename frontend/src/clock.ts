// Estimate server epoch from a round trip on this same WebSocket. Keep
// advancing on the monotonic clock if the device wall clock changes.
export class WorldClock{
 private offset?:number
 private best=Infinity
 private last=0
 private rtt=0
 private jitter=0
 private lag=85
 private lastFrame=0
 now(t=performance.now()){return this.offset===undefined?Date.now():this.offset+t}
 sync(server:number,sent:number,received:number){
  const elapsed=received-sent
  if(!Number.isFinite(server)||!Number.isFinite(elapsed)||elapsed<0||elapsed>2000)return
  const offset=server-(sent+received)/2
  if(this.offset===undefined||received-this.last>30000||Math.abs(offset-this.offset)>2000){
   this.offset=offset;this.best=elapsed;this.rtt=elapsed
  }else{
   this.best=Math.min(elapsed,this.best+2)
   this.rtt+=(elapsed-this.rtt)*.2
   // A slow reply usually means asymmetric queuing. Keep the best clock.
   if(elapsed<this.best+24)this.offset+=Math.max(-2,Math.min(2,(offset-this.offset)*.25))
  }
  this.last=received
 }
 // Expand a wrapping 32-bit server tick to the nearest full timestamp.
 timestamp(tick:number){
  const now=Math.round(this.now())
  return now+((tick-now)|0)
 }
 observe(arrival:number,stamp:number){
  const error=Math.abs(arrival-stamp-this.rtt*.5)
  if(error<400){
   // Burst delays need to expand the playout window promptly. Let it contract
   // more slowly so alternating fast and slow packets do not move the window
   // back and forth from frame to frame.
   const target=Math.min(180,error),rate=target>this.jitter ? .2 : .035
   this.jitter+=rate*(target-this.jitter)
  }
 }
 renderTime(t=performance.now()){
  const target=Math.min(220,75+this.rtt*.72+this.jitter*1.8)
  const change=Math.min(12,Math.max(0,t-this.lastFrame)*.08)
  this.lastFrame=t
  this.lag+=Math.max(-change,Math.min(change,target-this.lag))
  return this.now(t)-this.lag
 }
}
export const worldClock=new WorldClock()
