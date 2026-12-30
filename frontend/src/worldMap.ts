import './atlas.css'
import {lifeLocations,type LifeKind,type LifeLocation} from './life'
import {kinds,icon,siteById,distanceText} from './activities'
import {Atlas, roadOutline, clamp, coordinates, dist, buildingKind, directoryLink, findSites, gpsPoint, siteColour, siteTypes, type Road, type Point, type Town} from './map'
import {el} from './hud'
import type {Network,Pin} from './network'
import {discoveries,placeKey,type Discovery,type TravelBook} from './discoveries'
import {metres,type DriveRoute,type Navigation} from './navigation'
import {topography} from './topography'
import {StreetTiles,streetKeys} from './mapStreets'

function path(lines:number[][]){
 const p=new Path2D()
 for(const line of lines){
  p.moveTo(line[0],line[1])
  for(let i=2;i<line.length;i+=2)p.lineTo(line[i],line[i+1])
 }
 return p
}

type SitePhotos=Record<string,[number,string,string,string,string]>
export class WorldMap{
 private terrain?:ReturnType<typeof topography>
 private paths=new Map<string,Path2D>()
 private details=new StreetTiles()
 private photos?:Promise<SitePhotos>
 constructor(private atlas:Atlas,private net:Network,private navigation:Navigation,private book:TravelBook){}
 open(panel:HTMLDialogElement,player:Point&{y:number},travel:(p:Point,name?:string)=>void,
      mark:(p:Point&{name:string}|undefined)=>void,activity:(site:LifeLocation)=>void,initial?:LifeLocation,driver?:Pin){
  const categories=(Object.keys(kinds) as LifeKind[]).filter(k=>k!=='dropoff')
  const goal=siteById(this.net.life?.mission?.to??this.net.life?.ticket?.to)
  const locked=!!(goal||this.net.life?.fishing||this.net.life?.tea||this.net.life?.wanted)
  let filter:LifeKind|undefined,selected:LifeLocation|undefined
  let selectedDriver:string|undefined,roster=false
  const map=this,book=this.book,navigation=this.navigation
  let preview:DriveRoute|undefined
  const spots:{x:number,y:number,site:Discovery}[]=[]
  const driverHits:{x:number,y:number,id:string}[]=[]
  let markers:{x:number,y:number,site:LifeLocation}[]=[]
  panel.classList.add('atlas')
  el('content').innerHTML=`
   <canvas id="chart" tabindex="0" aria-label="Kerala road map. Drag to pan, scroll to zoom, select a location to drive."></canvas>
   <canvas id="drivers" aria-label="Online drivers"></canvas>
   <div id="searchbox">
    <div class="atlas-heading"><svg><use href="#atlas"/></svg>Kerala<span>Map</span></div>
    <div class="atlas-search"><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
    <input id="search" type="search" autocomplete="off" placeholder="Place, driver or GPS" aria-label="Search Kerala"></div>
    <div id="filters">${categories.map(k=>`<button data-kind="${k}" aria-label="${kinds[k]}" title="${kinds[k]}" aria-pressed="false">${icon(k)}<span>${kinds[k]}</span></button>`).join('')}<button id="findDriver" title="Online drivers" aria-label="Online drivers" aria-pressed="false"><svg viewBox="0 0 24 24"><circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2M16 4q6 2 0 7m2 3q5 2 4 7"/></svg><span>Drivers</span></button></div>
    <div id="results"></div>
   </div>
   <div id="journal">
    <button id="explore" aria-expanded="false" aria-controls="sights"><svg viewBox="0 0 24 24"><path d="M3 5h7l2 2 2-2h7v15h-7l-2 2-2-2H3zM12 7v14M6 10h3m-3 4h3m6-4h3m-3 4h3"/></svg>Travel book <b>${book.visited.size} / ${discoveries.length}</b></button>
    <div id="sights" hidden></div>
   </div>
   <div id="destination" hidden><div id="photo" hidden></div><div class="place-details"><small id="region"></small><h3 id="locality"></h3><div id="localName" lang="ml" hidden></div><p id="position"></p><a id="directory" hidden rel="noopener noreferrer" target="_blank"></a>
    <button id="overviewRoute" hidden><span></span><canvas width="560" height="76" aria-label="Terrain elevation along route"></canvas></button></div>
    <div class="routebuttons"><button id="waypoint">Set pin</button><button id="unfollow" hidden>Stop tracking</button><button id="visit" hidden>Activities</button><button id="travel">Fast travel ↗</button></div></div>
   <div id="maptools"><button id="plus" aria-label="Zoom in">+</button><button id="minus" aria-label="Zoom out">−</button>
    <button id="locate" title="Your location" aria-label="Your location"><svg><use href="#homepin"/></svg></button><button id="fit" title="All Kerala" aria-label="All Kerala"><svg viewBox="0 0 24 24"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/></svg></button></div>
   <div id="mapfloor"><span id="scale"></span><a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap contributors</a> · <a href="/credits.txt" target="_blank">Google Open Buildings &amp; other data</a></div>`
  if(!panel.open)panel.showModal()
  const canvas=el('chart') as HTMLCanvasElement,ctx=canvas.getContext('2d')!
  const net=this.net,pins=el('drivers') as HTMLCanvasElement,ink=pins.getContext('2d')!
  const search=el('search') as HTMLInputElement,results=el('results')
  const atlas=this.atlas,o=atlas.overview,here={x:player.x,z:player.z}
  const layers={...o,borders:Object.values(o.districts).flat()}
  const layer=(key:Exclude<keyof typeof layers,'towns'|'districts'>)=>{
   if(!this.paths.has(key))this.paths.set(key,path(layers[key]))
   return this.paths.get(key)!
  }
  const center={x:0,z:0}
  let zoom=1,w=0,h=0,ratio=1,target=here,scheduled=false,timer=0,destination:string|undefined
  let labels:{x:number,y:number,width:number,t:Town,source?:string}[]=[]
  const fit=()=>Math.min((w-58)/290000,Math.max(100,h-202)/515000)
  const card=el('destination'),native=el('localName')
  const journal=el('journal'),explore=el('explore'),sights=el('sights'),overview=el('overviewRoute')
  const currentRoad=atlas.road(player.x,player.z,player.y).s
  const deck=currentRoad?!!(currentRoad.road[2]&4):undefined
  const driverAt=()=>net.following&&net.locate(net.following)
  const screen=(x:number,z:number)=>({x:w/2+(x-center.x)*zoom,y:h/2+(z-center.z)*zoom})
  const world=(x:number,y:number)=>({x:center.x+(x-w/2)/zoom,z:center.z+(y-h/2)/zoom})
  function resize(){
   w=canvas.clientWidth;h=canvas.clientHeight;ratio=Math.min(devicePixelRatio,2)
   canvas.width=w*ratio;canvas.height=h*ratio
   pins.width=canvas.width;pins.height=canvas.height
   schedule()
  }
  const detail=this.details
  let visible:string[]=[]
  function redraw(){
   if(!scheduled){scheduled=true;requestAnimationFrame(draw)}
  }
  function schedule(){
   redraw()
   const keys=streetKeys(center,w,h,zoom)
   if(visible.length===keys.length&&keys.every((k,i)=>k===visible[i]))return
   visible=keys
   detail.stop()
   clearTimeout(timer)
   if(visible.length)timer=window.setTimeout(()=>{
    if(canvas.isConnected&&panel.open)detail.load(atlas,visible,redraw)
   },100)
  }
  canvas.onkeydown=e=>{
   const step=110/zoom
   if(e.key==='+'||e.key==='=')scaleBy(1.8)
   else if(e.key==='-')scaleBy(1/1.8)
   else if(e.key==='Enter')select({...center})
   else if(e.key.startsWith('Arrow')){
    center.x+=(Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'))*step
    center.z+=(Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp'))*step
    schedule()
   }else return
   e.preventDefault()
  }
  // Update drivers independently of the expensive street and terrain layers.
  function selectDriver(pin:Pin){
   search.blur();search.value='';results.replaceChildren()
   roster=false;el('findDriver').setAttribute('aria-pressed','false')
   select(pin,undefined,undefined,undefined,true)
   card.hidden=false;native.hidden=true
   selectedDriver=pin.id
   focus(pin,.8)
   updateDriver(pin)
  }
  function updateDriver(pin?:Pin){
   if(!selectedDriver)return
   const tracking=net.following===selectedDriver
   el('waypoint').hidden=locked||!pin||tracking
   el('waypoint').textContent='Track driver'
   el('unfollow').hidden=!tracking
   el('travel').hidden=locked||!pin||dist(here,pin)<16
   el('travel').textContent='Meet nearby ↗'
   el('region').textContent=pin?'Online · '+distanceText(dist(here,pin)):'Offline'
   el('position').textContent=pin?'#'+pin.id.slice(0,3).toUpperCase()+' · '+(atlas.district(pin.x,pin.z)??'Kerala'):'Driver left the world'
   if(pin){target=pin;el('locality').textContent=pin.name}
  }
  function showRoster(){
   if(!roster)return
   const sorted=[...net.pins].sort((a,b)=>dist(a,here)-dist(b,here))
   const buttons=[...results.querySelectorAll('button')]
   const same=sorted.length===buttons.length&&sorted.every((pin,i)=>buttons[i].dataset.player===pin.id)
   if(!same||!sorted.length)results.replaceChildren()
   for(const [index,pin] of sorted.entries()){
    const b=same?buttons[index]:document.createElement('button')
    if(!same){
     b.dataset.player=pin.id
     b.onclick=()=>{const person=net.locate(pin.id);if(person)selectDriver(person)}
     results.append(b)
    }
    b.textContent=(net.following===pin.id?'◆ ':'')+pin.name+'  ·  #'+pin.id.slice(0,3).toUpperCase()+'  ·  '+distanceText(dist(here,pin))
   }
   if(!sorted.length)results.textContent='No other drivers online'
  }
  el('findDriver').onclick=()=>{
   closeBook()
   search.value='';results.replaceChildren()
   roster=!roster;el('findDriver').setAttribute('aria-pressed',String(roster))
   if(roster){net.requestPins();showRoster()}
  }
  el('unfollow').onclick=()=>{net.follow();mark(undefined);panel.close()}
  let lastRoster=0
  function drawDrivers(){
   if(!canvas.isConnected||!panel.open)return
   driverHits.length=0
   if(performance.now()-lastRoster>=800){lastRoster=performance.now();showRoster()}
   if(selectedDriver)updateDriver(net.locate(selectedDriver))
   ink.setTransform(ratio,0,0,ratio,0,0)
   ink.clearRect(0,0,w,h)
   ink.font='800 12px Manrope';ink.textBaseline='middle'
   const occupied=new Set<number>()
   function mark(p:Point,name:string,color:string){
    const {x,y}=screen(p.x,p.z)
    if(x<0||x>w||y<0||y>h)return
    ink.beginPath();ink.arc(x,y,5,0,Math.PI*2);ink.fillStyle=color;ink.fill()
    ink.lineWidth=2;ink.strokeStyle='#fff';ink.stroke()
    const width=Math.min(140,ink.measureText(name).width)+16
    const left=clamp(x-width/2,2,w-width-2)
    const first=Math.floor(left/18),last=Math.floor((left+width)/18)
    for(const delta of [-21,21,-45,45,-69,69]){
     const row=Math.round((y+delta)/23),top=row*23
     if(top<12||top>h-12)continue
     let crowded=false
     for(let i=first;i<=last;i++)if(occupied.has(row*65536+i)){crowded=true;break}
     if(crowded)continue
     for(let i=first;i<=last;i++)occupied.add(row*65536+i)
     ink.fillStyle='#061b24f0';ink.beginPath();ink.roundRect(left,top-10,width,20,5);ink.fill()
     ink.fillStyle=color;ink.fillText(name,left+8,top,width-16)
     break
    }
   }
   if(!selected||dist(here,selected)*zoom>24){
    const {x,y}=screen(here.x,here.z)
    ink.save();ink.translate(x,y)
    ink.fillStyle='#4af6e636';ink.strokeStyle='#76fff9a8';ink.lineWidth=1.5
    ink.beginPath();ink.arc(0,0,25,0,Math.PI*2);ink.fill();ink.stroke()
    ink.rotate('a' in player?Number(player.a):0)
    ink.beginPath();ink.moveTo(0,-14);ink.lineTo(10,12);ink.lineTo(0,8);ink.lineTo(-10,12);ink.closePath()
    ink.fillStyle='#58ffdf';ink.strokeStyle='#10253d';ink.lineWidth=3;ink.fill();ink.stroke();ink.restore()
   }
   for(const p of net.pins){
    const pin=net.locate(p.id)??p
    const {x,y}=screen(pin.x,pin.z)
    driverHits.push({x,y,id:pin.id})
    mark(pin,pin.name,net.following===p.id?'#ffde54':net.speaking(p.id)?'#82ff9f':'#65f4da')
   }
  }
  function draw(){
   scheduled=false
   if(!panel.open||!canvas.isConnected)return
   ctx.setTransform(ratio,0,0,ratio,0,0)
   const water=ctx.createLinearGradient(0,h,w,0)
   water.addColorStop(0,'#071634');water.addColorStop(.52,'#103571');water.addColorStop(1,'#0a1635')
   ctx.fillStyle=water;ctx.fillRect(0,0,w,h)
   ctx.save()
   ctx.translate(w/2,h/2);ctx.scale(zoom,zoom);ctx.translate(-center.x,-center.z)
   const stroke=(p:Path2D,c:string,n:number)=>{
    ctx.strokeStyle=c;ctx.lineWidth=n/zoom;ctx.stroke(p)
   }
   ctx.lineJoin=ctx.lineCap='round'
   const region=layer('state')
   const coast=o.coast[0]
   // Fade the context at the surveyed coastline endpoints. Do not extend
   // the raster's rectangular edges or invent a shoreline outside Kerala.
   const context=ctx.createLinearGradient(0,coast[1],0,coast.at(-1)!)
   context.addColorStop(0,'#1d2b4300');context.addColorStop(.07,'#1d2b43')
   context.addColorStop(.93,'#1d2b43');context.addColorStop(1,'#1d2b4300')
   ctx.fillStyle=context
   ctx.fill(path([[...coast,1900000,coast.at(-1)!,1900000,coast[1]]]))
   if(!map.terrain?.covers(center.x,center.z,w,h,zoom))map.terrain=topography(atlas,center.x,center.z,w,h,zoom)
   stroke(region,'#2a95d03d',20);stroke(region,'#72e1e79c',4)
   ctx.save();ctx.clip(region)
   map.terrain.draw(ctx)
   ctx.fillStyle='#1185ac';ctx.fill(layer('lakes'))
   stroke(layer('rivers'),'#399eb6',clamp(zoom*50,.85,5))
   ctx.setLineDash([5/zoom,5/zoom]);stroke(layer('borders'),'#bca8e577',1);ctx.setLineDash([])
   const tiles=visible.map(k=>detail.get(atlas,k))
   // Keep a continuous main-road network while finer surveys arrive.
   if(!tiles.length||tiles.some(tile=>!tile)){
    if(zoom>.003)stroke(layer('local'),'#74839b93',clamp(zoom*10,.6,2))
    if(zoom>.0019)stroke(layer('minor'),'#839ab4dc',clamp(zoom*14,.75,2.5))
    for(const [key,n,col] of [['major',1.1,'#e0e9fe'],['highways',2,'#ffc672']] as const){
     const size=n*clamp(zoom*100,.84,2.5)
     stroke(layer(key),'#111a3699',size+1.65);stroke(layer(key),col,size)
    }
   }
   const streets:Road[]=[],paths=new Path2D(),privateWays=new Path2D()
   const grids:Record<string,Path2D>[]=[]
   for(const [index,tile] of tiles.entries()){
    if(!tile)continue
    if(!Array.isArray(tile)){
     grids.push(tile)
     ctx.fillStyle='#136d96';ctx.fill(tile.water)
     stroke(tile.canals,'#3097b9',clamp(zoom*5,.68,2))
     continue
    }
    const local=tile===atlas.cells.get(visible[index].slice(7))
    for(const f of tile){
     if(f[0]==='b'){
      if(local&&!atlas.clearOfRoad(f))continue
      const kind=buildingKind(f,atlas.buildingSites.get(f))
      ctx.fillStyle=kind?siteColour(kind)+'77':zoom>1?'#536783':'#475d77'
      const outline=path([f[2],...f[8]??[]])
      ctx.fill(outline,'evenodd')
      if(zoom>1)stroke(outline,'#7286a4a1',1)
     }else if(f[0]==='w'||f[0]==='o'){
      ctx.fillStyle='#136d96';ctx.fill(path(f[1]),'evenodd')
     }else if(f[0]==='s'){
      stroke(path([f[2]]),'#2895b6',Math.max(.6,zoom*f[1]))
     }else if(f[0]==='r'){
      if(f[2]&32)privateWays.addPath(path([f[5]]))
      else if(f[2]&8)paths.addPath(path([f[5]]))
      else streets.push(f)
     }
    }
   }
   if(zoom>.18){
    ctx.setLineDash([1.5/zoom,3/zoom])
    for(const tile of grids)stroke(tile.paths,'#91b4b3',1)
    stroke(paths,'#a3c7c6',clamp(zoom,1.2,2.4))
    ctx.setLineDash([4/zoom,3/zoom])
    for(const tile of grids)stroke(tile.private,'#b89b91',1.2)
    stroke(privateWays,'#d0afa0',clamp(zoom*2,1.5,3))
    ctx.setLineDash([])
   }
   // Paint all casings before the cores so a continuous junction survives
   // even when connecting roads belong to different tiles.
   for(const tile of grids){
    stroke(tile.tracks,'#baaa89',clamp(zoom*5,.65,1.8))
    stroke(tile.roads,'#a8bdd4',clamp(zoom*7,.8,2.8))
    stroke(tile.bridges,'#e8f4ff',clamp(zoom*11,1.6,4.2))
   }
   for(const tile of grids)stroke(tile.main,'#172742',clamp(zoom*14,1.8,5)+1.7)
   for(const tile of grids)stroke(tile.main,'#ffca69',clamp(zoom*14,1.8,5))
   for(const casing of [true,false])for(const f of streets){
    const col=casing?'#1b2741':f[2]&1?'#ffca69':f[2]&2?'#cdb795':'#c4cde3'
    if(f.widths){
     const outline=path([roadOutline(f)])
     if(casing)stroke(outline,col,2.8)
     else{ctx.fillStyle=col;ctx.fill(outline);stroke(outline,col,.6)}
    }else stroke(path([f[5]]),col,Math.max(1.8,f[1]*zoom)+(casing?2.25:0))
   }
   ctx.restore()
   stroke(region,'#daf8e4aa',1.25)
   stroke(layer('coast'),'#c5ffff95',1.2)
   ctx.restore()
   const route=net.life?.mission?.path??net.life?.ticket?.path??preview?.path??navigation.route?.path
   if(route?.length){
    ctx.beginPath()
    for(const [X,Z] of route){
     const p=screen(X,Z);ctx.lineTo(p.x,p.y)
    }
    ctx.lineJoin='round';ctx.lineCap='round'
    ctx.lineWidth=10;ctx.strokeStyle='#0a1e38';ctx.stroke()
    ctx.lineWidth=6;ctx.strokeStyle='#55ffe0';ctx.stroke()
    ctx.lineWidth=2;ctx.strokeStyle='#d2fff2';ctx.stroke()
   }
   ctx.fillStyle='#cbf4fefa';ctx.textAlign='center'
   const sea=screen(-49500,27000)
   if(zoom<.006&&sea.x>90){ctx.font='italic 700 17px "Barlow Condensed"';ctx.fillText('A R A B I A N   S E A',sea.x,sea.y)}
   labels=[]
   const avoid=[el('searchbox'),el('maptools'),el('close'),journal,card,el('mapfloor')].filter(e=>!e.hidden).map(e=>e.getBoundingClientRect())
   const sites=lifeLocations.filter(l=>l===goal||l===selected||(filter?l.kind===filter:l.kind!=='dropoff'&&zoom>.006))
   const jobPins=sites.map(l=>screen(l.x,l.z))
   spots.length=0
   if(!filter&&zoom>.003)for(const site of discoveries){
    const {x,y}=screen(site.x,site.z)
    if(x<0||x>w||y<0||y>h||dist(site,target)<1||spots.some(p=>(x-p.x)**2+(y-p.y)**2<34**2))continue
    spots.push({x,y,site})
   }
   function room(x:number,y:number,width:number){
    if(x<12||x+width>w-12||y<18||y>h-19)return false
    if(avoid.some(r=>x+width>r.left-8&&x<r.right+8&&y>r.top-18&&y<r.bottom+18))return false
    if(spots.some(m=>x+width>m.x-20&&x<m.x+20&&Math.abs(y-m.y)<30))return false
    if(jobPins.some(m=>x+width>m.x-21&&x<m.x+21&&Math.abs(y-m.y)<27))return false
    for(const p of [here,target,...net.pins]){
     const m=screen(p.x,p.z)
     if(x+width>m.x-29&&x<m.x+29&&Math.abs(y-m.y)<32)return false
    }
    return !labels.some(l=>Math.abs(y-l.y)<32&&x<l.x+l.width+32&&x+width+32>l.x)
   }
   ctx.textAlign='left';ctx.lineWidth=3.5;ctx.lineJoin='round';ctx.strokeStyle='#18223ee0'
   for(const t of o.towns){
    if(t[4]>1&&zoom<.0032||t[4]>2&&zoom<.012||t[4]>3&&zoom<.029)break
    const {x,y}=screen(t[0],t[1])
    if(x<0||x>w||y<12||y>h-20)continue
    const big=t[4]===1,text=big?t[2].toUpperCase():t[2]
    ctx.font=big?'italic 700 19px "Barlow Condensed"':'800 12px Manrope'
    const width=ctx.measureText(text).width+18
    if(!room(x,y,width))continue
    labels.push({x,y,width,t})
    ctx.beginPath();ctx.arc(x,y,big?4:2.5,0,Math.PI*2);ctx.stroke();ctx.fillStyle=big?'#ffd45c':'#82e4dc';ctx.fill()
    ctx.strokeText(text,x+9,y+5);ctx.fillStyle='#fffcef';ctx.fillText(text,x+9,y+5)
   }
   if(zoom>.32){
    ctx.font='600 12px Manrope'
    for(const s of atlas.nearSites(center.x,center.z,Math.max(w,h)/zoom/2)){
     if(!siteTypes.has(s[4])&&zoom<.6)continue
     const {x,y}=screen(s[0],s[1])
     if(x<8||x>w-16||y<15||y>h-20)continue
     const text=s[2],width=Math.min(190,ctx.measureText(text).width)+16
     if(!room(x,y,width)||s[2]===destination)continue
     labels.push({x,y,width,t:[s[0],s[1],s[2],s[3]||s[4],7],source:s[7]})
     ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.stroke();ctx.fillStyle=siteColour(s[4]);ctx.fill()
     ctx.strokeText(text,x+8,y+4,190);ctx.fillStyle='#dce9f7';ctx.fillText(text,x+8,y+4,190)
    }
   }
   for(const {x,y,site} of spots){
    ctx.save();ctx.translate(x,y)
    ctx.rotate(Math.PI/4);ctx.fillStyle=book.visited.has(placeKey(site))?'#64ffd4':'#ffda52'
    ctx.strokeStyle='#102339';ctx.lineWidth=2.4
    ctx.beginPath();ctx.roundRect(-12,-12,24,24,5);ctx.fill();ctx.stroke()
    ctx.rotate(-Math.PI/4);ctx.lineCap='round'
    ctx.stroke(new Path2D(book.visited.has(placeKey(site))?'M-6 0l4 4L6 -5':'M0 -6V6M-6 0H6M-4 -4L4 4M-4 4L4 -4'))
    ctx.restore()
   }
   markers=[]
   sites.sort((a,b)=>Number(b===selected)-Number(a===selected)||Number(b===goal)-Number(a===goal)||dist(a,center)-dist(b,center))
   for(const site of sites){
    const {x,y}=screen(site.x,site.z)
    if(x<-12||y<-12||x>w+12||y>h+12||markers.some(m=>(m.x-x)**2+(m.y-y)**2<31**2)||site!==goal&&site!==selected&&spots.some(p=>Math.hypot(p.x-x,p.y-y)<33))continue
    markers.push({x,y,site})
    const accent={chai:'#ffd46b',pizza:'#ff8765',fishing:'#64f6ce',bus:'#80d8ff',police:'#92a4ff',dealer:'#fc99d4',dropoff:'#ffc953'}
    ctx.fillStyle=site===goal||site===selected?'#fffced':accent[site.kind]
    ctx.strokeStyle='#12182f';ctx.lineWidth=2.2
    ctx.beginPath();ctx.roundRect(x-15,y-15,30,30,9);ctx.fill();ctx.stroke()
    ctx.save();ctx.translate(x-8,y-8);ctx.scale(2/3,2/3)
    const symbol=site.kind==='dealer'?'car':site.kind==='dropoff'?'pin':site.kind
    ctx.lineWidth=2.4
    for(const path of el(symbol).querySelectorAll('path'))ctx.stroke(new Path2D(path.getAttribute('d')!))
    if(symbol==='bus'){ctx.beginPath();ctx.roundRect(4,2,16,18,3);ctx.stroke()}
    ctx.restore()
   }
   const pin=screen(target.x,target.z)
   ctx.strokeStyle='#fff';ctx.lineWidth=3
   if(!selectedDriver&&!selected&&dist(here,target)>10){
    ctx.save();ctx.translate(pin.x,pin.y)
    ctx.fillStyle='#fa49723b';ctx.lineWidth=1.5;ctx.strokeStyle='#ff88a5'
    ctx.beginPath();ctx.arc(0,0,27,0,Math.PI*2);ctx.fill();ctx.stroke()
    ctx.fillStyle='#ff486e';ctx.strokeStyle='#fff';ctx.lineWidth=3
    ctx.beginPath();ctx.moveTo(0,3);ctx.bezierCurveTo(-5,-5,-15,-13,-15,-22);ctx.arc(0,-22,15,Math.PI,2*Math.PI);ctx.bezierCurveTo(15,-13,5,-5,0,3);ctx.fill();ctx.stroke()
    ctx.beginPath();ctx.arc(0,-22,5,0,Math.PI*2);ctx.fillStyle='white';ctx.fill();ctx.restore()
   }
   const meters=[50,100,200,500,1000,2000,5000,10000,20000,50000,100000].filter(m=>m*zoom<114).pop()??50
   el('scale').style.width=meters*zoom+'px';el('scale').textContent=meters>=1000?meters/1000+' km':meters+' m'
   drawDrivers()
  }
  // Fetch the local photo index only when a mapped site is selected.
  // A delayed image from an earlier selection cannot replace the active pin.
  const photo=el('photo')
  const showPhoto=async(t:Town)=>{
   const index:SitePhotos=await (this.photos??=fetch('/places/index.json').then(r=>r.ok?r.json():{}).catch(()=>({})))
   const record=index[t[0].toFixed(1)+','+t[1].toFixed(1)]
   if(!record)return
   const [id,title,artist,license,url]=record
   if(!Number.isSafeInteger(id)||!url.startsWith('https://creativecommons.org/licenses/'))return
   const img=new Image()
   img.alt=title.replace(/\.jpe?g$/i,'')
   img.src='/places/'+id+'.jpg'
   try{await img.decode()}catch{return}
   if(!photo.isConnected||target.x!==t[0]||target.z!==t[1]||destination!==t[2])return
   const source=document.createElement('a'),terms=document.createElement('a')
   source.href='https://commons.wikimedia.org/wiki/Special:Redirect/page/'+id
   source.target=terms.target='_blank'
   source.textContent=artist
   source.title=title+' · Wikimedia Commons'
   terms.href=url;terms.textContent=license
   const credit=document.createElement('div')
   credit.append(source,' · ',terms)
   photo.replaceChildren(img,credit)
   photo.hidden=false;schedule()
  }
  const directory=el('directory') as HTMLAnchorElement
  const ordered=discoveries.slice().sort((a,b)=>dist(here,a)-dist(here,b))
  function closeBook(){
   sights.hidden=true;explore.setAttribute('aria-expanded','false')
  }
  function landmark(site:Discovery){
   select(site,[site.x,site.z,site.name,'',7])
   focus(site,.48)
  }
  explore.onclick=()=>{
   if(!sights.hidden){closeBook();schedule();return}
   roster=false;el('findDriver').setAttribute('aria-pressed','false')
   results.replaceChildren();search.value=''
   select(here);card.hidden=true
   sights.hidden=false;explore.setAttribute('aria-expanded','true')
   if(!sights.childElementCount)for(const site of ordered){
    const row=document.createElement('button'),title=document.createElement('strong')
    const area=document.createElement('small'),range=document.createElement('span')
    row.classList.toggle('visited',book.visited.has(placeKey(site)))
    title.textContent=site.name
    area.textContent=site.district+' · '+site.category
    range.textContent=metres(dist(here,site))
    row.append(title,area,range)
    row.onclick=()=>landmark(site)
    sights.append(row)
   }
  }
  function showRoute(route:DriveRoute){
   preview=route
   const profile=overview.querySelector('canvas')!,pen=profile.getContext('2d')!
   const {width,height}=profile
   const elevation=Array.from({length:141},(_,i)=>{
    const p=route.point(route.length*i/140)
    return atlas.height(p.x,p.z,false)
   })
   const low=Math.min(...elevation),high=Math.max(...elevation)
   const walk=dist(route.point(route.length),target)
   overview.querySelector('span')!.textContent=metres(route.length)+' by road'+(walk>25?' · '+metres(walk)+' to pin':' · '+Math.round(high)+' m peak')
   overview.title='Show full route'
   overview.hidden=false
   pen.clearRect(0,0,width,height)
   pen.beginPath()
   elevation.forEach((v,i)=>pen.lineTo(i*width/140,height-4-(v-low)*(height-9)/Math.max(20,high-low)))
   pen.strokeStyle='#157669';pen.lineWidth=3;pen.stroke()
   pen.lineTo(width,height);pen.lineTo(0,height);pen.closePath()
   pen.fillStyle='#67e4c0aa';pen.fill()
   schedule()
  }
  overview.onclick=()=>{
   if(!preview)return
   let l=Math.min(here.x,target.x),r=Math.max(here.x,target.x),t=Math.min(here.z,target.z),b=Math.max(here.z,target.z)
   for(const [x,z] of preview.path){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,z);b=Math.max(b,z)}
   const left=w<=675?24:card.getBoundingClientRect().right+32,right=el('maptools').getBoundingClientRect().left-24
   const top=journal.getBoundingClientRect().bottom+31,bottom=(w<=675?card.getBoundingClientRect().top:h-32)-32
   zoom=clamp(Math.min((right-left)/(r-l+1),(bottom-top)/(b-t+1)),fit(),3.5)
   center.x=(l+r+(w-left-right)/zoom)*.5;center.z=(t+b+(h-top-bottom)/zoom)*.5
   schedule()
  }
  let selection=0
  const active=()=>navigation.target&&dist(navigation.target,target)<1
  function select(p:Point,t?:Town,source?:string,site?:LifeLocation,driver=false){
   closeBook()
   const token=++selection
   preview=undefined;overview.hidden=true
   card.scrollTop=0
   card.hidden=false;native.hidden=true
   selectedDriver=undefined
   el('unfollow').hidden=!net.following
   el('travel').textContent='Fast travel ↗'
   selected=site
   el('visit').hidden=true;el('waypoint').hidden=true
   photo.hidden=true
   const link=directoryLink(source)
   directory.hidden=!link
   if(link){
    directory.textContent=link.label+' ↗'
    directory.href=link.url
   }
   destination=undefined
   const district=atlas.district(p.x,p.z)
   target=p
   if(!district){schedule();el('region').textContent='Outside mapped land';el('locality').textContent='Select a road in Kerala';el('position').textContent=coordinates(p);el('travel').hidden=true;return}
   if(site)destination=site.name
   else if(t?.[4]===7){destination=t[2];void showPhoto(t)}
   const local=t??atlas.locality(p.x,p.z),km=dist(here,p)/1000
   el('region').textContent=district+'  ·  '+(km<.01?'You are here':distanceText(km*1000))
   el('locality').textContent=site?.name||local?.[2]||(km<.01?'Current location':'Map pin')
   const alt=local?.[3]
   if(!site&&alt&&alt!==local?.[2]&&/[\u0D00-\u0D7F]/.test(alt)){native.textContent=alt;native.hidden=false}
   el('position').textContent=site?(site.fictional?'Game location · ':'')+kinds[site.kind]+(site.name!==site.place?' · near '+site.place:''):coordinates(p)
   el('visit').hidden=!site||km*1000>site.radius
   el('waypoint').hidden=locked
   el('waypoint').textContent=km<.01||active()?'Clear pin':'Set pin'
   el('travel').hidden=locked||km<.01
   if(!locked&&!driver&&km>=.01){
    void navigation.preview(here,p,deck).then(route=>{
     if(token!==selection||!card.isConnected||!panel.open||!route)return
     showRoute(route)
     if(!active())el('waypoint').textContent='Drive route'
    })
   }
   schedule()
  }
  function focus(p:Point,scale:number){
   zoom=clamp(scale,fit(),3.5)
   center.x=p.x-(card.hidden||w<=675?0:Math.min(164,w*.16))/zoom
   center.z=p.z+(card.hidden||w>675?0:h*.13)/zoom
   schedule()
  }
  function scaleBy(r:number,x=w/2,y=h/2){
   const p=world(x,y)
   zoom=clamp(zoom*r,fit(),3.5)
   center.x=p.x-(x-w/2)/zoom;center.z=p.z-(y-h/2)/zoom
   schedule()
  }
  const touches=new Map<number,Point>()
  let dragged=false,down=here
  canvas.onpointerdown=e=>{
   if(e.button!==0)return
   roster=false;el('findDriver').setAttribute('aria-pressed','false')
   canvas.setPointerCapture(e.pointerId)
   down={x:e.clientX,z:e.clientY};touches.set(e.pointerId,down);dragged=touches.size>1
   results.replaceChildren()
  }
  canvas.onpointermove=e=>{
   const last=touches.get(e.pointerId)
   if(!last)return
   const now={x:e.clientX,z:e.clientY}
   if(dist(now,down)>5)dragged=true
   if(touches.size===2){
    const other=[...touches.values()].find(p=>p!==last)!
    scaleBy(dist(other,now)/Math.max(1,dist(other,last)),(other.x+now.x)/2,(other.z+now.z)/2)
   }else if(dragged){
    center.x=clamp(center.x+(last.x-now.x)/zoom,-150000,165000)
    center.z=clamp(center.z+(last.z-now.z)/zoom,-320000,196000)
    schedule()
   }
   touches.set(e.pointerId,now)
  }
  canvas.onpointercancel=e=>{dragged=true;touches.delete(e.pointerId)}
  canvas.onpointerup=e=>{
   if(!touches.has(e.pointerId))return
   touches.delete(e.pointerId)
   if(dragged)return
   const x=e.clientX,y=e.clientY
   const driver=driverHits.find(m=>Math.hypot(m.x-x,m.y-y)<13)
   if(driver){const pin=net.locate(driver.id);if(pin)selectDriver(pin);return}
   const icon=markers.find(m=>Math.hypot(m.x-x,m.y-y)<17)
   if(icon){select(icon.site,undefined,undefined,icon.site);return}
   const sight=spots.find(m=>Math.hypot(m.x-x,m.y-y)<18)
   if(sight){landmark(sight.site);return}
   const l=labels.find(l=>x>=l.x-8&&x<l.x+l.width&&Math.abs(l.y-y)<14)
   select(l?{x:l.t[0],z:l.t[1]}:world(x,y),l?.t,l?.source)
  }
  canvas.onwheel=e=>{e.preventDefault();scaleBy(Math.exp(-e.deltaY*.0018),e.clientX,e.clientY)}
  search.oninput=()=>{
   closeBook()
   roster=false;el('findDriver').setAttribute('aria-pressed','false')
   results.replaceChildren()
   const q=search.value.toLowerCase().trim()
   if(!q)return
   const landmarks:Town[]=atlas.falls.filter(t=>t[2]).map(([x,z,name])=>[x,z,name,'',5])
   landmarks.push([51105.6,95438.3,'Valiyazheekkal Bridge','Valiazheekal',5])
   const options=o.towns.concat(landmarks).filter(t=>(t[2]+' '+t[3]).toLowerCase().includes(q))
   options.sort((a,b)=>Number(b[2].toLowerCase().startsWith(q))-Number(a[2].toLowerCase().startsWith(q))||a[4]-b[4])
   function option(text:string,p:Point,scale:number,t?:Town,source?:string){
    const b=document.createElement('button');b.textContent=text
    b.onclick=()=>{select(p,t,source);focus(p,scale);results.replaceChildren();search.value='';search.blur()}
    results.append(b)
   }
   const pin=gpsPoint(q)
   if(pin){
    const district=atlas.district(pin.x,pin.z)
    if(district)option(coordinates(pin)+' · '+district,pin,2.6)
    else results.textContent='Coordinates outside Kerala'
    return
   }
   const sites=findSites(atlas.sites,q,here)
   for(const site of ordered.filter(s=>(s.name+' '+s.category).toLowerCase().includes(q)).slice(0,3)){
    option(site.name+' · '+site.district,site,.48,[site.x,site.z,site.name,'',7])
   }
   for(const place of lifeLocations.filter(t=>t.kind!=='dropoff'&&(t.name+' '+kinds[t.kind]).toLowerCase().includes(q))
    .sort((a,b)=>dist(a,here)-dist(b,here)).slice(0,4)){
    const b=document.createElement('button')
    b.textContent=place.name+' · '+distanceText(dist(here,place))
    b.onclick=()=>{select(place,undefined,undefined,place);focus(place,.8);results.replaceChildren();search.value='';search.blur()}
    results.append(b)
   }
   for(const p of net.pins.filter(p=>p.name.toLowerCase().includes(q)||p.id.toLowerCase().startsWith(q.replace(/^#/,''))).slice(0,6)){
    const b=document.createElement('button')
    b.textContent=p.name+' · Online driver'
    b.onclick=()=>selectDriver(net.locate(p.id)??p)
    results.append(b)
   }
   for(const t of options.slice(0,sites.length?2:5)){
    const district=atlas.district(t[0],t[1])
    if(district)option(t[2]+' · '+district,{x:t[0],z:t[1]},.029,t)
   }
   for(const name of Object.keys(o.districts).filter(n=>n.toLowerCase().startsWith(q)).slice(0,2)){
    const t=o.towns.find(t=>atlas.district(t[0],t[1])===name)
    if(t)option(name+' district',{x:t[0],z:t[1]},.006,t)
   }
   for(const [x,z,name,ml,kind,,district,source] of sites){
    const t:Town=[x,z,name,ml||kind,7]
    const code=kind==='School'&&source?' '+source:''
    option(name+' · '+(kind===name?'':kind+code+' · ')+district,{x,z},.72,t,source)
   }
   if(!results.childElementCount)results.textContent='No mapped place found'
  }
  search.onkeydown=e=>{if(e.key==='Enter')results.querySelector('button')?.click()}
  el('plus').onclick=()=>scaleBy(1.8);el('minus').onclick=()=>scaleBy(1/1.8)
  el('locate').onclick=()=>{select(here);card.hidden=true;focus(here,.075)}
  el('fit').onclick=()=>{select(here);card.hidden=true;focus({x:10000,z:-60000-34/fit()},fit())}
  el('travel').onclick=()=>{
   if(locked)return
   if(selectedDriver){
    const pin=net.locate(selectedDriver)
    if(!pin)return
    net.follow(pin.id)
    const peer=net.peers.find(p=>p.id===pin.id)
    const a=peer?.a??Math.atan2(pin.x-here.x,here.z-pin.z)
    travel({x:pin.x-Math.sin(a)*15,z:pin.z+Math.cos(a)*15})
   }else{net.follow();travel(target,destination)}
  }
  el('waypoint').onclick=()=>{
   if(locked)return
   net.follow(selectedDriver)
   if(selectedDriver){mark(undefined);panel.close();return}
   mark(dist(here,target)<10||active()?undefined:{x:target.x,z:target.z,name:destination??el('locality').textContent??'Pin'})
   panel.close()
  }
  el('visit').onclick=()=>{
   if(!selected)return
   const p=selected
   panel.addEventListener('close',()=>activity(p),{once:true})
   panel.close()
  }
  for(const b of panel.querySelectorAll<HTMLButtonElement>('[data-kind]')){
   b.onclick=()=>{
    roster=false;el('findDriver').setAttribute('aria-pressed','false')
    results.replaceChildren();search.value=''
    const kind=b.dataset.kind as LifeKind
    filter=filter===kind?undefined:kind
    for(const key of panel.querySelectorAll('[data-kind]'))key.setAttribute('aria-pressed',String(key===b&&!!filter))
    if(!filter){select(here);focus(here,.075);return}
    const nearest=lifeLocations.filter(l=>l.kind===filter).sort((a,b)=>dist(a,here)-dist(b,here))[0]
    if(nearest){select(nearest,undefined,undefined,nearest);focus(nearest,.22)}
   }
  }
  resize()
  const start=initial??goal
  if(driver)selectDriver(driver)
  else if(start){
   select(start,undefined,undefined,start)
   if(goal&&!initial){
    focus({x:(goal.x+here.x)/2,z:(goal.z+here.z)/2},Math.min(.55,w*.55/(1+Math.abs(goal.x-here.x)),h*.57/(1+Math.abs(goal.z-here.z))))
   }else focus(start,.21)
  }else{
   const tracked=driverAt()
   if(tracked)selectDriver(tracked)
   else if(navigation.target){
    const p=navigation.target
    select(p,[p.x,p.z,p.name,'',7]);focus(p,.13)
   }
   else{focus(here,.072);select(here);card.hidden=true}
  }
  const request=()=>net.requestPins()
  request()
  const refresh=window.setInterval(request,1000)
  const refreshDrivers=window.setInterval(drawDrivers,250)
  window.addEventListener('resize',resize)
  panel.addEventListener('close',()=>{
   clearInterval(refresh);clearInterval(refreshDrivers)
   detail.stop();clearTimeout(timer);window.removeEventListener('resize',resize);panel.classList.remove('atlas')
  },{once:true})
 }
}
