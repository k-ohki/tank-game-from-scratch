/**
 * @file ゲーム画面の「上に重ねる」表示です（2D/3D共通）。
 *
 * - 照準の点線（弾がどう跳ね返るかの予告）
 * - 戦車の名前
 * - マウスの照準マーク
 * - スコア、カウントダウン、勝者などの文字
 * - スマホ用のスティックと地雷ボタン
 *
 * どれも「ゲーム座標 → 画面座標」の変換（view.toScreen）さえできれば描けるので、
 * 2D表示でも3D表示でも同じコードが使えます。
 *
 * @module public/overlay
 */

import { MUZZLE_DISTANCE, PLAYER_COLORS, SHOT_HEIGHT } from '../shared/constants.js';
import { isSolidAt, traceBulletPath } from '../shared/physics.js';
import { fillRoundRect } from './render2d.js';
import { STICK_RADIUS } from './input.js';

/**
 * 重ね表示に必要な情報。
 * @typedef {object} OverlayState
 * @property {module:shared/protocol~Snapshot} snap 最新のスナップショット
 * @property {number} myId 自分の id
 * @property {module:public/snapshots~Frame|null} frame 今のフレーム
 * @property {{x: number, y: number}|null} myPos 自分の戦車の位置
 * @property {string[]|null} rows マップ
 * @property {module:public/input.Input} input 操作
 * @property {module:public/input~View} view 今の描画クラス
 */

/**
 * 縁取りつきの文字を描きます（どんな背景の上でも読みやすいように）。
 * @param {CanvasRenderingContext2D} g 描く場所
 * @param {string} text 文字
 * @param {number} x 中心（横）
 * @param {number} y 中心（縦）
 * @param {number} size 文字の大きさ
 * @param {string} [fill='#fff'] 文字の色
 */
export function outlinedText(g, text, x, y, size, fill = '#fff') {
  g.font = `900 ${size}px system-ui,"Hiragino Sans",sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = size / 6;
  g.lineJoin = 'round';
  g.strokeStyle = '#3a2410';
  g.strokeText(text, x, y);
  g.fillStyle = fill;
  g.fillText(text, x, y);
}

/**
 * 重ね表示を担当するクラスです。
 */
export class Overlay {
  /**
   * @param {CanvasRenderingContext2D} ctx 描く場所
   */
  constructor(ctx) {
    /** @private */
    this.ctx = ctx;
    /** 「GO!」を表示している残り時間。 @private */
    this.goFlash = 0;
  }

  /**
   * 出来事に反応します（「GO!」の表示など）。
   * @param {object} e 出来事
   */
  onEvent(e) {
    if (e.k === 'go') this.goFlash = 0.8;
  }

  /**
   * 照準の点線を描きます。弾道シミュレーションで、1回跳ね返った先まで示します。
   * @param {OverlayState} s 状態
   * @private
   */
  drawAimGuide(s) {
    const { myPos, rows, input, view } = s;
    const sx = myPos.x + Math.cos(input.aim) * MUZZLE_DISTANCE;
    const sy = myPos.y + Math.sin(input.aim) * MUZZLE_DISTANCE;
    if (isSolidAt(rows, sx, sy)) return;
    const g = this.ctx;
    traceBulletPath(rows, sx, sy, input.aim, { maxBounce: 1, maxLength: 900, step: 4 }, (x, y, len, bounces) => {
      if (len % 16 !== 0) return undefined; // 16ピクセルおきに点を打つ
      const p = view.toScreen(x, y, SHOT_HEIGHT);
      g.fillStyle = bounces ? 'rgba(255,255,255,.45)' : 'rgba(255,255,255,.9)'; // 跳ね返った後は薄く
      g.beginPath();
      g.arc(p.x, p.y, bounces ? 2 : 2.6, 0, Math.PI * 2);
      g.fill();
      return undefined;
    });
  }

  /**
   * スコアの札を描きます。横に余白があれば左に縦並び、なければ上に横並び。
   * @param {OverlayState} s 状態
   * @param {number} width 画面の幅
   * @private
   */
  drawScores(s, width) {
    const g = this.ctx, snap = s.snap;
    const players = snap.players.filter((p) => p.slot >= 0).sort((a, b) => a.slot - b.slot);
    const side = s.view.arenaLeft >= 110;
    const w = side ? Math.min(150, s.view.arenaLeft - 16) : Math.min(150, (width - 20) / players.length - 6);
    let x = side ? 8 : width / 2 - (players.length * (w + 6) - 6) / 2;
    let y = side ? 8 : 4;
    for (const p of players) {
      const col = PLAYER_COLORS[p.slot];
      const alive = snap.tanks.some((t) => t.id === p.id && t.alive);
      g.globalAlpha = alive ? 0.94 : 0.5; // やられた人は薄く
      g.fillStyle = col.dark; fillRoundRect(g, x, y, w, 24, 12);
      g.fillStyle = col.main; fillRoundRect(g, x + 2, y + 2, w - 4, 20, 10);
      g.globalAlpha = 1;
      g.font = '700 12px system-ui,sans-serif';
      g.textBaseline = 'middle';
      g.fillStyle = '#fff';
      g.textAlign = 'left';
      g.fillText(p.name.length > 5 ? p.name.slice(0, 5) + '…' : p.name, x + 9, y + 12);
      g.textAlign = 'right';
      g.fillText('★' + p.score, x + w - 9, y + 12);
      if (side) y += 30; else x += w + 6;
    }
  }

  /**
   * 画面中央のメッセージ（カウントダウン・勝者・優勝など）を描きます。
   * @param {OverlayState} s 状態
   * @param {number} width 画面の幅
   * @param {number} height 画面の高さ
   * @param {number} dt 経過時間
   * @private
   */
  drawMessages(s, width, height, dt) {
    const g = this.ctx, snap = s.snap;
    const cx = width / 2, cy = height / 2, big = Math.min(80, width / 9);
    const playerById = (id) => snap.players.find((p) => p.id === id);
    const nameOf = (id) => playerById(id)?.name ?? '?';
    const colorOf = (id, fallback) => PLAYER_COLORS[playerById(id)?.slot]?.main ?? fallback;

    if (snap.phase === 'countdown') outlinedText(g, String(Math.max(1, Math.ceil(snap.timer))), cx, cy, big * 1.3);
    else if (this.goFlash > 0) { this.goFlash -= dt; outlinedText(g, 'GO!', cx, cy, big * 1.3, '#ffd34d'); }

    if (snap.phase === 'roundEnd') {
      if (snap.roundWinnerId) outlinedText(g, nameOf(snap.roundWinnerId) + ' の勝ち！', cx, cy, big * 0.7, colorOf(snap.roundWinnerId, '#fff'));
      else outlinedText(g, '引き分け！', cx, cy, big * 0.7);
    }
    if (snap.phase === 'gameOver') {
      outlinedText(g, '🏆 ' + nameOf(snap.championId) + ' 優勝！', cx, cy - 10, big * 0.8, colorOf(snap.championId, '#ffd34d'));
      outlinedText(g, 'まもなくロビーへ', cx, cy + big * 0.6, big * 0.3);
    }
    const me = playerById(s.myId);
    if (me && me.slot < 0 && snap.phase !== 'lobby') outlinedText(g, '観戦中 — 次の試合から参加', cx, height - 30, 18);
    else if (me && snap.phase === 'playing' && !snap.tanks.some((t) => t.id === s.myId && t.alive)) outlinedText(g, 'やられた…', cx, height - 30, 18);
  }

  /**
   * スマホ用のスティックと地雷ボタンを描きます。
   * @param {module:public/input.Input} input 操作
   * @param {number} width 画面の幅
   * @param {number} height 画面の高さ
   * @param {number} dt 経過時間
   * @private
   */
  drawTouchControls(input, width, height, dt) {
    const g = this.ctx;
    const drawStick = (stick, homeX, homeY, label) => {
      const x0 = stick ? stick.ox : homeX, y0 = stick ? stick.oy : homeY;
      g.globalAlpha = stick ? 0.5 : 0.2;
      g.strokeStyle = '#fff';
      g.lineWidth = 3;
      g.beginPath(); g.arc(x0, y0, STICK_RADIUS, 0, Math.PI * 2); g.stroke();
      if (stick) {
        // つまみ（倒しすぎても円の外には出さない）
        const dx = stick.x - stick.ox, dy = stick.y - stick.oy, d = Math.hypot(dx, dy), k = d > STICK_RADIUS ? STICK_RADIUS / d : 1;
        g.fillStyle = '#fff';
        g.beginPath(); g.arc(x0 + dx * k, y0 + dy * k, 22, 0, Math.PI * 2); g.fill();
      } else {
        g.globalAlpha = 0.4;
        g.font = '700 13px system-ui';
        g.fillStyle = '#fff';
        g.textAlign = 'center';
        g.fillText(label, x0, y0);
      }
      g.globalAlpha = 1;
    };
    drawStick(input.moveStick, 90, height - 90, '移動');
    drawStick(input.aimStick, width - 90, height - 90, '狙う→離して発射');

    const btn = input.mineButton();
    if (input.mineFlash > 0) input.mineFlash -= dt;
    g.globalAlpha = input.mineFlash > 0 ? 0.95 : 0.55;
    g.fillStyle = '#f4d03f';
    g.beginPath(); g.arc(btn.x, btn.y, btn.r, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
    g.font = '800 15px system-ui';
    g.fillStyle = '#5a3d1d';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('地雷', btn.x, btn.y);
  }

  /**
   * 重ね表示をすべて描きます。
   * @param {OverlayState} s 状態
   * @param {number} width 画面の幅
   * @param {number} height 画面の高さ
   * @param {number} dt 経過時間（秒）
   */
  draw(s, width, height, dt) {
    const g = this.ctx, snap = s.snap;
    if (!snap) return;
    const canAim = snap.phase === 'playing' || snap.phase === 'lobby' || snap.phase === 'countdown';
    if (s.myPos && s.rows && canAim) this.drawAimGuide(s);

    // 名前
    if (s.frame) {
      for (const t of s.frame.tanks) {
        if (!t.alive) continue;
        const name = snap.players.find((p) => p.id === t.id)?.name;
        if (!name) continue;
        const p = s.view.toScreen(t.x, t.y, 50);
        g.globalAlpha = 0.92;
        outlinedText(g, t.id === s.myId ? '▼ ' + name : name, p.x, p.y, 12);
        g.globalAlpha = 1;
      }
    }

    // マウスの照準マーク（自分の色の輪）
    const { input } = s;
    if (!input.touchMode && input.mouse && s.myPos) {
      const me = snap.players.find((p) => p.id === s.myId);
      const col = PLAYER_COLORS[me?.slot] || PLAYER_COLORS[0];
      const { x, y } = input.mouse;
      g.lineWidth = 3; g.strokeStyle = '#fff'; g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 2; g.strokeStyle = col.main; g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.stroke();
      g.fillStyle = col.main; g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill();
    }

    if (snap.phase !== 'lobby') this.drawScores(s, width);
    this.drawMessages(s, width, height, dt);
    if (input.touchMode) this.drawTouchControls(input, width, height, dt);
  }
}
