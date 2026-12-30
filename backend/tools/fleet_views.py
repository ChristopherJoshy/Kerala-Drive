"""Render every playable car with the actual Three.js materials. Run Vite on port 5182."""
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome", headless=True)
    p = b.new_page(viewport={"width": 1320, "height": 1280})
    p.route('http://127.0.0.1:5182/', lambda r: r.fulfill(status=200, content_type='text/html', body='<body style="margin:0">'))
    p.goto('http://127.0.0.1:5182/')
    p.on('pageerror', lambda e: print(str(e)[:240]))
    count = p.evaluate("""async()=>{
     const {playerModel,wheels,removeModel}=await import('/src/vehicles.ts')
     const {playerCars}=await import('/src/vehicleCatalog.ts')
     const deps=await (await fetch('/src/vehicles.ts')).text()
     const path=deps.match(/from ["']([^"']*three_webgpu[^"']*)["']/)[1]
     const T=await import(path)
     const renderer=new T.WebGPURenderer({forceWebGL:true,antialias:true})
     await renderer.init()
     const W=264,H=152
     renderer.setSize(W,H)
     const canvas=document.createElement('canvas')
     canvas.width=5*W;canvas.height=8*H;document.body.append(canvas)
     const ctx=canvas.getContext('2d')
     const scene=new T.Scene(), camera=new T.PerspectiveCamera(38,W/H,.12,70)
     scene.background=new T.Color(0xc8e0eb)
     const key=new T.DirectionalLight(0xffefca,2.55)
     key.position.set(4,8,5);scene.add(key,new T.HemisphereLight(0xffffff,0xbbcad2,2.08))
     window.sheet=async start=>{
      ctx.fillStyle='#132439';ctx.fillRect(0,0,canvas.width,canvas.height)
      for(let row=0;row<8&&start+row<playerCars.length;row++){
       const spec=playerCars[start+row], car=await playerModel(spec.id,false)
       scene.add(car)
       const {height:h,length:l,eye}=car.userData
       const poses=[[-.36,.24,-1],[.36,.24,1],[-1,.08,0],[1,.08,0],null]
       for(const [col,v] of poses.entries()){
        car.getObjectByName('occupant').visible=!!v
        car.getObjectByName('cockpit_hands').visible=!v
        wheels(car,.08,col,false,18,3,.05)
        camera.fov=v?36:76;camera.updateProjectionMatrix()
        if(v){
         const distance=col<2?Math.max(4.5,l*1.24,h*2.25):Math.max(l*1.09,h*2.15)
         camera.position.set(v[0]*distance,h*.46+v[1]*distance,v[2]*distance)
         camera.lookAt(0,h*.46,0)
        }else{
         camera.position.set(...eye)
         camera.lookAt(eye[0],eye[1]-.164,eye[2]-1)
        }
        renderer.render(scene,camera)
        ctx.drawImage(renderer.domElement,W*col,H*row)
        if(!col){
         ctx.fillStyle='#112233';ctx.font='bold 14px sans-serif'
         ctx.fillText(spec.name,7,H*row+16)
        }
       }
       removeModel(car)
      }
     }
     return playerCars.length
    }""")
    for n in range(0, count, 8):
        p.evaluate('n=>sheet(n)', n)
        p.locator('canvas').screenshot(path=f'backend/data/views-{n}.jpg', quality=92)
        print('Rendered', n, 'to', min(count-1,n+7), flush=True)
    b.close()
