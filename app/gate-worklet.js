// 歌っていない間のノイズを消すゲート（ノイズの大きさは自動で追いかける）
const FACTORS = [null, 2.0, 3.5, 6.0];

class KKGate extends AudioWorkletProcessor {
  constructor() {
    super();
    this.strength = 2;
    this.floor = 0.003;
    this.gain = 0;
    this.hold = 0;
    this.holdLen = 0.25 * sampleRate;
    this.closed = 0.02;
    this.rise = Math.pow(2, 1 / (10 * sampleRate));
    this.release = Math.pow(0.5, 1 / (0.03 * sampleRate));
    this.port.onmessage = (e) => {
      if (typeof e.data.strength === 'number') this.strength = e.data.strength;
    };
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0];
    if (!inp || inp.length === 0) { for (const ch of out) ch.fill(0); return true; }
    const x = inp[0], n = x.length;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += x[i] * x[i];
    const rms = Math.sqrt(sum / n) + 1e-9;
    if (rms < this.floor) this.floor = 0.7 * this.floor + 0.3 * rms;
    else this.floor = Math.min(this.floor * Math.pow(this.rise, n), 0.02);
    const factor = FACTORS[this.strength];
    let target;
    if (factor == null) target = 1;
    else {
      const thr = Math.max(this.floor * factor, 0.001);
      if (rms > thr) { this.hold = this.holdLen; target = 1; }
      else if (this.hold > 0) { this.hold -= n; target = 1; }
      else target = this.closed;
    }
    const next = target >= this.gain ? target : Math.max(target, this.gain * Math.pow(this.release, n));
    const g0 = this.gain, step = (next - g0) / n;
    for (let c = 0; c < out.length; c++) {
      const src = inp[c] || x, dst = out[c];
      for (let i = 0; i < n; i++) dst[i] = src[i] * (g0 + step * (i + 1));
    }
    this.gain = next;
    return true;
  }
}
registerProcessor('kk-gate', KKGate);
