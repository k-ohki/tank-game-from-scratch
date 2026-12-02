// ===== レッスン2：変数と座標 =====
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// 背景（床）をぬる：左上(0,0) から 幅960 × 高さ640
ctx.fillStyle = '#ead3a3';
ctx.fillRect(0, 0, 960, 640);

// ★変数：値に名前をつけて覚えておく箱
let x = 100;        // let は「あとで変えられる」箱
let y = 80;
const size = 60;    // const は「変えない」箱

ctx.fillStyle = '#2f6fe0';      // 青
ctx.fillRect(x, y, size, size); // 四角形：左上の x, y, 幅, 高さ

x = x + 200;                    // x を 200 増やす（右へ移動）
ctx.fillStyle = '#d83a3a';      // 赤
ctx.fillRect(x, y, size, size);

y = y + 150;                    // y を増やすと「下」へ行く
ctx.fillStyle = '#35a845';      // 緑
ctx.fillRect(x, y, size, size);

console.log('最後の位置は x =', x, ' y =', y);
