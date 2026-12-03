// ===== レッスン21：WebAssembly で物理計算 =====
// 20万個の粒の「移動と跳ね返り」を WebAssembly で計算し、JavaScript と速さを比べます。
//   W：Wasm ⇔ JavaScript を切り替え
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 960, H = 640;
const N = 200000;

// ═════════ 小さなアセンブラ（命令を読みやすい名前で書くための道具） ═════════
function uleb(n) { const o = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b); } while (n); return o; }
function sleb(n) {   // 負の数もある整数用（i32.const で使う）
  const o = [];
  while (true) {
    const b = n & 0x7f; n >>= 7;
    if ((n === 0 && !(b & 0x40)) || (n === -1 && (b & 0x40))) { o.push(b); return o; }
    o.push(b | 0x80);
  }
}
const f32bytes = (x) => [...new Uint8Array(new Float32Array([x]).buffer)];   // 小数 → 4バイト
const vec = (items) => [...uleb(items.length), ...items.flat()];
const section = (id, bytes) => [id, ...uleb(bytes.length), ...bytes];
const name = (s) => vec([...new TextEncoder().encode(s)]);
const T = { i32: 0x7f, f32: 0x7d };

// 命令（それぞれバイト列を返す）。番号は WebAssembly の仕様で決まっているもの
const op = {
  get: (i) => [0x20, ...uleb(i)],  set: (i) => [0x21, ...uleb(i)],
  i32: (n) => [0x41, ...sleb(n)],  f32: (x) => [0x43, ...f32bytes(x)],
  i32_add: [0x6a], i32_mul: [0x6c], i32_shl: [0x74], i32_ge_u: [0x4f],
  f32_add: [0x92], f32_sub: [0x93], f32_mul: [0x94], f32_neg: [0x8c], f32_lt: [0x5d], f32_gt: [0x5e],
  load: [0x2a, 2, 0],   // f32.load  （4バイト境界, ずらし0）
  store: [0x38, 2, 0],  // f32.store
  block: [0x02, 0x40], loop: [0x03, 0x40], if_: [0x04, 0x40], end: [0x0b],
  br: (d) => [0x0c, d], br_if: (d) => [0x0d, d],
};

// ═════════ 関数 step(n, dt, w, h) を組み立てる ═════════
// メモリの並び（レッスン19の SoA と同じ）：[x を N個][y を N個][vx を N個][vy を N個]
// 引数：0=n(i32) 1=dt(f32) 2=w(f32) 3=h(f32)
// ローカル：4=i(i32, バイト位置) 5=n4(i32, n×4) 6=aP(i32) 7=aV(i32) 8=p(f32) 9=v(f32)
const [n, dt, w, h, i, n4, aP, aV, p, v] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

// 1つの軸（x か y）を進める命令列を作る関数。
// kp, kv：位置と速さが、メモリの何番目の列にあるか。lim：その軸の画面の大きさ
function axis(kp, kv, lim) {
  return [
    // aP = i + n4 * kp   （位置のアドレス）、 aV = i + n4 * kv （速さのアドレス）
    ...op.get(i), ...op.get(n4), ...op.i32(kp), ...op.i32_mul, ...op.i32_add, ...op.set(aP),
    ...op.get(i), ...op.get(n4), ...op.i32(kv), ...op.i32_mul, ...op.i32_add, ...op.set(aV),
    // p = mem[aP] + mem[aV] * dt、 v = mem[aV]
    ...op.get(aV), ...op.load, ...op.set(v),
    ...op.get(aP), ...op.load, ...op.get(v), ...op.get(dt), ...op.f32_mul, ...op.f32_add, ...op.set(p),
    // if (p < 0) { p = -p; v = -v }
    ...op.get(p), ...op.f32(0), ...op.f32_lt, ...op.if_,
      ...op.get(p), ...op.f32_neg, ...op.set(p), ...op.get(v), ...op.f32_neg, ...op.set(v),
    ...op.end,
    // if (p > lim) { p = lim + lim - p; v = -v }
    ...op.get(p), ...op.get(lim), ...op.f32_gt, ...op.if_,
      ...op.get(lim), ...op.get(lim), ...op.f32_add, ...op.get(p), ...op.f32_sub, ...op.set(p),
      ...op.get(v), ...op.f32_neg, ...op.set(v),
    ...op.end,
    // mem[aP] = p、 mem[aV] = v
    ...op.get(aP), ...op.get(p), ...op.store,
    ...op.get(aV), ...op.get(v), ...op.store,
  ];
}

const body = [
  ...op.i32(0), ...op.set(i),                                       // i = 0
  ...op.get(n), ...op.i32(2), ...op.i32_shl, ...op.set(n4),        // n4 = n << 2（×4）
  ...op.block, ...op.loop,
    ...op.get(i), ...op.get(n4), ...op.i32_ge_u, ...op.br_if(1),   // i >= n4 ならループを抜ける
    ...axis(0, 2, w),                                               // x と vx
    ...axis(1, 3, h),                                               // y と vy
    ...op.get(i), ...op.i32(4), ...op.i32_add, ...op.set(i),       // i += 4（次の粒）
    ...op.br(0),                                                    // ループの先頭へ
  ...op.end, ...op.end,
  ...op.end,                                                        // 関数の終わり
];
const locals = vec([[4, T.i32], [2, T.f32]]);                       // i32 を4個、f32 を2個

const PAGES = Math.ceil((N * 16) / 65536);   // メモリは 64KiB 単位（1粒 = 4つの値 × 4バイト）
const bytes = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  ...section(1, vec([[0x60, ...vec([T.i32, T.f32, T.f32, T.f32]), ...vec([])]])),   // 型：(i32,f32,f32,f32) → なし
  ...section(3, vec([0])),                                                           // 関数0番は型0番
  ...section(5, vec([[0x00, ...uleb(PAGES)]])),                                      // メモリ（最小 PAGES ページ）
  ...section(7, vec([[...name('step'), 0x00, 0], [...name('mem'), 0x02, 0]])),       // step と mem を公開
  ...section(10, vec([vec([...locals, ...body])])),                                  // 中身
]);
console.log(`Wasm：${bytes.length} バイト、正しい？ ${WebAssembly.validate(bytes)}、メモリ ${PAGES} ページ`);

// ═════════ 準備：Wasm のメモリを、JavaScript からも Float32Array として見る ═════════
let wasmStep = null, px, py, pvx, pvy;
WebAssembly.instantiate(bytes).then(({ instance }) => {
  wasmStep = instance.exports.step;
  const buf = instance.exports.mem.buffer;      // Wasm と JS が「同じメモリ」を共有する
  px = new Float32Array(buf, 0, N);
  py = new Float32Array(buf, N * 4, N);
  pvx = new Float32Array(buf, N * 8, N);
  pvy = new Float32Array(buf, N * 12, N);
  for (let k = 0; k < N; k++) {
    const a = Math.random() * Math.PI * 2, s = 20 + Math.random() * 120;
    px[k] = Math.random() * W; py[k] = Math.random() * H;
    pvx[k] = Math.cos(a) * s; pvy[k] = Math.sin(a) * s;
  }
  requestAnimationFrame(loop);
});

// 比べる相手：まったく同じ計算の JavaScript 版（同じメモリを読み書き）
function jsStep(count, dt) {
  for (let k = 0; k < count; k++) {
    let x = px[k] + pvx[k] * dt, y = py[k] + pvy[k] * dt;
    if (x < 0) { x = -x; pvx[k] = -pvx[k]; }
    if (x > W) { x = W + W - x; pvx[k] = -pvx[k]; }
    if (y < 0) { y = -y; pvy[k] = -pvy[k]; }
    if (y > H) { y = H + H - y; pvy[k] = -pvy[k]; }
    px[k] = x; py[k] = y;
  }
}

// ═════════ ループ ═════════
const image = ctx.createImageData(W, H);
const pixels = new Uint32Array(image.data.buffer);
let useWasm = true;
const avg = { wasm: 0, js: 0 };
window.addEventListener('keydown', (e) => { if (e.code === 'KeyW') useWasm = !useWasm; });

let lastTime = performance.now();
function loop(now) {
  const step = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;

  const t0 = performance.now();
  if (useWasm) wasmStep(N, step, W, H); else jsStep(N, step);
  const ms = performance.now() - t0;
  const key = useWasm ? 'wasm' : 'js';
  avg[key] = avg[key] ? avg[key] * 0.9 + ms * 0.1 : ms;

  pixels.fill(0xffa3d3ea);
  for (let k = 0; k < N; k++) {
    const x = px[k] | 0, y = py[k] | 0;
    if (x >= 0 && x < W && y >= 0 && y < H) pixels[y * W + x] = useWasm ? 0xff2a1dd8 : 0xffe06f2f;
  }
  ctx.putImageData(image, 0, 0);

  ctx.fillStyle = 'rgba(30,23,16,0.88)';
  ctx.fillRect(12, 12, 470, 100);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(`計算：${useWasm ? 'WebAssembly（赤）' : 'JavaScript（青）'}　W で切替`, 24, 38);
  ctx.fillText(`WebAssembly：${avg.wasm ? avg.wasm.toFixed(2) + ' ms' : '—'}`, 24, 66);
  ctx.fillText(`JavaScript　：${avg.js ? avg.js.toFixed(2) + ' ms' : '—'}`, 24, 92);
  requestAnimationFrame(loop);
}
