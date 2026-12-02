/**
 * @file 体験版（サーバーなしでブラウザだけで動く版）を作る道具です。
 *
 * やっていることは単純で、public フォルダを dist-demo にコピーし、
 * index.html の `<meta name="tanks-mode">` を `offline` に書き換えるだけです。
 * あとは js/main.js がそれを読んで、ブラウザの中でゲーム本体を動かします。
 *
 * 使い方：`npm run build:demo`
 *
 * @module tools/build-demo
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'public');
const OUT = path.join(ROOT, 'dist-demo');

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true });

const indexPath = path.join(OUT, 'index.html');
const html = fs.readFileSync(indexPath, 'utf8')
  .replace('<meta name="tanks-mode" content="lan">', '<meta name="tanks-mode" content="offline">')
  .replace('<title>タンク！LAN</title>', '<title>タンク！体験版</title>');
fs.writeFileSync(indexPath, html);

console.log('体験版を作りました:', path.relative(ROOT, OUT));
