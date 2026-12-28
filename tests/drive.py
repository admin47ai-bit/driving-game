# Scripted drive in headless Chrome. Needs: pip install playwright; run serve.py first.
from playwright.sync_api import sync_playwright
STATE = """()=>{const c=game.car,t=c.body.translation(),q=c.body.rotation();
 return {t:+game.time.toFixed(1),kmh:+(c.speed*3.6).toFixed(1),gear:c.gear,x:+t.x.toFixed(1),y:+t.y.toFixed(2),z:+t.z.toFixed(1),
 yaw:+Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.y*q.y+q.x*q.x)).toFixed(2),upY:+(1-2*(q.x*q.x+q.z*q.z)).toFixed(3),
 pitch:+(2*(q.y*q.z-q.w*q.x)).toFixed(3),roll:+(2*(q.x*q.y+q.w*q.z)).toFixed(3)}}"""
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
    g = b.new_page(viewport={"width":960,"height":540}); errors = []
    g.on("console", lambda m: m.type in ("error","warning") and errors.append(m.type+": "+m.text))
    g.on("pageerror", lambda e: errors.append(str(e)))
    g.goto("http://localhost:8000"); g.wait_for_function("window.game && game.time>1", timeout=60000)
    def run(label, keys, secs):
        for k in keys: g.keyboard.down(k)
        end = g.evaluate("game.time") + secs
        g.wait_for_function(f"game.time>={end}", timeout=200000)
        s = g.evaluate(STATE); print(label, s)
        for k in keys: g.keyboard.up(k)
        return s
    def shot(n): g.screenshot(path=f"/tmp/{n}.png")
    run("rest", [], 1)
    run("launch 1s", ["w"], 1); run("accel", ["w"], 9); shot("chase")
    run("brake", ["s"], 1); run("brake to stop", ["s"], 2.5)
    run("reverse", ["s"], 3); run("stop", ["w"], 1.5)
    run("forward", ["w"], 4); run("turn left", ["w","a"], 2); shot("turn"); run("turn right", ["w","d"], 4)
    run("handbrake turn", ["a","Space"], 2)
    g.keyboard.press("r"); run("reset", [], 1.5)
    g.keyboard.press("c"); run("cockpit drive", ["w"], 6); shot("cockpit")
    g.evaluate("game.FEATURES.airDrag=false; game.FEATURES.engineAndGears=false"); run("toggles off", ["w"], 2)
    g.evaluate("""()=>{Object.assign(game.FEATURES,{airDrag:true,engineAndGears:true,cockpitCamera:false});game.car.reset();
      const b=Array.from({length:17},()=>({value:0}));b[7]={value:1};
      navigator.getGamepads=()=>[{mapping:'standard',axes:[-0.6,0],buttons:b}]}""")
    run("fake gamepad", [], 4)
    print("draw calls", g.evaluate("game.renderer.info.render.calls"), "errors/warnings:", errors)
    b.close()
