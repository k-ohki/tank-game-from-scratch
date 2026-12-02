// ===== レッスン3：図形を組み合わせて戦車を描く =====
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

ctx.fillStyle = '#ead3a3';
ctx.fillRect(0, 0, 960, 640);

// 描いた順に上へ重なっていきます（後から描いたものが上）。

// ① キャタピラ（上と下）
ctx.fillStyle = '#333333';
ctx.fillRect(400, 240, 160, 40);   // 上のキャタピラ
ctx.fillRect(400, 360, 160, 40);   // 下のキャタピラ

// ② 車体
ctx.fillStyle = '#2f6fe0';
ctx.fillRect(415, 265, 130, 110);

// ③ 砲身（右へのびる棒）
ctx.fillStyle = '#1d3f8a';
ctx.fillRect(480, 305, 120, 30);

// ④ 砲塔（まるい部分）
ctx.beginPath();                          // 「これから新しい形を描くよ」
ctx.arc(480, 320, 45, 0, Math.PI * 2);    // 円：中心x, 中心y, 半径, 開始角, 終了角
ctx.fillStyle = '#2f6fe0';
ctx.fill();                               // 形を塗る

// ⑤ 光っているところ（白くて半透明）
ctx.beginPath();
ctx.arc(465, 305, 15, 0, Math.PI * 2);
ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';  // 最後の数字が透明度（0〜1）
ctx.fill();
