/**
 * @file 真上から見た2D表示です。ブラウザ標準の Canvas 2D で描きます。
 *
 * 描く順番が大事です。後から描いたものが上に重なるので、
 * 床 → 床の跡 → 地雷 → 戦車 → 弾 → 爆発 の順に描きます。
 *
 * 変わらない床と壁は、最初に別のキャンバス（背景）に描いておき、
 * 毎フレームはそれを貼るだけにして軽くしています。
 *
 * @module public/render2d
 */

import { TILE, COLS, ROWS, WIDTH, HEIGHT, TILE_WALL, TILE_CORK, BULLET_RADIUS, PLAYER_COLORS } from '../shared/constants.js';

/**
 * 爆発などの小さな粒（パーティクル）。
 * @typedef {object} Particle2D
 * @property {number} x 横位置
 * @property {number} y 縦位置
 * @property {number} vx 横の速さ
 * @property {number} vy 縦の速さ
 * @property {number} life 残りの寿命（秒）
 * @property {number} max 最初の寿命
 * @property {number} r 大きさ
 * @property {string} color 色
 * @property {boolean} [ring] 広がる輪なら true
 */

/**
 * 同じ座標なら毎回同じ「でたらめな数」を返します（ブロックの模様を固定するため）。
 * @param {number} a 数1
 * @param {number} b 数2
 * @returns {number} 0〜1
 */
function hash(a, b) {
  let h = a * 374761393 + b * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

/**
 * 角の丸い四角を塗ります。
 * @param {CanvasRenderingContext2D} g 描く場所
 * @param {number} x 左
 * @param {number} y 上
 * @param {number} w 幅
 * @param {number} h 高さ
 * @param {number} r 角の丸さ
 */
export function fillRoundRect(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h);
  g.fill();
}

/**
 * 2D表示を担当するクラスです。
 */
export class Renderer2D {
  /**
   * @param {CanvasRenderingContext2D} ctx 描く場所（画面いっぱいのキャンバス）
   * @param {module:public/floor-marks.FloorMarks} floorMarks 床の跡
   */
  constructor(ctx, floorMarks) {
    /** @private */
    this.ctx = ctx;
    /** @private */
    this.floorMarks = floorMarks;
    /** 床と壁を描いておく背景。 @private */
    this.background = document.createElement('canvas');
    this.background.width = WIDTH * 2;
    this.background.height = HEIGHT * 2;
    /** 爆発などの粒。 @type {Particle2D[]} @private */
    this.particles = [];
    /** 拡大率。 */
    this.scale = 1;
    /** フィールドの左上の画面位置。 */
    this.offsetX = 0;
    /** @see offsetX */
    this.offsetY = 0;
    /** フィールドの左端の画面位置（スコア表示の置き場所を決めるのに使います）。 */
    this.arenaLeft = 0;
    /** 画面サイズ。 @private */
    this.width = 0;
    /** @private */
    this.height = 0;
  }

  /**
   * 画面サイズが変わったときに、フィールドがちょうど収まる拡大率を計算します。
   * @param {number} width 画面の幅
   * @param {number} height 画面の高さ
   */
  resize(width, height) {
    this.width = width;
    this.height = height;
    this.scale = Math.min(width / WIDTH, height / HEIGHT);
    this.offsetX = (width - WIDTH * this.scale) / 2;
    this.offsetY = (height - HEIGHT * this.scale) / 2;
    this.arenaLeft = this.offsetX;
  }

  /**
   * ゲーム座標を画面座標に変換します。
   * @param {number} x ゲーム内の横位置
   * @param {number} y ゲーム内の縦位置
   * @param {number} [height=0] 高さ（30より高いものは少し上にずらします。名前の表示用）
   * @returns {{x: number, y: number}} 画面座標
   */
  toScreen(x, y, height = 0) {
    return { x: this.offsetX + x * this.scale, y: this.offsetY + (y - (height > 30 ? 28 : 0)) * this.scale };
  }

  /**
   * 画面座標をゲーム座標に変換します。
   * @param {number} sx 画面の横位置
   * @param {number} sy 画面の縦位置
   * @returns {{x: number, y: number}} ゲーム座標
   */
  toGame(sx, sy) {
    return { x: (sx - this.offsetX) / this.scale, y: (sy - this.offsetY) / this.scale };
  }

  /**
   * マップが変わったとき、背景（床と壁）を描き直します。
   * @param {string[]} rows マップの各行
   */
  setMap(rows) {
    const g = this.background.getContext('2d');
    g.setTransform(2, 0, 0, 2, 0, 0);
    // 床（木の板）
    g.fillStyle = '#ead3a3';
    g.fillRect(0, 0, WIDTH, HEIGHT);
    for (let y = 0; y < HEIGHT; y += 20) {
      g.fillStyle = (y / 20) % 2 ? 'rgba(150,100,40,.06)' : 'rgba(255,255,255,.06)';
      g.fillRect(0, y, WIDTH, 20);
      g.fillStyle = 'rgba(120,80,30,.13)';
      g.fillRect(0, y, WIDTH, 1);
      for (let x = ((y / 20) % 3) * 90; x < WIDTH; x += 270) g.fillRect(x, y, 1, 20);
    }
    const solid = (t) => t === TILE_WALL || t === TILE_CORK;
    // ブロックの影（先に全部描いておくと、影がブロックの上に乗らない）
    g.fillStyle = 'rgba(60,35,10,.22)';
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (solid(rows[r][c])) g.fillRect(c * TILE + 5, r * TILE + 7, TILE, TILE);
    }
    // ブロック本体
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const t = rows[r][c], x = c * TILE, y = r * TILE;
      if (t === TILE_WALL) {
        g.fillStyle = '#8a6234'; g.fillRect(x, y, TILE, TILE);           // 側面（暗い）
        g.fillStyle = '#c39558'; g.fillRect(x, y, TILE, TILE - 7);       // 上面（明るい）
        g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x, y, TILE, 3);
        g.fillStyle = 'rgba(90,60,25,.25)'; g.fillRect(x, y, 1, TILE);
      } else if (t === TILE_CORK) {
        g.fillStyle = '#a07b45'; g.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
        g.fillStyle = '#ddb77b'; g.fillRect(x + 1, y + 1, TILE - 2, TILE - 8);
        g.fillStyle = 'rgba(120,80,35,.45)'; // コルクのつぶつぶ
        for (let i = 0; i < 14; i++) g.fillRect(x + 3 + hash(c * 31 + i, r) * (TILE - 8), y + 3 + hash(r * 17 + i, c) * (TILE - 14), 2, 2);
      }
    }
  }

  /**
   * 粒をまとめて飛び散らせます。
   * @param {number} x 中心（横）
   * @param {number} y 中心（縦）
   * @param {number} count 数
   * @param {string[]} colors 色（順番に使います）
   * @param {number} speed 速さ
   * @param {number} life 寿命（秒）
   * @param {number} size 大きさ
   * @private
   */
  burst(x, y, count, colors, speed, life, size) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random());
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: life * (0.6 + Math.random() * 0.6), max: life, r: size * (0.5 + Math.random()), color: colors[i % colors.length],
      });
    }
  }

  /**
   * 出来事に合わせて爆発などを出します。
   * @param {module:shared/protocol~GameEvent} e 出来事
   */
  onEvent(e) {
    switch (e.k) {
      case 'shot': this.burst(e.x, e.y, 5, ['#fff', '#ddd'], 60, 0.25, 3); break;
      case 'pop': this.burst(e.x, e.y, 6, ['#fff', '#ccc'], 80, 0.25, 2.5); break;
      case 'die':
        this.burst(e.x, e.y, 30, ['#ff9a2e', '#ffd34d', '#555', '#888'], 170, 0.7, 5);
        this.particles.push({ ring: true, x: e.x, y: e.y, r: 45, life: 0.35, max: 0.35, color: '#ffb347' });
        break;
      case 'boom':
        this.burst(e.x, e.y, 45, ['#ff7b22', '#ffd34d', '#444', '#999'], 220, 0.8, 6);
        this.particles.push({ ring: true, x: e.x, y: e.y, r: 75, life: 0.35, max: 0.35, color: '#ff9a2e' });
        break;
    }
  }

  /**
   * 戦車を1台描きます。車体と砲塔は別々に回転させます。
   * @param {module:public/snapshots~FrameTank} t 戦車
   * @private
   */
  drawTank(t) {
    const g = this.ctx, col = PLAYER_COLORS[t.slot] || PLAYER_COLORS[0];
    g.save();
    g.translate(t.x, t.y);
    g.fillStyle = 'rgba(0,0,0,.22)'; // 影
    g.beginPath(); g.ellipse(3, 5, 19, 16, 0, 0, Math.PI * 2); g.fill();

    g.save();
    g.rotate(t.a); // 車体の向き
    g.fillStyle = '#333'; fillRoundRect(g, -17, -17, 34, 9, 3); fillRoundRect(g, -17, 8, 34, 9, 3); // キャタピラ
    g.fillStyle = '#555';
    for (let i = -15; i < 16; i += 5) { g.fillRect(i, -17, 2, 9); g.fillRect(i, 8, 2, 9); }
    g.fillStyle = col.dark; fillRoundRect(g, -15, -11, 30, 22, 4);
    g.fillStyle = col.main; fillRoundRect(g, -14, -10, 28, 19, 4);
    g.restore();

    g.rotate(t.ta); // 砲塔の向き
    g.fillStyle = col.dark; g.fillRect(0, -4, 25, 8);
    g.fillStyle = col.main; g.fillRect(1, -2.5, 23, 5);
    g.fillStyle = col.dark; g.beginPath(); g.arc(0, 0, 10, 0, Math.PI * 2); g.fill();
    g.fillStyle = col.main; g.beginPath(); g.arc(0, 0, 8.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.arc(-2.5, -2.5, 3.5, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  /**
   * 1フレーム分を描きます。
   * @param {module:public/snapshots~Frame|null} frame 描くデータ
   * @param {number} dt 前のフレームからの時間（秒）
   * @param {number} now 今の時刻（ミリ秒）。地雷の点滅に使います
   */
  render(frame, dt, now) {
    const g = this.ctx;
    g.fillStyle = '#1e1710';
    g.fillRect(0, 0, this.width, this.height);
    g.save();
    g.translate(this.offsetX, this.offsetY);
    g.scale(this.scale, this.scale); // ここから先はゲーム座標で描ける
    g.drawImage(this.background, 0, 0, WIDTH, HEIGHT);
    g.drawImage(this.floorMarks.canvas, 0, 0, WIDTH, HEIGHT);

    if (frame) {
      for (const m of frame.mines) {
        const blink = m.warning && Math.floor(now / 120) % 2;
        g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.arc(m.x + 2, m.y + 3, 10, 0, Math.PI * 2); g.fill();
        g.fillStyle = PLAYER_COLORS[m.slot]?.dark || '#333'; g.beginPath(); g.arc(m.x, m.y, 10, 0, Math.PI * 2); g.fill();
        g.fillStyle = blink ? '#ff3b2f' : '#f4d03f'; g.beginPath(); g.arc(m.x, m.y, 7, 0, Math.PI * 2); g.fill();
      }
      for (const t of frame.tanks) if (t.alive) this.drawTank(t);
      for (const b of frame.bullets) {
        // 進んできた方向に短い線を引いて、速さを感じさせる
        if (b.angle !== null) {
          g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 4; g.lineCap = 'round';
          g.beginPath(); g.moveTo(b.x - Math.cos(b.angle) * 7, b.y - Math.sin(b.angle) * 7); g.lineTo(b.x, b.y); g.stroke();
        }
        g.fillStyle = '#333'; g.beginPath(); g.arc(b.x, b.y, BULLET_RADIUS + 1.2, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(b.x, b.y, BULLET_RADIUS, 0, Math.PI * 2); g.fill();
      }
    }

    // 粒を動かして描く（寿命が減るほど薄く小さく）
    for (const p of this.particles) {
      p.life -= dt;
      const k = Math.max(0, p.life / p.max);
      g.globalAlpha = k;
      if (p.ring) {
        g.strokeStyle = p.color; g.lineWidth = 6 * k + 1;
        g.beginPath(); g.arc(p.x, p.y, p.r * (1 - k), 0, Math.PI * 2); g.stroke();
      } else {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92;
        g.fillStyle = p.color; g.beginPath(); g.arc(p.x, p.y, p.r * (0.5 + k * 0.5), 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    g.restore();
  }
}
