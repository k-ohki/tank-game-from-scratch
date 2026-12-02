// ===== レッスン1：Hello, World! =====
// 「//」から後ろはコメント（メモ）です。プログラムとしては無視されます。

// ① 下の「出力」欄に文字を出す
console.log('Hello, World!');
console.log('こんにちは、タンク！');
console.log(1 + 2);           // 計算もできる → 3

// ② 画面（キャンバス）に文字を書く
// canvas は「画用紙」、ctx はそこに描くための「筆」です。
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

ctx.font = 'bold 72px sans-serif';  // 文字の太さ・大きさ・書体
ctx.fillStyle = '#8a3b1c';          // 塗る色
ctx.fillText('Hello, World!', 240, 340);  // 文字, 横の位置, 縦の位置
