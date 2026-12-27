// Formatos e processamento fora do tempo real: WAV, MIDI, esticar, transpor, fatiar.

export function wav(canais, sr, bits = 24) {
  const n = canais[0].length;
  const nc = canais.length;
  const by = bits / 8;
  const v = new DataView(new ArrayBuffer(44 + n * nc * by));
  const txt = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  txt(0, "RIFF");
  v.setUint32(4, 36 + n * nc * by, true);
  txt(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, bits === 32 ? 3 : 1, true);
  v.setUint16(22, nc, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * nc * by, true);
  v.setUint16(32, nc * by, true);
  v.setUint16(34, bits, true);
  txt(36, "data");
  v.setUint32(40, n * nc * by, true);
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < nc; c++, o += by) {
      const x = canais[c][i];
      if (bits === 32) v.setFloat32(o, x, true);
      else {
        const y = Math.max(-1, Math.min(1, x));
        if (bits === 16) v.setInt16(o, Math.round(y * 32767), true);
        else {
          const k = Math.round(y * 8388607);
          v.setUint8(o, k & 255);
          v.setUint8(o + 1, (k >> 8) & 255);
          v.setUint8(o + 2, (k >> 16) & 255);
        }
      }
    }
  return new Uint8Array(v.buffer);
}

// ZIP sem compressão: áudio quase não encolhe, e assim não depende de biblioteca.
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function zip(arquivos) {
  const partes = [];
  const indice = [];
  let pos = 0;
  for (const { nome, dados } of arquivos) {
    const n = new TextEncoder().encode(nome);
    let c = 0xffffffff;
    for (let i = 0; i < dados.length; i++) c = CRC[(c ^ dados[i]) & 255] ^ (c >>> 8);
    const comum = new DataView(new ArrayBuffer(26));
    [[0, 20], [2, 0x800], [4, 0], [6, 0], [8, 0x21]].forEach(([o, v]) => comum.setUint16(o, v, true));
    [[10, (c ^ 0xffffffff) >>> 0], [14, dados.length], [18, dados.length]].forEach(([o, v]) => comum.setUint32(o, v, true));
    comum.setUint16(22, n.length, true);
    const cb = new Uint8Array(comum.buffer);
    partes.push(Uint8Array.of(80, 75, 3, 4), cb, n, dados);
    const fim = new DataView(new ArrayBuffer(14));
    fim.setUint32(10, pos, true);
    indice.push(Uint8Array.of(80, 75, 1, 2, 20, 0), cb, new Uint8Array(fim.buffer), n);
    pos += 30 + n.length + dados.length;
  }
  const tam = indice.reduce((s, x) => s + x.length, 0);
  const f = new DataView(new ArrayBuffer(22));
  f.setUint32(0, 0x06054b50, true);
  f.setUint16(8, arquivos.length, true);
  f.setUint16(10, arquivos.length, true);
  f.setUint32(12, tam, true);
  f.setUint32(16, pos, true);
  const r = new Uint8Array(pos + tam + 22);
  let o = 0;
  for (const x of [...partes, ...indice, new Uint8Array(f.buffer)]) r.set(x, o), (o += x.length);
  return r;
}

const PPQ = 480;
const vlq = (n) => {
  const r = [n & 127];
  while ((n >>= 7)) r.unshift((n & 127) | 128);
  return r;
};
export function midiGrava(bpm, trilhas) {
  const bloco = (id, b) => [...[...id].map((c) => c.charCodeAt(0)), b.length >>> 24, (b.length >> 16) & 255, (b.length >> 8) & 255, b.length & 255, ...b];
  const us = Math.round(60e6 / bpm);
  const saida = [
    ...bloco("MThd", [0, 1, (trilhas.length + 1) >> 8, (trilhas.length + 1) & 255, PPQ >> 8, PPQ & 255]),
    ...bloco("MTrk", [0, 255, 81, 3, us >> 16, (us >> 8) & 255, us & 255, 0, 255, 47, 0]),
  ];
  let canal = 0;
  for (const t of trilhas) {
    // canal 10 é reservado à bateria no General MIDI
    const c = t.bateria ? 9 : canal % 15 >= 9 ? (canal++ % 15) + 1 : canal++ % 15;
    const evs = t.evs
      .flatMap((e) => [
        [Math.round(e.b * PPQ), 1, 0x90 | c, e.n, Math.max(1, Math.round(e.v * 127))],
        [Math.max(Math.round((e.b + e.d) * PPQ), Math.round(e.b * PPQ) + 1), 0, 0x80 | c, e.n, 0],
      ])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const nome = [...new TextEncoder().encode(t.nome)].slice(0, 100);
    const b = [0, 255, 3, nome.length, ...nome];
    let u = 0;
    for (const [q, , ...m] of evs) {
      b.push(...vlq(q - u), ...m);
      u = q;
    }
    b.push(0, 255, 47, 0);
    for (const x of bloco("MTrk", b)) saida.push(x);
  }
  return new Uint8Array(saida);
}

export function midiLe(buf) {
  const d = new Uint8Array(buf);
  let o = 0;
  const u32 = () => ((d[o++] << 24) | (d[o++] << 16) | (d[o++] << 8) | d[o++]) >>> 0;
  const u16 = () => (d[o++] << 8) | d[o++];
  if (u32() !== 0x4d546864) throw new Error("Não é um arquivo MIDI");
  const h = u32();
  u16();
  const nt = u16();
  const div = u16();
  if (div & 0x8000 || !div) throw new Error("MIDI com tempo SMPTE não é suportado");
  o = 8 + h;
  let bpm = null;
  const trilhas = [];
  for (let k = 0; k < nt && o < d.length - 8; k++) {
    const id = u32();
    const fim = u32() + o;
    if (id !== 0x4d54726b) {
      o = fim;
      continue;
    }
    let t = 0;
    let st = 0;
    let nome = "";
    const abertas = new Map();
    const canais = new Map();
    const leV = () => {
      let x = 0;
      let b;
      do {
        b = d[o++];
        x = (x << 7) | (b & 127);
      } while (b & 128 && o < fim);
      return x;
    };
    while (o < fim) {
      t += leV();
      if (d[o] & 128) st = d[o++];
      if (st === 255) {
        const m = d[o++];
        const n = leV();
        if (m === 81 && !bpm) bpm = 60e6 / ((d[o] << 16) | (d[o + 1] << 8) | d[o + 2]);
        if (m === 3) nome = new TextDecoder().decode(d.subarray(o, o + n));
        o += n;
      } else if (st >= 0xf0) o += leV();
      else {
        const tp = st & 0xf0;
        const c = st & 15;
        const a = d[o++];
        const b = tp === 0xc0 || tp === 0xd0 ? 0 : d[o++];
        const ch = c * 128 + a;
        if (tp === 0x90 || tp === 0x80) {
          const x = abertas.get(ch);
          if (x) {
            x.d = Math.max((t - x.q) / div, 0.03);
            delete x.q;
            abertas.delete(ch);
          }
          if (tp === 0x90 && b) {
            const n = { t: t / div, n: a, d: 0.25, v: b / 127, q: t };
            abertas.set(ch, n);
            if (!canais.has(c)) canais.set(c, []);
            canais.get(c).push(n);
          }
        }
      }
    }
    o = fim;
    for (const [c, notas] of canais) trilhas.push({ nome, bateria: c === 9, notas: notas.map(({ q, ...n }) => n) });
  }
  return { bpm, trilhas };
}

const interp = (x, r) => {
  const n = Math.max(2, Math.floor(x.length / r));
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * r;
    const j = Math.min(p | 0, x.length - 2);
    y[i] = x[j] + (x[j + 1] - x[j]) * (p - j);
  }
  return y;
};
// Muda a duração sem mudar o tom (WSOLA): sobrepõe janelas escolhendo o encaixe mais parecido.
export function estica(canais, fator) {
  if (Math.abs(fator - 1) < 0.001) return canais;
  const W = 2048;
  const H = W / 2;
  const S = 512;
  const n = canais[0].length;
  const m = Math.max(W, Math.round(n * fator));
  const guia = canais.length > 1 ? canais[0].map((v, i) => v + canais[1][i]) : canais[0];
  const saida = canais.map(() => new Float32Array(m + W));
  let ant = 0;
  for (let o = 0; o < m; o += H) {
    let p = Math.round(o / fator);
    if (o) {
      const alvo = ant + H;
      let melhor = -Infinity;
      let bp = p;
      const testa = (q, passo) => {
        if (q < 0 || q + H >= n || alvo + H >= n) return;
        let c = 0;
        let e = 1e-6;
        for (let i = 0; i < H; i += passo) (c += guia[q + i] * guia[alvo + i]), (e += guia[q + i] ** 2);
        c /= Math.sqrt(e);
        if (c > melhor) (melhor = c), (bp = q);
      };
      for (let k = -S; k <= S; k += 8) testa(p + k, 8);
      const c0 = bp;
      melhor = -Infinity;
      for (let k = -8; k <= 8; k++) testa(c0 + k, 4);
      p = bp;
    }
    for (let i = 0; i < W; i++) {
      const w = o === 0 && i < H ? 1 : 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / W);
      if (p + i < n && o + i < m) canais.forEach((c, k) => (saida[k][o + i] += c[p + i] * w));
    }
    ant = p;
  }
  return saida.map((s) => s.subarray(0, m).slice());
}
export function transpoe(canais, semi) {
  if (!semi) return canais;
  const r = 2 ** (semi / 12);
  return estica(canais, r).map((c) => interp(c, r));
}

export const inverte = (canais) => canais.map((c) => c.slice().reverse());
export function normaliza(canais) {
  let p = 1e-6;
  for (const c of canais) for (const x of c) p = Math.max(p, Math.abs(x));
  return canais.map((c) => c.map((x) => (x * 0.97) / p));
}
// Acha os ataques de um loop comparando a energia de janelas vizinhas.
export function ataques(x, sr, sens = 0.5) {
  const J = 256;
  const e = [];
  for (let i = 0; i + J <= x.length; i += J) {
    let s = 0;
    for (let k = 1; k < J; k++) s += (x[i + k] - x[i + k - 1]) ** 2 + x[i + k] ** 2 * 0.2;
    e.push(Math.sqrt(s / J));
  }
  const max = Math.max(...e.slice(0, 200000), 1e-6);
  const r = [];
  let ult = -1e9;
  for (let i = 0; i < e.length; i++) {
    const viz = Math.min(e[i - 1] ?? 0, e[i - 2] ?? 0);
    if (e[i] > max * (0.35 - 0.3 * sens) && e[i] > viz * (3 - 1.7 * sens) && (i - ult) * J > sr * 0.06) {
      r.push(i * J);
      ult = i;
    }
  }
  return r;
}
