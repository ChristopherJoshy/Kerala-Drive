"""Controlled scene setup in a local test browser, without a debug hook in production."""
from playwright.sync_api import sync_playwright
import sys
origin = sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8086'
errors=[]
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',headless=True)
 p=b.new_page(viewport={'width':1248,'height':710})
 p.set_default_timeout(35000)
 p.on('response',lambda r:print(r.status,r.url[:140],flush=True) if r.status>=400 else None)
 p.on('pageerror',lambda e:errors.append(str(e)[:220]))
 p.on('console',lambda m:errors.append(m.text[:220]) if m.type=='error' else None)
 # Only the test browser's script response gets a probe. Keep all map,
 # movement, physics and server messages on the normal game paths.
 def intercept(r):
    res=r.fetch()
    source=res.text()
    marker='this.menu.id='
    assert marker in source
    source=source.replace(marker,'window.lab={street:this,net:this.net,d:this.d,atlas:this.land.atlas,pedestrians:this.people},'+marker,1)
    r.fulfill(response=res,body=source)
 p.route(origin+'/assets/index-*.js',intercept)
 p.add_init_script("""document.cookie='kerala_driver=ShopTest; Path=/';localStorage.graphics='Fast';localStorage.mic='muted';localStorage.mangoJoin='off';
 sessionStorage.gpuReturn=JSON.stringify({x:64514.2,z:122788.1,y:5,time:Date.now()})""")
 try:
    p.goto(origin+'/?renderer=webgl',wait_until='domcontentloaded')
    p.wait_for_function("window.lab&&lab.net.ready")
    print("Spawn",p.evaluate("[lab.d.x,lab.d.z,lab.atlas.district(lab.d.x,lab.d.z)]"),flush=True)
    p.evaluate("""()=>{const {atlas,d}=lab,s=atlas.nearest(64514.2,122788.1,false)
       d.place(s.x,s.z,s.a);d.y=s.y
    }""")
    p.wait_for_function("lab.street.stand",timeout=6000)
    p.keyboard.press('e')
    p.wait_for_function("lab.d.mode==='walk'")
    p.evaluate("""()=>{const {street,d,atlas}=lab,s=street.stand
       const x=s.x+2.18*Math.sin(s.a),z=s.z+2.18*Math.cos(s.a)
       d.place(x,z,-s.a);d.y=atlas.surface(x,z,s.y)
    }""")
    p.locator('#street button').first.wait_for()
    p.wait_for_timeout(550)
    p.screenshot(path="backend/data/counter26.jpg")
    p.keyboard.press("k")
    p.wait_for_function("!lab.street.stand.goods.visible")
    print("Stole",p.evaluate("lab.street.stand.local.snack"),flush=True)
    p.wait_for_function("lab.pedestrians.crowd.some(p=>p.anger>0)")
    p.wait_for_timeout(1030)
    p.keyboard.press('k')
    p.wait_for_function("lab.street.stand.goods.visible")
    p.wait_for_timeout(550)
    p.evaluate("()=>{lab.d.y+=13}")
    p.wait_for_function("!lab.d.grounded")
    p.wait_for_function("!sceneCue.hidden&&sceneCue.dataset.kind==='burst'")
    p.screenshot(path='backend/data/fall26.jpg')
    p.wait_for_function("sceneCue.hidden && lab.net.ready && lab.d.grounded")
    print("Returned packets and landed after a 13m drop, hospital respawn",p.evaluate("[lab.d.x,lab.d.z]"),flush=True)
    assert not errors,errors
 except Exception:
    print(errors[:6],p.evaluate("()=>[loading?.innerText,window.lab?.d?.mode,window.lab?.street?.stand?.local]"))
    p.screenshot(path='backend/data/street-error.jpg')
    raise
 finally:
    b.close()
