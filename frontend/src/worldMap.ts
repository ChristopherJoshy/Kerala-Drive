import {Atlas, cell, clamp, coordinates, dist, buildingKind, directoryLink, findSites, gpsPoint, siteColour, siteTypes, type Feature, type Point, type Town} from './map'
import {el} from './hud'
import type {Network} from './network'

function path(lines:number[][]){
 const p=new Path2D()
 for(const line of lines){
  p.moveTo(line[0],line[1])
  for(let i=2;i<line.length;i+=2)p.lineTo(line[i],line[i+1])
 }
 return p
}

// North-west hillshade from the driving DEM. Cache once, then pan the atlas as a texture.
function relief(atlas:Atlas){
 const canvas=document.createElement('canvas'),w=canvas.width=960,h=canvas.height=1610
 const ctx=canvas.getContext('2d')!,pixels=ctx.createImageData(w,h),prev=new Float32Array(w)
 for(let j=0;j<h;j++){
  let left=0
  for(let i=0;i<w;i++){
   const y=atlas.height(i*340-144000,j*340-329000)
   const light=clamp(.92+(2*y-left-prev[i])*.0023,.36,1.6)
   const k=(i+j*w)*4,peak=clamp((y-750)/1200,0,1),low=clamp(1-y/180,0,1)
   pixels.data[k]=(43+low*49+peak*94)*light
   pixels.data[k+1]=(82+low*25+peak*37)*light
   pixels.data[k+2]=(65-low*4+peak*23)*light
   pixels.data[k+3]=255
   prev[i]=left=y
  }
 }
 ctx.putImageData(pixels,0,0)
 return canvas
}

type SitePhotos=Record<string,[number,string,string,string,string]>
export class WorldMap{
 private terrain?:HTMLCanvasElement
 private paths=new Map<string,Path2D>()
 private details=new Map<string,Feature[]>()
 private photos?:Promise<SitePhotos>
 constructor(private atlas:Atlas,private net:Network){}
 open(panel:HTMLDialogElement,player:Point,travel:(p:Point,name?:string)=>void){
  panel.classList.add('atlas')
  el('content').innerHTML=`
   <canvas id="chart" tabindex="0" aria-label="Kerala road map. Drag to pan, scroll to zoom, select a location to drive."></canvas>
   <canvas id="drivers" aria-label="Online drivers"></canvas>
   <div id="searchbox"><h2>WORLD <span>MAP</span></h2>
    <input id="search" type="search" autocomplete="off" placeholder="Place, school code or GPS" aria-label="Search Kerala">
    <div id="results"></div>
   </div>
   <div id="destination"><div id="photo" hidden></div><small id="region"></small><h3 id="locality"></h3><p id="position"></p><a id="directory" hidden rel="noopener noreferrer" target="_blank"></a><button id="travel">Fast travel &nbsp; →</button></div>
   <div id="maptools"><button id="plus" aria-label="Zoom in">+</button><button id="minus" aria-label="Zoom out">−</button>
    <button id="locate" title="Your location" aria-label="Your location">◎</button><button id="fit">Kerala</button></div>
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
  const fit=()=>Math.min((w-32)/290000,(h-48)/515000)
  const screen=(x:number,z:number)=>({x:w/2+(x-center.x)*zoom,y:h/2+(z-center.z)*zoom})
  const world=(x:number,y:number)=>({x:center.x+(x-w/2)/zoom,z:center.z+(y-h/2)/zoom})
  function resize(){
   w=canvas.clientWidth;h=canvas.clientHeight;ratio=Math.min(devicePixelRatio,2)
   canvas.width=w*ratio;canvas.height=h*ratio
   pins.width=canvas.width;pins.height=canvas.height
   schedule()
  }
  function schedule(){
   if(!scheduled){scheduled=true;requestAnimationFrame(draw)}
   clearTimeout(timer)
   if(zoom>.14)timer=window.setTimeout(loadStreets,150)
  }
  const detail=this.details
  async function loadStreets(){
   const a=world(0,0),b=world(w,h)
   const radius=3
   const jobs:Promise<void>[]=[]
   for(let i=Math.max(cell(center.x)-radius,cell(a.x));i<=Math.min(cell(center.x)+radius,cell(b.x));i++)
    for(let j=Math.max(cell(center.z)-radius,cell(a.z));j<=Math.min(cell(center.z)+radius,cell(b.z));j++){
     const k=i+'_'+j
     if(atlas.cells.has(k)){detail.set(k,atlas.cells.get(k)!);continue}
     if(detail.has(k))continue
     jobs.push(atlas.read('/tiles/'+k).then(async r=>{
      if(!r.ok)return
      detail.set(k,atlas.tileFeatures(k,await r.json()))
     }))
    }
   await Promise.allSettled(jobs)
   while(detail.size>80)detail.delete(detail.keys().next().value!)
   if(canvas.isConnected&&panel.open)draw()
  }
  // Update drivers independently of the expensive street and terrain layers.
  function drawDrivers(){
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
   mark(here,net.username+' · You','#9edfff')
   for(const p of net.pins)mark(p,p.name,net.speaking(p.id)?'#82ff9f':'#65f4da')
  }
  function draw(){
   scheduled=false
   if(!panel.open||!canvas.isConnected)return
   ctx.setTransform(ratio,0,0,ratio,0,0)
   const water=ctx.createLinearGradient(0,h,w,0)
   water.addColorStop(0,'#071f35');water.addColorStop(.52,'#135068');water.addColorStop(1,'#172d31')
   ctx.fillStyle=water;ctx.fillRect(0,0,w,h)
   ctx.save()
   ctx.translate(w/2,h/2);ctx.scale(zoom,zoom);ctx.translate(-center.x,-center.z)
   const stroke=(p:Path2D,c:string,n:number)=>{
    ctx.strokeStyle=c;ctx.lineWidth=n/zoom;ctx.stroke(p)
   }
   ctx.lineJoin=ctx.lineCap='round'
   const region=layer('state')
   const coast=o.coast[0]
   ctx.fillStyle='#232f2c'
   ctx.fill(path([[...coast,128000,1800000,1900000,1800000,1900000,-1800000,-127000,-1800000]]))
   ctx.save()
   ctx.clip(path([[...coast,128000,1800000,1900000,1800000,1900000,-1800000,-127000,-1800000]]))
   ctx.globalAlpha=.26
   ctx.drawImage(terrain,-144000,-329000,326400,547400)
   ctx.restore()
   stroke(region,'#8acdd826',22);stroke(region,'#94ebed52',6)
   ctx.save();ctx.clip(region)
   ctx.drawImage(terrain,-144000,-329000,326400,547400)
   ctx.fillStyle='#1a6381';ctx.fill(layer('lakes'),'evenodd')
   stroke(layer('rivers'),'#4cabc6',clamp(zoom*50,.85,5))
   ctx.setLineDash([5/zoom,5/zoom]);stroke(layer('borders'),'#cce9aa70',1);ctx.setLineDash([])
   if(zoom>.003)stroke(layer('local'),'#e5dfbcc0',clamp(zoom*10,.6,2))
   if(zoom>.0019)stroke(layer('minor'),'#ebe8cfdb',clamp(zoom*14,.75,2.5))
   if(zoom>.14){
    const names=new Set<string>()
    for(const [k,tile] of detail){
     const [i,j]=k.split('_').map(Number),a=screen(i*1024,j*1024)
     if(a.x>w||a.y>h||a.x+1024*zoom<0||a.y+1024*zoom<0)continue
     const local=atlas.cells.get(k)
     for(const f of local??tile){
      if(f[0]==='b'&&zoom>.36){
       if(local&&!atlas.clearOfRoad(f))continue
       const kind=buildingKind(f,atlas.buildingSites.get(f))
       ctx.fillStyle=kind?siteColour(kind)+'b0':zoom>1?'#ded4b884':'#c4c1a955'
       const outline=path([f[2],...f[8]??[]])
       ctx.fill(outline,'evenodd')
       if(zoom>1)stroke(outline,'#26382bb3',1)
       continue
      }
      if(f[0]==='w'||f[0]==='o'){ctx.fillStyle='#1a6381';ctx.fill(path(f[1]),'evenodd')}
      if(f[0]!=='r'||f[2]&40)continue
      const p=path([f[5]])
      stroke(p,'#10251fa0',Math.max(2,f[1]*zoom+1))
      stroke(p,f[2]&1?'#ffcf63':'#eee9d9',Math.max(1,f[1]*zoom))
      if(f[3]&&zoom>.34&&!names.has(f[3])&&f[5].length>20&&names.size<24){
       names.add(f[3]);ctx.font='600 '+11/zoom+'px Manrope';ctx.fillStyle='white'
       ctx.fillText(f[3],f[5][0],f[5][1]-5/zoom)
      }
     }
    }
   }
   for(const [key,n,col] of [['major',1.1,'#fff7df'],['highways',2,'#ffcc61']] as const){
    const size=n*clamp(zoom*100,.84,2.5)
    stroke(layer(key),'#172f3099',size+1.65);stroke(layer(key),col,size)
   }
   ctx.restore()
   stroke(region,'#daf8e4aa',1.25)
   stroke(layer('coast'),'#c5ffff95',1.2)
   ctx.restore()
   ctx.fillStyle='#cbf4fefa';ctx.textAlign='center'
   const sea=screen(-49500,27000)
   if(zoom<.006&&sea.x>90){ctx.font='italic 700 17px "Barlow Condensed"';ctx.fillText('A R A B I A N   S E A',sea.x,sea.y)}
   labels=[]
   ctx.textAlign='left';ctx.lineWidth=3.2;ctx.lineJoin='round';ctx.strokeStyle='#0a1a1ce6'
   for(const t of o.towns){
    if(t[4]>1&&zoom<.0032||t[4]>2&&zoom<.012||t[4]>3&&zoom<.029)break
    const {x,y}=screen(t[0],t[1])
    if(x<0||x>w||y<12||y>h-20||x<350&&y<165||x<350&&y>h-180)continue
    const big=t[4]===1,text=big?t[2].toUpperCase():t[2]
    ctx.font=big?'italic 700 19px "Barlow Condensed"':'800 12px Manrope'
    const width=ctx.measureText(text).width+18
    if(labels.some(l=>Math.abs(y-l.y)<24&&x<l.x+l.width&&x+width>l.x))continue
    labels.push({x,y,width,t})
    ctx.beginPath();ctx.arc(x,y,big?4:2.5,0,Math.PI*2);ctx.stroke();ctx.fillStyle=big?'#ffdb73':'#fff';ctx.fill()
    ctx.strokeText(text,x+9,y+5);ctx.fillStyle='#fff';ctx.fillText(text,x+9,y+5)
   }
   if(zoom>.115){
    ctx.font='800 11px Manrope'
    for(const s of atlas.nearSites(center.x,center.z,Math.max(w,h)/zoom/2)){
     if(!siteTypes.has(s[4])&&zoom<.6)continue
     const {x,y}=screen(s[0],s[1])
     if(x<8||x>w-16||y<15||y>h-20||x<350&&(y<165||y>h-180))continue
     const text=s[2],width=Math.min(190,ctx.measureText(text).width)+16
     if(labels.some(l=>Math.abs(y-l.y)<18&&x<l.x+l.width&&x+width>l.x))continue
     labels.push({x,y,width,t:[s[0],s[1],s[2],s[3]||s[4],7],source:s[7]})
     ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.stroke();ctx.fillStyle=siteColour(s[4]);ctx.fill()
     ctx.strokeText(text,x+8,y+4,190);ctx.fillText(text,x+8,y+4,190)
    }
   }
   const me=screen(here.x,here.z),pin=screen(target.x,target.z)
   ctx.strokeStyle='#fff';ctx.lineWidth=3
   ctx.beginPath();ctx.arc(me.x,me.y,8,0,2*Math.PI);ctx.fillStyle='#029bff';ctx.fill();ctx.stroke()
   if(dist(here,target)>10){
    ctx.beginPath();ctx.arc(pin.x,pin.y,12,0,Math.PI*2);ctx.fillStyle='#ffca32';ctx.fill();ctx.stroke()
    ctx.beginPath();ctx.arc(pin.x,pin.y,5,0,Math.PI*2);ctx.fillStyle='#101d23';ctx.fill()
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
   photo.replaceChildren(img,'Photo by ',source,' · ',terms)
   photo.hidden=false
  }
  const directory=el('directory') as HTMLAnchorElement
  function select(p:Point,t?:Town,source?:string){
   photo.hidden=true
   const link=directoryLink(source)
   directory.hidden=!link
   if(link){
    directory.textContent=link.label+' ↗'
    directory.href=link.url
   }
   destination=undefined
   const district=atlas.district(p.x,p.z)
   if(!district){el('region').textContent='Outside mapped land';el('locality').textContent='Select a road in Kerala';el('position').textContent=coordinates(p);el('travel').hidden=true;return}
   target=p
   if(t?.[4]===7){destination=t[2];void showPhoto(t)}
   const local=t??atlas.locality(p.x,p.z),km=dist(here,p)/1000
   el('region').textContent=district+' DISTRICT  /  '+(km<.01?'YOU ARE HERE':km.toFixed(1)+' KM AWAY')
   el('locality').textContent=local?local[2]+(local[3]?'  ·  '+local[3]:''):'Dropped pin'
   el('position').textContent=coordinates(p)
   el('travel').hidden=km<.01
   schedule()
  }
  function focus(p:Point,scale:number){
   zoom=clamp(scale,fit(),3.5);center.x=p.x;center.z=p.z;schedule()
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
   const l=labels.find(l=>x>=l.x-8&&x<l.x+l.width&&Math.abs(l.y-y)<14)
   select(l?{x:l.t[0],z:l.t[1]}:world(x,y),l?.t,l?.source)
  }
  canvas.onwheel=e=>{e.preventDefault();scaleBy(Math.exp(-e.deltaY*.0018),e.clientX,e.clientY)}
  search.oninput=()=>{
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
   for(const p of net.pins.filter(p=>p.name.toLowerCase().includes(q)).slice(0,4))
    option(p.name+' · Online driver',p,1.2)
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
  el('locate').onclick=()=>{select(here);focus(here,.075)}
  el('fit').onclick=()=>focus({x:14500,z:-60000},fit())
  el('travel').onclick=()=>travel(target,destination)
  resize()
  const terrain=this.terrain??=relief(atlas)
  focus({x:here.x*.62+5000,z:here.z*.85-8000},Math.max(fit(),Math.min(w/231000,h/164000)))
  select(here)
  const request=()=>net.send({type:'map'})
  request()
  const refresh=window.setInterval(request,1000)
  const markers=window.setInterval(drawDrivers,250)
  window.addEventListener('resize',resize)
  panel.addEventListener('close',()=>{
   clearInterval(refresh);clearInterval(markers)
   clearTimeout(timer);window.removeEventListener('resize',resize);panel.classList.remove('atlas')
  },{once:true})
 }
}
