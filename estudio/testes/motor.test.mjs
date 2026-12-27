// node --test estudio/testes/   — roda o motor real fora do navegador
import test from "node:test";
import assert from "node:assert/strict";
globalThis.sampleRate = 48000;
let Motor;
globalThis.AudioWorkletProcessor = class {
  constructor() {
    this.port = { msgs: [], postMessage: (m) => this.port.msgs.push(m) };
  }
};
globalThis.registerProcessor = (_, C) => (Motor = C);
await import("../www/caixas.js");
await import("../www/motor.js");

const projeto = (trilhas, extra) => ({
  bpm: 120, swing: 0, laco: { on: false, ini: 0, fim: 4 }, mestre: { vol: 0.8, fx: [] }, trilhas, ...extra,
});
const trilha = (x) => ({ id: "a", tipo: "notas", vol: 0.8, pan: 0, fx: [], clipes: [], autos: [], ...x });
const mod = (tipo, p = {}, dados) => ({ id: "m-" + tipo, tipo, p, dados });
function renderiza(m, seg, ent) {
  const n = Math.round((seg * 48000) / 128) * 128;
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i += 128)
    m.process([ent ? [ent.subarray(i, i + 128)] : []], [[L.subarray(i, i + 128), R.subarray(i, i + 128)]]);
  return [L, R];
}
const pico = (x) => x.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
const primeiro = (x, lim = 0.001) => x.findIndex((v) => Math.abs(v) > lim);
const nota = (t, n = 60, d = 0.5, v = 0.8) => ({ t, n, d, v });
const semErro = (m) => assert.deepEqual(m.port.msgs.filter((x) => x.t === "erro"), []);

for (const [id, def] of CX.defs) {
  test(`${def.tipo} ${id}: soa e aguenta parâmetros nos extremos`, () => {
    for (const x of [null, 0, 1]) {
      const p = {};
      if (x !== null) for (const q of def.params) p[q.id] = CX.valor(q, x);
      const ruido = Float32Array.from({ length: 96000 }, (_, i) => Math.sin(i * 0.06) * 0.5);
      const dados = def.sample ? { sample: "s" } : undefined;
      const inst = def.tipo === "instrumento" ? mod(id, p, dados) : mod("serra");
      const t = trilha({ inst, fx: def.tipo === "efeito" ? [mod(id, p)] : [], clipes: [{ ini: 0, dur: 4, notas: [nota(0), nota(1, 36), nota(2, 84)] }] });
      const m = new Motor({ processorOptions: { projeto: projeto([t]), samples: [["s", { sr: 48000, canais: [ruido] }]] } });
      const [L] = renderiza(m, 2);
      semErro(m);
      assert.ok(L.every(Number.isFinite));
      if (x === null) assert.ok(pico(L) > 0.01, `pico ${pico(L)}`);
      assert.ok(pico(L) < 30, `pico ${pico(L)}`);
    }
  });
}

test("notas entram na amostra certa e o swing atrasa só os contratempos", () => {
  const faz = (t, swing) => {
    const tr = trilha({ inst: mod("kit"), clipes: [{ ini: 1, dur: 4, notas: [nota(t, 36)] }] });
    return primeiro(renderiza(new Motor({ processorOptions: { projeto: projeto([tr], { swing }) } }), 3)[0], 1e-5);
  };
  assert.ok(Math.abs(faz(0, 0) - 24000) < 60);
  assert.ok(Math.abs(faz(0.25, 0) - 30000) < 60);
  assert.ok(Math.abs(faz(0.25, 1) - 33000) < 60);
  assert.ok(Math.abs(faz(0.5, 1) - 36000) < 60);
});

test("clipe repete o conteúdo e corta a nota no fim", () => {
  const m = new Motor();
  const evs = m.eventos({ clipes: [{ ini: 4, dur: 6, laco: 4, notas: [nota(0), nota(1.5, 60, 4), nota(3)] }] }, 0);
  assert.deepEqual(evs.map((e) => e.b), [4, 5.5, 7, 8, 9.5]);
  assert.equal(evs.at(-1).d, 0.5);
});

test("laço volta ao início sem desviar o tempo", () => {
  const m = new Motor();
  m.msg({ t: "projeto", p: projeto([trilha({ inst: mod("serra") })], { laco: { on: true, ini: 1, fim: 2 } }) });
  m.msg({ t: "toca", pos: 1 });
  renderiza(m, 5.25); // 10,5 tempos a partir do 1
  assert.ok(Math.abs(m.pos - 1.5) < 0.01, `pos ${m.pos}`);
});

test("clipe de áudio respeita posição, corte e ganho", () => {
  const s = new Float32Array(96000).fill(0.5);
  const t = trilha({ tipo: "audio", clipes: [{ ini: 1, dur: 1, sample: "s", ganho: 0.5, corte: 0.1 }] });
  const m = new Motor({ processorOptions: { projeto: projeto([t]), samples: [["s", { sr: 48000, canais: [s] }]] } });
  const [L] = renderiza(m, 2);
  assert.ok(Math.abs(primeiro(L) - 24000) < 40);
  assert.ok(Math.abs(L[36000] - 0.25) < 0.01, String(L[36000]));
  assert.equal(L[50000], 0);
});

test("mudo, solo e bus", () => {
  const c = [{ ini: 0, dur: 4, notas: [nota(0, 60, 4)] }];
  const a = trilha({ inst: mod("serra"), clipes: c, saida: "b" });
  const b = trilha({ id: "b", tipo: "bus" });
  const soa = (ts) => pico(renderiza(new Motor({ processorOptions: { projeto: projeto(ts) } }), 0.5)[0]);
  assert.ok(soa([a, b]) > 0.01);
  assert.equal(soa([a, { ...b, mudo: true }]), 0);
  assert.equal(soa([{ ...a, mudo: true }, b]), 0);
  assert.equal(soa([a, b, trilha({ id: "c", solo: true })]), 0);
});

test("automação de volume", () => {
  const s = new Float32Array(96000).fill(0.5);
  const t = trilha({ tipo: "audio", clipes: [{ ini: 0, dur: 4, sample: "s" }], autos: [{ alvo: "vol", pts: [[0, 0], [2, 0.8]] }] });
  const [L] = renderiza(new Motor({ processorOptions: { projeto: projeto([t]), samples: [["s", { sr: 48000, canais: [s] }]] } }), 1.5);
  assert.ok(L[2400] < 0.01 && Math.abs(L[24000] - 0.125) < 0.02 && Math.abs(L[60000] - 0.5) < 0.02);
});

test("plugin que quebra é desligado e a música continua", () => {
  CX.caixa({ id: "ruim", nome: "Ruim", tipo: "efeito", params: [] }, class { process() { throw new Error("ops"); } });
  CX.caixa({ id: "nan", nome: "NaN", tipo: "efeito", params: [] }, class { process(L, R, a, b) { L.fill(NaN, a, b); } });
  const t = trilha({ inst: mod("serra"), fx: [mod("ruim"), mod("nan")], clipes: [{ ini: 0, dur: 4, notas: [nota(0, 60, 4)] }] });
  const m = new Motor({ processorOptions: { projeto: projeto([t]) } });
  const [L] = renderiza(m, 0.5);
  assert.deepEqual(m.port.msgs.filter((x) => x.t === "erro").map((x) => x.tipo), ["ruim", "nan"]);
  assert.ok(L.every(Number.isFinite) && pico(L) > 0.01);
});

test("gravação só envia áudio depois da contagem, a partir da posição pedida", () => {
  const m = new Motor();
  m.msg({ t: "projeto", p: projeto([trilha({ tipo: "audio" })]) });
  m.msg({ t: "grava", v: true });
  m.msg({ t: "toca", pos: 2, pre: 4 });
  renderiza(m, 2.5, new Float32Array(48000 * 3));
  const rec = m.port.msgs.filter((x) => x.t === "rec");
  assert.ok(rec.length > 100);
  assert.equal(rec[0].b, 2);
});
