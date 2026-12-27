/* caixa
{ "id": "vinil", "nome": "Sebo", "tipo": "efeito", "versao": "1.0", "autor": "Caixote", "desc": "Disco velho: chiado, estalos e rotação torta",
  "params": [
    { "id": "torto", "nome": "Rotação torta", "min": 0, "max": 1, "def": 0.35, "un": "%" },
    { "id": "chiado", "nome": "Chiado", "min": 0, "max": 1, "def": 0.25, "un": "%" },
    { "id": "estalo", "nome": "Estalos", "min": 0, "max": 1, "def": 0.3, "un": "%" },
    { "id": "idade", "nome": "Idade", "min": 0, "max": 1, "def": 0.5, "un": "%" }
  ],
  "presets": { "Bem cuidado": { "torto": 0.1, "chiado": 0.1, "estalo": 0.1, "idade": 0.2 }, "Achado na rua": { "torto": 0.9, "chiado": 0.6, "estalo": 0.8, "idade": 1 } } }
*/
class Plugin {
  constructor(sr) {
    this.sr = sr;
    this.l = [new util.Linha(sr * 0.05), new util.Linha(sr * 0.05)];
    this.g = [new util.Filtro(sr), new util.Filtro(sr)];
    this.a = [new util.Filtro(sr), new util.Filtro(sr)];
    this.f = 0;
    this.e = 0;
  }
  process(L, R, de, ate, p) {
    const sr = this.sr;
    for (let k = 0; k < 2; k++) {
      this.g[k].ajusta(14000 * Math.pow(0.2, p.idade), 0.7);
      this.a[k].ajusta(20 + 220 * p.idade, 0.7);
    }
    for (let i = de; i < ate; i++) {
      this.f = (this.f + 0.55 / sr) % 1;
      const d = sr * (0.012 + p.torto * 0.0025 * (Math.sin(util.TAU * this.f) + 0.25 * Math.sin(util.TAU * this.f * 7)));
      if (Math.random() < (p.estalo * 9) / sr) this.e = (Math.random() - 0.5) * 0.5 * p.estalo;
      const s = (Math.random() - 0.5) * 0.02 * p.chiado + this.e;
      this.e *= 0.6;
      this.l[0].poe(L[i]);
      this.l[1].poe(R[i]);
      L[i] = this.a[0].passa(this.g[0].passa(this.l[0].le(d) + s, 0), 1);
      R[i] = this.a[1].passa(this.g[1].passa(this.l[1].le(d) + s, 0), 1);
    }
  }
}
