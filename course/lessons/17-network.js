// ===== レッスン17：通信対戦のしくみ（ゲームと画面を分ける） =====
// LAN版では、ゲームの計算は「サーバー」が行い、各プレイヤーの画面は結果を受け取って描くだけです。
// このレッスンでは、通信の遅れをわざと作って、何が起きるか・どう解決するかを体験します。
//   WASD：移動   P：予測 ON/OFF   [ ]：遅れを変える
//   うすい輪っか = サーバーが知っているあなたの位置（少し過去）
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

let DELAY = 0.15;            // 片道の通信の遅れ（秒）
let USE_PREDICTION = true;   // 予測を使うか
const TICK = 1 / 60;         // 1回の計算で進める時間

// ═════════ 共通部品（サーバーと画面の両方で使う） ═════════
const TILE = 40;
const MAP = [
  '########################',
  '#1.........#..........2#',
  '#..........#...........#',
  '#...###....o....###....#',
  '#...#..............#...#',
  '#...#....oooooo....#...#',
  '#........o....o........#',
  '#####....o....o....#####',
  '#####....o....o....#####',
  '#........o....o........#',
  '#...#....oooooo....#...#',
  '#...#..............#...#',
  '#...###....o....###....#',
  '#..........#...........#',
  '#3.........#..........4#',
  '########################',
];
const tiles = MAP.map((row) => row.split(''));
function isSolidAt(x, y) {
  const c = Math.floor(x / TILE), r = Math.floor(y / TILE);
  if (r < 0 || c < 0 || r >= tiles.length || c >= tiles[0].length) return true;
  return tiles[r][c] === '#' || tiles[r][c] === 'o';
}
function tankHitsWall(x, y) {
  return isSolidAt(x - 14, y - 14) || isSolidAt(x + 13.99, y - 14) || isSolidAt(x - 14, y + 13.99) || isSolidAt(x + 13.99, y + 13.99);
}
function moveTank(t, dx, dy) {
  t.x += dx; if (tankHitsWall(t.x, t.y)) t.x -= dx;
  t.y += dy; if (tankHitsWall(t.x, t.y)) t.y -= dy;
}
function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
// ★サーバーも画面も「まったく同じ」この関数で戦車を動かす → 予測が当たる
function driveTank(t, mx, my, dt) {
  if (mx === 0 && my === 0) return;
  let target = Math.atan2(my, mx), diff = angleDiff(target, t.a), reverse = false;
  if (Math.abs(diff) > Math.PI / 2) { target += Math.PI; diff = angleDiff(target, t.a); reverse = true; }
  t.a += Math.max(-6 * dt, Math.min(6 * dt, diff));
  diff = angleDiff(target, t.a);
  const speed = 120 * Math.max(0, 1 - Math.abs(diff) / 0.7);
  const dir = t.a + (reverse ? Math.PI : 0);
  moveTank(t, Math.cos(dir) * speed * dt, Math.sin(dir) * speed * dt);
}

// ═════════ サーバー役：Game クラス（画面のことは何も知らない） ═════════
// ★class は「データ」と「それを扱う関数（メソッド）」をひとまとめにした設計図
class Game {
  constructor() {
    this.time = 0;
    this.tanks = [
      { id: 1, x: 60, y: 60, a: 0, queue: [], ackSeq: 0, isCpu: false },   // あなた
      { id: 2, x: 900, y: 60, a: Math.PI, queue: [], ackSeq: 0, isCpu: true, dir: Math.PI, dirTimer: 0 },
    ];
  }
  // 画面から届いたメッセージを受け取る
  receive(id, msg) {
    const t = this.tanks.find((x) => x.id === id);
    if (msg.type === 'input') t.queue.push(msg);   // すぐ使わず行列に並べる
  }
  // 時間を TICK 秒進める
  update() {
    this.time += TICK;
    for (const t of this.tanks) {
      if (t.isCpu) {
        t.dirTimer -= TICK;
        if (t.dirTimer <= 0) { t.dir = Math.random() * Math.PI * 2; t.dirTimer = 1 + Math.random(); }
        driveTank(t, Math.cos(t.dir), Math.sin(t.dir), TICK);
      } else if (t.queue.length) {
        const input = t.queue.shift();               // ★届いた入力1つにつき1回だけ動かす
        driveTank(t, input.mx, input.my, TICK);
        t.ackSeq = input.seq;                        // 「◯番まで処理したよ」と覚えておく
      }
    }
  }
  // 今の様子（スナップショット）を作る
  snapshot() {
    return { type: 'snapshot', time: this.time, tanks: this.tanks.map((t) => ({ id: t.id, x: t.x, y: t.y, a: t.a, ackSeq: t.ackSeq })) };
  }
}

// ═════════ にせの通信：メッセージを DELAY 秒遅らせて届ける ═════════
// LAN版では、ここが WebSocket（本物の通信）になります
class FakeNetwork {
  constructor() { this.inFlight = []; }
  send(msg, deliver) {
    const copy = JSON.parse(JSON.stringify(msg));    // 通信では「コピー」が届く
    this.inFlight.push({ arriveAt: performance.now() / 1000 + DELAY, deliver: () => deliver(copy) });
  }
  update() {
    const now = performance.now() / 1000;
    while (this.inFlight.length && this.inFlight[0].arriveAt <= now) this.inFlight.shift().deliver();
  }
}

// ═════════ 画面役（ブラウザ） ═════════
const game = new Game();          // 本当は別のパソコンにある
const toServer = new FakeNetwork();
const toClient = new FakeNetwork();
const MY_ID = 1;

let latest = null;       // 最後に届いたスナップショット
let predicted = null;    // 予測した自分の位置
let history = [];        // 送った入力と、そのときの予測結果
let seq = 0;             // 入力の通し番号

const keys = {};
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'KeyP') { USE_PREDICTION = !USE_PREDICTION; console.log('予測:', USE_PREDICTION ? 'ON' : 'OFF'); }
  if (e.code === 'BracketRight') DELAY = Math.min(0.5, DELAY + 0.05);
  if (e.code === 'BracketLeft') DELAY = Math.max(0, DELAY - 0.05);
  if (e.code.startsWith('Arrow')) e.preventDefault();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

// 1/60秒ごと：入力を送る（＋予測するなら自分でも動かす）
function clientTick() {
  let mx = 0, my = 0;
  if (keys.KeyA || keys.ArrowLeft) mx -= 1;
  if (keys.KeyD || keys.ArrowRight) mx += 1;
  if (keys.KeyW || keys.ArrowUp) my -= 1;
  if (keys.KeyS || keys.ArrowDown) my += 1;
  seq++;
  toServer.send({ type: 'input', seq, mx, my }, (msg) => game.receive(MY_ID, msg));
  if (predicted) {
    driveTank(predicted, mx, my, TICK);                         // ★返事を待たずに自分で動かす
    history.push({ seq, x: predicted.x, y: predicted.y, a: predicted.a });
  }
}

// スナップショットが届いたとき
function onSnapshot(snap) {
  latest = snap;
  const me = snap.tanks.find((t) => t.id === MY_ID);
  if (!predicted) { predicted = { x: me.x, y: me.y, a: me.a }; return; }
  // ★照らし合わせ：サーバーが処理した番号の記録と比べ、ずれていたら直す
  const i = history.findIndex((h) => h.seq === me.ackSeq);
  if (i < 0) return;
  const dx = me.x - history[i].x, dy = me.y - history[i].y;
  predicted.x += dx; predicted.y += dy;
  history = history.slice(i + 1);
  for (const h of history) { h.x += dx; h.y += dy; }
}

// ═════════ 描画 ═════════
function drawTankAt(x, y, a, color, dark) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.fillStyle = '#333'; ctx.fillRect(-17, -17, 34, 9); ctx.fillRect(-17, 8, 34, 9);
  ctx.fillStyle = color; ctx.fillRect(-14, -10, 28, 20);
  ctx.fillStyle = dark; ctx.fillRect(0, -3, 25, 6);
  ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  ctx.restore();
}
function draw() {
  ctx.fillStyle = '#ead3a3'; ctx.fillRect(0, 0, 960, 640);
  for (let r = 0; r < tiles.length; r++) for (let c = 0; c < tiles[r].length; c++) {
    if (tiles[r][c] === '#' || tiles[r][c] === 'o') {
      ctx.fillStyle = tiles[r][c] === '#' ? '#c39558' : '#ddb77b';
      ctx.fillRect(c * TILE, r * TILE, TILE, TILE - 4);
    }
  }
  if (!latest) return;
  const meOnServer = latest.tanks.find((t) => t.id === MY_ID);
  const cpu = latest.tanks.find((t) => t.id === 2);
  drawTankAt(cpu.x, cpu.y, cpu.a, '#d83a3a', '#7d1d1d');
  // サーバーが知っている自分の位置（うすい輪っか）
  ctx.strokeStyle = 'rgba(29, 63, 138, 0.6)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(meOnServer.x, meOnServer.y, 20, 0, Math.PI * 2); ctx.stroke();
  // 画面に出す自分の位置：予測ONなら予測、OFFならサーバーの位置
  const me = USE_PREDICTION ? predicted : meOnServer;
  drawTankAt(me.x, me.y, me.a, '#2f6fe0', '#1d3f8a');

  ctx.fillStyle = 'rgba(30, 23, 16, 0.85)'; ctx.fillRect(250, 590, 460, 44);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 18px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`通信の遅れ ${Math.round(DELAY * 1000)}ms×往復   予測 ${USE_PREDICTION ? 'ON' : 'OFF'}（P）`, 480, 618);
  ctx.textAlign = 'left';
}

// ═════════ ループ：1/60秒ずつ、きっちり時間を進める ═════════
let lastTime = performance.now(), acc = 0;
function loop(now) {
  acc = Math.min(acc + (now - lastTime) / 1000, 0.25);
  lastTime = now;
  while (acc >= TICK) {
    acc -= TICK;
    clientTick();                                            // 画面：入力を送る
    toServer.update();                                       // 通信：届くべき入力を届ける
    game.update();                                           // サーバー：計算する
    toClient.send(game.snapshot(), onSnapshot);              // サーバー：結果を送る
    toClient.update();                                       // 通信：届くべき結果を届ける
  }
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
