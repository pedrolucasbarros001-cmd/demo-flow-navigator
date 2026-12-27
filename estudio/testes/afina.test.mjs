// Mede a afinação que sai do Afina com uma voz sintética (pulsos glotais + formantes).
import test from "node:test";
import assert from "node:assert/strict";
await import("../www/caixas.js");
const def = CX.defs.get("afina");
const sr = 48000;
const base = Object.fromEntries(def.params.map((p) => [p.id, p.def]));
base.tempo = 0;
const MAIOR = [0, 2, 4, 5, 7, 9, 11].reduce((m, n) => m | (1 << n), 0);
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
function voz(notaEm, seg = 1.2) {
  const x = new Float32Array(sr * seg);
  let f = 0;
  for (let i = 0; i < x.length; i++) {
    const h = hz(notaEm(i / sr));
    f += h / sr;
    for (let k = 1; k * h < 6000 && k < 40; k++) {
      const q = k * h;
      const a = 1 / k + 0.8 * Math.exp(-(((q - 650) / 150) ** 2)) + 0.5 * Math.exp(-(((q - 1200) / 200) ** 2));
      x[i] += 0.12 * a * Math.sin(2 * Math.PI * k * f);
    }
  }
  return x;
}
function passa(x, p) {
  const pl = new def.Classe(sr), L = x.slice(), R = x.slice();
  for (let i = 0; i < L.length; i += 128) pl.process(L, R, i, Math.min(L.length, i + 128), { ...base, ...p });
  assert.ok(L.every((v) => Number.isFinite(v) && Math.abs(v) < 3));
  return L;
}
// Medidor independente do plugin: correlação em taxa cheia, janela longa.
function mede(x, em, perto) {
  const N = 4096, i0 = Math.round(em * sr);
  const cor = (l) => { let s = 0, a = 0, b = 0; for (let i = i0; i < i0 + N; i++) (s += x[i] * x[i + l]), (a += x[i] ** 2), (b += x[i + l] ** 2); return s / Math.sqrt(a * b); };
  const T = sr / hz(perto);
  let m = 0, c = -1;
  for (let l = Math.floor(T * 0.8); l <= T * 1.25; l++) { const v = cor(l); if (v > c) (c = v), (m = l); }
  const [a, b, d] = [cor(m - 1), c, cor(m + 1)];
  return { nota: 69 + 12 * Math.log2(sr / (m + (a - d) / (2 * (a - 2 * b + d))) / 440), c };
}
for (const [nome, n] of [["grave", 43], ["média", 57], ["aguda", 69], ["muito aguda", 79]])
  test(`voz ${nome} desafinada sai na nota`, () => {
    for (const erro of [-0.4, 0.35]) {
      const r = mede(passa(voz(() => n + erro)), 0.7, n);
      assert.ok(Math.abs(r.nota - n) < 0.08, `${n}${erro}: saiu ${r.nota.toFixed(3)}`);
      assert.ok(r.c > 0.95, `som sujo ${r.c}`);
    }
  });
test("escala: Dó# em Dó maior vai para Dó ou Ré; em Todas fica", () => {
  assert.ok(Math.abs(mede(passa(voz(() => 61.2), { notas: MAIOR }), 0.7, 62).nota - 62) < 0.08);
  assert.ok(Math.abs(mede(passa(voz(() => 61.2)), 0.7, 61).nota - 61) < 0.08);
});
test("tempo 0 vira degrau e tempo longo mantém o vibrato", () => {
  const v = voz((t) => 60 + 0.4 * Math.sin(2 * Math.PI * 5 * t), 1.5);
  const varia = (x) => { const q = Array.from({ length: 12 }, (_, i) => mede(x, 0.7 + i * 0.03, 60).nota); return Math.max(...q) - Math.min(...q); };
  const antes = varia(v), duro = varia(passa(v)), solto = varia(passa(v, { tempo: 300 }));
  assert.ok(duro < antes * 0.45 && solto > antes * 0.6, JSON.stringify({ antes, duro, solto }));
});
test("transpor, força zero e silêncio", () => {
  assert.ok(Math.abs(mede(passa(voz(() => 57), { sobe: 7 }), 0.7, 64).nota - 64) < 0.08);
  assert.ok(Math.abs(mede(passa(voz(() => 57), { sobe: -12 }), 0.7, 45).nota - 45) < 0.08);
  assert.ok(Math.abs(mede(passa(voz(() => 57.3), { forca: 0 }), 0.7, 57).nota - 57.3) < 0.03);
  assert.ok(passa(new Float32Array(sr)).every((v) => v === 0));
});
test("com a nota certa e sem ajuste, a voz passa intacta", () => {
  const x = voz(() => 57), y = passa(x), D = Math.round(new CX.Graos(sr, 70).D);
  let melhor = 9;
  for (let d = D - 400; d < D + 400; d++) {
    let e = 0, s = 0;
    for (let i = 24000; i < 30000; i++) (e += (y[i] - x[i - d]) ** 2), (s += x[i] ** 2);
    melhor = Math.min(melhor, Math.sqrt(e / s));
  }
  assert.ok(melhor < 0.08, "diferença " + melhor);
});
test("garganta muda o timbre e mantém a nota", () => {
  const brilho = (x) => { let a = 0, b = 0; for (let i = 30000; i < 45000; i++) (a += (x[i] - x[i - 1]) ** 2), (b += x[i] ** 2); return a / b; };
  const x = voz(() => 50), fino = passa(x, { garg: 5 }), grosso = passa(x, { garg: -5 });
  assert.ok(Math.abs(mede(fino, 0.7, 50).nota - 50) < 0.08 && Math.abs(mede(grosso, 0.7, 50).nota - 50) < 0.08);
  assert.ok(brilho(fino) > brilho(x) * 1.2 && brilho(grosso) < brilho(x) * 0.85, [brilho(grosso), brilho(x), brilho(fino)].join(" "));
});
test("nenhuma nota ligada deixa a voz como está", () => {
  assert.ok(Math.abs(mede(passa(voz(() => 57.3), { notas: 0 }), 0.7, 57).nota - 57.3) < 0.03);
});
test("custo cabe num celular", () => {
  const x = voz(() => 57.3, 1.2), t = performance.now();
  for (let i = 0; i < 5; i++) passa(x);
  const pct = (performance.now() - t) / 60;
  console.log("cpu", pct.toFixed(1) + "% de um núcleo aqui");
  assert.ok(pct < 15);
});
