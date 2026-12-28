import {NodeIO, getBounds} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {textureCompress,prune} from '@gltf-transform/functions'
import draco from 'draco3dgltf'
import sharp from 'sharp'
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'draco3d.decoder':await draco.createDecoderModule()})
for(const [name,file] of Object.entries({gt:'public/ferrari.glb',coast:'../car  models/the_mystery_machine.glb',time:'../backend/data/dmc.glb',bus:'public/bus.glb',sedan:'public/sedan.glb'})){
 const doc=await io.read(file),root=doc.getRoot()
 console.log(name,getBounds(root.listScenes()[0]),root.listMaterials().map(m=>m.getName()).slice(0,25))
 for(const n of root.listNodes().filter(n=>n.getMesh()&&/steer|wheel_fl|tire|seat|front|headlight|tail_light|door_l/i.test(n.getName())).slice(0,10)){
   console.log(n.getName(),Object.values(getBounds(n)).flat().map(t=>t.toFixed(2)).join(' '))
 }
 if(['sedan','bus'].includes(name))continue
 for(const ext of root.listExtensionsUsed())if(ext.extensionName==='KHR_draco_mesh_compression')ext.dispose()
 await doc.transform(prune(),textureCompress({encoder:sharp,resize:[1024,1024],targetFormat:'webp',quality:81}))
 await io.write('public/'+name+'.glb',doc)
}
