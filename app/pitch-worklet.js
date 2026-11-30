class KKPitchProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.core = new KKPitchCore(sampleRate);
    this.spare = new Float32Array(128);
    this.port.onmessage = (e) => {
      if (e.data && typeof e.data.semi === 'number') this.core.setSemitones(e.data.semi);
    };
  }
  process(inputs, outputs) {
    const out = outputs[0];
    const inp = inputs[0];
    const L = out[0];
    const R = out[1] || (this.spare.length === L.length ? this.spare : (this.spare = new Float32Array(L.length)));
    if (!inp || inp.length === 0) { L.fill(0); R.fill(0); return true; }
    this.core.process(inp[0], inp[1] || inp[0], L, R);
    return true;
  }
}
registerProcessor('kk-pitch', KKPitchProcessor);
