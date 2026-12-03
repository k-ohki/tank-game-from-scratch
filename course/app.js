{
  // ───────── 部品 ─────────
  const $ = (id) => document.getElementById(id);
  const L = window.LESSONS;
  const codeEl = $('code'), hl = $('hl'), gutter = $('gutter'), logEl = $('log');
  const store = {
    get(k) { try { return localStorage.getItem('tankcourse:' + k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem('tankcourse:' + k, v); } catch { /* 保存できない環境 */ } },
    del(k) { try { localStorage.removeItem('tankcourse:' + k); } catch { /* */ } },
  };
  const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let current = 0;            // 今のレッスン番号
  const original = {};        // お手本のコード
  let done = new Set(JSON.parse(store.get('done') || '[]'));
  let runId = 0, lineOffset = 0, frame = null;

  // ───────── ヘッダー ─────────
  function buildNav() {
    const pick = $('pick');
    let html = '', chapter = '';
    L.forEach((l, i) => {
      if (l.chapter !== chapter) { if (chapter) html += '</optgroup>'; chapter = l.chapter; html += `<optgroup label="${escapeHtml(chapter)}">`; }
      html += `<option value="${i}">${i + 1}. ${escapeHtml(l.title)}${done.has(l.id) ? ' ✓' : ''}</option>`;
    });
    pick.innerHTML = html + '</optgroup>';
    pick.value = String(current);
    $('dots').innerHTML = L.map((l, i) => `<span class="${done.has(l.id) ? 'done' : ''} ${i === current ? 'cur' : ''}" title="${i + 1}. ${escapeHtml(l.title)}"></span>`).join('');
    $('prev').disabled = current === 0;
    $('next').disabled = current === L.length - 1;
  }

  // ───────── 説明 ─────────
  function renderLesson() {
    const l = L[current];
    $('lesson').innerHTML = `
      <div class="chap">${escapeHtml(l.chapter)} ・ レッスン ${current + 1} / ${L.length}</div>
      <h1>${escapeHtml(l.title)}</h1>
      <p class="goal">ゴール：${escapeHtml(l.goal)}</p>
      ${l.body}
      <h2>ポイント</h2><ul>${l.points.map((p) => `<li>${p}</li>`).join('')}</ul>
      <h2>やってみよう</h2><ul class="try">${l.tryit.map((p) => `<li>${p}</li>`).join('')}</ul>
      <button class="done-btn" id="doneBtn">${current === L.length - 1 ? 'できた！ 全レッスン完了' : 'できた！ 次のレッスンへ →'}</button>`;
    $('doneBtn').onclick = () => {
      done.add(l.id);
      store.set('done', JSON.stringify([...done]));
      if (current < L.length - 1) go(current + 1); else buildNav();
    };
    $('lesson').scrollTop = 0;
  }

  // ───────── 画面ボタン（スマホ用） ─────────
  const PAD = {
    move: '<div class="cross"><button data-code="KeyW" aria-label="上">↑</button><button data-code="KeyA" aria-label="左">←</button><button data-code="KeyS" aria-label="下">↓</button><button data-code="KeyD" aria-label="右">→</button></div>',
    space: '<button data-code="Space">発射</button>',
    e: '<button data-code="KeyE">地雷</button>',
    r: '<button data-code="KeyR">やり直し</button>',
    p: '<button data-code="KeyP">予測 切替</button>',
    brackets: '<button data-code="BracketLeft">遅れ −</button><button data-code="BracketRight">遅れ ＋</button>',
    g: '<button data-code="KeyG">判定 切替（G）</button>',
    m: '<button data-code="KeyM">並べ方 切替（M）</button>',
    w: '<button data-code="KeyW">Wasm / JS 切替（W）</button>',
    updown: '<button data-code="ArrowUp">数 ＋（↑）</button><button data-code="ArrowDown">数 −（↓）</button>',
  };
  function renderPad() {
    const keys = L[current].keys || [];
    $('pad').hidden = !keys.length;
    $('pad').innerHTML = keys.map((k) => PAD[k]).join('');
    $('stageHint').textContent = keys.length ? '実行画面をクリックしてからキーで操作' : '';
    $('stageHint').classList.remove('gone');
    clearTimeout(renderPad.timer);
    renderPad.timer = setTimeout(() => $('stageHint').classList.add('gone'), 5000);
    for (const b of $('pad').querySelectorAll('button')) {
      const send = (down) => {
        b.classList.toggle('on', down);
        frame?.contentWindow?.postMessage({ type: 'key', code: b.dataset.code, down }, '*');
      };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); send(true); });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => b.classList.contains('on') && send(false));
    }
  }

  // ───────── エディタ（色分け・行番号） ─────────
  const KEYWORDS = /^(const|let|var|function|return|if|else|for|of|in|while|new|class|this|true|false|null|undefined|break|continue|typeof|constructor)$/;
  const BUILTINS = /^(Math|console|ctx|canvas|window|document|performance|JSON|Object|String|Number|Array|requestAnimationFrame)$/;
  function highlight(src) {
    let out = '';
    const re = /(\/\/[^\n]*)|('(?:\\.|[^'\\\n])*'?|"(?:\\.|[^"\\\n])*"?|`(?:\\.|[^`\\])*`?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)|([\s\S])/g;
    let m;
    while ((m = re.exec(src))) {
      if (m[1]) out += `<span class="tk-c">${escapeHtml(m[1])}</span>`;
      else if (m[2]) out += `<span class="tk-s">${escapeHtml(m[2])}</span>`;
      else if (m[3]) out += `<span class="tk-n">${m[3]}</span>`;
      else if (m[4]) out += KEYWORDS.test(m[4]) ? `<span class="tk-k">${m[4]}</span>` : BUILTINS.test(m[4]) ? `<span class="tk-b">${m[4]}</span>` : m[4];
      else out += escapeHtml(m[5]);
    }
    return out + '\n';
  }
  let badLine = 0;
  function refreshEditor() {
    hl.innerHTML = highlight(codeEl.value);
    const n = codeEl.value.split('\n').length;
    let g = '';
    for (let i = 1; i <= n; i++) g += (i === badLine ? `<span class="bad">${i}</span>` : i) + '\n';
    gutter.innerHTML = g;
    syncScroll();
  }
  function syncScroll() {
    hl.scrollTop = codeEl.scrollTop;
    hl.scrollLeft = codeEl.scrollLeft;
    gutter.scrollTop = codeEl.scrollTop;
  }
  let saveTimer = 0;
  codeEl.addEventListener('input', () => {
    badLine = 0;
    refreshEditor();
    $('status').textContent = codeEl.value === original[L[current].id] ? '' : '変更あり（自動保存）';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const id = L[current].id;
      if (codeEl.value === original[id]) store.del('code:' + id); else store.set('code:' + id, codeEl.value);
    }, 400);
  });
  codeEl.addEventListener('scroll', syncScroll);
  codeEl.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); return; }
    const insert = (text) => { document.execCommand('insertText', false, text) || codeEl.setRangeText(text, codeEl.selectionStart, codeEl.selectionEnd, 'end'); codeEl.dispatchEvent(new Event('input')); };
    if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); insert('  '); }
    if (e.key === 'Enter' && !e.isComposing) {
      // 前の行と同じだけ字下げする（{ で終わる行のあとは1段深く）
      const before = codeEl.value.slice(0, codeEl.selectionStart);
      const line = before.slice(before.lastIndexOf('\n') + 1);
      const indent = line.match(/^\s*/)[0] + (/[{[(]\s*$/.test(line) ? '  ' : '');
      e.preventDefault();
      insert('\n' + indent);
    }
  });

  // ───────── 実行（安全な枠 iframe の中で動かす） ─────────
  // 枠の中に「出力を親に送る仕組み」を先に入れてから、あなたのコードを入れます。
  const BOOT = (id) => `(function(){
var RUN=${id};function send(m){m.__tank=RUN;parent.postMessage(m,'*');}
function fmt(v){try{if(typeof v==='string')return v;if(v===undefined)return 'undefined';if(typeof v==='number'||typeof v==='boolean'||v===null)return String(v);if(typeof v==='function')return 'function '+(v.name||'');return JSON.stringify(v);}catch(e){return String(v);}}
var sent=0;['log','info','warn','error'].forEach(function(k){var o=console[k];console[k]=function(){var a=[].slice.call(arguments);if(++sent<=500)send({type:'console',level:k,text:a.map(fmt).join(' ')});if(sent===500)send({type:'console',level:'warn',text:'（出力が多すぎるので、ここから先は省略します）'});if(o)o.apply(console,a);};});
window.addEventListener('error',function(e){send({type:'error',message:e.message,line:e.lineno});});
window.addEventListener('unhandledrejection',function(e){send({type:'error',message:String(e.reason),line:0});});
window.addEventListener('message',function(e){var d=e.data;if(d&&d.type==='key'){window.dispatchEvent(new KeyboardEvent(d.down?'keydown':'keyup',{code:d.code,key:d.code==='Space'?' ':d.code,bubbles:true}));}});
window.addEventListener('pointerdown',function(){window.focus();});
})();`;

  function run() {
    runId++;
    badLine = 0;
    refreshEditor();
    logEl.innerHTML = '<div class="empty">ここに console.log の結果やエラーが出ます</div>';
    const head = '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#1e1710;display:flex;align-items:center;justify-content:center;overflow:hidden}canvas{display:block;max-width:100%;max-height:100%;background:#ead3a3;touch-action:none}</style></head><body><canvas id="game" width="960" height="640"></canvas>\n<script>' + BOOT(runId) + '<\/script>\n<script>\n';
    lineOffset = head.split('\n').length - 1;
    const doc = head + codeEl.value.replace(/<\/script/gi, '<\\/script') + '\n<\/script></body></html>';
    // 前の実行を止めるため、毎回新しい枠を作り直す
    frame?.remove();
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');   // あなたのコードはこの枠の外に手を出せない
    frame.setAttribute('title', '実行画面');
    frame.srcdoc = doc;
    $('stage').prepend(frame);
    frame.addEventListener('load', () => { try { frame.contentWindow.focus(); } catch { /* */ } });
  }

  // エラーを初心者向けの日本語で説明する
  function explain(msg) {
    let m;
    if ((m = msg.match(/(\S+) is not defined/))) return `「${m[1]}」という名前が見つかりません。打ち間違いか、作る前に使っていないか確認しよう。`;
    if (/Unexpected end of input/.test(msg)) return 'カッコ { } や ( ) の閉じ忘れがありそうです。';
    if (/Invalid or unexpected token|Unexpected token|missing \) |Unexpected identifier|Unexpected string|Unexpected number/.test(msg)) return '書き方のまちがいがあります。カッコ・カンマ・\' の付け忘れや付けすぎ、全角文字（スペースや記号）がないか見てみよう。';
    if ((m = msg.match(/Cannot read properties of (undefined|null) \(reading '([^']+)'\)/))) return `中身が空っぽ（${m[1]}）のものから「${m[2]}」を取り出そうとしました。変数に値が入っているか確認しよう。`;
    if ((m = msg.match(/Cannot set properties of (undefined|null)/))) return `中身が空っぽ（${m[1]}）のものに値を入れようとしました。`;
    if (/is not a function/.test(msg)) return '関数ではないものを呼び出そうとしました。名前のつづりや ( ) の位置を確認しよう。';
    if (/Assignment to constant variable/.test(msg)) return 'const で作った変数は変えられません。変えたいなら let で作ろう。';
    if (/has already been declared/.test(msg)) return '同じ名前の変数を2回作っています。2回目の let / const を消そう。';
    if (/before initialization/.test(msg)) return '変数を作る前に使っています。使う場所より上で作ろう。';
    return '';
  }
  function addLog(cls, text) {
    logEl.querySelector('.empty')?.remove();
    const div = document.createElement('div');
    div.className = cls;
    div.textContent = text;
    logEl.append(div);
    while (logEl.children.length > 300) logEl.firstChild.remove();
    logEl.scrollTop = logEl.scrollHeight;
  }
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.__tank !== runId || (frame && e.source !== frame.contentWindow)) return;
    if (d.type === 'console') addLog(d.level, d.text);
    if (d.type === 'error') {
      const line = d.line > lineOffset ? d.line - lineOffset : 0;
      addLog('error', (line ? `${line}行目：` : '') + d.message);
      const hint = explain(d.message);
      if (hint) addLog('hint', 'ヒント：' + hint);
      if (line) { badLine = line; refreshEditor(); }
    }
  });

  // ───────── レッスンの切り替え ─────────
  async function load(id) {
    if (original[id] !== undefined) return original[id];
    const res = await fetch(`lessons/${id}.js`);
    if (!res.ok) throw new Error('レッスンを読み込めませんでした');
    original[id] = await res.text();
    return original[id];
  }
  async function go(i) {
    current = Math.max(0, Math.min(L.length - 1, i));
    const l = L[current];
    if (location.hash !== '#' + l.id) history.replaceState(null, '', '#' + l.id);
    store.set('last', l.id);
    buildNav();
    renderLesson();
    renderPad();
    codeEl.value = '読み込み中…';
    try {
      const base = await load(l.id);
      const saved = store.get('code:' + l.id);
      codeEl.value = saved ?? base;
      $('status').textContent = saved !== null && saved !== base ? '前回の変更を読み込みました' : '';
    } catch (err) {
      codeEl.value = '// ' + err.message;
    }
    codeEl.scrollTop = 0;
    refreshEditor();
    run();
  }

  $('run').onclick = run;
  $('reset').onclick = () => {
    const id = L[current].id;
    if (codeEl.value !== original[id] && !confirmReset()) return;
    codeEl.value = original[id];
    store.del('code:' + id);
    $('status').textContent = 'お手本に戻しました';
    refreshEditor();
    run();
  };
  // 確認ダイアログが使えない環境もあるので、2回押しで確定にする
  let resetArmed = 0;
  function confirmReset() {
    if (Date.now() - resetArmed < 3000) return true;
    resetArmed = Date.now();
    $('status').textContent = 'もう一度押すと、書き換えた内容が消えます';
    return false;
  }
  $('clear').onclick = () => { logEl.innerHTML = ''; };
  $('prev').onclick = () => go(current - 1);
  $('next').onclick = () => go(current + 1);
  $('pick').onchange = (e) => go(Number(e.target.value));
  window.addEventListener('hashchange', () => {
    const i = L.findIndex((l) => '#' + l.id === location.hash);
    if (i >= 0 && i !== current) go(i);
  });

  // ヘッダーの高さに合わせて、作業台の高さを決める
  const fitHeight = () => document.documentElement.style.setProperty('--top', document.querySelector('.top').offsetHeight + 'px');
  window.addEventListener('resize', fitHeight);
  fitHeight();

  const fromHash = L.findIndex((l) => '#' + l.id === location.hash);
  const fromStore = L.findIndex((l) => l.id === store.get('last'));
  go(fromHash >= 0 ? fromHash : fromStore >= 0 ? fromStore : 0);
}
