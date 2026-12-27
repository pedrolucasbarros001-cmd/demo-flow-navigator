// Caixas de fábrica: instrumentos e efeitos.
// Este arquivo roda em dois lugares: no AudioWorklet (gera som) e na página (só lê os manifestos).
// Plugins instalados usam exatamente a mesma função caixa().
(() => {
  const TAU = Math.PI * 2;
  const defs = new Map();
  const limita = (x, a, b) => (x < a ? a : x > b ? b : x);

  const util = {
    TAU,
    limita,
    freq: (n) => 440 * Math.pow(2, (n - 69) / 12),
    db: (d) => Math.pow(10, d / 20),
    // Suaviza o degrau de ondas serra/quadrada para reduzir aliasing.
    blep(t, dt) {
      if (t < dt) return (t /= dt), t + t - t * t - 1;
      if (t > 1 - dt) return (t = (t - 1) / dt), t * t + t + t + 1;
      return 0;
    },
    onda(tipo, t, dt) {
      if (tipo === 0) return 2 * t - 1 - util.blep(t, dt);
      if (tipo === 1) return (t < 0.5 ? 1 : -1) + util.blep(t, dt) - util.blep((t + 0.5) % 1, dt);
      if (tipo === 2) return 1 - 4 * Math.abs(t - 0.5);
      return Math.sin(TAU * t);
    },
    // Filtro de estado variável (topologia TPT): estável mesmo com corte modulado.
    Filtro: class {
      constructor(sr) {
        this.sr = sr;
        this.a = this.b = 0;
        this.ajusta(1000, 0.7);
      }
      ajusta(f, q) {
        const g = Math.tan((Math.PI * limita(f, 15, this.sr * 0.45)) / this.sr);
        this.k = 1 / q;
        this.a1 = 1 / (1 + g * (g + this.k));
        this.a2 = g * this.a1;
        this.a3 = g * this.a2;
      }
      passa(x, modo) {
        const v3 = x - this.b;
        const v1 = this.a1 * this.a + this.a2 * v3;
        const v2 = this.b + this.a2 * this.a + this.a3 * v3;
        this.a = 2 * v1 - this.a;
        this.b = 2 * v2 - this.b;
        if (modo === 0) return v2;
        if (modo === 1) return x - this.k * v1 - v2;
        if (modo === 2) return v1 * this.k;
        return x - this.k * v1;
      }
    },
    Envelope: class {
      constructor(sr) {
        this.sr = sr;
        this.v = 0;
        this.fase = 0;
      }
      abre() {
        this.fase = 1;
      }
      fecha() {
        if (this.fase) this.fase = 3;
      }
      passo(a, d, s, r) {
        if (this.fase === 1) {
          this.v += 1 / (Math.max(a, 0.001) * this.sr);
          if (this.v >= 1) (this.v = 1), (this.fase = 2);
        } else if (this.fase === 2) this.v += (s - this.v) * (4 / (Math.max(d, 0.002) * this.sr));
        else if (this.fase === 3) {
          this.v -= this.v * (5 / (Math.max(r, 0.004) * this.sr));
          if (this.v < 0.0002) (this.v = 0), (this.fase = 0);
        }
        return this.v;
      }
    },
    // Linha de atraso com leitura interpolada.
    Linha: class {
      constructor(n) {
        this.m = new Float32Array(Math.max(4, Math.ceil(n) + 4));
        this.i = 0;
      }
      poe(x) {
        this.m[this.i] = x;
        this.i = (this.i + 1) % this.m.length;
      }
      le(d) {
        const N = this.m.length;
        d = limita(d, 1, N - 2);
        let p = this.i - d;
        if (p < 0) p += N;
        const k = p | 0;
        const f = p - k;
        return this.m[k % N] * (1 - f) + this.m[(k + 1) % N] * f;
      }
    },
  };

  const valor = (p, x) =>
    p.opcoes
      ? Math.round(limita(x, 0, 1) * (p.opcoes.length - 1))
      : p.curva === "exp"
        ? p.min * Math.pow(p.max / p.min, limita(x, 0, 1))
        : p.min + (p.max - p.min) * limita(x, 0, 1);
  const normal = (p, v) =>
    p.opcoes
      ? v / Math.max(1, p.opcoes.length - 1)
      : p.curva === "exp"
        ? Math.log(v / p.min) / Math.log(p.max / p.min)
        : (v - p.min) / (p.max - p.min);

  function caixa(manifesto, Classe) {
    for (const p of manifesto.params || (manifesto.params = []))
      if (p.opcoes) (p.min = 0), (p.max = p.opcoes.length - 1);
    defs.set(manifesto.id, { ...manifesto, Classe });
  }
  globalThis.CX = { defs, caixa, util, valor, normal };

  // atalhos para escrever parâmetros
  const P = (id, nome, min, max, def, un = "", curva) => ({ id, nome, min, max, def, un, curva });
  const O = (id, nome, opcoes, def = 0) => ({ id, nome, opcoes, def });
  const ADSR = (a, d, s, r) => [
    P("a", "Ataque", 0.001, 3, a, "s", "exp"),
    P("d", "Queda", 0.01, 4, d, "s", "exp"),
    P("s", "Sustenta", 0, 1, s, "%"),
    P("r", "Solta", 0.01, 5, r, "s", "exp"),
  ];
  const DIV = ["1/32", "1/16", "1/16.", "1/8", "1/8.", "1/4", "1/2", "1 comp."];
  const DIVB = [0.125, 0.25, 0.375, 0.5, 0.75, 1, 2, 4];

  // Base polifônica: aloca vozes e rouba a mais antiga quando acaba.
  class Poli {
    constructor(sr, host, vozes, cria) {
      this.sr = sr;
      this.host = host;
      this.t = 0;
      this.vozes = Array.from({ length: vozes }, () => ({ n: -1, idade: 0, ...cria() }));
    }
    nota(n, v) {
      let m = this.vozes.find((x) => x.n === n && x.env.fase) || this.vozes.find((x) => !x.env.fase);
      if (!m) m = this.vozes.reduce((a, b) => (a.idade < b.idade ? a : b));
      const nova = !m.env.fase;
      m.n = n;
      m.vel = v;
      m.solta = false;
      m.idade = ++this.t;
      m.env.abre();
      this.inicia?.(m, nova);
    }
    solta(n) {
      for (const m of this.vozes)
        if (m.n === n && !m.solta) (m.solta = true), m.env.fecha(), m.envF?.fecha();
    }
  }

  // ───────────── instrumentos ─────────────
  caixa(
    {
      id: "serra",
      nome: "Serrote",
      tipo: "instrumento",
      desc: "Sintetizador subtrativo de dois osciladores",
      params: [
        O("o1", "Onda A", ["Serra", "Quadrada", "Triângulo", "Seno"]),
        O("o2", "Onda B", ["Serra", "Quadrada", "Triângulo", "Seno"], 1),
        P("mix", "Mistura", 0, 1, 0.4, "%"),
        P("semi", "Afina B", -24, 24, 0, "st"),
        P("det", "Desafina", 0, 50, 9, "c"),
        P("sub", "Sub", 0, 1, 0.2, "%"),
        P("ruido", "Ruído", 0, 1, 0, "%"),
        P("corte", "Corte", 40, 18000, 2600, "Hz", "exp"),
        P("res", "Ressonância", 0.5, 12, 1.2, "", "exp"),
        P("env", "Env. filtro", 0, 6, 2, "oit"),
        P("fd", "Queda filtro", 0.02, 4, 0.4, "s", "exp"),
        ...ADSR(0.005, 0.5, 0.6, 0.25),
        P("lfo", "LFO", 0.05, 20, 5, "Hz", "exp"),
        P("vib", "Vibrato", 0, 1, 0, "st"),
        P("wob", "LFO filtro", 0, 4, 0, "oit"),
        P("vol", "Volume", 0, 1, 0.7, "%"),
      ],
      presets: {
        "Chão de fábrica": {},
        "Baixo redondo": { o1: 0, o2: 3, mix: 0.5, semi: -12, corte: 420, env: 2.2, fd: 0.22, s: 0.7, r: 0.09, sub: 0.6 },
        "Pluck de lata": { o1: 1, corte: 900, env: 4, fd: 0.16, d: 0.3, s: 0, r: 0.2, res: 3 },
        "Lead de feira": { o1: 0, o2: 0, det: 18, corte: 5200, vib: 0.18, s: 0.85, r: 0.2 },
        "Nuvem baixa": { a: 0.8, r: 1.6, d: 2, s: 0.8, corte: 1100, env: 0.8, fd: 2, det: 14, wob: 0.4, lfo: 0.2 },
        "Balança": { o1: 0, o2: 1, semi: -12, corte: 380, wob: 3, lfo: 4, res: 4, s: 1 },
      },
    },
    class extends Poli {
      constructor(sr, host) {
        super(sr, host, 8, () => ({
          f1: 0,
          f2: 0,
          f3: 0,
          env: new util.Envelope(sr),
          envF: new util.Envelope(sr),
          fl: new util.Filtro(sr),
        }));
        this.lfo = 0;
      }
      inicia(m) {
        m.envF.abre();
      }
      process(L, R, de, ate, p) {
        const { sr } = this;
        const dt2 = Math.pow(2, p.semi / 12 + p.det / 1200);
        const l0 = this.lfo;
        for (const m of this.vozes) {
          if (!m.env.fase) continue;
          let lf = l0;
          const base = util.freq(m.n);
          let ds = 0;
          for (let i = de; i < ate; i++) {
            lf += p.lfo / sr;
            if ((i - de) % 16 === 0) {
              const s = Math.sin(TAU * lf);
              ds = (base * Math.pow(2, (s * p.vib) / 12)) / sr;
              m.fl.ajusta(p.corte * Math.pow(2, m.envF.v * p.env * (0.4 + 0.6 * m.vel) + s * p.wob), p.res);
            }
            m.envF.passo(0.003, p.fd, 0, 0.3);
            const e = m.env.passo(p.a, p.d, p.s, p.r);
            m.f1 = (m.f1 + ds) % 1;
            m.f2 = (m.f2 + ds * dt2) % 1;
            m.f3 = (m.f3 + ds * 0.5) % 1;
            const x =
              util.onda(p.o1, m.f1, ds) * (1 - p.mix) +
              util.onda(p.o2, m.f2, ds * dt2) * p.mix +
              Math.sin(TAU * m.f3) * p.sub +
              (Math.random() * 2 - 1) * p.ruido;
            const y = m.fl.passa(x, 0) * e * m.vel * p.vol * 0.4;
            L[i] += y;
            R[i] += y;
          }
        }
        this.lfo = (l0 + ((ate - de) * p.lfo) / sr) % 1;
      }
    },
  );

  caixa(
    {
      id: "enxame",
      nome: "Enxame",
      tipo: "instrumento",
      desc: "Sete serras desafinadas em estéreo, para acordes largos",
      params: [
        P("abre", "Abertura", 0, 60, 22, "c"),
        P("larg", "Largura", 0, 1, 0.8, "%"),
        P("corte", "Corte", 80, 18000, 6000, "Hz", "exp"),
        P("res", "Ressonância", 0.5, 8, 0.8, "", "exp"),
        ...ADSR(0.02, 0.8, 0.8, 0.5),
        P("vol", "Volume", 0, 1, 0.6, "%"),
      ],
      presets: {
        "Colmeia": {},
        "Hino": { abre: 34, corte: 12000, a: 0.005, r: 0.3 },
        "Tapete": { a: 0.9, r: 2, corte: 1800, abre: 16 },
      },
    },
    class extends Poli {
      constructor(sr, host) {
        super(sr, host, 6, () => ({
          f: Float32Array.from({ length: 7 }, Math.random),
          env: new util.Envelope(sr),
          a: new util.Filtro(sr),
          b: new util.Filtro(sr),
        }));
      }
      process(L, R, de, ate, p) {
        for (const m of this.vozes) {
          if (!m.env.fase) continue;
          m.a.ajusta(p.corte, p.res);
          m.b.ajusta(p.corte, p.res);
          const dts = [];
          for (let k = 0; k < 7; k++)
            dts[k] = (util.freq(m.n) * Math.pow(2, ((k - 3) * p.abre) / 3600)) / this.sr;
          for (let i = de; i < ate; i++) {
            let l = 0;
            let r = 0;
            for (let k = 0; k < 7; k++) {
              m.f[k] = (m.f[k] + dts[k]) % 1;
              const x = 2 * m.f[k] - 1 - util.blep(m.f[k], dts[k]);
              const pan = ((k % 2 ? 1 : -1) * p.larg * Math.ceil(k / 2)) / 3;
              l += x * (1 - pan);
              r += x * (1 + pan);
            }
            const g = m.env.passo(p.a, p.d, p.s, p.r) * m.vel * p.vol * 0.11;
            L[i] += m.a.passa(l, 0) * g;
            R[i] += m.b.passa(r, 0) * g;
          }
        }
      }
    },
  );

  caixa(
    {
      id: "sino",
      nome: "Badalo",
      tipo: "instrumento",
      desc: "Síntese FM: pianos elétricos, sinos e metais",
      params: [
        P("razao", "Razão", 0.5, 12, 2, "x"),
        P("ind", "Brilho", 0, 12, 3, ""),
        P("iq", "Queda brilho", 0.02, 4, 0.5, "s", "exp"),
        P("fb", "Retorno", 0, 1, 0, "%"),
        ...ADSR(0.002, 1.4, 0.2, 0.5),
        P("vol", "Volume", 0, 1, 0.7, "%"),
      ],
      presets: {
        "Piano de mala": { razao: 1, ind: 1.8, iq: 0.7 },
        "Sino de igreja": { razao: 3.5, ind: 5, iq: 2.5, d: 4, s: 0, r: 3 },
        "Marimba": { razao: 4, ind: 1.6, iq: 0.05, d: 0.45, s: 0, r: 0.3 },
        "Metal": { razao: 1, ind: 4, iq: 2, a: 0.05, s: 0.8, fb: 0.4 },
      },
    },
    class extends Poli {
      constructor(sr, host) {
        super(sr, host, 10, () => ({ f1: 0, f2: 0, u: 0, env: new util.Envelope(sr), envF: new util.Envelope(sr) }));
      }
      inicia(m, nova) {
        if (nova) m.f1 = m.f2 = m.u = 0;
        m.envF.abre();
      }
      process(L, R, de, ate, p) {
        for (const m of this.vozes) {
          if (!m.env.fase) continue;
          const ds = util.freq(m.n) / this.sr;
          for (let i = de; i < ate; i++) {
            m.f1 = (m.f1 + ds) % 1;
            m.f2 = (m.f2 + ds * p.razao) % 1;
            const e = m.envF.passo(0.001, p.iq, 0.12, 0.4);
            m.u = Math.sin(TAU * m.f2 + m.u * p.fb * 2);
            const y =
              Math.sin(TAU * m.f1 + m.u * p.ind * e * m.vel) * m.env.passo(p.a, p.d, p.s, p.r) * m.vel * p.vol * 0.35;
            L[i] += y;
            R[i] += y;
          }
        }
      }
    },
  );

  caixa(
    {
      id: "corda",
      nome: "Barbante",
      tipo: "instrumento",
      desc: "Corda dedilhada por modelagem física",
      params: [
        P("dur", "Duração", 0.2, 10, 3, "s", "exp"),
        P("brilho", "Brilho", 0, 1, 0.6, "%"),
        P("pos", "Palhetada", 0.02, 0.5, 0.2, ""),
        P("r", "Solta", 0.02, 3, 0.25, "s", "exp"),
        P("vol", "Volume", 0, 1, 0.8, "%"),
      ],
      presets: {
        "Nylon": { brilho: 0.4 },
        "Aço": { brilho: 0.9, dur: 6, pos: 0.1 },
        "Abafado": { dur: 0.4, brilho: 0.3 },
      },
    },
    class extends Poli {
      constructor(sr, host) {
        super(sr, host, 10, () => ({ l: new util.Linha(sr / 25), u: 0, exc: 0, env: new util.Envelope(sr) }));
      }
      inicia(m) {
        m.exc = 0;
        m.l.m.fill(0);
        m.u = 0;
      }
      process(L, R, de, ate, p) {
        for (const m of this.vozes) {
          if (!m.env.fase) continue;
          const per = this.sr / util.freq(m.n);
          const g = Math.pow(0.001, per / this.sr / p.dur);
          const c = 0.5 - 0.48 * p.brilho;
          for (let i = de; i < ate; i++) {
            let x = 0;
            if (m.exc < per) {
              x = (Math.random() * 2 - 1) * (m.exc < per * p.pos ? 1 : 0.35);
              m.exc++;
            }
            const y = m.l.le(per - c);
            const f = y * (1 - c) + m.u * c;
            m.u = y;
            m.l.poe(x * m.vel + f * g);
            const s = f * m.env.passo(0.001, 1, 1, p.r) * p.vol * 0.7;
            L[i] += s;
            R[i] += s;
          }
        }
      }
    },
  );

  caixa(
    {
      id: "acido",
      nome: "Limão",
      tipo: "instrumento",
      desc: "Baixo monofônico ácido, com deslize entre notas ligadas",
      params: [
        O("onda", "Onda", ["Serra", "Quadrada"]),
        P("corte", "Corte", 60, 6000, 420, "Hz", "exp"),
        P("res", "Ressonância", 0.7, 18, 8, "", "exp"),
        P("env", "Envelope", 0, 5, 3, "oit"),
        P("d", "Queda", 0.04, 2, 0.25, "s", "exp"),
        P("desl", "Deslize", 0.005, 0.4, 0.06, "s", "exp"),
        P("sujo", "Sujeira", 0, 1, 0.3, "%"),
        P("vol", "Volume", 0, 1, 0.7, "%"),
      ],
      presets: { "Espremido": {}, "Quadradão": { onda: 1, corte: 260 }, "Doce": { res: 2, env: 1.5, sujo: 0 } },
    },
    class {
      constructor(sr) {
        this.sr = sr;
        this.pilha = [];
        this.f = 0;
        this.fr = 0;
        this.env = new util.Envelope(sr);
        this.ef = 0;
        this.a = new util.Filtro(sr);
        this.b = new util.Filtro(sr);
        this.vel = 0;
      }
      nota(n, v) {
        const ligada = this.pilha.length > 0;
        this.pilha.push(n);
        this.alvo = util.freq(n);
        this.vel = v;
        if (!ligada || !this.fr) {
          this.fr = this.alvo;
          this.ef = 1;
          this.env.abre();
        }
      }
      solta(n) {
        this.pilha = this.pilha.filter((x) => x !== n);
        if (this.pilha.length) this.alvo = util.freq(this.pilha.at(-1));
        else this.env.fecha();
      }
      process(L, R, de, ate, p) {
        if (!this.env.fase) return;
        const kd = Math.exp(-4 / (p.d * this.sr));
        const kf = 1 - Math.exp(-3 / (p.desl * this.sr));
        const ganho = 1 + p.sujo * 6;
        for (let i = de; i < ate; i++) {
          this.ef *= kd;
          this.fr += (this.alvo - this.fr) * kf;
          if ((i - de) % 16 === 0) {
            const c = p.corte * Math.pow(2, this.ef * p.env * (0.5 + this.vel / 2));
            this.a.ajusta(c, p.res);
            this.b.ajusta(c * 1.2, 0.6);
          }
          const ds = this.fr / this.sr;
          this.f = (this.f + ds) % 1;
          let y = this.b.passa(this.a.passa(util.onda(p.onda, this.f, ds), 0), 0);
          y = Math.tanh(y * ganho) / Math.sqrt(ganho);
          y *= this.env.passo(0.002, 0.1, 1, 0.05) * p.vol * 0.5 * (0.5 + this.vel / 2);
          L[i] += y;
          R[i] += y;
        }
      }
    },
  );

  const PADS = ["Bumbo", "Caixa", "Palma", "Chimbal", "Aberto", "Tom", "Aro", "Agogô"];
  caixa(
    {
      id: "kit",
      nome: "Lata",
      tipo: "instrumento",
      bateria: true,
      desc: "Oito peças de bateria sintetizadas; cada uma aceita um sample seu",
      params: PADS.flatMap((nome, i) => [
        P("t" + i, nome + ": tom", -12, 12, 0, "st"),
        P("d" + i, nome + ": duração", 0.2, 3, 1, "x", "exp"),
        P("v" + i, nome + ": volume", 0, 1, 0.75, "%"),
      ]),
      presets: {
        "Seco": {},
        "Grave longo": { t0: -5, d0: 2.6, v3: 0.5, d1: 0.7 },
        "Caixinha": { t0: 5, d0: 0.4, t1: 5, d1: 0.4, d4: 0.5, d2: 0.5 },
      },
      pads: PADS,
    },
    class {
      constructor(sr, host) {
        this.sr = sr;
        this.host = host;
        this.p = PADS.map(() => ({ t: -1, f: 0, g: 0, fl: new util.Filtro(sr), f2: new util.Filtro(sr) }));
        this.dados = {};
      }
      setDados(d) {
        this.dados = d || {};
      }
      nota(n, v) {
        const k = (((n - 36) % 8) + 8) % 8;
        const x = this.p[k];
        x.t = 0;
        x.f = 0;
        x.vel = v;
        if (k === 3) this.p[4].t = -1; // chimbal fechado cala o aberto
      }
      solta() {}
      process(L, R, de, ate, p) {
        const sr = this.sr;
        for (let k = 0; k < 8; k++) {
          const x = this.p[k];
          if (x.t < 0) continue;
          const afina = Math.pow(2, p["t" + k] / 12);
          const dur = p["d" + k];
          const vol = p["v" + k] * x.vel;
          const s = this.dados.pads?.[k] && this.host.sample(this.dados.pads[k]);
          if (s) {
            const passo = (afina * s.sr) / sr;
            const A = s.canais[0];
            const B = s.canais[1] || A;
            for (let i = de; i < ate; i++) {
              const j = x.t | 0;
              if (j >= A.length - 1) {
                x.t = -1;
                break;
              }
              const f = x.t - j;
              const e = Math.min(1, Math.exp((0.95 * dur - x.t / s.sr) * 30)) * vol;
              L[i] += (A[j] * (1 - f) + A[j + 1] * f) * e;
              R[i] += (B[j] * (1 - f) + B[j + 1] * f) * e;
              x.t += passo;
            }
            continue;
          }
          if (k === 1) x.fl.ajusta(1800 * afina, 0.7), x.f2.ajusta(8000, 0.7);
          else if (k === 2) x.fl.ajusta(1500 * afina, 2);
          else if (k === 3 || k === 4) x.fl.ajusta(7800 * afina, 0.9);
          for (let i = de; i < ate; i++) {
            const t = x.t / sr;
            let y = 0;
            let fim = 1;
            const ru = Math.random() * 2 - 1;
            if (k === 0) {
              x.f += ((46 + 190 * Math.exp(-t * 38) + 500 * Math.exp(-t * 300)) * afina) / sr;
              y = Math.sin(TAU * x.f) * Math.exp((-t * 7) / dur) * 1.25;
              y = Math.tanh(y * 1.4);
              fim = 1.2 * dur;
            } else if (k === 1) {
              x.f += ((175 + 90 * Math.exp(-t * 60)) * afina) / sr;
              y = Math.sin(TAU * x.f) * Math.exp((-t * 22) / dur) * 0.6;
              y += x.f2.passa(x.fl.passa(ru, 1), 0) * Math.exp((-t * 15) / dur) * 0.8;
              fim = 0.7 * dur;
            } else if (k === 2) {
              const e = t < 0.03 ? Math.exp(-(t % 0.01) * 260) : Math.exp((-(t - 0.03) * 18) / dur);
              y = x.fl.passa(ru, 2) * e * 1.5;
              fim = 0.6 * dur;
            } else if (k === 3 || k === 4) {
              let q = 0;
              for (const h of [317, 465, 541, 623, 811]) q += (t * h * 7 * afina) % 1 < 0.5 ? 0.2 : -0.2;
              y = x.fl.passa(q * 0.6 + ru * 0.5, 1) * Math.exp((-t * (k === 3 ? 48 : 8)) / dur) * 0.55;
              fim = (k === 3 ? 0.2 : 1.1) * dur;
            } else if (k === 5) {
              x.f += ((105 + 70 * Math.exp(-t * 18)) * afina) / sr;
              y = Math.sin(TAU * x.f) * Math.exp((-t * 8) / dur);
              fim = dur;
            } else if (k === 6) {
              x.f += (1650 * afina) / sr;
              y = (Math.sin(TAU * x.f) + Math.sin(TAU * x.f * 0.61)) * Math.exp((-t * 85) / dur) * 0.6;
              fim = 0.2 * dur;
            } else {
              x.f += (560 * afina) / sr;
              const h = (x.f % 1 < 0.5 ? 1 : -1) + ((x.f * 1.503) % 1 < 0.5 ? 1 : -1);
              y = h * Math.exp((-t * 13) / dur) * 0.22;
              fim = 0.7 * dur;
            }
            L[i] += y * vol;
            R[i] += y * vol;
            x.t++;
            if (t > fim) {
              x.t = -1;
              break;
            }
          }
        }
      }
    },
  );

  caixa(
    {
      id: "sampler",
      nome: "Gravador",
      tipo: "instrumento",
      sample: true,
      desc: "Toca um áudio seu no teclado",
      params: [
        P("raiz", "Nota raiz", 24, 96, 60, "nota"),
        P("fino", "Ajuste fino", -100, 100, 0, "c"),
        P("ini", "Início", 0, 0.99, 0, "%"),
        P("fim", "Fim", 0.01, 1, 1, "%"),
        O("volta", "Repetir", ["Não", "Sim"]),
        P("corte", "Corte", 100, 19000, 19000, "Hz", "exp"),
        ...ADSR(0.002, 1, 1, 0.15),
        P("vol", "Volume", 0, 1, 0.8, "%"),
      ],
    },
    class extends Poli {
      constructor(sr, host) {
        super(sr, host, 10, () => ({ pos: 0, env: new util.Envelope(sr), a: new util.Filtro(sr), b: new util.Filtro(sr) }));
      }
      setDados(d) {
        this.sid = d?.sample;
      }
      inicia(m) {
        m.pos = -1;
      }
      process(L, R, de, ate, p) {
        const s = this.sid && this.host.sample(this.sid);
        if (!s) return;
        const A = s.canais[0];
        const B = s.canais[1] || A;
        const i0 = p.ini * (A.length - 2);
        const i1 = Math.max(i0 + 32, p.fim * (A.length - 2));
        for (const m of this.vozes) {
          if (!m.env.fase) continue;
          if (m.pos < 0) m.pos = i0;
          m.a.ajusta(p.corte, 0.7);
          m.b.ajusta(p.corte, 0.7);
          const passo = (Math.pow(2, (m.n - p.raiz + p.fino / 100) / 12) * s.sr) / this.sr;
          for (let i = de; i < ate; i++) {
            if (m.pos >= i1) {
              if (p.volta) m.pos = i0;
              else {
                m.env.fase = 0;
                m.env.v = 0;
                break;
              }
            }
            const j = Math.min(m.pos | 0, A.length - 2);
            const f = m.pos - j;
            const g = m.env.passo(p.a, p.d, p.s, p.r) * m.vel * p.vol;
            L[i] += m.a.passa(A[j] * (1 - f) + A[j + 1] * f, 0) * g;
            R[i] += m.b.passa(B[j] * (1 - f) + B[j + 1] * f, 0) * g;
            m.pos += passo;
          }
        }
      }
    },
  );

  // ───────────── efeitos ─────────────
  const mistura = P("mix", "Mistura", 0, 1, 0.3, "%");

  caixa(
    {
      id: "filtro",
      nome: "Peneira",
      tipo: "efeito",
      desc: "Filtro com LFO sincronizado",
      params: [
        O("modo", "Tipo", ["Grave", "Agudo", "Banda", "Rejeita"]),
        P("corte", "Corte", 30, 18000, 1200, "Hz", "exp"),
        P("res", "Ressonância", 0.5, 14, 1, "", "exp"),
        O("vel", "Ritmo LFO", DIV, 5),
        P("prof", "LFO", 0, 4, 0, "oit"),
      ],
    },
    class {
      constructor(sr, host) {
        this.host = host;
        this.sr = sr;
        this.a = new util.Filtro(sr);
        this.b = new util.Filtro(sr);
        this.f = 0;
      }
      process(L, R, de, ate, p) {
        const inc = this.host.bpm / 60 / this.sr / DIVB[p.vel];
        for (let i = de; i < ate; i++) {
          if ((i - de) % 16 === 0) {
            const c = p.corte * Math.pow(2, Math.sin(TAU * this.f) * p.prof);
            this.a.ajusta(c, p.res);
            this.b.ajusta(c, p.res);
          }
          this.f = (this.f + inc) % 1;
          L[i] = this.a.passa(L[i], p.modo);
          R[i] = this.b.passa(R[i], p.modo);
        }
      }
    },
  );

  // Biquads do Audio EQ Cookbook (domínio público).
  class Biquad {
    constructor() {
      this.z = [0, 0, 0, 0];
    }
    ajusta(tipo, f, g, q, sr) {
      const w = (TAU * Math.min(f, sr * 0.45)) / sr;
      const A = Math.pow(10, g / 40);
      const c = Math.cos(w);
      const al = Math.sin(w) / (2 * q);
      let b0, b1, b2, a0, a1, a2;
      if (tipo === 1) {
        [b0, b1, b2, a0, a1, a2] = [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A];
      } else {
        const s = tipo === 0 ? 1 : -1;
        const k = 2 * Math.sqrt(A) * al;
        b0 = A * (A + 1 - s * (A - 1) * c + k);
        b1 = s * 2 * A * (A - 1 - s * (A + 1) * c);
        b2 = A * (A + 1 - s * (A - 1) * c - k);
        a0 = A + 1 + s * (A - 1) * c + k;
        a1 = s * -2 * (A - 1 + s * (A + 1) * c);
        a2 = A + 1 + s * (A - 1) * c - k;
      }
      this.c = [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
    }
    passa(x, k) {
      const [b0, b1, b2, a1, a2] = this.c;
      const z = this.z;
      const y = b0 * x + z[k];
      z[k] = b1 * x - a1 * y + z[k + 1];
      z[k + 1] = b2 * x - a2 * y;
      return y;
    }
  }
  caixa(
    {
      id: "eq",
      nome: "Régua",
      tipo: "efeito",
      desc: "Equalizador de quatro bandas",
      params: [
        P("g0", "Grave", -18, 18, 0, "dB"),
        P("f0", "Freq. grave", 30, 500, 110, "Hz", "exp"),
        P("g1", "Médio 1", -18, 18, 0, "dB"),
        P("f1", "Freq. médio 1", 100, 4000, 500, "Hz", "exp"),
        P("g2", "Médio 2", -18, 18, 0, "dB"),
        P("f2", "Freq. médio 2", 400, 12000, 2500, "Hz", "exp"),
        P("g3", "Agudo", -18, 18, 0, "dB"),
        P("f3", "Freq. agudo", 1500, 16000, 7000, "Hz", "exp"),
      ],
      presets: {
        "Plano": {},
        "Voz clara": { g0: -8, f0: 120, g1: -3, f1: 350, g2: 3, f2: 3500, g3: 3, f3: 10000 },
        "Telefone": { g0: -18, f0: 500, g1: 6, f1: 1400, g3: -18, f3: 3400 },
      },
    },
    class {
      constructor(sr) {
        this.sr = sr;
        this.b = [0, 1, 2, 3].map(() => new Biquad());
      }
      process(L, R, de, ate, p) {
        this.b.forEach((b, k) => {
          const g = p["g" + k];
          b.ajusta(k === 0 ? 0 : k === 3 ? 2 : 1, p["f" + k], g, k === 0 || k === 3 ? 0.7 : 1, this.sr);
          for (let i = de; i < ate; i++) {
            L[i] = b.passa(L[i], 0);
            R[i] = b.passa(R[i], 2);
          }
        });
      }
    },
  );

  caixa(
    {
      id: "comp",
      nome: "Prensa",
      tipo: "efeito",
      desc: "Compressor de dinâmica",
      params: [
        P("lim", "Limiar", -50, 0, -18, "dB"),
        P("raz", "Razão", 1, 20, 4, ":1", "exp"),
        P("a", "Ataque", 0.0005, 0.2, 0.008, "s", "exp"),
        P("r", "Solta", 0.02, 1.5, 0.15, "s", "exp"),
        P("g", "Ganho", 0, 24, 4, "dB"),
        P("mix", "Mistura", 0, 1, 1, "%"),
      ],
      presets: { "Suave": { raz: 2, lim: -20 }, "Voz": { raz: 4, lim: -24, g: 7 }, "Esmaga": { raz: 16, lim: -34, g: 14, a: 0.001 } },
    },
    class {
      constructor(sr) {
        this.sr = sr;
        this.e = 0;
      }
      process(L, R, de, ate, p) {
        const ka = 1 - Math.exp(-1 / (p.a * this.sr));
        const kr = 1 - Math.exp(-1 / (p.r * this.sr));
        for (let i = de; i < ate; i++) {
          const x = Math.max(Math.abs(L[i]), Math.abs(R[i]), 1e-6);
          const passa = 20 * Math.log10(x) - p.lim;
          const red = passa > 0 ? passa * (1 - 1 / p.raz) : 0;
          this.e += (red - this.e) * (red > this.e ? ka : kr);
          const g = Math.pow(10, (p.g - this.e) / 20) * p.mix + 1 - p.mix;
          L[i] *= g;
          R[i] *= g;
        }
      }
    },
  );

  caixa(
    {
      id: "teto",
      nome: "Teto",
      tipo: "efeito",
      desc: "Limitador com antecipação; ideal no master",
      params: [
        P("g", "Ganho", 0, 24, 0, "dB"),
        P("teto", "Teto", -12, 0, -0.5, "dB"),
        P("r", "Solta", 0.01, 1, 0.12, "s", "exp"),
      ],
    },
    class {
      constructor(sr) {
        this.sr = sr;
        this.n = Math.round(sr * 0.003);
        this.a = new util.Linha(this.n + 8);
        this.b = new util.Linha(this.n + 8);
        this.g = 1;
        this.seg = 0;
        this.pico = 0;
      }
      process(L, R, de, ate, p) {
        const ganho = util.db(p.g);
        const teto = util.db(p.teto);
        const kr = 1 - Math.exp(-1 / (p.r * this.sr));
        const ka = 1 - Math.exp(-5 / this.n);
        for (let i = de; i < ate; i++) {
          const l = L[i] * ganho;
          const r = R[i] * ganho;
          const x = Math.max(Math.abs(l), Math.abs(r));
          if (x >= this.pico) (this.pico = x), (this.seg = this.n + 2);
          else if (this.seg > 0) this.seg--;
          else this.pico += (x - this.pico) * kr;
          const alvo = this.pico > teto ? teto / this.pico : 1;
          this.g += (alvo - this.g) * (alvo < this.g ? ka : kr);
          this.a.poe(l);
          this.b.poe(r);
          L[i] = limita(this.a.le(this.n) * this.g, -teto, teto);
          R[i] = limita(this.b.le(this.n) * this.g, -teto, teto);
        }
      }
    },
  );

  caixa(
    {
      id: "dist",
      nome: "Ralador",
      tipo: "efeito",
      desc: "Distorção com quatro caracteres",
      params: [
        O("modo", "Caráter", ["Válvula", "Corte", "Dobra", "Fuzz"]),
        P("g", "Força", 0, 40, 12, "dB"),
        P("tom", "Tom", 300, 18000, 9000, "Hz", "exp"),
        P("vol", "Saída", -24, 6, -6, "dB"),
        P("mix", "Mistura", 0, 1, 1, "%"),
      ],
    },
    class {
      constructor(sr) {
        this.f = [new util.Filtro(sr), new util.Filtro(sr)];
        this.dc = [0, 0];
      }
      process(L, R, de, ate, p) {
        const g = util.db(p.g);
        const o = util.db(p.vol);
        [L, R].forEach((C, k) => {
          this.f[k].ajusta(p.tom, 0.7);
          for (let i = de; i < ate; i++) {
            const x = C[i] * g;
            let y;
            if (p.modo === 0) y = Math.tanh(x + 0.15 * x * x);
            else if (p.modo === 1) y = limita(x, -1, 1);
            else if (p.modo === 2) y = Math.sin(x * 1.5);
            else y = Math.sign(x) * (1 - Math.exp(-Math.abs(x) * 3));
            this.dc[k] += (y - this.dc[k]) * 0.001;
            C[i] = C[i] * (1 - p.mix) + this.f[k].passa(y - this.dc[k], 0) * o * p.mix;
          }
        });
      }
    },
  );

  caixa(
    {
      id: "eco",
      nome: "Beco",
      tipo: "efeito",
      desc: "Eco no tempo da música, com opção de pingue-pongue",
      params: [
        O("div", "Tempo", DIV, 4),
        P("fb", "Repete", 0, 0.95, 0.4, "%"),
        P("tom", "Tom", 300, 16000, 4500, "Hz", "exp"),
        O("pp", "Pingue-pongue", ["Não", "Sim"], 1),
        mistura,
      ],
    },
    class {
      constructor(sr, host) {
        this.sr = sr;
        this.host = host;
        this.a = new util.Linha(sr * 4);
        this.b = new util.Linha(sr * 4);
        this.fa = new util.Filtro(sr);
        this.fb = new util.Filtro(sr);
        this.d = 0;
      }
      process(L, R, de, ate, p) {
        const alvo = Math.min((DIVB[p.div] * 60 * this.sr) / this.host.bpm, this.sr * 4 - 8);
        if (!this.d) this.d = alvo;
        this.fa.ajusta(p.tom, 0.7);
        this.fb.ajusta(p.tom, 0.7);
        for (let i = de; i < ate; i++) {
          this.d += (alvo - this.d) * 0.0005;
          const a = this.fa.passa(this.a.le(this.d), 0);
          const b = this.fb.passa(this.b.le(this.d), 0);
          if (p.pp) {
            this.a.poe((L[i] + R[i]) * 0.5 + b * p.fb);
            this.b.poe(a * p.fb);
          } else {
            this.a.poe(L[i] + a * p.fb);
            this.b.poe(R[i] + b * p.fb);
          }
          L[i] += a * p.mix;
          R[i] += b * p.mix;
        }
      }
    },
  );

  caixa(
    {
      id: "sala",
      nome: "Galpão",
      tipo: "efeito",
      desc: "Reverb de rede realimentada, do quarto à catedral",
      params: [
        P("tam", "Tamanho", 0.2, 1.6, 0.8, "x"),
        P("dur", "Cauda", 0.2, 12, 2, "s", "exp"),
        P("abaf", "Abafa", 500, 16000, 6000, "Hz", "exp"),
        P("pre", "Pré-atraso", 0, 0.15, 0.015, "s"),
        P("gr", "Corta grave", 20, 800, 160, "Hz", "exp"),
        mistura,
      ],
      presets: { "Quarto": { tam: 0.4, dur: 0.6 }, "Galpão": {}, "Catedral": { tam: 1.5, dur: 7, abaf: 4000, pre: 0.04 } },
    },
    class {
      constructor(sr) {
        this.sr = sr;
        this.t = [0.0297, 0.0371, 0.0411, 0.0437, 0.0533, 0.0597, 0.0677, 0.0731];
        this.l = this.t.map((t) => new util.Linha(t * 1.7 * sr));
        this.z = new Float32Array(8);
        this.o = new Float32Array(8);
        this.pre = new util.Linha(sr * 0.2);
        this.h = new util.Filtro(sr);
        this.tam = 0;
      }
      process(L, R, de, ate, p) {
        const sr = this.sr;
        if (!this.tam) this.tam = p.tam;
        this.h.ajusta(p.gr, 0.7);
        const k = Math.exp((-TAU * p.abaf) / sr);
        const g = this.t.map((t) => Math.pow(0.001, (t * p.tam) / p.dur));
        for (let i = de; i < ate; i++) {
          this.tam += (p.tam - this.tam) * 0.0003;
          this.pre.poe(this.h.passa((L[i] + R[i]) * 0.5, 1));
          const x = this.pre.le(p.pre * sr + 1);
          let soma = 0;
          for (let j = 0; j < 8; j++) {
            const y = this.l[j].le(this.t[j] * this.tam * sr);
            this.z[j] = y * (1 - k) + this.z[j] * k;
            this.o[j] = this.z[j] * g[j];
            soma += this.o[j];
          }
          soma *= 0.25; // matriz de Householder: preserva energia
          let l = 0;
          let r = 0;
          for (let j = 0; j < 8; j++) {
            this.l[j].poe(x + this.o[j] - soma);
            if (j % 2) l += j % 4 === 1 ? this.o[j] : -this.o[j];
            else r += j % 4 ? this.o[j] : -this.o[j];
          }
          L[i] += l * p.mix * 0.7;
          R[i] += r * p.mix * 0.7;
        }
      }
    },
  );

  caixa(
    {
      id: "coro",
      nome: "Coral",
      tipo: "efeito",
      desc: "Chorus e flanger",
      params: [
        O("modo", "Tipo", ["Coro", "Flanger"]),
        P("vel", "Velocidade", 0.05, 8, 0.6, "Hz", "exp"),
        P("prof", "Profundidade", 0, 1, 0.5, "%"),
        P("fb", "Retorno", 0, 0.9, 0.1, "%"),
        { ...mistura, def: 0.5 },
      ],
    },
    class {
      constructor(sr) {
        this.sr = sr;
        this.l = [new util.Linha(sr * 0.06), new util.Linha(sr * 0.06)];
        this.f = 0;
      }
      process(L, R, de, ate, p) {
        const base = (p.modo ? 0.002 : 0.014) * this.sr;
        const amp = (p.modo ? 0.0018 : 0.008) * this.sr * p.prof;
        for (let i = de; i < ate; i++) {
          this.f = (this.f + p.vel / this.sr) % 1;
          const a = this.l[0].le(base + amp * Math.sin(TAU * this.f) + 2);
          const b = this.l[1].le(base + amp * Math.sin(TAU * (this.f + 0.25)) + 2);
          this.l[0].poe(L[i] + a * p.fb);
          this.l[1].poe(R[i] + b * p.fb);
          L[i] = L[i] * (1 - p.mix * 0.5) + a * p.mix;
          R[i] = R[i] * (1 - p.mix * 0.5) + b * p.mix;
        }
      }
    },
  );

  caixa(
    {
      id: "fase",
      nome: "Maré",
      tipo: "efeito",
      desc: "Phaser de seis estágios",
      params: [
        P("vel", "Velocidade", 0.03, 6, 0.3, "Hz", "exp"),
        P("prof", "Profundidade", 0, 1, 0.8, "%"),
        P("fb", "Retorno", 0, 0.9, 0.4, "%"),
        { ...mistura, def: 0.5 },
      ],
    },
    class {
      constructor(sr) {
        this.sr = sr;
        this.z = [new Float32Array(6), new Float32Array(6)];
        this.u = [0, 0];
        this.f = 0;
      }
      process(L, R, de, ate, p) {
        [L, R].forEach((C, k) => {
          let f = this.f + k * 0.15;
          let c = 0;
          for (let i = de; i < ate; i++) {
            f += p.vel / this.sr;
            if ((i - de) % 16 === 0) {
              const t = Math.tan((Math.PI * 300 * Math.pow(18, 0.5 + 0.5 * Math.sin(TAU * f) * p.prof)) / this.sr);
              c = (t - 1) / (t + 1);
            }
            let x = C[i] + this.u[k] * p.fb;
            for (let j = 0; j < 6; j++) {
              const y = c * x + this.z[k][j];
              this.z[k][j] = x - c * y;
              x = y;
            }
            this.u[k] = x;
            C[i] = C[i] * (1 - p.mix * 0.5) + x * p.mix * 0.7;
          }
        });
        this.f = (this.f + ((ate - de) * p.vel) / this.sr) % 1;
      }
    },
  );

  caixa(
    {
      id: "bits",
      nome: "Fliperama",
      tipo: "efeito",
      desc: "Reduz bits e taxa de amostragem",
      params: [P("bits", "Bits", 1, 16, 6, "bit"), P("red", "Reduz taxa", 1, 40, 6, "x", "exp"), { ...mistura, def: 1 }],
    },
    class {
      constructor() {
        this.c = 0;
        this.a = this.b = 0;
      }
      process(L, R, de, ate, p) {
        const q = Math.pow(2, p.bits - 1);
        for (let i = de; i < ate; i++) {
          if (++this.c >= p.red) {
            this.c = 0;
            this.a = Math.round(L[i] * q) / q;
            this.b = Math.round(R[i] * q) / q;
          }
          L[i] += (this.a - L[i]) * p.mix;
          R[i] += (this.b - R[i]) * p.mix;
        }
      }
    },
  );

  caixa(
    {
      id: "bomba",
      nome: "Bomba",
      tipo: "efeito",
      desc: "Abaixa o volume a cada batida, como um sidechain",
      params: [
        O("div", "Ritmo", DIV, 5),
        P("prof", "Profundidade", 0, 1, 0.8, "%"),
        P("dur", "Retorno", 0.1, 1, 0.6, "%"),
      ],
    },
    class {
      constructor(sr, host) {
        this.host = host;
        this.sr = sr;
      }
      process(L, R, de, ate, p) {
        const passo = this.host.bpm / 60 / this.sr;
        let b = this.host.beat;
        for (let i = de; i < ate; i++, b += passo) {
          const f = (((b / DIVB[p.div]) % 1) + 1) % 1;
          const x = Math.min(1, f / p.dur);
          const g = 1 - p.prof * (1 - x * x * (3 - 2 * x));
          L[i] *= g;
          R[i] *= g;
        }
      }
    },
  );

  caixa(
    {
      id: "tremolo",
      nome: "Pêndulo",
      tipo: "efeito",
      desc: "Trêmulo e auto-pan no tempo",
      params: [
        O("modo", "Tipo", ["Trêmulo", "Auto-pan"], 1),
        O("div", "Ritmo", DIV, 5),
        P("prof", "Profundidade", 0, 1, 0.6, "%"),
      ],
    },
    class {
      constructor(sr, host) {
        this.host = host;
        this.sr = sr;
        this.f = 0;
      }
      process(L, R, de, ate, p) {
        const inc = this.host.bpm / 60 / this.sr / DIVB[p.div];
        for (let i = de; i < ate; i++) {
          this.f = (this.f + inc) % 1;
          const s = Math.sin(TAU * this.f);
          L[i] *= 1 - p.prof * (0.5 + 0.5 * s);
          R[i] *= 1 - p.prof * (0.5 + 0.5 * (p.modo ? -s : s));
        }
      }
    },
  );

  caixa(
    {
      id: "portao",
      nome: "Porteira",
      tipo: "efeito",
      desc: "Noise gate: corta o chiado entre as frases gravadas",
      params: [
        P("lim", "Limiar", -80, 0, -45, "dB"),
        P("a", "Abre", 0.0005, 0.1, 0.002, "s", "exp"),
        P("r", "Fecha", 0.01, 1, 0.12, "s", "exp"),
      ],
    },
    class {
      constructor(sr) {
        this.sr = sr;
        this.e = 0;
        this.g = 0;
      }
      process(L, R, de, ate, p) {
        const lim = util.db(p.lim);
        const kq = Math.exp(-1 / (0.02 * this.sr));
        const ka = 1 - Math.exp(-1 / (p.a * this.sr));
        const kr = 1 - Math.exp(-1 / (p.r * this.sr));
        for (let i = de; i < ate; i++) {
          this.e = Math.max(Math.abs(L[i]), Math.abs(R[i]), this.e * kq);
          const alvo = this.e > lim ? 1 : 0;
          this.g += (alvo - this.g) * (alvo ? ka : kr);
          L[i] *= this.g;
          R[i] *= this.g;
        }
      }
    },
  );

  caixa(
    {
      id: "largo",
      nome: "Janela",
      tipo: "efeito",
      desc: "Largura estéreo e ganho",
      params: [P("larg", "Largura", 0, 2, 1, "x"), P("g", "Ganho", -24, 24, 0, "dB")],
    },
    class {
      process(L, R, de, ate, p) {
        const g = util.db(p.g);
        for (let i = de; i < ate; i++) {
          const m = (L[i] + R[i]) * 0.5;
          const s = (L[i] - R[i]) * 0.5 * p.larg;
          L[i] = (m + s) * g;
          R[i] = (m - s) * g;
        }
      }
    },
  );
})();
