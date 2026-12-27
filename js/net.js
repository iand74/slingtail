// Peer-to-peer rooms over WebRTC. The free PeerJS broker only introduces the players to each other.
const PFX = 'slingtail-v1-', ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const opts = () => Object.assign({ debug: 0 }, window.__PEER_OPTS || {});
export class Net {
  constructor(h) { this.h = h; this.conns = new Map(); this.peer = null; this.isHost = false; this.dead = false; }
  host(tries = 0) {
    this.isHost = true;
    const code = Array.from({ length: 4 }, () => ABC[Math.random() * ABC.length | 0]).join('');
    const p = this.peer = new Peer(PFX + code, opts());
    p.on('open', () => { this.code = code; this.h.open(code); });
    p.on('connection', c => {
      c.on('open', () => { this.conns.set(c.peer, { c, seen: performance.now() }); });
      c.on('data', d => { const k = this.conns.get(c.peer); if (k) { k.seen = performance.now(); this.h.msg(c.peer, d); } });
      const bye = () => { if (this.conns.delete(c.peer)) this.h.leave(c.peer); };
      c.on('close', bye); c.on('error', bye);
    });
    p.on('disconnected', () => { if (!this.dead) setTimeout(() => { try { if (!this.dead && !p.destroyed) p.reconnect(); } catch (e) { } }, 1500); });
    p.on('error', e => {
      if (this.dead) return;
      if (e.type === 'unavailable-id' && tries < 5) { p.destroy(); this.host(tries + 1); }
      else if (!this.code) this.h.error('Could not reach the matchmaking server. Check your connection and try again.');
    });
  }
  join(code) {
    const p = this.peer = new Peer(opts()); this.code = code;
    const fail = t => { if (!this.dead && !this.up) { this.close(); this.h.error(t); } };
    const timer = setTimeout(() => fail('Could not connect. Some work, school or mobile networks block direct play. Try another Wi-Fi network.'), 15000);
    p.on('open', () => {
      const c = p.connect(PFX + code, { reliable: true, serialization: 'json' });
      c.on('open', () => { this.up = true; clearTimeout(timer); this.conns.set('host', { c, seen: performance.now() }); this.h.open(code); });
      c.on('data', d => { const k = this.conns.get('host'); if (k) k.seen = performance.now(); this.h.msg('host', d); });
      c.on('close', () => { if (!this.dead) { this.close(); this.h.leave('host'); } });
    });
    p.on('error', e => { clearTimeout(timer); fail(e.type === 'peer-unavailable' ? `No room called ${code}. Check the code with the host.` : 'Could not connect. Check your connection and try again.'); });
  }
  send(m, to = 'host') { const k = this.conns.get(to); if (k && k.c.open) try { k.c.send(m); } catch (e) { } }
  cast(m, except) { for (const [id, k] of this.conns) if (id !== except && k.c.open) try { k.c.send(m); } catch (e) { } }
  idle(id) { const k = this.conns.get(id); return k ? performance.now() - k.seen : 1e9; }
  drop(id) { const k = this.conns.get(id); if (k) { this.conns.delete(id); try { k.c.close(); } catch (e) { } this.h.leave(id); } }
  close() { this.dead = true; this.conns.clear(); try { this.peer && this.peer.destroy(); } catch (e) { } }
}
