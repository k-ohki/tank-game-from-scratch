/**
 * @file game/game.js（試合の進行と戦闘）のテストです。
 *
 * Game クラスは画面や通信を使わないので、こうしてテストの中で直接動かせます。
 * 「役割を分けておくとテストしやすい」の実例です。
 * 実行: `npm test`
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { TICK, TILE, COUNTDOWN_TIME, FIRE_COOLDOWN, TILE_CORK, TILE_FLOOR } from '../public/shared/constants.js';
import { MSG } from '../public/shared/protocol.js';
import { Game } from '../public/game/game.js';

/**
 * ゲームの時間を seconds 秒進めます。
 * @param {Game} game ゲーム
 * @param {number} seconds 秒数
 */
function run(game, seconds) {
  for (let i = 0; i < Math.round(seconds / TICK); i++) game.update(TICK);
}

/** 2人で対戦が始まった状態（カウントダウン終了後）を作ります。 */
function startDuel() {
  const game = new Game();
  const a = game.addPlayer('A');
  const b = game.addPlayer('B');
  game.handleMessage(a, { t: MSG.START });
  run(game, COUNTDOWN_TIME + TICK);
  const [pa, pb] = game.players;
  return { game, pa, pb };
}

test('ロビー中に参加すると、色番号が配られて戦車が置かれる', () => {
  const game = new Game();
  game.addPlayer('A');
  const p = game.players[0];
  assert.equal(p.slot, 0);
  assert.equal(p.alive, true);
  assert.equal(game.phase, 'lobby');
});

test('1人では試合を始められない', () => {
  const game = new Game();
  const a = game.addPlayer('A');
  game.handleMessage(a, { t: MSG.START });
  assert.equal(game.phase, 'lobby');
});

test('2人いればカウントダウンを経て対戦が始まる', () => {
  const { game } = startDuel();
  assert.equal(game.phase, 'playing');
});

test('撃った直後は待ち時間があり、連射できない', () => {
  const { game, pa } = startDuel();
  game.fire(pa);
  game.fire(pa);
  assert.equal(game.bullets.length, 1);
  run(game, FIRE_COOLDOWN + TICK);
  game.fire(pa);
  assert.equal(game.bullets.length, 2);
});

test('弾が当たると相手がやられ、残った人がラウンドに勝つ', () => {
  const { game, pa, pb } = startDuel();
  // A の右側、同じ行に B を置き、A は右（角度0）を向いて撃つ
  Object.assign(pa, { x: 60, y: 60, ta: 0 });
  Object.assign(pb, { x: 220, y: 60 });
  game.fire(pa);
  run(game, 1);
  assert.equal(pb.alive, false);
  assert.equal(game.phase, 'roundEnd');
  assert.equal(pa.score, 1);
});

test('地雷の爆発で、近くの戦車とコルクブロックが壊れる', () => {
  const game = new Game(); // ステージ1：(列11, 行3) がコルク
  game.addPlayer('A');
  game.addPlayer('B');
  const [pa, pb] = game.players;
  assert.equal(game.tiles[3][11], TILE_CORK);
  const mine = { id: 999, owner: pa.id, slot: pa.slot, x: 11 * TILE + 20, y: 4 * TILE + 20, t: 0, exploded: false };
  Object.assign(pb, { x: mine.x + 50, y: mine.y });
  game.mines.push(mine);
  game.explodeMine(mine);
  assert.equal(game.tiles[3][11], TILE_FLOOR);
  assert.equal(pb.alive, false);
});

test('人間が全員抜けると、CPUも片付けてロビーに戻る', () => {
  const game = new Game();
  const a = game.addPlayer('A');
  game.handleMessage(a, { t: MSG.BOT, add: true });
  game.handleMessage(a, { t: MSG.START });
  game.removePlayer(a);
  assert.equal(game.players.length, 0);
  assert.equal(game.phase, 'lobby');
});

test('届いた入力1つにつき、ちょうど1ステップだけ動く', () => {
  const game = new Game();
  const a = game.addPlayer('A');
  const p = game.players[0];
  p.a = 0; // 右向きにそろえる
  const x0 = p.x;
  for (let seq = 1; seq <= 3; seq++) game.handleMessage(a, { t: MSG.INPUT, seq, mx: 1, my: 0, aim: 0 });
  run(game, TICK * 10); // 時間が多く経っても、入力は3つしかない
  assert.equal(p.inp.seq, 3);
  assert.ok(Math.abs(p.x - (x0 + 3 * 120 * TICK)) < 1e-6, `3ステップ分だけ進む: ${p.x - x0}`);
});
