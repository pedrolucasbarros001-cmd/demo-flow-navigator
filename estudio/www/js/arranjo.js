// Linha do tempo: trilhas, clipes, laço e cabeçote.
import { E, trilhaSel, clipeSel, mudou, ouve, avisa, novoId, trilha, mod, CORES, defs, fimMusica } from "./estado.js";
import { $, h, bt, bic, tela, gestos, onda, FONTE, folha, lista, pedeTexto, campo, avisar, escolheArquivo, tenta } from "./ui.js";
import * as audio from "./audio.js";
import { importaAudio, exporta } from "./arquivos.js";

const RH = 60;
const TOPO = 28;
const v = { px: 22, x: 0, y: 0 };
let pinta;
let cab;
let barra;
let dica;

export const compasso = () => 4;
const snap = (b) => {
  const g = v.px > 60 ? 0.25 : v.px > 30 ? 0.5 : 1;
  return Math.round(b / g) * g;
};
const beat = (x) => (x + v.x) / v.px;
const rola = (dx, dy) => {
  v.x = Math.max(0, v.x + dx);
  v.y = Math.max(0, Math.min(Math.max(0, E.p.trilhas.length * RH + 70 - (pinta.h - TOPO)), v.y + dy));
  cab.style.transform = `translateY(${-v.y}px)`;
  pinta();
};
const linha = (y) => (y < TOPO ? -1 : Math.floor((y - TOPO + v.y) / RH));
const acha = (x, y) => {
  const t = E.p.trilhas[linha(y)];
  const b = beat(x);
  const c = t && [...t.clipes].reverse().find((k) => b >= k.ini && b < k.ini + k.dur);
  return { t, c, b };
};

export function monta() {
  const c = h("canvas", { "aria-label": "Linha do tempo" });
  cab = h("div");
  dica = h("div", { className: "dica" });
  barra = h("div", { className: "barra", hidden: true });
  const cx = h("div", { id: "cabecas" }, cab, h("div", { className: "canto", style: "top:0" }));
  $("palco").append(h("div", { className: "grade" }, cx, h("div", { className: "tela" }, c, dica)), barra);
  gestos(cx, { rola: (_, dy) => rola(0, dy), toque: (x, y) => tocaCabeca(cx, x, y) });
  pinta = tela(c, desenha);
  gestos(c, {
    rola,
    zoom(f, x) {
      const b = beat(x);
      v.px = Math.max(4, Math.min(160, v.px * f));
      v.x = Math.max(0, b * v.px - x);
      pinta();
    },
    pega(x, y) {
      if (y < TOPO) return pegaRegua(x);
      const { t, c: k } = acha(x, y);
      if (!k || k.id !== E.clipe) return null;
      const borda = (k.ini + k.dur) * v.px - v.x;
      const inicio = k.ini * v.px - v.x;
      if (x > borda - Math.min(26, (borda - inicio) / 3)) return redimensiona(k, x);
      if (k.sample && x < inicio + Math.min(20, (borda - inicio) / 4)) return apara(k, x);
      return arrasta(t, k, x);
    },
    toque(x, y) {
      if (y < TOPO) return audio.vai(snap(beat(x)));
      const { t, c: k } = acha(x, y);
      if (!t) return;
      E.tr = t.id;
      E.clipe = k?.id || null;
      avisa("selecao");
    },
    duplo(x, y) {
      if (y < TOPO) return;
      const { t, c: k, b } = acha(x, y);
      if (!t) return;
      E.tr = t.id;
      if (k) {
        E.clipe = k.id;
        return avisa("ir", "editar");
      }
      if (t.tipo === "audio") return tenta(() => importaAudio(t, Math.floor(b / 4) * 4))();
      if (t.tipo === "bus") return avisar("Um grupo não tem clipes: ele junta o som de outras trilhas.");
      novoClipe(t, Math.floor(b / 4) * 4);
    },
  });
  ouve("projeto", refaz);
  ouve("selecao", refaz);
  ouve("pos", () => {
    // acompanha o cabeçote enquanto toca
    const x = E.pos * v.px - v.x;
    if (E.tocando && (x > pinta.w * 0.85 || x < 0)) v.x = Math.max(0, E.pos * v.px - pinta.w * 0.15);
    pinta();
  });
}
export function novoClipe(t, ini) {
  const prox = Math.min(...t.clipes.filter((k) => k.ini > ini).map((k) => k.ini), Infinity);
  const k = { id: novoId(), ini, dur: Math.max(1, Math.min(4, prox - ini)), laco: 4, notas: [] };
  t.clipes.push(k);
  E.tr = t.id;
  E.clipe = k.id;
  mudou();
  avisa("selecao");
  return k;
}
function pegaRegua(x0) {
  const a = snap(beat(x0));
  return {
    move(x) {
      const b = snap(beat(x));
      if (a !== b) E.p.laco = { on: true, ini: Math.max(0, Math.min(a, b)), fim: Math.max(a, b) };
      pinta();
    },
    solta: mudou,
  };
}
const arrasta = (t, k, x0) => {
  const ini = k.ini;
  let de = t;
  return {
    move(x, y) {
      k.ini = Math.max(0, snap(ini + (x - x0) / v.px));
      const p = E.p.trilhas[linha(y)];
      if (p && p !== de && p.tipo === de.tipo) {
        de.clipes = de.clipes.filter((c) => c !== k);
        p.clipes.push(k);
        de = p;
        E.tr = p.id;
      }
      pinta();
    },
    solta: () => (mudou(), avisa("selecao")),
  };
};
const redimensiona = (k, x0) => {
  const d = k.dur;
  return {
    move(x) {
      k.dur = Math.max(0.25, snap(k.ini + d + (x - x0) / v.px) - k.ini);
      if (k.sample && !k.volta) k.dur = Math.min(k.dur, duraMax(k));
      pinta();
    },
    solta: mudou,
  };
};
const apara = (k, x0) => {
  const o = { ini: k.ini, dur: k.dur, corte: k.corte || 0 };
  const seg = 60 / E.p.bpm;
  return {
    move(x) {
      let ini = snap(o.ini + (x - x0) / v.px);
      ini = Math.max(0, o.ini - o.corte / seg, Math.min(ini, o.ini + o.dur - 0.25));
      Object.assign(k, { ini, dur: o.dur - (ini - o.ini), corte: o.corte + (ini - o.ini) * seg });
      pinta();
    },
    solta: mudou,
  };
};
export function duraMax(k) {
  const s = E.samples.get(k.render || k.sample);
  return s ? ((s.canais[0].length / s.sr - (k.corte || 0)) * E.p.bpm) / 60 : k.dur;
}

function desenha(x, w, alt) {
  x.fillStyle = "#0e2f35";
  x.fillRect(0, 0, w, alt);
  const fim = beat(w);
  E.p.trilhas.forEach((t, i) => {
    const y = TOPO + i * RH - v.y;
    if (y > alt || y + RH < TOPO) return;
    x.fillStyle = t.id === E.tr ? "#164048" : i % 2 ? "#0f343a" : "#113940";
    x.fillRect(0, y, w, RH - 1);
  });
  const passo = v.px > 14 ? 1 : 4;
  for (let b = Math.floor(v.x / v.px / passo) * passo; b < fim; b += passo) {
    x.fillStyle = b % 4 === 0 ? "#2b626b" : "#1b4850";
    x.fillRect(b * v.px - v.x, TOPO, 1, alt);
  }
  for (const [i, t] of E.p.trilhas.entries()) {
    const y = TOPO + i * RH - v.y + 3;
    if (y > alt || y + RH < TOPO) continue;
    for (const k of t.clipes) {
      const a = k.ini * v.px - v.x;
      const l = k.dur * v.px - 1;
      if (a > w || a + l < 0) continue;
      const sel = k.id === E.clipe;
      const H = RH - 7;
      x.save();
      x.beginPath();
      x.roundRect(a, y, l, H, 6);
      x.clip();
      x.globalAlpha = k.mudo || t.mudo ? 0.4 : 1;
      x.fillStyle = t.cor;
      x.fillRect(a, y, l, H);
      x.fillStyle = "#1c1206cc";
      if (k.notas) {
        const ns = k.notas.map((n) => n.n);
        const lo = Math.min(...ns);
        const f = Math.max(...ns) - lo + 1;
        const hn = Math.max(2, Math.min(5, (H - 12) / f));
        const laco = k.laco || k.dur;
        for (let b = 0; b < k.dur; b += laco) {
          if (b) x.fillRect(a + b * v.px, y, 1, H);
          for (const n of k.notas) if (n.t < laco) x.fillRect(a + (b + n.t) * v.px, y + H - 6 - ((n.n - lo + 1) / f) * (H - 12), Math.max(2, Math.min(n.d, laco - n.t) * v.px - 1), hn);
        }
      } else {
        const s = E.samples.get(k.render || k.sample);
        if (s) onda(x, s, k.corte || 0, (k.corte || 0) + (k.dur * 60) / E.p.bpm, a, y + 4, l, H - 8);
        else (x.font = "13px " + FONTE), x.fillText("áudio não encontrado", a + 8, y + 30);
      }
      x.restore();
      if (sel) {
        x.strokeStyle = "#fff3dc";
        x.lineWidth = 2.5;
        x.beginPath();
        x.roundRect(a, y, l, H, 6);
        x.stroke();
        x.fillStyle = "#fff3dc";
        x.fillRect(a + l - 9, y + 14, 4, H - 28);
        if (k.sample) x.fillRect(a + 5, y + 14, 4, H - 28);
      }
    }
  }
  x.fillStyle = "#0a262b";
  x.fillRect(0, 0, w, TOPO);
  const { laco } = E.p;
  if (laco.fim > laco.ini) {
    x.fillStyle = laco.on ? "#ffc53d" : "#2b626b";
    x.fillRect(laco.ini * v.px - v.x, TOPO - 6, (laco.fim - laco.ini) * v.px, 6);
  }
  x.fillStyle = "#a9c6c4";
  x.font = "13px " + FONTE;
  const cada = v.px * 4 < 26 ? 4 : v.px * 4 < 50 ? 2 : 1;
  for (let c = Math.floor(beat(0) / 4 / cada) * cada; c * 4 < fim; c += cada) x.fillText(c + 1, c * 4 * v.px - v.x + 4, 16);
  const p = E.pos * v.px - v.x;
  x.fillStyle = "#fff3dc";
  x.fillRect(p - 1, 0, 2, alt);
  x.beginPath();
  x.moveTo(p - 7, 0);
  x.lineTo(p + 7, 0);
  x.lineTo(p, 10);
  x.fill();
}

function tocaCabeca(cx, x, y) {
  const r = cx.getBoundingClientRect();
  const alvo = document.elementsFromPoint(r.left + x, r.top + y).find((e) => e.dataset?.f);
  if (!alvo) return;
  const t = E.p.trilhas.find((k) => k.id === alvo.dataset.t);
  if (alvo.dataset.f === "mais") return novaTrilha();
  if (alvo.dataset.f === "mudo") (t.mudo = !t.mudo), mudou();
  else if (alvo.dataset.f === "solo") (t.solo = !t.solo), mudou();
  else if (E.tr === t.id) opcoesTrilha(t);
  else (E.tr = t.id), (E.clipe = null), avisa("selecao");
}
function refaz() {
  // Os toques passam por tocaCabeca; o onclick com detail 0 atende o teclado e leitores de tela.
  const tecla = (e) => {
    if (e.detail !== 0) return;
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    const c = $("cabecas").getBoundingClientRect();
    tocaCabeca($("cabecas"), r.left + r.width / 2 - c.left, r.top + r.height / 2 - c.top);
  };
  const b = (t, f, txt, rot) => {
    const e = h("button", { type: "button", "aria-pressed": String(t[f]), "aria-label": rot + " " + t.nome, onclick: tecla }, txt);
    e.dataset.f = f;
    e.dataset.t = t.id;
    return e;
  };
  cab.replaceChildren(
    ...E.p.trilhas.map((t) => {
      const e = h("div", { className: "cab" + (t.id === E.tr ? " sel" : ""), style: `--cor:${t.cor}` }, h("b", {}, t.nome), h("span", {}, b(t, "mudo", "M", "Silenciar"), b(t, "solo", "S", "Solo")));
      e.dataset.f = "sel";
      e.dataset.t = t.id;
      return e;
    }),
    (() => {
      const e = h("button", { type: "button", id: "mais-trilha", className: "forte", onclick: (ev) => ev.detail === 0 && novaTrilha() }, "+ Trilha");
      e.dataset.f = "mais";
      return e;
    })(),
  );
  const k = clipeSel();
  barra.hidden = !k;
  if (k) barra.replaceChildren(...acoesClipe(k));
  dica.textContent = !E.p.trilhas.length
    ? "Toque em + Trilha para começar."
    : k
      ? ""
      : E.p.trilhas.every((t) => !t.clipes.length)
        ? "Dois toques numa trilha criam um clipe. Pinça dá zoom."
        : "";
  if (pinta.h) rola(0, 0);
  pinta();
}

function acoesClipe(k) {
  const t = trilhaSel();
  return [
    bt("Editar", () => avisa("ir", "editar"), { className: "forte" }),
    bt("Duplicar", () => {
      const n = { ...structuredClone(k), id: novoId(), ini: k.ini + k.dur };
      t.clipes.push(n);
      E.clipe = n.id;
      mudou();
      avisa("selecao");
    }),
    bt("Cortar aqui", () => {
      const p = E.pos - k.ini;
      if (p <= 0.02 || p >= k.dur - 0.02) return avisar("Leve o cabeçote para dentro do clipe e corte de novo.");
      t.clipes.push(...corta(k, p));
      t.clipes = t.clipes.filter((c) => c !== k);
      E.clipe = null;
      mudou();
      avisa("selecao");
    }),
    bt(k.mudo ? "Ativar" : "Silenciar", () => ((k.mudo = !k.mudo), mudou())),
    bt("Repetir trecho", () => ((E.p.laco = { on: true, ini: k.ini, fim: k.ini + k.dur }), mudou())),
    bt("Apagar", () => ((t.clipes = t.clipes.filter((c) => c !== k)), (E.clipe = null), mudou(), avisa("selecao")), { className: "perigo" }),
  ];
}
export function corta(k, p) {
  const a = { ...structuredClone(k), id: novoId(), dur: p };
  const b = { ...structuredClone(k), id: novoId(), ini: k.ini + p, dur: k.dur - p };
  if (k.sample) {
    b.corte = (k.corte || 0) + (p * 60) / E.p.bpm;
    a.fadeS = b.fadeE = 0;
  } else {
    // desenrola a repetição para cada metade guardar só o que toca nela
    const laco = k.laco || k.dur;
    const ns = [];
    for (let o = 0; o < k.dur; o += laco) for (const n of k.notas) if (n.t < laco && o + n.t < k.dur) ns.push({ ...n, t: o + n.t });
    a.notas = ns.filter((n) => n.t < p - 1e-6).map((n) => ({ ...n, d: Math.min(n.d, p - n.t) }));
    b.notas = ns.filter((n) => n.t >= p - 1e-6).map((n) => ({ ...n, t: Math.max(0, n.t - p) }));
    a.laco = a.dur;
    b.laco = b.dur;
  }
  return [a, b];
}

export function criaTrilha(tipo, extra) {
  const nomes = { notas: "Instrumento", bateria: "Bateria", audio: "Áudio", bus: "Grupo" };
  const n = E.p.trilhas.filter((t) => t.tipo === tipo).length + 1;
  const t = trilha(tipo, { nome: nomes[tipo] + " " + n, cor: CORES[E.p.trilhas.length % CORES.length], ...extra });
  E.p.trilhas.push(t);
  E.tr = t.id;
  E.clipe = null;
  return t;
}
const pronta = (tipo, extra) => {
  criaTrilha(tipo, extra);
  mudou();
  avisa("selecao");
  rola(0, 1e6);
};
export function novaTrilha() {
  const insts = [...defs.values()].filter((d) => d.tipo === "instrumento" && !d.bateria);
  lista("Nova trilha", [
    { nome: "Bateria", desc: "Grade de passos e pads", f: () => pronta("bateria", { inst: mod("kit") }) },
    { nome: "Áudio", desc: "Grave o microfone ou importe um arquivo", f: () => pronta("audio") },
    { nome: "Grupo", desc: "Junta trilhas para receberem os mesmos efeitos", f: () => pronta("bus") },
    { grupo: "Instrumentos" },
    ...insts.map((d) => ({ nome: d.nome, desc: d.desc, f: () => pronta("notas", { nome: d.nome, inst: mod(d.id) }) })),
  ]);
}
export function opcoesTrilha(t) {
  const i = E.p.trilhas.indexOf(t);
  const nome = h("input", { value: t.nome, maxLength: 30, id: "nome-trilha", onchange: () => ((t.nome = nome.value.trim() || t.nome), mudou()) });
  const move = (d) => () => {
    E.p.trilhas.splice(i, 1);
    E.p.trilhas.splice(i + d, 0, t);
    mudou();
    fl.close();
  };
  const cores = h("div", { className: "cores" });
  const pintaCores = () =>
    cores.replaceChildren(...CORES.map((c, n) => bt("", () => ((t.cor = c), mudou(), pintaCores()), { style: `--c:${c}`, "aria-label": "Cor " + (n + 1), "aria-pressed": String(t.cor === c) })));
  pintaCores();
  const fl = folha(
    "Trilha",
    campo("Nome", nome),
    cores,
    h("div", { className: "dois" }, bt("Subir", move(-1), { disabled: i === 0 }), bt("Descer", move(1), { disabled: i === E.p.trilhas.length - 1 })),
    bt("Duplicar trilha", () => {
      const n = structuredClone(t);
      const ids = {};
      n.id = novoId();
      n.nome = (t.nome + " cópia").slice(0, 30);
      for (const c of n.clipes) c.id = novoId();
      for (const m of [n.inst, ...n.fx].filter(Boolean)) m.id = ids[m.id] = novoId();
      for (const a of n.autos) a.alvo = a.alvo.replace(/^[^:]+/, (x) => ids[x] || x);
      E.p.trilhas.splice(i + 1, 0, n);
      E.tr = n.id;
      mudou();
      fl.close();
      avisa("selecao");
    }),
    t.tipo !== "bus" && bt("Exportar só esta trilha (WAV)", () => (fl.close(), exporta({ so: t }))),
    bt("Apagar trilha", () => {
      E.p.trilhas = E.p.trilhas.filter((x) => x !== t);
      for (const x of E.p.trilhas) if (x.saida === t.id) x.saida = "";
      E.tr = E.p.trilhas[Math.max(0, i - 1)]?.id || null;
      E.clipe = null;
      mudou();
      fl.close();
      avisa("selecao");
      avisar("Trilha apagada. Desfazer traz de volta.");
    }, { className: "perigo" }),
  );
}
