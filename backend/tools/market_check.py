"""Two separate Chrome profiles, using a disposable local Go journal."""
import sys
from playwright.sync_api import sync_playwright

origin = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8082"
errors = []


def enter(browser, driver):
    p = browser.new_page(viewport={"width": 1000, "height": 620})
    p.set_default_timeout(25000)
    p.on("pageerror", lambda e: errors.append(str(e)[:200]))
    p.add_init_script(f"document.cookie='kerala_driver={driver}; Path=/';" + """
      localStorage.graphics='Fast'; localStorage.mic='muted'
      window.WebSocket=class extends WebSocket{
        constructor(...args){super(...args);window.conn=this
          this.addEventListener('message',e=>{
            if(typeof e.data==='string'){
              const m=JSON.parse(e.data)
              if(m.profile) window.account=m.profile
              if(m.message) window.note=m.message
            }
          })
        }
        send(data){const m=JSON.parse(data); if(m.type==='move')window.pose=m; super.send(data)}
      }""")
    p.goto(origin + "/?renderer=webgl", wait_until="domcontentloaded")
    ready(p)
    p.locator("#menu").click()
    p.locator("#jobmap").click()
    p.locator("#meetMap").click()
    p.locator("#travel").click()
    ready(p)
    return p


def ready(p):
    p.locator("#loading:visible, #transferStatus:visible").wait_for(state="hidden", timeout=85000)
    p.wait_for_function("!!window.account && !!window.pose")
    p.wait_for_timeout(700)


def meet(p):
    p.locator("#work").click()
    p.locator("#opportunities button", has_text="Car meet").click()
    p.wait_for_function("document.querySelectorAll('#lineup article').length===2")
    p.locator("#meetTrade").click()


def trade(a, b, item, price):
    meet(a)
    a.locator("#product").select_option(item)
    a.locator("#ask").fill(str(price))
    a.locator("#exchange button").click()
    b.wait_for_function("!!account.offer")
    meet(b)
    b.locator("#pendingSale button", has_text="Accept").click()
    b.wait_for_function("!account.offer")
    a.wait_for_timeout(400)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    a, b = enter(browser, "Seller"), enter(browser, "Buyer")
    try:
        meet(a)
        a.locator("#goods button", has_text="Buy").click()
        a.wait_for_function("account.market.stock[2]===1")
        trade(a, b, "coir", 80)
        assert a.evaluate("account.balance") == 3485 and b.evaluate("account.balance") == 3420
        print("Coir trade and two-car meet passed", flush=True)
        a.locator("#work").click()
        a.locator("#opportunities button", has_text="Puzha Mini").click()
        a.wait_for_function("pose.model==='mini'")
        # Inject a deterministic impact report, then use normal UI for the
        # sale and repairs. Actual mesh deformation is tested in Node.
        a.evaluate("""conn.send(JSON.stringify({type:'life',action:'dent',model:'mini',
                    revision:account.market.revision,damage:[145,41,0,0]}))""")
        a.wait_for_function("account.market.dents?.mini?.[0]===145")
        a.locator("#menu").click()
        a.locator("#tab1").click()
        a.locator('[data-car="sundown"]').click()
        a.wait_for_function("pose.model==='sundown'")
        a.wait_for_timeout(5100)
        trade(a, b, "mini", 600)
        assert a.evaluate("!account.owned.includes('mini')")
        assert b.evaluate("account.owned.includes('mini') && account.market.dents.mini[0]===145")
        b.locator("#work").click()
        b.locator("#opportunities button", has_text="Puzha Mini").click()
        b.wait_for_function("pose.model==='mini'")
        b.locator("#work").click()
        b.locator("#opportunities button", has_text="Motor shop").click()
        b.wait_for_function("account.balance===2700 && !account.market.dents?.mini")
        b.reload(wait_until="domcontentloaded")
        ready(b)
        assert b.evaluate("account.balance===2700 && account.vehicle==='mini' && !account.market.dents?.mini && account.market.stock[2]===1")
        assert not errors, errors
        print("Damaged car trade, ownership, repair, inventory and reconnect passed", flush=True)
    except Exception:
        for p in (a, b):
            print(p.evaluate("()=>[window.note, account.balance,account.vehicle,account.market,pose.model,document.querySelector('#content').innerText.slice(0,200)]"))
        print(errors)
        raise
    finally:
        browser.close()
