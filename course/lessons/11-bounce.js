// ===== レッスン11：弾の跳ね返り =====
// 弾は壁で1回だけ跳ね返ります。点線は「撃ったらこう飛ぶ」という予告です
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ★1文字 = 1マス（40×40ピクセル）。# = 壁, o = コルク, . = 床, 1 = スタート位置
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
// ★文字列を1文字ずつの配列にしておく（あとでコルクを壊して書き換えるため）
//   tiles[行][列] で1マスの文字が取れる
const tiles = MAP.map((row) => row.split(''));

// スタート位置「1」を探す（二重の for 文で全マスを調べる）
const tank = { x: 0, y: 0, a: 0, ta: 0, speed: 150, cool: 0 };
for (let r = 0; r < tiles.length; r++) {
  for (let c = 0; c < tiles[r].length; c++) {
    if (tiles[r][c] === '1') {
      tank.x = c * TILE + TILE / 2;   // マスの中心
      tank.y = r * TILE + TILE / 2;
    }
  }
}

// ★その点が壁（# か o）の中かどうか
//   ピクセルの座標を TILE で割って切り捨てると「何マス目か」が分かる
function isSolidAt(x, y) {
  const c = Math.floor(x / TILE), r = Math.floor(y / TILE);
  if (r < 0 || c < 0 || r >= tiles.length || c >= tiles[0].length) return true; // 画面の外も壁あつかい
  return tiles[r][c] === '#' || tiles[r][c] === 'o';
}

// ★戦車を 28×28 の正方形と考えて、4つの角が壁に入っていないか調べる
const HALF = 14;
function tankHitsWall(x, y) {
  return isSolidAt(x - HALF, y - HALF) || isSolidAt(x + HALF - 0.01, y - HALF) ||
         isSolidAt(x - HALF, y + HALF - 0.01) || isSolidAt(x + HALF - 0.01, y + HALF - 0.01);
}

// ★横と縦を「別々に」動かすのがコツ。ぶつかった方向だけ元に戻すので、
//   壁に斜めに当たっても、壁に沿ってスルスル進める
function moveTank(t, dx, dy) {
  t.x += dx;
  if (tankHitsWall(t.x, t.y)) t.x -= dx;
  t.y += dy;
  if (tankHitsWall(t.x, t.y)) t.y -= dy;
}

// ★弾を dt 秒ぶん進める。壁に当たったら跳ね返る（ビリヤードの球と同じ）
//   横の壁に当たったら横の速さを逆に、縦の壁なら縦の速さを逆にするだけ！
const MAX_BOUNCE = 1;
function stepBullet(b, dt) {
  const nx = b.x + b.vx * dt;
  if (isSolidAt(nx, b.y)) { b.vx = -b.vx; b.bounces++; } else { b.x = nx; }
  const ny = b.y + b.vy * dt;
  if (isSolidAt(b.x, ny)) { b.vy = -b.vy; b.bounces++; } else { b.y = ny; }
}

// ★撃たずに「もし撃ったらどう飛ぶか」を計算して、点を集める（シミュレーション）
function predictPath(x, y, angle) {
  const b = { x, y, vx: Math.cos(angle) * 4, vy: Math.sin(angle) * 4, bounces: 0 };
  const points = [];
  for (let i = 0; i < 220 && b.bounces <= MAX_BOUNCE; i++) {
    stepBullet(b, 1);                          // 速さ4 × 1 = 4ピクセルずつ進める
    if (i % 4 === 0) points.push({ x: b.x, y: b.y, bounced: b.bounces > 0 });
  }
  return points;
}

function drawMap() {
  ctx.fillStyle = '#ead3a3';
  ctx.fillRect(0, 0, 960, 640);
  for (let r = 0; r < tiles.length; r++) {
    for (let c = 0; c < tiles[r].length; c++) {
      const x = c * TILE, y = r * TILE;
      if (tiles[r][c] === '#') {
        ctx.fillStyle = '#8a6234'; ctx.fillRect(x, y, TILE, TILE);          // 側面（暗い）
        ctx.fillStyle = '#c39558'; ctx.fillRect(x, y, TILE, TILE - 7);      // 上面（明るい）
      } else if (tiles[r][c] === 'o') {
        ctx.fillStyle = '#a07b45'; ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
        ctx.fillStyle = '#ddb77b'; ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 8);
      }
    }
  }
}

function drawTank(x, y, bodyAngle, turretAngle, color, dark) {
  ctx.save(); ctx.translate(x, y);
  ctx.save(); ctx.rotate(bodyAngle);
  ctx.fillStyle = '#333333'; ctx.fillRect(-17, -17, 34, 9); ctx.fillRect(-17, 8, 34, 9);
  ctx.fillStyle = color; ctx.fillRect(-14, -10, 28, 20);
  ctx.restore();
  ctx.rotate(turretAngle);
  ctx.fillStyle = dark; ctx.fillRect(0, -3, 25, 6);
  ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  ctx.restore();
}

let bullets = [];
function fire() {
  if (tank.cool > 0 || bullets.length >= 5) return;
  if (isSolidAt(tank.x + Math.cos(tank.ta) * 22, tank.y + Math.sin(tank.ta) * 22)) return; // 砲口が壁の中なら撃てない
  bullets.push({ x: tank.x + Math.cos(tank.ta) * 22, y: tank.y + Math.sin(tank.ta) * 22,
                 vx: Math.cos(tank.ta) * 270, vy: Math.sin(tank.ta) * 270, bounces: 0 });
  tank.cool = 0.2;
}

const keys = {};
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') fire();
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
function toCanvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height };
}
function aimAt(e) { const p = toCanvasPos(e); tank.ta = Math.atan2(p.y - tank.y, p.x - tank.x); }
canvas.addEventListener('pointermove', aimAt);
canvas.addEventListener('pointerdown', (e) => { aimAt(e); fire(); });

let lastTime = performance.now();
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  let mx = 0, my = 0;
  if (keys.KeyA || keys.ArrowLeft) mx -= 1;
  if (keys.KeyD || keys.ArrowRight) mx += 1;
  if (keys.KeyW || keys.ArrowUp) my -= 1;
  if (keys.KeyS || keys.ArrowDown) my += 1;
  if (mx !== 0 || my !== 0) {
    const len = Math.hypot(mx, my);
    moveTank(tank, mx / len * tank.speed * dt, my / len * tank.speed * dt);  // ★壁を考えて動かす
    tank.a = Math.atan2(my, mx);
  }
  tank.cool -= dt;
  for (const b of bullets) stepBullet(b, dt);
  bullets = bullets.filter((b) => b.bounces <= MAX_BOUNCE);   // ★跳ね返りすぎた弾は消す

  drawMap();
  // ★照準の点線（跳ね返った後はうすく）
  const sx = tank.x + Math.cos(tank.ta) * 22, sy = tank.y + Math.sin(tank.ta) * 22;
  if (!isSolidAt(sx, sy)) {
    for (const p of predictPath(sx, sy, tank.ta)) {
      ctx.fillStyle = p.bounced ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  drawTank(tank.x, tank.y, tank.a, tank.ta, '#2f6fe0', '#1d3f8a');
  for (const b of bullets) {
    ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, Math.PI * 2); ctx.fillStyle = '#333'; ctx.fill();
    ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
