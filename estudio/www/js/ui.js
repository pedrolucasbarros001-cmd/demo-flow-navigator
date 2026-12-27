// Peças de interface: criação de elementos, ícones, botão giratório, folhas e gestos.
import { valor, normal, avisa } from "./estado.js";

export const $ = (id) => document.getElementById(id);
// Todo texto entra por textContent: nomes vindos de plugins nunca viram HTML.
export function h(tag, at = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(at)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "style") e.style.cssText = v;
    else if (k in e && k !== "list" && k !== "form") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...filhos.flat().filter((x) => x != null && x !== false));
  return e;
}
const TR = {
  toca: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  para: '<path d="M6 6h12v12H6z" fill="currentColor"/>',
  grava: '<circle cx="12" cy="12" r="7" fill="currentColor"/>',
  inicio: '<path d="M6 5v14M19 5L9 12l10 7z" fill="currentColor"/>',
  desfaz: '<path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3"/>',
  refaz: '<path d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  metro: '<path d="M8 3h8l3 18H5zM12 16l6-10"/>',
  laco: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 01-3 3H3"/>',
  fecha: '<path d="M6 6l12 12M18 6L6 18"/>',
  sobe: '<path d="M6 15l6-6 6 6"/>',
  desce: '<path d="M6 9l6 6 6-6"/>',
  liga: '<path d="M12 3v9M6.5 7a8 8 0 1011 0"/>',
  lixo: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  arranjo: '<path d="M3 6h9M8 12h12M4 18h7"/>',
  editar: '<path d="M4 20l1-5L16 4l4 4L9 19zM14 6l4 4"/>',
  tocar: '<path d="M4 4h16v16H4zM9.3 4v9M14.6 4v9M9.3 13v7M14.6 13v7"/>',
  caixas: '<path d="M4 8h16v12H4zM4 8l3-4h10l3 4M10 12h4"/>',
  mesa: '<path d="M6 4v16M12 4v16M18 4v16M4 9h4M10 15h4M16 7h4"/>',
};
export const ic = (n) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", "i");
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = TR[n];
  return s;
};
export const bic = (n, rotulo, onclick, at = {}) => h("button", { type: "button", className: "ic", "aria-label": rotulo, onclick, ...at }, ic(n));
export const bt = (txt, onclick, at = {}) => h("button", { type: "button", onclick, ...at }, txt);

export function avisar(txt) {
  const c = $("avisos");
  // Um <dialog> modal cobre a página; o popover põe o aviso por cima dele.
  if (c.showPopover) {
    c.popover = "manual";
    if (c.matches(":popover-open")) c.hidePopover();
    c.showPopover();
  }
  const d = h("div", {}, txt);
  c.append(d);
  while (c.children.length > 3) c.firstChild.remove();
  setTimeout(() => d.remove(), 3000 + txt.length * 45);
}
export const tenta = (f) => async (...a) => {
  try {
    return await f(...a);
  } catch (e) {
    console.error(e);
    if (e.semMic) return avisa("sem-mic");
    avisar(e.message || String(e));
  }
};

export function folha(titulo, ...corpo) {
  const d = h("dialog", { "aria-label": titulo });
  const div = h("div", {}, ...corpo);
  d.append(h("header", {}, h("h2", {}, titulo), bic("fecha", "Fechar", () => d.close())), div);
  d.addEventListener("click", (e) => e.target === d && d.close());
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
  d.corpo = div;
  return d;
}
export function lista(titulo, itens, intro) {
  const d = folha(titulo, intro && h("p", { className: "fraca" }, intro), h("div", { className: "lista" }, itens.filter(Boolean).map((i) =>
    i.grupo ? h("h3", {}, i.grupo) : h("button", { type: "button", className: i.perigo ? "perigo" : "", onclick: () => (d.close(), i.f()) }, i.nome, i.desc && h("small", {}, i.desc)))));
  return d;
}
export const pergunta = (titulo, texto, sim) =>
  new Promise((ok) => {
    const d = folha(titulo, h("p", {}, texto), h("div", { className: "dois" }, bt("Cancelar", () => d.close()), bt(sim, () => (ok(true), d.close()), { className: "forte" })));
    d.addEventListener("close", () => ok(false));
  });
export const pedeTexto = (titulo, val) =>
  new Promise((ok) => {
    const i = h("input", { value: val, maxLength: 60, id: "campo-texto", "aria-label": titulo });
    const vai = () => (ok(i.value.trim() || null), d.close());
    i.onkeydown = (e) => e.key === "Enter" && vai();
    const d = folha(titulo, i, bt("Salvar", vai, { className: "forte" }));
    d.addEventListener("close", () => ok(null));
    i.focus();
    i.select();
  });
export const campo = (rotulo, el, val) => h("label", { className: "campo" }, h("span", {}, rotulo, val || ""), el);
export function deslize(rotulo, min, max, passo, v, fmt, muda, solta) {
  const o = h("output", {}, fmt(v));
  const i = h("input", { type: "range", min, max, step: passo });
  i.value = v;
  i.oninput = () => ((o.textContent = fmt(+i.value)), muda?.(+i.value));
  i.onchange = () => solta?.(+i.value);
  return campo(rotulo, i, o);
}

export function formata(p, v) {
  if (p.opcoes) return p.opcoes[Math.round(v)];
  if (p.un === "%") return Math.round(v * 100) + "%";
  if (p.un === "nota") return nomeNota(Math.round(v));
  if (p.un === "Hz" && v >= 1000) return (v / 1000).toFixed(v < 10000 ? 2 : 1).replace(".", ",") + " kHz";
  if (p.un === "s" && v < 1) return Math.round(v * 1000) + " ms";
  const a = Math.abs(v);
  return v.toFixed(a >= 100 ? 0 : a >= 10 ? 1 : 2).replace(".", ",") + (p.un ? " " + p.un : "");
}
const NOTAS = ["Dó", "Dó♯", "Ré", "Ré♯", "Mi", "Fá", "Fá♯", "Sol", "Sol♯", "Lá", "Lá♯", "Si"];
export const nomeNota = (n) => NOTAS[n % 12] + (Math.floor(n / 12) - 1);
export { NOTAS };

// Botão giratório: arrasta na vertical, dois toques voltam ao valor inicial, setas no teclado.
export function knob(p, v, muda, solta) {
  const arco = (x) => {
    const a = (-225 + 270 * x) * (Math.PI / 180);
    return [26 + 20 * Math.cos(a), 26 + 20 * Math.sin(a)];
  };
  const [x0, y0] = arco(0);
  const [x1, y1] = arco(1);
  const el = h("div", { className: "knob", tabIndex: 0, role: "slider", "aria-label": p.nome, "aria-valuemin": p.min, "aria-valuemax": p.max });
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 52 52");
  s.innerHTML = `<path d="M${x0} ${y0}A20 20 0 1 1 ${x1} ${y1}" fill="none" stroke="#0a262b" stroke-width="5" stroke-linecap="round"/><path class="v" fill="none" stroke="#ffc53d" stroke-width="5" stroke-linecap="round"/><circle cx="26" cy="26" r="13" fill="#0a262b"/><path class="p" stroke="#fff3dc" stroke-width="3" stroke-linecap="round"/>`;
  const o = h("output");
  el.append(s, h("label", {}, p.nome), o);
  let n;
  const pinta = () => {
    n = Math.max(0, Math.min(1, normal(p, v)));
    const [x, y] = arco(n);
    s.querySelector(".v").setAttribute("d", n > 0.002 ? `M${x0} ${y0}A20 20 0 ${n > 2 / 3 ? 1 : 0} 1 ${x} ${y}` : "");
    s.querySelector(".p").setAttribute("d", `M${26 + (x - 26) * 0.28} ${26 + (y - 26) * 0.28}L${26 + (x - 26) * 0.56} ${26 + (y - 26) * 0.56}`);
    o.textContent = formata(p, v);
    el.setAttribute("aria-valuenow", v);
    el.setAttribute("aria-valuetext", o.textContent);
  };
  el.poe = (x) => ((v = x), pinta());
  const bota = (x) => ((v = valor(p, x)), pinta(), muda(v, Math.max(0, Math.min(1, x))));
  let y = 0;
  let acc = 0;
  let ult = 0;
  el.onpointerdown = (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    y = e.clientY;
    acc = n;
    if (e.timeStamp - ult < 320) (v = p.def), pinta(), muda(v, n), (acc = n);
    ult = e.timeStamp;
    el.focus({ preventScroll: true });
  };
  el.onpointermove = (e) => {
    if (!el.hasPointerCapture(e.pointerId)) return;
    acc = Math.max(0, Math.min(1, acc + (y - e.clientY) / (e.shiftKey ? 900 : 190)));
    if (y !== e.clientY) bota(acc);
    y = e.clientY;
  };
  el.onpointerup = el.onpointercancel = () => solta?.(v);
  el.onkeydown = (e) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (d) e.preventDefault(), bota(n + d * 0.02), solta?.(v);
  };
  pinta();
  return el;
}

// Gestos de canvas: toque, toque duplo, arrastar objeto, rolar e pinça.
export function gestos(c, cb) {
  const ps = new Map();
  let g = null;
  let ult = { t: 0, x: 0, y: 0 };
  let pin = null;
  const xy = (e) => {
    const r = c.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const par = () => {
    const [a, b] = [...ps.values()];
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, dx: Math.abs(a[0] - b[0]), dy: Math.abs(a[1] - b[1]) };
  };
  c.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try {
      c.setPointerCapture(e.pointerId);
    } catch {}
    const [x, y] = xy(e);
    ps.set(e.pointerId, [x, y]);
    if (ps.size === 2) {
      if (g?.moveu) g.obj?.solta?.();
      g = null;
      pin = par();
    } else if (ps.size === 1) g = { x, y, ux: x, uy: y, t: e.timeStamp, obj: cb.pega?.(x, y) || null };
  });
  c.addEventListener("pointermove", (e) => {
    if (!ps.has(e.pointerId)) return;
    const [x, y] = xy(e);
    ps.set(e.pointerId, [x, y]);
    if (ps.size >= 2 && pin) {
      const n = par();
      cb.rola?.(pin.x - n.x, pin.y - n.y);
      const deitado = n.dx >= n.dy;
      if (deitado && pin.dx > 24) cb.zoom?.(n.dx / pin.dx, n.x, "x");
      else if (!deitado && pin.dy > 24) cb.zoom?.(n.dy / pin.dy, n.y, "y");
      pin = n;
    } else if (g) {
      if (!g.moveu && Math.hypot(x - g.x, y - g.y) < 7) return;
      g.moveu = true;
      if (g.obj) g.obj.move(x, y, x - g.x, y - g.y);
      else cb.rola?.(g.ux - x, g.uy - y);
      g.ux = x;
      g.uy = y;
    }
  });
  const fim = (e) => {
    if (!ps.delete(e.pointerId)) return;
    if (ps.size < 2) pin = null;
    if (!g) return;
    const { x, y, t, moveu, obj } = g;
    g = null;
    if (moveu) return obj?.solta?.();
    if (e.type === "pointercancel") return;
    if (e.timeStamp - ult.t < 340 && Math.hypot(x - ult.x, y - ult.y) < 26 && cb.duplo) {
      ult.t = 0;
      cb.duplo(x, y);
    } else {
      ult = { t: e.timeStamp, x, y };
      cb.toque?.(x, y, e.timeStamp - t > 420);
    }
  };
  c.addEventListener("pointerup", fim);
  c.addEventListener("pointercancel", fim);
  // Sem isto, o clique que o celular gera após o toque cairia na folha recém-aberta e a fecharia.
  c.addEventListener("touchend", (e) => e.preventDefault(), { passive: false });
  c.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) cb.zoom?.(Math.exp(-e.deltaY / 300), xy(e)[0], "x");
    else cb.rola?.(e.shiftKey ? e.deltaY : e.deltaX, e.shiftKey ? 0 : e.deltaY);
  }, { passive: false });
}
// Canvas nítido que se redesenha só quando algo muda.
export function tela(c, desenha) {
  let w = 0;
  let hh = 0;
  let pend = false;
  const x = c.getContext("2d");
  const pinta = () => {
    pend = false;
    if (!w || !hh || !c.isConnected) return;
    const d = Math.min(devicePixelRatio || 1, 2);
    if (c.width !== Math.round(w * d) || c.height !== Math.round(hh * d)) (c.width = Math.round(w * d)), (c.height = Math.round(hh * d));
    x.setTransform(d, 0, 0, d, 0, 0);
    desenha(x, w, hh);
  };
  const pede = () => {
    if (!pend) (pend = true), requestAnimationFrame(pinta);
  };
  const ro = new ResizeObserver(([e]) => {
    w = e.contentRect.width;
    hh = e.contentRect.height;
    pede();
  });
  ro.observe(c);
  document.fonts?.ready.then(pede);
  return Object.defineProperties(pede, { w: { get: () => w }, h: { get: () => hh }, fecha: { value: () => ro.disconnect() } });
}
export const FONTE = 'Familjen, "Trebuchet MS", sans-serif';

const cachePicos = new Map();
function picosDe(s) {
  let p = cachePicos.get(s.id);
  if (p) return p;
  const x = s.canais[0];
  p = new Float32Array(Math.ceil(x.length / 256));
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    if (a > p[i >> 8]) p[i >> 8] = a;
  }
  cachePicos.set(s.id, p);
  return p;
}
// Desenha a onda de um trecho (em segundos) numa área.
export function onda(ctx, s, t0, t1, x, y, w, alt) {
  const p = picosDe(s);
  const a = (t0 * s.sr) / 256;
  const b = (t1 * s.sr) / 256;
  const de = Math.max(0, Math.floor(-x));
  const ate = Math.min(w, ctx.canvas.width - x);
  ctx.beginPath();
  for (let i = de; i < ate; i += 2) {
    const j0 = Math.floor(a + ((b - a) * i) / w);
    const j1 = Math.max(j0 + 1, Math.floor(a + ((b - a) * (i + 2)) / w));
    let m = 0;
    for (let j = Math.max(0, j0); j < j1 && j < p.length; j++) if (p[j] > m) m = p[j];
    const g = Math.max(1, Math.min(1, m) * alt);
    ctx.rect(x + i, y + (alt - g) / 2, 1.5, g);
  }
  ctx.fill();
}
export const escolheArquivo = (aceita, varios) =>
  new Promise((ok) => {
    const i = h("input", { type: "file", accept: aceita, multiple: !!varios, style: "display:none" });
    i.onchange = () => (ok([...i.files]), i.remove());
    i.oncancel = () => (ok([]), i.remove());
    document.body.append(i);
    i.click();
  });
