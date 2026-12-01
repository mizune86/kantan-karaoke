// YouTubeのページ内で動く部分（main.jsがSoundTouch・KKPitchCore・WORKLET_SRCと一緒に包んで差し込む）
if (window.__kk) return;
const S = window.__kk = {
  semi: 0, vol: 1, sinkLabel: '', ctx: null, pitch: null, gain: null,
  mode: null, hooked: new WeakSet(), ready: null,
  opts: { norm: true, adSkip: true }, norm: null, adGain: null, an: null, loud: null,
};

function stripLabel(l) {
  return (l || '').replace(/^(既定|規定|Default|通信|Communications)\s*-\s*/i, '').trim();
}

async function applySink() {
  const ctx = S.ctx;
  if (!ctx || typeof ctx.setSinkId !== 'function') return;
  try {
    if (!S.sinkLabel) { await ctx.setSinkId(''); return; }
    const devs = await navigator.mediaDevices.enumerateDevices();
    const d = devs.find(x => x.kind === 'audiooutput' && x.deviceId !== 'default' &&
      x.deviceId !== 'communications' && stripLabel(x.label) === S.sinkLabel);
    await ctx.setSinkId(d ? d.deviceId : '');
  } catch (e) { console.warn('kk sink', e); }
}

function setPitchNode(n) {
  if (!S.pitch) return;
  if (S.mode === 'worklet') S.pitch.port.postMessage({ semi: n });
  else S.pitch.core.setSemitones(n);
}

function ensureCtx() {
  if (S.ready) return S.ready;
  S.ready = (async () => {
    const ctx = new AudioContext({ latencyHint: 'playback' });
    S.ctx = ctx;
    try {
      const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(url);
      S.pitch = new AudioWorkletNode(ctx, 'kk-pitch', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
        channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
      });
      S.mode = 'worklet';
    } catch (e) {
      // ワークレットが使えないときの予備
      const sp = ctx.createScriptProcessor(4096, 2, 2);
      sp.core = new KKPitchCore(ctx.sampleRate);
      sp.onaudioprocess = (ev) => {
        const ib = ev.inputBuffer, ob = ev.outputBuffer;
        const L = ib.getChannelData(0);
        const R = ib.numberOfChannels > 1 ? ib.getChannelData(1) : L;
        sp.core.process(L, R, ob.getChannelData(0), ob.getChannelData(1));
      };
      S.pitch = sp;
      S.mode = 'script';
    }
    S.gain = ctx.createGain();
    S.gain.gain.value = S.vol;
    // 曲ごとの音量差をならす（ゆっくり動くので音楽の強弱は残る）＋広告中は小さく
    S.norm = ctx.createGain();
    S.adGain = ctx.createGain();
    S.an = ctx.createAnalyser(); S.an.fftSize = 4096;
    S.pitch.connect(S.an);
    S.pitch.connect(S.norm).connect(S.adGain).connect(S.gain);
    S.gain.connect(ctx.destination);
    setPitchNode(S.semi);
    await applySink();
    return ctx;
  })();
  return S.ready;
}

async function hook() {
  const v = document.querySelector('video');
  if (!v || S.hooked.has(v)) return;
  S.hooked.add(v);
  const ctx = await ensureCtx();
  const src = ctx.createMediaElementSource(v);
  src.connect(S.pitch);
  const resume = () => { if (ctx.state !== 'running') ctx.resume(); if (S.spk && S.spk.ctx.state !== 'running') S.spk.ctx.resume(); };
  v.addEventListener('play', resume);
  v.addEventListener('playing', resume);
  v.addEventListener('ended', () => {
    // 広告の終わりは無視して、本編の終わりだけ知らせる
    const player = document.querySelector('#movie_player');
    if (player && player.classList.contains('ad-showing')) return;
    console.log('__KK__ended');
  });
  resume();
}

S.setSemi = (n) => { S.semi = n; setPitchNode(n); };
S.setVolume = (g) => { S.vol = g; if (S.gain) S.gain.gain.setTargetAtTime(g, S.ctx.currentTime, 0.03); };
S.setSink = (label) => { S.sinkLabel = label || ''; applySink(); };

// スピーカーにも曲を流す（マイク＋曲モード）。曲の音を2つ目の出口へ分ける
S.spk = null;
let spkQueue = Promise.resolve();
S.setSpeakerMusic = (label, g) => (spkQueue = spkQueue.then(() => setSpeakerMusic(label, g)).catch(() => false));
async function setSpeakerMusic(label, g) {   // 同時に呼ばれても1つずつ順番に（二重に鳴らないように）
  label = label || '';
  if (!label) {
    if (S.spk) { try { S.spk.ctx.close(); } catch (e) { } try { S.gain.disconnect(S.spk.dest); } catch (e) { } S.spk = null; }
    return;
  }
  const ctx = await ensureCtx();
  if (S.spk && S.spk.label !== label) { const old = S.spk; S.spk = null; try { old.ctx.close(); } catch (e) { } try { S.gain.disconnect(old.dest); } catch (e) { } }
  if (!S.spk) {
    const dest = ctx.createMediaStreamDestination();
    S.gain.connect(dest);
    const c2 = new AudioContext({ latencyHint: 'playback' });
    const src = c2.createMediaStreamSource(dest.stream);
    const gain = c2.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(c2.destination);
    S.spk = { ctx: c2, dest, gain, label };
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      const d = devs.find(x => x.kind === 'audiooutput' && x.deviceId !== 'default' &&
        x.deviceId !== 'communications' && stripLabel(x.label) === label);
      if (!d) throw new Error('speaker not found');
      await c2.setSinkId(d.deviceId);
    } catch (e) { console.warn('kk spk', e); try { c2.close(); } catch (e2) { } try { S.gain.disconnect(dest); } catch (e2) { } S.spk = null; return false; }
    if (c2.state !== 'running') c2.resume();
  }
  S.spk.gain.gain.setTargetAtTime(g, S.spk.ctx.currentTime, 0.05);
  return true;
}
S.toggle = () => {
  const v = document.querySelector('video');
  if (!v) return null;
  if (v.paused) v.play(); else v.pause();
  return !v.paused;
};
S.restart = () => {
  const v = document.querySelector('video');
  if (v) { v.currentTime = 0; v.play(); }
};
S.setOptions = (o) => { Object.assign(S.opts, o); if (!S.opts.norm && S.norm) S.norm.gain.setTargetAtTime(1, S.ctx.currentTime, 0.3); };

// 音量ならし：本編の平均的な大きさを -20dBFS 付近にそろえる（-12〜+9dB）
const normBuf = new Float32Array(4096);
let normVideo = null;
setInterval(() => {
  if (!S.an || !S.ctx) return;
  const v = document.querySelector('video');
  const player = document.querySelector('#movie_player');
  const ad = !!(player && player.classList.contains('ad-showing'));
  // 広告：スキップできるようになったら押す。流れている間は音を小さく
  if (S.adGain) S.adGain.gain.setTargetAtTime(ad && S.opts.adSkip ? 0.15 : 1, S.ctx.currentTime, 0.1);
  if (ad && S.opts.adSkip) {
    // ここでの click() は YouTube に無視されることがあるので、押す場所をアプリ側に教えて本物のクリックで押す（S.skipRect）
    const b = skipButton();
    if (b) b.click();
    return;
  }
  if (!S.opts.norm || !v || v.paused) return;
  const id = new URLSearchParams(location.search).get('v');
  if (id !== normVideo) { normVideo = id; S.loud = null; }   // 曲が変わったら測り直し
  S.an.getFloatTimeDomainData(normBuf);
  let sum = 0;
  for (const x of normBuf) sum += x * x;
  const db = 10 * Math.log10(sum / normBuf.length + 1e-12);
  if (db < -55) return;                                     // 無音は無視
  // 最初の数秒は速く、そのあとはゆっくり追う
  S.loud = S.loud == null ? db : S.loud + (db - S.loud) * (v.currentTime < 8 ? 0.15 : 0.02);
  const want = Math.max(-12, Math.min(9, -20 - S.loud));
  S.norm.gain.setTargetAtTime(Math.pow(10, want / 20), S.ctx.currentTime, 1.5);
}, 200);

// 「スキップ」ボタン（YouTube が名前を変えても見つかるよう、いくつかの形で探す）
function skipButton() {
  const list = document.querySelectorAll('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, ' +
    '.ytp-ad-skip-button-container button, [id^="skip-button"] button, .video-ads button[class*="skip"], .ytp-ad-module button[class*="skip"]');
  for (const b of list) {
    const r = b.getBoundingClientRect();
    if (b.offsetParent !== null && r.width > 4 && r.height > 4 && getComputedStyle(b).visibility !== 'hidden' && getComputedStyle(b).opacity !== '0') return b;
  }
  return null;
}
S.skipRect = () => {
  const p = document.querySelector('#movie_player');
  if (!S.opts.adSkip || !p || !p.classList.contains('ad-showing')) return null;
  const b = skipButton();
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
};

S.state = () => {
  const v = document.querySelector('video');
  const f = document.querySelector('ytd-watch-flexy');
  // 今の曲名はプレーヤーから直接とる（ページの題名は切りかえ直後に前の曲のまま残るため）
  let vid = '', title = '', author = '';
  try {
    const p = document.querySelector('#movie_player');
    const d = p && p.getVideoData ? p.getVideoData() : null;
    if (d) { vid = d.video_id || ''; title = d.title || ''; author = d.author || ''; }
  } catch (e) { }
  return { mode: S.mode, hasVideo: !!v, playing: !!(v && !v.paused), t: v ? v.currentTime : 0, d: v ? v.duration : 0,
    ready: !!(v && v.readyState >= 3), theater: !!(f && f.hasAttribute('theater')), vid, title, author };
};

// 曲が終わったら勝手に次へ進まず、YouTube のおすすめ画面で止める（自動再生を切る）
function stopAutoplay() {
  const t = document.querySelector('.ytp-autonav-toggle-button[aria-checked="true"]');
  if (t) t.click();
  const c = document.querySelector('.ytp-autonav-endscreen-upnext-cancel-button');
  if (c && c.offsetParent) c.click();
}

// 動画ページはシアターモード（横いっぱい）にする。cookie が効かないときはボタンを押す
let lastTheaterTry = 0;
function ensureTheater() {
  const f = document.querySelector('ytd-watch-flexy');
  if (!f || !location.pathname.startsWith('/watch')) return;
  if (f.hasAttribute('theater')) return;
  if (Date.now() - lastTheaterTry < 1500) return;
  const b = document.querySelector('.ytp-size-button');
  if (!b) return;
  lastTheaterTry = Date.now();
  b.click();
  setTimeout(() => window.dispatchEvent(new Event('resize')), 300);
}

hook();
ensureTheater();
setInterval(() => { hook(); ensureTheater(); stopAutoplay(); }, 400);
