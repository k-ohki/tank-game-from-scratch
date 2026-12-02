/**
 * @file ゲームの「本体」です。誰がどこにいて、弾がどう飛び、誰が勝ったかを管理します。
 *
 * ★ポイント：このファイルは通信や画面のことを一切知りません。
 * - LAN版では、サーバー（server/main.js）がこれを動かして、結果を全員に送ります。
 * - 体験版では、ブラウザの中でこれを直接動かします。
 * 同じコードが両方で動くのは、役割をきちんと分けているおかげです。
 *
 * 【試合の流れ（フェーズ）】
 * ```
 * lobby（練習） → countdown（3,2,1） → playing（対戦） → roundEnd（勝者表示）
 *                        ↑______________________________________|
 *                  誰かが5勝したら → gameOver（優勝表示） → lobby へ
 * ```
 *
 * @module game/game
 */

import {
  WIDTH, HEIGHT, TICK, TILE, TILE_CORK, TILE_FLOOR,
  TANK_HALF, MUZZLE_DISTANCE,
  BULLET_SPEED, BULLET_RADIUS, MAX_BOUNCE, MAX_BULLETS, FIRE_COOLDOWN, BOT_MAX_BULLETS, BOT_FIRE_COOLDOWN,
  MAX_MINES, MINE_FUSE, MINE_BLAST_RADIUS, MINE_TRIGGER_DISTANCE, MINE_ARM_TIME, MINE_WARN_TIME,
  MAX_PLAYERS, WIN_SCORE, RESPAWN_TIME, COUNTDOWN_TIME, ROUND_END_TIME, GAME_OVER_TIME,
} from '../shared/constants.js';
import { MAPS, loadMap } from '../shared/maps.js';
import { isSolidAt, moveTank, driveTank, stepBullet } from '../shared/physics.js';
import { MSG, readInput, toNumber } from '../shared/protocol.js';
import { thinkBot } from './bot.js';

/**
 * プレイヤーから届く操作1回分。
 * @typedef {object} InputCommand
 * @property {number} mx 移動入力の横成分（-1〜1）
 * @property {number} my 移動入力の縦成分（-1〜1）
 * @property {number} aim 砲塔の向き（ラジアン）
 * @property {number} seq 通し番号。何番目の操作まで処理したかを返すのに使います。
 */

/**
 * プレイヤー1人分（CPUも含む）のデータ。
 * @typedef {object} Player
 * @property {number} id 一人ひとりに付く番号
 * @property {string} name 表示名
 * @property {boolean} bot CPUなら true
 * @property {number} slot 色とスタート位置の番号（0〜3）。観戦中は -1
 * @property {number} score 勝ったラウンド数
 * @property {number} x 戦車の横位置
 * @property {number} y 戦車の縦位置
 * @property {number} a 車体の向き
 * @property {number} ta 砲塔の向き
 * @property {boolean} alive 生きているか
 * @property {number} cool 次に撃てるまでの残り時間
 * @property {number} respawn 復活までの残り時間（ロビーのみ）
 * @property {InputCommand} inp 今使っている入力
 * @property {InputCommand[]} queue まだ処理していない入力の行列（人間のみ）
 * @property {object|null} ai CPUの考えごとメモ（CPUのみ）
 */

/**
 * 飛んでいる弾。
 * @typedef {object} Bullet
 * @property {number} id 番号
 * @property {number} owner 撃った人の id
 * @property {number} x 横位置
 * @property {number} y 縦位置
 * @property {number} vx 横の速度
 * @property {number} vy 縦の速度
 * @property {number} bounces 跳ね返った回数
 * @property {number} age 撃ってからの秒数
 * @property {boolean} [dead] 消える予定なら true
 */

/**
 * 置かれた地雷。
 * @typedef {object} Mine
 * @property {number} id 番号
 * @property {number} owner 置いた人の id
 * @property {number} slot 置いた人の色番号
 * @property {number} x 横位置
 * @property {number} y 縦位置
 * @property {number} t 置いてからの秒数
 * @property {boolean} exploded 爆発済みなら true
 */

/** 2点間の距離。 @private */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * ゲーム1つ分を表すクラスです。
 *
 * 使い方の流れ：
 * 1. `new Game()` で作る
 * 2. `addPlayer()` で参加させる
 * 3. 1秒に60回 `update()` を呼んで時間を進める
 * 4. そのたびに `takeSnapshot()` で今の様子を取り出して画面側へ送る
 *
 * @example
 * const game = new Game();
 * const id = game.addPlayer('たろう');
 * game.handleMessage(id, { t: MSG.BOT, add: true }); // CPUを追加
 * game.handleMessage(id, { t: MSG.START });         // 試合開始
 * setInterval(() => { game.update(1 / 60); send(encodeSnapshot(game.takeSnapshot())); }, 1000 / 60);
 */
export class Game {
  constructor() {
    /** 参加者全員（観戦者・CPUを含む）。 @type {Player[]} */
    this.players = [];
    /** 飛んでいる弾。 @type {Bullet[]} */
    this.bullets = [];
    /** 置かれている地雷。 @type {Mine[]} */
    this.mines = [];
    /** 次の送信で画面に知らせる出来事。 @type {module:shared/protocol~GameEvent[]} */
    this.events = [];
    /** 今のフェーズ（`lobby` / `countdown` / `playing` / `roundEnd` / `gameOver`）。 */
    this.phase = 'lobby';
    /** フェーズの残り時間（秒）。 */
    this.timer = 0;
    /** 直前のラウンドの勝者（引き分けなら null）。 @type {Player|null} */
    this.roundWinner = null;
    /** 優勝者。 @type {Player|null} */
    this.champion = null;
    /** ゲーム開始からの経過時間（秒）。画面側が時刻合わせに使います。 */
    this.time = 0;
    /** 番号を配るためのカウンター。 @private */
    this.nextId = 1;
    /** 今のステージ番号。 */
    this.mapIndex = 0;
    /** マス目。 @type {string[][]} */
    this.tiles = [];
    /** スタート位置。 @type {module:shared/maps~Point[]} */
    this.spawns = [];
    /** マップが変わった（送り直しが必要）なら true。 @private */
    this.mapChanged = false;
    /** 新しいラウンドでマップを読み直したなら true（床の跡を消す合図）。 @private */
    this.mapIsFresh = false;
    this.useMap(0);
  }

  // ─────────────── 参加・退出 ───────────────

  /**
   * 試合に出ている（色番号を持っている）プレイヤーだけを返します。
   * @returns {Player[]}
   */
  participants() {
    return this.players.filter((p) => p.slot >= 0);
  }

  /**
   * 空いている色番号（0〜3）を探します。
   * @returns {number} 空き番号。満員なら -1
   */
  freeSlot() {
    for (let s = 0; s < MAX_PLAYERS; s++) {
      if (!this.players.some((p) => p.slot === s)) return s;
    }
    return -1;
  }

  /**
   * 新しいプレイヤーのデータを作ります（まだ参加はさせません）。
   * @param {string} name 名前
   * @param {boolean} bot CPUなら true
   * @returns {Player}
   * @private
   */
  createPlayer(name, bot) {
    return {
      id: this.nextId++, name, bot, slot: -1, score: 0,
      x: 0, y: 0, a: 0, ta: 0, alive: false, cool: 0, respawn: 0,
      inp: { mx: 0, my: 0, aim: 0, seq: 0 }, queue: [], ai: null,
    };
  }

  /**
   * 人間のプレイヤーを参加させます。
   * ロビー中で空きがあれば試合の参加者に、そうでなければ観戦者になります。
   * @param {string} name 名前
   * @returns {number} 参加したプレイヤーの id
   */
  addPlayer(name) {
    const p = this.createPlayer(name, false);
    this.players.push(p);
    if (this.phase === 'lobby') {
      const slot = this.freeSlot();
      if (slot >= 0) { p.slot = slot; this.spawnTank(p); }
    }
    return p.id;
  }

  /**
   * プレイヤーを退出させます（通信が切れたときなど）。
   * 人間がいなくなったら、CPUも片付けてロビーに戻します。
   * @param {number} id 退出するプレイヤーの id
   */
  removePlayer(id) {
    this.players = this.players.filter((p) => p.id !== id);
    if (!this.players.some((p) => !p.bot)) {
      this.players = [];
      this.returnToLobby();
      return;
    }
    if (this.phase === 'lobby') this.fillEmptySlots();
    else if (this.participants().length < 2) this.returnToLobby();
  }

  /**
   * 空いた色番号に、観戦中の人を入れます。
   * @private
   */
  fillEmptySlots() {
    for (const p of this.players) {
      if (p.slot >= 0) continue;
      const slot = this.freeSlot();
      if (slot < 0) break;
      p.slot = slot;
      this.spawnTank(p);
    }
  }

  // ─────────────── 画面側からの操作 ───────────────

  /**
   * 画面側から届いたメッセージを処理します。
   *
   * | 種類（`msg.t`）| 意味                     |
   * |---------------|--------------------------|
   * | `MSG.INPUT`   | 移動と照準の入力          |
   * | `MSG.FIRE`    | 弾を撃つ                 |
   * | `MSG.MINE`    | 地雷を置く               |
   * | `MSG.START`   | 試合を始める（ロビー中）  |
   * | `MSG.BOT`     | CPUを追加/削除（ロビー中）|
   *
   * @param {number} id 送ってきたプレイヤーの id
   * @param {object} msg メッセージ（`t` に種類が入っています）
   */
  handleMessage(id, msg) {
    const p = this.players.find((pl) => pl.id === id);
    if (!p) return;
    switch (msg.t) {
      case MSG.INPUT:
        // 入力はすぐ使わず行列に並べ、update() で1つずつ処理します（予測と一致させるため）
        p.queue.push(readInput(msg));
        if (p.queue.length > 40) p.queue.splice(0, p.queue.length - 40); // 溜まりすぎたら古いものを捨てる
        break;
      case MSG.FIRE:
        if (typeof msg.aim === 'number') {
          p.inp.aim = toNumber(msg.aim);
          if (this.phase !== 'countdown') p.ta = p.inp.aim;
        }
        this.fire(p);
        break;
      case MSG.MINE:
        this.layMine(p);
        break;
      case MSG.START:
        if (this.phase === 'lobby') this.startMatch();
        break;
      case MSG.BOT:
        if (this.phase !== 'lobby') return;
        if (msg.add) this.addBot();
        else this.removeBot();
        break;
    }
  }

  /** CPUを1台追加します（空きがあれば）。 */
  addBot() {
    const slot = this.freeSlot();
    if (slot < 0) return;
    const bot = this.createPlayer('CPU', true);
    bot.slot = slot;
    this.players.push(bot);
    this.spawnTank(bot);
  }

  /** 最後に追加したCPUを1台外します。 */
  removeBot() {
    const bots = this.players.filter((p) => p.bot);
    if (bots.length) this.players = this.players.filter((p) => p !== bots[bots.length - 1]);
  }

  // ─────────────── マップと試合の進行 ───────────────

  /**
   * ステージを読み込みます。
   * @param {number} index ステージ番号
   */
  useMap(index) {
    this.mapIndex = index;
    const { tiles, spawns } = loadMap(index);
    this.tiles = tiles;
    this.spawns = spawns;
    this.mapChanged = true;
    this.mapIsFresh = true;
  }

  /**
   * 戦車をスタート位置に置いて、生き返らせます。
   * 最初は砲塔をフィールドの中央に向けておきます。
   * @param {Player} p プレイヤー
   */
  spawnTank(p) {
    const sp = this.spawns[p.slot];
    p.x = sp.x;
    p.y = sp.y;
    p.a = p.ta = p.inp.aim = Math.atan2(HEIGHT / 2 - sp.y, WIDTH / 2 - sp.x);
    p.alive = true;
    p.cool = 0;
    p.ai = null;
    p.queue.length = 0;
  }

  /** 試合を始めます（参加者が2人以上のとき）。スコアは0に戻します。 */
  startMatch() {
    if (this.participants().length < 2) return;
    for (const p of this.players) p.score = 0;
    this.champion = null;
    this.mapIndex = -1; // startRound で +1 されて最初のステージになる
    this.startRound();
  }

  /** 次のステージでラウンドを始め、カウントダウンに入ります。 */
  startRound() {
    this.useMap((this.mapIndex + 1) % MAPS.length);
    this.bullets = [];
    this.mines = [];
    for (const p of this.players) { p.alive = false; p.inp.mx = p.inp.my = 0; }
    for (const p of this.participants()) this.spawnTank(p);
    this.phase = 'countdown';
    this.timer = COUNTDOWN_TIME;
    this.roundWinner = null;
  }

  /** ロビー（練習モード）に戻します。観戦していた人も空きがあれば参加者にします。 */
  returnToLobby() {
    this.phase = 'lobby';
    this.champion = null;
    this.roundWinner = null;
    this.bullets = [];
    this.mines = [];
    this.useMap(0);
    for (const p of this.players) p.alive = false;
    this.fillEmptySlots();
    for (const p of this.participants()) this.spawnTank(p);
  }

  /**
   * 生き残りが1人以下になったらラウンドを終わらせ、勝者に1点入れます。
   * @private
   */
  checkRoundEnd() {
    const alive = this.participants().filter((p) => p.alive);
    if (alive.length > 1) return;
    this.roundWinner = alive[0] || null;
    if (this.roundWinner) this.roundWinner.score++;
    if (this.roundWinner && this.roundWinner.score >= WIN_SCORE) {
      this.phase = 'gameOver';
      this.champion = this.roundWinner;
      this.timer = GAME_OVER_TIME;
      this.events.push({ k: 'champ' });
    } else {
      this.phase = 'roundEnd';
      this.timer = ROUND_END_TIME;
      this.events.push({ k: 'end' });
    }
  }

  // ─────────────── 戦闘 ───────────────

  /** 今、撃ったり置いたりできるフェーズか。 @private */
  canAct() {
    return this.phase === 'playing' || this.phase === 'lobby';
  }

  /**
   * 弾を撃ちます。撃てない条件（やられている・待ち時間中・弾数オーバー・砲口が壁の中）なら何もしません。
   * @param {Player} p 撃つプレイヤー
   */
  fire(p) {
    if (!p.alive || !this.canAct() || p.cool > 0) return;
    const limit = p.bot ? BOT_MAX_BULLETS : MAX_BULLETS;
    if (this.bullets.filter((b) => b.owner === p.id).length >= limit) return;
    // 砲口の位置から撃ち出します
    const x = p.x + Math.cos(p.ta) * MUZZLE_DISTANCE;
    const y = p.y + Math.sin(p.ta) * MUZZLE_DISTANCE;
    if (isSolidAt(this.tiles, x, y)) return;
    this.bullets.push({
      id: this.nextId++, owner: p.id, x, y,
      vx: Math.cos(p.ta) * BULLET_SPEED, vy: Math.sin(p.ta) * BULLET_SPEED, bounces: 0, age: 0,
    });
    p.cool = p.bot ? BOT_FIRE_COOLDOWN : FIRE_COOLDOWN;
    this.events.push({ k: 'shot', x, y });
  }

  /**
   * 足元に地雷を置きます（1人2個まで、他の地雷のすぐ近くには置けません）。
   * @param {Player} p 置くプレイヤー
   */
  layMine(p) {
    if (!p.alive || !this.canAct()) return;
    if (this.mines.filter((m) => m.owner === p.id).length >= MAX_MINES) return;
    if (this.mines.some((m) => dist(m, p) < 20)) return;
    this.mines.push({ id: this.nextId++, owner: p.id, slot: p.slot, x: p.x, y: p.y, t: 0, exploded: false });
    this.events.push({ k: 'mine' });
  }

  /**
   * 戦車をやられた状態にします。
   * @param {Player} p やられたプレイヤー
   */
  killTank(p) {
    if (!p.alive) return;
    p.alive = false;
    p.respawn = RESPAWN_TIME;
    this.events.push({ k: 'die', x: p.x, y: p.y, s: p.slot });
  }

  /**
   * 地雷を爆発させます。
   * 範囲内の戦車・弾・コルクブロックを壊し、近くの地雷も連鎖して爆発させます。
   * （自分で自分を呼ぶ「再帰」という書き方で連鎖を表現しています）
   * @param {Mine} m 爆発する地雷
   */
  explodeMine(m) {
    if (m.exploded) return; // 同じ地雷が2回爆発しないように
    m.exploded = true;
    const R = MINE_BLAST_RADIUS;
    this.events.push({ k: 'boom', x: m.x, y: m.y });

    for (const p of this.participants()) if (p.alive && dist(p, m) < R) this.killTank(p);

    // 範囲内のコルクブロックを床に変える
    for (let r = Math.floor((m.y - R) / TILE); r <= Math.floor((m.y + R) / TILE); r++) {
      for (let c = Math.floor((m.x - R) / TILE); c <= Math.floor((m.x + R) / TILE); c++) {
        if (this.tiles[r]?.[c] !== TILE_CORK) continue;
        const cx = c * TILE + TILE / 2, cy = r * TILE + TILE / 2;
        if (Math.hypot(cx - m.x, cy - m.y) < R + TILE * 0.35) {
          this.tiles[r][c] = TILE_FLOOR;
          this.mapChanged = true;
        }
      }
    }
    for (const b of this.bullets) if (Math.hypot(b.x - m.x, b.y - m.y) < R) b.dead = true;
    for (const other of this.mines) if (!other.exploded && dist(other, m) < R) this.explodeMine(other);
  }

  /**
   * すべての弾を進め、壁・弾どうし・戦車・地雷との当たりを調べます。
   * @param {number} dt 進める時間（秒）
   * @private
   */
  updateBullets(dt) {
    // 1. 移動と跳ね返り
    for (const b of this.bullets) {
      b.age += dt;
      const n = stepBullet(this.tiles, b, dt);
      for (let i = 0; i < n; i++) {
        b.bounces++;
        if (b.bounces <= MAX_BOUNCE) this.events.push({ k: 'bnc' });
      }
      if (b.bounces > MAX_BOUNCE) {
        b.dead = true;
        this.events.push({ k: 'pop', x: b.x, y: b.y });
      }
    }
    // 2. 弾どうしがぶつかったら両方消える
    for (let i = 0; i < this.bullets.length; i++) {
      for (let j = i + 1; j < this.bullets.length; j++) {
        const a = this.bullets[i], c = this.bullets[j];
        if (a.dead || c.dead) continue;
        if (Math.hypot(a.x - c.x, a.y - c.y) < BULLET_RADIUS * 2 + 2) {
          a.dead = c.dead = true;
          this.events.push({ k: 'pop', x: a.x, y: a.y });
        }
      }
    }
    // 3. 戦車や地雷に当たったか
    for (const b of this.bullets) {
      if (b.dead) continue;
      for (const p of this.participants()) {
        if (!p.alive) continue;
        // 撃った直後は自分には当たらない（砲口から出た瞬間に自爆しないように）
        if (p.id === b.owner && b.age < 0.3 && b.bounces === 0) continue;
        if (dist(p, b) < TANK_HALF + BULLET_RADIUS) { b.dead = true; this.killTank(p); break; }
      }
      if (b.dead) continue;
      for (const m of this.mines) {
        if (!m.exploded && dist(m, b) < 12) { b.dead = true; this.explodeMine(m); break; }
      }
    }
    // 4. 消えた弾を取り除く
    this.bullets = this.bullets.filter((b) => !b.dead);
  }

  /**
   * 地雷の時間を進め、時間切れや敵の接近で爆発させます。
   * @param {number} dt 進める時間（秒）
   * @private
   */
  updateMines(dt) {
    for (const m of this.mines) {
      if (m.exploded) continue;
      m.t += dt;
      if (m.t >= MINE_FUSE) { this.explodeMine(m); continue; }
      if (m.t < MINE_ARM_TIME) continue;
      for (const p of this.participants()) {
        if (p.alive && p.id !== m.owner && dist(p, m) < MINE_TRIGGER_DISTANCE) { this.explodeMine(m); break; }
      }
    }
    this.mines = this.mines.filter((m) => !m.exploded);
  }

  /**
   * 戦車どうしが重なっていたら、お互いを押し離します。
   * @private
   */
  separateTanks() {
    const alive = this.participants().filter((p) => p.alive);
    for (let i = 0; i < alive.length; i++) {
      for (let j = i + 1; j < alive.length; j++) {
        const a = alive[i], b = alive[j];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = TANK_HALF * 2;
        if (d >= min || d < 0.01) continue;
        const push = (min - d) / 2, nx = dx / d, ny = dy / d;
        moveTank(this.tiles, a, -nx * push, 0); moveTank(this.tiles, a, 0, -ny * push);
        moveTank(this.tiles, b, nx * push, 0); moveTank(this.tiles, b, 0, ny * push);
      }
    }
  }

  /**
   * 人間のプレイヤーの入力を、行列から取り出して処理します。
   *
   * ★「入力1つにつき1回だけ動かす」のがポイントです。
   * ブラウザ側も同じルールで予測しているので、位置がぴったり一致します。
   * 通信の都合で入力が溜まったときは、少し多めに処理して追いつきます。
   *
   * @param {Player} p プレイヤー
   * @private
   */
  applyQueuedInputs(p) {
    const count = p.queue.length > 2 ? Math.min(p.queue.length - 1, 4) : Math.min(1, p.queue.length);
    for (let i = 0; i < count; i++) {
      p.inp = p.queue.shift();
      driveTank(this.tiles, p, p.inp.mx, p.inp.my, TICK);
    }
    p.ta = p.inp.aim;
  }

  // ─────────────── 時間を進める ───────────────

  /**
   * ゲームの時間を dt 秒進めます。1秒間に60回呼ばれます。
   * @param {number} dt 進める時間（秒）。ふつうは 1/60
   */
  update(dt) {
    this.time += dt;

    // カウントダウン中：動けないが、砲塔の向きだけは変えられる
    if (this.phase === 'countdown') {
      for (const p of this.participants()) {
        if (p.bot) continue;
        if (p.queue.length) { p.inp = p.queue[p.queue.length - 1]; p.queue.length = 0; }
        p.ta = p.inp.aim;
      }
      this.timer -= dt;
      if (this.timer <= 0) { this.phase = 'playing'; this.events.push({ k: 'go' }); }
      return;
    }

    // 勝者・優勝の表示中：時間が来たら次へ
    if (this.phase === 'roundEnd' || this.phase === 'gameOver') {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.phase === 'roundEnd') this.startRound();
        else this.returnToLobby();
      }
      return;
    }

    // ロビー（練習）または対戦中
    for (const p of this.participants()) {
      if (!p.alive) {
        // ロビーではやられても少し待てば復活
        if (this.phase === 'lobby') { p.respawn -= dt; if (p.respawn <= 0) this.spawnTank(p); }
        continue;
      }
      if (p.bot) {
        if (this.phase === 'playing') thinkBot(this, p, dt);
        else p.inp.mx = p.inp.my = 0; // ロビーではCPUは待機
        driveTank(this.tiles, p, p.inp.mx, p.inp.my, dt);
      } else {
        this.applyQueuedInputs(p);
      }
      p.cool -= dt;
    }
    this.separateTanks();
    this.updateBullets(dt);
    this.updateMines(dt);
    if (this.phase === 'playing') this.checkRoundEnd();
  }

  // ─────────────── 画面側へ送るデータ ───────────────

  /**
   * マップのメッセージ。
   * @typedef {object} MapMessage
   * @property {string} t 種類（`MSG.MAP`）
   * @property {number} fresh 新しいラウンドなら 1（床の跡を消す合図）
   * @property {string[]} rows マップの各行の文字列
   */

  /**
   * 今のマップを、画面側へ送る形にします。
   * @param {boolean} fresh 新しいラウンドかどうか
   * @returns {MapMessage}
   */
  mapMessage(fresh) {
    return { t: MSG.MAP, fresh: fresh ? 1 : 0, rows: this.tiles.map((r) => r.join('')) };
  }

  /**
   * マップが変わっていれば、送るべきメッセージを返します（変わっていなければ null）。
   * @returns {MapMessage|null}
   */
  takeMapUpdate() {
    if (!this.mapChanged) return null;
    const msg = this.mapMessage(this.mapIsFresh);
    this.mapChanged = this.mapIsFresh = false;
    return msg;
  }

  /**
   * 今の様子をスナップショットにして返します。出来事のリストはここで空になります。
   *
   * ここでは名前で読める形のまま返します。送るために小さく詰めるのは
   * shared/protocol.js の `encodeSnapshot()` の仕事です（役割分担）。
   *
   * @returns {module:shared/protocol~Snapshot}
   */
  takeSnapshot() {
    const snap = {
      time: this.time,
      phase: this.phase,
      timer: this.timer,
      roundWinnerId: this.roundWinner ? this.roundWinner.id : 0,
      championId: this.champion ? this.champion.id : 0,
      players: this.players.map((p) => ({ id: p.id, name: p.name, slot: p.slot, score: p.score, bot: p.bot })),
      tanks: this.participants().map((p) => ({ id: p.id, x: p.x, y: p.y, a: p.a, ta: p.ta, alive: p.alive, ackSeq: p.inp.seq || 0 })),
      bullets: this.bullets.map((b) => ({ id: b.id, x: b.x, y: b.y })),
      mines: this.mines.map((m) => ({ id: m.id, x: m.x, y: m.y, warning: m.t > MINE_FUSE - MINE_WARN_TIME, slot: m.slot })),
      events: this.events,
    };
    this.events = [];
    return snap;
  }
}
