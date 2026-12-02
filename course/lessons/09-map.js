// ===== レッスン9：ステージ（マップ）を作る =====
// 文字でマップを書き、それを絵にします。（まだ壁はすり抜けます → 次のレッスンで）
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
  bullets.push({ x: tank.x + Math.cos(tank.ta) * 22, y: tank.y + Math.sin(tank.ta) * 22,
                 vx: Math.cos(tank.ta) * 270, vy: Math.sin(tank.ta) * 270 });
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
    tank.x += mx / len * tank.speed * dt;
    tank.y += my / len * tank.speed * dt;
    tank.a = Math.atan2(my, mx);
  }
  tank.cool -= dt;
  for (const b of bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
  bullets = bullets.filter((b) => b.x > 0 && b.x < 960 && b.y > 0 && b.y < 640);

  drawMap();
  drawTank(tank.x, tank.y, tank.a, tank.ta, '#2f6fe0', '#1d3f8a');
  for (const b of bullets) {
    ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, Math.PI * 2); ctx.fillStyle = '#333'; ctx.fill();
    ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
