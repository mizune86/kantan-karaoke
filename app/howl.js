// ハウリング（キーン）の検知。AnalyserNode の dB スペクトルを約0.1秒ごとに渡す
(function (root) {
  class HowlDetector {
    constructor(sampleRate, fftSize) {
      this.binHz = sampleRate / fftSize;
      this.lo = Math.floor(200 / this.binHz);
      this.hi = Math.min(Math.floor(8000 / this.binHz), fftSize / 2 - 1);
      this.track = null;
      this.need = 5;          // 同じ高さの音が約0.5秒続いたらハウリング
    }
    reset() { this.track = null; }
    update(db) {
      const { lo, hi } = this;
      let p = lo, P = -Infinity;
      for (let i = lo; i <= hi; i++) if (db[i] > P) { P = db[i]; p = i; }
      if (!(P > -32)) { this.track = null; return null; }
      // 帯域の中央値（ノイズの床）と比べてとがっているか
      const vals = [];
      for (let i = lo; i <= hi; i += 3) vals.push(db[i]);
      vals.sort((a, b) => a - b);
      const median = vals[vals.length >> 1];
      if (P - median < 40) { this.track = null; return null; }
      // ほかに強い山（声の倍音など）があれば、声や曲とみなす
      let Q = -Infinity;
      for (let i = lo; i <= hi; i++) if (Math.abs(i - p) > 6 && db[i] > Q) Q = db[i];
      if (P - Q < 18) { this.track = null; return null; }
      if (this.track && Math.abs(this.track.bin - p) <= 2) this.track.count++;
      else this.track = { bin: p, count: 1 };
      if (this.track.count >= this.need) {
        const hz = p * this.binHz;
        this.track = null;
        return { hz, level: P };
      }
      return null;
    }
  }
  root.HowlDetector = HowlDetector;
})(typeof window !== 'undefined' ? window : globalThis);
