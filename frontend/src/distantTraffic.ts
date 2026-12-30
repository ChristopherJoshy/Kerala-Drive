import type {LOD,PerspectiveCamera} from 'three/webgpu'
import type {NPC} from './vehicles'
import type {Scenery} from './scenery'

// Both levels use the same metre-scale silhouette, colours and surface maps.
// The distant level omits cabin trim and uses opaque glass at small screen sizes.
export class DistantTraffic{
 draw(cars:NPC[],camera:PerspectiveCamera,low:boolean,land:Scenery){
  const focal=innerHeight/(2*Math.tan(camera.fov*Math.PI/360))
  for(const car of cars){
   const obj=car.vehicle,p=obj.position,data=obj.userData
   const radius=Math.hypot(data.length,data.width,data.height)*.5
   obj.visible=land.visible(p.x,p.y+data.height*.5,p.z,radius)
   if(!obj.visible)continue
   const lod=obj.children[0] as LOD
   const near=lod.levels[0].object,far=lod.levels[1].object
   const x=camera.position.x-p.x,z=camera.position.z-p.z
   const limit=Math.max(40,data.length*focal/(low?84:65))
   const distant=x*x+z*z>(limit*(near.visible?1:.85))**2
   near.visible=!distant;far.visible=distant
  }
 }
}
