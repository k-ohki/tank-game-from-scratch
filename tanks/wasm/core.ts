/**
 * タンク！ゲーム本体の WebAssembly 版（AssemblyScript）。
 *
 * public/shared/physics.js・public/game/game.js・public/game/bot.js と同じルールを、
 * WebAssembly にコンパイルできる形で書き直したものです。`npm run build:wasm` で
 * public/game/core.wasm ができます。
 *
 * 役割分担：
 * - ここ（Wasm）… 動くもの全部（戦車・弾・地雷・CPU・試合の進行）
 * - public/game/wasm-game.js（JS）… 名前や番号の管理、入力の行列、送信データの組み立て
 *
 * 戦車は色番号（slot 0〜3）で管理し、データは種類ごとの配列（SoA）に置いています。
 */

// ───────── 定数（public/shared/constants.js と同じ値） ─────────
const TILE: f64 = 40;
const COLS: i32 = 24;
const ROWS: i32 = 16;
const WIDTH: f64 = 960;
const HEIGHT: f64 = 640;
const TICK: f64 = 1.0 / 60.0;

const TANK_HALF: f64 = 14;
const TANK_SPEED: f64 = 120;
const TURN_SPEED: f64 = 6;
const TURN_LIMIT: f64 = 0.7;
const MUZZLE: f64 = 22;

const BULLET_SPEED: f64 = 270;
const BULLET_R: f64 = 4;
const MAX_BOUNCE: i32 = 1;
const MAX_BULLETS: i32 = 5;
const FIRE_COOL: f64 = 0.2;
const BOT_MAX_BULLETS: i32 = 3;
const BOT_COOL: f64 = 0.7;

const MAX_MINES: i32 = 2;
const FUSE: f64 = 10;
const BLAST: f64 = 75;
const TRIGGER: f64 = 38;
const ARM: f64 = 0.6;
const WARN: f64 = 2.5;

const WIN_SCORE: i32 = 5;
const RESPAWN: f64 = 2;
const COUNTDOWN_TIME: f64 = 3;
const ROUND_END_TIME: f64 = 3.5;
const GAME_OVER_TIME: f64 = 6;

const WALL: u8 = 35;   // '#'
const CORK: u8 = 111;  // 'o'
const FLOOR: u8 = 46;  // '.'

// フェーズ
const LOBBY: i32 = 0;
const COUNTDOWN: i32 = 1;
const PLAYING: i32 = 2;
const ROUND_END: i32 = 3;
const GAME_OVER: i32 = 4;

// 出来事の種類（JS 側で 'shot' などの名前に戻す）
const EV_SHOT: i32 = 1, EV_BNC: i32 = 2, EV_POP: i32 = 3, EV_DIE: i32 = 4, EV_BOOM: i32 = 5;
const EV_MINE: i32 = 6, EV_GO: i32 = 7, EV_END: i32 = 8, EV_CHAMP: i32 = 9;

// ───────── ステージ（public/shared/maps.js と同じ。1ステージ = 24×16 文字） ─────────
const MAPS: string[] = [
  '########################' + '#1.........#..........2#' + '#..........#...........#' + '#...###....o....###....#' +
  '#...#..............#...#' + '#...#....oooooo....#...#' + '#........o....o........#' + '#####....o....o....#####' +
  '#####....o....o....#####' + '#........o....o........#' + '#...#....oooooo....#...#' + '#...#..............#...#' +
  '#...###....o....###....#' + '#..........#...........#' + '#3.........#..........4#' + '########################',
  '########################' + '#1.........oo.........2#' + '#..........oo..........#' + '#..####..........####..#' +
  '#..#................#..#' + '#..#....##....##....#..#' + '#.......#......#.......#' + '#oo.......####.......oo#' +
  '#oo.......####.......oo#' + '#.......#......#.......#' + '#..#....##....##....#..#' + '#..#................#..#' +
  '#..####..........####..#' + '#..........oo..........#' + '#3.........oo.........4#' + '########################',
  '########################' + '#1.....o........o.....2#' + '#.##...o..####..o...##.#' + '#.##...o........o...##.#' +
  '#......................#' + '#....##....oo....##....#' + '#oo..##..........##..oo#' + '#.........####.........#' +
  '#.........####.........#' + '#oo..##..........##..oo#' + '#....##....oo....##....#' + '#......................#' +
  '#.##...o........o...##.#' + '#.##...o..####..o...##.#' + '#3.....o........o.....4#' + '########################',
];

// ───────── 状態 ─────────
const tiles = new StaticArray<u8>(COLS * ROWS);
const spawnX = new StaticArray<f64>(4);
const spawnY = new StaticArray<f64>(4);

// 戦車（slot 0〜3）
const active = new StaticArray<bool>(4);
const isBot = new StaticArray<bool>(4);
const alive = new StaticArray<bool>(4);
const tx = new StaticArray<f64>(4);
const ty = new StaticArray<f64>(4);
const ta = new StaticArray<f64>(4);     // 車体の向き
const tt = new StaticArray<f64>(4);     // 砲塔の向き
const cool = new StaticArray<f64>(4);
const respawn = new StaticArray<f64>(4);
const inMx = new StaticArray<f64>(4);
const inMy = new StaticArray<f64>(4);
const score = new StaticArray<i32>(4);

// CPU の考えごとメモ
const aiInit = new StaticArray<bool>(4);
const aiDir = new StaticArray<f64>(4);
const aiDirT = new StaticArray<f64>(4);
const aiThink = new StaticArray<f64>(4);
const aiWant = new StaticArray<f64>(4);
const aiFire = new StaticArray<bool>(4);
const aiMineT = new StaticArray<f64>(4);
const aiStop = new StaticArray<bool>(4);
const aiStuck = new StaticArray<f64>(4);
const aiLastX = new StaticArray<f64>(4);
const aiLastY = new StaticArray<f64>(4);

// 弾
const MAXB: i32 = 64;
const bUsed = new StaticArray<bool>(MAXB);
const bDead = new StaticArray<bool>(MAXB);
const bId = new StaticArray<i32>(MAXB);
const bOwner = new StaticArray<i32>(MAXB);
const bBounce = new StaticArray<i32>(MAXB);
const bx = new StaticArray<f64>(MAXB);
const by = new StaticArray<f64>(MAXB);
const bvx = new StaticArray<f64>(MAXB);
const bvy = new StaticArray<f64>(MAXB);
const bAge = new StaticArray<f64>(MAXB);

// 地雷
const MAXM: i32 = 8;
const mUsed = new StaticArray<bool>(MAXM);
const mEx = new StaticArray<bool>(MAXM);
const mId = new StaticArray<i32>(MAXM);
const mOwner = new StaticArray<i32>(MAXM);
const mx = new StaticArray<f64>(MAXM);
const my = new StaticArray<f64>(MAXM);
const mT = new StaticArray<f64>(MAXM);

// 出来事
const MAXE: i32 = 512;
const evK = new StaticArray<i32>(MAXE);
const evX = new StaticArray<f64>(MAXE);
const evY = new StaticArray<f64>(MAXE);
const evS = new StaticArray<i32>(MAXE);
let evN: i32 = 0;

let phase: i32 = LOBBY;
let timer: f64 = 0;
let time: f64 = 0;
let roundWinner: i32 = -1;
let champion: i32 = -1;
let mapIndex: i32 = 0;
let mapChange: i32 = 0;      // 0 = 変化なし, 1 = コルクが壊れた, 2 = 新しいラウンド
let lobbyReturned: bool = false;
let nextId: i32 = 1000000;   // 弾と地雷の番号（プレイヤーの番号と重ならないよう大きく）

// ───────── 乱数（xorshift32。JS 側から種を渡す） ─────────
let seed: u32 = 1;
function rand(): f64 {
  seed ^= seed << 13;
  seed ^= seed >> 17;
  seed ^= seed << 5;
  return <f64>seed / 4294967296.0;
}

// ───────── 小さな計算道具 ─────────
function clamp(v: f64, lo: f64, hi: f64): f64 { return v < lo ? lo : v > hi ? hi : v; }
function angleDiff(a: f64, b: f64): f64 {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
function pushEv(k: i32, x: f64, y: f64, s: i32): void {
  if (evN >= MAXE) return;
  evK[evN] = k; evX[evN] = x; evY[evN] = y; evS[evN] = s;
  evN++;
}

// ───────── 壁の判定（physics.js） ─────────
function isSolidTile(c: i32, r: i32): bool {
  if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return true;
  const t = tiles[r * COLS + c];
  return t == WALL || t == CORK;
}
function isSolidAt(x: f64, y: f64): bool {
  return isSolidTile(<i32>Math.floor(x / TILE), <i32>Math.floor(y / TILE));
}
function tankHitsWall(x: f64, y: f64): bool {
  const c0 = <i32>Math.floor((x - TANK_HALF) / TILE), c1 = <i32>Math.floor((x + TANK_HALF - 1e-3) / TILE);
  const r0 = <i32>Math.floor((y - TANK_HALF) / TILE), r1 = <i32>Math.floor((y + TANK_HALF - 1e-3) / TILE);
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (isSolidTile(c, r)) return true;
  return false;
}
function moveTank(s: i32, dx: f64, dy: f64): void {
  if (dx != 0) {
    tx[s] += dx;
    if (tankHitsWall(tx[s], ty[s])) {
      tx[s] = dx > 0
        ? Math.floor((tx[s] + TANK_HALF) / TILE) * TILE - TANK_HALF - 1e-3
        : (Math.floor((tx[s] - TANK_HALF) / TILE) + 1) * TILE + TANK_HALF + 1e-3;
    }
  }
  if (dy != 0) {
    ty[s] += dy;
    if (tankHitsWall(tx[s], ty[s])) {
      ty[s] = dy > 0
        ? Math.floor((ty[s] + TANK_HALF) / TILE) * TILE - TANK_HALF - 1e-3
        : (Math.floor((ty[s] - TANK_HALF) / TILE) + 1) * TILE + TANK_HALF + 1e-3;
    }
  }
}
function driveTank(s: i32, ix: f64, iy: f64, dt: f64): void {
  let power = Math.hypot(ix, iy);
  if (power > 1) { ix /= power; iy /= power; power = 1; }
  if (power <= 0.15) return;
  let target = Math.atan2(iy, ix);
  let diff = angleDiff(target, ta[s]);
  let reverse = false;
  if (Math.abs(diff) > Math.PI / 2) { target += Math.PI; diff = angleDiff(target, ta[s]); reverse = true; }
  const maxTurn = TURN_SPEED * dt;
  ta[s] += clamp(diff, -maxTurn, maxTurn);
  diff = angleDiff(target, ta[s]);
  const speed = TANK_SPEED * power * Math.max(0, 1 - Math.abs(diff) / TURN_LIMIT);
  const dir = ta[s] + (reverse ? Math.PI : 0);
  moveTank(s, Math.cos(dir) * speed * dt, 0);
  moveTank(s, 0, Math.sin(dir) * speed * dt);
}

// 弾の移動は「作業用の弾 q」で計算する（本物の弾にも、CPU の弾道シミュレーションにも使う）
let qx: f64 = 0, qy: f64 = 0, qvx: f64 = 0, qvy: f64 = 0;
function stepQ(dt: f64): i32 {
  let n = 0;
  const nx = qx + qvx * dt;
  if (isSolidAt(nx + Math.sign(qvx) * BULLET_R, qy)) { qvx = -qvx; n++; } else qx = nx;
  const ny = qy + qvy * dt;
  if (isSolidAt(qx, ny + Math.sign(qvy) * BULLET_R)) { qvy = -qvy; n++; } else qy = ny;
  return n;
}

// ───────── マップと試合の進行（game.js） ─────────
function loadMap(index: i32): void {
  mapIndex = index;
  const src = MAPS[index];
  for (let i = 0; i < COLS * ROWS; i++) {
    const ch = <u8>src.charCodeAt(i);
    if (ch >= 49 && ch <= 52) {   // '1'〜'4'
      const s = ch - 49;
      spawnX[s] = <f64>(i % COLS) * TILE + TILE / 2;
      spawnY[s] = <f64>(i / COLS) * TILE + TILE / 2;
      tiles[i] = FLOOR;
    } else tiles[i] = ch;
  }
  mapChange = 2;
}
function clearShots(): void {
  for (let i = 0; i < MAXB; i++) bUsed[i] = false;
  for (let i = 0; i < MAXM; i++) mUsed[i] = false;
}
export function spawn(s: i32): void {
  tx[s] = spawnX[s]; ty[s] = spawnY[s];
  const a = Math.atan2(HEIGHT / 2 - ty[s], WIDTH / 2 - tx[s]);
  ta[s] = a; tt[s] = a;
  alive[s] = true; cool[s] = 0; aiInit[s] = false; inMx[s] = 0; inMy[s] = 0;
}
function startRound(): void {
  loadMap((mapIndex + 1) % MAPS.length);
  clearShots();
  for (let s = 0; s < 4; s++) { alive[s] = false; inMx[s] = 0; inMy[s] = 0; }
  for (let s = 0; s < 4; s++) if (active[s]) spawn(s);
  phase = COUNTDOWN; timer = COUNTDOWN_TIME; roundWinner = -1;
}
function returnToLobby(): void {
  phase = LOBBY; champion = -1; roundWinner = -1;
  clearShots();
  loadMap(0);
  for (let s = 0; s < 4; s++) alive[s] = false;
  for (let s = 0; s < 4; s++) if (active[s]) spawn(s);
  lobbyReturned = true;   // JS 側で、観戦していた人を空いた色に入れてもらう
}
function checkRoundEnd(): void {
  let count = 0, last = -1;
  for (let s = 0; s < 4; s++) if (active[s] && alive[s]) { count++; last = s; }
  if (count > 1) return;
  roundWinner = last;
  if (last >= 0) score[last]++;
  if (last >= 0 && score[last] >= WIN_SCORE) {
    phase = GAME_OVER; champion = last; timer = GAME_OVER_TIME; pushEv(EV_CHAMP, 0, 0, 0);
  } else {
    phase = ROUND_END; timer = ROUND_END_TIME; pushEv(EV_END, 0, 0, 0);
  }
}

// ───────── 戦闘 ─────────
function canAct(): bool { return phase == PLAYING || phase == LOBBY; }
function fire(s: i32): void {
  if (!alive[s] || !canAct() || cool[s] > 0) return;
  let own = 0, free = -1;
  for (let i = 0; i < MAXB; i++) {
    if (bUsed[i]) { if (bOwner[i] == s) own++; } else if (free < 0) free = i;
  }
  if (own >= (isBot[s] ? BOT_MAX_BULLETS : MAX_BULLETS) || free < 0) return;
  const x = tx[s] + Math.cos(tt[s]) * MUZZLE, y = ty[s] + Math.sin(tt[s]) * MUZZLE;
  if (isSolidAt(x, y)) return;
  bUsed[free] = true; bDead[free] = false; bId[free] = nextId++; bOwner[free] = s;
  bx[free] = x; by[free] = y; bvx[free] = Math.cos(tt[s]) * BULLET_SPEED; bvy[free] = Math.sin(tt[s]) * BULLET_SPEED;
  bBounce[free] = 0; bAge[free] = 0;
  cool[s] = isBot[s] ? BOT_COOL : FIRE_COOL;
  pushEv(EV_SHOT, x, y, 0);
}
export function layMine(s: i32): void {
  if (!alive[s] || !canAct()) return;
  let own = 0, free = -1;
  for (let i = 0; i < MAXM; i++) {
    if (mUsed[i]) {
      if (mOwner[i] == s) own++;
      if (Math.hypot(mx[i] - tx[s], my[i] - ty[s]) < 20) return;
    } else if (free < 0) free = i;
  }
  if (own >= MAX_MINES || free < 0) return;
  mUsed[free] = true; mEx[free] = false; mId[free] = nextId++; mOwner[free] = s;
  mx[free] = tx[s]; my[free] = ty[s]; mT[free] = 0;
  pushEv(EV_MINE, 0, 0, 0);
}
function killTank(s: i32): void {
  if (!alive[s]) return;
  alive[s] = false; respawn[s] = RESPAWN;
  pushEv(EV_DIE, tx[s], ty[s], s);
}
function explodeMine(i: i32): void {
  if (mEx[i]) return;
  mEx[i] = true;
  const x = mx[i], y = my[i];
  pushEv(EV_BOOM, x, y, 0);
  for (let s = 0; s < 4; s++) if (active[s] && alive[s] && Math.hypot(tx[s] - x, ty[s] - y) < BLAST) killTank(s);
  const r0 = <i32>Math.floor((y - BLAST) / TILE), r1 = <i32>Math.floor((y + BLAST) / TILE);
  const c0 = <i32>Math.floor((x - BLAST) / TILE), c1 = <i32>Math.floor((x + BLAST) / TILE);
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    if (c < 0 || r < 0 || c >= COLS || r >= ROWS || tiles[r * COLS + c] != CORK) continue;
    if (Math.hypot(<f64>c * TILE + TILE / 2 - x, <f64>r * TILE + TILE / 2 - y) < BLAST + TILE * 0.35) {
      tiles[r * COLS + c] = FLOOR;
      if (mapChange == 0) mapChange = 1;
    }
  }
  for (let b = 0; b < MAXB; b++) if (bUsed[b] && Math.hypot(bx[b] - x, by[b] - y) < BLAST) bDead[b] = true;
  for (let o = 0; o < MAXM; o++) if (mUsed[o] && !mEx[o] && Math.hypot(mx[o] - x, my[o] - y) < BLAST) explodeMine(o);
}
function updateBullets(dt: f64): void {
  for (let i = 0; i < MAXB; i++) {
    if (!bUsed[i]) continue;
    bAge[i] += dt;
    qx = bx[i]; qy = by[i]; qvx = bvx[i]; qvy = bvy[i];
    const n = stepQ(dt);
    bx[i] = qx; by[i] = qy; bvx[i] = qvx; bvy[i] = qvy;
    for (let k = 0; k < n; k++) { bBounce[i]++; if (bBounce[i] <= MAX_BOUNCE) pushEv(EV_BNC, 0, 0, 0); }
    if (bBounce[i] > MAX_BOUNCE) { bDead[i] = true; pushEv(EV_POP, bx[i], by[i], 0); }
  }
  // 弾どうし
  for (let i = 0; i < MAXB; i++) {
    if (!bUsed[i] || bDead[i]) continue;
    for (let j = i + 1; j < MAXB; j++) {
      if (!bUsed[j] || bDead[j]) continue;
      if (Math.hypot(bx[i] - bx[j], by[i] - by[j]) < BULLET_R * 2 + 2) {
        bDead[i] = true; bDead[j] = true; pushEv(EV_POP, bx[i], by[i], 0);
        break;
      }
    }
  }
  // 戦車・地雷
  for (let i = 0; i < MAXB; i++) {
    if (!bUsed[i] || bDead[i]) continue;
    for (let s = 0; s < 4; s++) {
      if (!active[s] || !alive[s]) continue;
      if (s == bOwner[i] && bAge[i] < 0.3 && bBounce[i] == 0) continue;
      if (Math.hypot(tx[s] - bx[i], ty[s] - by[i]) < TANK_HALF + BULLET_R) { bDead[i] = true; killTank(s); break; }
    }
    if (bDead[i]) continue;
    for (let m = 0; m < MAXM; m++) {
      if (mUsed[m] && !mEx[m] && Math.hypot(mx[m] - bx[i], my[m] - by[i]) < 12) { bDead[i] = true; explodeMine(m); break; }
    }
  }
  for (let i = 0; i < MAXB; i++) if (bUsed[i] && bDead[i]) bUsed[i] = false;
}
function updateMines(dt: f64): void {
  for (let i = 0; i < MAXM; i++) {
    if (!mUsed[i] || mEx[i]) continue;
    mT[i] += dt;
    if (mT[i] >= FUSE) { explodeMine(i); continue; }
    if (mT[i] < ARM) continue;
    for (let s = 0; s < 4; s++) {
      if (active[s] && alive[s] && s != mOwner[i] && Math.hypot(tx[s] - mx[i], ty[s] - my[i]) < TRIGGER) { explodeMine(i); break; }
    }
  }
  for (let i = 0; i < MAXM; i++) if (mUsed[i] && mEx[i]) mUsed[i] = false;
}
function separateTanks(): void {
  for (let a = 0; a < 4; a++) {
    if (!active[a] || !alive[a]) continue;
    for (let b = a + 1; b < 4; b++) {
      if (!active[b] || !alive[b]) continue;
      const dx = tx[b] - tx[a], dy = ty[b] - ty[a], d = Math.hypot(dx, dy), min = TANK_HALF * 2;
      if (d >= min || d < 0.01) continue;
      const push = (min - d) / 2, nx = dx / d, ny = dy / d;
      moveTank(a, -nx * push, 0); moveTank(a, 0, -ny * push);
      moveTank(b, nx * push, 0); moveTank(b, 0, ny * push);
    }
  }
}

// ───────── CPU（bot.js） ─────────
function shotWouldHit(s: i32, target: i32, angle: f64, maxBounce: i32): bool {
  qx = tx[s] + Math.cos(angle) * MUZZLE; qy = ty[s] + Math.sin(angle) * MUZZLE;
  if (isSolidAt(qx, qy)) return false;
  const step: f64 = 6;
  qvx = Math.cos(angle) * step; qvy = Math.sin(angle) * step;
  let bounces = 0;
  for (let len: f64 = 0; len < 750; len += step) {
    bounces += stepQ(1);
    if (bounces > maxBounce) return false;
    if (len + step > 40 && Math.hypot(qx - tx[s], qy - ty[s]) < TANK_HALF + 8) return false;
    if (Math.hypot(qx - tx[target], qy - ty[target]) < 15) return true;
  }
  return false;
}
let nearestDist: f64 = 0;
function findNearestEnemy(s: i32): i32 {
  let target = -1;
  nearestDist = Infinity;
  for (let o = 0; o < 4; o++) {
    if (o == s || !active[o] || !alive[o]) continue;
    const d = Math.hypot(tx[o] - tx[s], ty[o] - ty[s]);
    if (d < nearestDist) { nearestDist = d; target = o; }
  }
  return target;
}
let dodgeX: f64 = 0, dodgeY: f64 = 0;
function findDodge(s: i32): bool {
  for (let i = 0; i < MAXB; i++) {
    if (!bUsed[i]) continue;
    const rx = tx[s] - bx[i], ry = ty[s] - by[i];
    if (Math.hypot(rx, ry) > 150) continue;
    const sp = Math.hypot(bvx[i], bvy[i]), ux = bvx[i] / sp, uy = bvy[i] / sp;
    if (rx * ux + ry * uy <= 0) continue;
    const side = rx * uy - ry * ux;
    if (Math.abs(side) < 28) {
      const sg: f64 = side >= 0 ? 1 : -1;
      dodgeX = -uy * sg; dodgeY = ux * sg;
      return true;
    }
  }
  return false;
}
function thinkBot(s: i32, dt: f64): void {
  if (!aiInit[s]) {
    aiInit[s] = true;
    aiDir[s] = rand() * Math.PI * 2; aiDirT[s] = 0; aiThink[s] = 0; aiWant[s] = tt[s]; aiFire[s] = false;
    aiMineT[s] = 5 + rand() * 6; aiStop[s] = false; aiStuck[s] = 0; aiLastX[s] = tx[s]; aiLastY[s] = ty[s];
  }
  aiDirT[s] -= dt; aiThink[s] -= dt; aiMineT[s] -= dt;
  const target = findNearestEnemy(s);
  const distance = nearestDist;

  // 1. 狙う
  if (aiThink[s] <= 0) {
    aiThink[s] = 0.12 + rand() * 0.12;
    aiFire[s] = false;
    if (target >= 0) {
      const direct = Math.atan2(ty[target] - ty[s], tx[target] - tx[s]);
      if (shotWouldHit(s, target, direct, 0)) {
        aiWant[s] = direct + (rand() - 0.5) * 0.1;
        aiFire[s] = true;
      } else {
        const offset = rand() * Math.PI * 2;
        for (let k = 0; k < 24; k++) {
          const a = offset + (<f64>k / 24) * Math.PI * 2;
          if (shotWouldHit(s, target, a, 1)) { aiWant[s] = a; aiFire[s] = true; break; }
        }
        if (!aiFire[s]) aiWant[s] = direct;
      }
    }
  }
  const aimDiff = angleDiff(aiWant[s], tt[s]);
  tt[s] += clamp(aimDiff, -3 * dt, 3 * dt);
  if (aiFire[s] && Math.abs(aimDiff) < 0.08 && rand() < dt * 2.5) fire(s);

  // 2. よける / 3. 歩き回る
  if (findDodge(s)) {
    inMx[s] = dodgeX; inMy[s] = dodgeY;
  } else {
    const moved = Math.hypot(tx[s] - aiLastX[s], ty[s] - aiLastY[s]);
    aiStuck[s] = !aiStop[s] && moved < 0.3 ? aiStuck[s] + dt : 0;
    if (aiDirT[s] <= 0 || aiStuck[s] > 0.6) {
      aiStuck[s] = 0;
      aiStop[s] = rand() < 0.2;
      for (let k = 0; k < 10; k++) {
        const a = rand() * Math.PI * 2;
        if (!tankHitsWall(tx[s] + Math.cos(a) * 30, ty[s] + Math.sin(a) * 30)) { aiDir[s] = a; break; }
      }
      aiDirT[s] = 0.8 + rand() * 1.8;
    }
    inMx[s] = aiStop[s] ? 0 : Math.cos(aiDir[s]);
    inMy[s] = aiStop[s] ? 0 : Math.sin(aiDir[s]);
  }
  aiLastX[s] = tx[s]; aiLastY[s] = ty[s];

  if (aiMineT[s] <= 0 && target >= 0 && distance < 220) { layMine(s); aiMineT[s] = 7 + rand() * 7; }
}

// ═════════ JS から呼ぶ関数（エクスポート） ═════════
export function init(s: u32): void {
  seed = s == 0 ? 1 : s;
  for (let i = 0; i < 4; i++) { active[i] = false; alive[i] = false; score[i] = 0; }
  clearShots();
  evN = 0; phase = LOBBY; timer = 0; time = 0; roundWinner = -1; champion = -1;
  loadMap(0);
}
export function setSlot(s: i32, on: bool, bot: bool): void {
  active[s] = on; isBot[s] = bot; alive[s] = false; score[s] = 0;
}
export function startMatch(): void {
  for (let s = 0; s < 4; s++) score[s] = 0;
  champion = -1; mapIndex = -1;
  startRound();
}
export function forceLobby(): void { returnToLobby(); lobbyReturned = false; }

/** 人間の入力を1つ処理する（1/60秒ぶん動かす）。行列の管理は JS 側。 */
export function drive(s: i32, ix: f64, iy: f64, aim: f64): void {
  if (!alive[s]) return;
  driveTank(s, ix, iy, TICK);
  tt[s] = aim;
}
export function setAim(s: i32, aim: f64): void { tt[s] = aim; }
export function fireAt(s: i32, aim: f64, hasAim: bool): void {
  if (hasAim && phase != COUNTDOWN) tt[s] = aim;
  fire(s);
}

/** 時間を dt 秒進める（人間の移動は drive で済ませてから呼ぶ）。 */
export function update(dt: f64): void {
  time += dt;
  if (phase == COUNTDOWN) {
    timer -= dt;
    if (timer <= 0) { phase = PLAYING; pushEv(EV_GO, 0, 0, 0); }
    return;
  }
  if (phase == ROUND_END || phase == GAME_OVER) {
    timer -= dt;
    if (timer <= 0) { if (phase == ROUND_END) startRound(); else returnToLobby(); }
    return;
  }
  for (let s = 0; s < 4; s++) {
    if (!active[s]) continue;
    if (!alive[s]) {
      if (phase == LOBBY) { respawn[s] -= dt; if (respawn[s] <= 0) spawn(s); }
      continue;
    }
    if (isBot[s]) {
      if (phase == PLAYING) thinkBot(s, dt);
      else { inMx[s] = 0; inMy[s] = 0; }
      driveTank(s, inMx[s], inMy[s], dt);
    }
    cool[s] -= dt;
  }
  separateTanks();
  updateBullets(dt);
  updateMines(dt);
  if (phase == PLAYING) checkRoundEnd();
}

// ── 読み出し用 ──
export function getPhase(): i32 { return phase; }
export function getTimer(): f64 { return timer; }
export function getTime(): f64 { return time; }
export function getRoundWinner(): i32 { return roundWinner; }
export function getChampion(): i32 { return champion; }
export function takeMapChange(): i32 { const c = mapChange; mapChange = 0; return c; }
export function takeLobbyReturned(): bool { const r = lobbyReturned; lobbyReturned = false; return r; }
export function tileAt(i: i32): u8 { return tiles[i]; }
export function tankAlive(s: i32): bool { return alive[s]; }
export function tankX(s: i32): f64 { return tx[s]; }
export function tankY(s: i32): f64 { return ty[s]; }
export function tankA(s: i32): f64 { return ta[s]; }
export function tankTA(s: i32): f64 { return tt[s]; }
export function tankScore(s: i32): i32 { return score[s]; }
export function maxBullets(): i32 { return MAXB; }
export function bulletUsed(i: i32): bool { return bUsed[i]; }
export function bulletId(i: i32): i32 { return bId[i]; }
export function bulletX(i: i32): f64 { return bx[i]; }
export function bulletY(i: i32): f64 { return by[i]; }
export function maxMines(): i32 { return MAXM; }
export function mineUsed(i: i32): bool { return mUsed[i]; }
export function mineId(i: i32): i32 { return mId[i]; }
export function mineX(i: i32): f64 { return mx[i]; }
export function mineY(i: i32): f64 { return my[i]; }
export function mineWarning(i: i32): bool { return mT[i] > FUSE - WARN; }
export function mineSlot(i: i32): i32 { return mOwner[i]; }
export function eventCount(): i32 { return evN; }
export function eventKind(i: i32): i32 { return evK[i]; }
export function eventX(i: i32): f64 { return evX[i]; }
export function eventY(i: i32): f64 { return evY[i]; }
export function eventSlot(i: i32): i32 { return evS[i]; }
export function clearEvents(): void { evN = 0; }
