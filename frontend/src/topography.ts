import {clamp,type Atlas} from './map.ts'

// A padded terrain tile follows the atlas as it pans. All contour
// crossings interpolate between neighbouring samples of the driving DEM
// with finite guards, central-difference hillshading, and index contours.
export function topography(atlas:Atlas,x:number,z:number,width:number,height:number,zoom:number){
 const safeZoom=Number.isFinite(zoom)&&zoom>0?zoom:1
 const step=Math.max(8,7/safeZoom),left=x-width*.7/safeZoom,top=z-height*.7/safeZoom
 const w=Math.max(2,Math.ceil(width*1.4/safeZoom/step)+2),h=Math.max(2,Math.ceil(height*1.4/safeZoom/step)+2)
 const canvas=document.createElement('canvas')
 canvas.width=w;canvas.height=h
 const ctx=canvas.getContext('2d')!,image=ctx.createImageData(w,h)
 const field=new Float32Array(w*h),contours=new Path2D(),indexContours=new Path2D()
 for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k++){
  const sample=atlas.height(left+i*step,top+j*step,false)
  field[k]=Number.isFinite(sample)?sample:0
 }
 const interval=step>850?400:step>240?200:step>55?100:step>23?50:20
 const indexEvery=interval*5
 for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k++){
  const a=field[k],b=i===w-1?a:field[k+1],d=j===h-1?a:field[k+w]
  const west=i?field[k-1]:a,north=j?field[k-w]:a
  const dxSpan=i>0&&i<w-1?2*step:step
  const dzSpan=j>0&&j<h-1?2*step:step
  const gx=(b-west)/dxSpan,gz=(d-north)/dzSpan
  // Balanced directional hillshade with gentle slope normalization.
  const light=clamp(.98+(gx*.72+gz*.69)*1.35,.56,1.42)
  const hill=clamp((a-120)/940,0,1),peak=clamp((a-900)/1400,0,1)
  const q=k*4
  image.data[q]=(38+hill*16+peak*70)*light
  image.data[q+1]=(62+hill*35+peak*10)*light
  image.data[q+2]=(83+hill*8-peak*12)*light
  image.data[q+3]=255
  if(i===w-1||j===h-1)continue
  const c=field[k+w+1],low=Math.min(a,b,c,d),high=Math.max(a,b,c,d)
  for(let y=(Math.floor(low/interval)+1)*interval;y<=high;y+=interval){
   const target=y%indexEvery===0?indexContours:contours
   let first=true
   const cut=(u:number,v:number)=>{
    if(!Number.isFinite(u)||!Number.isFinite(v))return
    if(first)target.moveTo(i+u,j+v)
    else target.lineTo(i+u,j+v)
    first=!first
   }
   const frac=(p0:number,p1:number)=>Math.abs(p1-p0)>1e-6?(y-p0)/(p1-p0):0.5
   if((a<y)!==(b<y))cut(frac(a,b),0)
   if((b<y)!==(c<y))cut(1,frac(b,c))
   if((c<y)!==(d<y))cut(frac(d,c),1)
   if((d<y)!==(a<y))cut(0,frac(a,d))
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
   c.lineWidth=.75/(step*safeZoom)
   c.strokeStyle='rgba(221,252,209,.19)'
   c.stroke(contours)
   c.lineWidth=1.3/(step*safeZoom)
   c.strokeStyle='rgba(221,252,209,.34)'
   c.stroke(indexContours)
   c.restore()
  }
 }
}
