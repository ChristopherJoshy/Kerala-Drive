import {open,readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {decodeChunk} from './src/decodeChunk.ts'
import {revision} from './src/chunkFormat.ts'

const m=JSON.parse(await readFile('baked/index.json','utf8'))
assert.equal(m.revision,revision)
assert.match(m.id,/^[0-9a-f]{20}$/)
const digest=createHash('sha256')
const file=await open('public/kerala-'+m.id+'.pak')
let cursor=0,draws=0,triangles=0,peak=0
for(const [key,[offset,length,bytes]] of Object.entries(m.entries)){
 assert.equal(offset,cursor,key)
 assert.ok(length>0&&length<=64*1024*1024&&bytes>0&&bytes<=128*1024*1024,key)
 const data=Buffer.alloc(length)
 assert.equal((await file.read(data,0,length,offset)).bytesRead,length)
 digest.update(data)
 const {parts}=await decodeChunk(key,Uint8Array.from(gunzipSync(data)).buffer,bytes)
 for(const {attributes:a,index} of parts){
  const n=a.position.length/3
  assert.ok(index.every(i=>i<n),key)
  for(const v of Object.values(a))assert.ok(v.every(Number.isFinite),key)
  triangles+=index.length/3
 }
 draws+=parts.length;peak=Math.max(peak,bytes)
 cursor+=length
}
assert.equal((await file.stat()).size,cursor)
assert.equal(digest.digest('hex').slice(0,20),m.id)
await file.close()
console.log({chunks:Object.keys(m.entries).length,triangles,draws,peakGeometryBytes:peak,packedBytes:cursor})
