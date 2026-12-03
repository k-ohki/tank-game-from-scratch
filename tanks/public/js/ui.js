/**
 * @file HTMLで作った画面部品（参加画面・ロビー・表示切替ボタン・切断メッセージ）を操作します。
 *
 * ゲーム画面そのものはキャンバスに描きますが、文字入力やボタンは
 * HTMLのほうが作りやすく、スマホでも扱いやすいので、HTMLを使っています。
 *
 * @module public/ui
 */

import { PLAYER_COLORS } from '../shared/constants.js';
import { MSG } from '../shared/protocol.js';

/** id から HTML の部品を取り出す短縮形。 @param {string} id @returns {HTMLElement} */
const $ = (id) => document.getElementById(id);

/**
 * 文字を HTML に安全に埋め込めるようにします。
 * 名前に `<script>` などが入っていても、ただの文字として表示されます（いたずら対策）。
 * @param {string} text 文字
 * @returns {string} 安全にした文字
 */
export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * ブラウザに小さなデータを保存します（次に開いたときも名前などを覚えておくため）。
 * 保存できない環境もあるので、失敗しても止まらないようにしています。
 * @param {string} key 名前
 * @param {string} [value] 保存する値。省略すると読み出し
 * @returns {string|null} 読み出した値
 */
export function storage(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* 保存できなくても遊べる */ }
  return null;
}

/**
 * 画面部品をまとめて扱うクラスです。
 */
export class UI {
  /**
   * @param {object} opts 設定
   * @param {boolean} opts.offline 体験版（ひとり用）なら true
   * @param {function(string): void} opts.onJoin 「参加する」が押された（名前を渡す）
   * @param {function(string): void} opts.onModeChange 表示モードが選ばれた（'2d' か '3d'）
   * @param {function(object): void} opts.send ロビーのボタンからサーバーへ送る
   */
  constructor({ offline, onJoin, onModeChange, send }) {
    /** 前回のロビー表示の内容（変わったときだけ描き直すため）。 @private */
    this.lobbyKey = '';

    if (offline) {
      $('title').textContent = 'タンク！';
      $('subtitle').innerHTML = '体験版：CPU 3台とブラウザ内で対戦<br><small>（LAN版は最大4人の人間対戦）</small>';
      const wasm = document.querySelector('meta[name="tanks-engine"]')?.content === 'wasm';
      $('share').textContent = 'スタートで5本先取の対戦開始' + (wasm ? '（ゲームの計算：WebAssembly）' : '');
    } else {
      const local = /^(localhost|127\.)/.test(location.hostname);
      $('share').textContent = local
        ? '他の人はサーバーの画面に出ている http://192.168.… のURLで参加'
        : '他の人はこのURLで参加：' + location.host;
    }

    $('name').value = storage('tankName') || '';
    $('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });
    $('joinBtn').onclick = () => {
      const name = $('name').value.trim() || 'プレイヤー';
      storage('tankName', name);
      $('join').classList.add('hidden');
      $('modeBtn')?.classList.remove('hidden');
      onJoin(name);
    };
    for (const b of document.querySelectorAll('#modeSel button')) b.onclick = () => onModeChange(b.dataset.m);
    if ($('modeBtn')) $('modeBtn').onclick = () => onModeChange($('modeBtn').dataset.next);
    $('startBtn').onclick = () => send({ t: MSG.START });
    $('botAdd').onclick = () => send({ t: MSG.BOT, add: true });
    $('botDel').onclick = () => send({ t: MSG.BOT, add: false });
  }

  /**
   * 表示モードのボタンの見た目を、今のモードに合わせます。
   * @param {'2d'|'3d'} mode 今のモード
   */
  showMode(mode) {
    for (const b of document.querySelectorAll('#modeSel button')) b.classList.toggle('on', b.dataset.m === mode);
    const next = mode === '3d' ? '2d' : '3d';
    if (!$('modeBtn')) return; // 3Dが使えない端末ではボタンごと消してある
    $('modeBtn').dataset.next = next;
    $('modeBtn').textContent = next.toUpperCase() + '表示に';
  }

  /**
   * ロビーの表示（参加者の一覧とボタン）を更新します。ロビー以外では隠します。
   * @param {module:shared/protocol~Snapshot} snap 最新のスナップショット
   * @param {number} myId 自分の id
   */
  updateLobby(snap, myId) {
    const show = snap.phase === 'lobby' && myId;
    $('lobby').classList.toggle('hidden', !show);
    if (!show) return;
    const players = snap.players.filter((p) => p.slot >= 0).sort((a, b) => a.slot - b.slot);
    const watching = snap.players.filter((p) => p.slot < 0).length;
    const key = JSON.stringify([players, watching]);
    if (key === this.lobbyKey) return; // 変化がなければ何もしない（毎回書き換えると重い）
    this.lobbyKey = key;

    let html = '';
    for (let slot = 0; slot < 4; slot++) {
      const p = players.find((x) => x.slot === slot);
      html += p
        ? `<span class="chip" style="background:${PLAYER_COLORS[slot].main}">${escapeHtml(p.name)}${p.id === myId ? '（あなた）' : ''}</span>`
        : '<span class="chip empty">あき</span>';
    }
    if (watching) html += `<span class="chip empty">観戦 ${watching}</span>`;
    $('plist').innerHTML = html;
    $('startBtn').disabled = players.length < 2;
    $('botAdd').disabled = players.length >= 4;
    $('botDel').disabled = !players.some((p) => p.bot);
  }

  /** 「接続が切れました」を表示します。 */
  showDisconnected() {
    $('msgText').textContent = 'サーバーとの接続が切れました';
    $('msg').style.display = 'block';
  }
}
