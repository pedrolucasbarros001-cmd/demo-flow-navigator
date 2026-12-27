// Tela do Afina: painel ao vivo (visor, velocidade, teclado de notas) e modo gráfico (nota por nota).
import { E, mudou, ouve, avisa, defs, mod, clipeSel } from "./estado.js";
import { h, bt, knob, tela, gestos, onda, nomeNota, NOTAS, FONTE, avisar, tenta, deslize } from "./ui.js";
import * as audio from "./audio.js";

const { Altura, Graos } = globalThis.CX;
const MODOS = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 4, 7, 9], [0, 3, 5, 7, 10]];
const mascara = (tom, esc) => MODOS[esc].reduce((m, n) => m | (1 << ((n + tom) % 12)), 0);
const PRETAS = [1, 3, 6, 8, 10];

// Coloca o Afina na trilha (antes dos outros efeitos) ou devolve o que já está lá.
export function poeAfina(t) {
  let m = t.fx.find((x) => x.tipo === "afina");
  if (!m) {
    m = mod("afina");
    t.fx.unshift(m);
    mudou();
  }
  return m;
}

// ── painel ao vivo ──
let visor = null;
ouve("pos", () => visor?.());
export function painel(m, t, refaz) {
  const d = defs.get("afina");
  const P = (id) => d.params.find((p) => p.id === id);
  const v = (id) => m.p[id] ?? P(id).def;
  const manda = (id, x) => ((m.p[id] = x), audio.manda({ t: "param", tr: t.id, mod: m.id, par: id, v: x }));
  const esc = (id) => {
    const s = h("select", { id: `${m.id}-${id}`, "aria-label": P(id).nome }, P(id).opcoes.map((o, k) => h("option", { value: k }, o)));
    s.value = v(id);
    s.onchange = () => {
      m.p[id] = +s.value;
      if (id !== "voz" && v("escala") < 5) m.p.notas = mascara(v("tom"), v("escala"));
      mudou();
      refaz();
    };
    return h("label", { className: "campo" }, h("span", {}, P(id).nome), s);
  };
  const gira = (id, grande) => {
    const k = knob(P(id), v(id), (x) => manda(id, x), () => mudou());
    if (grande) k.classList.add("grande");
    return k;
  };
  const teclas = NOTAS.map((nome, n) => {
    const b = h("button", { type: "button", className: PRETAS.includes(n) ? "p" : "b", "aria-pressed": String(!!((v("notas") >> n) & 1)), "aria-label": nome, onclick: () => {
      m.p.notas = v("notas") ^ (1 << n);
      m.p.escala = 5;
      mudou();
      refaz();
    } }, nome);
    return b;
  });
  const lido = h("b", {}, "—");
  const erro = h("span", {}, "Cante ou toque a gravação");
  const cv = h("canvas", { "aria-label": "Nota cantada e nota corrigida ao longo do tempo" });
  const hist = [];
  let meio = 60;
  const pinta = tela(cv, (x, w, alt) => {
    const lh = alt / 10;
    const Y = (n) => alt / 2 - (n - meio) * lh;
    x.fillStyle = "#0a262b";
    x.fillRect(0, 0, w, alt);
    x.font = "12px " + FONTE;
    x.textBaseline = "middle";
    for (let n = Math.floor(meio - 6); n <= meio + 6; n++) {
      if (!((v("notas") >> (((n % 12) + 12) % 12)) & 1)) continue;
      x.fillStyle = "#17424a";
      x.fillRect(0, Y(n) - lh * 0.42, w, lh * 0.84);
      x.fillStyle = "#a9c6c4";
      x.fillText(nomeNota(n), 6, Y(n));
    }
    const risca = (k, cor, larg) => {
      x.strokeStyle = cor;
      x.lineWidth = larg;
      x.lineJoin = x.lineCap = "round";
      x.beginPath();
      let on = false;
      hist.forEach((q, i) => {
        if (!q[0]) return void (on = false);
        const px = w - (hist.length - 1 - i) * (w / 150);
        on ? x.lineTo(px, Y(q[k])) : x.moveTo(px, Y(q[k]));
        on = true;
      });
      x.stroke();
    };
    risca(0, "#ff6f91", 2);
    risca(1, "#ffc53d", 4);
  });
  let aceso = -1;
  visor = () => {
    if (!cv.isConnected) return void ((visor = null), pinta.fecha());
    const q = audio.picos.vis?.[m.id] || [0, 0];
    if (!q[0] && !hist.some((a) => a[0])) return;
    hist.push([q[0], q[1]]);
    if (hist.length > 150) hist.shift();
    let n = -1;
    if (q[0]) {
      meio += (q[1] - meio) * (Math.abs(q[1] - meio) > 4 ? 0.3 : 0.03);
      n = ((Math.round(q[1]) % 12) + 12) % 12;
      const c = Math.round((q[1] - q[0]) * 100);
      lido.textContent = nomeNota(Math.round(q[1]));
      erro.textContent = Math.abs(c) < 6 ? "Você está na nota" : `Você cantou ${Math.abs(c)} centésimos ${c > 0 ? "abaixo" : "acima"}`;
    }
    if (n !== aceso) teclas[aceso]?.classList.remove("on"), teclas[n]?.classList.add("on"), (aceso = n);
    pinta();
  };
  const testa = bt(audio.micAberto() && audio.ajustes.monitor ? "Parar de ouvir minha voz" : "Testar com minha voz", tenta(async () => {
    if (audio.micAberto() && audio.ajustes.monitor) audio.monitora(false), audio.fechaMic();
    else {
      E.tr = t.id;
      await audio.abreMic();
      audio.monitora(true);
      avisar("Cante. Use fone de ouvido, senão dá microfonia.");
    }
    refaz();
  }));
  return h("div", { className: "afina" },
    h("div", { className: "tres" }, esc("tom"), esc("escala"), esc("voz")),
    h("div", { className: "lido" }, lido, erro),
    h("div", { className: "visor" }, cv),
    h("div", { className: "teclas", role: "group", "aria-label": "Notas permitidas" }, teclas),
    h("div", { className: "centro" },
      h("div", {}, gira("tempo", true), h("p", { className: "fraca" }, "Mais baixo, mais robótico")),
      h("div", { className: "botoes" }, ["forca", "humano", "folga", "garg", "sobe", "vib", "vibv", "viba"].map((id) => gira(id)))),
    t.tipo === "audio" && h("div", { className: "linha" }, testa, bt("Afinar nota por nota", () => {
      const c = clipeSel()?.sample ? clipeSel() : t.clipes.find((x) => x.sample);
      if (!c) return avisar("Grave ou importe uma voz nesta trilha primeiro.");
      E.tr = t.id;
      E.clipe = c.id;
      grafico.on = true;
      avisa("selecao");
      avisa("ir", "editar");
    })));
}

// ── análise da gravação ──
const cache = new Map();
const respira = () => new Promise((r) => setTimeout(r, 0));
export async function analisa(s, andou) {
  if (cache.has(s.id)) return cache.get(s.id);
  const [A, B] = [s.canais[0], s.canais[1] || s.canais[0]];
  const a = new Altura(s.sr, 70, 1000);
  const q = []; // nota em cada quadro, 0 = sem voz
  let t = performance.now();
  for (let i = 0; i < A.length + a.idade; i++) {
    if (a.poe(i < A.length ? (A[i] + B[i]) * 0.5 : 0)) q.push(a.t ? 69 + 12 * Math.log2(s.sr / a.t / 440) : 0);
    if (i % 4096 === 0 && performance.now() - t > 40) andou?.(i / A.length), await respira(), (t = performance.now());
  }
  // tira saltos isolados de oitava
  const m = q.map((x, i) => (x ? [q[i - 1], q[i - 2], x, q[i + 1], q[i + 2]].filter(Boolean).sort((a, b) => a - b).at(-Math.ceil([q[i - 1], q[i - 2], x, q[i + 1], q[i + 2]].filter(Boolean).length / 2)) : 0));
  const r = { m, dt: a.passo / s.sr, t0: (a.passo - a.idade) / s.sr };
  cache.set(s.id, r);
  if (cache.size > 4) cache.delete(cache.keys().next().value);
  return r;
}
const mediana = (x) => [...x].sort((a, b) => a - b)[x.length >> 1];
// Junta quadros vizinhos em notas: troca quando a voz se afasta por mais de 60 ms.
export function separa({ m, dt, t0 }) {
  const ns = [];
  let ini = -1;
  let fora = 0;
  let vazio = 0;
  const fecha = (fim) => {
    const v = m.slice(ini, fim).filter(Boolean);
    if (v.length * dt >= 0.07) {
      const de = mediana(v);
      ns.push({ a: Math.max(0, t0 + ini * dt), b: t0 + fim * dt, de, para: de });
    }
    ini = -1;
    fora = vazio = 0;
  };
  for (let i = 0; i < m.length; i++) {
    if (!m[i]) {
      if (ini >= 0 && ++vazio * dt > 0.04) fecha(i - vazio + 1);
      continue;
    }
    vazio = 0;
    if (ini < 0) {
      ini = i;
      continue;
    }
    const ref = mediana(m.slice(Math.max(ini, i - 60), i - fora || i).filter(Boolean));
    fora = Math.abs(m[i] - ref) > 0.65 ? fora + 1 : 0;
    if (fora * dt > 0.06) {
      const k = i - fora + 1;
      fecha(k);
      ini = k;
    }
  }
  if (ini >= 0) fecha(m.length - vazio);
  return ns;
}
// Quanto subir em cada quadro. reto = 0 mantém o balanço da voz; 1 deixa a nota lisa.
export function curva({ m, dt, t0 }, notas, reto) {
  const s = new Float32Array(m.length);
  for (const n of notas) {
    const r = n.reto ?? reto;
    for (let i = Math.max(0, Math.round((n.a - t0) / dt)); i < m.length && t0 + i * dt < n.b; i++) s[i] = n.para - n.de + (m[i] ? (n.de - m[i]) * r : 0);
  }
  return s.map((x, i) => (x + (s[i - 1] ?? x) + (s[i + 1] ?? x)) / 3);
}
export const muda = (a) => !!a && a.notas.some((n) => Math.abs(n.para - n.de) > 0.001 || (n.reto ?? a.reto) > 0);
export async function aplica(s, a, andou) {
  const an = await analisa(s);
  const sub = curva(an, a.notas, a.reto);
  const [A, B] = [s.canais[0], s.canais[1] || s.canais[0]];
  const N = A.length;
  const g = new Graos(s.sr, 70);
  const L = new Float32Array(N);
  const R = s.canais[1] ? new Float32Array(N) : L;
  const q = an.dt * s.sr;
  const q0 = an.t0 * s.sr;
  let T = s.sr / 200;
  let t = performance.now();
  for (let i = 0; i < N + g.D; i++) {
    const n = an.m[Math.round((i - q0) / q)];
    if (n) T = s.sr / (440 * Math.pow(2, (n - 69) / 12));
    const y = (i - g.D - q0) / q;
    const j = Math.floor(y);
    const s0 = sub[j] || 0;
    g.passo(i < N ? A[i] : 0, i < N ? B[i] : 0, T, Math.pow(2, (s0 + ((sub[j + 1] || 0) - s0) * (y - j)) / 12), 1);
    if (i >= g.D) (R[i - g.D] = g.r), (L[i - g.D] = g.l);
    if (i % 4096 === 0 && performance.now() - t > 40) andou?.(i / N), await respira(), (t = performance.now());
  }
  return s.canais[1] ? [L, R] : [L];
}

// ── modo gráfico ──
export const grafico = { on: false, livre: false };
const vg = { px: 120, lh: 22, x: 0, y: null, id: null };
// o: { processa(c), naEscala(n), escolheTom(f), refaz() }
export function editorGrafico(raiz, t, c, o) {
  const s = E.samples.get(c.sample);
  const sai = () => ((grafico.on = false), o.refaz());
  if (!s) return raiz.replaceChildren(h("div", { className: "vazio" }, "O áudio original não está neste aparelho.", bt("Voltar", sai))), { pinta() {}, fecha() {} };
  const TC = 44;
  let an = null;
  let sel = null;
  let sub = null;
  let vivo = true;
  const est = h("p", { className: "fraca", role: "status" }, "Ouvindo a gravação para achar as notas…");
  const cv = h("canvas", { "aria-label": "Notas da voz" });
  const f = () => c.fator || 1;
  const ns = () => c.afina?.notas || [];
  const X = (seg) => TC + seg * vg.px - vg.x;
  const Y = (n) => vg.y + (127 - n) * vg.lh;
  const acha = (x, y) => ns().find((n) => x >= X(n.a) - 6 && x <= X(n.b) + 6 && Math.abs(y - Y(n.para)) < Math.max(22, vg.lh * 0.7));
  const recalcula = () => (sub = an && c.afina ? curva(an, c.afina.notas, c.afina.reto) : null);
  const pinta = tela(cv, (x, w, alt) => {
    if (vg.y == null) vg.y = alt / 2 - (127 - 60) * vg.lh;
    x.fillStyle = "#113940";
    x.fillRect(0, 0, w, alt);
    x.font = "12px " + FONTE;
    x.textBaseline = "middle";
    const n1 = Math.min(127, 127 + Math.ceil(vg.y / vg.lh));
    const n0 = Math.max(0, 127 - Math.ceil((alt - vg.y) / vg.lh));
    for (let n = n0; n <= n1; n++) {
      x.fillStyle = o.naEscala(n) ? "#17424a" : "#0c2b30";
      x.fillRect(0, Y(n) - vg.lh / 2, w, vg.lh - 1);
    }
    x.fillStyle = "#2b626b88";
    onda(x, s, vg.x / vg.px, (vg.x + w - TC) / vg.px, TC, alt - 54, w - TC, 50);
    for (const n of ns()) {
      const [a, b] = [X(n.a), X(n.b)];
      if (b < TC || a > w) continue;
      x.globalAlpha = n === sel ? 1 : 0.72;
      x.fillStyle = n === sel ? "#fff3dc" : Math.abs(n.para - n.de) > 0.001 || (n.reto ?? c.afina.reto) > 0 ? "#ffc53d" : "#7fb2ff";
      x.beginPath();
      x.roundRect(a, Y(n.para) - vg.lh * 0.42, Math.max(5, b - a - 2), vg.lh * 0.84, 5);
      x.fill();
      x.globalAlpha = 1;
      if (b - a > 34) (x.fillStyle = "#1c1206"), x.fillText(nomeNota(Math.round(n.para)), Math.max(TC, a) + 5, Y(n.para));
    }
    if (an) {
      const risca = (cor, larg, k) => {
        x.strokeStyle = cor;
        x.lineWidth = larg;
        x.beginPath();
        let on = false;
        for (let i = Math.max(0, Math.floor((vg.x / vg.px - an.t0) / an.dt)); i < an.m.length; i++) {
          const px = X(an.t0 + i * an.dt);
          if (px > w) break;
          if (!an.m[i]) {
            on = false;
            continue;
          }
          const py = Y(an.m[i] + (k && sub ? sub[i] : 0));
          on ? x.lineTo(px, py) : x.moveTo(px, py);
          on = true;
        }
        x.stroke();
      };
      risca("#ff6f91", 1.5, false);
      risca("#ff7d4d", 2.5, true);
    }
    // o que está fora do clipe fica apagado
    x.fillStyle = "#0a262bb0";
    const c0 = (c.corte || 0) / f();
    const c1 = c0 + (c.dur * 60) / E.p.bpm / f();
    x.fillRect(TC, 0, Math.max(0, X(c0) - TC), alt);
    x.fillRect(Math.max(TC, X(c1)), 0, w, alt);
    x.fillStyle = "#0a262b";
    x.fillRect(0, 0, TC, alt);
    for (let n = n0; n <= n1; n++) (x.fillStyle = o.naEscala(n) ? "#fff3dc" : "#a9c6c477"), x.fillText(nomeNota(n), 5, Y(n));
    const p = X(c0 + ((E.pos - c.ini) * 60) / E.p.bpm / f());
    if (p >= TC && p < w) (x.fillStyle = "#fff3dc"), x.fillRect(p, 0, 2, alt);
  });
  // Reprocessa depois de cada edição; se outra chegar no meio, repete no fim.
  let rodando = false;
  let deNovo = false;
  const edita = tenta(async () => {
    recalcula();
    pinta();
    if (rodando) return void (deNovo = true);
    rodando = true;
    try {
      do {
        deNovo = false;
        est.textContent = "Aplicando na voz…";
        await o.processa(c, (x) => (est.textContent = `Aplicando na voz… ${Math.round(x * 100)}%`));
      } while (deNovo);
      if (E.p.trilhas.some((q) => q.clipes.includes(c))) mudou();
      est.textContent = "Pronto. Toque em ▶ para ouvir.";
    } finally {
      rodando = false;
    }
  });
  const rola = (dx, dy) => {
    vg.x = Math.max(0, Math.min(Math.max(0, (s.canais[0].length / s.sr) * vg.px - pinta.w + TC + 40), vg.x + dx));
    vg.y = Math.min(20, Math.max(pinta.h - 128 * vg.lh, vg.y - dy));
    pinta();
  };
  gestos(cv, {
    pega: (x, y) => {
      const n = acha(x, y);
      if (!n) return null;
      const p0 = n.para;
      return {
        move: (_x, _y, _dx, dy) => {
          sel = n;
          const q = p0 - dy / vg.lh;
          n.para = grafico.livre ? q : Math.abs(dy) < vg.lh * 0.4 ? p0 : Math.round(q);
          recalcula();
          pinta();
          est.textContent = `${nomeNota(Math.round(n.de))} vira ${nomeNota(Math.round(n.para))}`;
        },
        solta: () => (reto(), n.para !== p0 && edita()),
      };
    },
    toque: (x, y) => {
      sel = acha(x, y) || null;
      if (!sel && x > TC) audio.vai(Math.max(0, c.ini + ((((x - TC + vg.x) / vg.px) * f() - (c.corte || 0)) * E.p.bpm) / 60));
      reto();
      pinta();
    },
    rola,
    zoom: (k, centro, eixo) => {
      if (eixo === "x") {
        const seg = (centro - TC + vg.x) / vg.px;
        vg.px = Math.max(20, Math.min(900, vg.px * k));
        vg.x = seg * vg.px - centro + TC;
      } else {
        const n = (centro - vg.y) / vg.lh;
        vg.lh = Math.max(12, Math.min(60, vg.lh * k));
        vg.y = centro - n * vg.lh;
      }
      rola(0, 0);
    },
  });
  const caixaReto = h("div", {});
  const reto = () => {
    if (!c.afina) return;
    const n = sel;
    caixaReto.replaceChildren(deslize(n ? "Firmeza desta nota" : "Firmeza de todas as notas", 0, 1, 0.01, n ? n.reto ?? c.afina.reto : c.afina.reto, (x) => Math.round(x * 100) + "%", null, (x) => {
      if (n) n.reto = x;
      else (c.afina.reto = x), ns().forEach((q) => delete q.reto);
      edita();
    }));
  };
  const naNota = (n) => {
    const q = Math.round(n.de);
    n.para = [0, 1, -1, 2, -2, 3, -3].map((k) => q + k).filter(o.naEscala).sort((a, b) => Math.abs(a - n.de) - Math.abs(b - n.de))[0] ?? q;
  };
  const precisa = (g) => () => (sel ? g(sel) : avisar("Toque numa nota primeiro."));
  const livre = bt("Ajuste fino", () => ((grafico.livre = !grafico.livre), livre.setAttribute("aria-pressed", String(grafico.livre))), { "aria-pressed": String(grafico.livre) });
  raiz.replaceChildren(
    h("div", { className: "barra" },
      bt("Voltar", sai),
      bt("Afinar tudo", () => {
        if (!ns().length) return avisar("Não há notas para afinar.");
        ns().forEach(naNota);
        if (!c.afina.reto) c.afina.reto = 0.3;
        reto();
        edita();
      }, { className: "forte" }),
      bt("Tom", () => o.escolheTom(pinta)),
      livre,
      bt("Dividir nota", precisa((n) => {
        const seg = ((c.corte || 0) + ((E.pos - c.ini) * 60) / E.p.bpm) / f();
        const k = seg > n.a + 0.03 && seg < n.b - 0.03 ? seg : (n.a + n.b) / 2;
        if (n.b - n.a < 0.1) return avisar("Esta nota é curta demais para dividir.");
        const med = (a, b) => mediana(an.m.slice(Math.max(0, Math.round((a - an.t0) / an.dt)), Math.round((b - an.t0) / an.dt)).filter(Boolean).concat(n.de));
        const desvio = n.para - n.de;
        const [d1, d2] = [med(n.a, k), med(k, n.b)];
        const novas = [{ ...n, b: k, de: d1, para: d1 + desvio }, { ...n, a: k, de: d2, para: d2 + desvio }];
        c.afina.notas.splice(ns().indexOf(n), 1, ...novas);
        sel = novas[1];
        edita();
      })),
      bt("Original", () => {
        for (const n of sel ? [sel] : ns()) (n.para = n.de), sel ? (n.reto = 0) : delete n.reto;
        if (!sel) c.afina.reto = 0;
        reto();
        edita();
      })),
    h("div", { className: "tela" }, cv),
    h("div", { className: "pe" }, est, caixaReto),
  );
  tenta(async () => {
    an = await analisa(s, (x) => (est.textContent = `Ouvindo a gravação para achar as notas… ${Math.round(x * 100)}%`));
    if (!vivo) return;
    if (!c.afina) c.afina = { reto: 0, notas: separa(an) };
    recalcula();
    if (vg.id !== c.id && ns().length) {
      vg.id = c.id;
      vg.x = Math.max(0, ns()[0].a * vg.px - 20);
      vg.y = (pinta.h || 300) / 2 - (127 - mediana(ns().map((n) => n.para))) * vg.lh;
    }
    est.textContent = ns().length ? "Arraste uma nota para cima ou para baixo. Sem nota escolhida, Original vale para todas." : "Não achei notas cantadas nesta gravação.";
    reto();
    pinta();
  })();
  return { pinta, fecha: () => ((vivo = false), pinta.fecha()) };
}
