/**
 * @file サーバーとブラウザがやり取りするメッセージの「形」を1か所で決めるファイルです（通信の約束ごと＝プロトコル）。
 *
 * 【なぜ1か所にまとめる？】
 * ゲームの様子は1秒に60回、全員に送ります。データを小さくするため、
 * 送るときは `{ x: 100, y: 200 }` ではなく `[100, 200]` のような配列にします。
 * でも、受け取った側のあちこちで `t[5]` のように番号で読むと、
 * 「5番目って何だっけ？」となり、項目を増やしたときに直し忘れも起きます。
 *
 * そこで、配列に詰める（encode）・配列から取り出す（decode）処理をこのファイルだけに書き、
 * ほかのファイルは `tank.alive` のように名前で読み書きできるようにしています。
 * 配列の並び順を知っているのは、このファイルだけです。
 *
 * @module shared/protocol
 */

import { clamp } from './physics.js';

/**
 * メッセージの種類の名前。文字列を直接書かずにこれを使うと、打ち間違いに気づきやすくなります。
 * @enum {string}
 */
export const MSG = {
  /** ブラウザ → サーバー：参加したい `{ name }` */
  JOIN: 'join',
  /** ブラウザ → サーバー：移動と照準の入力 `{ seq, mx, my, aim }` */
  INPUT: 'in',
  /** ブラウザ → サーバー：発射 `{ aim }` */
  FIRE: 'fire',
  /** ブラウザ → サーバー：地雷を置く */
  MINE: 'mine',
  /** ブラウザ → サーバー：試合開始 */
  START: 'start',
  /** ブラウザ → サーバー：CPUの追加/削除 `{ add }` */
  BOT: 'bot',
  /** サーバー → ブラウザ：参加できた `{ id }` */
  WELCOME: 'welcome',
  /** サーバー → ブラウザ：マップ `{ fresh, rows }` */
  MAP: 'map',
  /** サーバー → ブラウザ：ゲームの様子（スナップショット） */
  SNAPSHOT: 's',
};

// ───────── ゲームの様子（スナップショット）の形 ─────────

/**
 * プレイヤーの情報（スコア表やロビーに使う）。
 * @typedef {object} PlayerInfo
 * @property {number} id 番号
 * @property {string} name 名前
 * @property {number} slot 色番号（観戦中は -1）
 * @property {number} score 勝ったラウンド数
 * @property {boolean} bot CPUなら true
 */

/**
 * 戦車の状態。
 * @typedef {object} TankState
 * @property {number} id 持ち主のプレイヤー番号
 * @property {number} x 横位置
 * @property {number} y 縦位置
 * @property {number} a 車体の向き
 * @property {number} ta 砲塔の向き
 * @property {boolean} alive 生きているか
 * @property {number} ackSeq サーバーが処理し終えた入力の番号（予測の照合に使う）
 */

/**
 * 弾の状態。
 * @typedef {object} BulletState
 * @property {number} id 番号
 * @property {number} x 横位置
 * @property {number} y 縦位置
 */

/**
 * 地雷の状態。
 * @typedef {object} MineState
 * @property {number} id 番号
 * @property {number} x 横位置
 * @property {number} y 縦位置
 * @property {boolean} warning もうすぐ爆発するなら true（速く点滅させる）
 * @property {number} slot 置いた人の色番号
 */

/**
 * 画面側に知らせる出来事（効果音や爆発エフェクトを出すため）。
 * `k` の種類: `shot` 発射 / `bnc` 跳ね返り / `pop` 弾が消えた / `die` 戦車がやられた /
 * `boom` 地雷の爆発 / `mine` 地雷を置いた / `go` 開始 / `end` ラウンド終了 / `champ` 優勝
 * @typedef {object} GameEvent
 * @property {string} k 種類
 * @property {number} [x] 場所（横）
 * @property {number} [y] 場所（縦）
 * @property {number} [s] 色番号（die のとき）
 */

/**
 * ある瞬間のゲームの様子（スナップショット＝写真）。名前で読める形です。
 * @typedef {object} Snapshot
 * @property {number} time ゲーム内の時刻（秒）
 * @property {string} phase フェーズ（`lobby` / `countdown` / `playing` / `roundEnd` / `gameOver`）
 * @property {number} timer フェーズの残り時間（秒）
 * @property {number} roundWinnerId ラウンド勝者の id（いなければ 0）
 * @property {number} championId 優勝者の id（いなければ 0）
 * @property {PlayerInfo[]} players プレイヤー一覧
 * @property {TankState[]} tanks 戦車一覧
 * @property {BulletState[]} bullets 弾一覧
 * @property {MineState[]} mines 地雷一覧
 * @property {GameEvent[]} events 前回からの間に起きた出来事
 */

/** 小数を n 桁に丸めます（送るデータを小さくするため）。 @private */
const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits;

/**
 * スナップショットを、送るための小さな形（配列）に詰めます。サーバー側で使います。
 *
 * 送るときの形：
 * - プレイヤー `[id, 名前, 色番号, スコア, CPUなら1]`
 * - 戦車 `[id, x, y, 車体の向き, 砲塔の向き, 生きていれば1, 処理済み入力番号]`
 * - 弾 `[id, x, y]`
 * - 地雷 `[id, x, y, 警告中なら1, 色番号]`
 *
 * @param {Snapshot} s スナップショット
 * @returns {object} 送るためのメッセージ
 */
export function encodeSnapshot(s) {
  return {
    t: MSG.SNAPSHOT,
    st: round(s.time, 3),
    ph: s.phase,
    tm: round(Math.max(0, s.timer), 1),
    w: s.roundWinnerId,
    c: s.championId,
    pl: s.players.map((p) => [p.id, p.name, p.slot, p.score, p.bot ? 1 : 0]),
    tk: s.tanks.map((t) => [t.id, round(t.x, 2), round(t.y, 2), round(t.a, 3), round(t.ta, 3), t.alive ? 1 : 0, t.ackSeq]),
    bu: s.bullets.map((b) => [b.id, round(b.x, 2), round(b.y, 2)]),
    mi: s.mines.map((m) => [m.id, round(m.x, 1), round(m.y, 1), m.warning ? 1 : 0, m.slot]),
    ev: s.events.map((e) => (e.x === undefined ? e : { ...e, x: round(e.x, 1), y: round(e.y, 1) })),
  };
}

/**
 * 受け取ったメッセージを、名前で読める形に戻します。ブラウザ側で使います。
 * @param {object} m 受け取ったメッセージ（`encodeSnapshot` が作ったもの）
 * @returns {Snapshot} スナップショット
 */
export function decodeSnapshot(m) {
  return {
    time: m.st,
    phase: m.ph,
    timer: m.tm,
    roundWinnerId: m.w,
    championId: m.c,
    players: m.pl.map(([id, name, slot, score, bot]) => ({ id, name, slot, score, bot: !!bot })),
    tanks: m.tk.map(([id, x, y, a, ta, alive, ackSeq]) => ({ id, x, y, a, ta, alive: !!alive, ackSeq })),
    bullets: m.bu.map(([id, x, y]) => ({ id, x, y })),
    mines: m.mi.map(([id, x, y, warning, slot]) => ({ id, x, y, warning: !!warning, slot })),
    events: m.ev,
  };
}

// ───────── ブラウザから届くデータの確認 ─────────
// 届いたデータは、どんな値が入っているか分かりません（壊れていたり、いたずらだったり）。
// 使う前に「数値か」「範囲内か」を確かめて、安全な値にそろえます。

/**
 * 有限の数値ならそのまま、そうでなければ 0 を返します。
 * @param {*} v 値
 * @returns {number}
 */
export function toNumber(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * 入力メッセージを安全な値にそろえます。
 * @param {object} msg 届いた `MSG.INPUT` メッセージ
 * @returns {{mx: number, my: number, aim: number, seq: number}} 入力
 */
export function readInput(msg) {
  return {
    mx: clamp(toNumber(msg.mx), -1, 1),
    my: clamp(toNumber(msg.my), -1, 1),
    aim: toNumber(msg.aim),
    seq: toNumber(msg.seq),
  };
}

/**
 * 名前から危ない文字（HTMLの記号や制御文字）を取り除き、10文字までにします。
 * @param {*} name 届いた名前
 * @returns {string} 安全な名前（空なら「プレイヤー」）
 */
export function cleanName(name) {
  return String(name || '').replace(/[<>&"'\u0000-\u001f]/g, '').trim().slice(0, 10) || 'プレイヤー';
}
