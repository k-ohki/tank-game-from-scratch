// ===== レッスン23：GPU で大量に描く（インスタンシング） =====
// 何万台もの戦車を「1回の命令」で描きます。↑↓ で台数を変えて、どこまで滑らかに動くか試そう。
const canvas = document.getElementById('game');
const gl = canvas.getContext('webgl2');
if (!gl) throw new Error('このブラウザでは WebGL2 が使えません');
const W = canvas.width, H = canvas.height;
const MAX = 300000;     // 用意しておく最大の台数
let count = 50000;      // 今の台数

// 画面の上に文字を重ねる（WebGL のキャンバスには fillText が使えないので、HTML の部品を使う）
const hud = document.createElement('div');
hud.style.cssText = 'position:fixed;left:8px;top:8px;padding:6px 12px;background:rgba(30,23,16,.85);color:#fff;font:bold 15px sans-serif;border-radius:8px;white-space:pre';
document.body.append(hud);

// ═════════ シェーダー ═════════
// 頂点シェーダー：四角形の角（6頂点）× 台数 回呼ばれる。
// a_corner は全員共通、a_x / a_y / a_angle / a_team は「1台ごと」に違う値（インスタンス属性）
const VERTEX = `#version 300 es
in vec2 a_corner;                 // 四角形の角（-1〜1）
in float a_x;                     // 1台ごとの位置・向き・チーム
in float a_y;
in float a_angle;
in float a_team;
uniform vec2 u_screen;
uniform float u_size;
out vec2 v_uv;                    // 四角形の中のどこか（-1〜1）
flat out int v_team;
void main() {
  float c = cos(a_angle), s = sin(a_angle);
  vec2 p = vec2(a_corner.x * c - a_corner.y * s, a_corner.x * s + a_corner.y * c) * u_size + vec2(a_x, a_y);
  vec2 clip = p / u_screen * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = a_corner;
  v_team = int(a_team);
}`;
// フラグメントシェーダー：画像を使わず、「この画素は戦車のどの部分か」を計算で決めて塗る
const FRAGMENT = `#version 300 es
precision mediump float;
in vec2 v_uv;
flat in int v_team;
out vec4 outColor;
const vec3 TEAMS[4] = vec3[4](vec3(.18,.44,.88), vec3(.85,.23,.23), vec3(.21,.66,.27), vec3(.89,.71,.12));
void main() {
  vec2 q = v_uv;
  vec3 team = TEAMS[v_team];
  vec3 col;
  float a = 1.0;
  if (abs(q.y) > 0.62 && abs(q.x) < 0.95) col = vec3(0.2);                          // キャタピラ
  else if (abs(q.x) < 0.8 && abs(q.y) < 0.55) col = team;                           // 車体
  else if (q.x > 0.0 && q.x < 1.0 && abs(q.y) < 0.13) col = team * 0.6;             // 砲身
  else a = 0.0;                                                                     // 何もない所
  if (length(q) < 0.38) col = team * 0.75;                                          // 砲塔
  if (a == 0.0 && length(q) >= 0.38) discard;                                       // 透明な所は塗らない
  outColor = vec4(col, 1.0);
}`;
function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('シェーダーの書きまちがい：\n' + gl.getShaderInfoLog(s));
  return s;
}
const program = gl.createProgram();
gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
gl.linkProgram(program);
if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
gl.useProgram(program);

// ═════════ データ（レッスン19の SoA と同じ並べ方） ═════════
const xs = new Float32Array(MAX), ys = new Float32Array(MAX), vxs = new Float32Array(MAX), vys = new Float32Array(MAX);
const angles = new Float32Array(MAX), teams = new Float32Array(MAX);
for (let i = 0; i < MAX; i++) {
  const a = Math.random() * Math.PI * 2, s = 30 + Math.random() * 70;
  xs[i] = Math.random() * W; ys[i] = Math.random() * H;
  vxs[i] = Math.cos(a) * s; vys[i] = Math.sin(a) * s;
  angles[i] = a; teams[i] = i % 4;
}

// ═════════ バッファと VAO ═════════
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);
function attribute(name, data, size, perInstance, usage) {
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  const loc = gl.getAttribLocation(program, name);
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  // ★divisor = 1：「頂点ごと」ではなく「1台（インスタンス）ごと」に次の値へ進む
  if (perInstance) gl.vertexAttribDivisor(loc, 1);
  return buf;
}
attribute('a_corner', new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), 2, false, gl.STATIC_DRAW);
const xBuf = attribute('a_x', xs, 1, true, gl.DYNAMIC_DRAW);        // 毎フレーム書きかえるので DYNAMIC
const yBuf = attribute('a_y', ys, 1, true, gl.DYNAMIC_DRAW);
const angleBuf = attribute('a_angle', angles, 1, true, gl.DYNAMIC_DRAW);
attribute('a_team', teams, 1, true, gl.STATIC_DRAW);
gl.uniform2f(gl.getUniformLocation(program, 'u_screen'), W, H);
const uSize = gl.getUniformLocation(program, 'u_size');

window.addEventListener('keydown', (e) => {
  if (e.code === 'ArrowUp') count = Math.min(MAX, count * 2);
  if (e.code === 'ArrowDown') count = Math.max(1000, Math.floor(count / 2));
  if (e.code.startsWith('Arrow')) e.preventDefault();
});

// ═════════ ループ ═════════
let lastTime = performance.now(), fps = 60, cpuMs = 0;
function loop(now) {
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  fps = fps * 0.95 + (1 / Math.max(0.001, (now - lastTime) / 1000)) * 0.05;
  lastTime = now;

  // 動かす（CPU）。向きは跳ね返ったときだけ計算しなおす（atan2 は重いので）
  const t0 = performance.now();
  for (let i = 0; i < count; i++) {
    let x = xs[i] + vxs[i] * dt, y = ys[i] + vys[i] * dt, turned = false;
    if (x < 0 || x > W) { vxs[i] = -vxs[i]; x = Math.min(W, Math.max(0, x)); turned = true; }
    if (y < 0 || y > H) { vys[i] = -vys[i]; y = Math.min(H, Math.max(0, y)); turned = true; }
    if (turned) angles[i] = Math.atan2(vys[i], vxs[i]);
    xs[i] = x; ys[i] = y;
  }
  // GPU へ送る（使っている台数ぶんだけ）
  gl.bindBuffer(gl.ARRAY_BUFFER, xBuf);     gl.bufferSubData(gl.ARRAY_BUFFER, 0, xs, 0, count);
  gl.bindBuffer(gl.ARRAY_BUFFER, yBuf);     gl.bufferSubData(gl.ARRAY_BUFFER, 0, ys, 0, count);
  gl.bindBuffer(gl.ARRAY_BUFFER, angleBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, angles, 0, count);
  cpuMs = cpuMs * 0.9 + (performance.now() - t0) * 0.1;

  gl.viewport(0, 0, W, H);
  gl.clearColor(0.92, 0.83, 0.64, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform1f(uSize, count > 100000 ? 3 : count > 20000 ? 5 : 8);   // 多いときは小さく
  // ★描く命令はこの1回だけ。「6頂点の四角形を count 個」
  gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);

  hud.textContent = `戦車 ${count.toLocaleString()} 台（↑↓ で2倍・半分）\n描く命令 1 回 / ${Math.round(fps)} fps\nCPU（移動＋送信）${cpuMs.toFixed(1)} ms`;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
