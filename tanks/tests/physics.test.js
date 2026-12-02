/**
 * @file shared/physics.js（動きと当たり判定）のテストです。
 *
 * テストは「この入力なら、この結果になるはず」を書いておき、自動で確かめる仕組みです。
 * コードを直したときに、前は動いていたものが壊れていないかを一瞬で確認できます。
 * 実行: `npm test`
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { TILE, TANK_HALF, TANK_SPEED, TANK_TURN_SPEED, TICK } from '../public/shared/constants.js';
import { loadMap } from '../public/shared/maps.js';
import { angleDiff, isSolidAt, moveTank, driveTank, stepBullet, traceBulletPath } from '../public/shared/physics.js';

const { tiles } = loadMap(0);
/** 小数の計算は誤差が出るので「ほぼ等しい」で比べます。 */
const near = (actual, expected, eps = 1e-6) => assert.ok(Math.abs(actual - expected) < eps, `${actual} ≒ ${expected}`);

test('angleDiff は1周をまたいでも近いほうの差を返す', () => {
  near(angleDiff(0.1, Math.PI * 2 - 0.1), 0.2);
  near(angleDiff(Math.PI * 2 - 0.1, 0.1), -0.2);
});

test('フィールドの外は壁として扱う', () => {
  assert.equal(isSolidAt(tiles, -5, 100), true);
  assert.equal(isSolidAt(tiles, 60, 60), false); // スタート位置は床
});

test('moveTank は壁にめり込まず、手前で止まる', () => {
  const tank = { x: 60, y: 60, a: 0 };
  moveTank(tiles, tank, -30, 0); // 左の壁（x=40まで）に向かって動かす
  near(tank.x, TILE + TANK_HALF, 0.01);
});

test('driveTank: 向いている方向へは、そのまま速さぶん進む', () => {
  const tank = { x: 60, y: 60, a: 0 };
  driveTank(tiles, tank, 1, 0, TICK);
  near(tank.x, 60 + TANK_SPEED * TICK);
  near(tank.y, 60);
});

test('driveTank: 向きが大きく違うときは、進まずに旋回だけする', () => {
  const tank = { x: 100, y: 100, a: 0 };
  driveTank(tiles, tank, 0, -1, TICK); // 上へ行きたい
  near(tank.a, -TANK_TURN_SPEED * TICK);
  near(tank.x, 100);
  near(tank.y, 100);
});

test('driveTank: 真後ろへはバックで進む（向きは変えない）', () => {
  const tank = { x: 100, y: 100, a: 0 };
  driveTank(tiles, tank, -1, 0, TICK);
  near(tank.a, 0);
  near(tank.x, 100 - TANK_SPEED * TICK);
});

test('stepBullet: 壁に当たると速度が反転し、跳ね返り回数を返す', () => {
  const bullet = { x: 46, y: 60, vx: -270, vy: 0 };
  const bounces = stepBullet(tiles, bullet, TICK);
  assert.equal(bounces, 1);
  assert.ok(bullet.vx > 0, '右向きに変わる');
});

test('traceBulletPath: 壁で跳ね返った後は逆向きに進む', () => {
  const points = [];
  traceBulletPath(tiles, 100, 60, Math.PI, { maxBounce: 1, maxLength: 200 }, (x, y, len, bounces) => {
    points.push({ x, bounces });
  });
  const after = points.filter((p) => p.bounces === 1);
  assert.ok(after.length > 2, '跳ね返った後の点がある');
  assert.ok(after[after.length - 1].x > after[0].x, '跳ね返った後は右へ進む');
});
