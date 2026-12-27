"""Percorre o app no WebKit (a família do Safari do iPhone) e mede o som que sai de verdade.
Uso: python3 testes/webkit.py [consulta]   Precisa de: webkit2gtk-driver xvfb pulseaudio (apt)"""
import array, base64, http.server, json, os, subprocess, sys, threading, time, urllib.request, functools
www = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "www")
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".woff2": "font/woff2"}
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(H, directory=www))
threading.Thread(target=srv.serve_forever, daemon=True).start()
env = {**os.environ, "DISPLAY": ":97", "WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS": "1", "PULSE_SERVER": "unix:/tmp/caixote-pulse", "LIBGL_ALWAYS_SOFTWARE": "1", "no_proxy": "*"}
for k in ("http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"): env.pop(k, None)
nada = dict(stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
ps = [subprocess.Popen(["Xvfb", ":97", "-screen", "0", "1000x900x24"], **nada),
      subprocess.Popen(["pulseaudio", "-n", "--exit-idle-time=-1", "--disable-shm=1", "-L", "module-null-sink sink_name=saida", "-L", "module-native-protocol-unix socket=/tmp/caixote-pulse auth-anonymous=1"], env=env, **nada)]
time.sleep(1.5)
ps.append(subprocess.Popen(["WebKitWebDriver", "--port=4477"], env=env, **nada))
time.sleep(1)
op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def wd(m, c, d=None):
    r = urllib.request.Request("http://127.0.0.1:4477" + c, method=m, data=None if d is None else json.dumps(d).encode(), headers={"content-type": "application/json"})
    try: return json.load(op.open(r, timeout=40))["value"]
    except urllib.error.HTTPError as e: raise RuntimeError(e.read().decode()[:600])
falhas = 0
try:
    s = wd("POST", "/session", {"capabilities": {"alwaysMatch": {"webkitgtk:browserOptions": {"binary": "/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser", "args": ["--automation"]}}}})
    S = "/session/" + s["sessionId"]
    print("=== ", sys.argv[1:] or "motor direto")
    js = lambda c: wd("POST", S + "/execute/async", {"script": "const fim=arguments[arguments.length-1];(async()=>{" + c + "})().then(fim,e=>fim('ERRO '+(e.stack||e)))", "args": []})
    def toca(sel, espera=.4):
        el = list(wd("POST", S + "/element", {"using": "css selector", "value": sel}).values())[0]
        wd("POST", f"{S}/element/{el}/click", {}); time.sleep(espera)
    def som(seg=1.5):
        p = subprocess.Popen(["parec", "-d", "saida.monitor", "--format=s16le", "--channels=1", "--rate=44100"], env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        time.sleep(seg); p.terminate(); a = array.array("h", p.stdout.read()[: 88200 * 20 // 2 * 2])
        return max(map(abs, a), default=0) / 32768
    def passo(nome, ok, info=""):
        global falhas
        falhas += not ok; print("ok   " if ok else "FALHA", nome, info, flush=True)
    wd("POST", S + "/url", {"url": f"http://127.0.0.1:{srv.server_port}/" + (sys.argv[1] if len(sys.argv) > 1 else "")})
    for _ in range(40):
        if js("return document.body.dataset.pronto") == "1": break
        time.sleep(.2)
    passo("abre", js("return document.body.dataset.pronto") == "1", js("return navigator.userAgent.slice(-40)"))
    # O aviso já apareceu esticado na tela inteira no iPhone: mede sozinho, repetido e sobre uma janela.
    r = js("""const u=await import('./js/ui.js'),c=document.getElementById('avisos'),d=(ms)=>new Promise(r=>setTimeout(r,ms)),o=[];
const m=(q)=>o.push([q,Math.round(c.getBoundingClientRect().height),...[...c.children].map(x=>Math.round(x.getBoundingClientRect().height))]);
u.avisar('Um aviso');await d(100);m('um');u.avisar('Dois');u.avisar('Três avisos');await d(100);m('tres');const f=u.folha('Janela');u.avisar('Por cima');await d(100);m('janela');f.close();c.replaceChildren();return o""")
    passo("aviso fica pequeno", isinstance(r, list) and all(max(x[2:]) < 90 and x[1] < 260 for x in r), json.dumps(r))
    toca("#b-toca", 1.5)
    est = "const {E}=await import('./js/estado.js'),a=await import('./js/audio.js');return {toca:E.tocando,pos:E.pos,ctx:a.ctx&&a.ctx.state,modo:a.modo,aviso:document.getElementById('avisos').textContent}"
    e = js(est); passo("Tocar anda", isinstance(e, dict) and e["toca"] and e["pos"] > .5, json.dumps(e, ensure_ascii=False))
    v = som(); passo("Tocar faz som na saída", v > .03, f"pico {v:.3f}")
    toca("#b-toca", 1); v = som(.8); passo("Parar silencia", v < .02, f"pico {v:.3f}")
    toca("#abas [data-t=tocar]"); el = "document.querySelector('.pads button')"
    js(f"const b={el},r=b.getBoundingClientRect();for(let i=0;i<6;i++){{const o={{bubbles:true,cancelable:true,pointerId:1,clientX:r.x+20,clientY:r.y+20}};b.setPointerCapture=b.parentNode.setPointerCapture=()=>{{}};setTimeout(()=>b.dispatchEvent(new PointerEvent('pointerdown',o)),i*350);setTimeout(()=>b.dispatchEvent(new PointerEvent('pointerup',o)),i*350+120)}}")
    v = som(); passo("Pads soam", v > .03, f"pico {v:.3f}")
    r = js("const p=await import('./js/plugins.js');const pl=p.analisa(await (await fetch('catalogo/sanfona.js')).text());const t=await p.testa(pl);await p.instala(pl);return t")
    passo("plugin testado e instalado", isinstance(r, dict), json.dumps(r, ensure_ascii=False)[:300])
    r = js("""const {E,mudou}=await import('./js/estado.js'),a=await import('./js/audio.js');const t=E.p.trilhas[2];t.inst={...t.inst,tipo:'x:sanfona',p:{}};for(const q of E.p.trilhas)q.solo=q===t;mudou();return 1""")
    toca("#b-toca", 1.2); v = som(); passo("plugin instalado soa", v > .01, f"pico {v:.3f}"); toca("#b-toca")
    r = js("const a=await import('./js/audio.js');const t=performance.now();const r=await a.renderiza({ate:8,cauda:.5});let p=0;for(const x of r.canais[0])p=Math.max(p,Math.abs(x));return {p,ms:Math.round(performance.now()-t),n:r.canais[0].length}")
    passo("exportação tem som", isinstance(r, dict) and r["p"] > .01, json.dumps(r, ensure_ascii=False)[:300])
    r = js("""const {E,mudou,guardaSample,mod}=await import('./js/estado.js');const sr=44100,x=new Float32Array(sr*6);for(let i=0;i<x.length;i++)for(let q=1;q<10;q++)x[i]+=.15*Math.sin(6.28318*q*227*i/sr)/q;
const id=await guardaSample([x],sr,'v'),t=E.p.trilhas[4];t.clipes=[{id:'v',ini:0,dur:8,sample:id,corte:0,ganho:1,fadeE:0,fadeS:0}];t.fx=[mod('afina')];for(const q of E.p.trilhas)q.solo=q===t;mudou();return 1""")
    toca("#b-inicio"); toca("#b-toca", 1.2); v = som(1)
    r = js(f"const a=await import('./js/audio.js'),{{E}}=await import('./js/estado.js');return a.picos.vis[E.p.trilhas[4].fx[0].id]")
    passo("Afina corrige ao vivo", v > .03 and isinstance(r, list) and abs(r[0] - 57.54) < .1 and abs(r[1] - 58) < .1, f"pico {v:.3f} {r}"); toca("#b-toca")
    if os.environ.get("FOTO"): open(os.environ["FOTO"], "wb").write(base64.b64decode(wd("GET", S + "/screenshot")))
    wd("DELETE", S)
finally:
    for p in reversed(ps): p.terminate()
sys.exit(bool(falhas))
