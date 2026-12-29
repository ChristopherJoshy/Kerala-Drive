// Bake the existing vehicle meshes into a multi-view colour and material
// atlas. The depth buffer selects the visible surface for each texel.
import {NodeIO} from '@gltf-transform/core'
import {KHRTextureTransform} from '@gltf-transform/extensions'
import {Box3,Matrix4,Vector3,Color} from 'three'
import sharp from 'sharp'
import {writeFile} from 'node:fs/promises'

const io=new NodeIO().registerExtensions([KHRTextureTransform]),views=16,w=128,h=64
const ids=['taxi','sedan','suv','truck','van','bus','private']
const width=w*views,height=h*ids.length,raw={width,height,channels:4}
const paint=Buffer.alloc(width*height*4),surface=Buffer.alloc(paint.length)
const models={}
for(const [row,id] of ids.entries()){
 const bus=id==='bus'||id==='private'
 const doc=await io.read('public/'+(bus?'bus':id)+'-lod.glb')
 const parts=[],box=new Box3()
 for(const node of doc.getRoot().listNodes()){
  if(!node.getMesh())continue
  const transform=new Matrix4().makeRotationY(bus?Math.PI/2:Math.PI)
   .multiply(new Matrix4().fromArray(node.getWorldMatrix()))
  for(const p of node.getMesh().listPrimitives()){
   const points=[],pos=p.getAttribute('POSITION')
   for(let i=0;i<pos.getCount();i++){
    const point=new Vector3().fromArray(pos.getElement(i,[])).applyMatrix4(transform)
    points.push(point);box.expandByPoint(point)
   }
   const material=p.getMaterial(),name=material.getName()
   const tint=new Color().fromArray(material.getBaseColorFactor())
   if(name==='paint')tint.set(bus&&id==='bus'?0xb51b1c:0x087894)
   if(name==='band')tint.set(id==='bus'?0xffdf96:0xe6ecf2)
   if(name==='glass'||name==='screen')tint.set(0x354861)
   const image=material.getBaseColorTexture()?.getImage()
   const pixels=image&&await sharp(image).ensureAlpha().raw().toBuffer({resolveWithObject:true})
   parts.push({points,indices:p.getIndices().getArray(),uv:p.getAttribute('TEXCOORD_0'),
    tint,pixels,rough:material.getRoughnessFactor(),lamp:name==='lamp'||name==='red'})
  }
 }
 const size=box.getSize(new Vector3()),center=box.getCenter(new Vector3())
 const scale=bus?1:Math.min(1.36,4.25/size.z)
 const span=Math.hypot(size.x,size.z)*1.1,tall=size.y*1.1
 models[id]={row,width:span*scale,height:tall*scale}
 for(let view=0;view<views;view++){
  const angle=view*2*Math.PI/views,cs=Math.cos(angle),sn=Math.sin(angle)
  const depth=new Float32Array(w*h).fill(-Infinity)
  for(const {points,indices,uv,tint,pixels,rough,lamp} of parts){
   const projected=points.map((v,i)=>{
    const x=v.x-center.x,z=v.z-center.z
    return {x:w*(.5+(cs*x-sn*z)/span),y:h*(.5-(v.y-center.y)/tall),z:sn*x+cs*z,
     tex:uv?.getElement(i,[])??[0,0]}
   })
   for(let i=0;i<indices.length;i+=3){
    const a=projected[indices[i]],b=projected[indices[i+1]],c=projected[indices[i+2]]
    const dx=b.x-a.x,dy=b.y-a.y,ex=c.x-a.x,ey=c.y-a.y,area=dx*ey-dy*ex
    if(Math.abs(area)<1e-6)continue
    const v=points[indices[i]],ab=points[indices[i+1]].clone().sub(v)
    const normal=ab.cross(points[indices[i+2]].clone().sub(v)).normalize()
    // Bake diffuse skylight and chassis occlusion, leaving sunlight,
    // reflections and headlights to the runtime material.
    const ambient=.78+.19*normal.y
    for(let y=Math.floor(Math.min(a.y,b.y,c.y));y<=Math.max(a.y,b.y,c.y);y++)
     for(let x=Math.floor(Math.min(a.x,b.x,c.x));x<=Math.max(a.x,b.x,c.x);x++){
      const u=((x+.5-a.x)*ey-(y+.5-a.y)*ex)/area
      const t=((y+.5-a.y)*dx-(x+.5-a.x)*dy)/area
      if(u<0||t<0||u+t>1)continue
      const q=1-u-t,z=q*a.z+u*b.z+t*c.z
      if(z<=depth[y*w+x])continue
      depth[y*w+x]=z
      const color=tint.clone()
      if(pixels){
       const {width:pw,height:ph}=pixels.info
       const coord=(k,n)=>Math.max(0,Math.min(n-1,Math.floor((a.tex[k]*q+b.tex[k]*u+c.tex[k]*t)*n)))
       const k=(coord(0,pw)+coord(1,ph)*pw)*4
       color.multiply(new Color().setRGB(pixels.data[k]/255,pixels.data[k+1]/255,pixels.data[k+2]/255).convertSRGBToLinear())
      }
      const k=((row*h+y)*width+view*w+x)*4
      color.convertLinearToSRGB()
      paint.set([color.r*255,color.g*255,color.b*255,255],k)
      surface.set([255*ambient*(1-.24*(y/h)**4),255*Math.max(.12,rough),lamp?255:0,255],k)
     }
   }
  }
 }
}
for(const [file,data] of [['traffic',paint],['traffic-material',surface]])
 await sharp(data,{raw}).webp({lossless:true}).toFile('public/'+file+'.webp')
await writeFile('src/trafficAtlas.json',JSON.stringify({views,models},null,1)+'\n')
