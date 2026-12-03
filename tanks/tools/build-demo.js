/**
 * @file 体験版（サーバーなしでブラウザだけで動く版）を作る道具です。
 *
 * やっていることは単純で、public フォルダを dist-demo にコピーし、
 * index.html の `<meta name="tanks-mode">` を `offline` に書き換えるだけです。
 * あとは js/main.js がそれを読んで、ブラウザの中でゲーム本体を動かします。
 *
 * 使い方：
 * - `npm run build:demo` … JS 版のゲーム本体（dist-demo/）
 * - `npm run build:demo:wasm` … WebAssembly 版のゲーム本体（dist-wasm/）。先に `npm run build:wasm` が必要
 *
 * @module tools/build-demo
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'public');
const WASM = process.argv.includes('--wasm');
const OUT = path.join(ROOT, WASM ? 'dist-wasm' : 'dist-demo');

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true });

const indexPath = path.join(OUT, 'index.html');
const html = fs.readFileSync(indexPath, 'utf8')
  .replace('<meta name="tanks-mode" content="lan">', '<meta name="tanks-mode" content="offline">')
  .replace('<title>タンク！LAN</title>', WASM ? '<title>タンク！（WebAssembly版）</title>' : '<title>タンク！体験版</title>')
  .replace('<meta name="tanks-mode" content="offline">', WASM ? '<meta name="tanks-mode" content="offline">\n  <meta name="tanks-engine" content="wasm">' : '<meta name="tanks-mode" content="offline">');
if (!WASM) fs.rmSync(path.join(OUT, 'game', 'core.wasm'), { force: true });   // JS 版には不要
if (WASM) fs.copyFileSync(path.join(ROOT, 'wasm', 'core.ts'), path.join(OUT, 'game', 'core.ts'));   // 教材で読めるようにソースも同梱
fs.writeFileSync(indexPath, html);

console.log('体験版を作りました:', path.relative(ROOT, OUT));
