// 自動ハウリング抑制（業務用のフィードバック・サプレッサーと同じ考え方）
// ・キーンは「細くとがった山」「倍音がない」「同じ高さで続く／大きくなる」。声や曲は倍音があり、高さが動く。
//   この3つ（PNPR・PHPR・IPMP：van Waterschoot & Moonen 2011 の整理）で早めに見つける。
// ・見つけたらその高さだけ細いノッチで削る。最初は浅く（-9dB）、また出たら深く（最大 -30dB）。
// ・くり返し出る高さは「固定」として覚えておき、次に起動したときも最初から削る。
//   1回きりの高さは、しばらく出なければ元に戻す（音色を削りっぱなしにしない）。
// ・すでに大きく鳴っているときは、全体の音量を一瞬だけ下げて止める（フィードバック・リミッター）。
// AnalyserNode の dB スペクトルを 50ms ごとに update() に渡す。
(function (root) {
  const SLOTS = 12;
  class FeedbackSuppressor {
    constructor(sampleRate, fftSize) {
      this.binHz = sampleRate / fftSize;
      this.lo = Math.floor(150 / this.binHz);
      this.hi = Math.min(Math.floor(10000 / this.binHz), fftSize / 2 - 3);
      this.slots = Array(SLOTS).fill(null);   // {hz, depth, hits, last, fixed}
      this.tracks = [];                        // 候補 {bin, start, n, p0, p, moved}
      this.recent = [];                        // 検出した時刻（しつこいハウリングの判定用）
      this.mute = new Map();                   // 削ったばかりの高さはしばらく様子を見る
    }

    // 保存してある「固定」の高さを読み込む
    load(list) {
      (list || []).slice(0, SLOTS).forEach((s, i) => { this.slots[i] = { hz: s.hz, depth: s.depth, hits: 3, last: 0, fixed: true }; });
    }
    saved() { return this.slots.filter(s => s && s.fixed).map(s => ({ hz: Math.round(s.hz * 10) / 10, depth: s.depth })); }
    clear() { this.slots.fill(null); this.tracks = []; this.recent = []; }

    peaks(db) {
      const out = [];
      for (let i = this.lo + 2; i <= this.hi; i++) {
        const v = db[i];
        if (v > -60 && v > db[i - 1] && v >= db[i + 1] && v >= db[i - 2] && v >= db[i + 2]) out.push(i);
      }
      out.sort((a, b) => db[b] - db[a]);
      return out.slice(0, 6);
    }

    // 山の頂点を放物線で補間して、ビンより細かく高さを出す
    exactHz(db, i) {
      const a = db[i - 1], b = db[i], c = db[i + 1];
      const d = a - 2 * b + c;
      const off = d < 0 ? 0.5 * (a - c) / d : 0;
      return (i + Math.max(-0.5, Math.min(0.5, off))) * this.binHz;
    }

    near(db, bin, w = 2) { let m = -Infinity; for (let k = bin - w; k <= bin + w; k++) if (db[k] > m) m = db[k]; return m; }

    // null＝細い山ではない／{harm}＝細い山（harm：倍音があるか）
    classify(db, i, median) {
      const P = db[i];
      if (P - median < 25) return null;                          // 全体から見てとがっていない
      let side = 0, cnt = 0;                                      // PNPR：すぐ横と比べて細いか
      for (const k of [-8, -7, -6, 6, 7, 8]) if (db[i + k] != null) { side += db[i + k]; cnt++; }
      if (P - side / cnt < 18) return null;
      // PHPR：倍音（2倍・3倍・半分・1.5倍）がそれなりにあれば声か楽器。ただし、割れたキーンにも倍音は出る
      let harm = false;
      for (const r of [2, 3, 0.5, 1.5]) {
        const h = Math.round(i * r);
        if (h - 2 < this.lo || h + 2 >= db.length) continue;
        if (this.near(db, h) > P - 22) { harm = true; break; }
      }
      return { harm };
    }

    // 戻り値：やること [{type:'notch', slot, hz, depth} | {type:'duck', db} | {type:'alarm', hz}]
    update(db, now) {
      const acts = [];
      // 1回きりの高さは 90 秒出なければ少しずつ元に戻す
      this.slots.forEach((s, k) => {
        if (!s || s.fixed || now - s.last < 90000 || now - (s.relax || 0) < 10000) return;
        s.relax = now; s.depth = Math.min(0, s.depth + 3);
        if (s.depth >= 0) { this.slots[k] = null; acts.push({ type: 'notch', slot: k, hz: s.hz, depth: 0 }); }
        else acts.push({ type: 'notch', slot: k, hz: s.hz, depth: s.depth });
      });

      const vals = [];
      for (let i = this.lo; i <= this.hi; i += 4) vals.push(db[i]);
      vals.sort((a, b) => a - b);
      const median = vals[vals.length >> 1];

      const seen = [];
      for (const i of this.peaks(db)) {
        const k = this.classify(db, i, median);
        if (!k) continue;
        let t = this.tracks.find(t => Math.abs(t.bin - i) <= 3);
        if (!t) { t = { bin: i, n: 0, p0: db[i], moved: 0 }; this.tracks.push(t); }
        t.moved += Math.abs(t.bin - i); t.bin = i; t.n++; t.p = db[i]; t.harm = k.harm; t.dom = db[i] - median;
        (t.fh = t.fh || []).push(this.exactHz(db, i)); if (t.fh.length > 20) t.fh.shift();
        seen.push(t);
      }
      this.tracks = seen;    // 今回見えなかった候補は捨てる

      for (const t of this.tracks) {
        // IPMP：育っている（0.15秒以上で+6dB）か、大きいまま鳴り続けているものだけ。
        // 一定の大きさで伸ばす歌の音やハミングは育たないので、ここで外れる
        const growing = !t.harm && t.n >= 3 && t.p - t.p0 >= 6;
        const loud = !t.harm && t.n >= 6 && t.p > -20;
        // 人の声（ハミング・口笛も）は細かく高さが揺れる。キーンは機械的に一定
        const recent = t.fh.slice(-6), spread = recent.length >= 6 ? Math.max(...recent) - Math.min(...recent) : Infinity;
        const longSpread = t.fh.length >= 20 ? Math.max(...t.fh) - Math.min(...t.fh) : Infinity;
        const steady = spread <= 3;
        // 安全網：育つところを見逃して、鳴りっぱなしになったキーン（1秒間、高さの揺れ1.5Hz以内、全体より40dB以上とがったまま）
        const stuck = !t.harm && t.n >= 20 && longSpread <= 1.5 && t.dom >= 40;
        // 削ったばかり（5秒以内）の高さにまた出たら、すぐ深くする
        const again = !t.harm && t.n >= 3 && steady &&
          this.slots.some(s => s && s.depth < 0 && now - s.last < 5000 && Math.abs(Math.log2((t.bin * this.binHz) / s.hz)) < 1 / 24);
        if (!growing && !loud && !stuck && !again) continue;
        const hz = this.exactHz(db, t.bin);
        if ((this.mute.get(t.bin) || 0) > now) continue;
        t.n = 0;
        this.recent = this.recent.filter(x => now - x < 20000); this.recent.push(now);
        if (t.p > -30 || stuck || again) acts.push({ type: 'duck', db: t.p > -18 ? -9 : -5 });
        // 周波数シフトで高さが動き続けるキーンは、ノッチでは追いつかないので音量で止める
        if (t.moved > 6) { if (t.p <= -30) acts.push({ type: 'duck', db: -4 }); continue; }
        const a = this.place(hz, now);
        for (let b = t.bin - 2; b <= t.bin + 2; b++) this.mute.set(b, now + 300);
        acts.push(a);
        const s = this.slots[a.slot];
        if ((s.depth <= -30 && s.hits > 4) || this.recent.length >= 8) {
          acts.push({ type: 'alarm', hz }); this.recent = [];
        }
      }
      return acts;
    }

    place(hz, now) {
      let k = this.slots.findIndex(s => s && Math.abs(Math.log2(hz / s.hz)) < 1 / 24);
      if (k >= 0) {
        const s = this.slots[k];
        s.hz = s.hz * 0.7 + hz * 0.3; s.depth = Math.max(-30, s.depth - 6);
        s.hits = now - s.last < 60000 ? s.hits + 1 : Math.max(s.hits, 1); s.last = now;
        if (s.hits >= 3) s.fixed = true;
      } else {
        k = this.slots.findIndex(s => !s);
        if (k < 0) {   // 空きがなければ、1回きりで古いものと入れかえ（なければ固定の中でいちばん古いもの）
          const pick = (arr) => arr.reduce((m, s, i) => (s && (m < 0 || s.last < this.slots[m].last) ? i : m), -1);
          k = pick(this.slots.map(s => (s && !s.fixed ? s : null)));
          if (k < 0) k = pick(this.slots);
        }
        this.slots[k] = { hz, depth: -9, hits: 1, last: now, fixed: false };
      }
      const s = this.slots[k];
      return { type: 'notch', slot: k, hz: s.hz, depth: s.depth };
    }
  }
  FeedbackSuppressor.SLOTS = SLOTS;
  root.FeedbackSuppressor = FeedbackSuppressor;
})(typeof window !== 'undefined' ? window : globalThis);
