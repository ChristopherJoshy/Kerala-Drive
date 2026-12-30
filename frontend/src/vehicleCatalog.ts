export const vehicleScale=1.15

// Indian-market proportions. Fictional trim, performance and colours.
export const regional=[
 {id:'mini',name:'Puzha Mini',kind:'City hatch',color:'#316bb5',power:'petrol',topSpeed:134,body:'commuter',width:1.49,length:3.53,height:1.53,base:2.38,description:'City hatch · 2.38 m wheelbase'},
 {id:'banyan',name:'Banyan Tall',kind:'Tall hatch',color:'#bd5441',power:'petrol',topSpeed:149,body:'commuter',width:1.62,length:3.66,height:1.68,base:2.435,description:'Tall hatch · 2.435 m wheelbase'},
 {id:'mango',name:'Mango Pop',kind:'Urban hatch',color:'#ffaf29',power:'petrol',topSpeed:154,body:'commuter',width:1.65,length:3.71,height:1.55,base:2.435,description:'Urban hatch · 2.435 m wheelbase'},
 {id:'swiftlet',name:'Vega Sprint',kind:'Sport hatch',color:'#773885',power:'petrol',topSpeed:170,body:'commuter',width:1.735,length:3.86,height:1.52,base:2.45,description:'Sport hatch · 2.45 m wheelbase'},
 {id:'malabar',name:'Malabar Cab',kind:'Compact saloon',color:'#f8efcb',power:'petrol',topSpeed:164,body:'taxi',width:1.735,length:3.995,height:1.525,base:2.45,description:'Compact saloon · 2.45 m wheelbase'},
 {id:'vembanad',name:'Vembanad Seven',kind:'Family MPV',color:'#40777e',power:'petrol',topSpeed:166,body:'estate',width:1.735,length:4.395,height:1.69,base:2.74,description:'Family MPV · 2.74 m wheelbase'},
 {id:'kovalam',name:'Kovalam Plus',kind:'Tour MPV',color:'#505d7a',power:'turbo',topSpeed:178,body:'estate',width:1.83,length:4.735,height:1.795,base:2.75,description:'Tour MPV · 2.75 m wheelbase'},
 {id:'mala',name:'Mala 4x4',kind:'Short 4x4',color:'#ac8c63',power:'turbo',topSpeed:156,body:'trail',width:1.82,length:3.99,height:1.86,base:2.45,description:'Short 4x4 · 2.45 m wheelbase'},
 {id:'pulse',name:'Nila Pulse',kind:'Electric crossover',color:'#289bb5',power:'electric',topSpeed:158,body:'electric',width:1.81,length:3.994,height:1.625,base:2.5,description:'Electric crossover · 2.5 m wheelbase'},
 {id:'pearl',name:'Pearl Coast',kind:'Compact SUV',color:'#f0f2dd',power:'petrol',topSpeed:161,body:'commuter',width:1.79,length:3.995,height:1.685,base:2.5,description:'Compact SUV · 2.5 m wheelbase'}
] as const
export const playerCars=[
 {id:'sundown',name:'Sundown Sprint',kind:'Rally hatch',color:'#e23430',power:'petrol',topSpeed:184,description:'A wide-track hatch with round rally lamps, white stripes and a roof spoiler.'},
 {id:'lagoon',name:'Lagoon Club',kind:'Roadster',color:'#27b8bc',power:'petrol',topSpeed:203,description:'An open two-seater with cream upholstery and twin roll hoops.'},
 {id:'kaveri',name:'Kaveri Eight',kind:'Grand tourer',color:'#3152b3',power:'turbo',topSpeed:231,description:'A long-bonnet touring coupé with brushed-metal vents and amber lamps.'},
 {id:'monsoon',name:'Monsoon Trail',kind:'Off-roader',color:'#3d7451',power:'petrol',topSpeed:145,description:'A short-wheelbase all-terrain truck with a snorkel and rear-mounted spare.'},
 {id:'scarlet',name:'Scarlet Current',kind:'Supercar',color:'#c83c73',power:'turbo',topSpeed:286,description:'A mid-engine wedge with side intakes, a split tail and a high wing.'},
 {id:'pepper',name:'Pepper Works',kind:'Micro pickup',color:'#f8af37',power:'petrol',topSpeed:123,description:'A cab-over pickup with a short tray, upright seating and mesh headrests.'},
 {id:'coconut',name:'Coconut Coast',kind:'Camper',color:'#89b6d4',power:'petrol',topSpeed:132,description:'A two-tone camper with quilted seats, a roof carrier and a full-width rear window.'},
 {id:'backwater',name:'Backwater Regent',kind:'Classic saloon',color:'#784564',power:'petrol',topSpeed:166,description:'A long-wheelbase saloon with fender mirrors, chrome runners and a bench rear seat.'},
 {id:'neelam',name:'Neelam Arc',kind:'Electric fastback',color:'#8576d0',power:'electric',topSpeed:223,description:'An electric fastback with wraparound light bars, a panoramic roof and digital instruments.'},
 {id:'firefly',name:'Firefly Midnight',kind:'Street coupé',color:'#e27b33',power:'turbo',topSpeed:246,description:'A lowered notchback with deep-dish wheels, chevron decals and a ducktail spoiler.'},
 {id:'thumba',name:'Thumba Loop',kind:'City EV',color:'#ebe070',power:'electric',topSpeed:139,description:'A short urban EV with a bubble roof, contrasting beltline and inset round lights.'},
 {id:'ponmudi',name:'Ponmudi Estate',kind:'Sport wagon',color:'#4c807a',power:'turbo',topSpeed:229,description:'A long-roof wagon with satin rails, slate cargo trim and vertical tail lamps.'},
 {id:'periyar',name:'Periyar Ridge',kind:'Expedition pickup',color:'#bc6f3b',power:'turbo',topSpeed:173,description:'A double-cab pickup with a tubular bed cage and a roof-mounted trail light bar.'},
 {id:'anila',name:'Anila Palm',kind:'Targa spider',color:'#84aec3',power:'petrol',topSpeed:252,description:'An open-roof sports car with a brushed targa hoop, flying buttresses and twin deck vents.'},
 {id:'kadal',name:'Kadal Surge',kind:'Electric GT',color:'#3858a3',power:'electric',topSpeed:272,description:'A four-door electric GT with a split glass roof and narrow wraparound lights.'},
 {id:'nilgiri',name:'Nilgiri Apex',kind:'Track prototype',color:'#553b62',power:'turbo',topSpeed:322,description:'A low endurance prototype with a teardrop cockpit, dorsal fin and wide rear aerofoil.'},
 ...regional
] as const

export type PlayerCarId=(typeof playerCars)[number]['id']
type PlayerCar=(typeof playerCars)[number]

const byId:ReadonlyMap<string,PlayerCar>=new Map(playerCars.map(car=>[car.id,car]))
const oldCars:Readonly<Record<string,PlayerCarId>>={gt:'sundown',coast:'coconut',time:'neelam'}

export function selectedCar(id:string){
 return byId.get(id)??byId.get(oldCars[id])
}
