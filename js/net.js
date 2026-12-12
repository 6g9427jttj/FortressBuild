// A direct browser-to-browser link (WebRTC data channel). PeerJS and its server
// are only used to introduce the two browsers to each other.
import { SERVER, ICE_SERVERS } from './net-config.js?v=8';
import { makeCode } from './protocol.js?v=8';

const PREFIX = 'fortressbuild-';
const SERVER_ERRORS = ['network', 'server-error', 'socket-error', 'socket-closed'];

const options = () => ({ ...SERVER, ...(ICE_SERVERS ? { config: { iceServers: ICE_SERVERS } } : {}), debug: 0 });

// host: waits under a game code. Otherwise joins the host with that code.
export function openLink({ host, code, onCode, onConnect, onMessage, onQuiet, onClose, onError }) {
  let peer;
  let conn = null;
  let connected = false;
  let closed = false;
  let registered = false; // the server knows about us
  let heartbeat;
  let deadline;
  let heard = 0;
  let tick = 0;
  let quiet = false;

  const link = {
    send(msg) {
      if (!closed && conn?.open) conn.send(msg);
    },
    // bytes waiting to be sent; used to skip updates on a slow connection
    get backlog() {
      return conn?.dataChannel?.bufferedAmount ?? 0;
    },
    // phones drop the server connection while the browser is in the background
    resume() {
      if (!closed && !connected && peer?.disconnected && !peer.destroyed) peer.reconnect();
    },
    close() {
      if (closed) return;
      try {
        if (conn?.open) conn.send({ type: 'bye' });
      } catch {}
      stop(300); // give the goodbye time to leave
    },
  };

  function stop(delay = 0) {
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(deadline);
    const p = peer;
    setTimeout(() => p?.destroy(), delay);
  }

  function fail(reason) {
    if (closed) return;
    const wasConnected = connected;
    stop();
    (wasConnected ? onClose : onError)(reason);
  }

  function beat() {
    const now = Date.now();
    if (now - tick > 6000) heard = now; // we were asleep ourselves
    tick = now;
    if (now - heard > 30000) return fail('lost');
    const silent = now - heard > 6000;
    if (silent !== quiet) onQuiet((quiet = silent));
    link.send({ type: 'ping' });
  }

  function adopt(c) {
    conn = c;
    c.on('open', () => {
      if (c !== conn || closed) return;
      connected = true;
      clearTimeout(deadline);
      heard = tick = Date.now();
      heartbeat = setInterval(beat, 2000);
      onConnect();
    });
    c.on('data', (msg) => {
      if (c !== conn || closed) return;
      heard = Date.now();
      if (quiet) onQuiet((quiet = false));
      if (!msg || typeof msg.type !== 'string' || msg.type === 'ping') return;
      if (msg.type === 'bye') return fail('left');
      if (msg.type === 'full') return fail('full');
      onMessage(msg);
    });
    c.on('close', () => {
      if (c !== conn) return;
      if (connected) fail('lost');
      else if (!host) fail('timeout');
    });
    c.on('error', () => {}); // followed by 'close' or the deadline
  }

  function start(id) {
    peer = new window.Peer(host ? PREFIX + id : undefined, options());
    peer.on('open', () => {
      if (closed || connected) return;
      registered = true;
      if (host) {
        clearTimeout(deadline);
        onCode(id);
      } else if (!conn) adopt(peer.connect(PREFIX + id, { reliable: true }));
    });
    peer.on('connection', (incoming) => {
      if (!host) return incoming.close();
      if (connected) {
        // a third player: tell them, then hang up
        incoming.on('open', () => {
          incoming.send({ type: 'full' });
          setTimeout(() => incoming.close(), 500);
        });
        return;
      }
      adopt(incoming); // a retry replaces an attempt that never opened
    });
    peer.on('error', (err) => {
      if (closed || connected) return; // the direct link carries on without the server
      if (err.type === 'unavailable-id' && host && !registered) {
        peer.destroy();
        start(makeCode());
      } else if (err.type === 'peer-unavailable') fail('no-game');
      else if (err.type === 'browser-incompatible') fail('no-webrtc');
      else if (SERVER_ERRORS.includes(err.type)) {
        if (!(host && registered)) fail('server'); // a waiting host just reconnects
      } else if (!host) fail('timeout');
    });
    peer.on('disconnected', () => {
      setTimeout(() => link.resume(), 2000);
    });
  }

  if (!window.Peer || !window.RTCPeerConnection) {
    closed = true;
    queueMicrotask(() => onError('no-webrtc'));
    return link;
  }
  deadline = setTimeout(() => fail(host || !registered ? 'server' : 'timeout'), 20000);
  start(code);
  return link;
}
