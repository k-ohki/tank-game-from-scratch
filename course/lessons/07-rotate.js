// ===== レッスン7：回転させて狙う =====
// WASD で移動、マウス（スマホは指）で砲塔が向きます
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ★向き（角度）つきの戦車を描く
// 角度はラジアン：0 が右、Math.PI/2 が下、Math.PI が左（1周 = Math.PI*2）
function drawTank(x, y, bodyAngle, turretAngle, color, dark) {
  ctx.save();                 // 今の「筆の状態」を保存
  ctx.translate(x, y);        // 原点(0,0)を戦車の中心へ移動

  ctx.save();
  ctx.rotate(bodyAngle);      // 車体の向きに回す
  ctx.fillStyle = '#333333';
  ctx.fillRect(-17, -17, 34, 9);
  ctx.fillRect(-17, 8, 34, 9);
  ctx.fillStyle = color;
  ctx.fillRect(-14, -10, 28, 20);
  ctx.restore();              // 回転を元に戻す

  ctx.rotate(turretAngle);    // 砲塔の向きに回す
  ctx.fillStyle = dark;
  ctx.fillRect(0, -3, 25, 6);
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  ctx.restore();              // 最初に保存した状態に戻す
}

const tank = { x: 480, y: 320, a: 0, ta: 0, speed: 150 };  // a=車体の向き, ta=砲塔の向き

const keys = {};
window.addEventListener('keydown', (e) => { keys[e.code] = true; if (e.code.startsWith('Arrow')) e.preventDefault(); });
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

// ★画面の位置 → キャンバスの座標 に変換（キャンバスは拡大縮小して表示されているため）
function toCanvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height };
}
// ★マウスや指が動いたら、その方向を向く
canvas.addEventListener('pointermove', (e) => {
  const p = toCanvasPos(e);
  // Math.atan2(縦の差, 横の差) で「その点への角度」が求まる
  tank.ta = Math.atan2(p.y - tank.y, p.x - tank.x);
});

let lastTime = performance.now();
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  let mx = 0, my = 0;   // 進みたい方向
  if (keys.KeyA || keys.ArrowLeft)  mx -= 1;
  if (keys.KeyD || keys.ArrowRight) mx += 1;
  if (keys.KeyW || keys.ArrowUp)    my -= 1;
  if (keys.KeyS || keys.ArrowDown)  my += 1;
  if (mx !== 0 || my !== 0) {
    const len = Math.hypot(mx, my);   // 斜めでも速くならないように長さで割る
    tank.x += mx / len * tank.speed * dt;
    tank.y += my / len * tank.speed * dt;
    tank.a = Math.atan2(my, mx);      // 進む方向に車体を向ける
  }

  ctx.fillStyle = '#ead3a3';
  ctx.fillRect(0, 0, 960, 640);
  drawTank(tank.x, tank.y, tank.a, tank.ta, '#2f6fe0', '#1d3f8a');
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
