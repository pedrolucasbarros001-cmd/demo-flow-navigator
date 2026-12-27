// Tocar ao vivo: teclado, pads e gravação de voz.
import { E, trilhaSel, clipeSel, mudou, ouve, avisa, defs, novoId } from "./estado.js";
import { h, bt, avisar, nomeNota, tenta } from "./ui.js";
import * as audio from "./audio.js";
import { naEscala, escolheEscala } from "./editor.js";
import { importaAudio } from "./arquivos.js";
import { poeAfina } from "./afina.js";

const op = { base: 60, escala: false, largura: 0 };
let medidor = null;
ouve("pos", () => medidor && (medidor.style.transform = `scaleX(${Math.min(1, audio.picos.e)})`));

export function monta(raiz) {
  const t = trilhaSel();
  const ligadas = new Map();
  if (!t || t.tipo === "bus") raiz.replaceChildren(h("div", { className: "vazio" }, t ? "Um grupo não toca sozinho. Escolha outra trilha." : "Crie uma trilha no arranjo."));
  else if (t.tipo === "audio") voz(raiz, t);
  else if (t.tipo === "bateria") pads(raiz, t);
  else teclado(raiz, t, ligadas);
  return () => {
    for (const n of ligadas.values()) audio.nota(n, 0, t.id);
    medidor = null;
  };
}

function multitoque(el, acha, liga, solta) {
  const ps = new Map();
  const bota = (id, k, e) => {
    if (ps.get(id) === k) return;
    if (ps.has(id)) solta(ps.get(id));
    ps.delete(id);
    if (k != null) ps.set(id, k), liga(k, e);
  };
  el.addEventListener("pointerdown", (e) => (e.preventDefault(), el.setPointerCapture(e.pointerId), bota(e.pointerId, acha(e), e)));
  el.addEventListener("pointermove", (e) => ps.has(e.pointerId) && bota(e.pointerId, acha(e) ?? ps.get(e.pointerId), e));
  for (const f of ["pointerup", "pointercancel"]) el.addEventListener(f, (e) => bota(e.pointerId, null, e));
}

function teclado(raiz, t, ligadas) {
  const el = h("div", { className: "teclado", style: `--cor:${t.cor}`, role: "application", "aria-label": "Teclado" });
  const teclas = new Map();
  const desenha = () => {
    el.replaceChildren();
    teclas.clear();
    const w = el.clientWidth;
    const brancas = Math.max(7, Math.min(22, Math.round(w / 46)));
    const pretas = [1, 3, 6, 8, 10];
    let i = 0;
    for (let n = op.base; i < brancas && n < 128; n++) {
      if (op.escala ? !naEscala(n) : pretas.includes(n % 12)) {
        if (op.escala) continue;
        const k = h("i", { className: "p", style: `left:${((i - 0.31) / brancas) * 100}%;width:${62 / brancas}%` });
        k.dataset.n = n;
        teclas.set(n, k);
        el.append(k);
        continue;
      }
      const k = h("i", { className: "b", style: `left:${(i / brancas) * 100}%;width:${100 / brancas}%` }, op.escala ? nomeNota(n) : n % 12 === 0 ? nomeNota(n) : "");
      k.dataset.n = n;
      teclas.set(n, k);
      el.append(k);
      i++;
    }
  };
  multitoque(el, (e) => {
    const k = document.elementFromPoint(e.clientX, e.clientY);
    return k?.dataset?.n && el.contains(k) ? +k.dataset.n : null;
  }, (n, e) => {
    // Quanto mais perto da ponta da tecla, mais forte.
    const r = teclas.get(n)?.getBoundingClientRect();
    const f = r ? 0.45 + 0.5 * Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) : 0.8;
    ligadas.set(n, n);
    audio.nota(n, f, t.id);
    teclas.get(n)?.classList.add("on");
  }, (n) => {
    ligadas.delete(n);
    audio.nota(n, 0, t.id);
    teclas.get(n)?.classList.remove("on");
  });
  const oit = (d) => () => ((op.base = Math.max(12, Math.min(96, op.base + d))), desenha());
  const esc = bt("Só notas da escala", () => ((op.escala = !op.escala), esc.setAttribute("aria-pressed", String(op.escala)), desenha()), { "aria-pressed": String(op.escala) });
  raiz.replaceChildren(h("div", { className: "barra" }, bt("Oitava −", oit(-12)), bt("Oitava +", oit(12)), esc, bt("Tom", () => escolheEscala(desenha)), bt("Mudar o som", () => avisa("ir", "caixas"))), el);
  new ResizeObserver(desenha).observe(el);
}

function pads(raiz, t) {
  const nomes = defs.get("kit").pads;
  const bs = nomes.map((n, i) => {
    const b = h("button", { type: "button", onclick: (e) => e.detail === 0 && audio.nota(36 + i, 0.9, t.id) }, n);
    b.dataset.i = i;
    return b;
  });
  const el = h("div", { className: "pads", style: `--cor:${t.cor}` }, bs);
  multitoque(el, (e) => {
    const b = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-i]");
    return b ? +b.dataset.i : null;
  }, (i) => (audio.nota(36 + i, 0.95, t.id), bs[i].classList.add("on")), (i) => (audio.nota(36 + i, 0, t.id), bs[i].classList.remove("on")));
  raiz.replaceChildren(el);
}

function voz(raiz, t) {
  medidor = h("i");
  const refaz = () => monta(raiz);
  const abre = tenta(async () => {
    audio.micAberto() ? audio.fechaMic() : await audio.abreMic();
    refaz();
  });
  const mon = bt("Ouvir minha voz com os efeitos", () => {
    audio.monitora(!audio.ajustes.monitor);
    mon.setAttribute("aria-pressed", String(audio.ajustes.monitor));
    if (audio.ajustes.monitor) avisar("Use fone de ouvido, senão dá microfonia.");
  }, { "aria-pressed": String(audio.ajustes.monitor) });
  raiz.replaceChildren(
    h("div", { className: "rola" }, h("div", { className: "escuta" },
      h("div", {}, h("b", {}, "Entrada do microfone"), h("div", { className: "nivel", style: "margin-top:6px" }, medidor)),
      h("div", { className: "dois" }, bt(audio.micAberto() ? "Desligar microfone" : "Ligar microfone", abre), bt("Importar áudio", tenta(() => importaAudio(t)))),
      bt(E.gravando ? "Parar a gravação" : "Gravar em " + t.nome, () => avisa("gravar"), { className: "forte" }),
      mon,
      bt(t.fx.some((m) => m.tipo === "afina") ? "Abrir o Afina (autotune)" : "Pôr autotune nesta voz", () => (poeAfina(t), avisa("ir", "caixas"))),
      h("p", { className: "fraca" }, "A gravação começa no cabeçote, depois de um compasso de contagem. Com fone, a base não vaza para o microfone."))),
  );
}

// Notas tocadas com Gravar ligado entram num clipe.
const vivas = new Map();
let novasNotas = [];
ouve("nota-viva", (m) => {
  if (E.gravando !== "notas" || m.tr !== E.tr) return;
  const b = Math.max(0, m.b - (audio.ctx ? ((audio.ctx.outputLatency || 0) * E.p.bpm) / 60 : 0));
  if (m.on) {
    const n = { b, n: m.n, v: m.v, d: 0.1 };
    vivas.set(m.n, n);
    novasNotas.push(n);
  } else if (vivas.has(m.n)) {
    const n = vivas.get(m.n);
    n.d = b >= n.b ? Math.max(0.05, b - n.b) : Math.max(0.05, E.p.laco.fim - n.b); // o laço virou com a nota presa
    vivas.delete(m.n);
  }
});
ouve("fim-gravacao", (a) => {
  const ns = novasNotas;
  novasNotas = [];
  vivas.clear();
  const t = E.p.trilhas.find((x) => x.id === a.tr);
  if (!ns.length || !t) return mudou();
  const q = (n) => ({ t: 0, n: n.n, v: n.v, d: n.d });
  // Entra no clipe que já existe ali; o que sobrar vira um clipe novo.
  const resto = [];
  for (const n of ns) {
    const c = t.clipes.find((k) => k.notas && n.b >= k.ini && n.b < k.ini + k.dur);
    if (c) c.notas.push({ ...q(n), t: (n.b - c.ini) % c.laco }), (E.clipe = c.id);
    else resto.push(n);
  }
  if (resto.length) {
    const ini = Math.floor(Math.min(...resto.map((n) => n.b)) / 4) * 4;
    const dur = Math.max(4, Math.ceil((Math.max(...resto.map((n) => n.b + 0.01)) - ini) / 4) * 4);
    const c = { id: novoId(), ini, dur, laco: dur, notas: resto.map((n) => ({ ...q(n), t: n.b - ini })) };
    t.clipes.push(c);
    E.clipe = c.id;
  }
  mudou();
  avisa("selecao");
  avisar(ns.length + (ns.length > 1 ? " notas gravadas." : " nota gravada.") + " Quantizar fica em Editar, Ferramentas.");
});
