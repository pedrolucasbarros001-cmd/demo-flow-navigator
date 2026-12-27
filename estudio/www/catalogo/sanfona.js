/* caixa
{ "id": "sanfona", "nome": "Fole", "tipo": "instrumento", "versao": "1.0", "autor": "Caixote", "desc": "Palhetas de sanfona com registros e balanço de fole",
  "params": [
    { "id": "reg", "nome": "Registro", "opcoes": ["Musette", "Bandoneon", "Só uma palheta"], "def": 0 },
    { "id": "treme", "nome": "Desafina", "min": 0, "max": 30, "def": 11, "un": "c" },
    { "id": "fole", "nome": "Fole", "min": 0, "max": 1, "def": 0.3, "un": "%" },
    { "id": "brilho", "nome": "Brilho", "min": 400, "max": 9000, "def": 3200, "un": "Hz", "curva": "exp" },
    { "id": "a", "nome": "Ataque", "min": 0.005, "max": 0.5, "def": 0.03, "un": "s", "curva": "exp" },
    { "id": "r", "nome": "Solta", "min": 0.02, "max": 1, "def": 0.1, "un": "s", "curva": "exp" },
    { "id": "vol", "nome": "Volume", "min": 0, "max": 1, "def": 0.7, "un": "%" }
  ],
  "presets": { "Forró": { "treme": 14, "brilho": 4500 }, "Tango": { "reg": 1, "treme": 3, "brilho": 2200, "fole": 0.6 } } }
*/
class Plugin {
  constructor(sr) {
    this.sr = sr;
    this.f = 0;
    this.v = Array.from({ length: 10 }, () => ({ n: -1, vel: 0, p: [0, 0, 0], env: new util.Envelope(sr), fl: new util.Filtro(sr) }));
  }
  nota(n, v) {
    const x = this.v.find((q) => q.n === n && q.env.fase) || this.v.find((q) => !q.env.fase) || this.v[0];
    x.n = n;
    x.vel = v;
    x.env.abre();
  }
  solta(n) {
    for (const x of this.v) if (x.n === n) x.env.fecha();
  }
  process(L, R, de, ate, p) {
    const c = Math.pow(2, p.treme / 1200);
    const raz = p.reg === 0 ? [1, c, 1 / c] : p.reg === 1 ? [1, 2 * c, 0.5] : [1, 1, 1];
    const g = p.reg === 2 ? [1, 0, 0] : p.reg === 1 ? [0.6, 0.45, 0.35] : [0.5, 0.42, 0.42];
    const f0 = this.f;
    for (const x of this.v) {
      if (!x.env.fase) continue;
      const d = util.freq(x.n) / this.sr;
      x.fl.ajusta(p.brilho * (0.6 + 0.6 * x.vel), 0.9);
      let f = f0;
      for (let i = de; i < ate; i++) {
        f += 4.6 / this.sr;
        const e = x.env.passo(p.a, 0.2, 0.85, p.r) * (1 - p.fole * 0.35 * (0.5 + 0.5 * Math.sin(util.TAU * f)));
        let y = 0;
        for (let k = 0; k < 3; k++) {
          if (!g[k]) continue;
          x.p[k] = (x.p[k] + d * raz[k]) % 1;
          y += (util.onda(1, x.p[k], d * raz[k]) * 0.55 + util.onda(0, x.p[k], d * raz[k]) * 0.45) * g[k];
        }
        y = x.fl.passa(y, 0) * e * x.vel * p.vol * 0.3;
        L[i] += y;
        R[i] += y;
      }
    }
    this.f = (f0 + ((ate - de) * 4.6) / this.sr) % 1;
  }
}
