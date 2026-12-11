// Where "Play online" finds the connection server. See docs/self-hosting.md.

// {} uses the free PeerJS cloud server (0.peerjs.com).
export const SERVER = {};
// Your own PeerServer instead:
// export const SERVER = { host: 'peer.example.com', port: 443, path: '/', secure: true, key: 'peerjs' };

// STUN/TURN servers that get two browsers through home routers and firewalls.
// null uses the PeerJS defaults (Google STUN and the PeerJS TURN relays).
export const ICE_SERVERS = null;
// Your own coturn instead:
// export const ICE_SERVERS = [
//   { urls: 'stun:turn.example.com:3478' },
//   { urls: 'turn:turn.example.com:3478', username: 'fortress', credential: 'change-me' },
// ];
