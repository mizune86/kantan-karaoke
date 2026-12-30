// かんたんカラオケ 画面の動き
const $ = (id) => document.getElementById(id);
const yt = $('yt');

// ---------------------------------------------------------------- 設定の保存
const store = {
  get(k, d) { try { const v = localStorage.getItem('kk.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('kk.' + k, JSON.stringify(v)); } catch (e) { } },
};
const st = {
  voice: store.get('voice', 6),   // 0〜10（6で等倍、1段3dB）
  music: store.get('music', 8),   // 0〜10（8で等倍）
  echo: (() => { const e = store.get('echo', 2); return e === true ? 2 : e === false ? 0 : Number(e); })(),  // 0なし 1弱 2中 3強
  noise: store.get('noise', 2),
  spk: store.get('spk', 6),
  addKaraoke: store.get('addKaraoke', false),   // 検索に「カラオケ」を足すか（ふだんは足さない）
  trimDb: store.get('trimDb', 0),   // マイク入口の自動調整量
  override: store.get('override', { mic: null, hp: null, sp: null }),
  key: 0,
};
// ---------------------------------------------------------------- 詳細設定（ケント用）
// restart: 変えたらマイクをつなぎ直す項目
const ADV = [
  { sec: 'ノイズ' },
  { k: 'lowLat', label: '低遅延モード（声の遅れを減らす。AIノイズ消しを使わず、音の処理も遅れの出ない方式にする）', type: 'bool', def: true, restart: true },
  { k: 'nsMode', label: 'サーッという雑音の消し方', type: 'select', def: 'ai', restart: true,
    options: [['ai', 'AI（RNNoise）おすすめ'], ['chrome', 'Chrome標準'], ['off', '消さない']] },
  { k: 'autoTrim', label: 'マイクの入りを自動で合わせる（小さすぎ・大きすぎを直す）', type: 'bool', def: true },
  { k: 'lpf', label: '高い音のカット（低いほどサーッが減って丸くなる）', min: 3000, max: 16000, step: 250, def: 9000, unit: 'Hz' },
  { k: 'hpf', label: '低い音のカット（ボコボコ・息のノイズ）', min: 40, max: 300, step: 10, def: 100, unit: 'Hz' },
  { sec: '声の音色' },
  { k: 'warm', label: 'あたたかさ（250Hz付近）', min: -6, max: 12, step: 0.5, def: 3, unit: 'dB' },
  { k: 'mid', label: 'こもり（800Hz付近、下げるとスッキリ）', min: -12, max: 6, step: 0.5, def: 0, unit: 'dB' },
  { k: 'presence', label: 'はっきり感（3kHz付近）', min: -12, max: 9, step: 0.5, def: 0, unit: 'dB' },
  { k: 'treble', label: 'シャリシャリ（6kHz以上、下げると丸くなる）', min: -18, max: 6, step: 0.5, def: -5, unit: 'dB' },
  { sec: '声の安定（コンプレッサー）' },
  { k: 'cThr', label: 'かかり始める大きさ（低いほど強くかかる）', min: -50, max: 0, step: 1, def: -24, unit: 'dB' },
  { k: 'cRatio', label: '強さ（比率）', min: 1, max: 12, step: 0.5, def: 3, unit: ':1' },
  { k: 'cGain', label: '持ち上げ（メイクアップ）', min: 0, max: 18, step: 0.5, def: 4, unit: 'dB' },
  { sec: 'エコー' },
  { k: 'echoLv', label: 'エコーの強さ（勇さんの画面には出していません）', type: 'select', def: '2',
    options: [['0', 'なし'], ['1', '弱'], ['2', '中'], ['3', '強']] },
  { k: 'eMax', label: 'エコー「強」の量', min: 0.2, max: 2, step: 0.05, def: 1, unit: '倍' },
  { k: 'eMix', label: 'エコーの種類（0=ホールの響き ↔ 1=カラオケのやまびこ）', min: 0, max: 1, step: 0.05, def: 0.6, unit: '' },
  { k: 'eTime', label: 'やまびこの間隔', min: 60, max: 400, step: 5, def: 160, unit: 'ms' },
  { k: 'eFb', label: 'やまびこの回数（くり返し）', min: 0, max: 0.75, step: 0.05, def: 0.4, unit: '' },
  { k: 'rLen', label: 'ホールの響きの長さ', min: 0.4, max: 4, step: 0.1, def: 1.8, unit: '秒' },
  { k: 'musicNorm', label: '曲ごとの音量差をならす', type: 'bool', def: true, music: true },
  { k: 'adSkip', label: '広告を自動スキップ＆小さくする', type: 'bool', def: true, music: true },
  { sec: 'YouTube アカウント' },
  { k: 'ytLogin', label: 'ログインすると、おすすめや検索結果が勇さんの好みに合ってくる（一度ログインすれば次からもそのまま）', type: 'action', button: 'ログイン画面を開く',
    info: () => ytLoggedIn ? 'ログイン中' : 'ログインしていません',
    run: () => openYtLogin() },
  { k: 'ytLogout', label: 'ログアウト（この PC の YouTube のログインを消す）', type: 'action', button: 'ログアウト',
    info: () => '',
    run: async () => { await window.kk.ytLogout(); ytLoggedIn = false; toast('ログアウトしました'); yt.loadURL('https://www.youtube.com/'); } },
  { sec: 'ハウリング対策' },
  { k: 'afs', label: '自動ハウリング抑制（キーンの高さだけを細く削る。業務用のフィードバック・サプレッサーと同じ方式）', type: 'bool', def: true },
  { k: 'fsHz', label: '周波数シフト（スピーカー使用時、1kHzより上を少しずらしてキーンを育ちにくくする。部屋によって効き方が違う。0で切）', min: 0, max: 8, step: 1, def: 0, unit: 'Hz', restart: true },
  { k: 'afsReset', label: '覚えているキーンの高さ', type: 'action', button: '消してやり直す',
    info: () => { const n = Voice.afs ? Voice.afs.slots.filter(Boolean).length : 0; return n ? `いま ${n} か所を削っています` : 'いまは削っていません'; },
    run: () => { if (Voice.afs) { Voice.afs.clear(); saveAfs(); } for (const c of Voice.chains) for (const n of c.notches) n.gain.setTargetAtTime(0, c.ctx.currentTime, 0.05); toast('ハウリングの記録を消しました'); } },
  { sec: 'スピーカー' },
  { k: 'spMode', label: 'スピーカーから出す音', type: 'select', def: 'voice', music: true,
    options: [['voice', 'マイクだけ'], ['mix', 'マイク＋曲']] },
  { k: 'spMusic', label: 'スピーカーの曲の大きさ（マイク＋曲のとき）', min: -24, max: 12, step: 1, def: 0, unit: 'dB', music: true },
  { k: 'spBoost', label: 'スピーカーの持ち上げ（小さいとき上げる）', min: 0, max: 24, step: 1, def: 9, unit: 'dB' },
  { k: 'spBuf', label: '音切れ対策（ガサガサするなら大きく。大きいほど少し遅れる）', type: 'select', def: 'balanced', restart: true,
    options: [['interactive', '小（遅れ少ない）'], ['balanced', '中'], ['playback', '大（いちばん安定）']] },
  { sec: 'ヘッドホン' },
  { k: 'hpBuf', label: '音切れ対策（ヘッドホン）', type: 'select', def: 'interactive', restart: true,
    options: [['interactive', '小（遅れ少ない）'], ['balanced', '中'], ['playback', '大']] },
];
const adv = Object.assign(Object.fromEntries(ADV.filter(a => a.k).map(a => [a.k, a.def])), store.get('adv', {}));
if (!('echoLv' in store.get('adv', {}))) adv.echoLv = String(st.echo);   // 前の版のエコー設定を引きつぐ

const levelGain = (lv, unity) => (lv <= 0 ? 0 : Math.pow(10, (lv - unity) * 3 / 20));

function toast(msg, ms = 3000) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), ms);
}

// ---------------------------------------------------------------- 声（マイク）
function makeReverbIR(ctx, seconds = 1.6) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  const pre = Math.floor(ctx.sampleRate * 0.02);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = pre; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - (i - pre) / (len - pre), 3);
  }
  return buf;
}

let rnnoiseWasm = null;
const Voice = {
  stream: null, chains: [], meter: null, howl: null, afs: null, afsKey: '',

  async start(mic, hp, sp) {
    this.stop();
    this.spOn = !!sp;
    this.micLabel = mic ? KKDevices.strip(mic.label) : '';
    this.outLabel = sp ? 'sp:' + KKDevices.strip(sp.label) : hp ? 'hp:' + KKDevices.strip(hp.label) : '';
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: mic ? { exact: mic.deviceId } : undefined,
        echoCancellation: false, noiseSuppression: adv.nsMode === 'chrome', autoGainControl: false,
        channelCount: { ideal: 1 }, latency: { ideal: 0.01 },
      },
    });
    const main = await this.buildChain(hp, false);
    this.chains.push(main);
    // スピーカーにはヘッドホンと「まったく同じ声」を送る（処理は1回だけ、出口を2つに分ける）
    if (sp) {
      try {
        const ctx = new AudioContext({ latencyHint: adv.spBuf });
        if (typeof ctx.setSinkId === 'function') await ctx.setSinkId(sp.deviceId);
        const src = ctx.createMediaStreamSource(main.send.stream);
        const gain = ctx.createGain();
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -2; limiter.knee.value = 0; limiter.ratio.value = 20;
        limiter.attack.value = 0.002; limiter.release.value = 0.1;
        src.connect(gain).connect(limiter).connect(ctx.destination);
        if (ctx.state !== 'running') ctx.resume();
        this.speaker = { ctx, gain };
      } catch (e) { console.warn('speaker', e); toast('スピーカーを使えませんでした'); }
    }
    this.apply();
  },

  async buildChain(dev, isSpeaker) {
    // RNNoise は 48kHz 前提
    const ctx = new AudioContext({ latencyHint: isSpeaker ? adv.spBuf : adv.hpBuf, sampleRate: 48000 });
    if (dev && typeof ctx.setSinkId === 'function') await ctx.setSinkId(dev.deviceId);
    await ctx.audioWorklet.addModule('gate-worklet.js');
    // 周波数シフト（スピーカーを使うときだけ。失敗しても歌えるように素通しにする）
    let fshift = null;
    const fsHz = this.spOn && adv.fsHz > 0 ? adv.fsHz : 0;
    if (fsHz) {
      try {
        await ctx.audioWorklet.addModule('fshift-worklet.js');
        fshift = new AudioWorkletNode(ctx, 'kk-fshift', { processorOptions: { hz: fsHz, split: 1000 } });
      } catch (e) { console.warn('fshift', e); }
    }
    const duck = ctx.createGain();   // キーンが大きいときに一瞬だけ全体を下げる
    const src = ctx.createMediaStreamSource(this.stream);
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass'; hpf.frequency.value = 100;
    const gate = new AudioWorkletNode(ctx, 'kk-gate');
    // ハウリング対策のノッチ（ふだんは素通し）。細さは約1/20オクターブ
    const notches = Array.from({ length: FeedbackSuppressor.SLOTS }, () => {
      const n = ctx.createBiquadFilter();
      n.type = 'peaking'; n.frequency.value = 1000; n.Q.value = 20; n.gain.value = 0;
      return n;
    });
    // 音色
    const bq = (type, f, q) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q) n.Q.value = q; return n; };
    const warm = bq('lowshelf', 250), mid = bq('peaking', 800, 1), presence = bq('peaking', 3000, 1);
    const treble = bq('highshelf', 6000), lpf = bq('lowpass', 9000, 0.7);
    const lowLat = !!adv.lowLat;
    let comp;
    if (lowLat) {
      await ctx.audioWorklet.addModule('dyn-worklet.js');
      comp = new AudioWorkletNode(ctx, 'kk-comp');
      comp.threshold = comp.parameters.get('threshold'); comp.ratio = comp.parameters.get('ratio');
    } else {
      comp = ctx.createDynamicsCompressor();
      comp.knee.value = 10; comp.attack.value = 0.005; comp.release.value = 0.15;
    }
    const makeup = ctx.createGain();
    const voice = ctx.createGain();
    // エコー：ホールの響き（リバーブ）＋カラオケのやまびこ（ディレイ）
    const wet = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.buffer = makeReverbIR(ctx, adv.rLen);
    const revWet = ctx.createGain();
    const delay = ctx.createDelay(1.0);
    const fb = ctx.createGain();
    const fbTone = bq('lowpass', 4500, 0.7);
    const delWet = ctx.createGain();
    // 出口：スピーカーは低音カット、最後に割れ防止のリミッター
    const out = ctx.createGain();
    let limiter;
    if (lowLat) limiter = new AudioWorkletNode(ctx, 'kk-limit');
    else {
      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2; limiter.knee.value = 0; limiter.ratio.value = 20;
      limiter.attack.value = 0.002; limiter.release.value = 0.1;
    }

    // 入口：自動音量合わせ → AIノイズ除去
    const trim = ctx.createGain();
    trim.gain.value = Math.pow(10, st.trimDb / 20);
    const raw = ctx.createAnalyser(); raw.fftSize = 2048;
    src.connect(raw);
    let node = src.connect(trim);
    if (adv.nsMode === 'ai' && !lowLat) {
      try {
        if (!rnnoiseWasm) rnnoiseWasm = await window.kk.rnnoiseWasm();
        await ctx.audioWorklet.addModule('vendor/rnnoise/workletProcessor.js');
        const rn = new AudioWorkletNode(ctx, '@sapphi-red/web-noise-suppressor/rnnoise',
          { processorOptions: { maxChannels: 1, wasmBinary: rnnoiseWasm } });
        node = node.connect(rn);
        this.nsActive = 'ai';
      } catch (e) { console.warn('rnnoise', e); this.nsActive = 'off'; }
    } else this.nsActive = lowLat && adv.nsMode === 'ai' ? 'off' : adv.nsMode;
    node = node.connect(hpf);
    for (const n of notches) node = node.connect(n);
    if (fshift) node = node.connect(fshift);
    node.connect(duck).connect(gate).connect(warm).connect(mid).connect(presence).connect(treble).connect(lpf)
      .connect(comp).connect(makeup).connect(voice);
    voice.connect(out);
    voice.connect(wet);
    wet.connect(conv).connect(revWet).connect(out);
    wet.connect(delay);
    delay.connect(fbTone).connect(fb).connect(delay);
    delay.connect(delWet).connect(out);
    out.connect(limiter).connect(ctx.destination);
    const send = ctx.createMediaStreamDestination();
    limiter.connect(send);
    if (!isSpeaker) {
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      hpf.connect(an);
      this.meter = an;
      const howl = ctx.createAnalyser();
      howl.fftSize = 4096; howl.smoothingTimeConstant = 0;
      notches[notches.length - 1].connect(howl);
      this.howl = { an: howl, buf: new Float32Array(howl.frequencyBinCount) };
      // キーンの記録はマイクと出口の組み合わせごとに覚えておく
      const key = 'afs:' + [this.micLabel, this.outLabel].join('|');
      if (!this.afs || this.afsKey !== key || this.afs.binHz !== ctx.sampleRate / howl.fftSize) {
        this.afs = new FeedbackSuppressor(ctx.sampleRate, howl.fftSize);
        this.afs.load(store.get(key, []));
        this.afsKey = key;
      }
    }
    if (ctx.state !== 'running') ctx.resume();
    if (this.afs) this.afs.slots.forEach((sl, i) => { if (sl) { notches[i].frequency.value = sl.hz; notches[i].gain.value = sl.depth; } });
    this.trimNode = trim; this.rawAn = raw;
    return { ctx, lowLat, gate, duck, voice, wet, out, isSpeaker, notches, trim, hpf, warm, mid, presence, treble, lpf, comp, makeup,
      conv, revWet, delay, fb, delWet, send, rLen: adv.rLen };
  },

  // PC の中の遅れの目安（ミリ秒）。マイクの取り込み＋アプリの処理＋出力の準備。テレビ側の遅れは入らない
  latencyMs() {
    const c = this.chains[0];
    if (!c) return null;
    const track = this.stream && this.stream.getAudioTracks()[0];
    const inL = track && track.getSettings ? track.getSettings().latency : 0;
    const outL = c.ctx.outputLatency || 0.015;
    const proc = (this.nsActive === 'ai' ? 0.0133 : this.nsActive === 'chrome' ? 0.01 : 0) + (c.lowLat ? 0 : 0.012);
    const sec = (inL || 0.02) + (c.ctx.baseLatency || 0) + outL + proc;
    return Math.max(5, Math.round(sec * 1000 / 5) * 5);
  },

  apply() {
    for (const c of this.chains) {
      const t = c.ctx.currentTime;
      c.voice.gain.setTargetAtTime(levelGain(st.voice, 6), t, 0.03);
      const set = (p, v) => p.setTargetAtTime(v, t, 0.03);
      set(c.hpf.frequency, adv.hpf); set(c.lpf.frequency, adv.lpf);
      set(c.warm.gain, adv.warm); set(c.mid.gain, adv.mid); set(c.presence.gain, adv.presence); set(c.treble.gain, adv.treble);
      set(c.comp.threshold, adv.cThr); set(c.comp.ratio, adv.cRatio);
      set(c.makeup.gain, Math.pow(10, adv.cGain / 20));
      const echoAmt = [0, 0.33, 0.66, 1][Number(adv.echoLv) || 0] * adv.eMax;
      set(c.wet.gain, echoAmt);
      set(c.revWet.gain, 0.6 * (1 - adv.eMix));
      set(c.delWet.gain, 0.45 * adv.eMix);
      set(c.delay.delayTime, adv.eTime / 1000);
      set(c.fb.gain, adv.eFb);
      if (c.rLen !== adv.rLen) { c.conv.buffer = makeReverbIR(c.ctx, adv.rLen); c.rLen = adv.rLen; }
      set(c.out.gain, 1);
      c.gate.port.postMessage({ strength: Number(st.noise) });
    }
    if (this.speaker) {
      this.speaker.gain.gain.setTargetAtTime(levelGain(st.spk, 6) * Math.pow(10, adv.spBoost / 20), this.speaker.ctx.currentTime, 0.03);
    }
  },

  stop() {
    for (const c of this.chains) { try { c.ctx.close(); } catch (e) { } }
    this.chains = [];
    if (this.speaker) { try { this.speaker.ctx.close(); } catch (e) { } this.speaker = null; }
    this.meter = null;
    this.howl = null;
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
  },
};

// ---------------------------------------------------------------- ハウリング
function saveAfs() { if (Voice.afs && Voice.afsKey) store.set(Voice.afsKey, Voice.afs.saved()); }

// 0.05秒ごとにスペクトルを見て、キーンの芽を摘む
let howlCooldown = 0;
function checkHowl() {
  const h = Voice.howl, afs = Voice.afs;
  if (!h || !afs || !adv.afs) return;
  h.an.getFloatFrequencyData(h.buf);
  const before = JSON.stringify(afs.saved());
  for (const a of afs.update(h.buf, performance.now())) {
    if (a.type === 'notch') {
      for (const c of Voice.chains) {
        const n = c.notches[a.slot], t = c.ctx.currentTime;
        n.frequency.setValueAtTime(a.hz, t);
        n.gain.setTargetAtTime(a.depth, t, 0.01);
      }
    } else if (a.type === 'duck') duckVoice(a.db);
    else if (a.type === 'alarm') onHowl();
  }
  if (JSON.stringify(afs.saved()) !== before) saveAfs();
}
setInterval(checkHowl, 50);

// フィードバック・リミッター：すぐ下げて、1〜2秒かけて元に戻す（何度も来たら深くなる）
function duckVoice(db) {
  for (const c of Voice.chains) {
    const g = c.duck.gain, t = c.ctx.currentTime;
    const to = Math.max(0.18, g.value * Math.pow(10, db / 20));
    g.cancelScheduledValues(t);
    g.setTargetAtTime(to, t, 0.01);
    g.setTargetAtTime(1, t + 0.6, 0.8);
  }
}

// 削っても何度もキーンが出るとき＝置き方の問題。音量を下げて、勇さんに直し方を見せる
// 何度もキーンが出たとき：前は警告画面を出して音量を下げていたが、誤検知で歌が止まるのでやめた。
// キーンの高さを削る・一瞬下げる自動の対策（checkHowl）はそのまま続ける
function onHowl() {
  console.warn('kk howl: repeated feedback (no dialog)');
}

function showHowl(did) {
  $('howlDid').textContent = did;
  const tips = current.sp ? [
    'マイクをスピーカーに向けない',
    'スピーカーをマイクの後ろに置くか、はなす',
    'スピーカーの音量を下げる（本体のつまみでもOK）',
    'マイクを口に近づけて歌う',
  ] : [
    'ヘッドホンの音量を下げる（音もれがマイクに入っています）',
    'マイクをヘッドホンやパソコンのスピーカーからはなす',
    'マイクを口に近づけて歌う',
  ];
  const ul = $('howlTips');
  ul.replaceChildren(...tips.map(t => { const li = document.createElement('li'); li.textContent = t; return li; }));
  $('howlStopSp').classList.toggle('hidden', !current.sp);
  $('howl').classList.remove('hidden');
}
$('howlClose').addEventListener('click', () => $('howl').classList.add('hidden'));
$('howlStopSp').addEventListener('click', () => {
  st.override = { ...st.override, sp: '__none__' };
  store.set('override', st.override);
  $('howl').classList.add('hidden');
  setupDevices('manual');
  toast('スピーカーを止めました（設定の「スピーカー」で元に戻せます）', 5000);
});

// マイクのメーター
const meterBuf = new Float32Array(1024);
const micLeds = [];
for (let i = 0; i < 20; i++) { const e = document.createElement('i'); $('micLed').append(e); micLeds.push(e); }
let micLit = -1, micPeak = 0;
(function meterLoop() {
  let n = 0;
  if (Voice.meter) {
    Voice.meter.getFloatTimeDomainData(meterBuf);
    let s = 0;
    for (let i = 0; i < meterBuf.length; i++) s += meterBuf[i] * meterBuf[i];
    const db = 20 * Math.log10(Math.sqrt(s / meterBuf.length) + 1e-9);
    n = Math.max(0, Math.min(20, Math.round((db + 40) / 40 * 20)));   // -40〜0dB を20コマに
  }
  micPeak = n >= micPeak ? n : Math.max(n, micPeak - 0.5);          // 下がるときはゆっくり
  const lit = Math.round(micPeak);
  if (lit !== micLit) {
    micLit = lit;
    micLeds.forEach((e, i) => {
      const c = i < lit ? (i >= 17 ? '#ff3a1a' : i >= 13 ? '#ffb000' : '#3cff3c') : '';
      e.style.background = c; e.style.boxShadow = c ? '0 0 4px ' + c : '';
    });
  }
  requestAnimationFrame(meterLoop);
})();

// ---------------------------------------------------------------- 機器の自動選択
let current = { mic: null, hp: null, sp: null, hpIsDefault: true };
let deviceList = [];
const sameDev = (a, b) => (a ? a.deviceId : null) === (b ? b.deviceId : null);
const shortName = (d) => (d ? KKDevices.strip(d.label) : 'なし');

function showUsbWarning(on) { $('usbWarn').classList.toggle('hidden', !on); }

async function setupDevices(reason) {
  try {
    if (!deviceList.length) {
      // ラベルを読むために一度だけ許可をとる
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach(t => t.stop());
    }
    deviceList = await navigator.mediaDevices.enumerateDevices();
    const next = KKDevices.pick(deviceList, st.override);
    const changed = !sameDev(next.mic, current.mic) || !sameDev(next.hp, current.hp) ||
      !sameDev(next.sp, current.sp) || !Voice.stream;
    current = next;
    // USBマイクがつながっていないときは、声を止めて警告を出す（つながると自動で消える）
    showUsbWarning(!next.mic);
    if (!next.mic) { Voice.stop(); return; }
    if (changed) {
      await Voice.start(next.mic, next.hp, next.sp);
      if (next.spSameAsHp) toast('スピーカー（声だけ）がヘッドホンと同じ出口なので、スピーカー側は使いません', 6000);
      else if (next.hpWireless) toast('ワイヤレス（Bluetooth）の機器だと、声が遅れて聞こえます。有線のヘッドホンかスピーカーがおすすめです', 9000);
      else if (reason === 'change') toast('🎤 ' + shortName(next.mic) + ' を使います');
    }
    sendToYT();
  } catch (e) {
    console.error(e);
    if (e && e.name === 'NotFoundError') { showUsbWarning(true); Voice.stop(); }   // マイクが1つも見つからない
    else toast('マイク・ヘッドホンを確かめてください', 5000);
  }
}

let devTimer = null;
navigator.mediaDevices.addEventListener('devicechange', () => {
  clearTimeout(devTimer);
  devTimer = setTimeout(() => setupDevices('change'), 1000);
});

// ---------------------------------------------------------------- YouTube
let ytReady = false;
let ytPlaying = false;
let lastSkipTry = 0;
function isPlayingNow() { return ytPlaying; }   // 自動更新が歌の途中で入れ替えないように（main.js から見る）
let currentVideo = null;
let lastResults = null;
let cssKey = null;
let ytCSS = '';

function ytCall(code) {
  if (!ytReady) return Promise.resolve(null);
  return yt.executeJavaScript(`window.__kk ? (${code}) : null`).catch(() => null);
}
function sendToYT() {
  ytCall(`__kk.setVolume(${levelGain(st.music, 8)})`);
  ytCall(`__kk.setSemi(${st.key})`);
  ytCall(`__kk.setOptions(${JSON.stringify({ norm: !!adv.musicNorm, adSkip: !!adv.adSkip })})`);
  const sink = current.hp && !current.hpIsDefault ? KKDevices.strip(current.hp.label) : '';
  ytCall(`__kk.setSink(${JSON.stringify(sink)})`);
  const spLabel = adv.spMode === 'mix' && current.sp ? KKDevices.strip(current.sp.label) : '';
  const spGain = levelGain(st.spk, 6) * Math.pow(10, adv.spMusic / 20);
  ytCall(`__kk.setSpeakerMusic(${JSON.stringify(spLabel)}, ${spGain})`);
}
const videoIdOf = (url) => { try { return new URL(url).searchParams.get('v'); } catch (e) { return null; } };
const isWatch = (url) => /youtube\.com\/watch/.test(url || '');

async function updateCSS(url) {
  try {
    if (isWatch(url) && !cssKey) cssKey = await yt.insertCSS(ytCSS);
    else if (!isWatch(url) && cssKey) { await yt.removeInsertedCSS(cssKey); cssKey = null; }
  } catch (e) { cssKey = null; }
}

function onVideoChanged(url) {
  const v = videoIdOf(url);
  if (v && v !== currentVideo) {
    currentVideo = v;
    setKey(0, true);      // 曲が変わったらキーは原曲に戻す
    const it = lastResults && lastResults.items.find(x => x.id === v);
    setVfd(it ? it.title : '', it ? it.channel : '');
  }
}
function setVfd(title, sub) {
  vfdText($('vfdTitle'), title || '―');
  vfdText($('vfdSub'), sub || '');
  vfdFor = title ? currentVideo : null;
}
// 入りきらないときだけ流す。速さは文字の長さによらず一定（1秒あたり約3文字ぶん。読みやすい速さ）
function vfdText(el, text) {
  el.dataset.text = text;
  el.classList.remove('scroll');
  el.textContent = text;
  requestAnimationFrame(() => {
    if (el.dataset.text !== text || el.scrollWidth <= el.clientWidth + 1) return;
    const run = document.createElement('span'); run.className = 'vfd-run';
    for (let i = 0; i < 2; i++) { const s = document.createElement('span'); s.textContent = text; run.append(s); }
    el.textContent = ''; el.append(run); el.classList.add('scroll');
    const px = run.scrollWidth / 2, em = parseFloat(getComputedStyle(el).fontSize) || 16;
    run.style.setProperty('--dur', Math.max(6, px / (em * 3)) + 's');
  });
}
// 窓の大きさが変わったら、流すかどうかを決め直す
window.addEventListener('resize', () => { for (const id of ['vfdTitle', 'vfdSub']) { const el = $(id); if (el.dataset.text != null) vfdText(el, el.dataset.text); } });
let vfdFor = null;

yt.addEventListener('dom-ready', async () => {
  const url = yt.getURL();
  if (!/youtube\.com/.test(url)) { ytReady = false; return; }
  ytReady = true;
  cssKey = null;
  await updateCSS(url);
  try { await yt.executeJavaScript(await window.kk.injectCode()); } catch (e) { console.error('inject', e); }
  onVideoChanged(url);
  sendToYT();
});
yt.addEventListener('did-navigate-in-page', (e) => {
  if (!e.isMainFrame) return;
  updateCSS(e.url);
  onVideoChanged(e.url);
});
yt.addEventListener('did-fail-load', (e) => {
  if (!e.isMainFrame || e.errorCode === -3) return;   // -3 は途中で別ページへ移っただけ
  stopVideoLoading();
  toast('読み込めませんでした。インターネットの接続を確かめて、もう一度えらんでください', 6000);
});
yt.addEventListener('console-message', (e) => {
  // 曲の終わりは YouTube のおすすめ画面をそのまま見せて、次の曲をそこから選んでもらう
  if (e.message === '__KK__ended') console.log('kk: ended');
});

// 再生ボタンの表示を合わせる
setInterval(async () => {
  if (!ytReady || !isWatch(yt.getURL())) return;
  const s = await ytCall('__kk.state()');
  if (!s) return;
  ytPlaying = !!s.playing;
  // 広告の「スキップ」が出ていたら、本物のクリックで押す（2秒に1回まで）
  if (Date.now() - lastSkipTry > 2000) {
    const r = await ytCall('__kk.skipRect && __kk.skipRect()');
    if (r) { lastSkipTry = Date.now(); window.kk.ytClick(yt.getWebContentsId(), r.x, r.y); }
  }
  if (videoLoadingSince) {
    const shown = s.ready && (s.theater || Date.now() - videoLoadingSince > 4000);
    if (shown || Date.now() - videoLoadingSince > 30000) stopVideoLoading();
  }
  // 表示管：プレーヤーが今流している曲の名前に合わせる（おすすめから選んだ曲も）
  if (s.vid && s.vid === currentVideo && s.title && $('vfdTitle').dataset.text !== s.title) setVfd(s.title, s.author);
}, 700);

// ---------------------------------------------------------------- 検索と結果
function show(id, on) { $(id).classList.toggle('hidden', !on); }
function showLoading(text) {
  if (text) { $('loadingText').textContent = text; show('loading', true); }
  else show('loading', false);
}

// 動画の読み込み中は「読み込んでいます」を出し、映り始めたら消す
let videoLoadingSince = 0;
function startVideoLoading() { videoLoadingSince = Date.now(); showLoading('曲を読み込んでいます…'); }
function stopVideoLoading() { if (videoLoadingSince) { videoLoadingSince = 0; showLoading(null); } }

function renderResults(query, items) {
  $('resultsTitle').textContent = `「${query}」の結果　歌いたい動画をえらんでください`;
  const grid = $('grid');
  grid.replaceChildren();
  if (!items.length) {
    const p = document.createElement('div');
    p.className = 'empty';
    p.textContent = '見つかりませんでした。曲名を変えてもう一度さがしてください。';
    grid.append(p);
  }
  for (const it of items) {
    const card = document.createElement('div');
    card.className = 'card';
    const th = document.createElement('div');
    th.className = 'thumb';
    const img = document.createElement('img');
    img.src = it.thumb; img.loading = 'lazy'; img.alt = '';
    const len = document.createElement('span');
    len.className = 'len'; len.textContent = it.length;
    th.append(img, len);
    const t = document.createElement('div');
    t.className = 't'; t.textContent = it.title;
    const c = document.createElement('div');
    c.className = 'c'; c.textContent = it.channel;
    card.append(th, t, c);
    card.addEventListener('click', () => playVideo(it.id));
    grid.append(card);
  }
  grid.scrollTop = 0;
}

// 曲さがしの画面（テレビの中）を開く
// ---------------------------------------------------------------- YouTube ログイン（ケント用）
let ytLoggedIn = false;
async function refreshLogin() { try { ytLoggedIn = await window.kk.ytLoginState(); } catch (e) { } }
refreshLogin();
let loggingIn = false;
function openYtLogin() {
  $('advanced').close();
  show('finder', false); show('ended', false); stopVideoLoading();
  loggingIn = true;
  toast('ログインが終わると、自動でカラオケの画面に戻ります', 6000);
  yt.loadURL('https://accounts.google.com/ServiceLogin?service=youtube&hl=ja&continue=' +
    encodeURIComponent('https://www.youtube.com/signin?action_handle_signin=true&app=desktop&hl=ja&next=%2F'));
}
// ログインのページから YouTube に戻ってきたら、ログインできたか確かめて検索画面へ
yt.addEventListener('did-navigate', async (e) => {
  if (!loggingIn || !/^https:\/\/www\.youtube\.com\//.test(e.url)) return;
  loggingIn = false;
  await refreshLogin();
  toast(ytLoggedIn ? 'YouTube にログインしました' : 'ログインできませんでした', 6000);
  showResults();
});

function showResults() {
  stopVideoLoading();
  show('ended', false);
  ytCall('(document.querySelector("video") && document.querySelector("video").pause(), 1)');
  show('finder', true);
  show('results', !!lastResults);
  show('welcome', !lastResults);
  $('closeResults').classList.toggle('hidden', !isWatch(yt.getURL()));
  $('q').focus(); $('q').select();
}

function playVideo(id) {
  show('finder', false);
  show('ended', false);
  setKey(0, true);
  startVideoLoading();
  yt.loadURL('https://www.youtube.com/watch?v=' + id);
}

async function search(raw) {
  const q0 = raw.trim();
  if (!q0) { $('q').focus(); toast('曲名を入れてください'); return; }
  // ふだんは足さない（本人の歌に合わせて歌いたいので）。設定で入れると、「カラオケ」を足して探す
  const q = st.addKaraoke && !/カラオケ|karaoke/i.test(q0) ? q0 + ' カラオケ' : q0;
  show('welcome', false);
  show('results', false);
  showLoading('さがしています…');
  try {
    const items = await window.kk.search(q);
    lastResults = { q: q0, items };
    renderResults(q0, items);
    show('finder', true);
    show('results', true);
    $('closeResults').classList.toggle('hidden', !isWatch(yt.getURL()));
  } catch (e) {
    console.error(e);
    // 予備：YouTubeの検索画面をそのまま出す
    show('finder', false);
    yt.loadURL('https://www.youtube.com/results?search_query=' + encodeURIComponent(q));
    toast('YouTubeの画面から動画をえらんでください', 5000);
  } finally {
    if (!videoLoadingSince) showLoading(null);
  }
}

$('searchForm').addEventListener('submit', (e) => { e.preventDefault(); search($('q').value); });
$('closeResults').addEventListener('click', () => {
  show('finder', false);
  ytCall('(document.querySelector("video") && document.querySelector("video").play(), 1)');
});
$('backBtn').addEventListener('click', showResults);
$('endBack').addEventListener('click', showResults);
$('againBtn').addEventListener('click', () => { show('ended', false); ytCall('__kk.restart()'); osd('もう一回'); });

// ---------------------------------------------------------------- 操作パネル
// 画面の右上に緑の文字を数秒だけ出す（昔のテレビの表示）
function osd(text) {
  const el = $('osd');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(osd.timer);
  osd.timer = setTimeout(() => el.classList.add('hidden'), 2200);
}

// キーの表示：7セグ＋ランプ
const SEG = { a: [8, 2, 34, 7], b: [42, 8, 7, 33], c: [42, 45, 7, 33], d: [8, 77, 34, 7], e: [1, 45, 7, 33], f: [1, 8, 7, 33], g: [8, 39.5, 34, 7] };
const DIGIT = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc'];
const SEG_ON = '#ff3d1f', SEG_OFF = '#3a0f0a';
function drawKey() {
  const k = st.key, D = DIGIT[Math.abs(k)];
  const sign = `<svg viewBox="0 0 30 86"><rect x="2" y="39.5" width="26" height="7" rx="3" fill="${k ? SEG_ON : SEG_OFF}"/>` +
    `<rect x="11.5" y="30" width="7" height="26" rx="3" fill="${k > 0 ? SEG_ON : SEG_OFF}"/></svg>`;
  const digit = '<svg viewBox="0 0 50 86">' + Object.entries(SEG).map(([n, [x, y, w, h]]) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${D.includes(n) ? SEG_ON : SEG_OFF}"/>`).join('') + '</svg>';
  $('keySeg').innerHTML = sign + digit;
  const dots = $('keyDots');
  if (!dots.children.length) for (let i = -7; i <= 7; i++) { const e = document.createElement('i'); if (!i) e.className = 'z'; dots.append(e); }
  [...dots.children].forEach((e, i) => e.classList.toggle('on', i - 7 === k));
}
function setKey(n, quiet) {
  st.key = Math.max(-7, Math.min(7, n));
  drawKey();
  ytCall(`__kk.setSemi(${st.key})`);
  if (!quiet) osd(st.key === 0 ? 'キー 原曲' : 'キー ' + (st.key > 0 ? '♯' : '♭') + Math.abs(st.key));
}
$('keyDown').addEventListener('click', () => setKey(st.key - 1));
$('keyUp').addEventListener('click', () => setKey(st.key + 1));
$('keyReset').addEventListener('click', () => setKey(0));

// 音量のつまみ（表示だけ。−／＋で回る）
function knobSVG(v) {
  const rad = (d) => (d - 90) * Math.PI / 180;
  let t = '';
  for (let i = 0; i <= 10; i++) {
    const a = rad(-135 + i * 27), r2 = i % 5 === 0 ? 44 : 41;
    t += `<line x1="${46 + 36 * Math.cos(a)}" y1="${46 + 36 * Math.sin(a)}" x2="${46 + r2 * Math.cos(a)}" y2="${46 + r2 * Math.sin(a)}" stroke="#d8d4c8" stroke-width="2"/>`;
  }
  const a = rad(-135 + v * 27);
  return `<svg viewBox="0 0 92 120">${t}<circle cx="46" cy="46" r="32" fill="#0a0a0a"/><circle cx="46" cy="46" r="29" fill="#b9b9b9"/>` +
    `<circle cx="46" cy="46" r="24" fill="#d6d6d6"/><line x1="46" y1="46" x2="${46 + 20 * Math.cos(a)}" y2="${46 + 20 * Math.sin(a)}" stroke="#1a1a1a" stroke-width="3.5" stroke-linecap="round"/>` +
    `<text x="46" y="118" text-anchor="middle" font-size="34" font-family="Arial Narrow,Arial" font-weight="700" fill="#f0ede3">${v}</text></svg>`;   // 数字は「声」「曲」と同じくらいの大きさ
}
function drawKnobs() {
  $('voiceKnob').innerHTML = knobSVG(st.voice);
  $('musicKnob').innerHTML = knobSVG(st.music);
}
document.querySelectorAll('button.pm').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.key;
  st[k] = Math.max(0, Math.min(10, st[k] + Number(b.dataset.d)));
  store.set(k, st[k]);
  drawKnobs();
  osd((k === 'voice' ? 'こえ ' : 'きょく ') + st[k]);
  if (k === 'voice') Voice.apply();
  else ytCall(`__kk.setVolume(${levelGain(st.music, 8)})`);
}));

// ---------------------------------------------------------------- 設定画面
function fillSelect(sel, kind, value, allowNone, only) {
  sel.replaceChildren();
  const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); };
  add('', '自動');
  if (allowNone) add('__none__', '使わない');
  const seen = new Set();
  for (const d of deviceList) {
    if (d.kind !== kind || d.deviceId === 'default' || d.deviceId === 'communications') continue;
    if (only && !only(d)) continue;
    const l = KKDevices.strip(d.label);
    if (seen.has(l)) continue;
    seen.add(l); add(l, l);
  }
  sel.value = value || '';
}
$('gear').addEventListener('click', () => {
  fillSelect($('selMic'), 'audioinput', st.override.mic, false, d => KKDevices.isUsbMic(d, deviceList));
  fillSelect($('selHp'), 'audiooutput', st.override.hp);
  fillSelect($('selSp'), 'audiooutput', st.override.sp, true);
  $('spkLevel').value = st.spk;
  document.querySelectorAll('input[name=noise]').forEach(r => { r.checked = Number(r.value) === Number(st.noise); });
  $('addKaraoke').checked = !!st.addKaraoke;
  showLatency();
  $('settings').showModal();
});
function showLatency() {
  const ms = Voice.latencyMs();
  $('latencyNote').textContent = ms ? `PCの中の遅れ：約 ${ms} ミリ秒（目安。テレビやスピーカー側の遅れは入りません）` : '';
}
function onOverride() {
  st.override = { mic: $('selMic').value || null, hp: $('selHp').value || null, sp: $('selSp').value || null };
  store.set('override', st.override);
  setupDevices('manual');
}
['selMic', 'selHp', 'selSp'].forEach(id => $(id).addEventListener('change', onOverride));
$('spkLevel').addEventListener('input', () => { st.spk = Number($('spkLevel').value); store.set('spk', st.spk); Voice.apply(); sendToYT(); });
document.querySelectorAll('input[name=noise]').forEach(r => r.addEventListener('change', () => {
  st.noise = Number(r.value); store.set('noise', st.noise); Voice.apply();
}));
$('addKaraoke').addEventListener('change', () => { st.addKaraoke = $('addKaraoke').checked; store.set('addKaraoke', st.addKaraoke); });
$('settingsClose').addEventListener('click', () => $('settings').close());

// ---------------------------------------------------------------- 開始
(async () => {
  drawKnobs();
  setKey(0, true);
  ytCSS = await window.kk.ytCSS();
  await setupDevices('start');
  $('q').focus();
})();

// 調べる用：Ctrl+Shift+I か F12 で YouTube 側の開発者ツールを開く
window.addEventListener('keydown', (e) => {
  if (e.key === 'F12' || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'i')) yt.openDevTools();
});

// ---------------------------------------------------------------- 詳細設定の画面
function buildAdvanced() {
  const box = $('advBody');
  box.replaceChildren();
  for (const a of ADV) {
    if (a.sec) { const h = document.createElement('h3'); h.textContent = a.sec; box.append(h); continue; }
    const row = document.createElement('label');
    row.className = 'adv-row';
    const name = document.createElement('span'); name.textContent = a.label;
    const val = document.createElement('b');
    let input;
    if (a.type === 'action') {
      input = document.createElement('button'); input.type = 'button'; input.textContent = a.button;
      const showInfo = () => { val.textContent = a.info ? a.info() : ''; };
      showInfo();
      input.addEventListener('click', (e) => { e.preventDefault(); a.run(); showInfo(); });
      const top = document.createElement('div'); top.className = 'adv-top'; top.append(name, val);
      row.append(top, input); box.append(row);
      continue;
    } else if (a.type === 'bool') {
      input = document.createElement('input'); input.type = 'checkbox'; input.checked = !!adv[a.k];
      row.classList.add('adv-bool');
    } else if (a.type === 'select') {
      input = document.createElement('select');
      for (const [v, t] of a.options) { const o = document.createElement('option'); o.value = v; o.textContent = t; input.append(o); }
      input.value = adv[a.k];
    } else {
      input = document.createElement('input'); input.type = 'range';
      Object.assign(input, { min: a.min, max: a.max, step: a.step }); input.value = adv[a.k];
    }
    const show = () => { if (!a.type) val.textContent = adv[a.k] + (a.unit || ''); };
    show();
    input.addEventListener(a.type ? 'change' : 'input', () => {
      adv[a.k] = a.type === 'bool' ? input.checked : a.type === 'select' ? input.value : Number(input.value);
      store.set('adv', adv);
      show();
      if (a.music) sendToYT();
      else if (a.restart) restartVoice(); else Voice.apply();
    });
    const top = document.createElement('div'); top.className = 'adv-top'; top.append(name, val);
    row.append(top, input);
    box.append(row);
  }
}
let restartTimer = null;
function restartVoice() {
  clearTimeout(restartTimer);
  restartTimer = setTimeout(async () => {
    try { await Voice.start(current.mic, current.hp, current.sp); } catch (e) { console.error(e); toast('マイクをつなぎ直せませんでした'); }
  }, 300);
}
$('advOpen').addEventListener('click', () => { $('settings').close(); buildAdvanced(); $('advanced').showModal(); });
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') { buildAdvanced(); $('advanced').showModal(); }
});
$('advClose').addEventListener('click', () => $('advanced').close());
$('advReset').addEventListener('click', () => {
  for (const a of ADV) if (a.k) adv[a.k] = a.def;
  store.set('adv', adv); buildAdvanced(); restartVoice();
  toast('詳細設定を最初の状態に戻しました');
});

// ---------------------------------------------------------------- マイクの入りを自動で合わせる
// 歌っているときのピークが -6dBFS 前後になるよう、入口のゲインをゆっくり動かす（-12〜+18dB）
const trimState = { peaks: [], clip: 0, lastClip: 0 };
setInterval(() => {
  const an = Voice.rawAn, node = Voice.trimNode;
  if (!an || !node) return;
  const b = new Float32Array(an.fftSize);
  an.getFloatTimeDomainData(b);
  let pk = 0;
  for (const x of b) { const a = Math.abs(x); if (a > pk) pk = a; }
  if (pk > 0.98) { trimState.clip++; trimState.lastClip = Date.now(); }
  if (!adv.autoTrim) return;
  if (pk < 0.01) return;                               // 黙っているときは見ない
  trimState.peaks.push(pk);
  if (trimState.peaks.length < 30) return;             // 約3秒ぶん歌ったら判断
  const sorted = trimState.peaks.slice().sort((a, b) => a - b);
  const p90 = sorted[Math.floor(sorted.length * 0.9)];
  trimState.peaks = [];
  const g = Math.pow(10, st.trimDb / 20);
  const now = 20 * Math.log10(p90 * g);                // 調整後のピーク
  let next = st.trimDb;
  if (now > -3) next -= Math.min(3, now + 6);
  else if (now < -14) next += Math.min(2, -10 - now);
  next = Math.max(-12, Math.min(18, Math.round(next * 2) / 2));
  if (next !== st.trimDb) {
    st.trimDb = next; store.set('trimDb', next);
    node.gain.setTargetAtTime(Math.pow(10, next / 20), node.context.currentTime, 0.5);
  }
}, 100);

// 詳細設定に今の状態を表示
setInterval(() => {
  const el = $('advStatus');
  if (!el || !$('advanced').open) return;
  const clip = Date.now() - trimState.lastClip < 10000;
  const ns = { ai: 'AI（RNNoise）', chrome: 'Chrome標準', off: 'なし' }[Voice.nsActive] || '-';
  el.textContent = `入口の自動調整：${st.trimDb > 0 ? '+' : ''}${st.trimDb}dB　ノイズ除去：${ns}` +
    (clip ? '　⚠ マイクの音が割れています → Windowsのマイク音量を下げてください' : '');
  el.classList.toggle('warn', clip);
}, 500);

// ---------------------------------------------------------------- 設定の書き出し・読み込み
$('advExport').addEventListener('click', async () => {
  const ok = await window.kk.advExport(JSON.stringify({ app: 'kantan-karaoke', adv, voice: st.voice, music: st.music, echo: st.echo, noise: st.noise, spk: st.spk }, null, 2));
  if (ok) toast('設定を書き出しました');
});
$('advImport').addEventListener('click', async () => {
  const text = await window.kk.advImport();
  if (!text) return;
  try {
    const d = JSON.parse(text);
    if (!d || d.app !== 'kantan-karaoke') throw new Error('format');
    for (const a of ADV) if (a.k && d.adv && a.k in d.adv) adv[a.k] = d.adv[a.k];
    store.set('adv', adv);
    for (const k of ['voice', 'music', 'echo', 'noise', 'spk']) if (k in d) { st[k] = d[k]; store.set(k, d[k]); }
    buildAdvanced(); drawKnobs(); restartVoice(); sendToYT();
    toast('設定を読み込みました');
  } catch (e) { toast('このファイルは読み込めませんでした'); }
});

// ---------------------------------------------------------------- 自動アップデートのお知らせ
window.kk.onUpdate((msg) => toast(msg, 8000));
// 詳細設定の見出しに今の版を出す（ケント用）
window.kk.version().then((v) => { $('appVersion').textContent = 'v' + v; }).catch(() => { });
