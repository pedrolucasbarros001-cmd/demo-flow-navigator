// Ponte entre a página e o motor: contexto, gravação, teste de latência e exportação.
import { E, avisa, bd, fimMusica, mudou, novoId, guardaSample, ouve, samplesDe } from "./estado.js";
import * as plugins from "./plugins.js";

export let ctx = null;
let no = null;
let mic = null;
let partes = [];
let teste = null;
export const ajustes = { latencia: null, monitor: false, contagem: true, metro: false };
export const picos = { m: 0, e: 0, tr: {} };

const texto = async (u) => {
  const r = await fetch(new URL(u, import.meta.url));
  if (!r.ok) throw new Error("não achei " + u);
  return r.text();
};
// Ambientes diferentes liberam caminhos diferentes para o worklet: tenta o arquivo, depois blob, depois data.
async function poeModulo(c, src, url) {
  const vias = [];
  if (url) vias.push(async () => new URL(url, import.meta.url).href);
  const t = async () => src ?? (await texto(url));
  vias.push(async () => URL.createObjectURL(new Blob([await t()], { type: "text/javascript" })));
  vias.push(async () => "data:text/javascript;charset=utf-8," + encodeURIComponent(await t()));
  let erro;
  for (const v of vias)
    try {
      return await c.audioWorklet.addModule(await v());
    } catch (e) {
      erro = e;
    }
  throw erro;
}
async function prepara(c) {
  await poeModulo(c, null, "../caixas.js");
  await poeModulo(c, null, "../motor.js");
  const ruins = [];
  for (const [i, f] of plugins.fontes().entries())
    await poeModulo(c, f).catch(() => ruins.push([...plugins.instalados.keys()][i]));
  if (ruins.length) avisa("aviso", "Não foi possível carregar: " + ruins.join(", ").replaceAll("x:", ""));
}

let ligando;
export function liga() {
  if (ctx) {
    if (ctx.state !== "running") ctx.resume();
    return ligando;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  sessao("playback");
  ctx = new AC({ latencyHint: "interactive" });
  ctx.resume(); // precisa acontecer dentro do toque do usuário
  ligando = (async () => {
    if (!ctx.audioWorklet) throw new Error("Este navegador não tem AudioWorklet. Atualize o Chrome ou o Safari.");
    await prepara(ctx);
    no = new AudioWorkletNode(ctx, "caixote-motor", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 1, channelCountMode: "explicit" });
    no.port.onmessage = (e) => recebe(e.data);
    no.onprocessorerror = () => avisa("aviso", "O motor de áudio parou. Reabra o app; o projeto está salvo.");
    no.connect(ctx.destination);
    for (const [id, s] of E.samples) no.port.postMessage({ t: "sample", id, s: { sr: s.sr, canais: s.canais } });
    manda({ t: "metro", v: ajustes.metro });
    manda({ t: "projeto", p: E.p });
  })();
  ligando.catch((e) => {
    avisa("aviso", "O áudio não abriu: " + e.message);
    ctx = null;
  });
  return ligando;
}
// No iOS isto decide se o som ignora a chave de silencioso e se o microfone pode abrir junto.
const sessao = (tipo) => {
  try {
    if (navigator.audioSession) navigator.audioSession.type = tipo;
  } catch {}
};
export const manda = (m) => no?.port.postMessage(m);
ouve("projeto", () => manda({ t: "projeto", p: E.p }));
ouve("sample", (s) => manda({ t: "sample", id: s.id, s: { sr: s.sr, canais: s.canais } }));

plugins.ligaMotor(async (src, id) => {
  if (!ctx) return;
  await ligando;
  await poeModulo(ctx, src);
  manda({ t: "recria", tipo: id });
});

function recebe(m) {
  if (m.t === "pos") {
    E.pos = m.b;
    E.tocando = m.tocando;
    E.pre = m.pre;
    picos.m = m.m;
    picos.e = m.e;
    picos.tr = m.picos;
    avisa("pos");
  } else if (m.t === "erro") avisa("caixa-erro", m);
  else if (m.t === "rec") partes.push(m);
  else if (m.t === "nota") avisa("nota-viva", m);
  else if (m.t === "teste") teste?.d.push(m.d);
  else if (m.t === "teste-fim") teste?.fim();
}

// ── transporte ──
export async function toca() {
  await liga();
  const { laco } = E.p;
  let pos = E.pos;
  if (laco.on && (pos < laco.ini || pos >= laco.fim)) pos = laco.ini;
  E.tocando = true;
  manda({ t: "toca", pos });
  avisa("pos");
}
export async function para() {
  manda({ t: "para" });
  E.tocando = false;
  if (E.gravando) await terminaGravacao();
  avisa("pos");
}
export function vai(b) {
  E.pos = Math.max(0, b);
  manda({ t: "vai", pos: E.pos });
  avisa("pos");
}
export async function metronomo(v) {
  ajustes.metro = v;
  manda({ t: "metro", v });
}
export async function nota(n, v, tr = E.tr) {
  if (!ctx) await liga();
  manda({ t: "nota", tr, n, v });
}

// ── gravação ──
export async function abreMic() {
  if (mic) return;
  await liga();
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Este navegador não dá acesso ao microfone.");
  let fluxo;
  sessao("play-and-record");
  try {
    fluxo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
  } catch (e) {
    sessao("playback");
    if (e.name === "NotFoundError") throw new Error("Nenhum microfone encontrado.");
    if (window.claude) throw new Error("O microfone não foi liberado. Se está no app do Claude, abra este link no Safari ou no Chrome.");
    throw new Error("O microfone não foi liberado. No iPhone, libere em Ajustes, Caixote, Microfone.");
  }
  const f = ctx.createMediaStreamSource(fluxo);
  f.connect(no);
  mic = { fluxo, f };
  avisa("mic");
}
export function fechaMic() {
  if (!mic) return;
  mic.f.disconnect();
  mic.fluxo.getTracks().forEach((t) => t.stop());
  mic = null;
  sessao("playback");
  picos.e = 0;
  avisa("mic");
}
export const micAberto = () => !!mic;
export function monitora(v) {
  ajustes.monitor = v;
  manda({ t: "monitor", tr: v ? E.tr : null });
}
// Atraso total (saída + entrada) em segundos, medido ou estimado.
export const atraso = () => ajustes.latencia ?? (ctx ? (ctx.outputLatency || 0) + (ctx.baseLatency || 0) + 0.02 : 0.05);

let alvo = null;
export async function grava(tipo) {
  if (tipo === "audio") await abreMic();
  else await liga();
  partes = [];
  // Gravação de áudio não repete o laço: seguiria por cima da mesma tomada.
  if (tipo === "audio" && E.p.laco.on) manda({ t: "projeto", p: { ...E.p, laco: { ...E.p.laco, on: false } } });
  alvo = { tipo, tr: E.tr, ini: E.pos };
  E.gravando = tipo;
  if (tipo === "audio") {
    manda({ t: "grava", v: true });
    if (ajustes.monitor) manda({ t: "monitor", tr: E.tr });
  }
  E.tocando = true;
  manda({ t: "toca", pos: E.pos, pre: ajustes.contagem ? 4 : 0 });
  avisa("pos");
}
async function terminaGravacao() {
  const a = alvo;
  E.gravando = false;
  alvo = null;
  if (a.tipo !== "audio") return avisa("fim-gravacao", a);
  manda({ t: "grava", v: false });
  await new Promise((r) => setTimeout(r, 120)); // últimos blocos ainda a caminho
  const n = partes.reduce((s, x) => s + x.d.length, 0);
  const t = E.p.trilhas.find((x) => x.id === a.tr);
  if (!t || n < ctx.sampleRate * 0.15) return mudou({ historico: false });
  const x = new Float32Array(n);
  let o = 0;
  for (const q of partes) x.set(q.d, o), (o += q.d.length);
  const ini = partes[0].b;
  partes = [];
  const id = await guardaSample([x], ctx.sampleRate, "Tomada " + (t.clipes.length + 1));
  const lat = Math.min(atraso(), n / ctx.sampleRate / 2);
  const c = { id: novoId(), ini, dur: ((n / ctx.sampleRate - lat) * E.p.bpm) / 60, sample: id, corte: lat, ganho: 1, fadeE: 0, fadeS: 0 };
  t.clipes.push(c);
  E.clipe = c.id;
  mudou();
}

// Toca cliques pelo alto-falante, escuta pelo microfone e mede o atraso real do aparelho.
export async function medeLatencia() {
  await abreMic();
  if (E.tocando) await para();
  const d = await new Promise((ok) => {
    teste = { d: [], fim: () => ok(teste.d) };
    manda({ t: "cliques" });
  });
  teste = null;
  const sr = ctx.sampleRate;
  const x = new Float32Array(d.reduce((s, q) => s + q.length, 0));
  let o = 0;
  for (const q of d) x.set(q, o), (o += q.length);
  const medidas = [];
  for (let k = 0; k < 4; k++) {
    const s = x.subarray(Math.round(k * 0.6 * sr), Math.round((k + 1) * 0.6 * sr));
    let p = 0;
    for (const v of s) p = Math.max(p, Math.abs(v));
    if (p > 0.01) medidas.push(s.findIndex((v) => Math.abs(v) > p * 0.5) / sr);
  }
  medidas.sort((a, b) => a - b);
  const meio = medidas[medidas.length >> 1];
  if (medidas.length < 3 || medidas.at(-1) - medidas[0] > 0.03 || meio > 0.55)
    throw new Error("Não ouvi os cliques com clareza. Tire o fone, aumente o volume e tente em silêncio.");
  ajustes.latencia = meio;
  await bd.poe("ajustes", "latencia", meio);
  return meio;
}

// ── exportação: o mesmo motor, sem tempo real ──
export async function renderiza({ so = null, de = 0, ate = fimMusica(), cauda = 2.5, sr = 44100 } = {}) {
  if (ate <= de) throw new Error("A música está vazia. Crie um clipe antes de exportar.");
  const seg = ((ate - de) * 60) / E.p.bpm + cauda;
  const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const c = new Off(2, Math.ceil(seg * sr), sr);
  await prepara(c);
  const p = JSON.parse(JSON.stringify(E.p));
  if (so) for (const t of p.trilhas) if (t.tipo !== "bus") (t.mudo = t.id !== so), (t.solo = false);
  const ids = samplesDe(p);
  const samples = [...E.samples].filter(([id]) => ids.has(id)).map(([id, s]) => [id, { sr: s.sr, canais: s.canais }]);
  const w = new AudioWorkletNode(c, "caixote-motor", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { projeto: p, samples, de } });
  let falha = null;
  w.onprocessorerror = () => (falha = new Error("o motor falhou durante a exportação"));
  w.connect(c.destination);
  const b = await c.startRendering();
  if (falha) throw falha;
  return { sr, canais: [b.getChannelData(0), b.getChannelData(1)] };
}

export async function decodifica(buf) {
  const c = ctx || new OfflineAudioContext(1, 1, 48000);
  let a;
  try {
    a = await c.decodeAudioData(buf);
  } catch {
    throw new Error("Não consegui ler este áudio. Tente WAV, MP3, FLAC, OGG ou M4A.");
  }
  if (a.duration > 1200) throw new Error("Áudio longo demais: o limite é 20 minutos.");
  const canais = [a.getChannelData(0).slice()];
  if (a.numberOfChannels > 1) canais.push(a.getChannelData(1).slice());
  return { sr: a.sampleRate, canais };
}
