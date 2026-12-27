/* caixa
{ "id": "chuveiro", "nome": "Chuveiro", "tipo": "efeito", "versao": "1.0", "autor": "Caixote", "desc": "Espalha o som em grãos que caem sobre a música",
  "params": [
    { "id": "tam", "nome": "Tamanho", "min": 0.02, "max": 0.4, "def": 0.12, "un": "s", "curva": "exp" },
    { "id": "dens", "nome": "Densidade", "min": 1, "max": 40, "def": 14, "un": "/s", "curva": "exp" },
    { "id": "volta", "nome": "Memória", "min": 0.05, "max": 2, "def": 0.7, "un": "s", "curva": "exp" },
    { "id": "tom", "nome": "Tom", "opcoes": ["Igual", "Oitava acima", "Oitava abaixo", "Misturado"], "def": 3 },
    { "id": "mix", "nome": "Mistura", "min": 0, "max": 1, "def": 0.4, "un": "%" }
  ] }
*/
class Plugin {
  constructor(sr) {
    this.sr = sr;
    this.m = new util.Linha(sr * 4);
    this.g = Array.from({ length: 16 }, () => ({ t: -1, n: 1, d: 0, r: 1, p: 0 }));
  }
  process(L, R, de, ate, p) {
    for (let i = de; i < ate; i++) {
      this.m.poe((L[i] + R[i]) * 0.5);
      if (Math.random() < p.dens / this.sr) {
        const g = this.g.find((x) => x.t < 0);
        if (g) {
          g.n = p.tam * this.sr;
          g.r = p.tom === 0 ? 1 : p.tom === 1 ? 2 : p.tom === 2 ? 0.5 : [0.5, 1, 1, 2][(Math.random() * 4) | 0];
          g.d = g.n * 2 + Math.random() * p.volta * this.sr;
          g.p = Math.random();
          g.t = 0;
        }
      }
      let l = 0;
      let r = 0;
      for (const g of this.g) {
        if (g.t < 0) continue;
        const w = Math.sin((Math.PI * g.t) / g.n);
        const y = this.m.le(Math.max(2, g.d + g.t * (1 - g.r))) * w * w;
        l += y * (1 - g.p);
        r += y * g.p;
        if (++g.t >= g.n) g.t = -1;
      }
      L[i] = L[i] * (1 - p.mix * 0.5) + l * p.mix;
      R[i] = R[i] * (1 - p.mix * 0.5) + r * p.mix;
    }
  }
}
