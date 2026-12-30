// 遅れの出ない（先読みなしの）コンプレッサーとリミッター。
// ブラウザ標準の DynamicsCompressor は約6ミリ秒先読みするぶん声が遅れるので、その代わりに使う。

// 声をならすコンプレッサー（ふつうの標準のものと同じく、かけた分の音量を自動で持ち上げる）
class KKComp extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: -24, minValue: -100, maxValue: 0, automationRate: 'k-rate' },
      { name: 'ratio', defaultValue: 3, minValue: 1, maxValue: 20, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    this.env = 0;
    this.aCoef = Math.exp(-1 / (0.005 * sampleRate));   // かかり始め 5ms
    this.rCoef = Math.exp(-1 / (0.15 * sampleRate));    // 戻り 150ms
    this.knee = 10;
  }
  process(inputs, outputs, params) {
    const inp = inputs[0], out = outputs[0];
    if (!inp || inp.length === 0) { for (const ch of out) ch.fill(0); return true; }
    const thr = params.threshold[0], ratio = params.ratio[0], w = this.knee;
    // 標準のコンプレッサーと同じ曲線：しきい値を超えたところから、なだらかに（ひざ）かかり始める
    const slope = 1 - 1 / ratio;
    const reduce = (db) => {
      const x = db - thr;
      if (x <= 0) return 0;
      return x < w ? -slope * x * x / (2 * w) : -slope * (x - w / 2);
    };
    // 標準のものと同じ自動の持ち上げ（0dBの入力が出てくる大きさを元に、その6割を戻す）
    const makeup = Math.pow(10, (-0.6 * reduce(0)) / 20);
    const n = inp[0].length;
    let env = this.env;
    for (let i = 0; i < n; i++) {
      let pk = 0;
      for (let c = 0; c < inp.length; c++) { const v = Math.abs(inp[c][i]); if (v > pk) pk = v; }
      env = pk > env ? pk + (env - pk) * this.aCoef : pk + (env - pk) * this.rCoef;
      const g = Math.pow(10, reduce(20 * Math.log10(env + 1e-9)) / 20) * makeup;
      for (let c = 0; c < out.length; c++) out[c][i] = (inp[c] || inp[0])[i] * g;
    }
    this.env = env;
    return true;
  }
}
registerProcessor('kk-comp', KKComp);

// 割れ防止のリミッター（大きすぎる音だけを、すぐに押さえる）
class KKLimit extends AudioWorkletProcessor {
  constructor() {
    super();
    this.g = 1;
    this.ceil = Math.pow(10, -1 / 20);                  // -1dBFS
    this.pre = Math.pow(10, 1.1 / 20);                  // 標準のものと同じ約1dBの持ち上げ
    this.rel = Math.exp(-1 / (0.1 * sampleRate));       // 戻り 100ms
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0];
    if (!inp || inp.length === 0) { for (const ch of out) ch.fill(0); return true; }
    const n = inp[0].length;
    let g = this.g;
    for (let i = 0; i < n; i++) {
      let pk = 0;
      for (let c = 0; c < inp.length; c++) { const v = Math.abs(inp[c][i]) * this.pre; if (v > pk) pk = v; }
      const need = pk * g > this.ceil ? this.ceil / pk : 1;
      if (need < g) g = need;                            // 押さえるのは一瞬で
      else g = 1 + (g - 1) * this.rel;                   // 戻すのはゆっくり
      for (let c = 0; c < out.length; c++) out[c][i] = (inp[c] || inp[0])[i] * this.pre * g;
    }
    this.g = g;
    return true;
  }
}
registerProcessor('kk-limit', KKLimit);
