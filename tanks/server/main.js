/**
 * @file LAN対戦用サーバーの入り口です。`npm start`（= `node server/main.js`）で起動します。
 *
 * このファイルの仕事は3つだけです。
 * 1. **ファイルを配る**：ブラウザに HTML / CSS / JavaScript を渡す（HTTPサーバー）
 * 2. **つなぐ**：各プレイヤーと WebSocket でつながり、メッセージを Game に渡す
 * 3. **時間を進める**：1秒に60回 `game.update()` を呼び、結果を全員に送る
 *
 * ゲームのルールそのものは game/game.js にあります。
 *
 * @module server/main
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketConnection } from './websocket.js';
import { Game } from '../public/game/game.js';
import { TICK } from '../public/shared/constants.js';
import { MSG, encodeSnapshot, cleanName } from '../public/shared/protocol.js';

/** 待ち受けるポート番号。環境変数 PORT で変えられます（例: `PORT=8080 npm start`）。 */
const PORT = Number(process.env.PORT) || 3000;

/** このプロジェクトのフォルダ（server の1つ上）。 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * ブラウザに配るファイルが入っているフォルダ。
 * public/shared と public/game はサーバーも使うコードですが、
 * ブラウザでも同じコードを動かすため、ここに置いて一緒に配ります。
 */
const PUBLIC_DIR = path.join(ROOT, 'public');

/** ファイルの拡張子と、ブラウザに伝える種類（MIMEタイプ）の対応表。 */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
};

/**
 * URL から、配るファイルの場所を求めます。
 * `..` などでフォルダの外を読まれないよう確認します（セキュリティ対策）。
 * @param {string} url リクエストされたURL（例: `/js/main.js`）
 * @returns {string|null} ファイルの場所。配ってはいけないものなら null
 */
function resolveFile(url) {
  let pathname = decodeURIComponent(url.split('?')[0]);
  if (pathname === '/') pathname = '/index.html';
  const file = path.join(PUBLIC_DIR, pathname);
  return file.startsWith(PUBLIC_DIR + path.sep) ? file : null;
}

/**
 * HTTPリクエストに答えて、ファイルを返します。
 * @param {http.IncomingMessage} req リクエスト
 * @param {http.ServerResponse} res 返事
 */
function serveFile(req, res) {
  const file = resolveFile(req.url);
  if (!file) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    const type = MIME[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

// ─────────────── ゲームと接続の管理 ───────────────

/** ゲーム本体（サーバーに1つだけ）。 */
const game = new Game();

/**
 * つながっているブラウザの一覧。キーが接続、値がそのプレイヤーの id（参加前は 0）。
 * @type {Map<WebSocketConnection, number>}
 */
const clients = new Map();

/**
 * 全員に同じメッセージを送ります。
 * 文字列への変換（JSON.stringify）は1回だけにして、負担を減らします。
 * @param {object} msg 送るメッセージ
 */
function broadcast(msg) {
  const text = JSON.stringify(msg);
  for (const [ws, id] of clients) if (id) ws.sendText(text);
}

/**
 * 新しくつながったブラウザの面倒を見ます。
 * @param {WebSocketConnection} ws 接続
 */
function handleConnection(ws) {
  clients.set(ws, 0);

  ws.onMessage = (text) => {
    let msg;
    try { msg = JSON.parse(text); } catch { return; } // 壊れたデータは無視
    const id = clients.get(ws);
    if (msg.t === MSG.JOIN && !id) {
      const newId = game.addPlayer(cleanName(msg.name));
      clients.set(ws, newId);
      ws.sendText(JSON.stringify({ t: MSG.WELCOME, id: newId }));
      ws.sendText(JSON.stringify(game.mapMessage(true)));
      return;
    }
    if (id) game.handleMessage(id, msg);
  };

  ws.onClose = () => {
    const id = clients.get(ws);
    clients.delete(ws);
    if (id) game.removePlayer(id);
  };
}

// ─────────────── ゲームループ ───────────────

/**
 * 1秒に60回、ゲームを進めて全員に様子を送ります。
 *
 * タイマーは正確に1/60秒ごとには動かないので、
 * 「実際に経った時間」を貯金（accumulator）しておき、
 * 1/60秒ぶん貯まるごとに1回ずつ進めます。こうすると速さが一定になります。
 */
function startGameLoop() {
  let last = process.hrtime.bigint();
  let accumulator = 0;
  setInterval(() => {
    const now = process.hrtime.bigint();
    accumulator = Math.min(accumulator + Number(now - last) / 1e9, 0.25); // 大きく遅れても最大0.25秒分
    last = now;
    while (accumulator >= TICK) {
      game.update(TICK);
      accumulator -= TICK;
      const mapMsg = game.takeMapUpdate();
      if (mapMsg) broadcast(mapMsg);
      broadcast(encodeSnapshot(game.takeSnapshot()));
    }
  }, 4);
}

/**
 * このパソコンの、同じWi-Fiから見えるアドレス（例: 192.168.1.23）を一覧にします。
 * @returns {string[]} IPアドレスの一覧
 */
function lanAddresses() {
  const list = [];
  for (const nets of Object.values(os.networkInterfaces())) {
    for (const n of nets || []) if (n.family === 'IPv4' && !n.internal) list.push(n.address);
  }
  return list;
}

// ─────────────── 起動 ───────────────

const server = http.createServer(serveFile);
server.on('upgrade', (req, socket) => {
  const ws = WebSocketConnection.accept(req, socket);
  if (ws) handleConnection(ws);
});
server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  タンク！LAN サーバー起動\n');
  console.log('  同じWi-Fiのスマホ/PCのブラウザで開いてね:');
  for (const ip of lanAddresses()) console.log(`    http://${ip}:${PORT}`);
  console.log(`    (このPC: http://localhost:${PORT})\n`);
});
startGameLoop();
