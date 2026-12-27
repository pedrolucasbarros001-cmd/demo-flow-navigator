// Projeto, desfazer/refazer e armazenamento no aparelho.
import "../caixas.js";

export const { defs, valor, normal } = globalThis.CX;
export const novoId = () => Math.random().toString(36).slice(2, 9);
export const CORES = ["#ff7d4d", "#ffc53d", "#8fd14f", "#4fc9c4", "#ff6f91", "#7fb2ff", "#d9a066", "#d3e36b"];

export const mod = (tipo, p = {}) => ({ id: novoId(), tipo, on: true, p: { ...p } });
export const trilha = (tipo, extra = {}) => ({
  id: novoId(), tipo, nome: "Trilha", cor: CORES[0], inst: null, fx: [], vol: 0.8, pan: 0,
  mudo: false, solo: false, saida: "", clipes: [], autos: [], ...extra,
});
export const projetoVazio = () => ({
  v: 1, id: novoId(), nome: "Música nova", bpm: 120, swing: 0, tom: 0, escala: 0,
  laco: { on: false, ini: 0, fim: 16 }, mestre: { vol: 0.8, fx: [mod("teto")] }, trilhas: [],
});

// Música de abertura, composta para o app: dá para tocar e mexer de cara.
export function exemplo() {
  const p = projetoVazio();
  Object.assign(p, { nome: "Feira de sábado", bpm: 104, swing: 0.35, tom: 9, escala: 1, laco: { on: true, ini: 0, fim: 16 } });
  const N = (t, n, d, v = 0.8) => ({ t, n, d, v });
  const bat = [];
  for (const t of [0, 1.5, 2.75, 4, 5.5, 6.25, 7]) bat.push(N(t, 36, 0.25, 0.95));
  for (const t of [1, 3, 5, 7]) bat.push(N(t, 37, 0.25, 0.8));
  for (const t of [3, 7]) bat.push(N(t, 38, 0.25, 0.5));
  for (let i = 0; i < 32; i++) if (i % 8 !== 6) bat.push(N(i / 4, 39, 0.12, i % 4 === 2 ? 0.75 : 0.32));
  for (const t of [1.5, 5.5]) bat.push(N(t, 40, 0.25, 0.5));
  for (const t of [0.75, 2.5, 3.25, 6.75]) bat.push(N(t, 43, 0.25, 0.45));
  const acordes = [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 64], [52, 55, 59, 62]];
  const pad = acordes.flatMap((a, i) => a.map((n) => N(i * 4, n, 3.8, 0.55)));
  const baixo = [33, 29, 31, 28].flatMap((n, i) => [N(i * 4, n, 1.2), N(i * 4 + 1.5, n, 0.4), N(i * 4 + 2.25, n + 12, 0.3, 0.6), N(i * 4 + 2.75, n, 0.9), N(i * 4 + 3.75, n + 7, 0.2, 0.6)]);
  const mel = [[0.5, 76, 0.5], [1, 79, 0.75], [2, 76, 0.5], [2.75, 74, 0.5], [3.5, 72, 1], [5, 72, 0.5], [5.5, 74, 0.5], [6.25, 76, 1.5], [8.5, 74, 0.5], [9, 79, 0.75], [10, 81, 0.5], [10.75, 79, 0.5], [11.5, 74, 1], [13, 71, 0.5], [13.5, 74, 0.5], [14.25, 71, 1.5]].map(([t, n, d]) => N(t, n, d, 0.75));
  p.trilhas = [
    trilha("bateria", { nome: "Lataria", cor: CORES[0], inst: mod("kit"), clipes: [{ id: novoId(), ini: 0, dur: 16, laco: 8, notas: bat }] }),
    trilha("notas", { nome: "Baixo", cor: CORES[1], inst: mod("serra", defs.get("serra").presets["Baixo redondo"]), vol: 0.82, clipes: [{ id: novoId(), ini: 0, dur: 16, laco: 16, notas: baixo }] }),
    trilha("notas", { nome: "Cama", cor: CORES[3], inst: mod("enxame", { corte: 1900, a: 0.12, abre: 18 }), vol: 0.62, fx: [mod("bomba", { prof: 0.55 }), mod("sala", { mix: 0.3 })], clipes: [{ id: novoId(), ini: 0, dur: 16, laco: 16, notas: pad }] }),
    trilha("notas", { nome: "Marimba", cor: CORES[4], inst: mod("sino", defs.get("sino").presets["Marimba"]), vol: 0.72, fx: [mod("eco", { mix: 0.28 })], clipes: [{ id: novoId(), ini: 0, dur: 16, laco: 16, notas: mel }] }),
    trilha("audio", { nome: "Voz", cor: CORES[5], fx: [mod("eq", defs.get("eq").presets["Voz clara"]), mod("comp", defs.get("comp").presets["Voz"]), mod("sala", { mix: 0.15 })] }),
  ];
  return p;
}

// ── estado vivo ──
export const E = {
  p: null, // projeto
  tr: null, // id da trilha selecionada
  clipe: null, // id do clipe selecionado
  tela: "arranjo",
  pos: 0,
  tocando: false,
  gravando: false,
  samples: new Map(), // id -> {sr, canais, nome}
  passado: [],
  futuro: [],
};
export const trilhaSel = () => E.p.trilhas.find((t) => t.id === E.tr) || null;
export const clipeSel = () => trilhaSel()?.clipes.find((c) => c.id === E.clipe) || null;

const ouvintes = new Map();
export const ouve = (ev, f) => (ouvintes.get(ev) || ouvintes.set(ev, []).get(ev)).push(f);
export const avisa = (ev, x) => (ouvintes.get(ev) || []).forEach((f) => f(x));

let foto = "";
export function abre(p) {
  E.p = p;
  E.tr = p.trilhas[0]?.id || null;
  E.clipe = null;
  E.passado = [];
  E.futuro = [];
  foto = JSON.stringify(p);
  avisa("projeto");
  avisa("tela");
}
let timer;
// Toda edição termina aqui: guarda o passo de desfazer, manda ao motor e salva.
export function mudou({ historico = true } = {}) {
  const nova = JSON.stringify(E.p);
  if (nova !== foto && historico) {
    E.passado.push(foto);
    if (E.passado.length > 80) E.passado.shift();
    E.futuro = [];
  }
  foto = nova;
  avisa("projeto");
  clearTimeout(timer);
  timer = setTimeout(salva, 700);
}
function volta(de, para) {
  if (!de.length) return;
  para.push(foto);
  foto = de.pop();
  E.p = JSON.parse(foto);
  if (!trilhaSel()) E.tr = E.p.trilhas[0]?.id || null;
  if (!clipeSel()) E.clipe = null;
  avisa("projeto");
  avisa("tela");
  if ([...samplesDe(E.p)].some((id) => !E.samples.has(id))) carregaSamples(E.p).then(() => avisa("projeto"));
  clearTimeout(timer);
  timer = setTimeout(salva, 700);
}
export const desfaz = () => volta(E.passado, E.futuro);
export const refaz = () => volta(E.futuro, E.passado);

export const fimMusica = (p = E.p) => {
  const f = Math.max(0, ...p.trilhas.flatMap((t) => t.clipes.map((c) => c.ini + c.dur)));
  return Math.ceil(f / 4 - 1e-6) * 4;
};

// ── IndexedDB (com reserva em memória quando o navegador nega) ──
let banco;
const mem = { projetos: new Map(), samples: new Map(), plugins: new Map(), cadeias: new Map(), ajustes: new Map() };
export let persistente = false;
export async function iniciaBanco() {
  try {
    banco = await new Promise((ok, erro) => {
      const r = indexedDB.open("caixote", 1);
      r.onupgradeneeded = () => Object.keys(mem).forEach((s) => r.result.createObjectStore(s));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => erro(r.error);
      setTimeout(() => erro(new Error("banco não respondeu")), 4000);
    });
    persistente = true;
    navigator.storage?.persist?.().catch(() => {});
  } catch {
    banco = null;
  }
}
const pede = (loja, modo, f) =>
  new Promise((ok, erro) => {
    const tx = banco.transaction(loja, modo);
    const r = f(tx.objectStore(loja));
    if (modo === "readonly") r.onsuccess = () => ok(r.result);
    else tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => erro(tx.error || new Error("sem espaço no aparelho"));
  });
export const bd = {
  le: async (l, k) => (banco ? pede(l, "readonly", (s) => s.get(k)) : mem[l].get(k)),
  chaves: async (l) => (banco ? pede(l, "readonly", (s) => s.getAllKeys()) : [...mem[l].keys()]),
  todos: async (l) => (banco ? pede(l, "readonly", (s) => s.getAll()) : [...mem[l].values()]),
  poe: async (l, k, v) => (banco ? pede(l, "readwrite", (s) => s.put(v, k)) : void mem[l].set(k, v)),
  tira: async (l, k) => (banco ? pede(l, "readwrite", (s) => s.delete(k)) : void mem[l].delete(k)),
};

export async function salva() {
  clearTimeout(timer);
  if (!E.p) return;
  try {
    await bd.poe("projetos", E.p.id, { ...JSON.parse(JSON.stringify(E.p)), salvoEm: Date.now() });
    await bd.poe("ajustes", "ultimo", E.p.id);
    avisa("salvo", true);
  } catch (e) {
    avisa("salvo", false);
  }
}
export const samplesDe = (p) => {
  const ids = new Set();
  for (const t of p.trilhas) {
    for (const c of t.clipes) for (const k of [c.sample, c.render]) if (k) ids.add(k);
    for (const m of [t.inst, ...t.fx]) {
      if (m?.dados?.sample) ids.add(m.dados.sample);
      for (const s of Object.values(m?.dados?.pads || {})) if (s) ids.add(s);
    }
  }
  return ids;
};
export async function guardaSample(canais, sr, nome) {
  const id = novoId() + novoId();
  const s = { id, sr, canais, nome };
  E.samples.set(id, s);
  avisa("sample", s);
  try {
    await bd.poe("samples", id, s);
  } catch {
    avisa("salvo", false);
  }
  return id;
}
export function esquece(id) {
  if (samplesDe(E.p).has(id) || !persistente || !E.samples.has(id)) return;
  E.samples.delete(id);
  avisa("sample-fora", id);
}
// Áudios que nenhum projeto usa mais (versões antigas de clipes processados) saem do banco ao abrir.
export async function faxina() {
  if (!persistente) return;
  const usados = new Set([E.p, ...(await bd.todos("projetos"))].flatMap((p) => [...samplesDe(p)]));
  for (const id of await bd.chaves("samples")) if (!usados.has(id) && !E.samples.has(id)) await bd.tira("samples", id);
}
export async function carregaSamples(p) {
  const faltam = [];
  for (const id of samplesDe(p)) {
    let s = E.samples.get(id);
    if (!s) {
      s = await bd.le("samples", id);
      if (s) E.samples.set(id, s);
      else faltam.push(id);
    }
    if (s) avisa("sample", s);
  }
  return faltam;
}
export async function apagaProjeto(id) {
  const todos = await bd.todos("projetos");
  const alvo = todos.find((p) => p.id === id);
  await bd.tira("projetos", id);
  if (!alvo) return;
  const usados = new Set([E.p, ...todos.filter((p) => p.id !== id)].flatMap((p) => [...samplesDe(p)]));
  for (const s of samplesDe(alvo)) if (!usados.has(s)) await bd.tira("samples", s);
}
