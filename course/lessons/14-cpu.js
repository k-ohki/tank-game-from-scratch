// ===== レッスン14：CPU（コンピューター）の敵を作る =====
// 敵も自分も「同じルール」で動きます。違うのは、入力をキーボードで決めるか、プログラムが考えて決めるかだけ。
// R でやり直し
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ───────── マップ ─────────
const TILE = 40;
const MAP = [
  '########################',
  '#1.........#..........2#',
  '#..........#...........#',
  '#...###....o....###....#',
  '#...#..............#...#',
  '#...#....oooooo....#...#',
  '#........o....o........#',
  '#####....o....o....#####',
  '#####....o....o....#####',
  '#........o....o........#',
  '#...#....oooooo....#...#',
  '#...#..............#...#',
  '#...###....o....###....#',
  '#..........#...........#',
  '#3.........#..........4#',
  '########################',
];
let tiles = [];
const spawns = {};

function isSolidAt(x, y) {
  const c = Math.floor(x / TILE), r = Math.floor(y / TILE);
  if (r < 0 || c < 0 || r >= tiles.length || c >= tiles[0].length) return true;
  return tiles[r][c] === '#' || tiles[r][c] === 'o';
}
const HALF = 14;
function tankHitsWall(x, y) {
  return isSolidAt(x - HALF, y - HALF) || isSolidAt(x + HALF - 0.01, y - HALF) ||
         isSolidAt(x - HALF, y + HALF - 0.01) || isSolidAt(x + HALF - 0.01, y + HALF - 0.01);
}
function moveTank(t, dx, dy) {
  t.x += dx; if (tankHitsWall(t.x, t.y)) t.x -= dx;
  t.y += dy; if (tankHitsWall(t.x, t.y)) t.y -= dy;
}
function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
function driveTank(t, mx, my, dt) {
  if (mx === 0 && my === 0) return;
  let target = Math.atan2(my, mx), diff = angleDiff(target, t.a), reverse = false;
  if (Math.abs(diff) > Math.PI / 2) { target += Math.PI; diff = angleDiff(target, t.a); reverse = true; }
  t.a += Math.max(-6 * dt, Math.min(6 * dt, diff));
  diff = angleDiff(target, t.a);
  const speed = 120 * Math.max(0, 1 - Math.abs(diff) / 0.7);
  const dir = t.a + (reverse ? Math.PI : 0);
  moveTank(t, Math.cos(dir) * speed * dt, Math.sin(dir) * speed * dt);
}

// ───────── 弾 ─────────
const MAX_BOUNCE = 1;
let bullets = [];
function stepBullet(b, dt) {
  const nx = b.x + b.vx * dt;
  if (isSolidAt(nx, b.y)) { b.vx = -b.vx; b.bounces++; } else { b.x = nx; }
  const ny = b.y + b.vy * dt;
  if (isSolidAt(b.x, ny)) { b.vy = -b.vy; b.bounces++; } else { b.y = ny; }
}
// ★撃つ処理は、自分もCPUも同じ関数を使う（t = 撃つ戦車）
function fire(t) {
  if (!t.alive || t.cool > 0) return;
  const limit = t.isCpu ? 3 : 5;   // CPUは少し手加減
  if (bullets.filter((b) => b.owner === t).length >= limit) return;
  const x = t.x + Math.cos(t.ta) * 22, y = t.y + Math.sin(t.ta) * 22;
  if (isSolidAt(x, y)) return;
  bullets.push({ x, y, vx: Math.cos(t.ta) * 270, vy: Math.sin(t.ta) * 270, bounces: 0, age: 0, owner: t });
  t.cool = t.isCpu ? 0.7 : 0.2;
}

// ───────── 戦車 ─────────
// ★全部の戦車を1つの配列に入れる。tanks[0] があなた
let tanks = [];
function makeTank(spawnKey, color, dark, isCpu) {
  const sp = spawns[spawnKey];
  const a = Math.atan2(320 - sp.y, 480 - sp.x);   // 中央を向いて始める
  return { x: sp.x, y: sp.y, a, ta: a, color, dark, isCpu, alive: true, cool: 0, mx: 0, my: 0, ai: null };
}

// ───────── CPU の考え方 ─────────
// ★「この角度で撃ったら相手に当たる？」をシミュレーションで確かめる
function shotWouldHit(t, target, angle, maxBounce) {
  const b = { x: t.x + Math.cos(angle) * 22, y: t.y + Math.sin(angle) * 22,
              vx: Math.cos(angle) * 6, vy: Math.sin(angle) * 6, bounces: 0 };
  if (isSolidAt(b.x, b.y)) return false;
  for (let i = 0; i < 125; i++) {
    stepBullet(b, 1);
    if (b.bounces > maxBounce) return false;
    if (i > 6 && Math.hypot(b.x - t.x, b.y - t.y) < 22) return false;  // 自分に当たってしまう
    if (Math.hypot(b.x - target.x, b.y - target.y) < 15) return true;  // 相手に当たる！
  }
  return false;
}

function thinkCpu(t, dt) {
  if (!t.ai) t.ai = { think: 0, want: t.ta, wantFire: false, dir: 0, dirTimer: 0, lastX: t.x, lastY: t.y };
  const ai = t.ai;
  // 一番近い敵を探す
  let target = null, best = Infinity;
  for (const o of tanks) {
    if (o === t || !o.alive) continue;
    const d = Math.hypot(o.x - t.x, o.y - t.y);
    if (d < best) { best = d; target = o; }
  }
  // 1. 狙う（重い計算なので 0.15 秒に1回だけ考える）
  ai.think -= dt;
  if (ai.think <= 0 && target) {
    ai.think = 0.15;
    const direct = Math.atan2(target.y - t.y, target.x - t.x);
    ai.want = direct;
    ai.wantFire = shotWouldHit(t, target, direct, 0);
    if (!ai.wantFire) {                         // まっすぐ無理なら、跳ね返して当たる角度を探す
      for (let k = 0; k < 16; k++) {
        const a = Math.random() * Math.PI * 2;
        if (shotWouldHit(t, target, a, 1)) { ai.want = a; ai.wantFire = true; break; }
      }
    }
  }
  const turn = angleDiff(ai.want, t.ta);
  t.ta += Math.max(-3 * dt, Math.min(3 * dt, turn));   // 砲塔はゆっくり回す
  if (ai.wantFire && Math.abs(turn) < 0.08 && Math.random() < dt * 2.5) fire(t);

  // 2. 歩き回る（ときどき向きを変える。壁に引っかかったらすぐ変える）
  ai.dirTimer -= dt;
  const stuck = Math.hypot(t.x - ai.lastX, t.y - ai.lastY) < 0.2 && ai.dirTimer < 0.8;
  if (ai.dirTimer <= 0 || stuck) {
    ai.dir = Math.random() * Math.PI * 2;
    ai.dirTimer = 1 + Math.random() * 1.5;
  }
  ai.lastX = t.x; ai.lastY = t.y;
  t.mx = Math.cos(ai.dir);
  t.my = Math.sin(ai.dir);
}

// ───────── 入力 ─────────
const keys = {};
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') fire(tanks[0]);
  if (e.code === 'KeyR') resetGame();
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
function toCanvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height };
}
function aimAt(e) { const p = toCanvasPos(e), me = tanks[0]; me.ta = Math.atan2(p.y - me.y, p.x - me.x); }
canvas.addEventListener('pointermove', aimAt);
canvas.addEventListener('pointerdown', (e) => { aimAt(e); fire(tanks[0]); });

// ───────── 演出 ─────────
let particles = [];
const marks = document.createElement('canvas');
marks.width = 960; marks.height = 640;
const marksCtx = marks.getContext('2d');
function addTread(t) {
  if (t.lastMark && Math.hypot(t.x - t.lastMark.x, t.y - t.lastMark.y) < 6) return;
  t.lastMark = { x: t.x, y: t.y };
  marksCtx.save(); marksCtx.translate(t.x, t.y); marksCtx.rotate(t.a);
  marksCtx.fillStyle = 'rgba(90, 58, 25, 0.2)';
  marksCtx.fillRect(-2.5, -16.5, 5, 7); marksCtx.fillRect(-2.5, 9.5, 5, 7);
  marksCtx.restore();
}
function killTank(t) {
  t.alive = false;
  for (let i = 0; i < 30; i++) {
    const angle = Math.random() * Math.PI * 2, speed = 50 + Math.random() * 150;
    particles.push({ x: t.x, y: t.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
                     life: 0.4 + Math.random() * 0.4, color: ['#ff9a2e', '#ffd34d', '#555'][i % 3] });
  }
  // やられた場所に × 印を残す
  marksCtx.strokeStyle = 'rgba(30, 22, 12, 0.75)'; marksCtx.lineWidth = 7; marksCtx.lineCap = 'round';
  marksCtx.beginPath();
  marksCtx.moveTo(t.x - 12, t.y - 12); marksCtx.lineTo(t.x + 12, t.y + 12);
  marksCtx.moveTo(t.x + 12, t.y - 12); marksCtx.lineTo(t.x - 12, t.y + 12);
  marksCtx.stroke();
}

// ───────── 描画 ─────────
function drawMap() {
  ctx.fillStyle = '#ead3a3';
  ctx.fillRect(0, 0, 960, 640);
  for (let r = 0; r < tiles.length; r++) {
    for (let c = 0; c < tiles[r].length; c++) {
      const x = c * TILE, y = r * TILE;
      if (tiles[r][c] === '#') {
        ctx.fillStyle = '#8a6234'; ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = '#c39558'; ctx.fillRect(x, y, TILE, TILE - 7);
      } else if (tiles[r][c] === 'o') {
        ctx.fillStyle = '#a07b45'; ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
        ctx.fillStyle = '#ddb77b'; ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 8);
      }
    }
  }
}
function drawTank(t) {
  ctx.save(); ctx.translate(t.x, t.y);
  ctx.save(); ctx.rotate(t.a);
  ctx.fillStyle = '#333333'; ctx.fillRect(-17, -17, 34, 9); ctx.fillRect(-17, 8, 34, 9);
  ctx.fillStyle = t.color; ctx.fillRect(-14, -10, 28, 20);
  ctx.restore();
  ctx.rotate(t.ta);
  ctx.fillStyle = t.dark; ctx.fillRect(0, -3, 25, 6);
  ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fillStyle = t.color; ctx.fill();
  ctx.restore();
}
function drawAimGuide(t) {
  const b = { x: t.x + Math.cos(t.ta) * 22, y: t.y + Math.sin(t.ta) * 22,
              vx: Math.cos(t.ta) * 4, vy: Math.sin(t.ta) * 4, bounces: 0 };
  if (isSolidAt(b.x, b.y)) return;
  for (let i = 0; i < 220; i++) {
    stepBullet(b, 1);
    if (b.bounces > MAX_BOUNCE) break;
    if (i % 4 !== 0) continue;
    ctx.fillStyle = b.bounces ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(b.x, b.y, 2.5, 0, Math.PI * 2); ctx.fill();
  }
}

// ───────── ゲームの準備とループ ─────────
function resetGame() {
  tiles = MAP.map((row) => row.split(''));
  for (let r = 0; r < tiles.length; r++) {
    for (let c = 0; c < tiles[r].length; c++) {
      if ('1234'.includes(tiles[r][c])) spawns[tiles[r][c]] = { x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 };
    }
  }
  tanks = [
    makeTank('1', '#2f6fe0', '#1d3f8a', false),   // あなた
    makeTank('2', '#d83a3a', '#7d1d1d', true),
    makeTank('3', '#35a845', '#1d6328', true),
    makeTank('4', '#e2b51e', '#8a6c0c', true),
  ];
  bullets = [];
  particles = [];
  marksCtx.clearRect(0, 0, 960, 640);
}

let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  const me = tanks[0];

  // 1. それぞれの戦車の「入力」を決める
  me.mx = 0; me.my = 0;
  if (keys.KeyA || keys.ArrowLeft) me.mx -= 1;
  if (keys.KeyD || keys.ArrowRight) me.mx += 1;
  if (keys.KeyW || keys.ArrowUp) me.my -= 1;
  if (keys.KeyS || keys.ArrowDown) me.my += 1;
  for (const t of tanks) if (t.isCpu && t.alive) thinkCpu(t, dt);

  // 2. 全員を同じルールで動かす
  for (const t of tanks) {
    if (!t.alive) continue;
    driveTank(t, t.mx, t.my, dt);
    addTread(t);
    t.cool -= dt;
  }

  // 3. 弾を動かして、当たりを調べる
  for (const b of bullets) {
    stepBullet(b, dt);
    b.age += dt;
    for (const t of tanks) {
      if (!t.alive || b.dead) continue;
      if (t === b.owner && b.age < 0.3 && b.bounces === 0) continue;   // 撃った直後の自分には当たらない
      if (Math.hypot(b.x - t.x, b.y - t.y) < 18) { b.dead = true; killTank(t); }
    }
  }
  bullets = bullets.filter((b) => !b.dead && b.bounces <= MAX_BOUNCE);
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  particles = particles.filter((p) => p.life > 0);

  // 4. 描く
  drawMap();
  ctx.drawImage(marks, 0, 0);
  if (me.alive) drawAimGuide(me);
  for (const t of tanks) if (t.alive) drawTank(t);
  for (const b of bullets) {
    ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, Math.PI * 2); ctx.fillStyle = '#333'; ctx.fill();
    ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  }
  for (const p of particles) {
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.font = 'bold 48px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#3a2410';
  if (!me.alive) ctx.fillText('やられた… R でやり直し', 480, 330);
  else if (tanks.every((t) => t === me || !t.alive)) ctx.fillText('あなたの勝ち！', 480, 330);
  ctx.textAlign = 'left';
  requestAnimationFrame(loop);
}
resetGame();
requestAnimationFrame(loop);
