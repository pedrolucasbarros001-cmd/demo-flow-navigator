// Editores: notas (piano roll), passos de bateria, áudio e automação.
import { E, trilhaSel, clipeSel, mudou, ouve, avisa, defs, normal, valor, mod, novoId, guardaSample, esquece } from "./estado.js";
import { h, bt, tela, gestos, onda, FONTE, nomeNota, NOTAS, lista, avisar, deslize, tenta, formata, folha, campo } from "./ui.js";
import * as audio from "./audio.js";
import * as K from "./codec.js";
import { novoClipe, criaTrilha, duraMax } from "./arranjo.js";
import { importaAudio } from "./arquivos.js";
import { grafico, editorGrafico, aplica, muda } from "./afina.js";

export const ESCALAS = [["Maior", [0, 2, 4, 5, 7, 9, 11]], ["Menor", [0, 2, 3, 5, 7, 8, 10]], ["Menor harmônica", [0, 2, 3, 5, 7, 8, 11]], ["Pentatônica maior", [0, 2, 4, 7, 9]], ["Pentatônica menor", [0, 3, 5, 7, 10]], ["Blues", [0, 3, 5, 6, 7, 10]], ["Dórica", [0, 2, 3, 5, 7, 9, 10]], ["Mixolídia", [0, 2, 4, 5, 7, 9, 10]]];
export const naEscala = (n) => ESCALAS[E.p.escala][1].includes((((n - E.p.tom) % 12) + 12) % 12);
export const prende = (n) => (naEscala(n) ? n : naEscala(n - 1) ? n - 1 : naEscala(n + 1) ? n + 1 : n - 2);

const op = { modo: "lapis", grade: 0.25, escala: false, acorde: false, auto: false, forca: false };
const v = { px: 64, lh: 18, x: 0, y: (127 - 80) * 18 };
let raiz;
let limpa = () => {};
let marca = new Set();

export function monta(el) {
  raiz = el;
  refaz();
  return () => limpa();
}
export function refaz() {
  limpa();
  limpa = () => {};
  const t = trilhaSel();
  if (!t) return raiz.replaceChildren(h("div", { className: "vazio" }, "Escolha ou crie uma trilha no arranjo."));
  if (op.auto || t.tipo === "bus") return automacao(t);
  const c = clipeSel();
  if (!c)
    return raiz.replaceChildren(
      h("div", { className: "barra" }, bAuto(false)),
      h("div", { className: "vazio" }, h("div", {}, "Nenhum clipe selecionado em " + t.nome + "."), bt(t.tipo === "audio" ? "Importar um áudio" : "Criar clipe no cabeçote", tenta(async () => {
        if (t.tipo === "audio") return importaAudio(t);
        novoClipe(t, Math.floor(E.pos / 4) * 4);
      }), { className: "forte" })),
    );
  if (t.tipo === "bateria") bateria(t, c);
  else if (c.notas) notas(t, c);
  else if (grafico.on) {
    const g = editorGrafico(raiz, t, c, { naEscala, refaz, escolheTom: escolheEscala, processa: (c, andou) => {
      c.corteBase = (c.corte || 0) / (c.fator || 1);
      c.fatorAnt = c.fator || 1;
      return processa(c, andou);
    } });
    editor = { pinta: g.pinta };
    limpa = () => (g.fecha(), (editor = null));
  } else ondaEd(t, c);
}
const bAuto = (on) => bt("Automação", () => ((op.auto = !on), refaz()), { "aria-pressed": String(on) });
const selGrade = (muda) => {
  const s = h("select", { id: "grade", "aria-label": "Grade" }, [[1, "1/4"], [0.5, "1/8"], [1 / 3, "1/8 tercina"], [0.25, "1/16"], [1 / 6, "1/16 tercina"], [0.125, "1/32"]].map(([g, n]) => h("option", { value: g }, n)));
  s.value = String(op.grade);
  s.onchange = () => ((op.grade = +s.value), muda?.());
  return s;
};
const selCompassos = (c) => {
  const cs = [...new Set([1, 2, 4, 8, 16, c.laco / 4])].sort((a, b) => a - b);
  const s = h("select", { id: "tamanho", "aria-label": "Tamanho do conteúdo" }, cs.map((n) => h("option", { value: n }, String(+n.toFixed(2)).replace(".", ",") + (n > 1 ? " compassos" : " compasso"))));
  s.value = String(c.laco / 4);
  s.onchange = () => {
    const n = +s.value * 4;
    if (c.dur === c.laco || c.dur < n) c.dur = n;
    c.laco = n;
    mudou();
    refaz();
  };
  return s;
};

// ───────────── piano roll ─────────────
function notas(t, c) {
  marca = new Set();
  const TC = 46;
  const TR = 24;
  const VE = 58;
  const cv = h("canvas", { "aria-label": "Editor de notas" });
  let caixa = null;
  const g = (b) => Math.round(b / op.grade) * op.grade;
  const gf = (b) => Math.floor(b / op.grade + 1e-6) * op.grade;
  const B = (x) => (x - TC + v.x) / v.px;
  const Nn = (y) => 127 - Math.floor((y - TR + v.y) / v.lh);
  const X = (b) => b * v.px - v.x + TC;
  const Y = (n) => (127 - n) * v.lh - v.y + TR;
  const acha = (x, y) => [...c.notas].reverse().find((n) => Nn(y) === n.n && x >= X(n.t) - 4 && x <= Math.max(X(n.t + n.d), X(n.t) + 14) + 4);
  let som = null;
  const ouvir = (n) => {
    if (E.tocando || som === n) return;
    calar();
    som = n;
    audio.nota(n, 0.7);
    clearTimeout(ouvir.t);
    ouvir.t = setTimeout(calar, 260);
  };
  const calar = () => som != null && (audio.nota(som, 0), (som = null));
  const rola = (dx, dy) => {
    v.x = Math.max(0, Math.min(Math.max(0, c.laco * v.px - pinta.w + TC + 60), v.x + dx));
    v.y = Math.max(0, Math.min(128 * v.lh - (pinta.h - TR - VE), v.y + dy));
    pinta();
  };
  const pinta = tela(cv, (x, w, alt) => {
    x.fillStyle = "#113940";
    x.fillRect(0, 0, w, alt);
    const base = alt - VE;
    x.save();
    x.beginPath();
    x.rect(TC, TR, w - TC, base - TR);
    x.clip();
    for (let n = Math.min(127, Nn(TR)); n >= Math.max(0, Nn(base)); n--) {
      const preta = [1, 3, 6, 8, 10].includes(n % 12);
      x.fillStyle = n % 12 === E.p.tom ? "#1e535c" : (op.escala ? !naEscala(n) : preta) ? "#0c2b30" : "#133e45";
      x.fillRect(TC, Y(n), w, v.lh - 1);
    }
    const passo = v.px * op.grade < 7 ? 1 : op.grade;
    for (let i = Math.max(0, Math.floor(B(TC) / passo)); X(i * passo) < w; i++) {
      const b = i * passo;
      x.fillStyle = Math.abs(b % 4) < 1e-6 ? "#4d8a93" : Math.abs(b - Math.round(b)) < 1e-6 ? "#2b626b" : "#1b4850";
      x.fillRect(X(b), TR, 1, base);
    }
    for (const n of c.notas) {
      const a = X(n.t);
      const l = Math.max(4, n.d * v.px - 1);
      x.globalAlpha = 0.45 + 0.55 * n.v;
      x.fillStyle = marca.has(n) ? "#fff3dc" : t.cor;
      x.beginPath();
      x.roundRect(a, Y(n.n) + 1, l, v.lh - 3, 3);
      x.fill();
      x.globalAlpha = 1;
      if (l > 14) (x.fillStyle = "#1c120699"), x.fillRect(a + l - 5, Y(n.n) + 4, 2, v.lh - 9);
    }
    x.fillStyle = "#0a262bb0";
    x.fillRect(X(c.laco), TR, w, base);
    if (caixa) (x.strokeStyle = "#fff3dc"), (x.lineWidth = 1.5), x.strokeRect(...caixa);
    x.restore();
    // força das notas
    x.fillStyle = "#0a262b";
    x.fillRect(0, base, w, VE);
    x.save();
    x.beginPath();
    x.rect(TC, base, w, VE);
    x.clip();
    for (const n of c.notas) {
      x.fillStyle = marca.has(n) ? "#fff3dc" : t.cor;
      const a = n.v * (VE - 10);
      x.fillRect(X(n.t), alt - a, 5, a);
    }
    x.restore();
    x.fillStyle = "#a9c6c4";
    x.font = "13px " + FONTE;
    x.fillText("Força", 5, base + 22);
    // teclas
    for (let n = Math.min(127, Nn(TR)); n >= Math.max(0, Nn(base - 1)); n--) {
      const preta = [1, 3, 6, 8, 10].includes(n % 12);
      const y = Math.max(TR, Y(n));
      const hh = Math.min(base, Y(n) + v.lh - 1) - y;
      x.fillStyle = preta ? "#26190b" : "#fff3dc";
      x.fillRect(0, y, TC - 2, hh);
      if (n % 12 === 0 && hh > 10) (x.fillStyle = "#1c1206"), (x.font = "12px " + FONTE), x.fillText(nomeNota(n), 5, Y(n) + v.lh - 5);
    }
    x.fillStyle = "#0a262b";
    x.fillRect(0, 0, w, TR);
    x.fillStyle = "#a9c6c4";
    x.font = "13px " + FONTE;
    for (let k = Math.max(0, Math.floor(B(TC))); X(k) < w; k++)
      if (v.px > 40 || k % 4 === 0) X(k) >= TC && x.fillText(`${Math.floor(k / 4) + 1}${k % 4 ? "." + ((k % 4) + 1) : ""}`, X(k) + 3, 16);
    const p = E.pos - c.ini;
    if (p >= 0 && p < c.dur) {
      const a = X(p % c.laco);
      if (a >= TC) (x.fillStyle = "#fff3dc"), x.fillRect(a, TR, 2, alt);
    }
  });
  const poe = (n) => (c.notas.push(n), n);
  const fim = () => {
    calar();
    c.notas = c.notas.filter((n) => n.t < 1e4 && n.d > 0);
    mudou();
  };
  const novas = (n0, t0) => {
    const ns = [n0];
    if (op.acorde) {
      // tríade dentro da escala: pula de duas em duas notas
      let n = n0;
      for (let k = 0; k < 2; k++) {
        for (let q = 0; q < 2; q++) do n++; while (!naEscala(n) && n < 127);
        ns.push(n);
      }
    }
    return ns.filter((n) => n < 128).map((n) => poe({ t: t0, n, d: op.grade, v: 0.8 }));
  };
  gestos(cv, {
    rola,
    zoom(f, p, eixo) {
      if (eixo === "x") {
        const b = B(p);
        v.px = Math.max(12, Math.min(400, v.px * f));
        v.x = Math.max(0, b * v.px - p + TC);
      } else {
        const k = (p - TR + v.y) / v.lh;
        v.lh = Math.max(9, Math.min(36, v.lh * f));
        v.y = Math.max(0, k * v.lh - p + TR);
      }
      pinta();
    },
    pega(x, y) {
      if (y < TR) return null;
      if (y > pinta.h - VE) {
        const f = (qx, qy) => {
          const perto = c.notas.filter((n) => Math.abs(X(n.t) - qx) < 12 && (!marca.size || marca.has(n)));
          for (const n of perto) n.v = Math.max(0.02, Math.min(1, (pinta.h - qy) / (VE - 10)));
          pinta();
        };
        return { move: f, solta: mudou };
      }
      if (x < TC) return null;
      const n = acha(x, y);
      if (n) {
        const grupo = marca.has(n) ? [...marca] : [n];
        const o = grupo.map((q) => ({ ...q }));
        const L = n.d * v.px;
        const estica = x > X(n.t + n.d) - Math.min(14, L * 0.35);
        const k = grupo.indexOf(n);
        return {
          move(qx, qy, dx) {
            if (estica) {
              const d = Math.max(op.grade, g(o[k].t + o[k].d + dx / v.px) - o[k].t) - o[k].d;
              grupo.forEach((q, i) => (q.d = Math.max(0.05, o[i].d + d)));
            } else {
              let dn = Nn(qy) - o[k].n;
              if (op.escala && grupo.length === 1) dn = prende(o[k].n + dn) - o[k].n;
              const dt = Math.max(-Math.min(...o.map((q) => q.t)), g(o[k].t + dx / v.px) - o[k].t);
              dn = Math.max(-Math.min(...o.map((q) => q.n)), Math.min(127 - Math.max(...o.map((q) => q.n)), dn));
              grupo.forEach((q, i) => ((q.t = o[i].t + dt), (q.n = o[i].n + dn)));
              ouvir(n.n);
            }
            pinta();
          },
          solta: fim,
        };
      }
      if (op.modo === "selecao")
        return {
          move(qx, qy) {
            caixa = [Math.min(x, qx), Math.min(y, qy), Math.abs(qx - x), Math.abs(qy - y)];
            const [a, b, w, hh] = caixa;
            marca = new Set(c.notas.filter((q) => X(q.t) < a + w && X(q.t + q.d) > a && Y(q.n) < b + hh && Y(q.n) + v.lh > b));
            pinta();
          },
          solta: () => ((caixa = null), pinta()),
        };
      let ns = null;
      return {
        move(qx) {
          if (!ns) {
            const t0 = gf(B(x));
            if (t0 >= c.laco || t0 < 0) return;
            ns = novas(op.escala ? prende(Nn(y)) : Nn(y), t0);
            ouvir(ns[0].n);
          }
          for (const q of ns) q.d = Math.max(op.grade, g(B(qx)) - q.t);
          pinta();
        },
        solta: () => ns && fim(),
      };
    },
    toque(x, y) {
      if (y < TR) return audio.vai(c.ini + Math.max(0, gf(B(x))));
      if (y > pinta.h - VE) return;
      if (x < TC) return ouvir(Nn(y));
      const n = acha(x, y);
      if (op.modo === "selecao") {
        if (n) marca.has(n) ? marca.delete(n) : marca.add(n);
        else marca.clear();
        return pinta();
      }
      if (n) c.notas = c.notas.filter((q) => q !== n);
      else {
        const t0 = gf(B(x));
        if (t0 < 0 || t0 >= c.laco) return avisar("Aumente o tamanho do conteúdo para escrever aqui.");
        ouvir(novas(op.escala ? prende(Nn(y)) : Nn(y), t0)[0].n);
      }
      mudou();
      pinta();
    },
  });
  const alvo = () => (marca.size ? [...marca] : c.notas);
  const muda = (f) => () => {
    alvo().forEach(f);
    mudou();
    pinta();
  };
  const modos = ["lapis", "selecao"].map((m) =>
    bt(m === "lapis" ? "Lápis" : "Selecionar", () => {
      op.modo = m;
      if (m === "lapis") marca.clear();
      modos.forEach((b, i) => b.setAttribute("aria-pressed", String(["lapis", "selecao"][i] === m)));
      pinta();
    }, { "aria-pressed": String(op.modo === m) }));
  const chave = (k, txt) => {
    const b = bt(txt, () => ((op[k] = !op[k]), b.setAttribute("aria-pressed", String(op[k])), pinta()), { "aria-pressed": String(op[k]) });
    return b;
  };
  const vizinho = (n, d) => {
    let k = n + d;
    while (!naEscala(k) && k > 0 && k < 127) k += d;
    return Math.max(0, Math.min(127, k));
  };
  const mais = () =>
    lista("Ferramentas de notas", [
      { nome: "Quantizar", desc: "Alinha o início das notas à grade", f: muda((n) => (n.t = Math.max(0, g(n.t)))) },
      { nome: "Humanizar", desc: "Pequenas variações de tempo e força", f: muda((n) => ((n.t = Math.max(0, n.t + (Math.random() - 0.5) * 0.04)), (n.v = Math.max(0.1, Math.min(1, n.v + (Math.random() - 0.5) * 0.18))))) },
      { nome: "Ligar notas", desc: "Cada nota dura até a próxima", f: () => {
        const ns = [...alvo()].sort((a, b) => a.t - b.t);
        for (const n of ns) n.d = (ns.find((q) => q.t > n.t + 0.01)?.t ?? c.laco) - n.t;
        mudou();
        pinta();
      } },
      { nome: "Subir um grau na escala", f: muda((n) => (n.n = vizinho(n.n, 1))) },
      { nome: "Descer um grau na escala", f: muda((n) => (n.n = vizinho(n.n, -1))) },
      { nome: "Subir uma oitava", f: muda((n) => (n.n = Math.min(127, n.n + 12))) },
      { nome: "Descer uma oitava", f: muda((n) => (n.n = Math.max(0, n.n - 12))) },
      { nome: "Encaixar na escala", f: muda((n) => (n.n = prende(n.n))) },
      { nome: "Arpejar acordes", desc: "Espalha notas simultâneas pela grade", f: () => {
        const gs = new Map();
        for (const n of alvo()) gs.set(n.t, [...(gs.get(n.t) || []), n]);
        const tira = new Set(alvo());
        const novo = [];
        for (const [t0, ns] of gs) {
          ns.sort((a, b) => a.n - b.n);
          const ate = Math.max(...ns.map((n) => n.d));
          for (let i = 0; i * op.grade < ate - 1e-6; i++) novo.push({ ...ns[i % ns.length], t: t0 + i * op.grade, d: op.grade });
        }
        c.notas = [...c.notas.filter((n) => !tira.has(n)), ...novo];
        marca.clear();
        mudou();
        pinta();
      } },
      { nome: "Dobrar o conteúdo", desc: "Repete as notas e dobra o tamanho", f: () => {
        c.notas.push(...c.notas.filter((n) => n.t < c.laco).map((n) => ({ ...n, t: n.t + c.laco })));
        if (c.dur <= c.laco * 2) c.dur = c.laco * 2;
        c.laco *= 2;
        mudou();
        refaz();
      } },
      { nome: "Selecionar tudo", f: () => ((marca = new Set(c.notas)), modos[1].click()) },
      { nome: marca.size ? "Apagar selecionadas" : "Apagar todas", perigo: true, f: () => {
        const a = new Set(alvo());
        c.notas = c.notas.filter((n) => !a.has(n));
        marca.clear();
        mudou();
        pinta();
      } },
    ], marca.size ? `Vale para ${marca.size} nota(s) selecionada(s).` : "Sem seleção, vale para todas as notas do clipe.");
  raiz.replaceChildren(
    h("div", { className: "barra" }, modos, selGrade(pinta), chave("escala", "Escala"), bt(NOTAS[E.p.tom] + " " + ESCALAS[E.p.escala][0].toLowerCase(), () => escolheEscala(refaz)), chave("acorde", "Acorde"), bt("Ferramentas", mais), selCompassos(c), bAuto(false)),
    h("div", { className: "tela" }, cv),
  );
  // abre centrado nas notas
  if (c.notas.length && refaz.ult !== c.id) {
    const ns = c.notas.map((n) => n.n);
    v.y = Math.max(0, (127 - (Math.max(...ns) + Math.min(...ns)) / 2) * v.lh - 130);
    v.x = 0;
  }
  refaz.ult = c.id;
  editor = { pinta, vivo: () => clipeSel() === c };
  limpa = () => (pinta.fecha(), calar(), (editor = null));
}
let editor = null;
ouve("pos", () => editor?.pinta());

export function escolheEscala(f) {
  const s1 = h("select", { id: "tom" }, NOTAS.map((n, i) => h("option", { value: i }, n)));
  const s2 = h("select", { id: "escala" }, ESCALAS.map(([n], i) => h("option", { value: i }, n)));
  s1.value = E.p.tom;
  s2.value = E.p.escala;
  s1.onchange = s2.onchange = () => ((E.p.tom = +s1.value), (E.p.escala = +s2.value), mudou());
  folha("Tom da música", h("div", { className: "dois" }, campo("Nota", s1), campo("Escala", s2))).addEventListener("close", f);
}

// ───────────── bateria ─────────────
function bateria(t, c) {
  const nomes = defs.get("kit").pads;
  const passos = Math.max(1, Math.round(c.laco / op.grade));
  const cel = new Map();
  const na = (p, i) => c.notas.find((n) => n.n === 36 + p && Math.abs(n.t - i * op.grade) < op.grade / 2 - 1e-6);
  const f = (n) => (!n ? "" : n.v > 0.75 ? "3" : n.v > 0.45 ? "2" : "1");
  const pintaC = (p, i) => {
    const b = cel.get(p + ":" + i);
    b.dataset.f = f(na(p, i));
    b.setAttribute("aria-label", `${nomes[p]}, passo ${i + 1}${b.dataset.f ? ", ligado" : ""}`);
  };
  const toca = (p, i) => {
    const n = na(p, i);
    if (op.forca) {
      if (n) n.v = n.v > 0.75 ? 0.3 : n.v > 0.45 ? 0.95 : 0.6;
    } else if (n) c.notas = c.notas.filter((q) => q !== n);
    else {
      c.notas.push({ t: i * op.grade, n: 36 + p, d: Math.min(0.25, op.grade), v: 0.95 });
      if (!E.tocando) audio.nota(36 + p, 0.9);
    }
    mudou();
    pintaC(p, i);
  };
  const tab = h("table", { style: `--cor:${t.cor}` }, nomes.map((nome, p) =>
    h("tr", {}, h("th", { scope: "row" }, bt(nome, () => (audio.nota(36 + p, 0.9), opPad(p)))), Array.from({ length: passos }, (_, i) => {
      const b = h("button", { type: "button", onclick: () => toca(p, i) });
      cel.set(p + ":" + i, b);
      return h("td", { className: Math.floor(i * op.grade + 1e-6) % 2 ? "" : "t" }, b);
    }))));
  for (let p = 0; p < 8; p++) for (let i = 0; i < passos; i++) pintaC(p, i);
  const opPad = (p) =>
    lista(nomes[p], [
      { nome: "Preencher a cada tempo", f: () => enche(p, 1) },
      { nome: "Preencher a cada meio tempo", f: () => enche(p, 0.5) },
      { nome: "Preencher todos os passos", f: () => enche(p, op.grade) },
      { nome: "Limpar esta linha", perigo: true, f: () => enche(p, 0) },
    ]);
  const enche = (p, cada) => {
    c.notas = c.notas.filter((n) => n.n !== 36 + p);
    if (cada) for (let b = 0; b < c.laco - 1e-6; b += cada) c.notas.push({ t: b, n: 36 + p, d: 0.2, v: b % 1 ? 0.6 : 0.95 });
    mudou();
    refaz();
  };
  const forca = bt("Força", () => ((op.forca = !op.forca), forca.setAttribute("aria-pressed", String(op.forca)), op.forca && avisar("Toque num passo ligado para mudar a força.")), { "aria-pressed": String(op.forca) });
  const sw = bt(`Swing ${Math.round(E.p.swing * 100)}%`, () =>
    folha("Swing", deslize("Atrasa os contratempos de 1/16 em toda a música", 0, 1, 0.01, E.p.swing, (x) => Math.round(x * 100) + "%", null, (x) => ((E.p.swing = x), mudou(), (sw.textContent = `Swing ${Math.round(x * 100)}%`)))));
  const rol = h("div", { className: "passos" }, tab);
  raiz.replaceChildren(
    h("div", { className: "barra" }, selGrade(refaz), forca, sw, selCompassos(c), bt("Dobrar", () => {
      c.notas.push(...c.notas.filter((n) => n.t < c.laco).map((n) => ({ ...n, t: n.t + c.laco })));
      if (c.dur <= c.laco * 2) c.dur = c.laco * 2;
      c.laco *= 2;
      mudou();
      refaz();
    }), bt("Limpar tudo", () => ((c.notas = []), mudou(), refaz()), { className: "perigo" }), bAuto(false)),
    rol,
  );
  let ult = -1;
  editor = {
    pinta() {
      const p = E.pos - c.ini;
      const i = E.tocando && p >= 0 && p < c.dur ? Math.floor((p % c.laco) / op.grade) : -1;
      if (i === ult) return;
      for (const [k, cl] of [[ult, "remove"], [i, "add"]]) if (k >= 0 && k < passos) for (let q = 0; q < 8; q++) cel.get(q + ":" + k)?.parentNode.classList[cl]("agora");
      ult = i;
    },
  };
  limpa = () => (editor = null);
}

// ───────────── áudio ─────────────
// Recalcula o áudio do clipe a partir do original: os ajustes nunca se acumulam.
async function processa(c, andou) {
  const s = E.samples.get(c.sample);
  if (!s) throw new Error("O áudio original não está neste aparelho.");
  const antes = c.corteBase ?? (c.corte || 0) / (c.fator || 1);
  const seg = (c.dur * 60) / E.p.bpm / (c.fatorAnt || 1);
  const velho = c.render;
  if (!c.semi && (c.fator || 1) === 1 && !c.inv && !c.norm && !muda(c.afina)) delete c.render;
  else {
    let k = s.canais;
    if (muda(c.afina)) k = await aplica(s, c.afina, andou);
    if (c.inv) k = K.inverte(k);
    if (c.semi) k = K.transpoe(k, c.semi);
    if (c.fator && c.fator !== 1) k = K.estica(k, c.fator);
    if (c.norm) k = K.normaliza(k);
    c.render = await guardaSample(k, s.sr, s.nome);
  }
  // a versão anterior sai da memória; desfazer a traz de volta do banco
  if (velho && velho !== c.render) esquece(velho);
  c.corte = antes * (c.fator || 1);
  c.dur = Math.max(0.25, Math.min((seg * (c.fator || 1) * E.p.bpm) / 60, c.volta ? Infinity : duraMax(c)));
  delete c.fatorAnt;
  delete c.corteBase;
}
function ondaEd(t, c) {
  const cv = h("canvas", { "aria-label": "Onda do clipe" });
  const s = () => E.samples.get(c.render || c.sample);
  const seg = () => (c.dur * 60) / E.p.bpm;
  const pinta = tela(cv, (x, w, alt) => {
    x.fillStyle = "#0a262b";
    x.fillRect(0, 0, w, alt);
    if (!s()) return;
    x.fillStyle = t.cor;
    onda(x, s(), c.corte || 0, (c.corte || 0) + seg(), 0, 8, w, (alt - 16) * Math.min(1.5, c.ganho));
    x.strokeStyle = "#fff3dc";
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(0, alt);
    x.lineTo(((c.fadeE || 0) / seg()) * w, 3);
    x.lineTo(w - ((c.fadeS || 0) / seg()) * w, 3);
    x.lineTo(w, alt);
    x.stroke();
    const p = E.pos - c.ini;
    if (p >= 0 && p < c.dur) (x.fillStyle = "#fff3dc"), x.fillRect((p / c.dur) * w, 0, 2, alt);
  });
  gestos(cv, { toque: (x) => audio.vai(c.ini + (x / pinta.w) * c.dur) });
  const grava = () => (mudou(), pinta());
  const refazSom = (muda) =>
    tenta(async () => {
      const f = c.fator || 1;
      c.corteBase = (c.corte || 0) / f;
      muda();
      c.fatorAnt = f;
      avisar("Processando o áudio…");
      await new Promise((r) => setTimeout(r, 30));
      await processa(c);
      mudou();
      refaz();
    });
  const max = () => Math.min(10, seg() / 2);
  raiz.replaceChildren(
    h("div", { className: "barra" },
      bt("Afinar a voz", () => ((grafico.on = true), refaz()), { className: "forte" }),
      bt("Inverter", refazSom(() => (c.inv = !c.inv)), { "aria-pressed": String(!!c.inv) }),
      bt("Normalizar", refazSom(() => (c.norm = !c.norm)), { "aria-pressed": String(!!c.norm) }),
      bt("Repetir", () => ((c.volta = !c.volta), !c.volta && (c.dur = Math.min(c.dur, duraMax(c))), mudou(), refaz()), { "aria-pressed": String(!!c.volta) }),
      bt("Ajustar ao tempo", () => ajustaTempo(c, refazSom)),
      bt("Fatiar em pads", tenta(() => fatia(c, s()))),
      bt("Usar no teclado", () => {
        const n = criaTrilha("notas", { nome: "Gravador", inst: { ...mod("sampler"), dados: { sample: c.render || c.sample } } });
        mudou();
        avisa("selecao");
        avisa("ir", "tocar");
      }),
      bAuto(false)),
    h("div", { className: "tela", style: "flex:0 1 180px;min-height:110px" }, cv),
    h("div", { className: "rola" }, h("div", { className: "lista", style: "max-width:560px" },
      deslize("Volume", 0, 2, 0.01, c.ganho, (x) => Math.round(x * 100) + "%", (x) => ((c.ganho = x), pinta()), grava),
      deslize("Entrada suave", 0, max(), 0.01, c.fadeE || 0, (x) => x.toFixed(2).replace(".", ",") + " s", (x) => ((c.fadeE = x), pinta()), grava),
      deslize("Saída suave", 0, max(), 0.01, c.fadeS || 0, (x) => x.toFixed(2).replace(".", ",") + " s", (x) => ((c.fadeS = x), pinta()), grava),
      deslize("Tom", -12, 12, 1, c.semi || 0, (x) => (x > 0 ? "+" : "") + x + " semitons", null, (x) => refazSom(() => (c.semi = x))()),
      deslize("Duração (sem mudar o tom)", 0.5, 2, 0.01, c.fator || 1, (x) => Math.round(x * 100) + "%", null, (x) => refazSom(() => (c.fator = x))()),
      h("p", { className: "fraca" }, "O áudio original fica guardado; dá para voltar qualquer ajuste."))),
  );
  editor = { pinta };
  limpa = () => (pinta.fecha(), (editor = null));
}
function ajustaTempo(c, refazSom) {
  const i = h("input", { type: "number", min: 40, max: 240, step: 0.1, value: E.p.bpm, id: "bpm-original", inputMode: "decimal" });
  const d = folha("Ajustar ao tempo", h("p", {}, `Diga o andamento do áudio original. Ele será esticado para ${E.p.bpm} BPM sem mudar o tom.`), campo("BPM do áudio", i), bt("Ajustar", () => {
    const b = +i.value;
    if (!(b >= 40 && b <= 240)) return avisar("Digite um valor entre 40 e 240.");
    const f = b / E.p.bpm;
    if (f < 0.25 || f > 4) return avisar("A diferença é grande demais para esticar.");
    d.close();
    refazSom(() => (c.fator = f))();
  }, { className: "forte" }));
}
async function fatia(c, s) {
  if (!s) throw new Error("O áudio não está neste aparelho.");
  const a = Math.round((c.corte || 0) * s.sr);
  const b = Math.min(s.canais[0].length, a + Math.round(((c.dur * 60) / E.p.bpm) * s.sr));
  const parte = s.canais.map((k) => k.slice(a, b));
  let at = K.ataques(parte[0], s.sr);
  if (at.length < 2) throw new Error("Não achei batidas claras neste áudio.");
  const total = at.length;
  at = at.slice(0, 8);
  const pads = {};
  for (const [i, p] of at.entries()) {
    const de = Math.max(0, p - 256);
    const ate = i + 1 < at.length ? at[i + 1] - 256 : Math.min(parte[0].length, total > 8 ? de + s.sr / 2 : Infinity);
    pads[i] = await guardaSample(parte.map((k) => k.slice(de, ate)), s.sr, `${s.nome} ${i + 1}`);
  }
  const notas = at.map((p, i) => ({ t: (Math.max(0, p - 256) / s.sr / 60) * E.p.bpm, n: 36 + i, d: 0.25, v: 0.95 }));
  const dur = Math.max(1, Math.ceil(c.dur));
  const cl = { id: novoId(), ini: c.ini, dur, laco: dur, notas };
  criaTrilha("bateria", { nome: "Fatias", inst: { ...mod("kit"), dados: { pads } }, clipes: [cl] });
  E.clipe = cl.id;
  mudou();
  avisa("selecao");
  avisar(total > 8 ? "Usei as 8 primeiras batidas. Encurte o clipe para escolher outras." : at.length + " fatias viraram pads numa trilha nova.");
}

// ───────────── automação ─────────────
export function alvos(t) {
  return [
    { id: "vol", nome: "Volume", p: { min: 0, max: 1, un: "%", def: t.vol } },
    { id: "pan", nome: "Pan", p: { min: -1, max: 1, un: "", def: t.pan } },
    ...[t.inst, ...t.fx].filter((m) => m && defs.has(m.tipo)).flatMap((m) => defs.get(m.tipo).params.filter((p) => !p.opcoes && !p.fixo).map((p) => ({ id: `${m.id}:${p.id}`, nome: `${defs.get(m.tipo).nome}: ${p.nome}`, p: { ...p, def: m.p[p.id] ?? p.def } }))),
  ];
}
let alvoSel = "vol";
function automacao(t) {
  const as = alvos(t);
  if (!as.some((a) => a.id === alvoSel)) alvoSel = t.autos.find((a) => as.some((x) => x.id === a.alvo))?.alvo || "vol";
  const info = as.find((a) => a.id === alvoSel);
  const curva = () => t.autos.find((a) => a.alvo === alvoSel);
  const garante = () => curva() || (t.autos.push({ alvo: alvoSel, pts: [] }), curva());
  const cv = h("canvas", { "aria-label": "Curva de automação" });
  const vv = automacao.v || (automacao.v = { px: 20, x: 0 });
  const M = 14;
  const X = (b) => b * vv.px - vv.x;
  const B = (x) => Math.max(0, (x + vv.x) / vv.px);
  const pinta = tela(cv, (x, w, alt) => {
    const Y = (n) => alt - M - n * (alt - 2 * M);
    x.fillStyle = "#113940";
    x.fillRect(0, 0, w, alt);
    for (let b = Math.floor(vv.x / vv.px); X(b) < w; b++) if (vv.px > 14 || b % 4 === 0) (x.fillStyle = b % 4 ? "#1b4850" : "#2b626b"), x.fillRect(X(b), 0, 1, alt);
    const pts = curva()?.pts || [];
    x.strokeStyle = t.cor;
    x.lineWidth = 3;
    x.beginPath();
    if (!pts.length) {
      const y = Y(normal(info.p, info.p.def));
      x.setLineDash([6, 6]);
      x.moveTo(0, y);
      x.lineTo(w, y);
    } else {
      x.moveTo(0, Y(pts[0][1]));
      for (const [b, n] of pts) x.lineTo(X(b), Y(n));
      x.lineTo(w, Y(pts.at(-1)[1]));
    }
    x.stroke();
    x.setLineDash([]);
    x.fillStyle = "#fff3dc";
    for (const [b, n] of pts) x.beginPath(), x.arc(X(b), Y(n), 6, 0, 7), x.fill();
    x.fillRect(X(E.pos), 0, 2, alt);
    x.font = "13px " + FONTE;
    x.fillText(formata(info.p, valor(info.p, 1)), 6, 14);
    x.fillText(formata(info.p, valor(info.p, 0)), 6, alt - 5);
  });
  const val = (y) => Math.max(0, Math.min(1, (pinta.h - M - y) / (pinta.h - 2 * M)));
  const acha = (x, y) => curva()?.pts.find(([b, n]) => Math.hypot(X(b) - x, pinta.h - M - n * (pinta.h - 2 * M) - y) < 20);
  const q = (b) => Math.round(b * 4) / 4;
  const ordena = () => curva()?.pts.sort((a, b) => a[0] - b[0]);
  gestos(cv, {
    rola: (dx) => ((vv.x = Math.max(0, vv.x + dx)), pinta()),
    zoom(f, x, e) {
      if (e !== "x") return;
      const b = B(x);
      vv.px = Math.max(3, Math.min(200, vv.px * f));
      vv.x = Math.max(0, b * vv.px - x);
      pinta();
    },
    pega(x, y) {
      const p = acha(x, y);
      return p && { move: (a, b) => ((p[0] = q(B(a))), (p[1] = val(b)), ordena(), pinta()), solta: mudou };
    },
    toque(x, y) {
      const p = acha(x, y);
      const a = garante();
      if (p) a.pts = a.pts.filter((k) => k !== p);
      else a.pts.push([q(B(x)), val(y)]);
      if (!a.pts.length) t.autos = t.autos.filter((k) => k !== a);
      ordena();
      mudou();
      pinta();
    },
  });
  const s = h("select", { id: "alvo-auto", "aria-label": "O que automatizar" }, as.map((a) => h("option", { value: a.id }, (t.autos.some((k) => k.alvo === a.id) ? "● " : "") + a.nome)));
  s.value = alvoSel;
  s.onchange = () => ((alvoSel = s.value), refaz());
  raiz.replaceChildren(
    h("div", { className: "barra" }, t.tipo !== "bus" && bAuto(true), s, bt("Limpar", () => ((t.autos = t.autos.filter((a) => a.alvo !== alvoSel)), mudou(), refaz()), { className: "perigo" })),
    h("div", { className: "tela" }, cv, !t.autos.length && h("div", { className: "dica" }, "Toque para criar um ponto, arraste para mover e toque nele para apagar. Girar um botão com Gravar ligado também cria a curva.")),
  );
  editor = { pinta };
  limpa = () => (pinta.fecha(), (editor = null));
}
