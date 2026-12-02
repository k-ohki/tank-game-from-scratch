/**
 * @file CPU（コンピューターが動かす戦車）の考え方です。
 *
 * CPUは毎フレーム、次の3つを考えます。
 * 1. **狙う**：一番近い敵に、まっすぐ or 壁に1回跳ね返して当たる角度を探す
 * 2. **よける**：自分に向かってくる弾があれば、横へ逃げる
 * 3. **動く**：ときどき向きを変えながら歩き回る。たまに地雷も置く
 *
 * 人間と同じく「入力（mx, my）を決める」だけで、実際の移動はゲーム本体が行います。
 *
 * @module game/bot
 */

import { MUZZLE_DISTANCE, TANK_HALF } from '../shared/constants.js';
import { clamp, angleDiff, isSolidAt, tankHitsWall, traceBulletPath } from '../shared/physics.js';

/**
 * CPUの考えごとメモ。
 * @typedef {object} BotMemory
 * @property {number} dir 歩いている方向
 * @property {number} dirTimer 方向を変えるまでの残り時間
 * @property {number} thinkTimer 次に狙いを考え直すまでの残り時間
 * @property {number} wantAim 向けたい砲塔の角度
 * @property {boolean} wantFire 撃ちたいかどうか
 * @property {number} mineTimer 次に地雷を置くまでの残り時間
 * @property {boolean} stop 立ち止まり中か
 * @property {number} stuck 動けていない時間（壁に引っかかったとき用）
 * @property {number} lastX 前回の位置（横）
 * @property {number} lastY 前回の位置（縦）
 */

/**
 * 角度 angle で撃ったら target に当たるかを、弾道シミュレーションで調べます。
 * 自分に跳ね返ってくる角度は「当たらない」扱いにします。
 * @param {module:game/game.Game} game ゲーム
 * @param {module:game/game~Player} self 撃つCPU
 * @param {module:game/game~Player} target 狙う相手
 * @param {number} angle 撃つ角度
 * @param {number} maxBounce 何回の跳ね返りまで考えるか
 * @returns {boolean} 当たるなら true
 */
export function shotWouldHit(game, self, target, angle, maxBounce) {
  const sx = self.x + Math.cos(angle) * MUZZLE_DISTANCE;
  const sy = self.y + Math.sin(angle) * MUZZLE_DISTANCE;
  if (isSolidAt(game.tiles, sx, sy)) return false;
  const result = traceBulletPath(game.tiles, sx, sy, angle, { maxBounce, maxLength: 750 }, (x, y, len) => {
    if (len > 40 && Math.hypot(x - self.x, y - self.y) < TANK_HALF + 8) return false; // 自分に当たる
    if (Math.hypot(x - target.x, y - target.y) < 15) return true;                     // 相手に当たる
    return undefined;                                                                 // まだ分からない
  });
  return result === true;
}

/**
 * 一番近い、生きている敵を探します。
 * @param {module:game/game.Game} game ゲーム
 * @param {module:game/game~Player} self 自分
 * @returns {{target: module:game/game~Player|null, distance: number}}
 */
function findNearestEnemy(game, self) {
  let target = null, distance = Infinity;
  for (const o of game.participants()) {
    if (o === self || !o.alive) continue;
    const d = Math.hypot(o.x - self.x, o.y - self.y);
    if (d < distance) { distance = d; target = o; }
  }
  return { target, distance };
}

/**
 * 自分に向かってくる弾があれば、よける方向を返します。
 *
 * 弾の進む線と自分との「横方向の距離」が近ければ危険と判断し、
 * 弾の進行方向に対して直角（90°）の向きへ逃げます。
 *
 * @param {module:game/game.Game} game ゲーム
 * @param {module:game/game~Player} self 自分
 * @returns {{x: number, y: number}|null} 逃げる方向。危険がなければ null
 */
function findDodgeDirection(game, self) {
  for (const b of game.bullets) {
    const rx = self.x - b.x, ry = self.y - b.y;
    if (Math.hypot(rx, ry) > 150) continue;
    const speed = Math.hypot(b.vx, b.vy), ux = b.vx / speed, uy = b.vy / speed;
    if (rx * ux + ry * uy <= 0) continue;   // 弾は遠ざかっている
    const side = rx * uy - ry * ux;           // 弾の線からの横のずれ
    if (Math.abs(side) < 28) {
      const s = side >= 0 ? 1 : -1;
      return { x: -uy * s, y: ux * s };
    }
  }
  return null;
}

/**
 * CPUを1フレーム分考えさせ、入力（`bot.inp.mx`, `bot.inp.my`）と砲塔の向きを決めます。
 * @param {module:game/game.Game} game ゲーム
 * @param {module:game/game~Player} bot 考えるCPU
 * @param {number} dt 経過時間（秒）
 */
export function thinkBot(game, bot, dt) {
  /** @type {BotMemory} */
  const ai = bot.ai || (bot.ai = {
    dir: Math.random() * Math.PI * 2, dirTimer: 0, thinkTimer: 0, wantAim: bot.ta, wantFire: false,
    mineTimer: 5 + Math.random() * 6, stop: false, stuck: 0, lastX: bot.x, lastY: bot.y,
  });
  ai.dirTimer -= dt;
  ai.thinkTimer -= dt;
  ai.mineTimer -= dt;
  const { target, distance } = findNearestEnemy(game, bot);

  // ── 1. 狙う（重い計算なので、0.1〜0.2秒に1回だけ考える）──
  if (ai.thinkTimer <= 0) {
    ai.thinkTimer = 0.12 + Math.random() * 0.12;
    ai.wantFire = false;
    if (target) {
      const direct = Math.atan2(target.y - bot.y, target.x - bot.x);
      if (shotWouldHit(game, bot, target, direct, 0)) {
        // まっすぐ当たる！少しだけ狙いをぶらして人間らしく
        ai.wantAim = direct + (Math.random() - 0.5) * 0.1;
        ai.wantFire = true;
      } else {
        // 壁に跳ね返せば当たる角度を、24方向から探す
        const offset = Math.random() * Math.PI * 2;
        for (let k = 0; k < 24; k++) {
          const a = offset + (k / 24) * Math.PI * 2;
          if (shotWouldHit(game, bot, target, a, 1)) { ai.wantAim = a; ai.wantFire = true; break; }
        }
        if (!ai.wantFire) ai.wantAim = direct; // 見つからなければ相手の方を向いておく
      }
    }
  }
  // 砲塔はゆっくり回す（一瞬で向くと強すぎるので）
  const aimDiff = angleDiff(ai.wantAim, bot.ta);
  bot.ta += clamp(aimDiff, -3 * dt, 3 * dt);
  if (ai.wantFire && Math.abs(aimDiff) < 0.08 && Math.random() < dt * 2.5) game.fire(bot);

  // ── 2. よける ──
  const dodge = findDodgeDirection(game, bot);
  if (dodge) {
    bot.inp.mx = dodge.x;
    bot.inp.my = dodge.y;
  } else {
    // ── 3. 歩き回る ──
    const moved = Math.hypot(bot.x - ai.lastX, bot.y - ai.lastY);
    ai.stuck = !ai.stop && moved < 0.3 ? ai.stuck + dt : 0;
    if (ai.dirTimer <= 0 || ai.stuck > 0.6) {
      ai.stuck = 0;
      ai.stop = Math.random() < 0.2; // ときどき立ち止まる
      for (let k = 0; k < 10; k++) {
        const a = Math.random() * Math.PI * 2;
        // 少し先が壁でない方向を選ぶ
        if (!tankHitsWall(game.tiles, bot.x + Math.cos(a) * 30, bot.y + Math.sin(a) * 30)) { ai.dir = a; break; }
      }
      ai.dirTimer = 0.8 + Math.random() * 1.8;
    }
    bot.inp.mx = ai.stop ? 0 : Math.cos(ai.dir);
    bot.inp.my = ai.stop ? 0 : Math.sin(ai.dir);
  }
  ai.lastX = bot.x;
  ai.lastY = bot.y;

  // 敵が近いと、たまに地雷を置く
  if (ai.mineTimer <= 0 && target && distance < 220) {
    game.layMine(bot);
    ai.mineTimer = 7 + Math.random() * 7;
  }
}
