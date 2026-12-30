export type StreamPoint={x:number,z:number}

export function driveLead(p:StreamPoint,heading:number,speed:number,side:number):StreamPoint{
 const scale=Math.min(4.8,550/Math.max(1,Math.hypot(speed,side)))
 const forward=speed*scale,drift=side*Math.min(1.3,scale)
 return {x:p.x+Math.sin(heading)*forward+Math.cos(heading)*drift,
  z:p.z-Math.cos(heading)*forward+Math.sin(heading)*drift}
}

export function streamRange(p:StreamPoint,x:number,z:number,size:number){
 const dx=p.x<x?x-p.x:Math.max(0,p.x-x-size)
 const dz=p.z<z?z-p.z:Math.max(0,p.z-z-size)
 return Math.hypot(dx,dz)
}

export function streamRank(player:StreamPoint,lead:StreamPoint,x:number,z:number,size:number){
 const now=streamRange(player,x,z,size)
 if(now===0)return -1
 return Math.min(now,streamRange(lead,x,z,size)*.74+Math.min(220,now*.32))
}

export function streamCells(player:StreamPoint,radius:number,lead:StreamPoint=player){
 const cells=new Map<string,{i:number,j:number,priority:number}>()
 for(const point of [player,lead]){
  for(let i=Math.floor((point.x-radius)/1024);i<=Math.floor((point.x+radius)/1024);i++)
   for(let j=Math.floor((point.z-radius)/1024);j<=Math.floor((point.z+radius)/1024);j++){
    const key=i+'_'+j
    if(!cells.has(key))cells.set(key,{i,j,priority:streamRank(player,lead,i*1024,j*1024,1024)})
   }
 }
 return [...cells.values()].sort((a,b)=>a.priority-b.priority)
}
