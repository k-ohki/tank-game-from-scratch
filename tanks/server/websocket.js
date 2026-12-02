/**
 * @file WebSocket（ブラウザとサーバーが常につながって会話する仕組み）の最小限の実装です。
 *
 * ふつうは `ws` などのライブラリを使いますが、ここでは仕組みを学べるように、
 * そしてインストール不要で動くように、自分で書いています。
 *
 * 【WebSocket の流れ】
 * 1. ブラウザが「WebSocketに切り替えたい」というHTTPリクエストを送る
 * 2. サーバーが合言葉（Sec-WebSocket-Accept）を計算して返す ＝ 握手（ハンドシェイク）
 * 3. 以降は「フレーム」という小包に入れてデータをやり取りする
 *
 * 【フレームの形】（先頭の数バイトに情報が入っています）
 * ```
 * 1バイト目: 最後の小包か(1bit) + 種類(4bit)   … 1=文字, 8=切断, 9=ping, 10=pong
 * 2バイト目: マスクありか(1bit) + 長さ(7bit)    … 126なら続く2バイト、127なら続く8バイトが本当の長さ
 * (マスク鍵 4バイト)                           … ブラウザ→サーバーでは必ずある
 * データ本体                                   … マスク鍵でXOR（ビットを反転）して元に戻す
 * ```
 *
 * @module server/websocket
 */

import crypto from 'node:crypto';

/** WebSocketの仕様で決まっている、合言葉計算用の固定文字列。 */
const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** フレームの種類の番号。 */
const OPCODE = { TEXT: 0x1, CLOSE: 0x8, PING: 0x9, PONG: 0xa };

/**
 * WebSocketの接続1本を表すクラスです。
 *
 * @example
 * server.on('upgrade', (req, socket) => {
 *   const ws = WebSocketConnection.accept(req, socket);
 *   if (!ws) return;
 *   ws.onMessage = (text) => console.log('受信:', text);
 *   ws.onClose = () => console.log('切断');
 *   ws.sendText('こんにちは');
 * });
 */
export class WebSocketConnection {
  /**
   * 握手（ハンドシェイク）をして、WebSocket接続を作ります。
   * @param {http.IncomingMessage} req ブラウザからのリクエスト
   * @param {net.Socket} socket 通信路
   * @returns {WebSocketConnection|null} 作った接続。WebSocketのリクエストでなければ null
   */
  static accept(req, socket) {
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return null; }
    // 合言葉 = (ブラウザの鍵 + 固定文字列) を SHA-1 で混ぜて Base64 にしたもの
    const accept = crypto.createHash('sha1').update(key + MAGIC).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    socket.setNoDelay(true); // 小さなデータもすぐ送る（ゲームは遅延が大敵）
    return new WebSocketConnection(socket);
  }

  /**
   * @param {net.Socket} socket 握手が終わった通信路
   */
  constructor(socket) {
    /** 通信路。 @private */
    this.socket = socket;
    /** 受け取ったがまだ読み終わっていないデータ。 @private */
    this.buffer = Buffer.alloc(0);
    /** 切断済みなら true。 */
    this.closed = false;
    /**
     * 文字のメッセージを受け取ったときに呼ばれる関数（使う側が設定します）。
     * @type {function(string): void}
     */
    this.onMessage = () => {};
    /**
     * 切断されたときに呼ばれる関数（使う側が設定します）。
     * @type {function(): void}
     */
    this.onClose = () => {};

    socket.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.readFrames();
    });
    socket.on('close', () => this.close());
    socket.on('error', () => this.close());
  }

  /**
   * 溜まったデータから、完全に届いたフレームを順に取り出して処理します。
   * データは途中で分割されて届くことがあるので、足りなければ次の到着を待ちます。
   * @private
   */
  readFrames() {
    while (!this.closed) {
      const buf = this.buffer;
      if (buf.length < 2) return;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let length = buf[1] & 0x7f;
      let offset = 2;
      if (length === 126) { if (buf.length < 4) return; length = buf.readUInt16BE(2); offset = 4; }
      else if (length === 127) { if (buf.length < 10) return; length = Number(buf.readBigUInt64BE(2)); offset = 10; }
      if (length > 65536) { this.close(); return; } // 大きすぎるデータは拒否（いたずら対策）

      const maskLength = masked ? 4 : 0;
      if (buf.length < offset + maskLength + length) return; // まだ全部届いていない

      const payload = Buffer.from(buf.subarray(offset + maskLength, offset + maskLength + length));
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buffer = buf.subarray(offset + maskLength + length);

      if (opcode === OPCODE.CLOSE) { this.close(); return; }
      if (opcode === OPCODE.PING) { this.sendFrame(OPCODE.PONG, payload); continue; }
      if (opcode === OPCODE.TEXT) this.onMessage(payload.toString('utf8'));
    }
  }

  /**
   * フレームを1つ作って送ります。
   * @param {number} opcode 種類
   * @param {Buffer} data 中身
   * @private
   */
  sendFrame(opcode, data) {
    if (this.closed) return;
    const len = data.length;
    let header;
    if (len < 126) {
      header = Buffer.from([0x80 | opcode, len]);
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode; header[1] = 126; header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2);
    }
    try { this.socket.write(Buffer.concat([header, data])); } catch { this.close(); }
  }

  /**
   * 文字列を送ります。相手の受け取りが追いついていないときは、今回の分を捨てます
   * （ゲームの様子は毎回新しく送るので、古いものを溜めるより捨てたほうが良い）。
   * @param {string} text 送る文字列
   */
  sendText(text) {
    if (this.socket.writableLength > 1 << 20) return;
    this.sendFrame(OPCODE.TEXT, Buffer.from(text));
  }

  /** 接続を閉じます。2回目以降の呼び出しは何もしません。 */
  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.socket.destroy(); } catch { /* すでに閉じている */ }
    this.onClose();
  }
}
