// ===== レッスン12：当てる・やられる（円の当たり判定と爆発） =====
// 3台の的（まと）を全部こわそう。自分の弾にも当たるので注意！ R でやり直し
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

// スタート位置 1〜4 を全部探して、spawns['1'] のように取り出せるようにする
const spawns = {};
for (let r = 0; r < tiles.length; r++) {
  for (let c = 0; c < tiles[r].length; c++) {
    if ('1234'.includes(tiles[r][c])) spawns[tiles[r][c]] = { x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 };
  }
}

// ★自分の戦車と、的（まと）の戦車
const tank = { x: 0, y: 0, a: 0, ta: 0, speed: 150, cool: 0, alive: true };
let targets = [];
let particles = [];   // 爆発の粒

function resetGame() {
  Object.assign(tank, spawns['1'], { a: 0, ta: 0, alive: true });  // spawns['1'] の x, y をコピー
  targets = [
    { ...spawns['2'], a: Math.PI, ta: Math.PI, alive: true, color: '#d83a3a', dark: '#7d1d1d' },
    { ...spawns['3'], a: 0, ta: 0, alive: true, color: '#35a845', dark: '#1d6328' },
    { ...spawns['4'], a: Math.PI, ta: Math.PI, alive: true, color: '#e2b51e', dark: '#8a6c0c' },
  ];
  bullets = [];
  particles = [];
}

// ★爆発：小さな粒をランダムな方向へ飛び散らせる
function explode(x, y) {
  for (let i = 0; i < 30; i++) {
    const angle = Math.random() * Math.PI * 2, speed = 50 + Math.random() * 150;
    particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
                     life: 0.4 + Math.random() * 0.4, color: ['#ff9a2e', '#ffd34d', '#555'][i % 3] });
  }
}

// ★2つの円が重なっているか：中心どうしの距離 < 半径の合計
function circlesHit(a, b, radius) {
  return Math.hypot(a.x - b.x, a.y - b.y) < radius;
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
  if (!tank.alive || tank.cool > 0 || bullets.length >= 5) return;
  if (isSolidAt(tank.x + Math.cos(tank.ta) * 22, tank.y + Math.sin(tank.ta) * 22)) return; // 砲口が壁の中なら撃てない
  bullets.push({ x: tank.x + Math.cos(tank.ta) * 22, y: tank.y + Math.sin(tank.ta) * 22,
                 vx: Math.cos(tank.ta) * 270, vy: Math.sin(tank.ta) * 270, bounces: 0, age: 0 });
  tank.cool = 0.2;
}

const keys = {};
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') fire();
  if (e.code === 'KeyR') resetGame();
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
  if (tank.alive && (mx !== 0 || my !== 0)) {
    const len = Math.hypot(mx, my);
    moveTank(tank, mx / len * tank.speed * dt, my / len * tank.speed * dt);  // ★壁を考えて動かす
    tank.a = Math.atan2(my, mx);
  }
  tank.cool -= dt;
  for (const b of bullets) { stepBullet(b, dt); b.age += dt; }

  // ★弾が戦車に当たったか調べる
  for (const b of bullets) {
    for (const t of targets) {
      if (t.alive && circlesHit(b, t, 18)) { t.alive = false; b.dead = true; explode(t.x, t.y); }
    }
    // 自分の弾でも、撃った直後でなければ当たる（跳ね返ってきた弾に注意！）
    const justFired = b.age < 0.3 && b.bounces === 0;
    if (tank.alive && !justFired && circlesHit(b, tank, 18)) {
      tank.alive = false; b.dead = true; explode(tank.x, tank.y);
      console.log('やられた…  R でやり直し');
    }
  }
  bullets = bullets.filter((b) => !b.dead && b.bounces <= MAX_BOUNCE);

  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  particles = particles.filter((p) => p.life > 0);

  drawMap();
  // ★照準の点線（跳ね返った後はうすく）
  const sx = tank.x + Math.cos(tank.ta) * 22, sy = tank.y + Math.sin(tank.ta) * 22;
  if (tank.alive && !isSolidAt(sx, sy)) {
    for (const p of predictPath(sx, sy, tank.ta)) {
      ctx.fillStyle = p.bounced ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (const t of targets) if (t.alive) drawTank(t.x, t.y, t.a, t.ta, t.color, t.dark);
  if (tank.alive) drawTank(tank.x, tank.y, tank.a, tank.ta, '#2f6fe0', '#1d3f8a');
  for (const b of bullets) {
    ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, Math.PI * 2); ctx.fillStyle = '#333'; ctx.fill();
    ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  }
  for (const p of particles) {
    ctx.globalAlpha = Math.min(1, p.life * 2);   // 寿命が減るほど薄く
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // メッセージ
  ctx.font = 'bold 48px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#3a2410';
  if (!tank.alive) ctx.fillText('やられた… R でやり直し', 480, 330);
  else if (targets.every((t) => !t.alive)) ctx.fillText('クリア！', 480, 330);
  ctx.textAlign = 'left';
  requestAnimationFrame(loop);
}
resetGame();
requestAnimationFrame(loop);
