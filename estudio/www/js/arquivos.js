// Importar, exportar, abrir e guardar projetos.
import { E, avisa, abre, bd, mudou, novoId, exemplo, projetoVazio, guardaSample, carregaSamples, samplesDe, apagaProjeto, salva, trilha, mod, CORES, fimMusica, defs, persistente } from "./estado.js";
import { h, bt, folha, lista, avisar, tenta, escolheArquivo, campo, pergunta, pedeTexto, bic, deslize } from "./ui.js";
import * as audio from "./audio.js";
import * as K from "./codec.js";

const limpa = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w -]+/g, "").trim().replace(/\s+/g, "-") || "musica";
const b64 = (u8) => {
  let s = "";
  for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768));
  return btoa(s);
};
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// Cada ambiente entrega arquivos de um jeito: app de iPhone, página do Claude ou navegador comum.
let baixador;
export async function entrega(nome, dados, tipo) {
  const ios = window.webkit?.messageHandlers?.caixote;
  if (ios) {
    const PARTE = 3 * 200_000;
    for (let i = 0; i < dados.length; i += PARTE) await ios.postMessage({ passo: "parte", nome, primeira: i === 0, dados: b64(dados.subarray(i, i + PARTE)) });
    return ios.postMessage({ passo: "envia", nome });
  }
  const blob = new Blob([dados], { type: tipo });
  if (window.claude?.use) {
    baixador ??= await window.claude.use("downloads");
    if (!baixador) throw new Error("Esta visualização não permite salvar arquivos. Abra o link no navegador.");
    // A página do Claude só salva certos formatos; WAV e MIDI vão dentro de um ZIP.
    const ext = nome.split(".").pop();
    const f = /^(zip|json)$/.test(ext) ? { filename: nome, data: blob } : ext === "caixote" ? { filename: nome.replace(/caixote$/, "json"), data: blob } : { filename: nome.replace(/\.\w+$/, ".zip"), data: K.zip([{ nome, dados }]) };
    try {
      return await baixador.save(f);
    } catch (e) {
      throw new Error(e?.code === "declined" ? "Você cancelou o salvamento." : e?.code === "rate_limited" ? "Espere alguns segundos e tente de novo." : "Não foi possível salvar aqui. Abra o link no Safari ou no Chrome.");
    }
  }
  const f = new File([blob], nome, { type: tipo });
  if (matchMedia("(pointer:coarse)").matches && navigator.canShare?.({ files: [f] })) {
    try {
      return await navigator.share({ files: [f] });
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  }
  const a = h("a", { href: URL.createObjectURL(blob), download: nome });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

export function exporta({ so } = {}) {
  const sel = (id, ops) => h("select", { id }, ops.map(([v, t]) => h("option", { value: v }, t)));
  const bits = sel("exp-bits", [["24", "24 bits"], ["16", "16 bits"], ["32", "32 bits float"]]);
  const sr = sel("exp-sr", [["44100", "44,1 kHz"], ["48000", "48 kHz"]]);
  const trecho = sel("exp-trecho", [["tudo", "Música inteira"], ...(E.p.laco.fim > E.p.laco.ini ? [["laco", "Só o trecho do laço"]] : [])]);
  const estado = h("p", { className: "fraca", role: "status" });
  const faz = (f) =>
    async (e) => {
      const bs = d.querySelectorAll("button");
      bs.forEach((b) => (b.disabled = true));
      estado.textContent = "Gerando… mantenha o app aberto.";
      try {
        await f();
        estado.textContent = "Pronto.";
      } catch (er) {
        estado.textContent = er.message || "Não foi possível salvar o arquivo.";
      }
      bs.forEach((b) => (b.disabled = false));
    };
  const area = () => (trecho.value === "laco" ? { de: E.p.laco.ini, ate: E.p.laco.fim, cauda: 0 } : {});
  const gera = async (t) => {
    const r = await audio.renderiza({ so: t?.id, sr: +sr.value, andou: (f) => (estado.textContent = `Gerando${t ? " " + t.nome : ""}… ${Math.round(f * 100)}%`), ...area() });
    return { nome: limpa(E.p.nome) + (t ? "_" + limpa(t.nome) : "") + ".wav", dados: K.wav(r.canais, r.sr, +bits.value) };
  };
  const umWav = async (t) => {
    const a = await gera(t);
    await entrega(a.nome, a.dados, "audio/wav");
  };
  const d = folha(
    so ? "Exportar " + so.nome : "Exportar",
    h("div", { className: "dois" }, campo("Qualidade", bits), campo("Taxa", sr)),
    campo("Trecho", trecho),
    bt("Música em WAV", faz(() => umWav(so)), { className: "forte" }),
    !so &&
      bt("Uma WAV por trilha (ZIP)", faz(async () => {
        const ts = E.p.trilhas.filter((t) => t.clipes.length);
        if (!ts.length) throw new Error("Não há trilhas com clipes.");
        const as = [];
        for (const [i, t] of ts.entries()) {
          estado.textContent = "Gerando " + t.nome + "…";
          const a = await gera(t);
          as.push({ ...a, nome: String(i + 1).padStart(2, "0") + "_" + a.nome });
        }
        await entrega(limpa(E.p.nome) + "_trilhas.zip", K.zip(as), "application/zip");
      })),
    !so &&
      bt("Notas em MIDI", faz(async () => {
        const ts = E.p.trilhas.filter((t) => t.clipes.some((c) => c.notas));
        if (!ts.length) throw new Error("Não há notas para exportar.");
        const evs = (t) =>
          t.clipes.filter((c) => c.notas && !c.mudo).flatMap((c) => {
            const r = [];
            const l = c.laco || c.dur;
            for (let o = 0; o < c.dur; o += l) for (const n of c.notas) if (n.t < l && o + n.t < c.dur) r.push({ b: c.ini + o + n.t, n: n.n, v: n.v, d: Math.min(n.d, c.dur - o - n.t) });
            return r;
          });
        await entrega(limpa(E.p.nome) + ".mid", K.midiGrava(E.p.bpm, ts.map((t) => ({ nome: t.nome, bateria: t.tipo === "bateria", evs: evs(t) }))), "audio/midi");
      })),
    !so &&
      bt("Projeto completo (.caixote)", faz(async () => {
        const samples = [...samplesDe(E.p)].map((id) => E.samples.get(id)).filter(Boolean).map((s) => ({ id: s.id, nome: s.nome, sr: s.sr, canais: s.canais.map((c) => b64(new Uint8Array(Int16Array.from(c, (x) => Math.max(-1, Math.min(1, x)) * 32767).buffer))) }));
        await entrega(limpa(E.p.nome) + ".caixote", new TextEncoder().encode(JSON.stringify({ caixote: 1, projeto: E.p, samples })), "application/json");
      })),
    estado,
  );
}

export async function importaAudio(t, ini = Math.max(0, Math.floor(E.pos))) {
  const [f] = await escolheArquivo("audio/*,.wav,.mp3,.flac,.ogg,.m4a,.aac");
  if (!f) return;
  avisar("Lendo " + f.name + "…");
  const { sr, canais } = await audio.decodifica(await f.arrayBuffer());
  const id = await guardaSample(canais, sr, f.name.replace(/\.\w+$/, "").slice(0, 40));
  const c = { id: novoId(), ini, dur: ((canais[0].length / sr) * E.p.bpm) / 60, sample: id, corte: 0, ganho: 1, fadeE: 0, fadeS: 0 };
  t.clipes.push(c);
  E.tr = t.id;
  E.clipe = c.id;
  mudou();
  avisa("selecao");
}
export async function escolheSample() {
  const [f] = await escolheArquivo("audio/*,.wav,.mp3,.flac,.ogg,.m4a,.aac");
  if (!f) return null;
  const { sr, canais } = await audio.decodifica(await f.arrayBuffer());
  return guardaSample(canais, sr, f.name.replace(/\.\w+$/, "").slice(0, 40));
}
async function importaMidi() {
  const [f] = await escolheArquivo(".mid,.midi,audio/midi");
  if (!f) return;
  const { bpm, trilhas } = K.midiLe(await f.arrayBuffer());
  if (!trilhas.length) throw new Error("Este MIDI não tem notas.");
  if (bpm && !E.p.trilhas.some((t) => t.clipes.length)) E.p.bpm = Math.round(Math.max(40, Math.min(240, bpm)) * 10) / 10;
  // General MIDI → peças da Lata
  const GM = { 35: 36, 36: 36, 38: 37, 40: 37, 39: 38, 42: 39, 44: 39, 46: 40, 49: 40, 51: 40, 57: 40, 41: 41, 43: 41, 45: 41, 47: 41, 48: 41, 50: 41, 37: 42, 56: 43 };
  for (const m of trilhas) {
    const notas = m.bateria ? m.notas.map((n) => ({ ...n, n: GM[n.n] || 42 })) : m.notas;
    const dur = Math.ceil(Math.max(...notas.map((n) => n.t + n.d)) / 4) * 4;
    E.p.trilhas.push(trilha(m.bateria ? "bateria" : "notas", { nome: (m.nome || (m.bateria ? "Bateria" : "MIDI")).slice(0, 30), cor: CORES[E.p.trilhas.length % 8], inst: mod(m.bateria ? "kit" : "sino"), clipes: [{ id: novoId(), ini: 0, dur, laco: dur, notas }] }));
  }
  mudou();
  avisar(trilhas.length + (trilhas.length > 1 ? " trilhas importadas." : " trilha importada."));
}

// Confere um projeto de fora antes de abrir: só entram campos com o formato esperado.
export function saneia(p) {
  const n = (x, a, b, d) => (Number.isFinite(+x) ? Math.max(a, Math.min(b, +x)) : d);
  const s = (x, d = "", m = 40) => String(x ?? d).slice(0, m);
  const id = (x) => (/^[a-z0-9]{3,20}$/.test(x) ? x : novoId());
  const m = (x) =>
    x && typeof x.tipo === "string"
      ? { id: id(x.id), tipo: s(x.tipo, "", 50), on: x.on !== false, p: Object.fromEntries(Object.entries(x.p || {}).filter(([k, v]) => /^\w{1,24}$/.test(k) && Number.isFinite(v))), ...(x.dados && { dados: { ...(x.dados.sample && { sample: s(x.dados.sample) }), ...(x.dados.pads && { pads: Object.fromEntries(Object.entries(x.dados.pads).filter(([k]) => /^[0-7]$/.test(k)).map(([k, v]) => [k, v && s(v)])) }) } }) }
      : null;
  if (!Array.isArray(p?.trilhas)) throw new Error("Este arquivo não é um projeto do Caixote.");
  const ini = n(p.laco?.ini, 0, 1e4, 0);
  return {
    v: 1, id: id(p.id), nome: s(p.nome, "Sem nome", 60), bpm: n(p.bpm, 40, 240, 120), swing: n(p.swing, 0, 1, 0), tom: n(p.tom, 0, 11, 0) | 0, escala: n(p.escala, 0, 7, 0) | 0,
    laco: { on: !!p.laco?.on, ini, fim: n(p.laco?.fim, ini, 1e4, ini) },
    mestre: { vol: n(p.mestre?.vol, 0, 1, 0.8), fx: (p.mestre?.fx || []).map(m).filter(Boolean) },
    trilhas: p.trilhas.slice(0, 64).map((t) => ({
      id: id(t.id), tipo: ["notas", "bateria", "audio", "bus"].includes(t.tipo) ? t.tipo : "notas", nome: s(t.nome, "Trilha", 30), cor: /^#[0-9a-f]{6}$/i.test(t.cor) ? t.cor : CORES[0],
      inst: m(t.inst), fx: (t.fx || []).map(m).filter(Boolean), vol: n(t.vol, 0, 1, 0.8), pan: n(t.pan, -1, 1, 0), mudo: !!t.mudo, solo: !!t.solo, saida: s(t.saida),
      autos: (t.autos || []).filter((a) => /^\w+(:\w+)?$/.test(a.alvo)).map((a) => ({ alvo: a.alvo, pts: (a.pts || []).map(([b, v]) => [n(b, 0, 1e4, 0), n(v, 0, 1, 0)]).sort((x, y) => x[0] - y[0]) })),
      clipes: (t.clipes || []).map((c) => {
        const b = { id: id(c.id), ini: n(c.ini, 0, 1e4, 0), dur: n(c.dur, 0.05, 1e4, 4), ...(c.mudo && { mudo: true }) };
        if (c.sample) return { ...b, sample: s(c.sample), ...(c.render && { render: s(c.render) }), corte: n(c.corte, 0, 1e4, 0), ganho: n(c.ganho, 0, 4, 1), fadeE: n(c.fadeE, 0, 60, 0), fadeS: n(c.fadeS, 0, 60, 0), semi: n(c.semi, -24, 24, 0), fator: n(c.fator, 0.25, 4, 1), inv: !!c.inv, norm: !!c.norm, volta: !!c.volta, ...(Array.isArray(c.afina?.notas) && { afina: { reto: n(c.afina.reto, 0, 1, 0), notas: c.afina.notas.slice(0, 5000).map((x) => ({ a: n(x.a, 0, 1e4, 0), b: n(x.b, 0, 1e4, 0), de: n(x.de, 0, 127, 60), para: n(x.para, 0, 127, 60), ...(x.reto != null && { reto: n(x.reto, 0, 1, 0) }) })) } }) };
        return { ...b, laco: n(c.laco, 0.25, 1e4, b.dur), notas: (c.notas || []).slice(0, 20000).map((x) => ({ t: n(x.t, 0, 1e4, 0), n: n(x.n, 0, 127, 60) | 0, d: n(x.d, 0.01, 1e4, 0.25), v: n(x.v, 0.01, 1, 0.8) })) };
      }),
    })),
  };
}
async function troca(p) {
  if (E.tocando) await audio.para();
  await salva();
  E.pos = 0;
  abre(p);
  const f = await carregaSamples(p);
  if (f.length) avisar(f.length + " áudio(s) deste projeto não estão no aparelho.");
  const falta = [...new Set(p.trilhas.flatMap((t) => [t.inst, ...t.fx]).filter((m) => m && !defs.has(m.tipo)).map((m) => m.tipo.replace("x:", "")))];
  if (falta.length) avisar("Falta instalar: " + falta.join(", "));
  audio.vai(0);
  await salva();
}
async function abreArquivo() {
  const [f] = await escolheArquivo(".caixote,.json,application/json");
  if (!f) return;
  let j;
  try {
    j = JSON.parse(await f.text());
  } catch {
    throw new Error("Não consegui ler este arquivo de projeto.");
  }
  const p = saneia(j.projeto);
  p.id = novoId();
  for (const s of j.samples || []) {
    if (E.samples.has(s.id) || (await bd.le("samples", s.id))) continue;
    const o = { id: String(s.id), nome: String(s.nome || ""), sr: +s.sr || 44100, canais: s.canais.slice(0, 2).map((c) => Float32Array.from(new Int16Array(deB64(c).buffer), (x) => x / 32767)) };
    E.samples.set(o.id, o);
    await bd.poe("samples", o.id, o);
  }
  await troca(p);
}
async function projetos() {
  const ps = (await bd.todos("projetos")).sort((a, b) => b.salvoEm - a.salvoEm);
  const d = folha(
    "Meus projetos",
    h("div", { className: "lista" }, ps.map((p) =>
      h("div", { className: "item" },
        h("span", {}, p.nome, h("small", {}, `${p.bpm} BPM · ${p.trilhas.length} trilhas · ${new Date(p.salvoEm).toLocaleDateString("pt-BR")}`)),
        bt(p.id === E.p.id ? "Aberto" : "Abrir", tenta(async () => (d.close(), troca(saneia(p)))), { disabled: p.id === E.p.id }),
        p.id !== E.p.id && bic("lixo", "Apagar " + p.nome, async () => {
          if (await pergunta("Apagar projeto", `“${p.nome}” e as gravações dele somem deste aparelho. Não dá para desfazer.`, "Apagar")) await apagaProjeto(p.id), d.close(), projetos();
        })))),
    !persistente && h("p", { className: "fraca" }, "Este navegador não deixa guardar dados. Exporte o projeto antes de sair."),
  );
}

export function menu() {
  lista("Projeto", [
    { nome: "Exportar", desc: "WAV, trilhas separadas, MIDI ou projeto", f: () => exporta() },
    { nome: "Importar áudio", desc: "Vira uma trilha nova", f: tenta(async () => {
      const t = trilha("audio", { nome: "Áudio", cor: CORES[E.p.trilhas.length % 8] });
      E.p.trilhas.push(t);
      await importaAudio(t, 0).finally(() => {
        if (!t.clipes.length) E.p.trilhas = E.p.trilhas.filter((x) => x !== t);
      });
    }) },
    { nome: "Importar MIDI", f: tenta(importaMidi) },
    { grupo: "Arquivo" },
    { nome: "Projeto novo", f: tenta(() => troca(projetoVazio())) },
    { nome: "Meus projetos", f: tenta(projetos) },
    { nome: "Abrir arquivo .caixote", f: tenta(abreArquivo) },
    { nome: "Abrir a música de exemplo", f: tenta(() => troca(exemplo())) },
    { grupo: "Som" },
    { nome: "Testar o som", desc: "Se você não ouve nada, comece por aqui", f: testaSom },
    { nome: "Ajustes de áudio", desc: "Latência, contagem e teclado MIDI", f: ajustesAudio },
  ]);
}
export async function renomeia() {
  const n = await pedeTexto("Nome da música", E.p.nome);
  if (n) (E.p.nome = n), mudou();
}
function ajustesAudio() {
  const ms = () => Math.round(audio.atraso() * 1000);
  const est = h("p", { className: "fraca", role: "status" }, audio.ajustes.latencia == null ? "Usando uma estimativa do navegador." : "Usando o valor deste aparelho.");
  let dz;
  const cria = () => deslize("Compensação da gravação", 0, 500, 1, ms(), (v) => v + " ms", null, (v) => ((audio.ajustes.latencia = v / 1000), bd.poe("ajustes", "latencia", v / 1000)));
  dz = cria();
  const cont = bt("Contagem de um compasso", () => {
    audio.ajustes.contagem = !audio.ajustes.contagem;
    cont.setAttribute("aria-pressed", audio.ajustes.contagem);
    bd.poe("ajustes", "contagem", audio.ajustes.contagem);
  }, { "aria-pressed": String(audio.ajustes.contagem) });
  folha(
    "Ajustes de áudio",
    h("p", {}, "Se a voz gravada fica atrasada em relação à base, meça o atraso do aparelho. Ele toca quatro cliques e escuta pelo microfone, sem fone."),
    dz,
    est,
    bt("Medir agora", async (e) => {
      e.target.disabled = true;
      est.textContent = "Escutando…";
      try {
        const v = await audio.medeLatencia();
        est.textContent = `Atraso medido: ${Math.round(v * 1000)} ms.`;
        const n = cria();
        dz.replaceWith(n);
        dz = n;
      } catch (er) {
        est.textContent = er.message;
      }
      audio.fechaMic();
      e.target.disabled = false;
    }, { className: "forte" }),
    h("p", { className: "fraca" }, "Fone Bluetooth atrasa bastante. Para gravar, prefira fone com fio."),
    cont,
    navigator.requestMIDIAccess && bt("Conectar teclado MIDI", async (e) => {
      try {
        const m = await navigator.requestMIDIAccess();
        const liga = () => m.inputs.forEach((i) => (i.onmidimessage = ({ data: [s, n, v] }) => {
          if ((s & 0xf0) === 0x90) audio.nota(n, v / 127);
          else if ((s & 0xf0) === 0x80) audio.nota(n, 0);
        }));
        liga();
        m.onstatechange = liga;
        avisar(m.inputs.size ? "Teclado conectado: " + [...m.inputs.values()].map((i) => i.name).join(", ") : "Nenhum teclado encontrado. Ligue o cabo e ele entra sozinho.");
      } catch {
        avisar("O navegador não liberou o acesso MIDI.");
      }
    }),
  );
}

export function testaSom() {
  const linhas = h("div", { className: "lista" });
  const diz = (ok, txt) => linhas.append(h("div", { className: "item" }, h("span", {}, (ok ? "✓ " : "✕ ") + txt)));
  const tec = h("textarea", { id: "relatorio", readOnly: true, "aria-label": "Relatório técnico", hidden: true });
  const b = bt("Tocar o teste", async () => {
    b.disabled = true;
    linhas.replaceChildren();
    let erro = null;
    try {
      await audio.bipe();
    } catch (e) {
      erro = e.message;
    }
    const c = audio.ctx;
    diz(c?.state === "running", c?.state === "running" ? "O aparelho liberou o som" : "O aparelho não liberou o som");
    diz(!erro, erro ? "Motor: " + erro : audio.modo === "reserva" ? "Motor ligado (modo reserva)" : "Motor ligado");
    let pico = 0;
    if (!erro) {
      await audio.toca();
      for (let i = 0; i < 30; i++) (pico = Math.max(pico, audio.picos.m)), await new Promise((r) => setTimeout(r, 60));
      await audio.para();
      diz(pico > 0.01, pico > 0.01 ? "A música está saindo do motor" : "O motor não gerou som. A música tem clipes?");
    }
    linhas.append(h("p", {}, "Tudo certo aqui e você não ouviu? Aumente o volume com o app aberto, tire o iPhone do silencioso e confira se ele não está ligado a um fone ou caixa Bluetooth."));
    tec.hidden = false;
    tec.value = [navigator.userAgent, `contexto ${c?.state} ${c?.sampleRate} Hz, relógio ${c?.currentTime.toFixed(2)}`, `motor ${audio.modo}, pico ${pico.toFixed(3)}, seguro ${isSecureContext}`, ...audio.diario.slice(-25)].join("\n");
    b.disabled = false;
  }, { className: "forte" });
  folha("Testar o som", h("p", {}, "Você deve ouvir um bipe e depois dois segundos da música."), b, linhas, tec);
}
