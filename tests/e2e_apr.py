"""Gerçek runtime.js + gerçek site; yalnızca Unity motoru sahte.
Amaç: APR-Web kararlarının canlı tarayıcıda uçtan uca doğrulanması."""
import os
from playwright.sync_api import sync_playwright
import json

MOCK = """
window.__log = [];
window.Module = {
  complaySetFrameLimit(f){ window.__limit = f; },
  complayPauseLoop(){}, complayResumeLoop(){}, complayLoopState(){ return {}; },
  setCanvasSize(w,h){ const c=document.getElementById('unity-canvas'); if(c){c.width=w;c.height=h;} },
};
window.__fakeUnity = function(canvas, cfg){
  window.__cfgOk = true;
  window.__cfgFrame = cfg.complayFrameLimit;
  window.__loop = cfg.postMainLoop;
  window.__tickN = 0;
  function tick(){
    window.__tickN++;
    if (window.__tickN % (window.__slowFactor || 1) === 0 && window.__loop) {
      try { window.__loop(); } catch(e){ window.__loopErr = e.message; }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  window.__log.push('fakeUnity OK');
  return Promise.resolve({ Module: window.Module });
};
"""

def cdn_handler(route):
    u = route.request.url
    if "loader" in u and u.endswith(".js"):
        route.fulfill(status=200, content_type="application/javascript",
                      body="window.createUnityInstance = window.__fakeUnity;")
    elif ".wasm" in u:
        route.fulfill(status=200, content_type="application/wasm", body=b"\x00asm\x01\x00\x00\x00")
    else:
        route.fulfill(status=200, content_type="application/octet-stream", body=b"DATA")

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto("http://127.0.0.1:8080/", wait_until="networkidle", timeout=30000)
    page.wait_for_timeout(1200)
    page.locator(".game-card", has_text="Difficult Game").first.click()
    page.wait_for_timeout(600)

    unity_html = page.request.get("http://127.0.0.1:8080/optimized/unity.html").text()
    patched = unity_html.replace(
        '<script defer src="runtime.js"></script>',
        '<script>' + MOCK + '</script>\n<script defer src="runtime.js"></script>',
    )
    ctx.route("**/optimized/unity.html*", lambda route: route.fulfill(status=200, content_type="text/html", body=patched))
    ctx.route(
        lambda url: any(h in url for h in ("cdn.jsdelivr.net", "githack.com", "githubusercontent", "gitcdn")),
        cdn_handler,
    )

    # Hata nedenini yakalamak için konsol dinleyicisi ekle
    console_logs = []
    page.on("console", lambda m: console_logs.append(m.text))
    page.locator(".play-now").first.click()
    page.wait_for_timeout(6000)
    print("KONSOL:", [c[:160] for c in console_logs if "complay game load" in c or "error" in c.lower()][:5])

    uf = next((f for f in page.frames if "unity.html" in (f.url or "")), None)
    st = uf.evaluate("() => window.__complayRuntime.getState()")
    print("BASLANGIC:", json.dumps({k: st[k] for k in ('ready','mode','profile','stage','totalFiles')}, ensure_ascii=False))
    print("log:", uf.evaluate("() => window.__log"))
    print("cfgFrame:", uf.evaluate("() => window.__cfgFrame"), "| loop:", uf.evaluate("() => !!window.__loop"))
    print("tickN:", uf.evaluate("() => window.__tickN"), "| loopErr:", uf.evaluate("() => window.__loopErr"))
    if st["ready"]:
        apr0 = uf.evaluate("() => window.__complayRuntime.aprStatus()")

        # === Kötü makine: motor 4x yavaş (~15 FPS) ===
        uf.evaluate("() => { window.__slowFactor = 4; }")
        print("\nMotor 4x yavaşlatıldı. 32 sn bekleniyor...")
        page.wait_for_timeout(32000)
        st2 = uf.evaluate("() => window.__complayRuntime.getState()")
        apr2 = uf.evaluate("() => window.__complayRuntime.aprStatus()")
        print("KÖTÜ MSONRASI:", json.dumps({k: st2[k] for k in ('fps','aprLevel','aprScale')}, ensure_ascii=False))
        print("aprStatus:", json.dumps(apr2, ensure_ascii=False))
        print("engine limit:", uf.evaluate("() => window.__limit"))
        print("toast:", page.locator(".toast").all_text_contents())
        page.screenshot(path="/tmp/playcom-dialog-toast.png")
        print("playing-profile:", page.locator(".playing-profile").all_text_contents())

        # === İyileşme: motor normal (60 FPS) ===
        uf.evaluate("() => { window.__slowFactor = 1; }")
        print("\nMotor normale döndü. 42 sn bekleniyor...")
        page.wait_for_timeout(8000)
        apr3 = uf.evaluate("() => window.__complayRuntime.aprStatus()")
        print("İYİLEŞME SONRASI aprStatus:", json.dumps(apr3, ensure_ascii=False))
        print("engine limit:", uf.evaluate("() => window.__limit"))
        print("kaydedilen:", uf.evaluate("() => localStorage.getItem('complay-apr-level-v1')"))
    else:
        print("load-stage:", uf.evaluate("() => document.getElementById('load-stage').textContent"))
        print("load-note:", uf.evaluate("() => document.getElementById('load-note').textContent")[:150])

    print("\nJS hatalari:", errors[:4] or "YOK")
    page.screenshot(path="/tmp/playcom-e2e-final.png")
    browser.close()
