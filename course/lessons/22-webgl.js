// ===== レッスン22：GPU で描く（WebGL2 の基本） =====
// GPU（グラフィックボード）に絵を描いてもらいます。戦車が円を描いて走り、砲塔はマウス（指）を向きます。
const canvas = document.getElementById('game');
const gl = canvas.getContext('webgl2');   // 2D ではなく WebGL2 の「筆」をもらう
if (!gl) throw new Error('このブラウザでは WebGL2 が使えません');

// ═════════ ① シェーダー：GPU の上で動く小さなプログラム（GLSL という言語） ═════════
// 頂点シェーダー：頂点（三角形の角）1つごとに、画面のどこに置くかを決める
const VERTEX = `#version 300 es
in vec2 a_pos;          // 頂点の位置（戦車の中心から見たピクセル）← バッファから1つずつ届く
in vec3 a_color;        // 頂点の色
uniform vec2 u_center;  // 戦車の中心（ピクセル）← 描くたびに JS から渡す共通の値
uniform float u_angle;  // 向き
uniform vec2 u_screen;  // 画面の大きさ
out vec3 v_color;       // フラグメントシェーダーへ渡す値
out vec2 v_local;
void main() {
  float c = cos(u_angle), s = sin(u_angle);
  vec2 p = vec2(a_pos.x * c - a_pos.y * s, a_pos.x * s + a_pos.y * c) + u_center;  // 回して、動かす
  vec2 clip = p / u_screen * 2.0 - 1.0;          // ピクセル → GPU の座標（-1〜1）
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0); // GPU は上が +y なので反転
  v_color = a_color;
  v_local = a_pos;
}`;
// フラグメントシェーダー：塗る画素1つごとに、色を決める
const FRAGMENT = `#version 300 es
precision mediump float;
in vec3 v_color;        // 頂点の色が、三角形の中でなめらかに混ざって届く
in vec2 v_local;
out vec4 outColor;
void main() {
  float light = 1.0 - (v_local.y + 70.0) / 140.0 * 0.35;   // 上ほど明るく（光が上から当たる感じ）
  outColor = vec4(v_color * light, 1.0);
}`;

function compile(type, source) {
  const s = gl.createShader(type);
  gl.shaderSource(s, source);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('シェーダーの書きまちがい：\n' + gl.getShaderInfoLog(s));
  return s;
}
const program = gl.createProgram();
gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
gl.linkProgram(program);
if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));

// ═════════ ② 形を三角形に分ける ═════════
// GPU が描けるのは基本的に「三角形」だけ。四角形は三角形2つ、円は細い三角形をたくさん並べる
function rect(out, x, y, w, h, color) {
  const [a, b, c, d] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  for (const v of [a, b, c, a, c, d]) out.push(...v, ...color);   // 1頂点 = x, y, r, g, b
}
function circle(out, r, color, steps = 24) {
  for (let k = 0; k < steps; k++) {
    const t0 = (k / steps) * Math.PI * 2, t1 = ((k + 1) / steps) * Math.PI * 2;
    out.push(0, 0, ...color, Math.cos(t0) * r, Math.sin(t0) * r, ...color, Math.cos(t1) * r, Math.sin(t1) * r, ...color);
  }
}
const BLUE = [0.18, 0.44, 0.88], DARK = [0.11, 0.25, 0.54], TREAD = [0.2, 0.2, 0.2];
const hull = [];   // 車体（キャタピラ＋本体）
rect(hull, -68, -68, 136, 36, TREAD);
rect(hull, -68, 32, 136, 36, TREAD);
rect(hull, -56, -40, 112, 80, BLUE);
const turret = []; // 砲塔（砲身＋円）
rect(turret, 0, -12, 100, 24, DARK);
circle(turret, 40, DARK);
circle(turret, 34, BLUE);

// ═════════ ③ バッファ：頂点データを GPU のメモリへ送る ═════════
// VAO（Vertex Array Object）＝「このバッファをこう読む」という設定のセット
function upload(data) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);   // 一度送ったら変えない
  const stride = 5 * 4;   // 1頂点 = 5つの数 × 4バイト
  const posLoc = gl.getAttribLocation(program, 'a_pos');
  const colLoc = gl.getAttribLocation(program, 'a_color');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, stride, 0);        // 先頭から2つ
  gl.enableVertexAttribArray(colLoc);
  gl.vertexAttribPointer(colLoc, 3, gl.FLOAT, false, stride, 2 * 4);    // 3つ目から3つ
  return { vao, count: data.length / 5 };
}
const hullMesh = upload(hull), turretMesh = upload(turret);

const u = {
  center: gl.getUniformLocation(program, 'u_center'),
  angle: gl.getUniformLocation(program, 'u_angle'),
  screen: gl.getUniformLocation(program, 'u_screen'),
};

// ═════════ ④ 毎フレーム描く ═════════
let aim = 0, mouse = { x: 480, y: 320 };
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse = { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height };
});

function draw(mesh, x, y, angle) {
  gl.bindVertexArray(mesh.vao);
  gl.uniform2f(u.center, x, y);   // 同じシェーダーでも、uniform を変えれば別の場所・向きに描ける
  gl.uniform1f(u.angle, angle);
  gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
}

function loop(now) {
  const t = now / 1000;
  const x = 480 + Math.cos(t * 0.6) * 260, y = 320 + Math.sin(t * 0.6) * 160;   // 楕円の上を走る
  const heading = Math.atan2(Math.cos(t * 0.6) * 160, -Math.sin(t * 0.6) * 260); // 進む向き（接線）
  aim = Math.atan2(mouse.y - y, mouse.x - x);

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0.92, 0.83, 0.64, 1);           // 床の色で消す
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(program);
  gl.uniform2f(u.screen, canvas.width, canvas.height);
  draw(hullMesh, x, y, heading);
  draw(turretMesh, x, y, aim);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
console.log('頂点の数：車体', hullMesh.count, '／ 砲塔', turretMesh.count);
