// ===== ご褒美：WebGPU 版タンク =====
// ここまで学んだことを全部つなげた完成版です。
//   ゲームのルール …… レッスン9〜16（マップ・当たり判定・跳ね返り・CPU・地雷・試合の流れ）
//   描き方 ………… レッスン23（インスタンシング：画面の全部を1回の命令で描く）
//   爆発の粒 ……… レッスン24（コンピュートシェーダー：粒の動きを GPU で計算）
//   設計 …………… レッスン17（ゲームと描画を分ける → 描画だけ WebGPU / WebGL2 に差し替えられる）
// 操作：WASD 移動 / マウス 狙う / クリック・スペース 発射 / E・右クリック 地雷 / R 最初から
const canvas = document.getElementById('game');
const W = 960, H = 640, TILE = 40;

// 画面の上に重ねる文字（スコア・メッセージ）
const ui = document.createElement('div');
ui.style.cssText = 'position:fixed;inset:0;pointer-events:none;font:bold 15px sans-serif;color:#fff';
ui.innerHTML = '<div id="sc" style="position:absolute;top:6px;left:0;right:0;display:flex;gap:6px;justify-content:center"></div>' +
  '<div id="msg" style="position:absolute;top:50%;left:0;right:0;transform:translateY(-50%);text-align:center;font-size:clamp(28px,7vw,64px);text-shadow:0 3px 0 #3a2410,0 0 12px #3a2410"></div>' +
  '<div id="tag" style="position:absolute;right:8px;bottom:6px;font-size:12px;opacity:.85;background:rgba(30,23,16,.7);padding:2px 8px;border-radius:6px"></div>';
document.body.append(ui);
const $ = (id) => ui.querySelector('#' + id);

// ═══════════════════ 1. ゲームのルール（描き方を知らない部分） ═══════════════════
const MAPS = [[
  '########################', '#1.........#..........2#', '#..........#...........#', '#...###....o....###....#',
  '#...#..............#...#', '#...#....oooooo....#...#', '#........o....o........#', '#####....o....o....#####',
  '#####....o....o....#####', '#........o....o........#', '#...#....oooooo....#...#', '#...#..............#...#',
  '#...###....o....###....#', '#..........#...........#', '#3.........#..........4#', '########################',
], [
  '########################', '#1.........oo.........2#', '#..........oo..........#', '#..####..........####..#',
  '#..#................#..#', '#..#....##....##....#..#', '#.......#......#.......#', '#oo.......####.......oo#',
  '#oo.......####.......oo#', '#.......#......#.......#', '#..#....##....##....#..#', '#..#................#..#',
  '#..####..........####..#', '#..........oo..........#', '#3.........oo.........4#', '########################',
], [
  '########################', '#1.....o........o.....2#', '#.##...o..####..o...##.#', '#.##...o........o...##.#',
  '#......................#', '#....##....oo....##....#', '#oo..##..........##..oo#', '#.........####.........#',
  '#.........####.........#', '#oo..##..........##..oo#', '#....##....oo....##....#', '#......................#',
  '#.##...o........o...##.#', '#.##...o..####..o...##.#', '#3.....o........o.....4#', '########################',
]];
const TEAM = [[0.18, 0.44, 0.88], [0.85, 0.23, 0.23], [0.21, 0.66, 0.27], [0.89, 0.71, 0.12]];
const NAMES = ['あなた', 'CPU 赤', 'CPU 緑', 'CPU 黄'];
const WIN_SCORE = 3, MAX_BOUNCE = 1;

let tiles = [], spawns = {}, tanks = [], bullets = [], mines = [], decals = [];
let phase = 'countdown', timer = 0, mapIndex = -1, roundWinner = null, shake = 0;

function isSolidAt(x, y) {
  const c = Math.floor(x / TILE), r = Math.floor(y / TILE);
  if (r < 0 || c < 0 || r >= 16 || c >= 24) return true;
  return tiles[r][c] === '#' || tiles[r][c] === 'o';
}
const tankHitsWall = (x, y) => isSolidAt(x - 14, y - 14) || isSolidAt(x + 13.99, y - 14) || isSolidAt(x - 14, y + 13.99) || isSolidAt(x + 13.99, y + 13.99);
function moveTank(t, dx, dy) {
  t.x += dx; if (tankHitsWall(t.x, t.y)) t.x -= dx;
  t.y += dy; if (tankHitsWall(t.x, t.y)) t.y -= dy;
}
function angleDiff(a, b) { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
function driveTank(t, mx, my, dt) {
  if (mx === 0 && my === 0) return;
  let target = Math.atan2(my, mx), diff = angleDiff(target, t.a), reverse = false;
  if (Math.abs(diff) > Math.PI / 2) { target += Math.PI; diff = angleDiff(target, t.a); reverse = true; }
  t.a += Math.max(-6 * dt, Math.min(6 * dt, diff));
  diff = angleDiff(target, t.a);
  const speed = 120 * Math.max(0, 1 - Math.abs(diff) / 0.7), dir = t.a + (reverse ? Math.PI : 0);
  const x0 = t.x, y0 = t.y;
  moveTank(t, Math.cos(dir) * speed * dt, Math.sin(dir) * speed * dt);
  const moved = Math.hypot(t.x - x0, t.y - y0);
  t.tread += (reverse ? -moved : moved) / 9;            // キャタピラの模様を進める
  if (Math.hypot(t.x - t.markX, t.y - t.markY) > 7) {   // 床に跡を残す
    t.markX = t.x; t.markY = t.y;
    for (const side of [-1, 1]) {
      const ox = -Math.sin(t.a) * 13 * side, oy = Math.cos(t.a) * 13 * side;
      addDecal(t.x + ox, t.y + oy, 3, 2.5, t.a, 9, [0.35, 0.23, 0.1], 0.22);
    }
  }
}
function stepBullet(b, dt) {
  const nx = b.x + b.vx * dt;
  if (isSolidAt(nx, b.y)) { b.vx = -b.vx; b.bounces++; } else b.x = nx;
  const ny = b.y + b.vy * dt;
  if (isSolidAt(b.x, ny)) { b.vy = -b.vy; b.bounces++; } else b.y = ny;
}
function fire(t) {
  if (phase !== 'playing' || !t.alive || t.cool > 0) return;
  if (bullets.filter((b) => b.owner === t).length >= (t.cpu ? 3 : 5)) return;
  const x = t.x + Math.cos(t.ta) * 24, y = t.y + Math.sin(t.ta) * 24;
  if (isSolidAt(x, y)) return;
  bullets.push({ x, y, vx: Math.cos(t.ta) * 270, vy: Math.sin(t.ta) * 270, bounces: 0, age: 0, owner: t });
  t.cool = t.cpu ? 0.7 : 0.2;
  renderer.spawn(burst(x, y, 6, [3, 3, 2], 70, 0.35, 4));
}
function layMine(t) {
  if (phase !== 'playing' || !t.alive) return;
  if (mines.filter((m) => m.owner === t).length >= 2 || mines.some((m) => Math.hypot(m.x - t.x, m.y - t.y) < 20)) return;
  mines.push({ x: t.x, y: t.y, time: 0, owner: t, exploded: false });
}
function killTank(t) {
  if (!t.alive) return;
  t.alive = false;
  addDecal(t.x, t.y, 15, 15, 0, 8, [0.12, 0.08, 0.05], 0.75);
  renderer.spawn(burst(t.x, t.y, 70, [0, 1, 0, 2, 2], 200, 0.9, 9));
  shake = Math.max(shake, 7);
}
function explodeMine(m) {
  if (m.exploded) return;
  m.exploded = true;
  for (const t of tanks) if (t.alive && Math.hypot(t.x - m.x, t.y - m.y) < 75) killTank(t);
  for (const b of bullets) if (Math.hypot(b.x - m.x, b.y - m.y) < 75) b.dead = true;
  for (let r = 0; r < 16; r++) for (let c = 0; c < 24; c++) {
    if (tiles[r][c] === 'o' && Math.hypot(c * TILE + 20 - m.x, r * TILE + 20 - m.y) < 89) {
      tiles[r][c] = '.';
      renderer.spawn(burst(c * TILE + 20, r * TILE + 20, 14, [4, 2], 90, 0.7, 6));
    }
  }
  addDecal(m.x, m.y, 62, 62, 0, 7, [0.14, 0.09, 0.04], 0.45);
  renderer.spawn(burst(m.x, m.y, 140, [0, 1, 0, 2, 2, 2], 280, 1.1, 12));
  shake = Math.max(shake, 11);
  for (const o of mines) if (Math.hypot(o.x - m.x, o.y - m.y) < 75) explodeMine(o);
}
function addDecal(...d) {
  decals.push(d);
  if (decals.length > 3000) decals.splice(0, decals.length - 3000);
}
// 爆発の粒を作る（どう動かすかは描画側＝GPU が計算する）
function burst(x, y, count, colors, speed, life, size) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.2 + Math.random() * 0.8);
    const l = life * (0.5 + Math.random() * 0.6);
    out.push([x, y, Math.cos(a) * s, Math.sin(a) * s, l, l, size * (0.5 + Math.random()), colors[i % colors.length]]);
  }
  return out;
}

// ── CPU の考え方（レッスン14）──
function shotWouldHit(t, target, angle, maxBounce) {
  const b = { x: t.x + Math.cos(angle) * 24, y: t.y + Math.sin(angle) * 24, vx: Math.cos(angle) * 6, vy: Math.sin(angle) * 6, bounces: 0 };
  if (isSolidAt(b.x, b.y)) return false;
  for (let i = 0; i < 125; i++) {
    stepBullet(b, 1);
    if (b.bounces > maxBounce) return false;
    if (i > 6 && Math.hypot(b.x - t.x, b.y - t.y) < 22) return false;
    if (Math.hypot(b.x - target.x, b.y - target.y) < 15) return true;
  }
  return false;
}
function thinkCpu(t, dt) {
  const ai = t.ai || (t.ai = { think: 0, want: t.ta, fire: false, dir: 0, dirT: 0, lx: t.x, ly: t.y, mineT: 6 + Math.random() * 6 });
  let target = null, best = Infinity;
  for (const o of tanks) if (o !== t && o.alive) { const d = Math.hypot(o.x - t.x, o.y - t.y); if (d < best) { best = d; target = o; } }
  ai.think -= dt;
  if (ai.think <= 0 && target) {
    ai.think = 0.15;
    ai.want = Math.atan2(target.y - t.y, target.x - t.x);
    ai.fire = shotWouldHit(t, target, ai.want, 0);
    for (let k = 0; !ai.fire && k < 16; k++) {
      const a = Math.random() * Math.PI * 2;
      if (shotWouldHit(t, target, a, 1)) { ai.want = a; ai.fire = true; }
    }
  }
  const turn = angleDiff(ai.want, t.ta);
  t.ta += Math.max(-3 * dt, Math.min(3 * dt, turn));
  if (ai.fire && Math.abs(turn) < 0.08 && Math.random() < dt * 2.5) fire(t);
  ai.dirT -= dt;
  if (ai.dirT <= 0 || (Math.hypot(t.x - ai.lx, t.y - ai.ly) < 0.2 && ai.dirT < 0.8)) { ai.dir = Math.random() * Math.PI * 2; ai.dirT = 1 + Math.random() * 1.5; }
  ai.lx = t.x; ai.ly = t.y;
  t.mx = Math.cos(ai.dir); t.my = Math.sin(ai.dir);
  ai.mineT -= dt;
  if (ai.mineT <= 0 && target && best < 220) { layMine(t); ai.mineT = 7 + Math.random() * 7; }
}

// ── 試合の流れ（レッスン16）──
function startMatch() {
  tanks = TEAM.map((color, i) => ({ id: i, name: NAMES[i], color, cpu: i > 0, score: 0 }));
  mapIndex = -1;
  startRound();
}
function startRound() {
  mapIndex = (mapIndex + 1) % MAPS.length;
  tiles = MAPS[mapIndex].map((row) => row.split(''));
  for (let r = 0; r < 16; r++) for (let c = 0; c < 24; c++) {
    if ('1234'.includes(tiles[r][c])) spawns[tiles[r][c]] = { x: c * TILE + 20, y: r * TILE + 20 };
  }
  tanks.forEach((t, i) => {
    const sp = spawns[i + 1], a = Math.atan2(320 - sp.y, 480 - sp.x);
    Object.assign(t, { x: sp.x, y: sp.y, a, ta: a, alive: true, cool: 0, mx: 0, my: 0, ai: null, tread: 0, markX: sp.x, markY: sp.y });
  });
  bullets = []; mines = []; decals = [];
  phase = 'countdown'; timer = 3;
}
function update(dt) {
  if (phase === 'countdown') { timer -= dt; if (timer <= 0) phase = 'playing'; }
  else if (phase === 'roundEnd') { timer -= dt; if (timer <= 0) startRound(); }
  if (phase !== 'playing') return;
  const me = tanks[0];
  me.mx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  me.my = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
  for (const t of tanks) if (t.cpu && t.alive) thinkCpu(t, dt);
  for (const t of tanks) if (t.alive) { driveTank(t, t.mx, t.my, dt); t.cool -= dt; }
  for (const b of bullets) {
    stepBullet(b, dt); b.age += dt;
    for (const t of tanks) {
      if (!t.alive || b.dead || (t === b.owner && b.age < 0.3 && b.bounces === 0)) continue;
      if (Math.hypot(b.x - t.x, b.y - t.y) < 18) { b.dead = true; killTank(t); }
    }
    for (const m of mines) if (!b.dead && !m.exploded && Math.hypot(b.x - m.x, b.y - m.y) < 12) { b.dead = true; explodeMine(m); }
    if (b.bounces > MAX_BOUNCE && !b.dead) { b.dead = true; renderer.spawn(burst(b.x, b.y, 8, [3, 2], 80, 0.3, 4)); }
  }
  bullets = bullets.filter((b) => !b.dead);
  for (const m of mines) {
    if (m.exploded) continue;
    m.time += dt;
    if (m.time >= 10) explodeMine(m);
    else if (m.time > 0.6) for (const t of tanks) if (t.alive && t !== m.owner && Math.hypot(t.x - m.x, t.y - m.y) < 38) { explodeMine(m); break; }
  }
  mines = mines.filter((m) => !m.exploded);
  const alive = tanks.filter((t) => t.alive);
  if (alive.length <= 1) {
    roundWinner = alive[0] || null;
    if (roundWinner) roundWinner.score++;
    phase = roundWinner && roundWinner.score >= WIN_SCORE ? 'gameOver' : 'roundEnd';
    timer = 3;
  }
}

// ── 入力 ──
const keys = {};
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') fire(tanks[0]);
  if (e.code === 'KeyE') layMine(tanks[0]);
  if (e.code === 'KeyR') startMatch();
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
function aimAt(e) {
  const r = canvas.getBoundingClientRect(), me = tanks[0];
  me.ta = Math.atan2((e.clientY - r.top) * H / r.height - me.y, (e.clientX - r.left) * W / r.width - me.x);
}
canvas.addEventListener('pointermove', aimAt);
canvas.addEventListener('pointerdown', (e) => { if (e.button === 2) layMine(tanks[0]); else { aimAt(e); fire(tanks[0]); } });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ═══════════════════ 2. 見た目を「インスタンス」の列にする ═══════════════════
// 画面に出るものは全部「回転できる四角形」1つで表し、中の模様は kind ごとにシェーダーが描く。
// 1インスタンス = [x, y, 半幅, 半高, 角度, kind, r, g, b, 不透明度, p1, p2]（12個の数）
const KIND = { FLOOR: 0, WALL: 1, CORK: 2, HULL: 3, TURRET: 4, CIRCLE: 5, MINE: 6, SOFT: 7, CROSS: 8, PLAIN: 9 };
const STRIDE = 12, MAX_INST = 8000;
const inst = new Float32Array(MAX_INST * STRIDE);
let count = 0;
function add(x, y, hw, hh, angle, kind, rgb, alpha = 1, p1 = 0, p2 = 0) {
  if (count >= MAX_INST) return;
  inst.set([x, y, hw, hh, angle, kind, rgb[0], rgb[1], rgb[2], alpha, p1, p2], count * STRIDE);
  count++;
}
function buildScene(now) {
  count = 0;
  add(W / 2, H / 2, W / 2, H / 2, 0, KIND.FLOOR, [0.92, 0.83, 0.64]);
  for (const d of decals) add(...d);
  for (const t of tanks) if (t.alive) add(t.x + 3, t.y + 5, 21, 19, 0, KIND.SOFT, [0, 0, 0], 0.28);   // 影
  for (let r = 0; r < 16; r++) for (let c = 0; c < 24; c++) {
    const ch = tiles[r][c];
    if (ch === '#' || ch === 'o') add(c * TILE + 25, r * TILE + 27, 21, 21, 0, KIND.SOFT, [0, 0, 0], 0.18);
  }
  for (let r = 0; r < 16; r++) for (let c = 0; c < 24; c++) {
    const ch = tiles[r][c];
    if (ch === '#') add(c * TILE + 20, r * TILE + 20, 20, 20, 0, KIND.WALL, [0.77, 0.59, 0.35]);
    if (ch === 'o') add(c * TILE + 20, r * TILE + 20, 19.5, 19.5, 0, KIND.CORK, [0.88, 0.72, 0.48], 1, c * 7.1, r * 3.3);
  }
  for (const m of mines) {
    const blink = m.time > 7.5 ? Math.floor(now / 120) % 2 : Math.floor(now / 600) % 2;
    add(m.x, m.y, 10, 10, 0, KIND.MINE, m.owner.color.map((v) => v * 0.6), 1, blink);
  }
  const me = tanks[0];
  if (me.alive && phase !== 'roundEnd' && phase !== 'gameOver') {   // 照準の点線（レッスン11）
    const b = { x: me.x + Math.cos(me.ta) * 24, y: me.y + Math.sin(me.ta) * 24, vx: Math.cos(me.ta) * 4, vy: Math.sin(me.ta) * 4, bounces: 0 };
    if (!isSolidAt(b.x, b.y)) for (let i = 0; i < 220; i++) {
      stepBullet(b, 1);
      if (b.bounces > MAX_BOUNCE) break;
      if (i % 4 === 0) add(b.x, b.y, 2.6, 2.6, 0, KIND.CIRCLE, [1, 1, 1], b.bounces ? 0.4 : 0.85);
    }
  }
  for (const t of tanks) if (t.alive) {
    add(t.x, t.y, 20, 20, t.a, KIND.HULL, t.color, 1, t.tread);
    add(t.x, t.y, 26, 26, t.ta, KIND.TURRET, t.color);
  }
  for (const b of bullets) {
    add(b.x - b.vx * 0.025, b.y - b.vy * 0.025, 3.5, 3.5, 0, KIND.SOFT, [1, 1, 1], 0.5);   // 尾
    add(b.x, b.y, 5, 5, 0, KIND.CIRCLE, [1, 1, 1]);
  }
}

// ═══════════════════ 3. 描画（WebGPU と WebGL2 の2種類。どちらも同じ「インスタンスの列」を描く） ═══════════════════
// 粒の色の番号：0 だいだい / 1 黄色 / 2 けむり / 3 白 / 4 コルク
const PALETTE = [[1.0, 0.54, 0.12], [1.0, 0.82, 0.23], [0.36, 0.33, 0.3], [1, 1, 1], [0.82, 0.64, 0.4]];

const WGSL_COMMON = `
struct U { screen: vec2f, time: f32, dt: f32, offset: vec2f, pad: vec2f };
@group(0) @binding(0) var<uniform> u: U;
fn toClip(p: vec2f) -> vec4f { let q = p + u.offset; return vec4f(q.x / u.screen.x * 2.0 - 1.0, 1.0 - q.y / u.screen.y * 2.0, 0.0, 1.0); }
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }`;

// 形ごとの塗り方（WGSL）。uv は四角形の中の位置（-1〜1）
const WGSL_SCENE = WGSL_COMMON + `
struct VOut { @builtin(position) clip: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) kind: u32,
              @location(2) color: vec4f, @location(3) param: vec2f, @location(4) world: vec2f };
@vertex fn vs(@location(0) corner: vec2f, @location(1) pos: vec2f, @location(2) half: vec2f, @location(3) angle: f32,
              @location(4) kind: f32, @location(5) color: vec4f, @location(6) param: vec2f) -> VOut {
  let c = cos(angle); let s = sin(angle); let l = corner * half;
  let p = vec2f(l.x * c - l.y * s, l.x * s + l.y * c) + pos;
  var o: VOut;
  o.clip = toClip(p); o.uv = corner; o.kind = u32(kind + 0.5); o.color = color; o.param = param; o.world = p;
  return o;
}
@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let uv = i.uv; var col = i.color.rgb; var a = i.color.a; let edge = max(abs(uv.x), abs(uv.y)); let r = length(uv);
  switch i.kind {
    case 0u: {
      let row = floor(i.world.y / 22.0); let shift = hash(vec2f(row, 1.0)) * 300.0;
      col *= 0.94 + 0.08 * hash(vec2f(row, floor((i.world.x + shift) / 260.0)));
      if (fract(i.world.y / 22.0) < 0.06 || fract((i.world.x + shift) / 260.0) < 0.006) { col *= 0.86; }
    }
    case 1u: { if (uv.y > 0.62) { col *= 0.66; } else { col *= 1.06 - 0.12 * (uv.y + 1.0); } if (edge > 0.93) { col *= 0.8; } }
    case 2u: { col *= 0.86 + 0.22 * hash(floor((uv + 1.0) * 9.0) + i.param); if (uv.y > 0.62) { col *= 0.72; } if (edge > 0.92) { col *= 0.84; } }
    case 3u: {
      if (abs(uv.y) > 0.62 && abs(uv.x) < 0.98) { col = select(vec3f(0.16), vec3f(0.3), fract(uv.x * 4.0 - i.param.x) < 0.45); }
      else if (abs(uv.x) < 0.84 && abs(uv.y) < 0.56) { col *= 1.1 - 0.28 * (uv.y + 0.56); if (abs(uv.x) > 0.75 || abs(uv.y) > 0.47) { col *= 0.72; } }
      else { discard; }
    }
    case 4u: {
      if (r < 0.37) { if (r > 0.3) { col *= 0.68; } else if (length(uv + vec2f(0.1, 0.1)) < 0.12) { col = mix(col, vec3f(1.0), 0.35); } }
      else if (uv.x > 0.0 && uv.x < 0.98 && abs(uv.y) < 0.11) { col *= select(0.62, 0.45, uv.x > 0.86); }
      else { discard; }
    }
    case 5u: { if (r > 1.0) { discard; } if (r > 0.7 && a > 0.95) { col *= 0.3; } }
    case 6u: { if (r > 1.0) { discard; } if (r < 0.68) { col = select(vec3f(0.96, 0.82, 0.25), vec3f(1.0, 0.2, 0.15), i.param.x > 0.5); } }
    case 7u: { if (r > 1.0) { discard; } a *= (1.0 - r) * (1.0 - r) * 1.6; }
    case 8u: { if (min(abs(uv.x - uv.y), abs(uv.x + uv.y)) > 0.3 || edge > 0.95) { discard; } }
    default: {}
  }
  a = clamp(a, 0.0, 1.0);
  return vec4f(col * a, a);
}`;

// 爆発の粒：計算（コンピュート）と描画（レッスン24）
const WGSL_PARTICLES = WGSL_COMMON + `
struct P { pos: vec2f, vel: vec2f, life: f32, maxLife: f32, size: f32, color: f32 };
@group(0) @binding(1) var<storage, read_write> ps: array<P>;
@compute @workgroup_size(64) fn step(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&ps)) { return; }
  var p = ps[i];
  if (p.life <= 0.0) { return; }
  p.life -= u.dt;
  p.pos += p.vel * u.dt;
  p.vel *= max(0.0, 1.0 - 3.0 * u.dt);   // 空気でだんだん止まる
  ps[i] = p;
}`;
const WGSL_PARTICLE_DRAW = WGSL_COMMON + `
var<private> PAL: array<vec3f, 5> = array<vec3f, 5>(vec3f(1.0, 0.54, 0.12), vec3f(1.0, 0.82, 0.23), vec3f(0.36, 0.33, 0.3), vec3f(1.0), vec3f(0.82, 0.64, 0.4));
struct VOut { @builtin(position) clip: vec4f, @location(0) uv: vec2f, @location(1) color: vec4f };
@vertex fn vs(@location(0) corner: vec2f, @location(1) pos: vec2f, @location(2) life: f32, @location(3) maxLife: f32,
              @location(4) size: f32, @location(5) color: f32) -> VOut {
  var o: VOut;
  let k = clamp(life / max(maxLife, 0.001), 0.0, 1.0);
  let s = select(0.0, size * (1.6 - 0.6 * k), life > 0.0);   // 消えた粒は大きさ0にして描かない
  o.clip = toClip(pos + corner * s);
  o.uv = corner;
  let ci = u32(color + 0.5);
  o.color = vec4f(PAL[ci], select(k, k * 0.6, ci == 2u));
  return o;
}
@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let r = length(i.uv);
  if (r > 1.0) { discard; }
  let a = i.color.a * (1.0 - r * r);
  return vec4f(i.color.rgb * a, a);
}`;

const QUAD = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
const MAX_PARTICLES = 8192;

async function createWebGPU() {
  if (!navigator.gpu) return null;
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', (e) => console.error('GPU のエラー：', e.error.message));
  const context = canvas.getContext('webgpu');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const uniform = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const quad = device.createBuffer({ size: QUAD.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(quad, 0, QUAD);
  const instBuf = device.createBuffer({ size: inst.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  const particles = device.createBuffer({ size: MAX_PARTICLES * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });

  const blend = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
  const quadLayout = { arrayStride: 8, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] };
  const sceneModule = device.createShaderModule({ code: WGSL_SCENE });
  const scenePipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: sceneModule, entryPoint: 'vs', buffers: [quadLayout, { arrayStride: STRIDE * 4, stepMode: 'instance', attributes: [
      { shaderLocation: 1, offset: 0, format: 'float32x2' }, { shaderLocation: 2, offset: 8, format: 'float32x2' },
      { shaderLocation: 3, offset: 16, format: 'float32' }, { shaderLocation: 4, offset: 20, format: 'float32' },
      { shaderLocation: 5, offset: 24, format: 'float32x4' }, { shaderLocation: 6, offset: 40, format: 'float32x2' }] }] },
    fragment: { module: sceneModule, entryPoint: 'fs', targets: [{ format, blend }] },
  });
  const drawModule = device.createShaderModule({ code: WGSL_PARTICLE_DRAW });
  const particlePipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: drawModule, entryPoint: 'vs', buffers: [quadLayout, { arrayStride: 32, stepMode: 'instance', attributes: [
      { shaderLocation: 1, offset: 0, format: 'float32x2' }, { shaderLocation: 2, offset: 16, format: 'float32' },
      { shaderLocation: 3, offset: 20, format: 'float32' }, { shaderLocation: 4, offset: 24, format: 'float32' },
      { shaderLocation: 5, offset: 28, format: 'float32' }] }] },
    fragment: { module: drawModule, entryPoint: 'fs', targets: [{ format, blend }] },
  });
  const computePipe = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: WGSL_PARTICLES }), entryPoint: 'step' } });
  const bind = (pipe, entries) => device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries });
  const sceneBind = bind(scenePipe, [{ binding: 0, resource: { buffer: uniform } }]);
  const particleBind = bind(particlePipe, [{ binding: 0, resource: { buffer: uniform } }]);
  const computeBind = bind(computePipe, [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: { buffer: particles } }]);

  let next = 0;   // 次に粒を書きこむ場所（リングバッファ：最後まで行ったら先頭に戻る）
  return {
    name: 'WebGPU（描画：インスタンシング / 爆発：コンピュートシェーダー）',
    spawn(list) {
      for (const p of list) {
        device.queue.writeBuffer(particles, next * 32, new Float32Array(p));
        next = (next + 1) % MAX_PARTICLES;
      }
    },
    draw(dt, offset) {
      device.queue.writeBuffer(uniform, 0, new Float32Array([W, H, performance.now() / 1000, dt, offset[0], offset[1], 0, 0]));
      device.queue.writeBuffer(instBuf, 0, inst, 0, count * STRIDE);
      const enc = device.createCommandEncoder();
      const cp = enc.beginComputePass();
      cp.setPipeline(computePipe); cp.setBindGroup(0, computeBind);
      cp.dispatchWorkgroups(MAX_PARTICLES / 64);
      cp.end();
      const rp = enc.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0.12, g: 0.09, b: 0.06, a: 1 } }] });
      rp.setPipeline(scenePipe); rp.setBindGroup(0, sceneBind);
      rp.setVertexBuffer(0, quad); rp.setVertexBuffer(1, instBuf);
      rp.draw(6, count);                                   // 画面のほぼ全部を、この1回で描く
      rp.setPipeline(particlePipe); rp.setBindGroup(0, particleBind);
      rp.setVertexBuffer(1, particles);
      rp.draw(6, MAX_PARTICLES);                           // 爆発の粒をまとめて1回で描く
      rp.end();
      device.queue.submit([enc.finish()]);
    },
  };
}

// WebGPU が使えないときの代わり：同じ見た目を WebGL2（GLSL）で描く。粒の計算は CPU で行う
function createWebGL2() {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true });
  if (!gl) return null;
  const vs = `#version 300 es
in vec2 a_corner; in vec2 a_pos; in vec2 a_half; in float a_angle; in float a_kind; in vec4 a_color; in vec2 a_param;
uniform vec2 u_screen; uniform vec2 u_offset;
out vec2 v_uv; flat out int v_kind; out vec4 v_color; out vec2 v_param; out vec2 v_world;
void main() {
  float c = cos(a_angle), s = sin(a_angle); vec2 l = a_corner * a_half;
  vec2 p = vec2(l.x * c - l.y * s, l.x * s + l.y * c) + a_pos;
  vec2 q = p + u_offset;
  gl_Position = vec4(q.x / u_screen.x * 2.0 - 1.0, 1.0 - q.y / u_screen.y * 2.0, 0.0, 1.0);
  v_uv = a_corner; v_kind = int(a_kind + 0.5); v_color = a_color; v_param = a_param; v_world = p;
}`;
  const fs = `#version 300 es
precision highp float;
in vec2 v_uv; flat in int v_kind; in vec4 v_color; in vec2 v_param; in vec2 v_world; out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec2 uv = v_uv; vec3 col = v_color.rgb; float a = v_color.a; float edge = max(abs(uv.x), abs(uv.y)); float r = length(uv);
  if (v_kind == 0) {
    float row = floor(v_world.y / 22.0), shift = hash(vec2(row, 1.0)) * 300.0;
    col *= 0.94 + 0.08 * hash(vec2(row, floor((v_world.x + shift) / 260.0)));
    if (fract(v_world.y / 22.0) < 0.06 || fract((v_world.x + shift) / 260.0) < 0.006) col *= 0.86;
  } else if (v_kind == 1) { if (uv.y > 0.62) col *= 0.66; else col *= 1.06 - 0.12 * (uv.y + 1.0); if (edge > 0.93) col *= 0.8; }
  else if (v_kind == 2) { col *= 0.86 + 0.22 * hash(floor((uv + 1.0) * 9.0) + v_param); if (uv.y > 0.62) col *= 0.72; if (edge > 0.92) col *= 0.84; }
  else if (v_kind == 3) {
    if (abs(uv.y) > 0.62 && abs(uv.x) < 0.98) col = fract(uv.x * 4.0 - v_param.x) < 0.45 ? vec3(0.3) : vec3(0.16);
    else if (abs(uv.x) < 0.84 && abs(uv.y) < 0.56) { col *= 1.1 - 0.28 * (uv.y + 0.56); if (abs(uv.x) > 0.75 || abs(uv.y) > 0.47) col *= 0.72; }
    else discard;
  } else if (v_kind == 4) {
    if (r < 0.37) { if (r > 0.3) col *= 0.68; else if (length(uv + vec2(0.1)) < 0.12) col = mix(col, vec3(1.0), 0.35); }
    else if (uv.x > 0.0 && uv.x < 0.98 && abs(uv.y) < 0.11) col *= uv.x > 0.86 ? 0.45 : 0.62;
    else discard;
  } else if (v_kind == 5) { if (r > 1.0) discard; if (r > 0.7 && a > 0.95) col *= 0.3; }
  else if (v_kind == 6) { if (r > 1.0) discard; if (r < 0.68) col = v_param.x > 0.5 ? vec3(1.0, 0.2, 0.15) : vec3(0.96, 0.82, 0.25); }
  else if (v_kind == 7) { if (r > 1.0) discard; a *= (1.0 - r) * (1.0 - r) * 1.6; }
  else if (v_kind == 8) { if (min(abs(uv.x - uv.y), abs(uv.x + uv.y)) > 0.3 || edge > 0.95) discard; }
  a = clamp(a, 0.0, 1.0);
  o = vec4(col * a, a);
}`;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
  gl.useProgram(prog);
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW);
  const loc = (n) => gl.getAttribLocation(prog, n);
  gl.enableVertexAttribArray(loc('a_corner')); gl.vertexAttribPointer(loc('a_corner'), 2, gl.FLOAT, false, 0, 0);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
  for (const [name, size, off] of [['a_pos', 2, 0], ['a_half', 2, 8], ['a_angle', 1, 16], ['a_kind', 1, 20], ['a_color', 4, 24], ['a_param', 2, 40]]) {
    gl.enableVertexAttribArray(loc(name)); gl.vertexAttribPointer(loc(name), size, gl.FLOAT, false, STRIDE * 4, off); gl.vertexAttribDivisor(loc(name), 1);
  }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const uScreen = gl.getUniformLocation(prog, 'u_screen'), uOffset = gl.getUniformLocation(prog, 'u_offset');
  let parts = [];
  return {
    name: 'WebGL2（この端末では WebGPU が使えないため）',
    spawn(list) { parts.push(...list.map((p) => p.slice())); if (parts.length > MAX_PARTICLES) parts.splice(0, parts.length - MAX_PARTICLES); },
    draw(dt, offset) {
      for (const p of parts) { p[4] -= dt; p[0] += p[2] * dt; p[1] += p[3] * dt; const f = Math.max(0, 1 - 3 * dt); p[2] *= f; p[3] *= f; }
      parts = parts.filter((p) => p[4] > 0);
      for (const p of parts) {   // CPU で動かした粒を、ふわっとした円のインスタンスとして足す
        const k = p[4] / p[5];
        add(p[0], p[1], p[6] * (1.6 - 0.6 * k), p[6] * (1.6 - 0.6 * k), 0, KIND.SOFT, PALETTE[p[7]], p[7] === 2 ? k * 0.6 : k);
      }
      gl.viewport(0, 0, W, H); gl.clearColor(0.12, 0.09, 0.06, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uScreen, W, H); gl.uniform2f(uOffset, offset[0], offset[1]);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, count * STRIDE);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    },
  };
}

// ═══════════════════ 4. スタート ═══════════════════
let renderer;
function hud() {
  $('sc').innerHTML = tanks.map((t) => `<span style="padding:3px 10px;border-radius:12px;background:rgb(${t.color.map((v) => Math.round(v * 255))});opacity:${t.alive ? 1 : 0.5}">${t.name} ★${t.score}</span>`).join('');
  let text = '';
  if (phase === 'countdown') text = String(Math.ceil(timer));
  if (phase === 'roundEnd') text = roundWinner ? roundWinner.name + ' の勝ち！' : '引き分け！';
  if (phase === 'gameOver') text = '🏆 ' + roundWinner.name + ' 優勝！<div style="font-size:18px;margin-top:8px">R でもう一度</div>';
  if (phase === 'playing' && !tanks[0].alive) text = '<div style="font-size:20px;position:relative;top:38vh">やられた… 最後まで見届けよう</div>';
  $('msg').innerHTML = text;
}
(async () => {
  renderer = (await createWebGPU().catch((e) => { console.warn('WebGPU を使えませんでした：', e.message); return null; })) || createWebGL2();
  if (!renderer) { $('msg').textContent = 'この端末では GPU 描画が使えません'; return; }
  $('tag').textContent = '描画：' + renderer.name;
  console.log('描画：' + renderer.name);
  startMatch();
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    update(dt);
    buildScene(now);
    shake = Math.max(0, shake - dt * 30);
    renderer.draw(dt, [(Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake]);
    hud();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
