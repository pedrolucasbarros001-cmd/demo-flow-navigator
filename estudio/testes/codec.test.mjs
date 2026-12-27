import test from "node:test";
import assert from "node:assert/strict";
import * as K from "../www/js/codec.js";
const { analisa } = await import("../www/js/plugins.js");
const { exemplo, abre, mudou, desfaz, refaz, E } = await import("../www/js/estado.js");
const SR = 48000;
const seno = (f, s) => Float32Array.from({ length: SR * s }, (_, i) => Math.sin((2 * Math.PI * f * i) / SR) * 0.5);
const tom = (x) => { let c = 0; for (let i = 5000; i < x.length - 5000; i++) if (x[i - 1] < 0 && x[i] >= 0) c++; return (c * SR) / (x.length - 10000); };

test("esticar muda a duração e mantém o tom", () => {
  for (const f of [0.5, 0.8, 1.5, 2]) {
    const [y] = K.estica([seno(220, 2)], f);
    assert.ok(Math.abs(y.length / SR - 2 * f) < 0.05);
    assert.ok(Math.abs(tom(y) - 220) < 4, `${f}: ${tom(y)}`);
  }
});
test("transpor muda o tom e mantém a duração", () => {
  for (const s of [-12, -5, 7, 12]) {
    const [y] = K.transpoe([seno(220, 2)], s);
    assert.ok(Math.abs(y.length / SR - 2) < 0.05);
    assert.ok(Math.abs(tom(y) / (220 * 2 ** (s / 12)) - 1) < 0.02);
  }
});
test("MIDI ida e volta", () => {
  const evs = [{ b: 0, n: 60, v: 0.8, d: 1 }, { b: 1, n: 60, v: 0.5, d: 0.5 }, { b: 1.5, n: 67, v: 1, d: 2 }];
  const r = K.midiLe(K.midiGrava(97, [{ nome: "Baixo", evs }, { nome: "Lata", bateria: true, evs }]).buffer);
  assert.ok(Math.abs(r.bpm - 97) < 0.01);
  assert.deepEqual(r.trilhas.map((t) => t.bateria), [false, true]);
  assert.deepEqual(r.trilhas[0].notas.map((n) => [n.t, n.n, n.d]), [[0, 60, 1], [1, 60, 0.5], [1.5, 67, 2]]);
});
test("WAV tem cabeçalho e tamanho corretos", () => {
  for (const b of [16, 24, 32]) {
    const w = K.wav([seno(440, 1), seno(440, 1)], SR, b);
    assert.equal(w.length, 44 + SR * 2 * (b / 8));
    assert.equal(String.fromCharCode(...w.slice(0, 4)), "RIFF");
  }
});
test("ataques acha as batidas de um loop", () => {
  const x = new Float32Array(SR * 2);
  for (let k = 0; k < 4; k++) for (let i = 0; i < 6000; i++) x[k * 24000 + i + 300] = (Math.random() - 0.5) * Math.exp(-i / 1500);
  const a = K.ataques(x, SR);
  assert.equal(a.length, 4);
  a.forEach((p, k) => assert.ok(Math.abs(p - k * 24000 - 300) < 520));
});
test("manifesto de plugin: aceita o bom e explica o ruim", () => {
  const ok = '/* caixa {"id":"abc","nome":"A","tipo":"efeito","params":[{"id":"g","min":0,"max":1,"def":9}]} */ class Plugin{process(){}}';
  assert.equal(analisa(ok).manifesto.params[0].def, 1);
  assert.equal(analisa("Aqui está:\n```js\n" + ok + "\n```\nPronto!").manifesto.id, "x:abc");
  assert.throws(() => analisa("class Plugin{}"), /manifesto/);
  assert.throws(() => analisa(ok.replace("abc", "../x")), /id/);
  assert.throws(() => analisa(ok.replace('"max":1', '"max":0')), /min/);
  assert.throws(() => analisa(ok.replace('"g"', '"constructor"')), /inválido/);
  assert.throws(() => analisa('{"a":1}'), /cadeia/);
});
test("desfazer e refazer", () => {
  abre(exemplo());
  E.p.bpm = 90; mudou();
  E.p.bpm = 80; mudou();
  desfaz(); assert.equal(E.p.bpm, 90);
  desfaz(); assert.equal(E.p.bpm, 104);
  refaz(); assert.equal(E.p.bpm, 90);
});
