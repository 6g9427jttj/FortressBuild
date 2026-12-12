/**
 * A direct browser-to-browser link (WebRTC data channel). PeerJS and its server
 * are only used to introduce the two browsers to each other.
 *
 * This module knows nothing about the game. It opens the link, keeps it alive with a heartbeat,
 * and reports what happens through callbacks. online.js decides what the messages mean.
 *
 * Failure reasons passed to `onError` (before connecting) or `onClose` (after):
 *   'server'     the introduction server could not be reached
 *   'no-game'    no host is waiting under that code
 *   'timeout'    the browsers found each other but could not connect (often a strict firewall)
 *   'no-webrtc'  this browser has no WebRTC
 *   'full'       the host already has a second player
 *   'left'       the other player closed the game on purpose
 *   'lost'       the connection broke or the other side went silent for 30 seconds
 *
 * Imported by online.js. The PeerJS library is loaded as a plain script and found on `window.Peer`.
 */
import { SERVER, ICE_SERVERS } from './net-config.js?v=10';
import { makeCode } from './protocol.js?v=10';

const PREFIX = 'fortressbuild-';
const SERVER_ERRORS = ['network', 'server-error', 'socket-error', 'socket-closed'];

const options = () => ({ ...SERVER, ...(ICE_SERVERS ? { config: { iceServers: ICE_SERVERS } } : {}), debug: 0 });

/**
 * Open a link to the other player.
 *
 * @param {object} options
 * @param {boolean} options.host True to wait under `code`, false to join the host with that code.
 * @param {string} options.code The game code (see makeCode in protocol.js).
 * @param {function(string): void} [options.onCode] Host only: the server accepted the code
 *   (it may differ from the one asked for if that code was taken), so the invitation can be shown.
 * @param {function(): void} options.onConnect The data channel is open.
 * @param {function(object): void} options.onMessage A message arrived. Pings, goodbyes and
 *   "game full" notices are handled here and never reach this callback.
 * @param {function(boolean): void} options.onQuiet Called with true when nothing has been heard
 *   for over 6 seconds and with false when the other side is back. Used to freeze the match.
 * @param {function(string): void} options.onClose The link ended after it had connected (reason above).
 * @param {function(string): void} options.onError The link failed before it connected (reason above).
 * @returns {{send: function(object): void, backlog: number, resume: function(): void,
 *   close: function(): void}} `send` ignores calls while the link is not open; `backlog` is the
 *   number of bytes still queued, so callers can skip updates on a slow connection; `resume`
 *   reconnects to the server after a phone was in the background; `close` says goodbye and ends the link.
 */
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

  // Runs every 2 seconds. Sends a ping and judges how long the other side has been silent:
  // over 6 seconds reports "quiet", over 30 seconds gives up.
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
