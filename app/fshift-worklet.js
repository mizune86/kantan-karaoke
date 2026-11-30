// 周波数シフター（ハウリング対策）
// スピーカー→マイク→スピーカー…と回るたびに音の高さが数Hzずつずれるので、
// 部屋の響きの「山」に同じ高さの音が積み重ならず、キーンが育ちにくくなる（Schroeder 1964 の方式）。
// 歌の音程が変わらないよう、ずらすのは split Hz より上だけ（ハウリングが起きやすい帯域）。
// 負荷：1サンプルあたり 2次オールパス8段＋1次フィルタ2つ＋掛け算数回。低スペックPCでも軽い。

// IIR ヒルベルト変換（Olli Niemitalo の係数。2つの出力が広い帯域で90°ずれる）
const CA = [0.6923878, 0.9360654322959, 0.9882295226860, 0.9987488452737].map(a => a * a);
const CB = [0.4021921162426, 0.8561710882420, 0.9722909545651, 0.9952884791278].map(a => a * a);

class AllpassChain {
  constructor(coefs) { this.c = coefs; this.x1 = new Float64Array(4); this.x2 = new Float64Array(4); this.y1 = new Float64Array(4); this.y2 = new Float64Array(4); }
  run(x) {
    const { c, x1, x2, y1, y2 } = this;
    for (let k = 0; k < 4; k++) {
      const y = c[k] * (x + y2[k]) - x2[k];
      x2[k] = x1[k]; x1[k] = x; y2[k] = y1[k]; y1[k] = y;
      x = y;
    }
    return x;
  }
}

class Biquad {
  constructor(c) { this.c = c; this.z1 = 0; this.z2 = 0; }
  run(x) { const c = this.c; const y = c[0] * x + this.z1; this.z1 = c[1] * x - c[3] * y + this.z2; this.z2 = c[2] * x - c[4] * y; return y; }
}
const run2 = (f, x) => f[1].run(f[0].run(x));

class KKFShift extends AudioWorkletProcessor {
  constructor(opt) {
    super();
    const po = (opt && opt.processorOptions) || {};
    this.hz = po.hz || 0; this.split = po.split || 1000;
    this.A = new AllpassChain(CA); this.B = new AllpassChain(CB);
    this.bPrev = 0;
    this.re = 1; this.im = 0;           // 回転子 e^{jωt}
    this.setSplit(this.split);
    this.mix = this.hz > 0 ? 1 : 0;     // 0=素通し 1=シフト（切りかえ時にプツッとしないよう少しずつ）
    this.port.onmessage = (e) => {
      if (typeof e.data.hz === 'number') this.hz = e.data.hz;
      if (typeof e.data.split === 'number') this.setSplit(e.data.split);
    };
  }
  // 帯域の分け方は Linkwitz-Riley 4次（低域＋高域を足すと平らに戻る、スピーカーのネットワークと同じ）
  setSplit(f) {
    this.split = f;
    const w = 2 * Math.PI * f / sampleRate, cs = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2), a0 = 1 + al;
    const a1 = -2 * cs / a0, a2 = (1 - al) / a0;
    this.lpC = [(1 - cs) / 2 / a0, (1 - cs) / a0, (1 - cs) / 2 / a0, a1, a2];
    this.hpC = [(1 + cs) / 2 / a0, -(1 + cs) / a0, (1 + cs) / 2 / a0, a1, a2];
    const mk = (c) => [new Biquad(c), new Biquad(c)];
    this.lowI = mk(this.lpC); this.hiI = mk(this.hpC); this.hiQ = mk(this.hpC);
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0];
    if (!inp || inp.length === 0) { for (const ch of out) ch.fill(0); return true; }
    const x = inp[0], n = x.length, y = out[0];
    const w = 2 * Math.PI * this.hz / sampleRate, cw = Math.cos(w), sw = Math.sin(w);
    const target = this.hz > 0 ? 1 : 0, dm = (target - this.mix) / n;
    let { re, im, mix } = this;
    for (let i = 0; i < n; i++) {
      const a = this.A.run(x[i]); const I = this.bPrev; this.bPrev = a;   // A側は1サンプル遅らせる
      const Q = this.B.run(x[i]);
      const lo = run2(this.lowI, I), hI = run2(this.hiI, I), hQ = run2(this.hiQ, Q);
      const shifted = hI * re + hQ * im;
      mix += dm;
      y[i] = lo + hI + mix * (shifted - hI);
      const r = re * cw - im * sw; im = re * sw + im * cw; re = r;
    }
    const m = 1 / Math.hypot(re, im); this.re = re * m; this.im = im * m; this.mix = target;
    for (let c = 1; c < out.length; c++) out[c].set(y);
    return true;
  }
}
registerProcessor('kk-fshift', KKFShift);
