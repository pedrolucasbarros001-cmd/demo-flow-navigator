// node testes/navegador.cjs [pasta-para-fotos] — percorre o app num Chromium com toque e microfone falso
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert/strict");
const www = path.join(__dirname, "../www"), fotos = process.argv[2];
const tipos = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/json", ".png": "image/png" };
const srv = http.createServer((q, r) => {
  const f = path.join(www, q.url === "/" ? "index.html" : decodeURIComponent(q.url.split("?")[0]));
  fs.readFile(f, (e, d) => (e ? r.writeHead(404).end() : r.writeHead(200, { "content-type": tipos[path.extname(f)] }).end(d)));
});
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  const cx = await b.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, permissions: ["microphone"], acceptDownloads: true });
  const p = await cx.newPage();
  p.setDefaultTimeout(8000);
  const erros = [];
  p.on("pageerror", (e) => erros.push(e.message));
  p.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  let n = 0;
  const foto = async (nome) => fotos && p.screenshot({ path: path.join(fotos, `${String(++n).padStart(2, "0")}-${nome}.png`) });
  const est = (f, a) => p.evaluate(async ([f, a]) => { const { E } = await import("./js/estado.js"); return new Function("E", "a", "return " + f)(E, a); }, [f, a]);
  const aba = (t) => p.locator(`#abas [data-t=${t}]`).tap();
  const bt = (t) => p.getByRole("button", { name: t, exact: true }).last();
  const espera = async (f, a) => { for (let i = 0; i < 150; i++) { if (await est(f, a)) return; await p.waitForTimeout(100); } throw new Error("não aconteceu: " + f); };
  const passo = async (nome, f) => { try { await f(); console.log("ok  ", nome); } catch (e) { console.log("FALHA", nome, "\n   ", e.message.split("\n").slice(0, 6).join("\n    ")); process.exitCode = 1; await foto("falha"); await p.evaluate(() => document.querySelectorAll("dialog").forEach((d) => d.close())); } };

  await p.goto(url);
  await p.waitForSelector("body[data-pronto]");
  await p.waitForTimeout(300);
  await foto("arranjo");
  await passo("toca com som e para", async () => {
    await p.locator("#b-toca").tap();
    await espera("E.tocando && E.pos > 1");
    const pico = await p.evaluate(async () => { const { picos } = await import("./js/audio.js"); let m = 0; for (let i = 0; i < 40; i++) { m = Math.max(m, picos.m); await new Promise((r) => setTimeout(r, 25)); } return m; });
    assert.ok(pico > 0.05 && pico <= 1.01, "pico " + pico);
    await p.locator("#b-toca").tap();
    await espera("!E.tocando");
  });
  await passo("seleciona, duplica, corta e desfaz clipe", async () => {
    await p.locator("canvas").tap({ position: { x: 60, y: 28 + 60 * 3 + 30 } });
    await foto("clipe");
    await bt("Duplicar").tap();
    assert.equal(await est("E.p.trilhas[3].clipes.length"), 2);
    await p.locator("#b-desfaz").tap();
    assert.equal(await est("E.p.trilhas[3].clipes.length"), 1);
  });
  await passo("piano roll: cria e apaga nota", async () => {
    await p.locator("canvas").tap({ position: { x: 60, y: 28 + 60 * 3 + 30 } });
    await bt("Editar").tap();
    await p.waitForTimeout(300);
    await foto("notas");
    const q = await est("E.p.trilhas[3].clipes[0].notas.length");
    const c = p.locator("#painel canvas");
    await c.tap({ position: { x: 70, y: 330 } });
    assert.equal(await est("E.p.trilhas[3].clipes[0].notas.length"), q + 1);
    await p.waitForTimeout(400);
    await c.tap({ position: { x: 70, y: 330 } });
    assert.equal(await est("E.p.trilhas[3].clipes[0].notas.length"), q);
  });
  await passo("bateria: liga um passo", async () => {
    await aba("arranjo");
    await p.locator("#palco canvas").tap({ position: { x: 60, y: 58 } });
    await aba("editar");
    await p.waitForTimeout(200);
    await foto("bateria");
    const q = await est("E.p.trilhas[0].clipes[0].notas.length");
    await p.getByRole("button", { name: "Bumbo, passo 2", exact: true }).tap();
    assert.equal(await est("E.p.trilhas[0].clipes[0].notas.length"), q + 1);
  });
  await passo("caixas: gira botão e adiciona efeito", async () => {
    await aba("caixas");
    await foto("caixas-bateria");
    await p.locator("#rack-trilha").selectOption({ label: "Marimba" });
    await p.waitForTimeout(150);
    await foto("caixas");
    const k = await p.locator(".knob").first().boundingBox();
    await p.mouse.move(k.x + 30, k.y + 30); await p.mouse.down(); await p.mouse.move(k.x + 30, k.y - 30, { steps: 5 }); await p.mouse.up();
    assert.ok((await est("E.p.trilhas[3].inst.p.razao")) > 4.5);
    await bt("+ Efeito").tap();
    await p.waitForTimeout(250);
    await foto("efeitos");
    await p.locator("dialog button", { hasText: "Maré" }).tap();
    assert.equal(await est("E.p.trilhas[3].fx.length"), 2);
  });
  await passo("plugins: instala do catálogo, recusa ruim e o que trava", async () => {
    await bt("Plugins").tap();
    await p.locator("dialog .item", { hasText: "Sebo" }).waitFor();
    await foto("plugins");
    await p.locator("dialog .item", { hasText: "Sebo" }).getByRole("button").tap();
    await p.getByText("Passou no teste.").waitFor({ timeout: 15000 });
    await foto("plugin-teste");
    await bt("Instalar").tap();
    await p.getByRole("heading", { name: "Instalados" }).waitFor();
    for (const [cod, msg] of [
      ['/* caixa {"id":"trava","nome":"Trava","tipo":"efeito","params":[]} */ class Plugin{process(){while(true);}}', /travou/],
      ['/* caixa {"id":"rede","nome":"Rede","tipo":"efeito","params":[]} */ class Plugin{process(){fetch("/x")}}', /Não passou/],
      ['/* caixa {"id":"nan","nome":"Nan","tipo":"efeito","params":[]} */ class Plugin{process(L){L.fill(NaN)}}', /inválido/],
    ]) {
      await p.locator("#cola-plugin").fill(cod);
      await bt("Instalar o texto colado").click();
      await p.getByText(msg).waitFor({ timeout: 15000 });
      assert.ok(await p.locator("dialog").last().getByRole("button", { name: "Instalar", exact: true }).isDisabled());
      await p.locator("dialog").last().getByRole("button", { name: "Fechar" }).click();
    }
    await p.locator("dialog").last().getByRole("button", { name: "Fechar" }).click();
    await bt("+ Efeito").tap();
    await p.locator("dialog button", { hasText: "Sebo" }).tap();
    assert.equal(await est("E.p.trilhas[3].fx.at(-1).tipo"), "x:vinil");
    await p.locator("#b-toca").tap();
    await p.waitForTimeout(1200);
    await p.locator("#b-toca").tap();
    assert.equal(await p.locator(".erro").count(), 0);
  });
  await passo("cadeia: salva e aplica em outra trilha", async () => {
    await bt("Cadeias").tap();
    await bt("Salvar as caixas desta trilha").tap();
    await p.locator("#campo-texto").fill("Minha cadeia");
    await bt("Salvar").tap();
    await p.locator("dialog .item", { hasText: "Minha cadeia" }).waitFor();
    await p.locator("dialog").last().getByRole("button", { name: "Fechar" }).tap();
    await p.locator("#rack-trilha").selectOption({ label: "Baixo" });
    await bt("Cadeias").tap();
    await bt("Usar").tap();
    assert.equal(await est("E.p.trilhas[1].fx.length"), 3);
    await p.locator("#b-desfaz").tap();
  });
  await passo("mesa", async () => {
    await aba("mesa");
    await p.waitForTimeout(150);
    await foto("mesa");
    const f = await p.locator(".fader").nth(1).boundingBox();
    await p.mouse.move(f.x + 30, f.y + 60); await p.mouse.down(); await p.mouse.move(f.x + 30, f.y + 140, { steps: 5 }); await p.mouse.up();
    assert.ok((await est("E.p.trilhas[0].vol")) < 0.7);
  });
  await passo("grava notas tocadas no teclado", async () => {
    await aba("arranjo");
    await p.locator("#mais-trilha").tap();
    await p.waitForTimeout(250);
    await foto("nova-trilha");
    await p.locator("dialog button", { hasText: "Barbante" }).tap();
    await aba("tocar");
    await p.waitForTimeout(200);
    await foto("teclado");
    await p.evaluate(async () => { (await import("./js/audio.js")).ajustes.contagem = false; });
    await p.locator("#b-inicio").tap();
    await p.locator("#b-grava").tap();
    await espera("E.tocando && E.pos > 0.3");
    const k = await p.locator(".teclado .b").nth(2).boundingBox();
    for (let i = 0; i < 3; i++) { await p.mouse.move(k.x + 20, k.y + k.height - 30); await p.mouse.down(); await p.waitForTimeout(180); await p.mouse.up(); await p.waitForTimeout(120); }
    await p.locator("#b-toca").tap();
    await espera("E.p.trilhas.at(-1).clipes.length === 1");
    assert.equal(await est("E.p.trilhas.at(-1).clipes[0].notas.length"), 3);
  });
  await passo("grava o microfone numa trilha de áudio", async () => {
    await aba("arranjo");
    await p.locator(".cab", { hasText: "Voz" }).tap({ position: { x: 30, y: 12 } });
    await p.locator("#b-inicio").tap();
    await p.locator("#b-grava").tap();
    await espera("E.gravando === 'audio' && E.pos > 3");
    await foto("gravando");
    await p.locator("#b-toca").tap();
    await espera("E.p.trilhas[4].clipes.length === 1");
    const r = await est("(()=>{const c=E.p.trilhas[4].clipes[0],s=E.samples.get(c.sample);return {dur:c.dur,pico:s.canais[0].reduce((a,b)=>Math.max(a,Math.abs(b)),0)}})()");
    assert.ok(r.dur > 2 && r.pico > 0.01, JSON.stringify(r));
    await aba("editar");
    await p.waitForTimeout(250);
    await foto("audio");
    await p.locator("input[type=range]").nth(3).evaluate((e) => { e.value = 5; e.dispatchEvent(new Event("input")); e.dispatchEvent(new Event("change")); });
    await espera("!!E.p.trilhas[4].clipes[0].render");
  });
  await passo("automação", async () => {
    await bt("Automação").tap();
    await p.locator("#painel canvas").tap({ position: { x: 40, y: 200 } });
    await p.waitForTimeout(400);
    await p.locator("#painel canvas").tap({ position: { x: 200, y: 60 } });
    assert.equal(await est("E.p.trilhas[4].autos[0].pts.length"), 2);
    await foto("automacao");
    await bt("Automação").tap();
  });
  for (const [nome, ext, min] of [["Música em WAV", "wav", 1e6], ["Notas em MIDI", "mid", 200], ["Projeto completo (.caixote)", "caixote", 5000]])
    await passo("exporta " + ext, async () => {
      // força o caminho de download comum, sem a folha de compartilhar
      await p.evaluate(() => (navigator.canShare = undefined));
      await p.locator("#b-menu").tap();
      await p.locator("dialog button", { hasText: "Exportar" }).first().tap();
      await p.waitForTimeout(200);
      if (ext === "wav") await foto("exportar");
      const [d] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), bt(nome).tap()]);
      const f = await d.path();
      assert.ok(d.suggestedFilename().endsWith("." + ext));
      assert.ok(fs.statSync(f).size > min, "tamanho " + fs.statSync(f).size);
      if (fotos) fs.copyFileSync(f, path.join(fotos, "saida." + ext));
      await p.locator("dialog").last().getByRole("button", { name: "Fechar" }).tap();
    });
  await passo("recarregar mantém projeto, gravação e plugin", async () => {
    await p.waitForTimeout(1000);
    const antes = await est("JSON.stringify(E.p.trilhas.map(t=>[t.nome,t.clipes.length,t.fx.length]))");
    await p.reload();
    await p.waitForSelector("body[data-pronto]");
    assert.equal(await est("JSON.stringify(E.p.trilhas.map(t=>[t.nome,t.clipes.length,t.fx.length]))"), antes);
    assert.ok(await est("E.samples.size > 0"));
    await p.locator("#b-toca").tap();
    await espera("E.tocando && E.pos > 0.5");
    await p.locator("#b-toca").tap();
  });
  await passo("nada passa da largura, em pé e deitado", async () => {
    for (const [w, h] of [[360, 640], [780, 360], [1100, 760]]) {
      await p.setViewportSize({ width: w, height: h });
      for (const t of ["arranjo", "editar", "tocar", "caixas", "mesa"]) {
        await aba(t);
        await p.waitForTimeout(80);
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${t} em ${w}`);
        if (w !== 360 && (t === "editar" || t === "mesa")) await foto(`${w}-${t}`);
      }
    }
  });
  await passo("sem erros no console", () => assert.deepEqual(erros, []));
  await b.close();
  srv.close();
})();
