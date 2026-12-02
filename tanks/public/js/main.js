/**
 * @file ブラウザ側の入り口です。すべての部品を組み立てて、毎フレームの処理を回します。
 *
 * 【毎フレーム（1秒に約60回）やること】
 * 1. 1/60秒ごとに入力を読み、サーバーへ送り、自分の戦車を予測で動かす
 * 2. 表示する時刻（少し過去）を決め、その時刻までの出来事（音・爆発）を再生する
 * 3. その時刻の様子を、前後のスナップショットから計算する
 * 4. 自分の戦車だけは、予測した位置に差し替える
 * 5. 2D または 3D で描き、その上に照準やスコアを重ねる
 *
 * @module public/main
 */

import { TICK } from '../shared/constants.js';
import { MSG, decodeSnapshot } from '../shared/protocol.js';
import { connectToServer, startLocalGame } from './net.js';
import { SnapshotBuffer } from './snapshots.js';
import { Predictor } from './prediction.js';
import { Input } from './input.js';
import { FloorMarks } from './floor-marks.js';
import { Renderer2D } from './render2d.js';
import { Renderer3D } from './render3d.js';
import { Overlay } from './overlay.js';
import { UI, storage } from './ui.js';
import { unlockSound, playEventSound, playCountdownBeep } from './sound.js';

// ─────────────── 準備 ───────────────

/** 体験版なら true（index.html の `<meta name="tanks-mode">` で決まります）。 */
const OFFLINE = document.querySelector('meta[name="tanks-mode"]')?.content === 'offline';

const canvas3d = /** @type {HTMLCanvasElement} */ (document.getElementById('g'));
const canvas2d = /** @type {HTMLCanvasElement} */ (document.getElementById('c'));
const ctx = canvas2d.getContext('2d');

const floorMarks = new FloorMarks();

/**
 * 3D表示を作ります。古い端末などで 3D（WebGL）が使えないときは null を返し、2D表示だけで遊べるようにします。
 * （エラーで全体が止まらないように try...catch で受け止めるのがポイント）
 * @returns {Renderer3D|null}
 */
function create3D() {
  try {
    return new Renderer3D(canvas3d, floorMarks);
  } catch (err) {
    console.warn('3D表示が使えないため、2D表示にします:', err);
    canvas3d.style.display = 'none';
    for (const b of document.querySelectorAll('#modeSel, #modeBtn')) b.remove();
    return null;
  }
}
const renderer3d = create3D();
const renderer2d = new Renderer2D(ctx, floorMarks);
const overlay = new Overlay(ctx);
const buffer = new SnapshotBuffer();
const predictor = new Predictor();

/** ゲームの状態のうち、画面側で覚えておくもの。 */
const state = {
  /** 自分の id（参加前は 0）。 */
  myId: 0,
  /** マップ（各行の文字列）。 @type {string[]|null} */
  rows: null,
  /** 表示モード。 @type {'2d'|'3d'} */
  mode: storage('tankMode') === '2d' ? '2d' : '3d',
  /** サーバーとの接続。 @type {module:public/net~Connection|null} */
  connection: null,
  /** 送った入力の通し番号。 */
  seq: 0,
  /** 1/60秒ごとの入力処理のための時間の貯金。 */
  inputTimer: 0,
  /** カウントダウンの「ピッ」を鳴らした数字。 */
  lastCount: 0,
};

/**
 * サーバーへメッセージを送ります（参加前は何もしません）。
 * @param {object} msg メッセージ
 */
function send(msg) {
  state.connection?.send(msg);
}

const input = new Input(canvas2d, {
  onFire: () => send({ t: MSG.FIRE, aim: input.aim }),
  onMine: () => send({ t: MSG.MINE }),
});

/** 今使っている描画クラス。 @returns {Renderer2D|Renderer3D} */
const currentView = () => (state.mode === '3d' && renderer3d ? renderer3d : renderer2d);

const ui = new UI({
  offline: OFFLINE,
  send,
  onModeChange: setMode,
  onJoin: async (name) => {
    unlockSound();
    const handlers = { onMessage: handleMessage, onClose: () => ui.showDisconnected() };
    state.connection = OFFLINE ? await startLocalGame(name, handlers) : connectToServer(name, handlers);
  },
});

/**
 * 2D/3D の表示を切り替えます。選んだモードは次回のために保存します。
 * @param {'2d'|'3d'} mode モード
 */
function setMode(mode) {
  if (!renderer3d) mode = '2d'; // 3Dが使えない端末
  state.mode = mode;
  storage('tankMode', mode);
  canvas3d.style.display = mode === '3d' ? '' : 'none'; // 2Dのときは3Dのキャンバスを隠す
  ui.showMode(mode);
}

/** 画面サイズに合わせて、キャンバスと描画クラスを調整します。 */
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2); // 細かい画面でもくっきり（ただし重くなりすぎないよう2倍まで）
  const w = innerWidth, h = innerHeight;
  canvas2d.width = w * dpr;
  canvas2d.height = h * dpr;
  canvas2d.style.width = w + 'px';
  canvas2d.style.height = h + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  renderer3d?.resize(w, h, dpr);
  renderer2d.resize(w, h);
}

// ─────────────── 受信 ───────────────

/**
 * サーバー（または体験版のゲーム本体）から届いたメッセージを処理します。
 * @param {object} msg メッセージ
 */
function handleMessage(msg) {
  switch (msg.t) {
    case MSG.WELCOME:
      state.myId = msg.id;
      break;
    case MSG.MAP:
      state.rows = msg.rows;
      renderer3d?.setMap(msg.rows);
      renderer2d.setMap(msg.rows);
      if (msg.fresh) floorMarks.clear();
      break;
    case MSG.SNAPSHOT: {
      const snap = decodeSnapshot(msg); // 配列の形から、名前で読める形に戻す（ここ1か所だけ）
      buffer.push(snap);
      predictor.reconcile(snap, state.myId);
      ui.updateLobby(snap, state.myId);
      // カウントダウンの数字が変わったら「ピッ」
      const count = snap.phase === 'countdown' ? Math.ceil(snap.timer) : 0;
      if (count && count !== state.lastCount) playCountdownBeep();
      state.lastCount = count;
      break;
    }
  }
}

// ─────────────── 毎フレームの処理 ───────────────

/**
 * 入力を1回分（1/60秒ぶん）処理します。
 * 入力を読む → 自分の戦車を予測で動かす → サーバーへ送る。
 */
function inputStep() {
  if (!state.myId) return;
  const { mx, my } = input.readMove();
  input.updateMouseAim();
  state.seq++;
  predictor.step(state.rows, state.seq, mx, my);
  send({ t: MSG.INPUT, seq: state.seq, mx: +mx.toFixed(3), my: +my.toFixed(3), aim: +input.aim.toFixed(3) });
}

let lastTime = performance.now();

/**
 * 1フレーム分の処理。ブラウザが画面を描き直すたびに呼ばれます（requestAnimationFrame）。
 * @param {number} now 今の時刻（ミリ秒）
 */
function frame(now) {
  const elapsed = (now - lastTime) / 1000;
  const dt = Math.min(0.05, elapsed); // 演出用（タブを戻したときに一気に進みすぎないように）
  lastTime = now;

  // 1. 入力：画面の描き直しの間隔に関係なく、きっちり1/60秒ごとに処理する
  state.inputTimer += Math.min(0.25, elapsed);
  for (let i = 0; state.inputTimer >= TICK && i < 10; i++) {
    state.inputTimer -= TICK;
    inputStep();
  }

  // 2. 表示する時刻までの出来事を再生
  const time = buffer.renderTime();
  for (const e of buffer.takeEvents(time)) {
    playEventSound(e);
    floorMarks.onEvent(e);
    currentView().onEvent(e);
    overlay.onEvent(e);
  }

  // 3. その時刻の様子を作る
  const view = currentView();
  const snapshotFrame = buffer.frameAt(time);
  let myPos = null;
  if (snapshotFrame) {
    for (const t of snapshotFrame.tanks) {
      if (t.id === state.myId && t.alive) {
        // 4. 自分の戦車は予測した位置で描く。砲塔は手元の照準をそのまま使う
        if (predictor.active) Object.assign(t, predictor.displayPosition(state.inputTimer / TICK, dt));
        t.ta = input.aim;
        myPos = { x: t.x, y: t.y };
      }
      if (t.alive) floorMarks.addTread(t);
    }
  }
  input.view = view;
  input.myPos = myPos;

  // 5. 描く
  if (state.mode === '3d' && renderer3d) {
    renderer3d.render(snapshotFrame, dt, now);
    ctx.clearRect(0, 0, innerWidth, innerHeight); // 重ね表示用のキャンバスは毎回まっさらに
  } else {
    renderer2d.render(snapshotFrame, dt, now);
  }
  overlay.draw({ snap: buffer.latest, myId: state.myId, frame: snapshotFrame, myPos, rows: state.rows, input, view }, innerWidth, innerHeight, dt);

  requestAnimationFrame(frame);
}

// ─────────────── 開始 ───────────────

addEventListener('resize', resize);
addEventListener('pointerdown', unlockSound);
addEventListener('touchstart', unlockSound, { passive: true });
resize();
setMode(state.mode);
requestAnimationFrame(frame);
