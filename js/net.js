// Peer-to-peer link between two phones (WebRTC data channel via PeerJS).
// The public PeerJS server is used only to find each other; game traffic goes phone to phone.
const PREFIX = 'snapshot-lt-v1-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function randomCode() {
  let s = '';
  for (let i = 0; i < 4; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

export class Net {
  constructor(handlers) {
    this.h = handlers; // { onOpen(code), onConnect(), onMessage(msg), onClose(), onError(kind) }
    this.peer = null; this.conn = null; this.isHost = false; this.code = null;
  }

  host(tries = 0) {
    if (!window.Peer) return this.h.onError('nolib');
    this.isHost = true;
    this.code = randomCode();
    this.peer = new window.Peer(PREFIX + this.code, { debug: 0 });
    this.peer.on('open', () => this.h.onOpen(this.code));
    this.peer.on('connection', (c) => {
      if (this.conn && this.conn.open) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); }); return; }
      this.attach(c);
    });
    this.peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && tries < 4) { this.destroy(); this.host(tries + 1); }
      else this.h.onError(e.type || 'net');
    });
    this.peer.on('disconnected', () => { try { this.peer.reconnect(); } catch (_) {} });
  }

  join(code) {
    if (!window.Peer) return this.h.onError('nolib');
    this.isHost = false;
    this.code = code.toUpperCase();
    this.peer = new window.Peer({ debug: 0 });
    this.peer.on('open', () => this.attach(this.peer.connect(PREFIX + this.code, { reliable: true })));
    this.peer.on('error', (e) => this.h.onError(e.type || 'net'));
  }

  attach(c) {
    this.conn = c;
    c.on('open', () => this.h.onConnect());
    c.on('data', (m) => { if (m && typeof m === 'object') this.h.onMessage(m); });
    c.on('close', () => { if (this.conn === c) { this.conn = null; this.h.onClose(); } });
    c.on('error', () => {});
  }

  send(m) { if (this.conn && this.conn.open) this.conn.send(m); }
  get connected() { return !!(this.conn && this.conn.open); }

  destroy() {
    try { this.conn && this.conn.close(); } catch (_) {}
    try { this.peer && this.peer.destroy(); } catch (_) {}
    this.conn = null; this.peer = null;
  }
}
