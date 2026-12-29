"""Check the actual scene and traffic handover with two independent browsers."""
from pathlib import Path
import math
import sys
from playwright.sync_api import sync_playwright

url = sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8081'
output = Path('backend/data')
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(channel='chrome', headless=True)
    def join(name, mobile):
        page = b.new_page(viewport={'width':844 if mobile else 1280, 'height':390 if mobile else 720},
                          is_mobile=mobile,has_touch=mobile)
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.add_init_script("""window.__THREE_DEVTOOLS__=new EventTarget()
        const scenes=[]
        __THREE_DEVTOOLS__.addEventListener('observe',e=>{if(e.detail.isScene)scenes.push(e.detail)})
        window.buses=()=>scenes.flatMap(s=>s.children.filter(c=>c.userData.destination!==undefined)
            .map(c=>[c.userData.destination,...c.position.toArray()]))
        window.frames=0
        window.observations=[]
        window.WebSocket=class extends WebSocket{
          constructor(...args){
            super(...args)
            this.addEventListener('message',e=>{
              if(typeof e.data!=='string')return
              const m=JSON.parse(e.data)
              if(m.type==='welcome')window.uid=m.id
              if(m.type==='clock')window.serverClock=m.stamp
              if(m.type==='traffic'){
                window.fleet=m.cars||[];frames++
                const bus=fleet.find(c=>c.kind==='ksrtc')
                if(bus){
                  const point=[bus.x-m.x,bus.y+.04,bus.z-m.z]
                  const distance=([_,x,y,z])=>Math.hypot(x-point[0],y-point[1],z-point[2])
                  const nearest=buses().filter(b=>b[0]===bus.sign).sort((a,b)=>distance(a)-distance(b))[0]
                  if(nearest)observations.push([bus.id,bus.stamp,point,nearest.slice(1)])
                  if(observations.length>25)observations.shift()
                }
              }
            })
          }
        }
        localStorage.mic='muted'
        """+f"document.cookie='kerala_driver={name}; Path=/';localStorage.graphics='{'Fast' if mobile else 'Auto'}';"+
        ("const now=Date.now.bind(Date);Date.now=()=>now()+3600000" if mobile else ""))
        page.goto(url+'/?renderer='+('webgl' if mobile else 'webgpu'),wait_until='domcontentloaded')
        page.wait_for_function("document.querySelector('#transfer').textContent.includes('files')",timeout=60000)
        page.screenshot(path=output/('loading-'+name+'.jpg'),quality=88)
        page.locator('#loading').wait_for(state='hidden',timeout=180000)
        page.wait_for_function('window.serverClock && frames>=5',timeout=15000)
        print(name,page.evaluate('''()=>({frames,assets:performance.getEntriesByType("resource")
          .reduce((n,r)=>n+r.encodedBodySize,0),cars:fleet.map(c=>c.kind),buses:buses()})'''),flush=True)
        return page
    first=join('Ghats',False)
    first.locator('#menu').click()
    first.screenshot(path=output/'settings-drive.jpg',quality=90)
    first.locator('#close').click()
    second=join('Coast',True)
    second.locator('#menu').tap()
    second.get_by_role('tab',name='Audio').tap()
    chatter=second.get_by_role('checkbox',name='NPC voices')
    chatter.uncheck()
    assert second.evaluate("localStorage.chatter==='off'")
    chatter.check()
    second.screenshot(path=output/'settings-audio.jpg',quality=90)
    second.locator('#close').tap()
    first.wait_for_function("fleet.some(c=>c.kind==='ksrtc')")
    second.wait_for_function("fleet.some(c=>c.kind==='ksrtc')")
    first_id=first.evaluate('uid')
    bus=first.evaluate("fleet.find(c=>c.kind==='ksrtc'&&c.owner===uid)")
    assert bus, 'lead player lost the KSRTC service'
    second.wait_for_function("id=>fleet.some(c=>c.id===id)",arg=bus['id'])
    assert first_id!=second.evaluate('uid')
    for p in (first,second):
        assert p.evaluate('id=>new Set(fleet.map(c=>c.id)).size===fleet.length&&fleet.some(c=>c.id===id)',bus['id'])
        assert p.evaluate('buses().length>0')
    # The two spawn origins are identical. Compare rendered frames at
    # the same server sample, allowing for the follower's playout buffer.
    def positions(page):
        return {stamp:(pose,drawn) for uid,stamp,pose,drawn in page.evaluate('observations') if uid==bus['id']}
    a,both=positions(first),positions(second)
    stamps=sorted(a.keys()&both.keys())
    assert len(stamps)>=3, 'too few shared bus samples'
    differences=[]
    for stamp in stamps[-3:]:
        (target,lead),(other,follower)=a[stamp],both[stamp]
        assert math.dist(target,other)<.1 and math.dist(target,lead)<6, (target,other,lead)
        differences.append(math.dist(lead,follower))
    print('Same-tick rendered bus differences (m)',differences)
    assert max(differences)<7
    first.close()
    second.wait_for_function("id=>fleet.some(c=>c.id===id&&c.owner===uid)",arg=bus['id'],timeout=7000)
    second.wait_for_function("q=>fleet.some(c=>c.id===q.id&&c.stamp>q.stamp+500)",arg=bus)
    assert second.evaluate('buses().length>0')
    second.close()
    b.close()
    assert not errors, errors
    print('Shared KSRTC service and ownership handover passed.')
