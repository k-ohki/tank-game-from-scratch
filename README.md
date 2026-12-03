# タンクを作ろう — 0から作るゲームプログラミング

Wiiの「タンク！」風の対戦ゲームを、プログラミング初心者が Hello World から一歩ずつ作っていく教材と、その完成版です。

- **ゲームで遊ぶ**（CPU 3台と対戦・2D/3D）: https://k-ohki.github.io/tank-game-from-scratch/
- **教材で学ぶ**: https://k-ohki.github.io/tank-game-from-scratch/learn/
- **コード解説（JSDoc）**: https://k-ohki.github.io/tank-game-from-scratch/docs/

## 教材（`course/`）

ブラウザだけで、コードを書き換えてその場で実行できます。全24レッスン（基本17＋上級7）＋ご褒美。右上からゲームやコード解説へ移動できます。

| 段階 | レッスン |
|---|---|
| はじめの一歩 | Hello World / 変数と座標 / 図形で戦車を描く / 関数とくり返し |
| 動かす | アニメーション / キーボード操作 / 回転させて狙う / 弾を撃つ |
| ステージ | マップを作る / 壁の当たり判定 / 弾の跳ね返り |
| 対戦 | 当てる・爆発 / 戦車らしい動き / CPUの敵 / 地雷 |
| 仕上げ | 試合の流れ（1人用ゲーム完成）/ 通信対戦のしくみ |
| プロへの道（上級） | 計測と空間分割 / データの並べ方（TypedArray）/ WebAssembly を手で組み立てる / WebAssembly で物理計算 / GPU で描く（WebGL2）/ 大量描画（インスタンシング）/ GPU で計算する（WebGPU） |
| ご褒美 | 全レッスンの「できた！」を押すと遊べる **タンク！ WebAssembly 版**（ゲームの計算を Wasm で動かす完成版） |

各レッスンのコードは `course/lessons/` にあり、前のレッスンに少しずつ足していく形になっています。

## 完成版（`tanks/`）

同じWi-Fi内で最大4人対戦できるLAN版です。依存パッケージなしで動きます（Node.js 20以上）。

```bash
cd tanks
npm start        # サーバー起動。表示された http://192.168.x.x:3000 を同じWi-Fiの端末で開く
npm test         # 自動テスト（JS 版と WebAssembly 版の両方）
```

ゲーム本体には JS 版（`public/game/game.js`）と WebAssembly 版（`wasm/core.ts` → `public/game/core.wasm`）があり、同じ使い方で差し替えられます。WebAssembly 版は `npm install && npm run build:wasm` でコンパイルできます。

詳しくは [tanks/README.md](tanks/README.md) を参照してください。

## 公開のしくみ

`main` にプッシュすると、GitHub Actions（`.github/workflows/pages.yml`）がテストを実行し、体験版とコード解説を生成して GitHub Pages に公開します。
