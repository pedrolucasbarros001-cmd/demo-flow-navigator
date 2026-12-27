// Ponto de entrada: transporte, abas e ciclo de vida.
import { E, abre, avisa, ouve, bd, mudou, desfaz, refaz, exemplo, iniciaBanco, carregaSamples, faxina, salva, trilhaSel, clipeSel } from "./estado.js";
import { $, h, ic, avisar, folha, campo, bt, tenta } from "./ui.js";
import * as audio from "./audio.js";
import * as plugins from "./plugins.js";
import * as arranjo from "./arranjo.js";
import * as editor from "./editor.js";
import * as tocar from "./tocar.js";
import { rack, mesa } from "./rack.js";
import { menu, renomeia, saneia, importaAudio } from "./arquivos.js";

const TELAS = { arranjo: ["Arranjo"], editar: ["Editar", editor.monta], tocar: ["Tocar", tocar.monta], caixas: ["Caixas", rack], mesa: ["Mesa", mesa] };
let sai = null;
function mostra(t = E.tela) {
  E.tela = t;
  document.body.dataset.tela = t;
  for (const b of $("abas").children) b.dataset.t === t ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
  sai?.();
  sai = null;
  if (TELAS[t][1]) sai = TELAS[t][1]($("painel")) || null;
  else $("painel").replaceChildren();
}
for (const [k, [n]] of Object.entries(TELAS)) {
  const b = h("button", { type: "button", onclick: () => mostra(k) }, ic(k), n);
  b.dataset.t = k;
  $("abas").append(b);
}
ouve("ir", mostra);
ouve("tela", () => mostra());

for (const [id, i] of [["b-desfaz", "desfaz"], ["b-refaz", "refaz"], ["b-menu", "menu"], ["b-inicio", "inicio"], ["b-toca", "toca"], ["b-grava", "grava"], ["b-metro", "metro"], ["b-laco", "laco"]]) $(id).append(ic(i));

const alterna = tenta(async () => (E.tocando ? audio.para() : audio.toca()));
const grava = tenta(async () => {
  if (E.tocando) return audio.para();
  const t = trilhaSel();
  if (!t) throw new Error("Escolha a trilha que vai receber a gravação.");
  if (t.tipo === "bus") throw new Error("Escolha uma trilha de áudio ou de instrumento para gravar.");
  await audio.grava(t.tipo === "audio" ? "audio" : "notas");
  if (E.tela === "arranjo" || E.tela === "tocar") mostra("tocar");
});
ouve("gravar", grava);
$("b-toca").onclick = alterna;
$("b-grava").onclick = grava;
$("b-inicio").onclick = () => audio.vai(0);
$("b-desfaz").onclick = desfaz;
$("b-refaz").onclick = refaz;
$("b-menu").onclick = menu;
$("nome-projeto").onclick = renomeia;
$("b-metro").onclick = () => {
  audio.metronomo(!audio.ajustes.metro);
  $("b-metro").setAttribute("aria-pressed", String(audio.ajustes.metro));
};
$("b-laco").onclick = () => {
  const l = E.p.laco;
  l.on = !l.on;
  if (l.on && l.fim <= l.ini) Object.assign(l, { ini: 0, fim: 16 });
  mudou();
};
let toques = [];
$("b-bpm").onclick = () => {
  const i = h("input", { type: "number", min: 40, max: 240, step: 0.1, value: E.p.bpm, id: "bpm", inputMode: "decimal" });
  const poe = (v) => {
    v = Math.round(Math.max(40, Math.min(240, +v || E.p.bpm)) * 10) / 10;
    // Clipes de áudio têm duração em segundos: ajusta para não cortar nem sobrar.
    for (const t of E.p.trilhas) for (const c of t.clipes) if (c.sample && !c.volta) c.dur *= v / E.p.bpm;
    E.p.bpm = v;
    i.value = v;
    mudou();
  };
  i.onchange = () => poe(i.value);
  toques = [];
  folha("Andamento", campo("Batidas por minuto (40 a 240)", i), bt("Bater o tempo aqui", (e) => {
    toques = [...toques.filter((t) => e.timeStamp - t < 2500), e.timeStamp].slice(-8);
    if (toques.length > 2) poe(60000 / ((toques.at(-1) - toques[0]) / (toques.length - 1)));
  }, { className: "forte", style: "min-height:96px" }));
};

function transporte() {
  $("b-toca").replaceChildren(ic(E.tocando ? "para" : "toca"));
  $("b-toca").setAttribute("aria-label", E.tocando ? "Parar" : "Tocar");
  $("b-grava").classList.toggle("on", !!E.gravando);
}
let antes = "";
ouve("pos", () => {
  const p = E.pre > 0 ? "−" + Math.ceil(E.pre) : `${Math.floor(E.pos / 4) + 1}.${Math.floor(E.pos % 4) + 1}`;
  $("posicao").textContent = p;
  const s = `${E.tocando}${E.gravando}`;
  if (s !== antes) {
    antes = s;
    transporte();
    if (E.tela === "tocar" && trilhaSel()?.tipo === "audio") mostra();
  }
});
ouve("projeto", () => {
  $("nome-projeto").textContent = E.p.nome;
  $("b-bpm").textContent = String(E.p.bpm).replace(".", ",") + " BPM";
  $("b-laco").setAttribute("aria-pressed", String(E.p.laco.on));
  $("b-desfaz").disabled = !E.passado.length;
  $("b-refaz").disabled = !E.futuro.length;
});
let selAntes = "";
ouve("selecao", () => {
  const s = E.tr + "|" + E.clipe;
  if (s !== selAntes && E.tela !== "arranjo" && E.tela !== "mesa") mostra();
  selAntes = s;
});
ouve("aviso", avisar);
ouve("sem-mic", () => {
  const d = folha("O microfone está bloqueado aqui",
    h("p", {}, "Dentro do app do Claude, esta página não pode usar o microfone. Há dois jeitos de gravar:"),
    h("h3", {}, "Gravar direto no Caixote"),
    h("p", {}, "Abra este mesmo link no Safari, toque em Gravar e aceite o microfone. A página recarrega uma vez; depois toque em Gravar de novo. Se já está no Safari, confira se você permitiu o microfone. O projeto daqui não vai junto: exporte antes, no menu, se quiser levar."),
    h("h3", {}, "Usar o gravador do iPhone"),
    h("p", {}, "Grave no app Gravador, toque em Compartilhar, Salvar em Arquivos, e traga a gravação para cá."),
    bt("Escolher uma gravação", tenta(async () => {
      let t = trilhaSel();
      if (t?.tipo !== "audio") t = E.p.trilhas.find((x) => x.tipo === "audio");
      if (!t) throw new Error("Crie uma trilha de áudio primeiro, em + Trilha.");
      d.close();
      await importaAudio(t);
    }), { className: "forte" }));
});
let tSalvo;
ouve("salvo", (ok) => {
  $("salvo").textContent = ok ? "Salvo" : "Não salvou";
  if (!ok) avisar("Não foi possível salvar: o aparelho pode estar sem espaço. Exporte o projeto.");
  clearTimeout(tSalvo);
  tSalvo = setTimeout(() => ($("salvo").textContent = ""), 1500);
});

addEventListener("keydown", (e) => {
  if (e.target.closest("input,textarea,select,dialog")) return;
  if (e.code === "Space") {
    e.preventDefault();
    if (!e.repeat) alterna();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") e.preventDefault(), e.shiftKey ? refaz() : desfaz();
  else if ((e.key === "Delete" || e.key === "Backspace") && E.tela === "arranjo" && clipeSel()) {
    const t = trilhaSel();
    t.clipes = t.clipes.filter((c) => c.id !== E.clipe);
    E.clipe = null;
    mudou();
    avisa("selecao");
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) salva();
  else if (audio.ctx && audio.ctx.state !== "running") audio.ctx.resume().catch(() => {});
});
addEventListener("pagehide", salva);
addEventListener("contextmenu", (e) => !e.target.closest("input,textarea") && e.preventDefault());

(async () => {
  // A música aparece antes do banco responder; o projeto salvo entra em seguida.
  arranjo.monta();
  abre(exemplo());
  await iniciaBanco();
  await plugins.carregaInstalados().catch(() => {});
  audio.ajustes.latencia = (await bd.le("ajustes", "latencia").catch(() => null)) ?? null;
  audio.ajustes.contagem = (await bd.le("ajustes", "contagem").catch(() => null)) ?? true;
  try {
    const u = await bd.le("ajustes", "ultimo");
    const p = u && (await bd.le("projetos", u));
    if (p && !E.passado.length) {
      abre(saneia(p));
      const f = await carregaSamples(E.p);
      if (f.length) avisar(f.length + " áudio(s) deste projeto não estão no aparelho.");
    }
  } catch (e) {
    console.warn(e);
  }
  document.body.dataset.pronto = "1";
  faxina().catch((e) => console.warn(e));
  if ("serviceWorker" in navigator && !window.claude && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
