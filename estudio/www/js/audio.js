// Ponte entre a página e o motor: contexto, gravação, teste de latência e exportação.
import { E, avisa, bd, fimMusica, mudou, novoId, guardaSample, ouve, samplesDe } from "./estado.js";
import * as plugins from "./plugins.js";
import { wav } from "./codec.js";

export let ctx = null;
export let modo = null; // "direto" (AudioWorklet) ou "reserva" (Worker)
export const diario = []; // o que aconteceu ao ligar o som, para a tela de teste
const anota = (x) => diario.push(`${(performance.now() / 1000).toFixed(1)}s ${x}`);
let no = null; // { entrada: nó que recebe o microfone, manda, fecha }
let mic = null;
let partes = [];
let teste = null;
export const ajustes = { latencia: null, monitor: false, contagem: true, metro: false };
export const picos = { m: 0, e: 0, tr: {} };

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const prazo = (p, ms, oque) => Promise.race([p, espera(ms).then(() => Promise.reject(new Error(oque + " não respondeu")))]);
const texto = async (u) => {
  const r = await fetch(new URL(u, import.meta.url));
  if (!r.ok) throw new Error("não achei " + u);
  return r.text();
};
let lidos;
const fontes = () => (lidos ||= Promise.all([texto("../caixas.js"), texto("../motor.js")]).catch((e) => ((lidos = null), Promise.reject(e))));
fontes().catch(() => {}); // já deixa pronto para o primeiro toque responder na hora

const blob = (src) => URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
// Ambientes diferentes liberam caminhos diferentes para o worklet: tenta blob, depois data.
async function poeModulo(c, src) {
  let erro;
  for (const via of [blob, (t) => "data:text/javascript;charset=utf-8," + encodeURIComponent(t)])
    try {
      return await prazo(c.audioWorklet.addModule(via(src)), 2500, "o módulo de som");
    } catch (e) {
      erro = e;
    }
  throw erro;
}

async function ligaDireto() {
  if (!ctx.audioWorklet) throw new Error("sem AudioWorklet");
  for (const f of await fontes()) await poeModulo(ctx, f);
  for (const [id, f] of plugins.fontes()) await poeModulo(ctx, f).catch((e) => anota(`plugin ${id}: ${e.message}`));
  const w = new AudioWorkletNode(ctx, "caixote-motor", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 1, channelCountMode: "explicit" });
  let vivo;
  const sinal = new Promise((r) => (vivo = r));
  w.port.onmessage = (e) => (vivo(), recebe(e.data));
  w.onprocessorerror = () => {
    anota("o motor direto caiu");
    if (modo === "direto") troca().catch((e) => avisa("aviso", "O som parou: " + e.message));
  };
  w.connect(ctx.destination);
  const r = { entrada: w, manda: (m) => w.port.postMessage(m), modulo: (src) => poeModulo(ctx, src), fecha: () => (w.port.close(), w.disconnect()) };
  apresenta(r);
  try {
    await prazo(sinal, 2000, "o motor direto");
  } catch (e) {
    r.fecha();
    throw e;
  }
  return r;
}

// O mesmo motor dentro de um Worker: usado como reserva ao vivo e sempre na exportação.
async function oficina(sr, processorOptions) {
  const [cx, mt] = await fontes();
  const src = `const __env=self.postMessage.bind(self),__imp=self.importScripts.bind(self);let __M;
globalThis.sampleRate=${sr};globalThis.AudioWorkletProcessor=class{constructor(){this.port={postMessage:(m)=>__env(m)}}};globalThis.registerProcessor=(n,C)=>__M=C;
${cx}\n${mt}\n${plugins.LIMPA}
let __m;const __bloco=(n,ent)=>{const L=new Float32Array(n),R=new Float32Array(n);for(let i=0;i<n;i+=128)__m.process([ent?[ent.subarray(i,i+128)]:[]],[[L.subarray(i,i+128),R.subarray(i,i+128)]]);return[L,R]};
self.onmessage=({data:d})=>{try{
if(d.t==='__modulo'){try{__imp(d.url);__env({t:'__modulo',n:d.n})}catch(e){__env({t:'__modulo',n:d.n,e:String(e)})}}
else if(d.t==='__cria'){__m=new __M({processorOptions:d.o});__env({t:'__pronto'})}
else if(d.t==='__bloco'){const r=__bloco(d.n,d.ent);__env({t:'__som',r},r.map(x=>x.buffer))}
else if(d.t==='__tudo'){const L=new Float32Array(d.n),R=new Float32Array(d.n),P=128*512;for(let i=0;i<d.n;i+=P){const r=__bloco(P,null),k=Math.min(P,d.n-i);L.set(r[0].subarray(0,k),i);R.set(r[1].subarray(0,k),i);__env({t:'__anda',f:i/d.n})}__env({t:'__fim',r:[L,R]},[L.buffer,R.buffer])}
else __m.port.onmessage({data:d})}catch(e){__env({t:'__erro',e:String(e&&e.message||e)})}}`;
  const url = blob(src);
  const w = new Worker(url);
  const ouvem = new Set();
  let seq = 0;
  const o = {
    w,
    ouve: (f) => (ouvem.add(f), () => ouvem.delete(f)),
    quando: (t, n) => new Promise((ok, erro) => {
      const sai = o.ouve((m) => {
        if (m.t === "__erro") sai(), erro(new Error(m.e));
        else if (m.t === t && (n == null || m.n === n)) sai(), m.e ? erro(new Error(m.e)) : ok(m);
      });
    }),
    modulo(src) {
      const n = ++seq;
      const p = o.quando("__modulo", n);
      w.postMessage({ t: "__modulo", url: blob(src), n });
      return p;
    },
  };
  w.onmessage = (e) => ouvem.forEach((f) => f(e.data));
  w.onerror = (e) => ouvem.forEach((f) => f({ t: "__erro", e: e.message || "erro no Worker" }));
  try {
    for (const [id, f] of plugins.fontes()) await prazo(o.modulo(f), 5000, "plugin").catch((e) => anota(`plugin ${id}: ${e.message}`));
    const p = o.quando("__pronto");
    w.postMessage({ t: "__cria", o: processorOptions || {} });
    await prazo(p, 6000, "o motor reserva");
  } catch (e) {
    w.terminate();
    throw e;
  }
  return o;
}
async function ligaReserva() {
  const o = await oficina(ctx.sampleRate);
  const T = 1024;
  const fila = [];
  let pedidos = 0;
  o.ouve((m) => {
    if (m.t === "__som") pedidos--, fila.push(m.r);
    else if (m.t === "__erro") anota("reserva: " + m.e);
    else if (!m.t.startsWith("__")) recebe(m);
  });
  const sp = ctx.createScriptProcessor(T, 1, 2);
  const pede = (ent) => (pedidos++, o.w.postMessage({ t: "__bloco", n: T, ent }));
  sp.onaudioprocess = (e) => {
    const b = fila.shift();
    if (b) e.outputBuffer.copyToChannel(b[0], 0), e.outputBuffer.copyToChannel(b[1], 1);
    else for (const c of [0, 1]) e.outputBuffer.getChannelData(c).fill(0);
    // mantém três blocos adiantados: absorve engasgos da tela sem atrasar demais
    if (pedidos < 8) pede(mic ? e.inputBuffer.getChannelData(0).slice() : null);
    while (fila.length + pedidos < 3) pede(null);
  };
  sp.connect(ctx.destination);
  const r = { entrada: sp, manda: (m) => o.w.postMessage(m), modulo: o.modulo, fecha: () => (sp.disconnect(), o.w.terminate()) };
  apresenta(r);
  return r;
}
function apresenta(n) {
  for (const [id, s] of E.samples) n.manda({ t: "sample", id, s: { sr: s.sr, canais: s.canais } });
  n.manda({ t: "metro", v: ajustes.metro });
  n.manda({ t: "projeto", p: E.p });
}
async function troca() {
  no?.fecha();
  no = null;
  modo = "ligando";
  no = await ligaReserva();
  modo = "reserva";
  if (mic) mic.f.connect(no.entrada);
  anota("usando o motor reserva");
}

// No iOS isto decide se o som ignora a chave de silencioso e se o microfone pode abrir junto.
const sessao = (tipo) => {
  try {
    if (navigator.audioSession) navigator.audioSession.type = tipo;
  } catch {}
};
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent || "") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let mudo;
// Um áudio comum tocando silêncio faz o iPhone tratar o app como música, e não como toque de teclado.
function acordaIOS() {
  if (!IOS || window.webkit?.messageHandlers?.caixote) return;
  if (!mudo) {
    mudo = new Audio(URL.createObjectURL(new Blob([wav([new Float32Array(22050)], 22050, 16)], { type: "audio/wav" })));
    mudo.loop = true;
    mudo.setAttribute("playsinline", "");
  }
  if (mudo.paused) mudo.play().catch((e) => anota("áudio de apoio: " + e.name));
}

let ligando = null;
// Precisa ser chamada dentro de um toque: é quando o navegador libera o som.
export function liga() {
  if (!ctx) {
    sessao(mic ? "play-and-record" : "playback");
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return Promise.reject(new Error("Este navegador não tem áudio. Atualize o Safari ou o Chrome."));
    ctx = new AC({ latencyHint: "interactive" });
    ctx.onstatechange = () => ctx && anota("contexto " + ctx.state);
  }
  if (ctx.state !== "running") ctx.resume().catch((e) => anota("resume: " + e.message));
  return (ligando ||= abreMotor().catch((e) => {
    ligando = null;
    modo = null;
    anota("falhou: " + e.message);
    throw e;
  }));
}
async function abreMotor() {
  modo = "ligando";
  for (let i = 0; i < 30 && ctx.state !== "running"; i++) await espera(50);
  if (ctx.state !== "running") throw new Error("O aparelho ainda não liberou o som. Toque em Tocar mais uma vez.");
  const t = ctx.currentTime;
  await espera(120);
  if (ctx.currentTime === t) {
    // Falha conhecida do iOS: o contexto diz que toca, mas está parado.
    anota("relógio parado, reiniciando");
    await ctx.suspend().catch(() => {});
    await ctx.resume().catch(() => {});
  }
  if (new URLSearchParams(location.search).get("motor") !== "reserva")
    try {
      no = await ligaDireto();
      modo = "direto";
      return anota("usando o motor direto");
    } catch (e) {
      anota("motor direto: " + e.message);
    }
  await troca();
}
// Liga o som em qualquer primeiro toque; no iOS só vale ao soltar o dedo.
export function destrava() {
  acordaIOS();
  if (!ctx || ctx.state !== "running" || !ligando) liga().catch(() => {});
}
if (globalThis.addEventListener) for (const ev of ["touchend", "pointerup", "click", "keydown"]) addEventListener(ev, destrava, { capture: true, passive: true });
globalThis.document?.addEventListener("visibilitychange", () => document.hidden && !E.tocando && mudo?.pause());

export const manda = (m) => no?.manda(m);
ouve("projeto", () => manda({ t: "projeto", p: E.p }));
ouve("sample-fora", (id) => manda({ t: "tira-sample", id }));
ouve("sample", (s) => manda({ t: "sample", id: s.id, s: { sr: s.sr, canais: s.canais } }));

plugins.ligaMotor(async (src, id) => {
  if (!ligando) return;
  await ligando;
  await no.modulo(src);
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
    picos.vis = m.vis;
    avisa("pos");
  } else if (m.t === "erro") avisa("caixa-erro", m);
  else if (m.t === "rec") partes.push(m);
  else if (m.t === "nota") avisa("nota-viva", m);
  else if (m.t === "teste") teste?.d.push(m.d);
  else if (m.t === "teste-fim") teste?.fim();
}

// ── transporte ──
export async function toca() {
  const lento = setTimeout(() => avisa("aviso", "Ligando o som…"), 700);
  await liga().finally(() => clearTimeout(lento));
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
  if (!no) await liga();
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
    if (window.claude) throw Object.assign(new Error("Microfone bloqueado nesta página."), { semMic: true });
    throw new Error("O microfone não foi liberado. No iPhone, libere em Ajustes, Caixote, Microfone.");
  }
  const f = ctx.createMediaStreamSource(fluxo);
  f.connect(no.entrada);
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
export async function renderiza({ so = null, de = 0, ate = fimMusica(), cauda = 2.5, sr = 44100, andou } = {}) {
  if (ate <= de) throw new Error("A música está vazia. Crie um clipe antes de exportar.");
  const seg = ((ate - de) * 60) / E.p.bpm + cauda;
  const p = JSON.parse(JSON.stringify(E.p));
  if (so) for (const t of p.trilhas) if (t.tipo !== "bus") (t.mudo = t.id !== so), (t.solo = false);
  const ids = samplesDe(p);
  const samples = [...E.samples].filter(([id]) => ids.has(id)).map(([id, s]) => [id, { sr: s.sr, canais: s.canais }]);
  const o = await oficina(sr, { projeto: p, samples, de });
  try {
    o.ouve((m) => {
      if (m.t === "__anda") andou?.(m.f);
      else if (m.t === "erro") avisa("caixa-erro", m);
    });
    const fim = o.quando("__fim");
    o.w.postMessage({ t: "__tudo", n: Math.ceil(seg * sr) });
    return { sr, canais: (await fim).r };
  } finally {
    o.w.terminate();
  }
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

// Bipe direto na saída, sem passar pelo motor: separa problema do aparelho de problema do app.
export async function bipe() {
  acordaIOS();
  const p = liga();
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  g.gain.value = 0.25;
  o.frequency.value = 660;
  o.connect(g).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + 0.6);
  await p;
}
