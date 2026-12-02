// ===== レッスン6：キーボードで動かす =====
// ※ 実行画面を一度クリックしてから、WASD か矢印キーで動かしてね
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function drawTank(x, y, color, dark) {
  ctx.fillStyle = '#333333';
  ctx.fillRect(x - 17, y - 17, 34, 9);
  ctx.fillRect(x - 17, y + 8, 34, 9);
  ctx.fillStyle = color;
  ctx.fillRect(x - 14, y - 10, 28, 20);
  ctx.fillStyle = dark;
  ctx.fillRect(x, y - 3, 25, 6);
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

// ★オブジェクト：関係のある値をひとまとめにする { 名前: 値 }
const tank = { x: 480, y: 320, speed: 150 };

// ★押されているキーを覚えておく
const keys = {};
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;                        // 押した → true
  if (e.code.startsWith('Arrow')) e.preventDefault();  // 矢印でページがスクロールしないように
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;                       // 離した → false
});

let lastTime = performance.now();
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  // キーの状態を見て動かす（|| は「または」）
  if (keys.KeyA || keys.ArrowLeft)  tank.x -= tank.speed * dt;
  if (keys.KeyD || keys.ArrowRight) tank.x += tank.speed * dt;
  if (keys.KeyW || keys.ArrowUp)    tank.y -= tank.speed * dt;
  if (keys.KeyS || keys.ArrowDown)  tank.y += tank.speed * dt;

  // 画面の外に出ないようにする
  tank.x = Math.max(20, Math.min(940, tank.x));
  tank.y = Math.max(20, Math.min(620, tank.y));

  ctx.fillStyle = '#ead3a3';
  ctx.fillRect(0, 0, 960, 640);
  drawTank(tank.x, tank.y, '#2f6fe0', '#1d3f8a');
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
