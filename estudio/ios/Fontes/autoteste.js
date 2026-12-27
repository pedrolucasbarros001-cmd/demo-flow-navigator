// Só em builds de depuração, com --autoteste: confere o essencial dentro do WebKit do iOS.
const r = { ua: navigator.userAgent, seguro: isSecureContext };
const espera = (ms) => new Promise((k) => setTimeout(k, ms));
try {
  for (let i = 0; i < 100 && !document.body.dataset.pronto; i++) await espera(100);
  r.pronto = document.body.dataset.pronto === "1";
  const base = "caixote://app/js/";
  const { E, defs } = await import(base + "estado.js");
  const audio = await import(base + "audio.js");
  const plugins = await import(base + "plugins.js");
  const estado = await import(base + "estado.js");
  r.banco = estado.persistente;
  const t = await (await fetch("caixote://app/catalogo/vinil.js")).text();
  const pl = plugins.analisa(t);
  r.teste = await plugins.testa(pl);
  await plugins.instala(pl);
  r.plugin = defs.has("x:vinil");
  let p = performance.now();
  const w = await audio.renderiza({ de: 0, ate: 16, cauda: 1 });
  r.renderMs = Math.round(performance.now() - p);
  r.renderPico = w.canais[0].reduce((a, b) => Math.max(a, Math.abs(b)), 0);
  await Promise.race([audio.toca(), espera(6000)]);
  let pico = 0;
  for (let i = 0; i < 60; i++) (pico = Math.max(pico, audio.picos.m)), await espera(50);
  r.ctx = audio.ctx?.state;
  r.pos = E.pos;
  r.picoAoVivo = pico;
  await audio.para();
  r.midia = !!navigator.mediaDevices?.getUserMedia;
  r.ok = r.pronto && r.plugin && r.renderPico > 0.05 && r.pos > 1 && pico > 0.05 && r.midia;
} catch (e) {
  r.ok = false;
  r.erro = String((e && e.stack) || e);
}
return JSON.stringify(r);
