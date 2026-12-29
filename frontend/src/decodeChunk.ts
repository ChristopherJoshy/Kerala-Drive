import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import type {Mesh} from 'three/webgpu'
import {Barriers} from './contact.ts'
import {attributes,revision,surfaces,type Surface} from './chunkFormat.ts'

const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
type Part={kind:Surface,index:Uint16Array|Uint32Array,attributes:Record<string,Float32Array>,sphere:number[],normals?:Int16Array}
export type Payload={parts:Part[],barriers:number[]}

// Eight bytes per vertex including WebGPU's four-byte alignment. Positions,
// UVs, terrain morphs and road stationing stay at their original precision.
export function packNormals(normals:Float32Array){
 const packed=new Int16Array(normals.length/3*4)
 for(let i=0,j=0;i<normals.length;i+=3,j+=4){
  packed[j]=Math.round(normals[i]*32767)
  packed[j+1]=Math.round(normals[i+1]*32767)
  packed[j+2]=Math.round(normals[i+2]*32767)
 }
 return packed
}

export async function decodeChunk(key:string,glb:ArrayBuffer,expectedBytes:number):Promise<Payload>{
 const {scene}=await loader.parseAsync(glb,'')
 const info=scene.userData
 if(info.key!==key||info.revision!==revision||!Array.isArray(info.barriers)||info.barriers.length%Barriers.stride||
    !info.barriers.every(Number.isFinite))throw Error('Mismatched scene data')
 const parts:Part[]=[]
 let bytes=0
 for(const object of scene.children){
  const mesh=object as Mesh
  const kind=mesh.name as Surface,g=mesh.geometry
  if(!mesh.isMesh||!g.index||!g.boundingSphere||(!surfaces.some(s=>s===kind)&&!/^lamp[01][012]$/.test(kind)))throw Error('Unknown mesh')
  const {center,radius}=g.boundingSphere
  const part:Part={kind,sphere:[center.x,center.y,center.z,radius],attributes:{},index:g.index.array as Uint16Array|Uint32Array}
  if(!part.sphere.every(Number.isFinite)||part.index.length%3)throw Error('Invalid geometry')
  bytes+=part.index.byteLength
  for(const [name,semantic] of Object.entries(attributes)){
   const a=g.getAttribute(semantic.startsWith('_')?semantic.toLowerCase():name)
   if(!a)continue
   if(a.count!==g.attributes.position.count||!(a.array instanceof Float32Array))throw Error('Invalid attribute')
   part.attributes[name]=a.array
   bytes+=a.array.byteLength
  }
  const a=part.attributes
  if(!a.position||!a.normal||!a.uv||!a.color||kind==='asphalt'&&!a.roadProfile||
    (kind==='terrain'||kind==='hillside')&&(!a.parentGrid||!a.crop))throw Error('Missing attribute')
  parts.push(part)
 }
 if(!parts.length||bytes!==expectedBytes)throw Error('Invalid chunk size')
 return {parts,barriers:info.barriers}
}
