// ===== レッスン18：速さを測る（計測と空間分割） =====
// たくさんの弾どうしがぶつかり合います。数を増やすと、どこで重くなるかを「測って」確かめよう。
//   G：判定方法の切り替え（総当たり ⇔ グリッド）   ↑↓：数を増やす・減らす
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 960, H = 640, R = 4;      // 画面の大きさ、弾の半径

let useGrid = false;
let balls = [];

function makeBalls(n) {
  balls = [];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 80;
    balls.push({ x: R + Math.random() * (W - 2 * R), y: R + Math.random() * (H - 2 * R),
                 vx: Math.cos(a) * s, vy: Math.sin(a) * s, hit: 0 });
  }
}

// ── 2つの弾がぶつかっていたら、押し離して跳ね返す ──
// 同じ重さの球がぶつかると「ぶつかった方向の速さ」を交換する（物理の法則）
let checks = 0;   // 判定した組の数（重さの目安）
function collide(a, b) {
  checks++;
  const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
  if (d2 >= (2 * R) * (2 * R) || d2 === 0) return;   // 平方根は重いので、2乗のまま比べる
  const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
  const push = (2 * R - d) / 2;                        // 重なり分を半分ずつ戻す
  a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
  const va = a.vx * nx + a.vy * ny, vb = b.vx * nx + b.vy * ny;
  if (va - vb <= 0) return;                            // すでに離れていく途中なら何もしない
  a.vx += (vb - va) * nx; a.vy += (vb - va) * ny;      // 法線方向の速さを交換
  b.vx += (va - vb) * nx; b.vy += (va - vb) * ny;
  a.hit = b.hit = 0.15;
}

// ── 方法1：総当たり。全部の組を調べる → n(n-1)/2 回 ──
function collideAll() {
  for (let i = 0; i < balls.length; i++)
    for (let j = i + 1; j < balls.length; j++) collide(balls[i], balls[j]);
}

// ── 方法2：グリッド（空間分割）。画面をマスに分け、近くのマスにいる相手とだけ比べる ──
// マスの大きさを「弾の直径」以上にすれば、ぶつかる相手は必ず自分のマスか隣の8マスにいる
const CELL = 16;
const GC = Math.ceil(W / CELL), GR = Math.ceil(H / CELL);
const grid = Array.from({ length: GC * GR }, () => []);
function collideGrid() {
  for (const cell of grid) cell.length = 0;                     // ① マスを空にする
  for (const b of balls) {                                      // ② 弾をマスに入れる
    const c = Math.min(GC - 1, Math.max(0, Math.floor(b.x / CELL)));
    const r = Math.min(GR - 1, Math.max(0, Math.floor(b.y / CELL)));
    grid[r * GC + c].push(b);
  }
  for (let r = 0; r < GR; r++) {                                // ③ 近くとだけ比べる
    for (let c = 0; c < GC; c++) {
      const cell = grid[r * GC + c];
      for (let i = 0; i < cell.length; i++) {
        for (let j = i + 1; j < cell.length; j++) collide(cell[i], cell[j]);   // 同じマスの中
        // 隣のマスは「右・左下・下・右下」の4つだけ見る（左や上は、相手側から見たときに数えるので二重にならない）
        for (const [dc, dr] of [[1, 0], [-1, 1], [0, 1], [1, 1]]) {
          const cc = c + dc, rr = r + dr;
          if (cc < 0 || cc >= GC || rr >= GR) continue;
          for (const other of grid[rr * GC + cc]) collide(cell[i], other);
        }
      }
    }
  }
}

function update(dt) {
  for (const b of balls) {
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.x < R) { b.x = R; b.vx = Math.abs(b.vx); }
    if (b.x > W - R) { b.x = W - R; b.vx = -Math.abs(b.vx); }
    if (b.y < R) { b.y = R; b.vy = Math.abs(b.vy); }
    if (b.y > H - R) { b.y = H - R; b.vy = -Math.abs(b.vy); }
    b.hit -= dt;
  }
  checks = 0;
  if (useGrid) collideGrid(); else collideAll();
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyG') useGrid = !useGrid;
  if (e.code === 'ArrowUp') makeBalls(Math.min(20000, balls.length + 500));
  if (e.code === 'ArrowDown') makeBalls(Math.max(500, balls.length - 500));
  if (e.code.startsWith('Arrow')) e.preventDefault();
});

// ── 計測：かかった時間をなめらかに平均する（1回だけだと、ばらつきが大きいため） ──
let avgMs = 0;
let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;

  const t0 = performance.now();
  update(dt);
  const ms = performance.now() - t0;
  avgMs = avgMs * 0.9 + ms * 0.1;

  ctx.fillStyle = '#ead3a3';
  ctx.fillRect(0, 0, W, H);
  if (useGrid) {   // グリッドの線を薄く表示
    ctx.strokeStyle = 'rgba(120,80,30,0.12)';
    ctx.beginPath();
    for (let x = 0; x <= W; x += CELL) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = 0; y <= H; y += CELL) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
  }
  for (const b of balls) {
    ctx.fillStyle = b.hit > 0 ? '#d83a3a' : '#2f6fe0';
    ctx.fillRect(b.x - R, b.y - R, R * 2, R * 2);
  }

  // 計測結果
  ctx.fillStyle = 'rgba(30,23,16,0.85)';
  ctx.fillRect(12, 12, 400, 104);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(`方法：${useGrid ? 'グリッド（空間分割）' : '総当たり'}（G で切替）`, 24, 38);
  ctx.fillText(`弾の数：${balls.length}（↑↓ で増減）`, 24, 64);
  ctx.fillText(`当たり判定：${checks.toLocaleString()} 組 / ${avgMs.toFixed(2)} ms`, 24, 90);
  ctx.fillStyle = avgMs > 16 ? '#ff8a80' : '#a6d98a';
  ctx.fillText(avgMs > 16 ? '1フレーム(16.7ms)に間に合っていない！' : '間に合っている', 24, 112);
  requestAnimationFrame(loop);
}
makeBalls(2000);
requestAnimationFrame(loop);
