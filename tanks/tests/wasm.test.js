/**
 * @file WebAssembly 版のゲーム本体（wasm-game.js + core.wasm）のテストです。
 * JS 版と同じルールで動くことを、外から見える振る舞いで確かめます。
 * 実行前に `npm run build:wasm` で core.wasm を作っておいてください。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { TICK, COUNTDOWN_TIME, FIRE_COOLDOWN } from '../public/shared/constants.js';
import { MSG, encodeSnapshot, decodeSnapshot } from '../public/shared/protocol.js';
import { Game } from '../public/game/game.js';
import { WasmGame } from '../public/game/wasm-game.js';
import { Predictor } from '../public/js/prediction.js';

const run = (game, seconds) => { for (let i = 0; i < Math.round(seconds / TICK); i++) game.update(TICK); };

test('ロビー中に参加すると、色番号が配られて戦車が置かれる', async () => {
  const game = await WasmGame.create();
  const id = game.addPlayer('A');
  const snap = game.takeSnapshot();
  assert.equal(snap.phase, 'lobby');
  assert.equal(snap.players[0].slot, 0);
  const tank = snap.tanks.find((t) => t.id === id);
  assert.equal(tank.alive, true);
  assert.equal(tank.x, 60);
  assert.equal(tank.y, 60);
});

test('マップは JS 版と同じ', async () => {
  const wasm = await WasmGame.create();
  assert.deepEqual(wasm.mapMessage(true).rows, new Game().mapMessage(true).rows);
});

test('1人では始まらず、2人でカウントダウン → 対戦になる', async () => {
  const game = await WasmGame.create();
  const a = game.addPlayer('A');
  game.handleMessage(a, { t: MSG.START });
  assert.equal(game.phase, 'lobby');
  game.addPlayer('B');
  game.handleMessage(a, { t: MSG.START });
  assert.equal(game.phase, 'countdown');
  run(game, COUNTDOWN_TIME + TICK);
  assert.equal(game.phase, 'playing');
});

test('撃った直後は連射できない', async () => {
  const game = await WasmGame.create();
  const a = game.addPlayer('A');
  game.handleMessage(a, { t: MSG.FIRE, aim: 0 });
  game.handleMessage(a, { t: MSG.FIRE, aim: 0 });
  assert.equal(game.takeSnapshot().bullets.length, 1);
  run(game, FIRE_COOLDOWN + TICK);
  game.handleMessage(a, { t: MSG.FIRE, aim: 0 });
  assert.equal(game.takeSnapshot().bullets.length, 2);
});

test('同じ入力なら、JS 版とまったく同じ位置に動く', async () => {
  const js = new Game(), wasm = await WasmGame.create();
  const ja = js.addPlayer('A'), wa = wasm.addPlayer('A');
  for (let seq = 1; seq <= 180; seq++) {
    const input = { t: MSG.INPUT, seq, mx: Math.cos(seq / 15), my: Math.sin(seq / 9), aim: seq / 30 };
    js.handleMessage(ja, input); wasm.handleMessage(wa, input);
    js.update(TICK); wasm.update(TICK);
  }
  const jt = js.takeSnapshot().tanks[0], wt = wasm.takeSnapshot().tanks[0];
  for (const k of ['x', 'y', 'a', 'ta']) assert.ok(Math.abs(jt[k] - wt[k]) < 1e-6, `${k}: JS ${jt[k]} / Wasm ${wt[k]}`);
});

test('ブラウザの予測（JS）と Wasm のサーバー計算が一致する', async () => {
  const game = await WasmGame.create();
  const id = game.addPlayer('A');
  const predictor = new Predictor();
  const start = game.takeSnapshot();
  predictor.reconcile(decodeSnapshot(encodeSnapshot(start)), id);
  predictor.current.a = start.tanks[0].a;   // 送信時に丸められる前の、正確な向きから始める
  const rows = game.mapMessage(true).rows;
  for (let seq = 1; seq <= 60; seq++) {
    const mx = Math.cos(seq / 10), my = Math.sin(seq / 10);
    predictor.step(rows, seq, mx, my);
    game.handleMessage(id, { t: MSG.INPUT, seq, mx, my, aim: 0 });
    game.update(TICK);
  }
  const t = game.takeSnapshot().tanks[0];
  assert.ok(Math.abs(predictor.current.x - t.x) < 1e-6 && Math.abs(predictor.current.y - t.y) < 1e-6,
    `予測 (${predictor.current.x}, ${predictor.current.y}) / Wasm (${t.x}, ${t.y})`);
});

test('CPU 3台との試合が最後まで進み、ロビーに戻る', async () => {
  const game = await WasmGame.create();
  const me = game.addPlayer('A');
  for (let i = 0; i < 3; i++) game.handleMessage(me, { t: MSG.BOT, add: true });
  game.handleMessage(me, { t: MSG.START });
  const seen = new Set();
  let champion = 0, seq = 0;
  for (let i = 0; i < 60 * 1500 && !(champion && game.phase === 'lobby'); i++) {
    // 人間役：一番近い敵に向かって進み、0.5秒ごとに撃つ（じっとしていると試合が進まないため）
    const tanks = game.takeSnapshot().tanks;
    const mine = tanks.find((t) => t.id === me);
    const foe = tanks.filter((t) => t.id !== me && t.alive).sort((a, b) => Math.hypot(a.x - mine.x, a.y - mine.y) - Math.hypot(b.x - mine.x, b.y - mine.y))[0];
    if (foe && mine.alive) {
      const aim = Math.atan2(foe.y - mine.y, foe.x - mine.x);
      game.handleMessage(me, { t: MSG.INPUT, seq: ++seq, mx: Math.cos(aim + Math.sin(i / 90)), my: Math.sin(aim + Math.sin(i / 90)), aim });
      if (i % 30 === 0) game.handleMessage(me, { t: MSG.FIRE, aim });
    }
    game.update(TICK);
    const snap = game.takeSnapshot();
    for (const e of snap.events) seen.add(e.k);
    if (snap.championId) champion = snap.championId;
  }
  assert.ok(champion, '優勝者が決まる');
  assert.equal(game.phase, 'lobby', '優勝のあとロビーに戻る');
  for (const k of ['shot', 'die', 'go', 'end', 'champ']) assert.ok(seen.has(k), `出来事 ${k} が起きる`);
  assert.equal(game.takeSnapshot().tanks.length, 4, '全員が次の試合に参加できる');
});
