// Plugins: um arquivo de texto com manifesto + código. Instala por arquivo, texto colado ou link.
import { bd, defs, mod, novoId } from "./estado.js";

export const API = 1;
const NOME = /^[a-z0-9][a-z0-9-]{1,39}$/;

// Separa o manifesto (JSON no primeiro comentário) do código, sem executar nada.
export function analisa(texto) {
  if (texto.length > 400_000) throw new Error("Arquivo grande demais para um plugin (máximo 400 KB).");
  texto = texto.replace(/^\uFEFF/, "").trim();
  const cerca = texto.match(/```(?:js|javascript|json)?\s*\n([\s\S]*?)```/);
  if (cerca) texto = cerca[1].trim();
  if (texto[0] === "{") return cadeia(JSON.parse(texto));
  const m = texto.match(/^\/\*\s*caixa\s*([\s\S]*?)\*\//);
  if (!m) throw new Error("Não achei o manifesto. O arquivo precisa começar com /* caixa { … } */.");
  let f;
  try {
    f = JSON.parse(m[1]);
  } catch (e) {
    throw new Error("O manifesto não é um JSON válido: " + e.message);
  }
  const codigo = texto.slice(m[0].length);
  if (!NOME.test(f.id || "")) throw new Error("O id deve ter só letras minúsculas, números e hífen.");
  if (!f.nome || typeof f.nome !== "string") throw new Error("Falta o nome do plugin.");
  if (!["instrumento", "efeito"].includes(f.tipo)) throw new Error('O tipo deve ser "instrumento" ou "efeito".');
  if ((f.api || 1) > API) throw new Error("Este plugin pede uma versão mais nova do Caixote.");
  if (!Array.isArray(f.params) || f.params.length > 40) throw new Error("params precisa ser uma lista de até 40 itens.");
  const vistos = new Set();
  const params = f.params.map((p) => {
    if (!/^[A-Za-z]\w{0,23}$/.test(p.id || "") || p.id in {}) throw new Error("Parâmetro com id inválido: " + p.id);
    if (vistos.has(p.id)) throw new Error("Parâmetro repetido: " + p.id);
    vistos.add(p.id);
    const base = { id: p.id, nome: String(p.nome || p.id).slice(0, 30) };
    if (Array.isArray(p.opcoes)) {
      if (p.opcoes.length < 2) throw new Error(p.id + " precisa de pelo menos duas opções.");
      const def = Number.isInteger(p.def) && p.def >= 0 && p.def < p.opcoes.length ? p.def : 0;
      return { ...base, opcoes: p.opcoes.map((o) => String(o).slice(0, 24)), def };
    }
    const [min, max] = [Number(p.min), Number(p.max)];
    if (!(min < max) || !isFinite(max - min)) throw new Error(p.id + ": min precisa ser menor que max.");
    if (p.curva === "exp" && min <= 0) throw new Error(p.id + ": curva exp exige min maior que zero.");
    const def = Math.min(max, Math.max(min, Number(p.def ?? min) || 0));
    return { ...base, min, max, def, un: String(p.un || "").slice(0, 6), curva: p.curva === "exp" ? "exp" : undefined };
  });
  if (!/class\s+Plugin\b/.test(codigo)) throw new Error("Falta a classe chamada Plugin.");
  const presets = {};
  for (const [k, v] of Object.entries(f.presets || {})) {
    presets[String(k).slice(0, 30)] = Object.fromEntries(params.filter((p) => typeof v?.[p.id] === "number").map((p) => [p.id, v[p.id]]));
  }
  const txt = (x, n) => String(x || "").slice(0, n);
  return {
    classe: "plugin",
    manifesto: { id: "x:" + f.id, nome: txt(f.nome, 30), tipo: f.tipo, autor: txt(f.autor, 40), versao: txt(f.versao || "1.0", 12), desc: txt(f.desc, 160), params, presets },
    codigo,
    texto,
  };
}

// Só o necessário fica visível para o código do plugin.
const TAPA = ["self", "globalThis", "registerProcessor", "port", "fetch", "XMLHttpRequest", "WebSocket", "indexedDB", "importScripts", "postMessage", "Worker", "navigator", "CX", "Function"];
function embrulha(pl) {
  if (/\bimport\s*\(|^\s*(import|export)\b/m.test(pl.codigo)) throw new Error("Plugins não podem importar outros arquivos.");
  return `{const __c=globalThis.CX;__c.caixa(${JSON.stringify(pl.manifesto)},((util,${TAPA.join(",")})=>{"use strict";\n${pl.codigo}\n;return Plugin})(__c.util))}`;
}

export const LIMPA = `for(let o=self;o&&o!==Object.prototype;o=Object.getPrototypeOf(o))for(const k of ['fetch','XMLHttpRequest','WebSocket','WebSocketStream','WebTransport','EventSource','indexedDB','caches','importScripts','Worker','BroadcastChannel','navigator'])try{delete o[k]}catch{}\n`;

let base; // texto de caixas.js, necessário no teste isolado
// Roda o plugin num Worker descartável, sem rede nem banco, antes de aceitar.
export async function testa(pl) {
  const src = embrulha(pl);
  base ||= await (await fetch(new URL("../caixas.js", import.meta.url))).text();
  const prova = `
const def=CX.defs.get(${JSON.stringify(pl.manifesto.id)}),sr=48000,r={avisos:[]};
const testar=(x)=>{const host={sr,bpm:120,beat:0,sample:()=>null},p={};
for(const q of def.params)p[q.id]=x===null?q.def:CX.valor(q,x);
const i=new def.Classe(sr,host);if(typeof i.process!=='function')throw Error('Falta o método process.');
if(def.tipo==='instrumento'&&(typeof i.nota!=='function'||typeof i.solta!=='function'))throw Error('Instrumento precisa de nota() e solta().');
const L=new Float32Array(128),R=new Float32Array(128);let pico=0,ms=0;
if(def.tipo==='instrumento'){i.nota(48,.8);i.nota(60,.8);i.nota(67,.8)}
for(let b=0;b<375;b++){for(let k=0;k<128;k++){const v=def.tipo==='efeito'?.4*Math.sin((b*128+k)*.05)*((b%94)<47?1:.1):0;L[k]=R[k]=v}
if(b===190&&def.tipo==='instrumento'){i.solta(48);i.solta(60);i.solta(67)}
const t=performance.now();i.process(L,R,0,50,p);i.process(L,R,50,128,p);ms+=performance.now()-t;host.beat+=128/24000;
for(let k=0;k<128;k++){const a=Math.max(Math.abs(L[k]),Math.abs(R[k]));if(!(a<64))throw Error('Gerou som inválido ou alto demais'+(x===null?'':' com os botões no '+(x?'máximo':'mínimo'))+'.');if(a>pico)pico=a}}
return{pico,cpu:ms/10}};
const n=testar(null);testar(0);testar(1);r.cpu=n.cpu;r.pico=n.pico;
if(n.pico<.0005)r.avisos.push('Com os valores iniciais ele não emite som.');
if(n.pico>4)r.avisos.push('Sai bem alto; baixe o volume antes de usar.');
if(n.cpu>15)r.avisos.push('É pesado e pode falhar em celulares simples.');
postMessage({ok:r})`;
  const url = URL.createObjectURL(new Blob([LIMPA, base, "\ntry{", src, prova, "}catch(e){postMessage({erro:String(e&&e.message||e)})}"], { type: "text/javascript" }));
  const w = new Worker(url);
  try {
    return await new Promise((ok, erro) => {
      const t = setTimeout(() => erro(new Error("O plugin travou no teste (passou de 8 segundos).")), 8000);
      w.onmessage = (e) => (clearTimeout(t), e.data.erro ? erro(new Error(e.data.erro)) : ok(e.data.ok));
      w.onerror = (e) => (clearTimeout(t), e.preventDefault(), erro(new Error("Erro no código: " + (e.message || "sintaxe inválida"))));
    });
  } finally {
    w.terminate();
    URL.revokeObjectURL(url);
  }
}

export const instalados = new Map();
let carregaNoMotor = async () => {};
export const ligaMotor = (f) => (carregaNoMotor = f);
export const fontes = () => [...instalados].map(([id, pl]) => [id, embrulha(pl)]);

function registra(pl) {
  // Na página só entra o manifesto; o código do plugin roda apenas no worklet.
  globalThis.CX.caixa(structuredClone({ ...pl.manifesto, instalado: true }), null);
  instalados.set(pl.manifesto.id, pl);
}
export async function carregaInstalados() {
  for (const { texto } of await bd.todos("plugins"))
    try {
      registra(analisa(texto));
    } catch (e) {
      console.warn("plugin ignorado", e);
    }
}
export async function instala(pl) {
  if (pl.classe === "cadeia") {
    await bd.poe("cadeias", pl.id, pl);
    return pl;
  }
  await bd.poe("plugins", pl.manifesto.id, { texto: pl.texto });
  registra(pl);
  await carregaNoMotor(embrulha(pl), pl.manifesto.id);
  return pl;
}
export async function remove(id) {
  await bd.tira("plugins", id);
  instalados.delete(id);
  defs.delete(id);
}

export async function baixa(link) {
  let u;
  try {
    u = new URL(link.trim());
  } catch {
    throw new Error("Isso não parece um link.");
  }
  if (u.protocol !== "https:") throw new Error("Use um link https.");
  const m = u.hostname === "github.com" && u.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
  if (m) u = new URL(`https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`);
  let r;
  try {
    r = await fetch(u, { credentials: "omit", referrerPolicy: "no-referrer" });
  } catch {
    throw new Error("Não consegui abrir o link daqui. Copie o texto do plugin e use Colar.");
  }
  if (!r.ok) throw new Error("O link respondeu com erro " + r.status + ".");
  return r.text();
}

// ── cadeias: uma sequência de caixas com seus ajustes, salva como arquivo ──
function cadeia(j) {
  if (j.classe !== "cadeia" || !Array.isArray(j.caixas) || j.caixas.length > 24) throw new Error("Este JSON não é uma cadeia do Caixote.");
  const caixas = j.caixas.map((c) => ({
    tipo: String(c.tipo),
    on: c.on !== false,
    p: Object.fromEntries(Object.entries(c.p || {}).filter(([k, v]) => /^\w{1,24}$/.test(k) && Number.isFinite(v))),
  }));
  return { classe: "cadeia", api: 1, id: NOME.test(j.id || "") ? j.id : "c-" + novoId(), nome: String(j.nome || "Cadeia").slice(0, 40), caixas };
}
export const deTrilha = (t, nome) =>
  cadeia({ classe: "cadeia", nome, caixas: [t.inst, ...t.fx].filter(Boolean).map((m) => ({ tipo: m.tipo, on: m.on, p: m.p })) });
export const faltando = (c) => c.caixas.filter((x) => !defs.has(x.tipo)).map((x) => x.tipo.replace("x:", ""));
export function aplica(c, t) {
  const ms = c.caixas.filter((x) => defs.has(x.tipo)).map((x) => ({ ...mod(x.tipo, x.p), on: x.on }));
  const inst = ms.find((m) => defs.get(m.tipo).tipo === "instrumento");
  if (inst && t.inst && !!defs.get(inst.tipo).bateria === (t.tipo === "bateria")) t.inst = inst;
  t.fx = ms.filter((m) => defs.get(m.tipo).tipo === "efeito");
}

export const GUIA = `Escreva um plugin para o Caixote, um estúdio de música para celular. Responda só com o arquivo, num bloco de código.

Formato: um único arquivo JavaScript que começa com o manifesto em JSON dentro de um comentário e define a classe Plugin.

/* caixa
{
  "id": "meu-tremor", "nome": "Meu tremor", "tipo": "efeito", "versao": "1.0", "autor": "", "desc": "O que faz, em uma linha",
  "params": [
    { "id": "vel", "nome": "Velocidade", "min": 0.1, "max": 20, "def": 5, "un": "Hz", "curva": "exp" },
    { "id": "forma", "nome": "Forma", "opcoes": ["Seno", "Quadrada"], "def": 0 }
  ],
  "presets": { "Lento": { "vel": 1 } }
}
*/
class Plugin {
  constructor(sr, host) { this.sr = sr; this.host = host; this.f = 0; }
  // efeito: altera L e R no lugar, só de i = de até i < ate
  process(L, R, de, ate, p) {
    for (let i = de; i < ate; i++) {
      this.f = (this.f + p.vel / this.sr) % 1;
      const g = p.forma === 0 ? 0.5 + 0.5 * Math.sin(util.TAU * this.f) : this.f < 0.5 ? 1 : 0;
      L[i] *= g; R[i] *= g;
    }
  }
}

Regras:
- tipo "instrumento" precisa também de nota(n, v) e solta(n): n é a nota MIDI e v vai de 0 a 1. Em process ele SOMA o som em L e R. Faça pelo menos 6 vozes e um envelope para não estalar.
- p traz os valores já convertidos; parâmetro com "opcoes" chega como índice inteiro. "curva": "exp" exige min maior que 0.
- host.sr, host.bpm e host.beat (posição em tempos) ficam disponíveis.
- util tem: TAU, limita(x,a,b), freq(nota), db(dB), onda(tipo,fase,passo) com 0 serra, 1 quadrada, 2 triângulo, 3 seno; new util.Filtro(sr) com ajusta(hz,q) e passa(x,modo) (0 grave, 1 agudo, 2 banda, 3 rejeita); new util.Envelope(sr) com abre(), fecha(), passo(a,d,s,r) e .fase (0 = parado); new util.Linha(amostras) com poe(x) e le(atraso).
- Sem import, rede, DOM nem temporizadores. Crie arrays só no construtor. Evite saída acima de 1.

O plugin que eu quero: `;
