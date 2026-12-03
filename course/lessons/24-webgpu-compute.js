// ===== レッスン24：GPU で計算する（WebGPU コンピュートシェーダー） =====
// 100万個の粒の「計算」も「描画」も GPU にまかせます。CPU は命令を出すだけ。
// 画面を押している間、粒が指（マウス）に引き寄せられます。
const canvas = document.getElementById('game');
const W = canvas.width, H = canvas.height;
const COUNT = 1000000;      // 粒の数。変えて試してみよう
const WORKGROUP = 64;       // GPU が一度にまとめて動かす作業員の人数

const hud = document.createElement('div');
hud.style.cssText = 'position:fixed;left:8px;top:8px;padding:6px 12px;background:rgba(30,23,16,.85);color:#fff;font:bold 15px sans-serif;border-radius:8px;white-space:pre;max-width:90%';
document.body.append(hud);

async function main() {
  // ═════════ ① GPU を借りる ═════════
  if (!navigator.gpu) throw new Error('このブラウザでは WebGPU が使えません（レッスン23の WebGL2 版で試そう）');
  const adapter = await navigator.gpu.requestAdapter();      // どの GPU を使うか
  if (!adapter) throw new Error('使える GPU が見つかりませんでした');
  const device = await adapter.requestDevice();              // GPU との窓口
  device.addEventListener('uncapturederror', (e) => console.error('GPU のエラー：', e.error.message));

  const context = canvas.getContext('webgpu');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  // ═════════ ② データを GPU のメモリに置く ═════════
  // 1粒 = [x, y, vx, vy] の4つの数（16バイト）。今回は AoS で並べる（GPU が1粒ずつ読むのに都合がよい）
  const data = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    const a = Math.random() * Math.PI * 2, s = 20 + Math.random() * 80;
    data.set([Math.random() * W, Math.random() * H, Math.cos(a) * s, Math.sin(a) * s], i * 4);
  }
  const particles = device.createBuffer({
    size: data.byteLength,
    // STORAGE = 計算で読み書きする、VERTEX = 描画で頂点として読む、COPY_DST = CPU から書きこむ
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(particles, 0, data);

  // 毎フレーム変わる共通の値（uniform）：dt, 画面の幅・高さ, 引き寄せの強さ, 指の位置
  const params = new Float32Array(8);
  const paramBuf = device.createBuffer({ size: params.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  // ═════════ ③ コンピュートシェーダー（WGSL という言語） ═════════
  // 粒1つにつき1人の作業員が、この関数を同時に実行する。100万人が一斉に計算するイメージ
  const computeCode = `
struct Particle { pos: vec2f, vel: vec2f };
struct Params { dt: f32, w: f32, h: f32, pull: f32, mouse: vec2f, pad: vec2f };
@group(0) @binding(0) var<storage, read_write> ps: array<Particle>;
@group(0) @binding(1) var<uniform> P: Params;

@compute @workgroup_size(${WORKGROUP})
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;                          // 自分は何番目の作業員か ＝ 何番目の粒を担当するか
  if (i >= arrayLength(&ps)) { return; } // 端数の作業員は何もしない
  var p = ps[i];
  if (P.pull > 0.0) {
    let d = P.mouse - p.pos;
    let dist = max(length(d), 20.0);     // 近すぎると力が強くなりすぎるので下限をつける
    p.vel += d / dist * 900.0 * P.dt;    // 指の方向へ加速
    p.vel *= 1.0 - 0.8 * P.dt;           // 少しずつ減速（ブレーキ）
  }
  p.pos += p.vel * P.dt;
  if (p.pos.x < 0.0)  { p.pos.x = -p.pos.x;            p.vel.x = -p.vel.x; }
  if (p.pos.x > P.w)  { p.pos.x = 2.0 * P.w - p.pos.x; p.vel.x = -p.vel.x; }
  if (p.pos.y < 0.0)  { p.pos.y = -p.pos.y;            p.vel.y = -p.vel.y; }
  if (p.pos.y > P.h)  { p.pos.y = 2.0 * P.h - p.pos.y; p.vel.y = -p.vel.y; }
  ps[i] = p;
}`;

  // 描画用のシェーダー：粒を1つの点として描く。速い粒ほど赤く
  const renderCode = `
struct Params { dt: f32, w: f32, h: f32, pull: f32, mouse: vec2f, pad: vec2f };
@group(0) @binding(0) var<uniform> P: Params;
struct Out { @builtin(position) pos: vec4f, @location(0) color: vec4f };

@vertex
fn vs(@location(0) pos: vec2f, @location(1) vel: vec2f) -> Out {
  var o: Out;
  o.pos = vec4f(pos.x / P.w * 2.0 - 1.0, 1.0 - pos.y / P.h * 2.0, 0.0, 1.0);
  let speed = clamp(length(vel) / 400.0, 0.0, 1.0);
  o.color = vec4f(mix(vec3f(0.18, 0.44, 0.88), vec3f(0.85, 0.23, 0.23), speed), 1.0);
  return o;
}
@fragment
fn fs(@location(0) color: vec4f) -> @location(0) vec4f { return color; }`;

  // シェーダーの書きまちがいを、行番号つきで出力に表示する
  async function module(code, label) {
    const m = device.createShaderModule({ code, label });
    const info = await m.getCompilationInfo();
    for (const msg of info.messages) console[msg.type === 'error' ? 'error' : 'warn'](`${label} ${msg.lineNum}行目：${msg.message}`);
    if (info.messages.some((msg) => msg.type === 'error')) throw new Error(label + ' に書きまちがいがあります');
    return m;
  }

  // ═════════ ④ パイプライン：「どのシェーダーを、どう使うか」の設定 ═════════
  const computePipeline = device.createComputePipeline({
    layout: 'auto',
    compute: { module: await module(computeCode, '計算シェーダー'), entryPoint: 'main' },
  });
  const renderModule = await module(renderCode, '描画シェーダー');
  const renderPipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: {
      module: renderModule, entryPoint: 'vs',
      // 同じ粒のバッファを、今度は「頂点」として読む（16バイトごとに1点）
      buffers: [{ arrayStride: 16, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x2' },   // pos
        { shaderLocation: 1, offset: 8, format: 'float32x2' },   // vel
      ] }],
    },
    fragment: { module: renderModule, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'point-list' },
  });

  // バインドグループ：シェーダーの @binding(番号) と、実際のバッファを結びつける
  const computeBind = device.createBindGroup({
    layout: computePipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: particles } }, { binding: 1, resource: { buffer: paramBuf } }],
  });
  const renderBind = device.createBindGroup({
    layout: renderPipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: paramBuf } }],
  });

  // ═════════ ⑤ 指（マウス）の入力 ═════════
  let pulling = false, mx = W / 2, my = H / 2;
  const toCanvas = (e) => {
    const r = canvas.getBoundingClientRect();
    mx = (e.clientX - r.left) * W / r.width; my = (e.clientY - r.top) * H / r.height;
  };
  canvas.addEventListener('pointerdown', (e) => { pulling = true; toCanvas(e); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', toCanvas);
  canvas.addEventListener('pointerup', () => { pulling = false; });
  canvas.addEventListener('pointercancel', () => { pulling = false; });

  // ═════════ ⑥ 毎フレーム：命令をまとめて GPU に送る ═════════
  let last = performance.now(), fps = 60;
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    fps = fps * 0.95 + (1 / Math.max(0.001, (now - last) / 1000)) * 0.05;
    last = now;
    params.set([dt, W, H, pulling ? 1 : 0, mx, my, 0, 0]);
    device.queue.writeBuffer(paramBuf, 0, params);

    const encoder = device.createCommandEncoder();         // 命令を書きためるノート
    const cpass = encoder.beginComputePass();               // 1. 計算
    cpass.setPipeline(computePipeline);
    cpass.setBindGroup(0, computeBind);
    cpass.dispatchWorkgroups(Math.ceil(COUNT / WORKGROUP)); //    作業員を COUNT 人ぶん出動させる
    cpass.end();
    const rpass = encoder.beginRenderPass({                 // 2. 描画
      colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store',
                           clearValue: { r: 0.92, g: 0.83, b: 0.64, a: 1 } }],
    });
    rpass.setPipeline(renderPipeline);
    rpass.setBindGroup(0, renderBind);
    rpass.setVertexBuffer(0, particles);
    rpass.draw(COUNT);
    rpass.end();
    device.queue.submit([encoder.finish()]);                // まとめて GPU へ

    hud.textContent = `粒 ${COUNT.toLocaleString()} 個（計算も描画も GPU）\n${Math.round(fps)} fps　画面を押すと引き寄せる`;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

main().catch((err) => {
  hud.textContent = err.message;
  console.error(err.message);
});
