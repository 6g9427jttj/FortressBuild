/**
 * Connection settings for "Play online". This is the only file to edit to use a different
 * signalling server. It is read by net.js and has no logic of its own.
 *
 * The server only introduces the two browsers to each other. Once they are connected, all game
 * traffic goes directly between them over a WebRTC data channel.
 */

// {} uses the free PeerJS cloud server (0.peerjs.com).
// To self-host, use the PeerJS options, for example { host: 'example.org', port: 9000, path: '/' }.
export const SERVER = {};

// STUN/TURN servers that get two browsers through home routers and firewalls.
// null uses the PeerJS defaults (Google STUN and the PeerJS TURN relays).
export const ICE_SERVERS = null;
