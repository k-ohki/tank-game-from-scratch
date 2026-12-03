// ===== レッスン20：WebAssembly を手で組み立てる =====
// WebAssembly（ウェブアセンブリ、略して Wasm）は、ブラウザが直接実行できる「機械語に近い命令の列」です。
// ふつうは C や Rust から自動で作りますが、ここではバイト（0〜255の数）を1つずつ並べて、自分の手で作ります。
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ───────── 部品1：数の書き方（LEB128） ─────────
// Wasm では、長さや番号を「7ビットずつ区切り、続きがあれば最上位ビットを1にする」形で書く。
// 小さい数は1バイトで済むので、ファイルが小さくなる。
function uleb(n) {             // 0 以上の整数用
  const out = [];
  do {
    let byte = n & 0x7f;       // 下から7ビットを取り出す
    n >>>= 7;                  // 7ビット右へずらす
    if (n !== 0) byte |= 0x80; // まだ続く → 最上位ビットを立てる
    out.push(byte);
  } while (n !== 0);
  return out;
}
console.log('uleb(5) =', uleb(5), '  uleb(300) =', uleb(300));   // [5]  [172, 2]

// ───────── 部品2：よく使う形 ─────────
const vec = (items) => [...uleb(items.length), ...items.flat()];          // 「個数 + 中身」
const name = (s) => vec([...new TextEncoder().encode(s)]);                // 文字列 = バイト列のベクトル
const section = (id, bytes) => [id, ...uleb(bytes.length), ...bytes];     // 「番号 + 長さ + 中身」

const I32 = 0x7f;              // 32ビット整数の型番号

// ───────── 組み立て：add(a, b) を返すだけのモジュール ─────────
const parts = [
  { label: 'ヘッダー（\\0asm と版番号1）', color: '#8a6234',
    bytes: [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00] },
  // 型セクション(1)：関数の形「(i32, i32) → i32」を1つ登録。0x60 は「関数の型」の印
  { label: '型：(i32, i32) → i32', color: '#2f6fe0',
    bytes: section(1, vec([[0x60, ...vec([I32, I32]), ...vec([I32])]])) },
  // 関数セクション(3)：関数0番は、型0番を使う
  { label: '関数：0番は型0番', color: '#35a845',
    bytes: section(3, vec([0])) },
  // エクスポートセクション(7)：関数0番を "add" という名前で外に見せる（0x00 = 関数）
  { label: '公開：add = 関数0番', color: '#e2b51e',
    bytes: section(7, vec([[...name('add'), 0x00, 0]])) },
  // コードセクション(10)：関数の中身
  //   local.get 0 (0x20 0) … 1つ目の引数を「積む」
  //   local.get 1 (0x20 1) … 2つ目の引数を「積む」
  //   i32.add     (0x6a)   … 上2つを取り出して足し、結果を積む
  //   end         (0x0b)   … 終わり。積んである値が戻り値
  { label: '中身：get 0, get 1, add, end', color: '#d83a3a',
    bytes: section(10, vec([vec([...vec([]), 0x20, 0, 0x20, 1, 0x6a, 0x0b])])) },
];
// 中身の関数は「ローカル変数の宣言（今回は0個）＋命令」を、さらに長さ付きで包んでいる → vec(vec(...))

const bytes = new Uint8Array(parts.flatMap((p) => p.bytes));
console.log('全部で', bytes.length, 'バイト。正しい Wasm か？', WebAssembly.validate(bytes));

// ───────── 実行 ─────────
WebAssembly.instantiate(bytes).then(({ instance }) => {
  const add = instance.exports.add;
  console.log('add(2, 3) =', add(2, 3));
  console.log('add(1.9, 2.9) =', add(1.9, 2.9), '← i32 は整数なので小数は切り捨て');
  console.log('add(2147483647, 1) =', add(2147483647, 1), '← 32ビットを超えると一周する（オーバーフロー）');
  draw(add);
});

// ───────── 見える化：バイト列を色分けして表示 ─────────
function draw(add) {
  ctx.fillStyle = '#1e1710';
  ctx.fillRect(0, 0, 960, 640);
  ctx.font = 'bold 26px sans-serif';
  ctx.fillStyle = '#f3e6cc';
  ctx.fillText(`手作りの WebAssembly（${bytes.length} バイト）`, 40, 56);

  // 16進数で並べる（1バイト = 2桁）
  ctx.font = 'bold 24px monospace';
  let i = 0;
  for (const p of parts) {
    for (const b of p.bytes) {
      const col = i % 12, row = Math.floor(i / 12);
      ctx.fillStyle = p.color;
      ctx.fillRect(40 + col * 72, 90 + row * 46, 62, 38);
      ctx.fillStyle = '#fff';
      ctx.fillText(b.toString(16).padStart(2, '0'), 56 + col * 72, 118 + row * 46);
      i++;
    }
  }
  // 凡例
  ctx.font = '18px sans-serif';
  parts.forEach((p, k) => {
    ctx.fillStyle = p.color;
    ctx.fillRect(40, 380 + k * 34, 22, 22);
    ctx.fillStyle = '#f3e6cc';
    ctx.fillText(p.label, 74, 398 + k * 34);
  });
  ctx.font = 'bold 30px sans-serif';
  ctx.fillStyle = '#a6d98a';
  ctx.fillText(`add(2, 3) = ${add(2, 3)}`, 560, 420);
  ctx.font = '18px sans-serif';
  ctx.fillStyle = '#f3e6cc';
  ctx.fillText('スタックに 2 を積む → 3 を積む', 560, 460);
  ctx.fillText('→ add が2つ取り出して 5 を積む', 560, 488);
}
