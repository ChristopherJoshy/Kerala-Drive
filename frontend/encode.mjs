import {Document,NodeIO} from '@gltf-transform/core'
import {EXTMeshoptCompression} from '@gltf-transform/extensions'
import {MeshoptEncoder} from 'meshoptimizer'
import {attributes,revision} from './src/chunkFormat.ts'
import {gzipSync} from 'node:zlib'
import {Barriers} from './src/contact.ts'

await MeshoptEncoder.ready
const io=new NodeIO().registerExtensions([EXTMeshoptCompression])
 .registerDependencies({'meshopt.encoder':MeshoptEncoder})

// Meshopt's lossless stream preserves float positions, shared boundaries and
// road stationing. The runtime supplies the shared weather-aware materials.
export async function encodeChunk(key,chunk){
 const doc=new Document()
 doc.createExtension(EXTMeshoptCompression).setRequired(true)
 const buffer=doc.createBuffer()
 const scene=doc.createScene().setExtras({revision,key,barriers:chunk.barriers})
 if(chunk.barriers.length%Barriers.stride||!chunk.barriers.every(Number.isFinite))throw Error('Invalid barriers '+key)
 let bytes=0,triangles=0
 for(const [name,g] of chunk.parts){
  const p=doc.createPrimitive()
  const count=g.attributes.position.count
  const add=(array,size)=>{
   bytes+=array.byteLength
   return doc.createAccessor().setType(size===1?'SCALAR':'VEC'+size).setArray(array).setBuffer(buffer)
  }
  for(const [k,a] of Object.entries(g.attributes)){
   if(!attributes[k]||a.count!==count||!a.array.every(Number.isFinite))throw Error('Invalid '+key+' '+name+' '+k)
   p.setAttribute(attributes[k],add(a.array,a.itemSize))
  }
  if(!g.index?.count||g.index.count%3||g.index.array.some(i=>i>=count))throw Error('Invalid indices '+key+' '+name)
  p.setIndices(add(g.index.array,1))
  triangles+=g.index.count/3
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)))
 }
 const glb=await io.writeBinary(doc)
 return {body:gzipSync(glb,{level:2,mtime:0}),bytes,triangles}
}

export function finish(work){
 let result
 do{result=work.next()}while(!result.done)
 return result.value
}
