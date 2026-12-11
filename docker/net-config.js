// Used inside the Docker image instead of js/net-config.js.
// The connection server is reached under the same address as the game (path /peerjs).
const secure = location.protocol === 'https:';

export const SERVER = {
  host: location.hostname,
  port: Number(location.port) || (secure ? 443 : 80),
  path: '/',
  secure,
};

// null uses the PeerJS defaults (Google STUN and the PeerJS TURN relays).
export const ICE_SERVERS = null;
