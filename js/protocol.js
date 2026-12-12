// What the two browsers say to each other. No DOM or network code, so it can be tested.
// The host runs the game: it receives commands and sends the state of the match.
import { BUILD, UNITS, AIM } from './config.js?v=9';

export const PROTOCOL = 2; // raise when messages change
export const KINDS = ['sword', 'archer', 'breaker'];
const BLOCKS = { w: 'wood', s: 'stone', m: 'mine' };
const EVENTS = ['fire', 'boom', 'break', 'hit', 'arrow', 'deploy', 'stolen', 'returned', 'sudden', 'capture'];

// ---------- game codes (no I, L, O, 0 or 1, which are easy to confuse) ----------

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function makeCode(bytes = crypto.getRandomValues(new Uint8Array(6))) {
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

// ---------- the round's seed: the host picks it, both browsers build the same field from it ----------

export const makeSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
export const readSeed = (v) => (Number.isInteger(v) && v >= 0 && v < 2 ** 32 ? v : null);

// Accepts a typed code or a whole invitation link. Returns null if it is neither.
export function readCode(text) {
  let t = String(text ?? '').trim();
  const inLink = t.match(/[?&]join=([^&#]*)/i);
  if (inLink) t = inLink[1];
  t = t.toUpperCase().replace(/[\s-]/g, '');
  return t.length === 6 && [...t].every((c) => ALPHABET.includes(c)) ? t : null;
}

// ---------- guest to host ----------

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// The guest always plays team 1; whatever else the message says is ignored.
export function parseCommand(msg) {
  if (msg?.type === 'deploy' && KINDS.includes(msg.kind)) return { type: 'deploy', kind: msg.kind };
  if (msg?.type === 'fire' && Number.isFinite(msg.yaw) && Number.isFinite(msg.pitch)) {
    return { type: 'fire', yaw: clamp(msg.yaw, Math.PI - AIM.yaw, Math.PI + AIM.yaw), pitch: clamp(msg.pitch, AIM.pitchMin, AIM.pitchMax) };
  }
  return null;
}

// ---------- host to guest ----------

const round = (n) => Math.round(n * 100) / 100;

export function encodeGrid(g) {
  const cells = [];
  g.grid.forEach((c, i) => {
    if (c) cells.push([i, c.team, c.layers.map((k) => k[0]).join(''), Math.ceil(c.hp)]);
  });
  return cells;
}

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

const n = (v) => (Number.isFinite(v) ? v : 0);
const list = (v) => (Array.isArray(v) ? v : []);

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
  list(s.nodes).forEach((p, i) => {
    if (g.nodes[i]) g.nodes[i].p = Math.max(-1, Math.min(1, n(p)));
  });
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
