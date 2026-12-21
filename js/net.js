// マッチメイキングサーバーとの WebSocket 通信
// 4.0: 切断時は自動で再接続し、同じグループ（ルーム）の同じ枠へ復帰する
import { INFINITY } from './data.js?v=6.0.0';

function baseUrl() {
  const q = new URLSearchParams(location.search).get('server');
  if (q) return q;
  const h = location.hostname;
  if (h === 'localhost' || h === '127.0.0.1' || h === '') return 'ws://127.0.0.1:10000';
  return 'wss://tanupio-matchmaking.onrender.com';
}
// エディションごとにサーバー内で完全に分かれる（通常版とインフィニティはマッチしない）
export function serverUrl() {
  const u = baseUrl();
  return u + (u.includes('?') ? '&' : '?') + 'ed=' + (INFINITY ? 'infinity' : 'normal');
}

// 5.6: スリープ中のサーバーを先に起こしておく（タイトル画面を開いた時点で実行）
export function warmServer() {
  const http = baseUrl().replace(/^ws/, 'http').replace(/\?.*$/, '') + '/health';
  const t0 = Date.now();
  return fetch(http, { cache: 'no-store' }).then(r => r.ok ? Date.now() - t0 : Promise.reject()).catch(() => -1);
}

const RETRY_DELAYS = [500, 1000, 2000, 3000, 5000, 5000, 8000];
const PONG_TIMEOUT = 12000; // これ以上応答がなければ回線断とみなす

export class Net {
  constructor() {
    this.ws = null;
    this.handlers = {};
    this.playerId = null;
    this.token = null;
    this.room = null;        // 参加中のグループコード（再接続先）
    this.ping = 0;
    this.reconnecting = false;
    this.outbox = [];        // 再接続中に送れなかった重要メッセージ
  }

  on(type, fn) { this.handlers[type] = fn; return this; }
  emit(type, msg) { this.handlers[type]?.(msg); }

  connect() {
    if (this.ws && this.ws.readyState <= 1) return Promise.resolve();
    this.playerId = null; this.token = null; this.room = null;
    return this.open(false);
  }

  open(resume) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(serverUrl());
      this.ws = ws;
      let welcomed = false;
      const timer = setTimeout(() => { ws.close(); reject(new Error('サーバーに接続できません（起動に時間がかかる場合があります）')); }, resume ? 15000 : 60000);
      ws.onopen = () => {
        this.lastPong = Date.now();
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (Date.now() - this.lastPong > PONG_TIMEOUT) { ws.close(); return; } // 無応答 → 再接続へ
          this.send({ type: 'ping', at: Date.now(), rtt: this.ping });
        }, 3000);
      };
      ws.onerror = () => { clearTimeout(timer); if (!welcomed) reject(new Error('接続エラー')); };
      ws.onclose = () => {
        clearTimeout(timer);
        clearInterval(this.pingTimer);
        if (this.ws !== ws) return;
        if (!welcomed) reject(new Error('接続エラー'));
        // グループ参加中に切れたら自動で復帰を試みる
        if (!this.closing && this.room && this.playerId && this.token) this.reconnect();
        else this.emit('close', { intentional: !!this.closing });
      };
      ws.onmessage = ev => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === 'welcome') {
          welcomed = true; clearTimeout(timer);
          if (resume) ws.send(JSON.stringify({ type: 'resume', code: this.room, playerId: this.playerId, token: this.token }));
          else { this.playerId = msg.playerId; this.token = msg.token; resolve(); }
          return;
        }
        if (msg.type === 'pong') { this.lastPong = Date.now(); this.ping = Date.now() - msg.at; this.jitter = Math.abs(this.ping - (this.lastRtt ?? this.ping)); this.lastRtt = this.ping; this.emit('ping', this.ping); return; }
        if (msg.type === 'resumed') {
          this.reconnecting = false;
          const q = this.outbox; this.outbox = [];
          for (const m of q) this.send(m);
          resolve();
        }
        if (msg.type === 'resume-failed') { this.room = null; this.token = null; this.reconnecting = false; reject(new Error('復帰できませんでした')); }
        if (msg.code && ['room-created', 'room-joined', 'matched'].includes(msg.type)) this.room = msg.code;
        this.emit(msg.type, msg);
      };
    });
  }

  // ページを開き直したあと、保存しておいた情報で同じ枠へ戻る
  async rejoin(s) {
    if (this.ws) this.close();
    await new Promise(r => setTimeout(r, 10));
    this.room = s.room; this.playerId = s.playerId; this.token = s.token;
    return this.open(true);
  }

  async reconnect() {
    if (this.reconnecting) return;
    this.reconnecting = true;
    for (let i = 0; i < RETRY_DELAYS.length && this.reconnecting && this.room; i++) {
      this.emit('reconnecting', { attempt: i + 1, max: RETRY_DELAYS.length });
      await new Promise(r => setTimeout(r, RETRY_DELAYS[i]));
      if (this.closing || !this.room) break;
      try { await this.open(true); return; } catch (e) { if (!this.room) break; }
    }
    this.reconnecting = false;
    this.room = null;
    this.emit('close', { intentional: false, failed: true });
  }

  send(obj) {
    if (this.ws?.readyState === 1 && !(this.reconnecting && obj.type !== 'resume')) { this.ws.send(JSON.stringify(obj)); return true; }
    return false;
  }
  // 位置などの高頻度データは再接続中は捨て、開始・ラウンドなど重要なものは貯めて後で送る
  game(data) {
    const msg = { type: 'game-data', data };
    if (!this.send(msg) && this.reconnecting && !['p', 'shot', 'w', 'hit'].includes(data?.k)) this.outbox.push(msg);
  }
  get connected() { return this.ws?.readyState === 1 || this.reconnecting; }
  leave() { this.send({ type: 'leave' }); this.room = null; }
  close() { this.closing = true; this.reconnecting = false; this.room = null; this.ws?.close(); this.ws = null; this.playerId = null; setTimeout(() => { this.closing = false; }, 0); }
}
