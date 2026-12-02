// ===== レッスン4：関数とくり返し =====
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

ctx.fillStyle = '#ead3a3';
ctx.fillRect(0, 0, 960, 640);

// ★関数：何度も使う手順に名前をつけてまとめる
// x, y は戦車の中心。color は本体の色、dark は濃い色。
function drawTank(x, y, color, dark) {
  ctx.fillStyle = '#333333';                 // キャタピラ
  ctx.fillRect(x - 17, y - 17, 34, 9);
  ctx.fillRect(x - 17, y + 8, 34, 9);
  ctx.fillStyle = color;                     // 車体
  ctx.fillRect(x - 14, y - 10, 28, 20);
  ctx.fillStyle = dark;                      // 砲身
  ctx.fillRect(x, y - 3, 25, 6);
  ctx.beginPath();                           // 砲塔
  ctx.arc(x, y, 9, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

// 関数を呼び出す（使う）
drawTank(100, 100, '#2f6fe0', '#1d3f8a');

// ★配列：たくさんの値を順番に並べたもの。[0] が最初
const colors = ['#2f6fe0', '#d83a3a', '#35a845', '#e2b51e'];
const darks  = ['#1d3f8a', '#7d1d1d', '#1d6328', '#8a6c0c'];

// ★for 文：同じことをくり返す（i が 0,1,2,3 と変わる）
for (let i = 0; i < 4; i++) {
  drawTank(250 + i * 150, 320, colors[i], darks[i]);
}

console.log('戦車を', colors.length + 1, '台描きました');
