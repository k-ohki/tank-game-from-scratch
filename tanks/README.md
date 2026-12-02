# タンク！LAN — 学習用コード解説

Wiiの「タンク！」風の対戦ゲームです。同じWi-Fiにつないだスマホ/PCのブラウザで、最大4人で遊べます。
コードはプログラミング初心者でも読めるよう、役割ごとにファイルを分け、すべての関数に説明（JSDoc）を付けています。

## 遊び方

```bash
npm start            # サーバーを起動（Node.js 20以上。インストール不要）
```

ターミナルに出た `http://192.168.x.x:3000` を、同じWi-Fiのスマホ/PCで開きます。

| 操作 | スマホ（横向き） | PC |
|---|---|---|
| 移動 | 左側をドラッグ | WASD / 矢印キー |
| 狙う・撃つ | 右側をドラッグ → 離すと発射 | マウスで狙ってクリック |
| 地雷 | 「地雷」ボタン | スペース / 右クリック |

## フォルダの地図

```
tanks/
├─ server/            サーバー（Node.js でだけ動く）
│  ├─ main.js         入り口。ファイル配信・接続・ゲームループ
│  └─ websocket.js    WebSocket の最小実装
├─ public/            ブラウザに配るもの
│  ├─ index.html      画面の骨組み
│  ├─ style.css       見た目
│  ├─ shared/         ★サーバーとブラウザの両方で使う
│  │  ├─ constants.js   数値の設定（速さ・弾数など）
│  │  ├─ maps.js        ステージのデータ
│  │  ├─ physics.js     移動・当たり判定・弾の跳ね返り
│  │  └─ protocol.js    通信データの形（送る形 ⇔ 名前で読める形）
│  ├─ game/           ★ゲーム本体（サーバーでも体験版のブラウザでも動く）
│  │  ├─ game.js        試合の進行・戦闘・スナップショット
│  │  └─ bot.js         CPUの考え方
│  ├─ js/             ブラウザ側のプログラム
│  │  ├─ main.js        入り口。毎フレームの処理
│  │  ├─ net.js         通信（LAN / 体験版）
│  │  ├─ snapshots.js   受信データの補間（なめらか表示）
│  │  ├─ prediction.js  自分の戦車の予測（操作の遅れをなくす）
│  │  ├─ input.js       キーボード・マウス・タッチ
│  │  ├─ render2d.js    2D表示
│  │  ├─ render3d.js    3D表示（Three.js）
│  │  ├─ overlay.js     照準・スコア・スティックの重ね表示
│  │  ├─ floor-marks.js 床の跡
│  │  ├─ sound.js       効果音
│  │  └─ ui.js          参加画面・ロビー
│  └─ vendor/three.min.js  3Dライブラリ
├─ tests/             自動テスト（npm test）
├─ tools/build-demo.js  体験版（サーバーなし）を作る
└─ docs/              JSDoc で生成した説明書（HTML）
```

## 全体の流れ

```
 [ブラウザ]                                  [サーバー]
  input.js  ──入力(1/60秒ごと)──▶  main.js ──▶ game.js が計算
     │                                              │
     ▼                                              ▼
 prediction.js（自分だけ先に動かす）        スナップショットを全員へ
                                                    │
  snapshots.js ◀──────────────────────────────────┘
     │  少し過去を補間してなめらかに
     ▼
  render2d.js / render3d.js ＋ overlay.js で描く
```

## 読む順番のおすすめ

1. `public/shared/constants.js` — どんな数値で動いているか
2. `public/shared/physics.js` — 戦車の動き方と弾の跳ね返り
3. `public/game/game.js` — 試合の進行（`update()` から読むと分かりやすい）
4. `public/game/bot.js` — CPUがどう狙っているか
5. `public/shared/protocol.js` — サーバーとブラウザが何をやり取りしているか
6. `server/main.js` — サーバーが何をしているか
7. `public/js/main.js` — ブラウザで毎フレーム何が起きているか
8. `public/js/snapshots.js` と `prediction.js` — 通信ゲームをなめらかにする工夫
9. `tests/` — 「こう動くはず」をどう確かめているか

## いじってみよう

- 弾を速くする → `constants.js` の `BULLET_SPEED`
- 2回跳ね返るようにする → `constants.js` の `MAX_BOUNCE`
- ステージを追加する → `maps.js` の `MAPS` に 24文字×16行 を追加
- CPUを強くする → `constants.js` の `BOT_MAX_BULLETS` や、`bot.js` の狙いのぶれ

## 設計の考え方

- **一緒に変わるものは同じ場所に**：ファイルは「役割」で分けています。細かく分けること自体が目的ではありません。
- **依存の向きは内側へ**：`shared/` は何にも頼らず、`game/` は `shared/` だけ、通信・画面・サーバーはその外側です。
  だからゲーム本体は、画面がなくてもテストの中で動かせます。
- **通信データの形は1か所で決める**：送るときは小さな配列に詰めますが、その並び順を知っているのは `protocol.js` だけです。
  ほかのファイルは `tank.alive` のように名前で読みます。

## コマンド

| コマンド | 内容 |
|---|---|
| `npm start` | サーバー起動（`node server/main.js` と同じ） |
| `npm test` | 自動テストを実行（インストール不要） |
| `npm run build:demo` | 体験版を `dist-demo/` に作る（ブラウザだけで動く版） |
| `npm install && npm run docs` | 説明書（HTML）を `docs/` に作り直す |
