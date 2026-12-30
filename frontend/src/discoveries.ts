/** Exact metre-grid landmark pins used by the local Commons photo index. */
export type Discovery={x:number,z:number,name:string,district:string,category:string}
export const placeKey=(p:{x:number,z:number})=>p.x.toFixed(1)+','+p.z.toFixed(1)

export const discoveries: Discovery[] = [
 {x:84143.7,z:147923.0,name:'Anchuthengu Fort',district:'Thiruvananthapuram',category:'Fort'},
 {x:105165.7,z:164927.2,name:'Napier Museum',district:'Thiruvananthapuram',category:'Museum'},
 {x:111393.1,z:181741.0,name:'Azhimala Shiva Temple',district:'Thiruvananthapuram',category:'Temple'},

 {x:62256.0,z:123813.9,name:'Tangasseri Lighthouse',district:'Kollam',category:'Lighthouse'},
 {x:101993.1,z:108613.3,name:'Punalur Suspension Bridge',district:'Kollam',category:'Bridge'},
 {x:116274.5,z:121055.9,name:'Kulathupuzha Forest Museum',district:'Kollam',category:'Museum'},

 {x:96198.1,z:64939.7,name:'Perunthenaruvi Waterfall',district:'Pathanamthitta',category:'Waterfall'},
 {x:75557.6,z:74327.1,name:'Aranmula Parthasarathy Temple',district:'Pathanamthitta',category:'Temple'},
 {x:99282.3,z:89259.5,name:'Kalleli Kavu',district:'Pathanamthitta',category:'Forest shrine'},

 {x:32710.8,z:43892.2,name:'Marari Beach',district:'Alappuzha',category:'Beach'},
 {x:35242.4,z:55979.7,name:'Alappuzha Lighthouse',district:'Alappuzha',category:'Lighthouse'},
 {x:55921.1,z:93987.1,name:'Krishnapuram Palace',district:'Alappuzha',category:'Palace'},
 {x:41919.8,z:56569.9,name:'Kolathu Jetty',district:'Alappuzha',category:'Backwaters'},

 {x:47450.7,z:42351.8,name:'Bay Island Driftwood Museum',district:'Kottayam',category:'Museum'},
 {x:53980.0,z:48809.7,name:'Malarikkal Water Lily Fields',district:'Kottayam',category:'Backwaters'},
 {x:63075.0,z:43303.4,name:'Naalumanikkattu',district:'Kottayam',category:'Countryside'},

 {x:115122.7,z:-10423.1,name:'KDHP Tea Museum',district:'Idukki',category:'Museum'},
 {x:115731.4,z:4357.0,name:'Ponmudi Dam',district:'Idukki',category:'Dam'},
 {x:117919.5,z:25290.3,name:'Anchuruli Tunnel',district:'Idukki',category:'Reservoir'},

 {x:28419.9,z:4606.8,name:'Mattancherry Palace',district:'Ernakulam',category:'Palace'},
 {x:19828.1,z:-18805.0,name:'Pallipuram Fort',district:'Ernakulam',category:'Fort'},
 {x:24229.1,z:-16835.7,name:'Paravur Synagogue',district:'Ernakulam',category:'Museum'},

 {x:64834.5,z:-33238.5,name:'Vazhachal Falls',district:'Thrissur',category:'Waterfall'},
 {x:63488.8,z:-33620.8,name:'Charpa Falls',district:'Thrissur',category:'Waterfall'},
 {x:23658.1,z:-58765.9,name:'Shakthan Thampuran Palace',district:'Thrissur',category:'Palace'},
 {x:1896.2,z:-61270.3,name:'Chetwai Lighthouse',district:'Thrissur',category:'Lighthouse'},

 {x:66006.0,z:-65533.5,name:'Nellikkulangara Bhagavathy Temple',district:'Palakkad',category:'Temple'},
 {x:5982.3,z:-91417.9,name:'Panniyur Varahamurthy Temple',district:'Palakkad',category:'Temple'},
 {x:67262.7,z:-70516.4,name:'Vamala Subramanya Temple',district:'Palakkad',category:'Hill shrine'},

 {x:27337.7,z:-143802.9,name:'Nilambur Teak Museum',district:'Malappuram',category:'Museum'},
 {x:24504.4,z:-141848.4,name:'Chaliyar Parakkadavu',district:'Malappuram',category:'Riverside'},
 {x:22021.0,z:-108410.9,name:'Thirumandhamkunnu Temple',district:'Malappuram',category:'Temple'},

 {x:-25203.8,z:-139196.2,name:'Calicut Lighthouse',district:'Kozhikode',category:'Lighthouse'},
 {x:-24224.8,z:-142982.2,name:'Pazhassi Raja Museum',district:'Kozhikode',category:'Museum'},
 {x:-21206.7,z:-128108.9,name:'Beypore Lighthouse',district:'Kozhikode',category:'Lighthouse'},
 {x:-41481.9,z:-176759.5,name:'Lokanarkavu Temple',district:'Kozhikode',category:'Temple'},

 {x:2978.6,z:-170597.5,name:'Pookode Lake',district:'Wayanad',category:'Lake'},
 {x:1800.0,z:-204800.8,name:'Thrissilery Shiva Temple',district:'Wayanad',category:'Temple'},
 {x:30027.4,z:-183803.2,name:'St. Thomas Cathedral, Bathery',district:'Wayanad',category:'Cathedral'},

 {x:-68426.9,z:-205084.4,name:'St. Angelo Fort',district:'Kannur',category:'Fort'},
 {x:-65106.6,z:-219303.2,name:'Parassinikadavu Muthappan Temple',district:'Kannur',category:'Temple'},
 {x:-56601.6,z:-195528.6,name:'Gundert Museum',district:'Kannur',category:'Museum'},

 {x:-105171.1,z:-264615.8,name:'Bekal Fort',district:'Kasaragod',category:'Fort'},
 {x:-108346.3,z:-273196.4,name:'Chandragiri Fort',district:'Kasaragod',category:'Fort'},
 {x:-111612.2,z:-277128.7,name:'Kasaragod Lighthouse',district:'Kasaragod',category:'Lighthouse'},
]

// Local sightseeing progress is independent of the server's job economy.
export class TravelBook{
 readonly visited=new Set<string>()
 private storageKey='kerala.landmarks.v1'
 constructor(){
  try{
   const saved=JSON.parse(localStorage.getItem(this.storageKey)??'[]')
   if(Array.isArray(saved))for(const p of discoveries)if(saved.includes(placeKey(p)))this.visited.add(placeKey(p))
  }catch{/* The book also works when storage is disabled. */}
 }
 visit(p:{x:number,z:number}){
  for(const site of discoveries){
   // Leave the final walk from the public road optional at remote sites.
   const key=placeKey(site)
   if(this.visited.has(key)||(p.x-site.x)**2+(p.z-site.z)**2>225**2)continue
   this.visited.add(key)
   try{localStorage.setItem(this.storageKey,JSON.stringify([...this.visited]))}catch{/* Session only. */}
   return site
  }
 }
}
