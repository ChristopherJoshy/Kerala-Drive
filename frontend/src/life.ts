import type {PlayerCarId} from './vehicleCatalog'

export type LifeKind='police'|'pizza'|'chai'|'fishing'|'bus'|'dealer'|'dropoff'

export type LifePoint={x:number,z:number}
export type LifeLocation=LifePoint&{
 id:string
 kind:LifeKind
 name:string
 place:string
 district:string
 lat:number
 lon:number
 radius:number
 fictional?:boolean
}

export type LifeJob='pizza'|'chai'|'bus'
export type BusOperator='ksrtc'|'private'
export type LifeMission={kind:LifeJob,from:string,to:string,reward:number,path?:[number,number][],operator?:BusOperator,
 destination?:string,service?:string,stop?:number,stops?:number,passengers?:number,boardUntil?:number}
export type LifeTicket={from:string,to:string,fare:number,departedAt:number,arrivesAt:number,path:[number,number][],operator?:BusOperator,
 holdAt?:number,resumeAt?:number,holdProgress?:number}
export type LifeRoute={from:string,to:string,fare:number,seconds:number,operator:BusOperator,reward:number,stops:number}
export type LifeFishing={site:string,biteAt:number,endsAt:number}
export type TeaRecipe='milk'|'black'|'ginger'|'dosa'|'masala'|'porotta'
export type TeaOrder={recipe:TeaRecipe,customer:string,price:number,steps:string[],step:number,readyAt:number,tipUntil:number,tip:number}
export type TeaShift={site:string,served:number,total:number,reward:number,earned:number,order:TeaOrder}
export type LifeRide={id:string,fare:number}
export type LifeCar={id:PlayerCarId,name:string,price:number}
export type WantedPlayer={id:string,name:string}
export type LifeProfile={
 market?:{revision:number,stock:number[],dents?:Record<string,number[]>}
 offer?:{id:string,name:string,item:string,price:number,expires:number,damaged?:boolean}
 balance:number
 owned:PlayerCarId[]
 vehicle:PlayerCarId
 police:boolean
 wanted:boolean
 pursuit?:{tier:number,since:number,ends:number,escapeAt?:number}
 pursuits:boolean
 mission?:LifeMission
 fishing?:LifeFishing
 tea?:TeaShift
 ticket?:LifeTicket
 wantedNearby?:WantedPlayer[]
 catalog:LifeCar[]
}
export type LifeCommand={
 action:'police'|'wanted'|'arrest'|'pursuits'|'hit-run'|'npc-arrest'|'pizza'|'chai'|'tea-start'|'tea-step'|'tea-serve'|'bus'|'complete'|'cancel'|'fish-cast'|'fish-reel'|'buy'|'equip'|'ticket'|'ticket-arrive'|'alight'|'hail'
  |'repair'|'dent'|'offer'|'accept'|'decline'|'purchase'|'sell'
 revision?:number
 price?:number
 damage?:number[]
 site?:string
 model?:string
 target?:string
 operator?:BusOperator
}

export type LifeDirectory={locations:LifeLocation[],routes:LifeRoute[],catalog:LifeCar[]}
export const lifeLocations:LifeLocation[]=[]
export const lifeRoutes:LifeRoute[]=[]
export const lifeCatalog:LifeCar[]=[]

export function loadLifeDirectory(data:LifeDirectory){
 lifeLocations.splice(0,lifeLocations.length,...data.locations)
 lifeRoutes.splice(0,lifeRoutes.length,...data.routes)
 lifeCatalog.splice(0,lifeCatalog.length,...data.catalog)
}
