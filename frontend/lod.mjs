import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {simplify,weld,prune,compactPrimitive} from '@gltf-transform/functions'
import {MeshoptSimplifier} from 'meshoptimizer'
await MeshoptSimplifier.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
const cars=['gt','coast','time','bus','sedan','taxi','truck','van','suv']
for(const id of cars.filter(id=>process.argv.length===2||process.argv.slice(2).includes(id))){
 const doc=await io.read('public/'+id+'.glb')
 if(id==='gt'){
  // The GT has split normals on nearly every panel. Permit simplification
  // across seams, weighting normals to retain highlights. 1.5 mm projects
  // to less than half a pixel from the chase camera at 1080p.
  for(const mesh of doc.getRoot().listMeshes())for(const p of mesh.listPrimitives()){
   const input=new Uint32Array(p.getIndices().getArray())
   const weight=/body|glass|lights|chrome|rim/.test(mesh.getName())?.052:.012
   const [indices]=MeshoptSimplifier.simplifyWithAttributes(input,
    p.getAttribute('POSITION').getArray(),3,p.getAttribute('NORMAL').getArray(),3,
    [weight,weight,weight],null,Math.max(3,Math.floor(input.length*.12/3)*3),
    .0015,['Permissive','ErrorAbsolute'])
   if(!indices.length)continue
   p.setIndices(p.getIndices().clone().setArray(indices))
   compactPrimitive(p)
   if(p.getAttribute('POSITION').getCount()<65535)
    p.getIndices().setArray(new Uint16Array(p.getIndices().getArray()))
  }
  await doc.transform(prune())
 }else{
  const ratio=id==='time'?.14:.32
  await doc.transform(weld(),simplify({simplifier:MeshoptSimplifier,ratio,error:.02}),prune())
 }
 await io.write('public/'+id+'-lod.glb',doc)
 console.log(id,doc.getRoot().listMeshes().reduce((n,m)=>n+m.listPrimitives().reduce((s,p)=>s+(p.getIndices()?.getCount()??0)/3,0),0))
}
