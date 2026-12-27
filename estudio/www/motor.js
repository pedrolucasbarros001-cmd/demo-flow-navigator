// Motor de áudio do Caixote. Roda no AudioWorklet, tanto ao vivo quanto na exportação.
// Recebe o projeto inteiro em JSON e cuida de sequenciar, sintetizar e mixar.
(() => {
  const { defs, valor } = globalThis.CX;
  const N = 128;

  class Trilho {
    constructor() {
      this.L = new Float32Array(N);
      this.R = new Float32Array(N);
      this.mods = new Map();
      this.ativas = [];
      this.evs = [];
      this.prox = 0;
      this.pico = 0;
      this.gl = this.gr = 0;
    }
  }

  class Motor extends AudioWorkletProcessor {
    constructor(opts) {
      super();
      const o = opts?.processorOptions || {};
      this.samples = new Map();
      this.trilhos = new Map();
      this.host = { sr: sampleRate, bpm: 120, beat: 0, sample: (id) => this.samples.get(id) };
      this.pos = 0;
      this.tocando = false;
      this.pre = 0;
      this.metro = false;
      this.clique = { t: 1, f: 1000 };
      this.grav = false;
      this.monitor = null;
      this.entrada = 0;
      this.conta = 0;
      this.erros = new Set();
      this.mestre = new Trilho();
      this.picoM = 0;
      this.port.onmessage = (e) => this.msg(e.data);
      for (const [id, s] of o.samples || []) this.samples.set(id, s);
      if (o.projeto) {
        this.offline = true;
        this.projeto(o.projeto);
        this.pos = o.de || 0;
        this.reposiciona();
        this.tocando = true;
      }
    }

    msg(m) {
      switch (m.t) {
        case "projeto":
          return this.projeto(m.p);
        case "sample":
          return void this.samples.set(m.id, m.s);
        case "tira-sample":
          return void this.samples.delete(m.id);
        case "param": {
          const x = this.acha(m.tr)?.mods.get(m.mod);
          if (x) x.alvo[m.par] = m.v;
          return;
        }
        case "mix": {
          const tr = this.p.trilhas.find((t) => t.id === m.tr) || this.p.mestre;
          tr[m.par] = m.v;
          return;
        }
        case "toca":
          if (m.pos != null) this.pos = m.pos;
          this.reposiciona();
          this.pre = m.pre || 0;
          this.tocando = true;
          return;
        case "para":
          this.tocando = false;
          this.pre = 0;
          this.cala();
          return this.envia(true);
        case "vai":
          this.pos = m.pos;
          this.cala();
          this.reposiciona();
          return this.envia(true);
        case "nota": {
          const tr = this.trilhos.get(m.tr);
          if (!tr) return;
          this.liga(tr, m.n, m.v);
          return void (this.tocando && !this.pre && this.port.postMessage({ t: "nota", ...m, b: this.pos, on: m.v > 0 }));
        }
        case "metro":
          return void (this.metro = m.v);
        case "grava":
          this.grav = m.v;
          return;
        case "monitor":
          return void (this.monitor = m.tr);
        case "cliques": // teste de latência: 4 cliques com a entrada sendo capturada
          this.teste = { i: 0, fim: sampleRate * 2.6 };
          return;
        case "codigo": // último recurso quando a página não deixa carregar blob no worklet
          try {
            new Function(m.src)();
            this.port.postMessage({ t: "codigo-ok", n: m.n });
          } catch (e) {
            this.port.postMessage({ t: "codigo-erro", n: m.n, e: String(e) });
          }
          return;
        case "recria":
          for (const tr of [...this.trilhos.values(), this.mestre])
            for (const [id, x] of tr.mods) if (x.tipo === m.tipo) tr.mods.delete(id);
          for (const e of [...this.erros]) this.erros.delete(e);
          return this.p && this.projeto(this.p);
      }
    }

    acha(id) {
      return id === "mestre" ? this.mestre : this.trilhos.get(id);
    }

    projeto(p) {
      this.p = p;
      this.host.bpm = p.bpm;
      const vivos = new Set();
      for (const t of p.trilhas) {
        vivos.add(t.id);
        let tr = this.trilhos.get(t.id);
        if (!tr) this.trilhos.set(t.id, (tr = new Trilho()));
        tr.d = t;
        this.modulos(tr, [t.inst, ...t.fx].filter(Boolean));
        tr.evs = this.eventos(t, p.swing || 0);
      }
      for (const [id, tr] of this.trilhos)
        if (!vivos.has(id)) this.trilhos.delete(id);
      this.mestre.d = p.mestre;
      this.modulos(this.mestre, p.mestre.fx);
      this.ordem = [...p.trilhas.filter((t) => t.tipo !== "bus"), ...p.trilhas.filter((t) => t.tipo === "bus")];
      this.temSolo = p.trilhas.some((t) => t.solo);
      this.reposiciona();
    }

    modulos(tr, lista) {
      const ids = new Set();
      for (const m of lista) {
        ids.add(m.id);
        const def = defs.get(m.tipo);
        if (!def) continue;
        let x = tr.mods.get(m.id);
        if (!x || x.tipo !== m.tipo) {
          x = { tipo: m.tipo, def, v: {}, alvo: {} };
          try {
            x.inst = new def.Classe(sampleRate, this.host);
          } catch (e) {
            this.falha(m.tipo, e);
            continue;
          }
          tr.mods.set(m.id, x);
        }
        x.on = m.on !== false;
        for (const p of def.params) {
          const v = m.p[p.id] ?? p.def;
          x.alvo[p.id] = v;
          if (!(p.id in x.v)) x.v[p.id] = v;
        }
        if (x.inst.setDados) x.inst.setDados(m.dados);
      }
      for (const id of tr.mods.keys()) if (!ids.has(id)) tr.mods.delete(id);
    }

    // Transforma os clipes de notas numa lista ordenada de eventos absolutos.
    eventos(t, swing) {
      const evs = [];
      for (const c of t.clipes || []) {
        if (!c.notas || c.mudo) continue;
        const laco = c.laco || c.dur;
        for (let b = 0; b < c.dur - 1e-6; b += laco)
          for (const n of c.notas) {
            if (n.t >= laco) continue;
            let at = b + n.t;
            if (at >= c.dur - 1e-6) continue;
            const d = Math.min(n.d, c.dur - at);
            const s = Math.round(n.t * 4);
            if (swing && Math.abs(n.t * 4 - s) < 0.02 && s % 2) at += swing * 0.125;
            evs.push({ b: c.ini + at, n: n.n, v: n.v, d });
          }
      }
      return evs.sort((a, b) => a.b - b.b);
    }

    reposiciona() {
      for (const tr of this.trilhos.values()) {
        let a = 0;
        let z = tr.evs.length;
        while (a < z) {
          const m = (a + z) >> 1;
          if (tr.evs[m].b < this.pos - 1e-9) a = m + 1;
          else z = m;
        }
        tr.prox = a;
      }
    }

    liga(tr, n, v) {
      const x = tr.d?.inst && tr.mods.get(tr.d.inst.id);
      if (!x || this.erros.has(x.tipo)) return;
      try {
        v > 0 ? x.inst.nota(n, v) : x.inst.solta(n);
      } catch (e) {
        this.falha(x.tipo, e);
      }
    }
    cala() {
      for (const tr of this.trilhos.values()) {
        for (const a of tr.ativas) this.liga(tr, a.n, 0);
        tr.ativas = [];
      }
    }
    falha(tipo, e) {
      if (this.erros.has(tipo)) return;
      this.erros.add(tipo);
      this.port.postMessage({ t: "erro", tipo, e: String(e?.message || e) });
    }

    // Uma caixa com defeito é desligada sem derrubar o resto da música.
    roda(x, L, R, i0, i1) {
      if (!x || !x.on || this.erros.has(x.tipo)) return;
      const { v, alvo } = x;
      for (const p of x.def.params) {
        const a = alvo[p.id];
        if (p.opcoes || p.fixo || Math.abs(a - v[p.id]) < 1e-6) v[p.id] = a;
        else v[p.id] += (a - v[p.id]) * 0.18;
      }
      try {
        x.inst.process(L, R, i0, i1, v);
        for (let i = i0; i < i1; i++)
          if (!(Math.abs(L[i]) < 64 && Math.abs(R[i]) < 64)) throw new Error("som inválido ou alto demais");
      } catch (e) {
        L.fill(0, i0, i1);
        R.fill(0, i0, i1);
        this.falha(x.tipo, e);
      }
    }

    automacao(tr) {
      for (const a of tr.d.autos || []) {
        const pts = a.pts;
        if (!pts.length || a.off) continue;
        let k = 0;
        while (k < pts.length && pts[k][0] <= this.pos) k++;
        const A = pts[Math.max(0, k - 1)];
        const B = pts[Math.min(k, pts.length - 1)];
        const y = B[0] > A[0] ? A[1] + ((B[1] - A[1]) * (this.pos - A[0])) / (B[0] - A[0]) : A[1];
        const [mod, par] = a.alvo.split(":");
        if (!par) tr["auto_" + mod] = mod === "pan" ? y * 2 - 1 : y;
        else {
          const x = tr.mods.get(mod);
          const p = x?.def.params.find((q) => q.id === par);
          if (p) x.alvo[par] = valor(p, y);
        }
      }
    }

    audio(tr, i0, i1) {
      const bps = this.host.bpm / 60;
      // Efeitos que atrasam o som (Afina) recebem o clipe adiantado, para a voz sair no tempo.
      let adianta = 0;
      for (const f of tr.d.fx) {
        const x = tr.mods.get(f.id);
        if (x?.on && x.inst.lat && !this.erros.has(x.tipo)) adianta += x.inst.lat;
      }
      const pos = this.pos + adianta * bps;
      const b1 = pos + ((i1 - i0) * bps) / sampleRate;
      for (const c of tr.d.clipes || []) {
        if (!c.sample || c.mudo || c.ini >= b1 || c.ini + c.dur <= pos) continue;
        const s = this.samples.get(c.render || c.sample);
        if (!s) continue;
        const A = s.canais[0];
        const B = s.canais[1] || A;
        const g = c.ganho ?? 1;
        const total = c.dur / bps;
        const fe = Math.max(c.fadeE || 0, 0.003);
        const fs = Math.max(c.fadeS || 0, 0.003);
        for (let i = i0; i < i1; i++) {
          const t = (pos - c.ini) / bps + (i - i0) / sampleRate;
          if (t < 0 || t >= total) continue;
          let x = (t + (c.corte || 0)) * s.sr;
          if (x < 0) continue;
          if (c.volta) x %= A.length;
          const j = x | 0;
          if (j >= A.length - 1) break;
          const f = x - j;
          const e = Math.min(1, t / fe, (total - t) / fs) * g;
          tr.L[i] += (A[j] * (1 - f) + A[j + 1] * f) * e;
          tr.R[i] += (B[j] * (1 - f) + B[j + 1] * f) * e;
        }
      }
    }

    // Processa um trecho [i0,i1) em que a posição avança sem saltos.
    trecho(i0, i1, ent) {
      const bs = this.host.bpm / 60 / sampleRate;
      const corre = this.tocando && !this.pre;
      const fim = this.pos + (i1 - i0) * bs;
      this.host.beat = this.pos;
      const M = this.mestre;
      M.L.fill(0, i0, i1);
      M.R.fill(0, i0, i1);
      for (const t of this.ordem) {
        const tr = this.trilhos.get(t.id);
        tr.L.fill(0, i0, i1);
        tr.R.fill(0, i0, i1);
      }
      for (const t of this.ordem) {
        const tr = this.trilhos.get(t.id);
        const { L, R } = tr;
        if (corre) this.automacao(tr);
        const x = t.inst && tr.mods.get(t.inst.id);
        if (x) {
          let i = i0;
          while (true) {
            // próximo evento (nota que solta ou nota que entra) dentro do trecho
            let quando = Infinity;
            let sai = -1;
            for (let k = 0; k < tr.ativas.length; k++)
              if (tr.ativas[k].f < quando) (quando = tr.ativas[k].f), (sai = k);
            const ev = corre && tr.evs[tr.prox];
            const entra = ev && ev.b < quando;
            if (entra) quando = ev.b;
            if (!corre || quando >= fim) break;
            const at = Math.min(i1, Math.max(i, i0 + Math.floor((quando - this.pos) / bs)));
            if (at > i) this.roda(x, L, R, i, at);
            i = at;
            if (entra) {
              tr.prox++;
              this.liga(tr, ev.n, ev.v);
              tr.ativas.push({ n: ev.n, f: ev.b + ev.d - 1e-6 });
            } else {
              const { n } = tr.ativas.splice(sai, 1)[0];
              if (!tr.ativas.some((a) => a.n === n)) this.liga(tr, n, 0);
            }
          }
          if (i < i1) this.roda(x, L, R, i, i1);
        }
        if (t.tipo === "audio") {
          if (corre) this.audio(tr, i0, i1);
          if (this.monitor === t.id && ent)
            for (let i = i0; i < i1; i++) {
              L[i] += ent[i];
              R[i] += ent[i];
            }
        }
        for (const f of t.fx) this.roda(tr.mods.get(f.id), L, R, i0, i1);
        const autoOn = corre && t.autos?.length;
        const tem = (k) => autoOn && t.autos.some((a) => a.alvo === k && !a.off && a.pts.length);
        const vol = tem("vol") ? tr.auto_vol : t.vol;
        const pan = tem("pan") ? tr.auto_pan : t.pan;
        const ouve = !t.mudo && (!this.temSolo || t.solo || t.tipo === "bus");
        const g = ouve ? vol * vol * 1.5625 : 0; // 0,8 no fader = 0 dB
        const gl = g * Math.min(1, 1 - pan);
        const gr = g * Math.min(1, 1 + pan);
        const D = (t.saida && t.saida !== t.id && t.tipo !== "bus" && this.trilhos.get(t.saida)) || M;
        for (let i = i0; i < i1; i++) {
          tr.gl += (gl - tr.gl) * 0.004;
          tr.gr += (gr - tr.gr) * 0.004;
          const l = L[i] * tr.gl;
          const r = R[i] * tr.gr;
          D.L[i] += l;
          D.R[i] += r;
          const a = Math.max(Math.abs(l), Math.abs(r));
          if (a > tr.pico) tr.pico = a;
        }
      }
      for (const f of this.p.mestre.fx) this.roda(M.mods.get(f.id), M.L, M.R, i0, i1);
      const gm = this.p.mestre.vol ** 2 * 1.5625;
      for (let i = i0; i < i1; i++) {
        M.L[i] *= gm;
        M.R[i] *= gm;
        const a = Math.max(Math.abs(M.L[i]), Math.abs(M.R[i]));
        if (a > this.picoM) this.picoM = a;
      }
    }

    metronomo(L, R, i0, i1, b, passo) {
      const c = this.clique;
      for (let i = i0; i < i1; i++, b += passo) {
        if (Math.floor(b + passo) > Math.floor(b)) (c.t = 0), (c.f = Math.floor(b + passo) % 4 === 0 ? 1760 : 1174);
        if (c.t < 0.05) {
          const y = Math.sin(6.283 * c.f * c.t) * Math.exp(-c.t * 90) * 0.4;
          L[i] += y;
          R[i] += y;
          c.t += 1 / sampleRate;
        }
      }
    }

    process(ent, saida) {
      const O = saida[0];
      if (!this.p || !O?.length) return true;
      const L = O[0];
      const R = O[1] || O[0];
      const e = ent[0]?.[0];
      const bs = this.host.bpm / 60 / sampleRate;
      const n = L.length;
      const p0 = this.pos;
      const contando = this.pre > 0;
      let i = 0;
      while (i < n) {
        let ate = n;
        const la = this.p.laco;
        const usa = this.tocando && !this.pre && la?.on && la.fim > la.ini && this.pos < la.fim && !this.offline;
        if (usa) ate = Math.min(n, i + Math.max(1, Math.ceil((la.fim - this.pos) / bs - 1e-6)));
        this.trecho(i, ate, e);
        L.set(this.mestre.L.subarray(i, ate), i);
        if (R !== L) R.set(this.mestre.R.subarray(i, ate), i);
        if (this.tocando) {
          if (this.pre) {
            this.metronomo(L, R, i, ate, -this.pre, bs);
            this.pre = Math.max(0, this.pre - (ate - i) * bs);
          } else {
            if (this.metro) this.metronomo(L, R, i, ate, this.pos - (this.pos === 0 ? bs : 0), bs);
            this.pos += (ate - i) * bs;
            if (usa && this.pos >= la.fim - 1e-9) {
              this.cala();
              this.pos = la.ini;
              this.reposiciona();
            }
          }
        }
        i = ate;
      }
      if (this.teste) {
        for (let k = 0; k < n; k++) {
          const t = (this.teste.i + k) % (sampleRate * 0.6);
          if (t < 200 && this.teste.i + k < sampleRate * 2.4) L[k] = R[k] = (t % 24 < 12 ? 0.7 : -0.7) * (1 - t / 200);
        }
        this.port.postMessage({ t: "teste", i: this.teste.i, d: e ? e.slice() : new Float32Array(n) });
        this.teste.i += n;
        if (this.teste.i > this.teste.fim) {
          this.teste = null;
          this.port.postMessage({ t: "teste-fim" });
        }
      }
      if (e) for (let k = 0; k < n; k++) this.entrada = Math.max(this.entrada, Math.abs(e[k]));
      if (this.grav && this.tocando && !contando && e) this.port.postMessage({ t: "rec", b: p0, d: e.slice() });
      this.conta += n;
      if (this.conta >= 1536 && !this.offline) this.envia();
      return true;
    }

    envia() {
      this.conta = 0;
      const picos = {};
      for (const [id, tr] of this.trilhos) {
        picos[id] = tr.pico;
        tr.pico = 0;
      }
      const vis = {};
      for (const tr of this.trilhos.values()) for (const [id, x] of tr.mods) if (x.on && x.inst.visor) vis[id] = x.inst.visor;
      this.port.postMessage({ t: "pos", vis, b: this.pos, pre: this.pre, tocando: this.tocando, picos, m: this.picoM, e: this.entrada });
      this.picoM = this.entrada = 0;
    }
  }
  registerProcessor("caixote-motor", Motor);
})();
