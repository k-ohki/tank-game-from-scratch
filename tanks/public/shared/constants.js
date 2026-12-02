/**
 * @file ゲーム全体で使う「決まった数値（定数）」を1か所にまとめたファイルです。
 *
 * サーバー（Node.js）とブラウザの両方から読み込まれます。
 * 数値をあちこちに直接書かず、ここに名前をつけて集めておくと、
 * 「弾を速くしたい」と思ったときに、このファイルだけ直せば済みます。
 *
 * 【座標のルール】
 * - 左上が (0, 0)。右へ行くほど x が増え、下へ行くほど y が増えます。
 * - 角度はラジアン（1周 = 2π ≒ 6.28）。0 が右向き、π/2 が下向きです。
 *
 * @module shared/constants
 */

// ───────── 盤面（フィールド） ─────────

/** マス目1つの大きさ（ピクセル）。壁やブロックはこの大きさの正方形です。 */
export const TILE = 40;
/** 横のマス数。 */
export const COLS = 24;
/** 縦のマス数。 */
export const ROWS = 16;
/** フィールド全体の幅（ピクセル）= 24マス × 40 = 960。 */
export const WIDTH = COLS * TILE;
/** フィールド全体の高さ（ピクセル）= 16マス × 40 = 640。 */
export const HEIGHT = ROWS * TILE;

/** マップ文字：壊れない木の壁。 */
export const TILE_WALL = '#';
/** マップ文字：地雷で壊れるコルクのブロック。 */
export const TILE_CORK = 'o';
/** マップ文字：何もない床。 */
export const TILE_FLOOR = '.';

// ───────── 時間 ─────────

/**
 * 1秒間に何回ゲームを計算するか。
 * パラパラ漫画のコマ数のようなもので、多いほど動きが細かくなります。
 */
export const TICK_RATE = 60;
/** 1回の計算で進める時間（秒）= 1/60 秒。 */
export const TICK = 1 / TICK_RATE;

// ───────── 戦車 ─────────

/** 戦車の当たり判定の「半分の幅」。戦車は 28×28 の正方形として扱います。 */
export const TANK_HALF = 14;
/** 戦車が1秒間に進む距離（ピクセル）。 */
export const TANK_SPEED = 120;
/** 車体が1秒間に回転できる角度（ラジアン）。 */
export const TANK_TURN_SPEED = 6;
/**
 * 進みたい方向と車体の向きがこの角度以上ずれていると、前に進まず旋回だけします。
 * 本物の戦車のように「向きを変えてから進む」動きになります。
 */
export const TANK_TURN_LIMIT = 0.7;
/** 車体の中心から砲口（弾が出る場所）までの距離。 */
export const MUZZLE_DISTANCE = 22;

// ───────── 弾 ─────────

/** 弾が1秒間に進む距離（ピクセル）。 */
export const BULLET_SPEED = 270;
/** 弾の半径。 */
export const BULLET_RADIUS = 4;
/** 弾が壁で跳ね返れる回数。これを超えると消えます。 */
export const MAX_BOUNCE = 1;
/** 人間のプレイヤーが同時に撃てる弾の数。 */
export const MAX_BULLETS = 5;
/** 人間が次の弾を撃てるまでの待ち時間（秒）。 */
export const FIRE_COOLDOWN = 0.2;
/** CPUが同時に撃てる弾の数（人間より少なくして手加減）。 */
export const BOT_MAX_BULLETS = 3;
/** CPUの発射待ち時間（秒）。 */
export const BOT_FIRE_COOLDOWN = 0.7;

// ───────── 地雷 ─────────

/** 1人が同時に置ける地雷の数。 */
export const MAX_MINES = 2;
/** 地雷が自然に爆発するまでの時間（秒）。 */
export const MINE_FUSE = 10;
/** 爆発に巻き込まれる範囲（半径・ピクセル）。 */
export const MINE_BLAST_RADIUS = 75;
/** 他の戦車がこの距離まで近づくと爆発します。 */
export const MINE_TRIGGER_DISTANCE = 38;
/** 置いてからこの秒数が経つまでは、近づいても爆発しません。 */
export const MINE_ARM_TIME = 0.6;
/** 爆発のこの秒数前から、ランプが速く点滅して警告します。 */
export const MINE_WARN_TIME = 2.5;

// ───────── 試合のルール ─────────

/** 最大の参加人数（CPUを含む）。 */
export const MAX_PLAYERS = 4;
/** この数だけラウンドに勝つと優勝です。 */
export const WIN_SCORE = 5;
/** ロビー（練習中）でやられてから復活するまでの秒数。 */
export const RESPAWN_TIME = 2;
/** ラウンド開始前のカウントダウンの秒数。 */
export const COUNTDOWN_TIME = 3;
/** ラウンド終了後、次のラウンドまでの秒数。 */
export const ROUND_END_TIME = 3.5;
/** 優勝表示からロビーへ戻るまでの秒数。 */
export const GAME_OVER_TIME = 6;

// ───────── 見た目（画面側で使う） ─────────

/**
 * プレイヤー1人分の色。
 * 文字列（Canvas 2D・CSS用）と数値（Three.js用）の両方を用意しています。
 * @typedef {object} PlayerColor
 * @property {string} main 本体の色（CSS）
 * @property {string} dark 影や縁取りの色（CSS）
 * @property {number} main3d 本体の色（Three.js）
 * @property {number} dark3d 影や縁取りの色（Three.js）
 */

/**
 * プレイヤーの色。色番号（slot）0〜3 に対応します。
 * 色番号はゲームのルール側（誰がどのスタート位置か）と同じものなので、ここに置いています。
 * @type {PlayerColor[]}
 */
export const PLAYER_COLORS = [
  { main: '#2f6fe0', dark: '#1d3f8a', main3d: 0x2f6fe0, dark3d: 0x1d3f8a }, // 0: 青
  { main: '#d83a3a', dark: '#7d1d1d', main3d: 0xd83a3a, dark3d: 0x7d1d1d }, // 1: 赤
  { main: '#35a845', dark: '#1d6328', main3d: 0x35a845, dark3d: 0x1d6328 }, // 2: 緑
  { main: '#e2b51e', dark: '#8a6c0c', main3d: 0xe2b51e, dark3d: 0x8a6c0c }, // 3: 黄
];

/** 弾や砲口の高さ。3D表示と、画面座標⇔ゲーム座標の変換で使います。 */
export const SHOT_HEIGHT = 20;
