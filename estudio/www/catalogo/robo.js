/* caixa
{ "id": "robo", "nome": "Robô de lata", "tipo": "efeito", "versao": "1.0", "autor": "Caixote", "desc": "Voz metálica por modulação em anel e ressonância afinada",
  "params": [
    { "id": "nota", "nome": "Nota", "min": 24, "max": 84, "def": 45, "un": "nota" },
    { "id": "anel", "nome": "Anel", "min": 0, "max": 1, "def": 0.5, "un": "%" },
    { "id": "lata", "nome": "Ressonância", "min": 0, "max": 0.97, "def": 0.8, "un": "%" },
    { "id": "mix", "nome": "Mistura", "min": 0, "max": 1, "def": 0.8, "un": "%" }
  ] }
*/
class Plugin {
  constructor(sr) {
    this.sr = sr;
    this.l = [new util.Linha(sr / 20), new util.Linha(sr / 20)];
    this.f = 0;
  }
  process(L, R, de, ate, p) {
    const hz = util.freq(Math.round(p.nota));
    const d = this.sr / hz;
    for (let i = de; i < ate; i++) {
      this.f = (this.f + hz / this.sr) % 1;
      const m = 1 - p.anel + p.anel * Math.sin(util.TAU * this.f) * 1.4;
      [L, R].forEach((C, k) => {
        const y = Math.tanh(C[i] * m + this.l[k].le(d) * p.lata);
        this.l[k].poe(y);
        C[i] = C[i] * (1 - p.mix) + y * p.mix * (1 - p.lata * 0.5);
      });
    }
  }
}
