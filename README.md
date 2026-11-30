# かんたんカラオケ

祖父用のWindowsカラオケアプリ（Electron）。YouTubeを画面内で再生し、キー変更・声のエフェクト・ハウリング対策・自動アップデートつき。

## 新しい版を出す（自動アップデート）
1. `package.json` の `version` を上げる（例 2.1.0 → 2.1.1）
2. `git commit` → `git tag v2.1.1` → `git push --follow-tags`
3. GitHub Actions が Windows でインストーラーを作って Releases に公開（数分）
4. 祖父のPCのアプリが起動10秒後に気づいて裏でダウンロードし、次に開いたときに入れ替わる

※ リポジトリは **公開（public）** にしておくこと。非公開だと祖父のPCから更新を取りに行けない。

## 手元で動かす
```
npm install
npm start
```
Windowsで `npm run dist` を実行すると `dist/` にインストーラーができる（公開はしない）。

## ケント用の裏設定
アプリの ⚙ →「詳細設定（ケント用）」、または Ctrl+Shift+D。
音色・ノイズ除去・エコー・スピーカーなどをいじれる。「設定を書き出す／読み込む」で別のPCに移せる。
F12 で YouTube 側の開発者ツール。
