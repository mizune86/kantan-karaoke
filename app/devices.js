// つながっている機器から、マイク・ヘッドホン・スピーカーを自動で選ぶ
(function (root) {
  const VIRTUAL = /voicemeeter|vb-audio|vb-cable|cable (in|out)put|stereo mix|ステレオ ?ミキサー|what u hear|steam streaming|oculus|virtual|仮想|nvidia broadcast|krisp/i;
  const NOT_SPEAKER = /hdmi|displayport|display audio|nvidia high definition|amd high definition|intel\(r\) display|ディスプレイ|モニター|monitor|digital|デジタル|s\/?pdif|hands-?free|ハンズフリー|通信|communications/i;
  const GOOD_MIC = /usb|hori|karaoke|カラオケ|atr|audio-technica|オーディオテクニカ|samson|fifine|maono|shure|rode|yeti|seiren|hyperx|elgato|tonor/i;
  const SPEAKER_HINT = /speaker|スピーカー|soundbar|サウンドバー/i;
  // Bluetooth は声が 0.1〜0.25 秒遅れて、歌いにくくなる（遅延聴覚フィードバック）ので、自動では声に使わない。
  // Windows のラベルにBluetoothとは書かれないことが多いので、名前の特徴と「同じ名前のハンズフリー」があるかで見分ける
  const WIRELESS = /bluetooth|hands-?free|ハンズフリー|airpods|buds|\bstereo\)\s*$|soundlink|soundcore|wh-\d|wf-\d/i;
  function isWireless(d, all) {
    if (!d) return false;
    if (WIRELESS.test(d.label)) return true;
    const name = hw(d.label);
    return all.some(x => x !== d && /hands-?free|ハンズフリー/i.test(x.label) && hw(x.label).includes(name));
  }

  // USBマイクだけを使う。ラベルに USB と入っているか、USB機器につく (0f0d:011a) 形式のIDがあるもの。
  // 内蔵マイク（Realtek など）・仮想デバイス・Bluetooth は対象外
  const VIDPID = /\([0-9a-f]{4}:[0-9a-f]{4}\)/i;
  function isUsbMic(d, all) {
    if (!d || VIRTUAL.test(d.label)) return false;
    if (!/usb/i.test(d.label) && !VIDPID.test(d.label)) return false;
    return !isWireless(d, all || []);
  }

  function strip(label) {
    return (label || '').replace(/^(既定|規定|Default|通信|Communications)\s*-\s*/i, '').trim();
  }
  function hw(label) { // 「スピーカー (Realtek(R) Audio)」→「Realtek(R) Audio」
    const m = strip(label).match(/\((.*)\)\s*$/);
    return (m ? m[1] : strip(label)).toLowerCase();
  }
  function real(list) {
    return list.filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications');
  }
  function defaultLabel(list) {
    const d = list.find(x => x.deviceId === 'default');
    return d ? strip(d.label) : '';
  }

  function scoreMic(d, defLabel) {
    const l = d.label || '';
    if (VIRTUAL.test(l)) return -1000;
    let s = 0;
    if (GOOD_MIC.test(l)) s += 60;
    if (strip(l) === defLabel) s += 20;
    if (/配列|array|内蔵|internal|built-?in/i.test(l)) s -= 30;
    if (/webcam|camera|カメラ|c9\d\d|brio/i.test(l)) s -= 20;
    if (/hands-?free|ハンズフリー/i.test(l)) s -= 40;
    if (/ライン|line ?in/i.test(l)) s -= 10;
    return s;
  }

  // devs: enumerateDevices() の結果。override: {mic,hp,sp} のラベル（自動なら null）
  function pick(devs, override) {
    override = override || {};
    const ins = devs.filter(d => d.kind === 'audioinput');
    const outs = devs.filter(d => d.kind === 'audiooutput');
    const rIns = real(ins), rOuts = real(outs);
    const defIn = defaultLabel(ins), defOut = defaultLabel(outs);
    const byLabel = (list, label) => list.find(d => strip(d.label) === label);

    // マイク：USBマイクだけ。つながっていなければ null（内蔵マイクなどには切り替えない）
    const usbIns = rIns.filter(d => isUsbMic(d, devs));
    let mic = override.mic && byLabel(usbIns, override.mic);
    if (!mic) {
      const ranked = usbIns.map(d => ({ d, s: scoreMic(d, defIn) })).sort((a, b) => b.s - a.s);
      mic = ranked.length ? ranked[0].d : null;
    }

    // ヘッドホン：Windowsの既定の出力（仮想デバイスでなければ）
    let hp = override.hp && byLabel(rOuts, override.hp);
    if (!hp) {
      const def = byLabel(rOuts, defOut);
      if (def && !VIRTUAL.test(def.label)) hp = def;
      else {
        const ok = rOuts.filter(d => !VIRTUAL.test(d.label) && !NOT_SPEAKER.test(d.label));
        hp = ok.find(d => /ヘッドホン|headphone|ヘッドセット|headset/i.test(d.label)) || ok[0] || null;
      }
    }

    // スピーカー（声だけ）：ヘッドホン・マイクと別の機械で、スピーカーらしいもの
    let sp = null;
    if (override.sp === '__none__') sp = null;
    else if (override.sp) sp = byLabel(rOuts, override.sp) || null;
    else {
      const avoid = new Set([hp && hw(hp.label), mic && hw(mic.label)].filter(Boolean));
      const cands = rOuts.filter(d => d !== hp && !VIRTUAL.test(d.label) && !NOT_SPEAKER.test(d.label) &&
        !avoid.has(hw(d.label)) && SPEAKER_HINT.test(d.label) && !isWireless(d, devs));
      sp = cands[0] || null;
    }
    // 同じ出口を「ヘッドホン」と「スピーカー」の両方に選ぶと、声が2回、少しずれて出る
    // （こもった音になり、ハウリングもしやすい）。手で選んだ場合も、スピーカー側は使わない
    const sameAsHp = !!(sp && hp && strip(sp.label) === strip(hp.label));
    if (sameAsHp) sp = null;
    return {
      spSameAsHp: sameAsHp,
      usbMissing: !mic,
      mic, hp, sp,
      hpIsDefault: !!(hp && strip(hp.label) === defOut),
      hpWireless: isWireless(hp, devs),
    };
  }

  root.KKDevices = { pick, strip, hw, isWireless, isUsbMic };
})(typeof window !== 'undefined' ? window : globalThis);
