// node testes/grafico.cjs [pasta-para-fotos] — Afina: painel e modo gráfico, com uma voz sintética desafinada
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert/strict");
const w = path.join(__dirname, "../www"), fotos = process.argv[2];
const T = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const s = http.createServer((q, r) => fs.readFile(path.join(w, q.url === "/" ? "index.html" : q.url), (e, d) => (e ? r.writeHead(404).end() : r.writeHead(200, { "content-type": T[path.extname(q.url)] || "text/html" }).end(d))));
(async () => {
  await new Promise((r) => s.listen(0, r));
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 430, height: 800 }, hasTouch: true, isMobile: true });
  p.setDefaultTimeout(8000);
  const erros = [];
  p.on("pageerror", (e) => erros.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/404/.test(m.text()) && erros.push(m.text()));
  const foto = (n) => fotos && p.screenshot({ path: path.join(fotos, n + ".png") });
  const est = (c) => p.evaluate(`import("./js/estado.js").then(({E})=>(${c}))`);
  const ate = async (c, q = 40) => { for (let i = 0; i < q; i++) { if (await est(c)) return; await p.waitForTimeout(250); } throw new Error("não chegou: " + c); };
  await p.goto("http://localhost:" + s.address().port);
  await p.waitForSelector("body[data-pronto]");
  // quatro notas desafinadas, com vibrato e pausas
  await p.evaluate(async () => {
    const m = await import("./js/estado.js"), sr = 44100, x = new Float32Array(sr * 4);
    let f = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / sr, k = Math.floor(t), n = [57.35, 59.7, 61.3, 63.65][k] + 0.2 * Math.sin(t * 33), h = 440 * 2 ** ((n - 69) / 12), e = Math.min(1, (t - k) / 0.05, Math.max(0, 0.85 - (t - k)) / 0.05);
      f += h / sr;
      for (let q = 1; q < 14; q++) x[i] += (0.16 * e * Math.sin(6.28318 * q * f)) / q;
    }
    const id = await m.guardaSample([x], sr, "Teste"), t = m.E.p.trilhas.find((t) => t.tipo === "audio");
    m.E.p.laco.on = false;
    m.E.p.tom = 9; m.E.p.escala = 0;
    t.clipes.push({ id: "voz1", ini: 0, dur: (4 * m.E.p.bpm) / 60, sample: id, corte: 0, ganho: 1, fadeE: 0, fadeS: 0 });
    m.E.tr = t.id; m.E.clipe = "voz1"; m.mudou(); m.avisa("selecao");
  });
  await p.locator("#abas [data-t=tocar]").tap();
  await p.getByRole("button", { name: "Pôr autotune nesta voz" }).tap();
  assert.equal(await est("E.p.trilhas[4].fx[0].tipo"), "afina");
  await p.getByLabel("Escala", { exact: true }).selectOption({ label: "Menor" });
  await p.getByLabel("Tom", { exact: true }).selectOption({ label: "Lá" });
  assert.equal(await est("E.p.trilhas[4].fx[0].p.notas"), 0b101010110101);
  await p.locator("#b-toca").tap();
  await p.waitForTimeout(2300);
  assert.match(await p.locator(".lido b").textContent(), /^(Lá|Si|Dó|Ré)/);
  assert.equal(await p.locator(".teclas .on").count(), 1);
  await foto("painel");
  await p.locator("#b-toca").tap();
  await p.locator(".teclas button").first().tap();
  assert.equal(await est("E.p.trilhas[4].fx[0].p.escala"), 5);
  await p.getByRole("button", { name: "Desligar" }).first().tap(); // desliga o ao vivo para medir só o gráfico
  await p.getByRole("button", { name: "Afinar nota por nota" }).tap();
  await ate("E.p.trilhas[4].clipes[0].afina?.notas.length");
  const de = await est("E.p.trilhas[4].clipes[0].afina.notas.map(n=>+n.de.toFixed(2))");
  assert.equal(de.length, 4, JSON.stringify(de));
  [57.35, 59.7, 61.3, 63.65].forEach((n, i) => assert.ok(Math.abs(de[i] - n) < 0.15, JSON.stringify(de)));
  await foto("grafico-antes");
  await p.getByRole("button", { name: "Afinar tudo" }).tap();
  await ate("E.p.trilhas[4].clipes[0].render && E.samples.has(E.p.trilhas[4].clipes[0].render)");
  await p.getByText("Pronto. Toque em").waitFor();
  const le = () => p.evaluate(async () => { const { E } = await import("./js/estado.js"), a = await import("./js/afina.js"); return a.separa(await a.analisa(E.samples.get(E.p.trilhas[4].clipes[0].render))).map((n) => +n.de.toFixed(2)); });
  let r = await le();
  [57, 59, 61, 64].forEach((n, i) => assert.ok(Math.abs(r[i] - n) < 0.12 || (i === 1 && Math.abs(r[i] - 59) < 0.12), JSON.stringify(r)));
  // arrasta a primeira nota dois semitons para cima
  const c = await p.locator("#painel canvas").boundingBox();
  const cx = c.x + 44 + 30;
  const cy = c.y + 6 + (await p.evaluate(() => {
    const k = document.querySelector("#painel canvas"), d = k.width / k.clientWidth, q = k.getContext("2d").getImageData(74 * d, 0, 1, k.height).data;
    for (let y = 0; y < k.height; y++) if (q[y * 4] > 150 && q[y * 4 + 2] < 110) return y / d;
  }));
  await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx, cy - 20); await p.mouse.move(cx, cy - 44, { steps: 4 }); await p.mouse.up();
  await ate("E.p.trilhas[4].clipes[0].afina.notas[0].para === 59");
  await p.waitForTimeout(300);
  await p.getByText("Pronto. Toque em").waitFor();
  r = await le();
  assert.ok(Math.abs(r[0] - 59) < 0.12, JSON.stringify(r));
  await foto("grafico-depois");
  await p.locator("#b-desfaz").tap();
  await ate("E.p.trilhas[4].clipes[0].afina.notas[0].para === 57 && E.samples.has(E.p.trilhas[4].clipes[0].render)");
  await p.setViewportSize({ width: 360, height: 640 });
  await p.locator("#abas [data-t=caixas]").tap();
  assert.ok(await p.evaluate(() => document.querySelector(".afina").scrollWidth <= document.querySelector(".afina").clientWidth + 1));
  await foto("painel-360");
  // microfone recusado dentro da página do Claude: janela com saída, não um aviso solto
  await p.evaluate(() => { window.claude = { use: async () => null }; navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("x", "NotAllowedError"); }; });
  await p.locator("#b-grava").tap();
  await p.getByRole("button", { name: "Escolher uma gravação" }).waitFor();
  await foto("sem-mic");
  assert.deepEqual(erros.filter((e) => !/Microfone bloqueado|semMic/.test(e)), []);
  console.log("ok   Afina: painel, gráfico, arrastar, desfazer, sem microfone");
  await b.close(); s.close();
})().catch((e) => (console.log("FALHA", e.message), process.exit(1)));
