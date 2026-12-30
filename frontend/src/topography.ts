import {clamp,type Atlas} from './map.ts'

// A padded terrain tile follows the atlas as it pans. All contour
// crossings interpolate between neighbouring samples of the driving DEM.
export function topography(atlas:Atlas,x:number,z:number,width:number,height:number,zoom:number){
 const step=Math.max(8,7/zoom),left=x-width*.7/zoom,top=z-height*.7/zoom
 const w=Math.ceil(width*1.4/zoom/step)+2,h=Math.ceil(height*1.4/zoom/step)+2
 const canvas=document.createElement('canvas')
 canvas.width=w;canvas.height=h
 const ctx=canvas.getContext('2d')!,image=ctx.createImageData(w,h)
 const field=new Float32Array(w*h),contours=new Path2D()
 for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k++)field[k]=atlas.height(left+i*step,top+j*step,false)
 const interval=step>850?400:step>240?200:step>55?100:step>23?50:20
 for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k++){
  const a=field[k],b=i===w-1?a:field[k+1],d=j===h-1?a:field[k+w]
  const west=i?field[k-1]:a,north=j?field[k-w]:a
  const light=clamp(.98+((b-west)+(d-north))*.77/step,.58,1.42)
  const hill=clamp((a-120)/940,0,1),peak=clamp((a-900)/1400,0,1)
  const q=k*4
  image.data[q]=(38+hill*16+peak*70)*light
  image.data[q+1]=(62+hill*35+peak*10)*light
  image.data[q+2]=(83+hill*8-peak*12)*light
  image.data[q+3]=255
  if(i===w-1||j===h-1)continue
  const c=field[k+w+1],high=Math.max(a,b,c,d)
  for(let y=(Math.floor(Math.min(a,b,c,d)/interval)+1)*interval;y<=high;y+=interval){
   let first=true
   const cut=(u:number,v:number)=>{
    if(first)contours.moveTo(i+u,j+v)
    else contours.lineTo(i+u,j+v)
    first=!first
   }
   if((a<y)!==(b<y))cut((y-a)/(b-a),0)
   if((b<y)!==(c<y))cut(1,(y-b)/(c-b))
   if((c<y)!==(d<y))cut((y-d)/(c-d),1)
   if((d<y)!==(a<y))cut(0,(y-a)/(d-a))
  }
 }
 ctx.putImageData(image,0,0)
 return {
  covers(X:number,Z:number,W:number,H:number,k:number){
   return k===zoom&&W===width&&H===height&&Math.abs(X-x)*k<W*.18&&Math.abs(Z-z)*k<H*.18
  },
  draw(c:CanvasRenderingContext2D){
   c.save()
   c.translate(left,top);c.scale(step,step)
   c.drawImage(canvas,-.5,-.5)
   c.lineWidth=.8/(step*zoom)
   c.strokeStyle='rgba(221,252,209,.23)'
   c.stroke(contours)
   c.restore()
  }
 }
}
