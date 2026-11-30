// キー変更の中核。AudioWorkletとテストの両方で使う（SoundTouchはグローバルの SoundTouch を使う）
class KKPitchCore {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.semi = 0;
    this.st = null;
    this.primed = false;
    this.inBuf = new Float32Array(256);
    this.outBuf = new Float32Array(256);
  }
  setSemitones(n) {
    n = Math.max(-12, Math.min(12, Math.round(n)));
    if (n === this.semi) return;
    this.semi = n;
    if (n === 0) { this.st = null; return; }
    if (!this.st) {
      this.st = new SoundTouch();
      this.st.stretch.setParameters(this.sr, 0, 0, 8);
      this.primed = false;
    }
    this.st.pitchSemitones = n;
  }
  // inL/inR -> outL/outR（長さ同じ）
  process(inL, inR, outL, outR) {
    const n = inL.length;
    if (!this.st) { outL.set(inL); outR.set(inR); return; }
    if (this.inBuf.length < n * 2) { this.inBuf = new Float32Array(n * 2); this.outBuf = new Float32Array(n * 2); }
    const ib = this.inBuf;
    for (let i = 0; i < n; i++) { ib[2 * i] = inL[i]; ib[2 * i + 1] = inR[i]; }
    this.st.inputBuffer.putSamples(ib, 0, n);
    this.st.process();
    const avail = this.st.outputBuffer.frameCount;
    if (!this.primed) {
      if (avail >= 8192) this.primed = true;
      else { outL.fill(0); outR.fill(0); return; }
    }
    if (avail < n) { this.primed = false; outL.fill(0); outR.fill(0); return; }
    const ob = this.outBuf;
    this.st.outputBuffer.receiveSamples(ob, n);
    for (let i = 0; i < n; i++) { outL[i] = ob[2 * i]; outR[i] = ob[2 * i + 1]; }
  }
}
