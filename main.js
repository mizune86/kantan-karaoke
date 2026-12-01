// かんたんカラオケ（Electron版）メインプロセス
const { app, BrowserWindow, session, ipcMain, net, Menu, screen, powerSaveBlocker, dialog, webContents } = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// YouTubeに普通のChromeとして見せる（「Electron」が入っていると非対応ブラウザ扱いされることがある）
app.userAgentFallback = app.userAgentFallback
  .replace(/\s+Electron\/\S+/, '')
  .replace(/\s+kantan-karaoke\/\S+/i, '');

const YT_PARTITION = 'persist:yt';

function allowMedia(ses) {
  ses.setPermissionRequestHandler((wc, permission, cb) => {
    cb(['media', 'speaker-selection', 'fullscreen', 'audioCapture'].includes(permission));
  });
  ses.setPermissionCheckHandler((wc, permission) =>
    ['media', 'speaker-selection', 'audioCapture'].includes(permission));
}

// YouTubeのCSPを外す（キー変更の音声処理を読み込むため）
function installHeaderHook(ses) {
  ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
    const isYT = /^https:\/\/(www\.|m\.)?youtube\.com\//.test(details.url);
    if (isYT && details.resourceType === 'mainFrame') {
      const headers = { ...(details.responseHeaders || {}) };
      for (const k of Object.keys(headers)) {
        if (/^content-security-policy/i.test(k)) delete headers[k];
      }
      callback({ responseHeaders: headers });
      return;
    }
    callback({});
  });
}

async function setupYouTubeSession() {
  const ses = session.fromPartition(YT_PARTITION);
  allowMedia(ses);
  ses.setUserAgent(app.userAgentFallback, 'ja-JP,ja');
  // 動画ページをシアターモード（横いっぱい）で開く
  try {
    await ses.cookies.set({
      url: 'https://www.youtube.com', name: 'wide', value: '1', domain: '.youtube.com',
      path: '/', secure: true, expirationDate: Math.floor(Date.now() / 1000) + 3600 * 24 * 3650,
    });
  } catch (e) { /* 失敗しても動く */ }

  installHeaderHook(ses);
}

// ---------------------------------------------------------------- 検索
function collectVideos(node, out) {
  if (!node || typeof node !== 'object' || out.length >= 30) return;
  if (Array.isArray(node)) { for (const n of node) collectVideos(n, out); return; }
  if (node.videoRenderer && node.videoRenderer.videoId) {
    const v = node.videoRenderer;
    const length = v.lengthText && (v.lengthText.simpleText ||
      (v.lengthText.runs && v.lengthText.runs.map(r => r.text).join('')));
    if (length && !hasAdBadge(v)) {
      out.push({
        id: v.videoId,
        title: (v.title && (v.title.runs ? v.title.runs.map(r => r.text).join('') : v.title.simpleText)) || '',
        channel: (v.ownerText && v.ownerText.runs && v.ownerText.runs[0].text) || '',
        length,
      });
    }
    return;
  }
  if (node.lockupViewModel && node.lockupViewModel.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
    const l = node.lockupViewModel;
    const meta = l.metadata && l.metadata.lockupMetadataViewModel;
    const title = meta && meta.title && meta.title.content;
    let length = '';
    JSON.stringify(l.contentImage || {}, (k, val) => {
      if (k === 'text' && typeof val === 'string' && /^\d{1,2}(:\d{2}){1,2}$/.test(val)) length = val;
      return val;
    });
    if (l.contentId && title && length && !hasAdBadge(l)) {
      let channel = '';
      try { channel = meta.metadata.contentMetadataViewModel.metadataRows[0].metadataParts[0].text.content; } catch (e) { }
      out.push({ id: l.contentId, title, channel, length });
    }
    return;
  }
  // 広告（検索の一番上に出やすい「スポンサー」の動画）は中身ごと飛ばす
  for (const k of Object.keys(node)) if (!AD_KEY.test(k)) collectVideos(node[k], out);
}
const AD_KEY = /^(adSlotRenderer|adSlot.*|searchPyvRenderer|promoted.*Renderer|promotedSparkles.*|inFeedAdLayoutRenderer|.*AdRenderer|adLayoutRenderer|displayAdRenderer)$/i;
// 「広告」「スポンサー」の札がついた動画も外す
function hasAdBadge(v) {
  let ad = false;
  JSON.stringify(v, (k, val) => {
    if (typeof val === 'string' && /^(広告|スポンサー|Sponsored|Ad)$/.test(val.trim())) ad = true;
    if (/^(adBadge|badgeStyle)$/.test(k) && /AD|SPONSOR/i.test(JSON.stringify(val))) ad = true;
    return val;
  });
  return ad;
}

function parseSearchHtml(html) {
  const m = html.match(/var ytInitialData\s*=\s*(\{.*?\});\s*<\/script>/s) ||
            html.match(/window\["ytInitialData"\]\s*=\s*(\{.*?\});/s);
  if (!m) throw new Error('検索結果を読み取れませんでした');
  const data = JSON.parse(m[1]);
  const out = [];
  collectVideos(data, out);
  const seen = new Set();
  return out.filter(v => (seen.has(v.id) ? false : seen.add(v.id))).map(v => ({
    ...v, thumb: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
  }));
}

ipcMain.handle('yt-search', async (e, query) => {
  if (process.env.KK_FAKE_SEARCH) {
    const colors = ['#c0392b', '#2980b9', '#27ae60', '#8e44ad', '#d35400', '#16a085', '#2c3e50', '#f39c12'];
    return colors.map((c, i) => ({
      id: 'test' + i, title: `${query}（テスト動画 ${i + 1}）歌詞付き カラオケ ガイドなし`, channel: 'テストチャンネル', length: `${3 + i}:2${i}`,
      thumb: 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="${c}"/><text x="240" y="150" font-size="40" fill="white" text-anchor="middle">♪ ${i + 1}</text></svg>`),
    }));
  }
  const url = 'https://www.youtube.com/results?hl=ja&gl=JP&search_query=' + encodeURIComponent(query);
  // YouTube の画面と同じ入れ物（cookie）で検索する。ログインしていれば、その人向けの結果になる
  const res = await session.fromPartition(YT_PARTITION).fetch(url, {
    headers: { 'User-Agent': app.userAgentFallback, 'Accept-Language': 'ja-JP,ja;q=0.9' },
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return parseSearchHtml(await res.text());
});

// YouTubeのページに差し込むコード（SoundTouch＋キー変更＋音量）
let injectCache = null;
function buildInjectCode() {
  if (injectCache) return injectCache;
  const stPath = path.join(__dirname, 'app', 'vendor', 'soundtouch.js');
  const st = fs.readFileSync(stPath, 'utf8').replace(/^export\s*\{[^}]*\};?\s*$/m, '');
  const core = fs.readFileSync(path.join(__dirname, 'app', 'pitch-core.js'), 'utf8');
  const proc = fs.readFileSync(path.join(__dirname, 'app', 'pitch-worklet.js'), 'utf8');
  const body = fs.readFileSync(path.join(__dirname, 'app', 'yt-inject.js'), 'utf8');
  injectCache = `(function(){\n${st}\n${core}\nconst WORKLET_SRC = ${JSON.stringify(st + '\n' + core + '\n' + proc)};\n${body}\n})();`;
  return injectCache;
}
ipcMain.handle('inject-code', () => buildInjectCode());

ipcMain.handle('rnnoise-wasm', () => fs.readFileSync(path.join(__dirname, 'app', 'vendor', 'rnnoise', 'rnnoise_simd.wasm')));
// 広告の「スキップ」を本物のマウス操作として押す（ページ内の click() は無視されることがあるため）
ipcMain.handle('yt-click', async (e, wcId, x, y) => {
  const wc = webContents.fromId(wcId);
  if (!wc || wc.isDestroyed() || !/youtube\.com/.test(wc.getURL())) return false;
  wc.sendInputEvent({ type: 'mouseMove', x, y });
  wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
  wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
  return true;
});
// YouTube のログイン状態（ケント用）。cookie は persist:yt に残るので、一度ログインすれば次からもそのまま
ipcMain.handle('yt-login-state', async () => {
  const ses = session.fromPartition(YT_PARTITION);
  const c = await ses.cookies.get({ domain: 'youtube.com' });
  return c.some(x => x.name === 'LOGIN_INFO' || x.name === 'SAPISID' || x.name === '__Secure-3PAPISID');
});
ipcMain.handle('yt-logout', async () => {
  const ses = session.fromPartition(YT_PARTITION);
  for (const c of await ses.cookies.get({})) {
    if (!/(^|\.)(youtube|google)\.com$/.test(c.domain.replace(/^\./, '')) && !/google\.co\.jp$/.test(c.domain)) continue;
    const url = (c.secure ? 'https://' : 'http://') + c.domain.replace(/^\./, '') + (c.path || '/');
    try { await ses.cookies.remove(url, c.name); } catch (e) { }
  }
  // シアターモードの設定は残す
  try { await ses.cookies.set({ url: 'https://www.youtube.com', name: 'wide', value: '1', domain: '.youtube.com', expirationDate: Math.floor(Date.now() / 1000) + 3600 * 24 * 365 * 5 }); } catch (e) { }
  return true;
});
// 詳細設定の書き出し・読み込み（ケント用）
ipcMain.handle('adv-export', async (e, json) => {
  const r = await dialog.showSaveDialog({ defaultPath: 'かんたんカラオケ設定.json', filters: [{ name: '設定', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, json, 'utf8');
  return true;
});
ipcMain.handle('adv-import', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '設定', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return fs.readFileSync(r.filePaths[0], 'utf8');
});
ipcMain.handle('app-version', () => require('./package.json').version);
ipcMain.handle('yt-css', () => fs.readFileSync(path.join(__dirname, 'app', 'yt.css'), 'utf8'));

// ---------------------------------------------------------------- 画面
async function createWindow() {
  Menu.setApplicationMenu(null);
  allowMedia(session.defaultSession);
  await setupYouTubeSession();
  const area = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    icon: path.join(__dirname, 'build', 'icon.png'),
    width: area.width, height: area.height, x: 0, y: 0, show: false, backgroundColor: '#14161c',
    title: 'かんたんカラオケ',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  win.maximize();
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  mainWin = win;
  // 歌っている途中で画面が消えないように
  powerSaveBlocker.start('prevent-display-sleep');
  setupAutoUpdate(win);
  // 別ウィンドウは開かせない
  win.webContents.on('did-attach-webview', (e, wc) => {
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    // YouTube の画面が落ちたら開き直す（真っ白のまま止まらないように）
    wc.on('render-process-gone', (ev, d) => { console.warn('yt gone', d.reason); setTimeout(() => { try { wc.reload(); } catch (err) { } }, 1000); });
  });
  // アプリの画面そのものが落ちたときも開き直す
  win.webContents.on('render-process-gone', (ev, d) => {
    console.warn('main gone', d.reason);
    if (d.reason !== 'clean-exit') setTimeout(() => { if (!win.isDestroyed()) win.reload(); }, 1000);
  });
}

// 自動アップデート：GitHubのリリースに新しい版があれば裏でダウンロードし、次に開いたときに入れ替わる
function setupAutoUpdate(win) {
  if (!app.isPackaged) return;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch (e) { return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // 「閉じたときに入れ替え」は、アプリを開いたままPCの電源を切ると働かないことがある。
  // そこで、起動して2分以内に準備ができたら（＝前回の分）、歌い始める前にその場で入れ替える
  const startedAt = Date.now();
  autoUpdater.on('update-downloaded', async (info) => {
    let playing = false;
    try { playing = await win.webContents.executeJavaScript('typeof isPlayingNow === "function" ? isPlayingNow() : false'); } catch (e) { }
    if (Date.now() - startedAt < 120 * 1000 && !playing) {
      win.webContents.send('kk-update', `新しい版（${info.version}）に入れ替えます。少し待つと、また開きます`);
      setTimeout(() => autoUpdater.quitAndInstall(true, true), 3000);
      return;
    }
    win.webContents.send('kk-update', `新しい版（${info.version}）を準備しました。次に開いたときに入れ替わります`);
  });
  autoUpdater.on('error', (e) => console.warn('update', e && e.message));
  const check = () => autoUpdater.checkForUpdates().catch(() => { });
  setTimeout(check, 10 * 1000);
  setInterval(check, 6 * 3600 * 1000);
}

let mainWin = null;
// 2回目に開いたときは、今の画面を前に出すだけ
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWin) return;
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.show(); mainWin.focus();
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

module.exports = { parseSearchHtml, buildInjectCode };
