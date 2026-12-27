// Telas Caixas (instrumento + efeitos da trilha), loja de plugins e Mesa.
import { E, trilhaSel, mudou, ouve, avisa, defs, mod, bd, normal } from "./estado.js";
import { h, bt, bic, knob, lista, folha, avisar, tenta, pedeTexto, pergunta, campo, escolheArquivo, $ } from "./ui.js";
import { painel, poeAfina } from "./afina.js";
import * as audio from "./audio.js";
import * as plugins from "./plugins.js";
import { escolheSample, entrega } from "./arquivos.js";
import { opcoesTrilha } from "./arranjo.js";

const erros = new Map();
ouve("caixa-erro", (m) => {
  erros.set(m.tipo, m.e);
  avisar(`A caixa ${defs.get(m.tipo)?.nome || m.tipo} foi desligada: ${m.e}`);
  avisa("tela");
});
// Girar um botão com Gravar ligado escreve a automação.
function registra(t, alvo, n) {
  if (!E.gravando || !E.tocando || E.pre || !t.autos) return;
  let a = t.autos.find((x) => x.alvo === alvo);
  if (!a) t.autos.push((a = { alvo, pts: [] }));
  const ult = registra.ult?.a === a ? registra.ult.b : E.pos;
  a.pts = a.pts.filter(([b]) => (ult <= E.pos ? b < ult || b > E.pos : b !== E.pos));
  a.pts.push([Math.round(E.pos * 1000) / 1000, n]);
  a.pts.sort((x, y) => x[0] - y[0]);
  registra.ult = { a, b: E.pos };
  audio.manda({ t: "projeto", p: E.p });
}

let noMestre = false;
export function rack(raiz) {
  const t = noMestre ? { ...E.p.mestre, nome: "Master", id: "mestre", mestre: true } : trilhaSel();
  if (!t) return void raiz.replaceChildren(h("div", { className: "vazio" }, "Crie uma trilha no arranjo."));
  const real = noMestre ? E.p.mestre : t;
  const refaz = () => rack(raiz);
  const ms = [t.inst, ...t.fx].filter(Boolean);
  const cartao = (m) => {
    const d = defs.get(m.tipo);
    const i = real.fx.indexOf(m);
    const move = (k) => () => (real.fx.splice(i, 1), real.fx.splice(i + k, 0, m), mudou(), refaz());
    const tira = bic("lixo", "Remover " + (d?.nome || m.tipo), () => ((real.fx = real.fx.filter((x) => x !== m)), real.autos && (real.autos = real.autos.filter((a) => !a.alvo.startsWith(m.id + ":"))), mudou(), refaz()));
    if (!d)
      return h("article", { className: "caixa off" }, h("header", {}, h("b", {}, m.tipo.replace("x:", "")), i >= 0 && tira), h("p", { className: "erro" }, "Este plugin não está instalado aqui. A música toca sem ele."));
    const pre = Object.keys(d.presets || {});
    const s = pre.length > 0 && h("select", { className: "pre", id: "pre-" + m.id, "aria-label": "Preset", onchange: () => ((m.p = { ...(d.tela && m.p), ...d.presets[s.value] }), mudou(), refaz()) }, h("option", { value: "", disabled: true, selected: true }, "Presets"), pre.map((n) => h("option", {}, n)));
    return h("article", { className: "caixa" + (m.on === false ? " off" : "") },
      h("header", {},
        h("b", {}, d.nome), s,
        i > 0 && bic("sobe", "Subir", move(-1)),
        i >= 0 && i < real.fx.length - 1 && bic("desce", "Descer", move(1)),
        bic("liga", m.on === false ? "Ligar" : "Desligar", () => ((m.on = m.on === false), mudou(), refaz()), { "aria-pressed": String(m.on !== false) }),
        i < 0 ? bic("caixas", "Trocar instrumento", () => trocaInst(real, refaz)) : tira),
      erros.has(m.tipo) && h("p", { className: "erro" }, "Desligada por erro: " + erros.get(m.tipo), " ", bt("Tentar de novo", () => (erros.delete(m.tipo), audio.manda({ t: "recria", tipo: m.tipo }), refaz()))),
      d.sample && h("div", { className: "linha", style: "padding:6px 12px" }, bt(m.dados?.sample ? "Trocar áudio: " + (E.samples.get(m.dados.sample)?.nome || "") : "Escolher um áudio", tenta(async () => {
        const id = await escolheSample();
        if (id) (m.dados = { sample: id }), mudou(), refaz();
      }), { className: m.dados?.sample ? "" : "forte" })),
      d.bateria && h("div", { className: "linha", style: "padding:6px 12px" }, bt("Trocar o som de um pad", () => trocaPad(m, d, refaz))),
      d.tela === "afina" ? painel(m, t, refaz) : h("div", { className: "botoes" }, d.params.map((p) => {
        const v = m.p[p.id] ?? p.def;
        if (p.opcoes) {
          const q = h("select", { id: `${m.id}-${p.id}`, onchange: () => ((m.p[p.id] = +q.value), mudou()) }, p.opcoes.map((o, k) => h("option", { value: k }, o)));
          q.value = v;
          return h("div", { className: "escolha" }, h("label", { htmlFor: `${m.id}-${p.id}` }, p.nome), q);
        }
        const auto = real.autos?.some((a) => a.alvo === `${m.id}:${p.id}`);
        return knob({ ...p, nome: p.nome + (auto ? " ●" : "") }, v, (x, n) => {
          m.p[p.id] = x;
          audio.manda({ t: "param", tr: t.id, mod: m.id, par: p.id, v: x });
          registra(real, `${m.id}:${p.id}`, n);
        }, () => mudou());
      })));
  };
  const quem = h("select", { id: "rack-trilha", "aria-label": "Trilha", onchange: () => {
    noMestre = quem.value === "mestre";
    if (!noMestre) (E.tr = quem.value), (E.clipe = null), avisa("selecao");
    refaz();
  } }, E.p.trilhas.map((x) => h("option", { value: x.id }, x.nome)), h("option", { value: "mestre" }, "Master"));
  quem.value = t.id;
  raiz.replaceChildren(
    h("div", { className: "barra" }, quem, bt("+ Efeito", () => maisEfeito(real, refaz), { className: "forte" }), bt("Cadeias", () => cadeias(real, noMestre, refaz)), bt("Plugins", () => loja(refaz))),
    h("div", { className: "rola" }, ms.map(cartao), !t.fx.length && h("p", { className: "fraca" }, "Sem efeitos. O som passa pelas caixas de cima para baixo.")),
  );
}
const autoria = (d) => (d.instalado ? `Plugin${d.autor ? " de " + d.autor : ""}. ` : "") + (d.desc || "");
function trocaInst(t, f) {
  const ds = [...defs.values()].filter((d) => d.tipo === "instrumento" && !!d.bateria === (t.tipo === "bateria"));
  lista("Trocar instrumento", ds.map((d) => ({ nome: d.nome, desc: autoria(d), f: () => {
    t.autos = t.autos.filter((a) => !a.alvo.startsWith(t.inst?.id + ":"));
    t.inst = mod(d.id);
    mudou();
    f();
  } })));
}
function maisEfeito(t, f) {
  lista("Adicionar efeito", [...defs.values()].filter((d) => d.tipo === "efeito").map((d) => ({ nome: d.nome, desc: autoria(d), f: () => (d.id === "afina" ? poeAfina(t) : (t.fx.push(mod(d.id)), mudou()), f()) })));
}
function trocaPad(m, d, f) {
  lista("Qual pad?", d.pads.map((n, i) => {
    const s = m.dados?.pads?.[i];
    return { nome: n, desc: s ? E.samples.get(s)?.nome || "Áudio seu" : "Som sintetizado", f: () =>
      lista(n, [
        { nome: "Escolher um áudio", f: tenta(async () => {
          const id = await escolheSample();
          if (!id) return;
          m.dados = { pads: { ...m.dados?.pads, [i]: id } };
          mudou();
          f();
        }) },
        s && { nome: "Voltar ao som sintetizado", f: () => ((m.dados = { pads: { ...m.dados.pads } }), delete m.dados.pads[i], mudou(), f()) },
      ]) };
  }));
}

// ── cadeias ──
async function cadeias(t, mestre, f) {
  const cs = await bd.todos("cadeias");
  const usa = (c) => {
    const falta = plugins.faltando(c);
    plugins.aplica(c, t);
    mudou();
    d.close();
    f();
    avisar(falta.length ? "Aplicada, mas falta instalar: " + falta.join(", ") : `Cadeia ${c.nome} aplicada.`);
  };
  const d = folha(
    "Cadeias",
    h("p", { className: "fraca" }, "Uma cadeia guarda todas as caixas desta trilha com seus ajustes. Dá para usar em outra música ou mandar para alguém instalar."),
    bt("Salvar as caixas desta trilha", async () => {
      const nome = await pedeTexto("Nome da cadeia", t.nome || "Master");
      if (!nome) return;
      const c = plugins.deTrilha(t, nome);
      await bd.poe("cadeias", c.id, c);
      d.close();
      cadeias(t, mestre, f);
    }, { className: "forte" }),
    h("div", { className: "lista" }, cs.map((c) =>
      h("div", { className: "item" }, h("span", {}, c.nome, h("small", {}, c.caixas.map((x) => defs.get(x.tipo)?.nome || x.tipo.replace("x:", "")).join(", "))),
        bt("Usar", () => usa(c)),
        bt("Enviar", tenta(() => entrega(c.nome.replace(/[^\w-]+/g, "-") + ".cadeia.json", new TextEncoder().encode(JSON.stringify(c, null, 2)), "application/json"))),
        bic("lixo", "Apagar " + c.nome, async () => (await bd.tira("cadeias", c.id), d.close(), cadeias(t, mestre, f)))))),
  );
}

// ── loja ──
const CATALOGO = ["vinil", "robo", "chuveiro", "sanfona"];
async function confirma(texto, depois) {
  const pl = plugins.analisa(texto);
  if (pl.classe === "cadeia") {
    await plugins.instala(pl);
    avisar(`Cadeia ${pl.nome} instalada. Ela está em Cadeias.`);
    return depois?.();
  }
  const { manifesto: m } = pl;
  const est = h("p", { role: "status" }, "Testando num ambiente isolado…");
  const b = bt("Instalar", tenta(async () => {
    b.disabled = true;
    await plugins.instala(pl);
    erros.delete(m.id);
    d.close();
    avisar(`${m.nome} instalado. Procure em ${m.tipo === "efeito" ? "+ Efeito" : "+ Trilha"}.`);
    depois?.();
  }), { className: "forte", disabled: true });
  const ja = plugins.instalados.get(m.id);
  const d = folha(
    m.nome,
    m.desc && h("p", {}, m.desc),
    h("p", { className: "fraca" }, `${m.tipo === "efeito" ? "Efeito" : "Instrumento"} · versão ${m.versao}${m.autor ? " · " + m.autor : ""} · ${m.params.length} controles`),
    ja && h("p", {}, `Substitui a versão ${ja.manifesto.versao} já instalada.`),
    est,
    h("p", { className: "fraca" }, "O plugin roda só dentro do motor de som, sem acesso à internet, às suas gravações salvas ou à tela. Mesmo assim, instale só o que vier de quem você confia."),
    b,
  );
  try {
    const r = await plugins.testa(pl);
    est.textContent = r.avisos.length ? r.avisos.join(" ") : "Passou no teste.";
    b.disabled = false;
  } catch (e) {
    est.textContent = "Não passou no teste: " + e.message;
  }
}
export function loja(f) {
  const refaz = () => (d.close(), f?.(), loja(f));
  const cola = h("textarea", { id: "cola-plugin", placeholder: "/* caixa { … } */ class Plugin { … }", spellcheck: false, "aria-label": "Código do plugin" });
  const link = h("input", { id: "link-plugin", type: "url", placeholder: "https://github.com/…/plugin.js", autocapitalize: "off" });
  const pedido = h("input", { id: "pedido-plugin", placeholder: "Um eco que sobe de tom a cada repetição", maxLength: 300 });
  const cat = h("div", { className: "lista" });
  const criar = bt("Criar com o Claude", tenta(async () => {
    const q = pedido.value.trim();
    if (!q) return avisar("Descreva o som ou o efeito que você quer.");
    criar.disabled = true;
    criar.textContent = "Escrevendo o plugin…";
    try {
      const { text } = await claudeIA(plugins.GUIA + q, { cache: false, modelTier: "complex" });
      cola.value = text;
      await confirma(text, refaz);
    } finally {
      criar.disabled = false;
      criar.textContent = "Criar com o Claude";
    }
  }), { hidden: true, className: "forte" });
  let claudeIA;
  window.claude?.use?.("sample").then((s) => s && ((claudeIA = s), (criar.hidden = false)));
  const ins = [...plugins.instalados.values()];
  const d = folha(
    "Plugins",
    ins.length > 0 && h("h3", {}, "Instalados"),
    h("div", { className: "lista" }, ins.map(({ manifesto: m }) =>
      h("div", { className: "item" }, h("span", {}, m.nome, h("small", {}, `${m.tipo === "efeito" ? "Efeito" : "Instrumento"} · ${m.versao}`)),
        bic("lixo", "Remover " + m.nome, async () => {
          if (await pergunta("Remover plugin", `As músicas que usam ${m.nome} vão tocar sem ele.`, "Remover")) await plugins.remove(m.id), mudou({ historico: false }), refaz();
        })))),
    h("h3", {}, "Prontos para instalar"),
    cat,
    h("h3", {}, "Instalar um arquivo, link ou texto"),
    bt("Escolher arquivo", tenta(async () => {
      const [a] = await escolheArquivo(".js,.json,.txt,text/plain,text/javascript,application/json");
      if (a) await confirma(await a.text(), refaz);
    })),
    campo("Link", link),
    bt("Instalar pelo link", tenta(async () => confirma(await plugins.baixa(link.value), refaz))),
    campo("Texto do plugin", cola),
    bt("Instalar o texto colado", tenta(() => confirma(cola.value, refaz))),
    h("h3", {}, "Inventar um plugin"),
    h("p", { className: "fraca" }, "Descreva o que você quer. O pedido já sai com o formato que o Caixote entende; depois é só colar a resposta acima."),
    campo("O que ele faz", pedido),
    criar,
    bt("Copiar pedido para o Claude", tenta(async () => {
      const txt = plugins.GUIA + (pedido.value.trim() || "(descreva aqui)");
      try {
        await navigator.clipboard.writeText(txt);
        avisar("Copiado. Cole numa conversa com o Claude.");
      } catch {
        cola.value = txt;
        cola.focus();
        cola.select();
        avisar("Selecione e copie o texto que apareceu no campo acima.");
      }
    })),
  );
  for (const n of CATALOGO)
    fetch(new URL(`../catalogo/${n}.js`, import.meta.url)).then((r) => r.text()).then((txt) => {
      const { manifesto: m } = plugins.analisa(txt);
      if (plugins.instalados.get(m.id)?.manifesto.versao === m.versao) return;
      cat.append(h("div", { className: "item" }, h("span", {}, m.nome, h("small", {}, m.desc)), bt("Instalar", tenta(() => confirma(txt, refaz)))));
    }).catch((e) => console.warn(n, e));
}

// ── mesa ──
let medidores = [];
ouve("pos", () => {
  for (const [id, el] of medidores) {
    const p = id === "mestre" ? audio.picos.m : audio.picos.tr[id] || 0;
    const n = p > 0.001 ? Math.max(0, Math.min(1, 1 + (20 * Math.log10(p)) / 54)) : 0;
    el.n = Math.max(n, (el.n || 0) - 0.05);
    el.style.transform = `scaleY(${el.n})`;
  }
});
export function mesa(raiz) {
  medidores = [];
  const refaz = () => mesa(raiz);
  const db = (v) => (v < 0.01 ? "−∞" : (40 * Math.log10(v / 0.8)).toFixed(1).replace(".", ",").replace("-", "−")) + " dB";
  const canal = (t, id) => {
    const cabo = h("div", { className: "cabo" });
    const med = h("i");
    medidores.push([id, med]);
    const val = h("div", { className: "val" });
    const f = h("div", { className: "fader", tabIndex: 0, role: "slider", "aria-label": "Volume " + (t.nome || "Master"), "aria-valuemin": 0, "aria-valuemax": 1 }, h("div", { className: "trilho" }), h("div", { className: "med" }, med), cabo);
    const pinta = () => ((cabo.style.bottom = `calc(12px + (100% - 24px) * ${t.vol})`), (val.textContent = db(t.vol)), f.setAttribute("aria-valuenow", t.vol), f.setAttribute("aria-valuetext", db(t.vol)));
    const bota = (v) => {
      t.vol = Math.max(0, Math.min(1, v));
      pinta();
      audio.manda({ t: "mix", tr: id, par: "vol", v: t.vol });
      registra(t, "vol", t.vol);
    };
    let g = null;
    let ult = 0;
    f.onpointerdown = (e) => {
      f.setPointerCapture(e.pointerId);
      g = { y: e.clientY, v: t.vol };
      if (e.timeStamp - ult < 320) bota(0.8), (g.v = 0.8);
      ult = e.timeStamp;
    };
    f.onpointermove = (e) => g && Math.abs(e.clientY - g.y) > 2 && bota(g.v + (g.y - e.clientY) / (f.clientHeight - 24));
    f.onpointerup = f.onpointercancel = () => ((g = null), mudou());
    f.onkeydown = (e) => {
      const k = { ArrowUp: 0.02, ArrowDown: -0.02 }[e.key];
      if (k) e.preventDefault(), bota(t.vol + k), mudou();
    };
    pinta();
    const chave = (k, txt, r) => bt(txt, () => ((t[k] = !t[k]), mudou(), refaz()), { "aria-pressed": String(t[k]), "aria-label": r + " " + t.nome });
    const buses = E.p.trilhas.filter((x) => x.tipo === "bus");
    const sai = id !== "mestre" && t.tipo !== "bus" && buses.length > 0 && h("select", { id: "sai-" + id, "aria-label": "Saída de " + t.nome, onchange: () => ((t.saida = sai.value), mudou()) }, h("option", { value: "" }, "Master"), buses.map((x) => h("option", { value: x.id }, x.nome)));
    if (sai) sai.value = t.saida || "";
    return h("div", { className: "canal", style: `--cor:${t.cor || "#fff3dc"}` },
      h("b", {}, t.nome || "Master"),
      id !== "mestre" && knob({ id: "pan", nome: "Pan " + t.nome, min: -1, max: 1, def: 0, un: "" }, t.pan, (v, n) => ((t.pan = v), audio.manda({ t: "mix", tr: id, par: "pan", v }), registra(t, "pan", n)), () => mudou()),
      f, val,
      id !== "mestre" && h("div", { className: "ms" }, chave("mudo", "M", "Silenciar"), chave("solo", "S", "Solo")),
      sai,
      bt("Caixas", () => {
        noMestre = id === "mestre";
        if (!noMestre) (E.tr = id), (E.clipe = null), avisa("selecao");
        avisa("ir", "caixas");
      }, { style: "font-size:14px;padding:0;background:var(--fundo2)" }));
  };
  raiz.replaceChildren(h("div", { className: "mesa" }, canal(E.p.mestre, "mestre"), E.p.trilhas.map((t) => canal(t, t.id))));
  return () => (medidores = []);
}
ouve("selecao", () => (noMestre &&= E.tela === "caixas"));
