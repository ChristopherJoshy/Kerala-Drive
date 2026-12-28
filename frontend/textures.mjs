import {execFileSync} from 'node:child_process'
import {mkdir,readdir,copyFile,readFile,chmod} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import sharp from 'sharp'

const encoder='node_modules/basis_universal/bin/basisu'+(process.platform==='win32'?'.exe':'')
if(process.platform!=='win32')await chmod(encoder,0o755)
await mkdir('public/basis',{recursive:true})
for(const f of ['basis_transcoder.js','basis_transcoder.wasm'])
 await copyFile('node_modules/three/examples/jsm/libs/basis/'+f,'public/basis/'+f)
for(const [source,target] of [['public','textures'],['../backend/data/pbr-2k','textures/2k']]){
 if(!existsSync(source))continue
 await mkdir(target,{recursive:true})
 for(const f of await readdir(source)){
 if(!/^(asphalt_02|gravel_road|concrete_pavement_02|red_sand|brown_mud_02|rock_face_03|clay_roof_tiles_02|concrete_wall_004).*\.jpg$/.test(f))continue
 const out=target+'/'+f.replace('.jpg','.ktx2')
 const normal=f.endsWith('_nor_gl.jpg')
 const data=normal||/_(arm|Rough)\.jpg$/.test(f)
 const src=source+'/'+f
 const {width,height}=await sharp(src).metadata()
 const flags=['-ktx2','-uastc','-uastc_level','2','-mipmap','-y_flip','-max_threads','6']
 if(data)flags.push('-linear')
 if(normal)flags.push('-normal_map','-mip_renorm')
 execFileSync(encoder,[...flags,'-file',src,'-output_file',out])
 const bytes=await readFile(out)
 if(bytes.readUInt32LE(20)!==width||bytes.readUInt32LE(24)!==height||
    bytes.readUInt32LE(40)!==1+Math.floor(Math.log2(Math.max(width,height))))throw Error('Invalid mip chain '+f)
 console.log(out,bytes.length)
 }
}
