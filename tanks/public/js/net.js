/**
 * @file 通信の窓口です。2種類のつなぎ方を、同じ使い方で扱えるようにしています。
 *
 * - **LAN版**：WebSocket でサーバーにつなぐ
 * - **体験版**：ブラウザの中でゲーム本体（Game）を動かし、直接やり取りする
 *
 * どちらも `send(メッセージ)` で送り、`onMessage(メッセージ)` で受け取ります。
 * 呼び出す側（main.js）は、相手が本物のサーバーかどうかを気にしなくて済みます。
 * このように「使い方をそろえて中身を差し替えられる」ようにする工夫を
 * **インターフェース** と呼びます。
 *
 * @module public/net
 */

import { TICK } from '../shared/constants.js';
import { MSG, encodeSnapshot } from '../shared/protocol.js';

/**
 * 接続のインターフェース。
 * @typedef {object} Connection
 * @property {function(object): void} send メッセージを送る
 */

/**
 * 受け取ったときに呼ばれる関数をまとめたもの。
 * @typedef {object} ConnectionHandlers
 * @property {function(object): void} onMessage メッセージを受け取った
 * @property {function(): void} onClose 切断された
 */

/**
 * WebSocket でLANのサーバーにつなぎます。
 * @param {string} name 名前
 * @param {ConnectionHandlers} handlers 受け取り用の関数
 * @returns {Connection} 接続
 */
export function connectToServer(name, handlers) {
  const protocol = location.protocol === 'https:' ? 'wss://' : 'ws://';
  const ws = new WebSocket(protocol + location.host);
  ws.onopen = () => ws.send(JSON.stringify({ t: MSG.JOIN, name }));
  ws.onmessage = (e) => handlers.onMessage(JSON.parse(e.data));
  ws.onclose = () => handlers.onClose();
  return {
    send(msg) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
  };
}

/**
 * ブラウザの中でゲームを動かす「ひとり用サーバー」を作ります（体験版用）。
 * CPU を3台入れた状態で始まります。
 *
 * ゲーム本体はここで初めて読み込みます（`import()`）。
 * LAN版ではサーバーが動かすので、ブラウザで読み込む必要はありません。
 * index.html に `<meta name="tanks-engine" content="wasm">` があれば、
 * WebAssembly 版のゲーム本体（wasm-game.js + core.wasm）を使います。
 *
 * @param {string} name 名前
 * @param {ConnectionHandlers} handlers 受け取り用の関数
 * @returns {Promise<Connection>} 接続
 */
export async function startLocalGame(name, handlers) {
  const engine = document.querySelector('meta[name="tanks-engine"]')?.content;
  let game;
  if (engine === 'wasm') {
    const { WasmGame } = await import('../game/wasm-game.js');
    game = await WasmGame.create();
  } else {
    const { Game } = await import('../game/game.js');
    game = new Game();
  }
  const myId = game.addPlayer(name);
  for (let i = 0; i < 3; i++) game.handleMessage(myId, { t: MSG.BOT, add: true });

  handlers.onMessage({ t: MSG.WELCOME, id: myId });
  handlers.onMessage(game.mapMessage(true));

  // サーバーと同じく、実際に経った時間を貯めて 1/60 秒ずつ進めます
  let last = performance.now(), accumulator = 0;
  setInterval(() => {
    const now = performance.now();
    accumulator = Math.min(accumulator + (now - last) / 1000, 0.25);
    last = now;
    while (accumulator >= TICK) {
      game.update(TICK);
      accumulator -= TICK;
      const mapMsg = game.takeMapUpdate();
      if (mapMsg) handlers.onMessage(mapMsg);
      // LAN版と同じ形にそろえるため、ここでも送信用の形に詰めてから渡します
      handlers.onMessage(encodeSnapshot(game.takeSnapshot()));
    }
  }, 8);

  return { send: (msg) => game.handleMessage(myId, msg) };
}
