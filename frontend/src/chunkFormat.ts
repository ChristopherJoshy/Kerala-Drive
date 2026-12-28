import {bands,tileDistance} from './terrain.ts'
import {cell} from './map.ts'

export const revision=14
export const attributes={position:'POSITION',normal:'NORMAL',uv:'TEXCOORD_0',color:'COLOR_0',
 roadProfile:'_ROADPROFILE',parentGrid:'_PARENTGRID',crop:'_CROP'}
export const surfaces=['cascade','rock','signs','steel','glazing','plaster','asphalt','gravel','marking','roof','detail','buildings','water','terrain','hillside'] as const
export type Surface=typeof surfaces[number]|`lamp${number}${number}`
export type Entry=[offset:number,length:number,bytes:number]
export type Manifest={revision:number,id:string,entries:Record<string,Entry>}

export function* nearby(x:number,z:number,extra=0){
 const range=750+extra
 for(let i=cell(x-range);i<=cell(x+range);i++)for(let j=cell(z-range);j<=cell(z+range);j++)
  yield {key:i+'_'+j,i,j,band:undefined}
 for(const band of bands){
  const {size,step,radius}=band
  const limit=Math.min(radius,14000)+size*.25+extra
  for(let i=Math.floor((x-limit)/size);i<=Math.floor((x+limit)/size);i++)
   for(let j=Math.floor((z-limit)/size);j<=Math.floor((z+limit)/size);j++)
    if(tileDistance(x,z,i*size,j*size,size)<limit)yield {key:step+'_'+i+'_'+j,i,j,band}
 }
}
