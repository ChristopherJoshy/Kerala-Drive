"""Check encoded Malayalam speech and mixer playback in an isolated Chrome page.

Run from the repository root after installing frontend dependencies.
"""
from playwright.sync_api import sync_playwright
import subprocess
import json


def main():
    # A tiny transient Vite server transforms the real source modules. The
    # test page skips GPU and multiplayer startup and needs no public port.
    script = """
      import { createServer } from 'vite'
      const server=await createServer({logLevel:'silent',server:{host:'127.0.0.1',port:0}})
      await server.listen()
      console.log(server.resolvedUrls.local[0])
      process.stdin.resume()
      process.stdin.on('end',async()=>{await server.close(); process.exit()})
    """
    with subprocess.Popen(['node', '--input-type=module', '-e', script], cwd='frontend',
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as vite:
        try:
            url = vite.stdout.readline().strip()
            assert url.startswith("http://127.0.0.1:")
            with sync_playwright() as pw:
                browser = pw.chromium.launch(channel='chrome', headless=True)
                for mobile in (False, True):
                    page = browser.new_page(viewport=dict(width=844 if mobile else 1280,
                                                          height=390 if mobile else 720),
                                            has_touch=mobile, is_mobile=mobile)
                    page.route('**/voice-check.html', lambda r: r.fulfill(content_type='text/html',
                        body='<meta name="viewport" content="width=device-width"><main id="hud"></main>'))
                    page.goto(url+'voice-check.html')
                    result = page.evaluate("""async mobile=>{
                       const {Chatter}=await import('/src/chatter.ts')
                       const {AudioMix}=await import('/src/audioMix.ts')
                       const {default:times}=await import('/src/dialogueTimes.json')
                       await import('/src/style.css')
                       await import('/src/audioMixer.css')
                       const a=new AudioContext(),mix=new AudioMix(),chatter=new Chatter()
                       await a.resume()
                       mix.connect(a)
                       const bus=mix.bus('chatter'),meter=a.createAnalyser()
                       meter.fftSize=2048
                       chatter.connect(a,bus);bus.connect(meter)
                       const speaker=mobile?33:6
                       let fetched=0
                       const request=window.fetch
                       window.fetch=(...args)=>{fetched++;return request(...args)}
                       const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
                       const out=new Float32Array(2048)
                       async function listen(t){
                        chatter.hear(t,{distance:3,seed:speaker},true,0,'rain')
                        let peak=0
                        for(let k=0;k<70;k++){
                         await wait(25);meter.getFloatTimeDomainData(out)
                         peak=Math.max(peak,...out)
                         if(peak>.05)break
                        }
                        return peak
                       }
                       const peak=await listen(10)
                       const caption=document.querySelector('#npcCaption')
                       const text=caption.innerText
                       chatter.stop()
                       await wait(125)
                       meter.getFloatTimeDomainData(out)
                       if(Math.max(...out)>.001)throw Error('Speech did not stop')
                       const repeated=await listen(50)
                       chatter.active=false
                       chatter.hear(100,{distance:3,seed:9},true,0,'horn')
                       const mutedCaption=!caption.hidden && caption.innerText!==text
                       chatter.captions=false
                       const hidden=caption.hidden
                       chatter.stop()
                       let samples=0,min=1,max=0,bytes=0
                       if(!mobile)for(let i=0;i<times.ms.length;i++){
                        const r=await request('/dialogue/'+i+'.mp3')
                        const bank=await a.decodeAudioData(await r.arrayBuffer())
                        const pcm=bank.getChannelData(0)
                        const marks=times.ms[i]
                        bytes=Math.max(bytes,pcm.byteLength)
                        if(Math.abs(bank.duration-marks.at(-1)*.001)>.085)throw Error('Bad bank '+i)
                        for(let j=1;j<marks.length;j++){
                         const from=Math.round(marks[j-1]*a.sampleRate*.001),to=Math.round(marks[j]*a.sampleRate*.001)
                         let sum=0
                         for(let k=from;k<Math.min(to,pcm.length);k++)sum+=pcm[k]**2
                         const rms=Math.sqrt(sum/(to-from))
                         min=Math.min(min,rms);max=Math.max(max,rms);samples++
                        }
                       }
                       await a.close()
                       return {mobile,peak,repeated,text,fetched,mutedCaption,hidden,samples,min,max,bytes}
                    }""", mobile)
                    print(json.dumps(result, ensure_ascii=False), flush=True)
                    assert result['fetched'] == 1 and result['peak'] > .05 and result['repeated'] > .05
                    assert result['mutedCaption'] and result['hidden'] and '\n' in result['text']
                    if not mobile:
                        assert result['samples'] == 684 and result['min'] > .01
                    page.close()
                browser.close()
        finally:
            vite.stdin.close()
            vite.wait(timeout=10)


if __name__ == '__main__':
    main()
