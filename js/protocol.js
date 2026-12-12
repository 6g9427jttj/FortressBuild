/**
 * @file protocol.js - the messages two browsers exchange in an online game, and how to read and write them.
 *
 * Roles: the host (team 0, Blue) runs the rules from sim.js. The guest (team 1, Red) sends commands
 * ('deploy', 'fire') and receives snapshots of the match, which applyState copies into the guest's own game
 * object so it can be drawn. The handshake ('hello', 'welcome') and the message envelope are in online.js.
 *
 * What it does: game codes (makeCode, readCode), the round seed (makeSeed, readSeed), guest-to-host
 * commands (parseCommand) and host-to-guest state (encodeState, encodeGrid, applyState).
 * What it does NOT do: no DOM, no connections (net.js), no game rules and no import of sim.js. It only
 * reads and writes the game object `g` described by the typedefs in sim.js, so it can be tested in Node.
 *
 * Imported by: online.js (all of it), main.js (readCode, makeSeed, KINDS), net.js (makeCode) and
 * tests/protocol.test.js.
 *
 * Wire format: JSON. Teams, units and shots are positional arrays rather than objects to keep messages
 * small, and numbers are rounded to 2 decimals. The battlefield itself is never sent: both sides build it
 * from the same seed (see generate in sim.js). A snapshot carries only what changes during the battle; the
 * block grid is sent separately and only when it changed.
 *
 * Trust: everything that arrives over the network is untrusted. parseCommand (host side) returns only a
 * whitelisted, clamped command, and applyState (guest side) coerces every number, whitelists kinds and
 * event types and bounds-checks every index, because the values end up in the page and in rendering code.
 */
// What the two browsers say to each other. No DOM or network code, so it can be tested.
// The host runs the game: it receives commands and sends the state of the match.
import { BUILD, UNITS, AIM } from './config.js?v=10';

/** @type {number} Protocol version sent in hello/welcome; peers with different versions refuse to play. */
export const PROTOCOL = 2; // raise when messages change
/**
 * Soldier kinds in wire order: a unit's kind is sent as its index in this array, so only ever append to it.
 * @type {string[]}
 */
export const KINDS = ['sword', 'archer', 'breaker'];
/** One-letter wire codes of block layers (first letter of the kind), used by encodeGrid and applyState. */
const BLOCKS = { w: 'wood', s: 'stone', m: 'mine' };
/** Event types a guest accepts in a snapshot; applyState drops every other type. */
const EVENTS = ['fire', 'boom', 'break', 'hit', 'arrow', 'deploy', 'stolen', 'returned', 'sudden', 'capture'];

// ---------- game codes (no I, L, O, 0 or 1, which are easy to confuse) ----------

/** The 31 characters a game code may use. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/**
 * Makes a random 6-character game code.
 * @param {Uint8Array} [bytes] Six random bytes; a parameter so tests can pass fixed values.
 * @returns {string} Code of ALPHABET characters (each byte is reduced modulo the alphabet size).
 */
export function makeCode(bytes = crypto.getRandomValues(new Uint8Array(6))) {
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

// ---------- the round's seed: the host picks it, both browsers build the same field from it ----------

/**
 * Draws the seed for a round. The host picks it and sends it so both browsers generate the same field.
 * @returns {number} Random unsigned 32-bit integer.
 */
export const makeSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
/**
 * Validates a seed received from the network.
 * @param {*} v Untrusted value.
 * @returns {number|null} v if it is an integer from 0 to 2^32-1, otherwise null.
 */
export const readSeed = (v) => (Number.isInteger(v) && v >= 0 && v < 2 ** 32 ? v : null);

// Accepts a typed code or a whole invitation link. Returns null if it is neither.
/**
 * Normalises a game code typed by a person or taken from an invitation link (?join=CODE or &join=CODE).
 * Case, spaces and dashes are ignored.
 * @param {*} text Untrusted input.
 * @returns {string|null} The 6-character code in upper case, or null if it is not a valid code.
 */
export function readCode(text) {
  let t = String(text ?? '').trim();
  const inLink = t.match(/[?&]join=([^&#]*)/i);
  if (inLink) t = inLink[1];
  t = t.toUpperCase().replace(/[\s-]/g, '');
  return t.length === 6 && [...t].every((c) => ALPHABET.includes(c)) ? t : null;
}

// ---------- guest to host ----------

/** Limits v to the range lo..hi. */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// The guest always plays team 1; whatever else the message says is ignored.
/**
 * Host side: turns a message from the guest into a command, or rejects it. The message is untrusted, so
 * only known types are accepted, only the listed fields are copied (the team is never read from the
 * message) and the aim is clamped. The yaw range is centred on PI because team 1 shoots towards -x.
 * @param {*} msg Parsed JSON from the guest.
 * @returns {{type: 'deploy', kind: string} | {type: 'fire', yaw: number, pitch: number} | null}
 *   null for anything invalid. yaw and pitch are in radians (see ballVelocity in sim.js).
 */
export function parseCommand(msg) {
  if (msg?.type === 'deploy' && KINDS.includes(msg.kind)) return { type: 'deploy', kind: msg.kind };
  if (msg?.type === 'fire' && Number.isFinite(msg.yaw) && Number.isFinite(msg.pitch)) {
    return { type: 'fire', yaw: clamp(msg.yaw, Math.PI - AIM.yaw, Math.PI + AIM.yaw), pitch: clamp(msg.pitch, AIM.pitchMin, AIM.pitchMax) };
  }
  return null;
}

// ---------- host to guest ----------

/** Rounds to 2 decimals, which is accurate enough for drawing and keeps messages short. */
const round = (n) => Math.round(n * 100) / 100;

/**
 * Host side: the block grid as a list of non-empty cells, [cell index (idx in sim.js), team,
 * layer letters from bottom to top (see BLOCKS), hp rounded up]. Sent separately from encodeState and only
 * when it differs from the last one sent, because it is large and changes rarely.
 * @param {Game} g Game state (not modified).
 * @returns {Array<[number, number, string, number]>}
 */
export function encodeGrid(g) {
  const cells = [];
  g.grid.forEach((c, i) => {
    if (c) cells.push([i, c.team, c.layers.map((k) => k[0]).join(''), Math.ceil(c.hp)]);
  });
  return cells;
}

/**
 * Host side: a snapshot of everything that changes during the battle. Fields are positional arrays:
 *   teams:   [gold (rounded down), balls, reserve sword, reserve archer, reserve breaker, reload,
 *             treasure x, treasure z, treasure carrier id or null, treasure dropped timer]
 *   units:   [id, team, kind index in KINDS, x, z, y, hp (rounded up), face or null, cooldown (>= 0),
 *             guard 0/1]
 *   nodes:   progress p of each neutral mine, in g.nodes order
 *   bridges: hp of each bridge in g.bridges order, 0 once it has become a ford
 *   shots:   [id, 0 = ball / 1 = arrow, team, x, y, z, then vx, vy, vz for a ball or the direction of an
 *             arrow]
 * The block grid (encodeGrid) and the events are not included; online.js adds them to the message.
 * @param {Game} g Game state (not modified).
 * @returns {object} JSON-friendly snapshot, read back by applyState.
 */
export function encodeState(g) {
  return {
    time: round(g.time),
    phase: g.phase,
    winner: g.winner,
    teams: g.teams.map((t) => [
      Math.floor(t.gold), t.balls, t.reserve.sword, t.reserve.archer, t.reserve.breaker, round(t.reload),
      round(t.treasure.x), round(t.treasure.z), t.treasure.carrier, round(t.treasure.dropped),
    ]),
    units: g.units.map((u) => [
      u.id, u.team, KINDS.indexOf(u.kind), round(u.x), round(u.z), round(u.y), Math.ceil(u.hp),
      u.face === undefined ? null : round(u.face), round(Math.max(0, u.cd)), u.guard ? 1 : 0,
    ]),
    // the field itself comes from the seed; only what changes during the battle is sent
    nodes: g.nodes.map((m) => round(m.p)),
    bridges: g.bridges.map((i) => (g.terrain[i].kind === 'bridge' ? Math.ceil(g.terrain[i].hp) : 0)),
    shots: g.projectiles.map((p) => {
      const v = p.type === 'ball' ? [p.vx, p.vy, p.vz] : [p.dir?.x ?? 0, p.dir?.y ?? 0, p.dir?.z ?? 0];
      return [p.id, p.type === 'ball' ? 0 : 1, p.team, ...[p.x, p.y, p.z, ...v].map(round)];
    }),
  };
}

/** Untrusted number guard: v if it is a finite number, else 0. */
const n = (v) => (Number.isFinite(v) ? v : 0);
/** Untrusted array guard: v if it is an array, else an empty array. */
const list = (v) => (Array.isArray(v) ? v : []);

/**
 * Guest side: overwrites the guest's game object with a snapshot from the host. Mutates g. The snapshot is
 * untrusted: missing or malformed parts become zeros or empty lists instead of throwing, unknown unit kinds
 * and event types are dropped, and enum-like fields are mapped to known values. The snapshot only ever
 * means 'battle' or 'over'. Units rebuilt here have only the fields needed for drawing (no home or carrying).
 * @param {Game} g The guest's game, created from the same seed as the host's.
 * @param {object} s Snapshot made by encodeState, optionally with `grid` (encodeGrid) and `events`.
 * @returns {void}
 */
// Overwrites the guest's copy of the game with what the host sent.
// Every number is checked, because it ends up in the page.
export function applyState(g, s) {
  g.time = n(s.time);
  g.phase = s.phase === 'over' ? 'over' : 'battle';
  g.winner = s.winner === 0 || s.winner === 1 ? s.winner : null;
  g.teams.forEach((team, i) => {
    const [gold, balls, sword, archer, breaker, reload, x, z, carrier, dropped] = list(s.teams?.[i]);
    Object.assign(team, { gold: n(gold), balls: n(balls), reload: n(reload) });
    team.reserve = { sword: n(sword), archer: n(archer), breaker: n(breaker) };
    team.treasure = { x: n(x), z: n(z), carrier: Number.isFinite(carrier) ? carrier : null, dropped: n(dropped) };
  });
  // Units and shots are rebuilt from scratch from every snapshot; unknown unit kinds are filtered out.
  g.units = list(s.units)
    .filter((u) => Array.isArray(u) && Object.hasOwn(UNITS, KINDS[u[2]] ?? ''))
    .map(([id, team, kind, x, z, y, hp, face, cd, guard]) => ({
      id: n(id), team: team === 1 ? 1 : 0, kind: KINDS[kind], x: n(x), z: n(z), y: n(y), hp: n(hp),
      face: Number.isFinite(face) ? face : undefined, cd: n(cd), guard: !!guard,
    }));
  g.projectiles = list(s.shots)
    .filter(Array.isArray)
    .map(([id, type, team, x, y, z, vx, vy, vz]) => {
      const p = { id: n(id), type: type === 0 ? 'ball' : 'arrow', team: team === 1 ? 1 : 0, x: n(x), y: n(y), z: n(z) };
      if (p.type === 'ball') Object.assign(p, { vx: n(vx), vy: n(vy), vz: n(vz) });
      else p.dir = { x: n(vx), y: n(vy), z: n(vz) };
      return p;
    });
  // Mine progress is clamped to its legal range -1..1.
  list(s.nodes).forEach((p, i) => {
    if (g.nodes[i]) g.nodes[i].p = Math.max(-1, Math.min(1, n(p)));
  });
  // A bridge that is gone on the host becomes a ford here too; terrainVersion tells the renderer to redraw.
  // Only the bridge -> ford change is applied, so a ford never turns back into a bridge.
  list(s.bridges).forEach((hp, i) => {
    const cell = g.terrain[g.bridges[i]];
    if (!cell) return;
    const left = n(hp);
    if (left > 0 && cell.kind === 'bridge') cell.hp = left;
    else if (left <= 0 && cell.kind === 'bridge') {
      g.terrain[g.bridges[i]] = { kind: 'ford' };
      g.terrainVersion++;
    }
  });
  // Layer letters are mapped back to kinds and the index is bounds-checked; max is recomputed from the layers
  // rather than trusted, and gridVersion tells the renderer to rebuild the blocks.
  // the grid is only sent when it has changed
  if (Array.isArray(s.grid)) {
    g.grid.fill(null);
    for (const [i, team, layers, hp] of s.grid.filter(Array.isArray)) {
      const kinds = [...String(layers)].map((c) => BLOCKS[c]).filter(Boolean);
      if (!Number.isInteger(i) || i < 0 || i >= g.grid.length || !kinds.length) continue;
      const max = kinds.reduce((sum, k) => sum + BUILD[k].hp, 0);
      g.grid[i] = { kind: kinds.at(-1), team: team === 1 ? 1 : 0, level: kinds.length, hp: n(hp), max, layers: kinds };
    }
    g.gridVersion++;
  }
  g.events = list(s.events).filter((e) => EVENTS.includes(e?.type));
}
