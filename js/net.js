// マッチメイキングサーバーとの WebSocket 通信
export function serverUrl() {
  const q = new URLSearchParams(location.search).get('server');
  if (q) return q;
  const h = location.hostname;
  if (h === 'localhost' || h === '127.0.0.1' || h === '') return 'ws://127.0.0.1:10000';
  return 'wss://tanupio-matchmaking.onrender.com';
}

export class Net {
  constructor() {
    this.ws = null;
    this.handlers = {};
    this.playerId = null;
    this.ping = 0;
  }

  on(type, fn) { this.handlers[type] = fn; return this; }

  connect() {
    if (this.ws && this.ws.readyState <= 1) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(serverUrl());
      this.ws = ws;
      const timer = setTimeout(() => { ws.close(); reject(new Error('サーバーに接続できません（起動に時間がかかる場合があります）')); }, 15000);
      ws.onopen = () => {
        clearTimeout(timer);
        this.pingTimer = setInterval(() => this.send({ type: 'ping', at: Date.now() }), 4000);
        resolve();
      };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('接続エラー')); };
      ws.onclose = () => { clearInterval(this.pingTimer); this.handlers.close?.(); };
      ws.onmessage = ev => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === 'pong') { this.ping = Date.now() - msg.at; this.handlers.ping?.(this.ping); return; }
        if (msg.playerId && !this.playerId) this.playerId = msg.playerId;
        this.handlers[msg.type]?.(msg);
      };
    });
  }

  send(obj) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  game(data) { this.send({ type: 'game-data', data }); }
  leave() { this.send({ type: 'leave' }); }
  close() { this.ws?.close(); this.ws = null; this.playerId = null; }
}
