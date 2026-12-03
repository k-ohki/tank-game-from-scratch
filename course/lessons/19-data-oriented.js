// ===== レッスン19：データの並べ方で速さが変わる（TypedArray とデータ指向） =====
// 20万個の粒を動かします。M キーで「データの並べ方」を切り替えて、計算時間を比べよう。
//   M：オブジェクトの配列 ⇔ 種類ごとの数値配列（Float32Array）
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 960, H = 640;
const N = 200000;

// ── 並べ方A：オブジェクトの配列（AoS = Array of Structures） ──
// [{x, y, vx, vy}, {x, y, vx, vy}, ...]  1粒ずつ別々の箱。箱はメモリのあちこちに置かれる
const objects = [];

// ── 並べ方B：種類ごとの数値配列（SoA = Structure of Arrays） ──
// x: [x0, x1, x2, ...]  y: [...]  vx: [...]  vy: [...]
// Float32Array は「32ビットの小数だけ」を、すき間なく一列に並べる専用の配列
const px = new Float32Array(N), py = new Float32Array(N);
const pvx = new Float32Array(N), pvy = new Float32Array(N);

for (let i = 0; i < N; i++) {
  const x = Math.random() * W, y = Math.random() * H;
  const a = Math.random() * Math.PI * 2, s = 20 + Math.random() * 120;
  objects.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s });
  px[i] = x; py[i] = y; pvx[i] = Math.cos(a) * s; pvy[i] = Math.sin(a) * s;
}

// 同じ計算（移動して、壁で跳ね返る）を、2つの並べ方で書く
function updateObjects(dt) {
  for (let i = 0; i < N; i++) {
    const p = objects[i];
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.x < 0) { p.x = -p.x; p.vx = -p.vx; } else if (p.x > W) { p.x = 2 * W - p.x; p.vx = -p.vx; }
    if (p.y < 0) { p.y = -p.y; p.vy = -p.vy; } else if (p.y > H) { p.y = 2 * H - p.y; p.vy = -p.vy; }
  }
}
function updateArrays(dt) {
  for (let i = 0; i < N; i++) {
    let x = px[i] + pvx[i] * dt, y = py[i] + pvy[i] * dt;
    if (x < 0) { x = -x; pvx[i] = -pvx[i]; } else if (x > W) { x = 2 * W - x; pvx[i] = -pvx[i]; }
    if (y < 0) { y = -y; pvy[i] = -pvy[i]; } else if (y > H) { y = 2 * H - y; pvy[i] = -pvy[i]; }
    px[i] = x; py[i] = y;
  }
}

// ── 描画：20万個を fillRect で描くと、それだけで遅い。画素を直接書きこむ ──
// ImageData の中身を Uint32Array として見ると、1画素 = 1つの数として書ける
const image = ctx.createImageData(W, H);
const pixels = new Uint32Array(image.data.buffer);
const BG = 0xffa3d3ea;   // 色は「透明度・青・緑・赤」の順（リトルエンディアンのため逆順）
const DOT = 0xffe06f2f;
function draw(getX, getY) {
  pixels.fill(BG);
  for (let i = 0; i < N; i++) {
    const x = getX(i) | 0, y = getY(i) | 0;   // | 0 で小数を切り捨てて整数に
    if (x >= 0 && x < W && y >= 0 && y < H) pixels[y * W + x] = DOT;
  }
  ctx.putImageData(image, 0, 0);
}

let useArrays = false;
const avg = { objects: 0, arrays: 0 };
window.addEventListener('keydown', (e) => { if (e.code === 'KeyM') useArrays = !useArrays; });

let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;

  // 計算の時間だけを測る（描画は両方とも同じなので、比べる対象から外す）
  const t0 = performance.now();
  if (useArrays) updateArrays(dt); else updateObjects(dt);
  const ms = performance.now() - t0;
  const key = useArrays ? 'arrays' : 'objects';
  avg[key] = avg[key] ? avg[key] * 0.9 + ms * 0.1 : ms;

  if (useArrays) draw((i) => px[i], (i) => py[i]);
  else draw((i) => objects[i].x, (i) => objects[i].y);

  ctx.fillStyle = 'rgba(30,23,16,0.88)';
  ctx.fillRect(12, 12, 520, 110);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(`今の並べ方：${useArrays ? 'Float32Array（SoA）' : 'オブジェクトの配列（AoS）'}  M で切替`, 24, 38);
  ctx.fillText(`オブジェクトの配列：${avg.objects ? avg.objects.toFixed(2) + ' ms' : '—'}`, 24, 66);
  ctx.fillText(`Float32Array　　　：${avg.arrays ? avg.arrays.toFixed(2) + ' ms' : '—'}`, 24, 92);
  ctx.font = '14px sans-serif';
  ctx.fillText(`粒の数 ${N.toLocaleString()}。どちらも同じ計算（移動と跳ね返り）をしています`, 24, 114);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
