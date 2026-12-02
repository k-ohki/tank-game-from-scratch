// ===== レッスン8：弾を撃つ（配列でたくさん管理） =====
// WASD で移動、マウスで狙ってクリック（またはスペース）で発射
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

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

const tank = { x: 480, y: 320, a: 0, ta: 0, speed: 150, cool: 0 };

// ★飛んでいる弾を入れておく配列（最初は空っぽ）
let bullets = [];
const BULLET_SPEED = 270;
const MAX_BULLETS = 5;     // 同時に撃てる数

function fire() {
  if (tank.cool > 0) return;                  // 待ち時間中は撃てない
  if (bullets.length >= MAX_BULLETS) return;  // 弾数オーバー
  // 砲口（中心から22ピクセル先）から、砲塔の向きに飛ばす
  bullets.push({
    x: tank.x + Math.cos(tank.ta) * 22,
    y: tank.y + Math.sin(tank.ta) * 22,
    vx: Math.cos(tank.ta) * BULLET_SPEED,     // 横の速さ
    vy: Math.sin(tank.ta) * BULLET_SPEED,     // 縦の速さ
  });
  tank.cool = 0.2;                            // 0.2秒は次を撃てない
  console.log('発射！ 飛んでいる弾の数:', bullets.length);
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
function aimAt(e) {
  const p = toCanvasPos(e);
  tank.ta = Math.atan2(p.y - tank.y, p.x - tank.x);
}
canvas.addEventListener('pointermove', aimAt);
canvas.addEventListener('pointerdown', (e) => { aimAt(e); fire(); });

let lastTime = performance.now();
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  let mx = 0, my = 0;
  if (keys.KeyA || keys.ArrowLeft)  mx -= 1;
  if (keys.KeyD || keys.ArrowRight) mx += 1;
  if (keys.KeyW || keys.ArrowUp)    my -= 1;
  if (keys.KeyS || keys.ArrowDown)  my += 1;
  if (mx !== 0 || my !== 0) {
    const len = Math.hypot(mx, my);
    tank.x += mx / len * tank.speed * dt;
    tank.y += my / len * tank.speed * dt;
    tank.a = Math.atan2(my, mx);
  }
  tank.cool -= dt;

  // ★全部の弾を動かす（for...of で配列の中身を1つずつ取り出す）
  for (const b of bullets) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
  }
  // ★画面の外に出た弾を消す（filter = 条件に合うものだけ残す）
  bullets = bullets.filter((b) => b.x > 0 && b.x < 960 && b.y > 0 && b.y < 640);

  ctx.fillStyle = '#ead3a3';
  ctx.fillRect(0, 0, 960, 640);
  drawTank(tank.x, tank.y, tank.a, tank.ta, '#2f6fe0', '#1d3f8a');
  for (const b of bullets) {
    ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, Math.PI * 2); ctx.fillStyle = '#333'; ctx.fill();
    ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
