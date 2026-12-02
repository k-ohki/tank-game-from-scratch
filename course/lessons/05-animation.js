// ===== レッスン5：動かす（アニメーション） =====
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

let x = 0;
const y = 320;
const speed = 150;   // 1秒に 150 ピクセル進む

// アニメーションは「消す → 少し動かす → 描く」を高速でくり返すパラパラ漫画です。
let lastTime = performance.now();

function loop(now) {
  // ★dt = 前の絵から何秒たったか。速さ × dt で進めると、
  //   パソコンが速くても遅くても同じ速さで動きます。
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  x = x + speed * dt;
  if (x > 1000) x = -40;   // ★if 文：右端を過ぎたら左へ戻す

  ctx.fillStyle = '#ead3a3';        // 消す（背景でぬりつぶす）
  ctx.fillRect(0, 0, 960, 640);
  drawTank(x, y, '#2f6fe0', '#1d3f8a');  // 描く

  requestAnimationFrame(loop);      // 「次の絵を描くときに、また loop を呼んで」
}
requestAnimationFrame(loop);
