/**
 * @file ゲーム本体の WebAssembly 版を、JS 版（game.js の Game）と同じ使い方で扱えるようにする包み（ラッパー）です。
 *
 * 動くもの（戦車・弾・地雷・CPU・試合の進行）は core.wasm（wasm/core.ts をコンパイルしたもの）が計算し、
 * このファイルは次のことだけを受け持ちます。
 * - プレイヤーの名前・番号と、色番号（slot）の対応
 * - 届いた入力の行列（1入力＝1ステップで core に渡す。予測と一致させるため）
 * - core の状態を読み出して、スナップショット（shared/protocol.js の形）を組み立てる
 *
 * Game と同じ関数を持っているので、net.js からは差し替えるだけで使えます。
 *
 * @module game/wasm-game
 */

import { COLS, ROWS, MAX_PLAYERS } from '../shared/constants.js';
import { MSG, readInput, toNumber } from '../shared/protocol.js';

/** core が返すフェーズの番号 → 名前 */
const PHASES = ['lobby', 'countdown', 'playing', 'roundEnd', 'gameOver'];
/** core が返す出来事の番号 → 名前 */
const EVENTS = [null, 'shot', 'bnc', 'pop', 'die', 'boom', 'mine', 'go', 'end', 'champ'];
/** 場所を持つ出来事 */
const WITH_POS = new Set(['shot', 'pop', 'die', 'boom']);

/**
 * core.wasm を読み込みます。ブラウザでは fetch、Node.js（テスト）ではファイルから読みます。
 * @returns {Promise<ArrayBuffer|Uint8Array>} wasm のバイト列
 */
async function loadCoreBytes() {
  const url = new URL('./core.wasm', import.meta.url);
  if (url.protocol === 'file:') {
    const { readFile } = await import('node:fs/promises');
    return readFile(url);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error('core.wasm を読み込めませんでした');
  return res.arrayBuffer();
}

/**
 * WebAssembly 版のゲーム本体。使い方は {@link module:game/game.Game} と同じです。
 * WebAssembly の読み込みは時間がかかるので、`new` ではなく `await WasmGame.create()` で作ります。
 * @example
 * const game = await WasmGame.create();
 * const id = game.addPlayer('たろう');
 */
export class WasmGame {
  /**
   * core.wasm を読み込んで、ゲームを作ります。
   * @returns {Promise<WasmGame>}
   */
  static async create() {
    const { instance } = await WebAssembly.instantiate(await loadCoreBytes(), {});
    return new WasmGame(instance.exports);
  }

  /**
   * @param {object} core core.wasm のエクスポート（関数の集まり）
   */
  constructor(core) {
    /** WebAssembly の関数たち。 @private */
    this.core = core;
    /** 参加者全員（観戦者・CPUを含む）。 @type {Array<{id: number, name: string, bot: boolean, slot: number, queue: object[], inp: object}>} */
    this.players = [];
    /** 番号を配るカウンター。 @private */
    this.nextId = 1;
    /** 前回のフェーズ（新しいラウンドの始まりを見つけるため）。 @private */
    this.lastPhase = 'lobby';
    core.init((Math.random() * 0xffffffff) >>> 0);
  }

  /** 今のフェーズ。 @type {string} */
  get phase() {
    return PHASES[this.core.getPhase()];
  }

  /** 試合に出ているプレイヤー。 @returns {object[]} */
  participants() {
    return this.players.filter((p) => p.slot >= 0);
  }

  /** 空いている色番号（なければ -1）。 @returns {number} */
  freeSlot() {
    for (let s = 0; s < MAX_PLAYERS; s++) if (!this.players.some((p) => p.slot === s)) return s;
    return -1;
  }

  /** @private */
  createPlayer(name, bot) {
    return { id: this.nextId++, name, bot, slot: -1, queue: [], inp: { mx: 0, my: 0, aim: 0, seq: 0 } };
  }

  /** プレイヤーに色番号を割り当てて、戦車を置きます。 @private */
  occupy(p, slot) {
    p.slot = slot;
    p.queue.length = 0;
    this.core.setSlot(slot, true, p.bot);
    this.core.spawn(slot);
  }

  /** 観戦中の人を、空いた色番号に入れます。 @private */
  fillEmptySlots() {
    for (const p of this.players) {
      if (p.slot >= 0) continue;
      const slot = this.freeSlot();
      if (slot < 0) break;
      this.occupy(p, slot);
    }
  }

  /**
   * 人間のプレイヤーを参加させます。
   * @param {string} name 名前
   * @returns {number} id
   */
  addPlayer(name) {
    const p = this.createPlayer(name, false);
    this.players.push(p);
    if (this.phase === 'lobby') {
      const slot = this.freeSlot();
      if (slot >= 0) this.occupy(p, slot);
    }
    return p.id;
  }

  /**
   * プレイヤーを退出させます。
   * @param {number} id 退出するプレイヤーの id
   */
  removePlayer(id) {
    const p = this.players.find((x) => x.id === id);
    if (!p) return;
    if (p.slot >= 0) this.core.setSlot(p.slot, false, false);
    this.players = this.players.filter((x) => x !== p);
    if (!this.players.some((x) => !x.bot)) {
      for (const b of this.players) if (b.slot >= 0) this.core.setSlot(b.slot, false, false);
      this.players = [];
      this.core.forceLobby();
      return;
    }
    if (this.phase === 'lobby') this.fillEmptySlots();
    else if (this.participants().length < 2) { this.core.forceLobby(); this.fillEmptySlots(); }
  }

  /** CPU を1台追加します（空きがあれば）。 */
  addBot() {
    const slot = this.freeSlot();
    if (slot < 0) return;
    const bot = this.createPlayer('CPU', true);
    this.players.push(bot);
    this.occupy(bot, slot);
  }

  /** 最後に追加した CPU を1台外します。 */
  removeBot() {
    const bots = this.players.filter((p) => p.bot);
    const last = bots[bots.length - 1];
    if (!last) return;
    if (last.slot >= 0) this.core.setSlot(last.slot, false, false);
    this.players = this.players.filter((p) => p !== last);
  }

  /**
   * 画面側から届いたメッセージを処理します（Game と同じ）。
   * @param {number} id 送ってきたプレイヤーの id
   * @param {object} msg メッセージ
   */
  handleMessage(id, msg) {
    const p = this.players.find((x) => x.id === id);
    if (!p) return;
    switch (msg.t) {
      case MSG.INPUT:
        p.queue.push(readInput(msg));
        if (p.queue.length > 40) p.queue.splice(0, p.queue.length - 40);
        break;
      case MSG.FIRE:
        if (p.slot < 0) return;
        if (typeof msg.aim === 'number') p.inp.aim = toNumber(msg.aim);
        this.core.fireAt(p.slot, toNumber(msg.aim), typeof msg.aim === 'number');
        break;
      case MSG.MINE:
        if (p.slot >= 0) this.core.layMine(p.slot);
        break;
      case MSG.START:
        if (this.phase === 'lobby' && this.participants().length >= 2) this.core.startMatch();
        break;
      case MSG.BOT:
        if (this.phase !== 'lobby') return;
        if (msg.add) this.addBot(); else this.removeBot();
        break;
    }
  }

  /**
   * 時間を dt 秒進めます。人間の入力を行列から core に渡してから、core の update を呼びます。
   * @param {number} dt 進める時間（秒）
   */
  update(dt) {
    const core = this.core, phase = this.phase;
    for (const p of this.participants()) {
      if (p.bot) continue;
      if (phase === 'countdown') {
        // カウントダウン中は動けないが、砲塔の向きは変えられる
        if (p.queue.length) { p.inp = p.queue[p.queue.length - 1]; p.queue.length = 0; core.setAim(p.slot, p.inp.aim); }
      } else if (phase === 'lobby' || phase === 'playing') {
        if (!core.tankAlive(p.slot)) { p.queue.length = 0; continue; }
        // 入力1つにつき1ステップ。溜まったら少し多めに処理して追いつく（game.js と同じルール）
        const count = p.queue.length > 2 ? Math.min(p.queue.length - 1, 4) : Math.min(1, p.queue.length);
        for (let i = 0; i < count; i++) {
          p.inp = p.queue.shift();
          core.drive(p.slot, p.inp.mx, p.inp.my, p.inp.aim);
        }
      }
    }
    core.update(dt);
    if (core.takeLobbyReturned()) this.fillEmptySlots();
    const now = this.phase;
    if (now === 'countdown' && this.lastPhase !== 'countdown') for (const p of this.players) p.queue.length = 0;
    this.lastPhase = now;
  }

  /** 色番号 → プレイヤー id（いなければ 0）。 @private */
  idOfSlot(slot) {
    return slot >= 0 ? (this.players.find((p) => p.slot === slot)?.id ?? 0) : 0;
  }

  /**
   * マップのメッセージ（Game と同じ形）。
   * @param {boolean} fresh 新しいラウンドかどうか
   * @returns {{t: string, fresh: number, rows: string[]}}
   */
  mapMessage(fresh) {
    const rows = [];
    for (let r = 0; r < ROWS; r++) {
      let row = '';
      for (let c = 0; c < COLS; c++) row += String.fromCharCode(this.core.tileAt(r * COLS + c));
      rows.push(row);
    }
    return { t: MSG.MAP, fresh: fresh ? 1 : 0, rows };
  }

  /** マップが変わっていれば、送るメッセージを返します。 @returns {object|null} */
  takeMapUpdate() {
    const change = this.core.takeMapChange();
    return change ? this.mapMessage(change === 2) : null;
  }

  /**
   * 今の様子をスナップショットにして返します（Game と同じ形）。
   * @returns {module:shared/protocol~Snapshot}
   */
  takeSnapshot() {
    const c = this.core;
    const events = [];
    for (let i = 0; i < c.eventCount(); i++) {
      const k = EVENTS[c.eventKind(i)];
      const e = { k };
      if (WITH_POS.has(k)) { e.x = c.eventX(i); e.y = c.eventY(i); }
      if (k === 'die') e.s = c.eventSlot(i);
      events.push(e);
    }
    c.clearEvents();
    const bullets = [], mines = [];
    for (let i = 0; i < c.maxBullets(); i++) if (c.bulletUsed(i)) bullets.push({ id: c.bulletId(i), x: c.bulletX(i), y: c.bulletY(i) });
    for (let i = 0; i < c.maxMines(); i++) {
      if (c.mineUsed(i)) mines.push({ id: c.mineId(i), x: c.mineX(i), y: c.mineY(i), warning: !!c.mineWarning(i), slot: c.mineSlot(i) });
    }
    return {
      time: c.getTime(),
      phase: this.phase,
      timer: c.getTimer(),
      roundWinnerId: this.idOfSlot(c.getRoundWinner()),
      championId: this.idOfSlot(c.getChampion()),
      players: this.players.map((p) => ({ id: p.id, name: p.name, slot: p.slot, score: p.slot >= 0 ? c.tankScore(p.slot) : 0, bot: p.bot })),
      tanks: this.participants().map((p) => ({
        id: p.id, x: c.tankX(p.slot), y: c.tankY(p.slot), a: c.tankA(p.slot), ta: c.tankTA(p.slot),
        alive: !!c.tankAlive(p.slot), ackSeq: p.inp.seq || 0,
      })),
      bullets,
      mines,
      events,
    };
  }
}
