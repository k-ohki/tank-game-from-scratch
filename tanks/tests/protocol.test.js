/**
 * @file shared/protocol.js（通信データの形）と、予測の一致のテストです。
 * 実行: `npm test`
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { TICK } from '../public/shared/constants.js';
import { MSG, encodeSnapshot, decodeSnapshot, readInput, cleanName } from '../public/shared/protocol.js';
import { Game } from '../public/game/game.js';
import { Predictor } from '../public/js/prediction.js';

test('スナップショットは、詰めて戻すと同じ内容になる（小数は丸められる）', () => {
  const game = new Game();
  game.addPlayer('A');
  game.addBot();
  const original = game.takeSnapshot();
  // 通信と同じように、文字列にしてから戻す
  const decoded = decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(original))));
  assert.equal(decoded.phase, 'lobby');
  assert.deepEqual(decoded.players, original.players);
  assert.equal(decoded.tanks.length, 2);
  assert.ok(Math.abs(decoded.tanks[0].x - original.tanks[0].x) < 0.01);
  assert.equal(decoded.tanks[0].alive, true);
});

test('おかしな入力は安全な値にそろえる', () => {
  assert.deepEqual(readInput({ mx: 5, my: 'abc', aim: NaN, seq: 7 }), { mx: 1, my: 0, aim: 0, seq: 7 });
});

test('名前から HTML の記号を取り除き、10文字までにする', () => {
  assert.equal(cleanName('<b>たろう</b>'), 'bたろう/b');
  assert.equal(cleanName('あいうえおかきくけこさしす'), 'あいうえおかきくけこ');
  assert.equal(cleanName(''), 'プレイヤー');
});

test('ブラウザの予測とサーバーの計算は、同じ入力なら同じ位置になる', () => {
  // サーバー側
  const game = new Game();
  const id = game.addPlayer('A');
  // ブラウザ側：サーバーと同じ位置から予測を始める
  const predictor = new Predictor();
  predictor.reconcile(decodeSnapshot(encodeSnapshot(game.takeSnapshot())), id);
  const server = game.players[0];
  predictor.current.a = server.a = 0.3; // 向きもそろえておく
  // ハンドルを切りながら60回入力する（1秒ぶん）
  for (let seq = 1; seq <= 60; seq++) {
    const input = { seq, mx: Math.cos(seq / 10), my: Math.sin(seq / 10), aim: 0 };
    predictor.step(game.tiles, seq, input.mx, input.my);
    game.handleMessage(id, { t: MSG.INPUT, ...input });
    game.update(TICK);
  }
  assert.ok(Math.abs(predictor.current.x - server.x) < 1e-9, `x: ${predictor.current.x} / ${server.x}`);
  assert.ok(Math.abs(predictor.current.y - server.y) < 1e-9, `y: ${predictor.current.y} / ${server.y}`);
});
