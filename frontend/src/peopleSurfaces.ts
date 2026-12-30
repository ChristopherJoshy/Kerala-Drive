import * as T from 'three/webgpu'

export type PeopleFinish=0|1|2|3
const size=128,span=size*.5
const pixels=new Uint8Array(size*size*4)
let seed=29927
for(let y=0;y<size;y++)for(let x=0;x<size;x++){
 seed=(Math.imul(seed,1664525)+1013904223)>>>0
 const random=seed/4294967296
 const u=(x%span)*Math.PI*2/span,v=(y%span)*Math.PI*2/span
 const material=(x>=span?1:0)+(y>=span?2:0)
 const sample=material===0?195+24*Math.sin(u*16)*Math.cos(v*13)+34*random:
  material===1?177+15*Math.cos(u*3)*Math.sin(v*5)+38*random:
  material===2?113+38*Math.sin(u*13+Math.sin(v)*.8)+18*random:
  84+32*Math.sin(u*8)+23*random
 const offset=4*(y*size+x)
 pixels[offset]=pixels[offset+2]=0
 pixels[offset+1]=sample;pixels[offset+3]=255
}
const atlas=new T.DataTexture(pixels,size,size)
atlas.magFilter=T.LinearFilter
atlas.minFilter=T.LinearMipmapLinearFilter
atlas.generateMipmaps=true
atlas.anisotropy=4
atlas.needsUpdate=true
export const peopleFinish={vertexColors:true,roughness:.97,roughnessMap:atlas}

export function peopleUV(geometry:T.BufferGeometry,material:PeopleFinish){
 const uv=geometry.getAttribute('uv')
 const x=(material&1)*.5+.035,y=(material>>1)*.5+.035
 for(let i=0;i<uv.count;i++)uv.setXY(i,x+uv.getX(i)*.43,y+uv.getY(i)*.43)
}
