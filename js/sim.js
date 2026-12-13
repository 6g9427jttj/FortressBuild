/**
 * @file sim.js - the rules of FortressBuild as plain functions over one game-state object.
 *
 * What it does: builds the battlefield from a seed, applies build-phase actions (place, remove, stock),
 * and advances the battle one step at a time (step): soldier behaviour and pathfinding, combat, cannonballs,
 * neutral mines, treasure stealing, income, sudden death and the time limit.
 * What it does NOT do: no DOM, no 3D, no audio, no timers, no networking, and no Math.random. All randomness
 * comes from the seed given to createGame, so the module runs in Node (tests/sim.test.js) and the online host
 * and guest generate identical fields from the same seed.
 *
 * Imported by: main.js (game loop and UI), online.js (host/guest sync), render.js (geometry helpers idx,
 * cannonMuzzle, ballVelocity, nodeOwner) and ai.js (the computer opponent uses place, stock, deploy, fire).
 *
 * Key concepts
 * - Grid: the field is COLS x ROWS cells (config.js). x runs along the field length, z across its width.
 *   A cell's index in g.grid and g.terrain is idx(x, z) = z * COLS + x. Soldiers, shots and mines have
 *   continuous positions: cell (cx, cz) covers x in [cx, cx+1) and z in [cz, cz+1), centre (cx+0.5, cz+0.5).
 *   y is height: 0 on the ground, n when standing on a block stack with n layers.
 * - Teams: team 0 (Blue) owns the left side (small x) and team 1 (Red) the right side. Each has a 3x3 keep.
 * - Phases: 'build' (place, remove, stock) -> 'battle' (step runs) -> 'over' (g.winner is 0, 1 or null = draw).
 * - Time: step(g, dt) takes dt in seconds. main.js calls it with a fixed dt of 1/30 s. Without Math.random,
 *   the same seed and the same sequence of calls always give the same result.
 * - Almost every function mutates the game object `g` in place. g.events collects one-shot notifications
 *   (sounds, effects) that the caller must drain, and g.gridVersion / g.terrainVersion are counters that
 *   change whenever blocks or terrain change, so the renderer knows when to rebuild.
 * - Typedefs for the game state are defined below and referenced from the other modules.
 */
// Pure game rules: no DOM, no 3D, so it can be tested in Node.
import {
  COLS, ROWS, ZONE, START_GOLD, BASE_INCOME, MINE_INCOME, MAX_LEVEL, MAX_UNITS, TIME_LIMIT, SUDDEN_DEATH, BUILD, UNITS, BALL, KEEP,
  LAYOUTS, MOVE, HILL_RANGE, BRIDGE_HP, NODE_RADIUS, NODE_INCOME, NODE_RATE, NODE_RATE_MORE, TWISTS, BOUNTY, TIMBER_PRICE, MASON_PRICE, FOG_RANGE, MARCH_SPEED, ARROW_SPEED,
} from './config.js?v=10';

/**
 * @typedef {Object} Block One stack of blocks on a cell: an entry of g.grid (null = no block there).
 * @property {'wood'|'stone'|'mine'} kind Type of the top layer.
 * @property {0|1} team Owner.
 * @property {number} level Number of layers, 1 to MAX_LEVEL. Also the y of soldiers standing on top.
 * @property {number} hp Current hit points of the whole stack.
 * @property {number} max Hit points of the undamaged stack: the sum of BUILD[layer].hp over its layers.
 * @property {string[]} layers Layer kinds from bottom to top; the last one equals kind.
 */

/**
 * @typedef {Object} TerrainCell An entry of g.terrain; null means plain, open ground.
 * @property {'deep'|'ford'|'bridge'|'hill'|'forest'} kind Ground type (see MOVE in config.js).
 * @property {number} [hp] Only for 'bridge': hit points left; at 0 it becomes a 'ford'.
 */

/**
 * @typedef {Object} Unit A soldier.
 * @property {number} id Unique id (from g.nextId).
 * @property {0|1} team
 * @property {'sword'|'archer'|'breaker'} kind Key of UNITS.
 * @property {number} x Position in cells along the field length.
 * @property {number} z Position in cells across the field.
 * @property {number} y Height: 0 on the ground, or the level of the block it stands on.
 * @property {number} hp Hit points; the unit is removed from g.units when this reaches 0.
 * @property {number} cd Seconds until it may attack again (counts down, may go below 0).
 * @property {boolean} guard True for a defender placed in the build phase, false for an attacker.
 * @property {{x: number, z: number}} home Spawn position; guards walk back to it.
 * @property {boolean} carrying True while holding the enemy treasure.
 * @property {number} [face] Heading in radians, atan2(dx, dz) (note: x first); unset until it first acts.
 */

/**
 * @typedef {Object} Treasure Each team has one, standing at its keep door.
 * @property {number} x Position in cells.
 * @property {number} z Position in cells.
 * @property {number|null} carrier Id of the enemy soldier carrying it, or null.
 * @property {number} dropped Seconds until a dropped treasure returns by itself; 0 when not dropped.
 */

/**
 * @typedef {Object} Team
 * @property {number} gold Current gold (income adds fractions).
 * @property {number} balls Cannonballs in stock (bought in the build phase).
 * @property {{sword: number, archer: number, breaker: number}} reserve Attackers bought in advance.
 * @property {number} reload Seconds until the cannon can fire again.
 * @property {Treasure} treasure This team's own treasure (the enemy tries to steal it).
 */

/**
 * @typedef {Object} Projectile A cannonball or an arrow in flight.
 * @property {number} id Unique id (from g.nextShot).
 * @property {'ball'|'arrow'} type
 * @property {0|1} team Who fired it.
 * @property {number} x Position in cells.
 * @property {number} y Height in cells.
 * @property {number} z Position in cells.
 * @property {number} [vx] Ball only: velocity in cells per second.
 * @property {number} [vy] Ball only.
 * @property {number} [vz] Ball only.
 * @property {number} [target] Arrow only: id of the soldier it homes in on.
 * @property {number} [damage] Arrow only: damage dealt on arrival.
 * @property {{x: number, y: number, z: number}} [dir] Arrow only: direction to the target, set while flying.
 */

/**
 * @typedef {Object} MapNode A neutral gold mine in the middle of the field.
 * @property {number} x Position in cells.
 * @property {number} z Position in cells.
 * @property {number} p Capture progress from -1 (team 0 holds it) to 1 (team 1 holds it); 0 is neutral.
 */

/**
 * @typedef {Object} GameEvent A one-shot notification for sound and effects. type is one of 'fire', 'boom',
 * 'break', 'hit', 'arrow', 'deploy', 'stolen', 'returned', 'sudden', 'capture'; the other fields (team, x, y, z,
 * kind) depend on the type.
 * @property {string} type
 */

/**
 * @typedef {Object} Game The whole match state, made by createGame.
 * @property {Team[]} teams Index 0 and 1.
 * @property {(Block|null)[]} grid COLS * ROWS cells, indexed by idx(x, z).
 * @property {(TerrainCell|null)[]} terrain COLS * ROWS cells, indexed by idx(x, z).
 * @property {MapNode[]} nodes Neutral mines, in a fixed order.
 * @property {number[]} bridges Cell indexes of the bridges, in a fixed order (hp lives in g.terrain).
 * @property {number|null} seed The seed the field was generated from (null when created without one).
 * @property {number|null} layout Index into LAYOUTS.
 * @property {string|null} twist Id of the round's twist (see TWISTS in config.js).
 * @property {number} terrainVersion Incremented when terrain changes (a bridge falls).
 * @property {number} gridVersion Incremented when blocks change.
 * @property {Unit[]} units All soldiers, guards included.
 * @property {Projectile[]} projectiles
 * @property {GameEvent[]} events Filled by the rules; the caller empties it.
 * @property {number} nextId Next soldier id.
 * @property {number} nextShot Next projectile id.
 * @property {'build'|'battle'|'over'} phase
 * @property {0|1|null} winner Set when phase becomes 'over'; stays null for a draw.
 * @property {number} time Seconds of battle time so far.
 */

/**
 * Index of cell (x, z) in g.grid and g.terrain (row by row, COLS cells per row).
 * @param {number} x Integer cell column, 0 to COLS-1.
 * @param {number} z Integer cell row, 0 to ROWS-1.
 * @returns {number}
 */
export const idx = (x, z) => z * COLS + x;

// Without a seed the field is flat and has no twist (used by tests); the game always passes one.
/**
 * Creates a new match in the 'build' phase: both teams with START_GOLD, an empty grid, no soldiers.
 * @param {number} [seed] Unsigned 32-bit integer that decides the layout, terrain and twist. Both online
 *   peers must pass the same one. Left out, the field is flat with no twist (used by tests).
 * @returns {Game}
 */
export function createGame(seed) {
  const g = {
    teams: [0, 1].map((t) => ({
      gold: START_GOLD,
      balls: 0,
      reserve: { sword: 0, archer: 0, breaker: 0 },
      reload: 0,
      treasure: { ...doorSpot(t), carrier: null, dropped: 0 },
    })),
    grid: new Array(COLS * ROWS).fill(null),
    terrain: new Array(COLS * ROWS).fill(null), // null, or { kind: 'deep' | 'ford' | 'bridge' | 'hill' | 'forest', hp? }
    nodes: [],                                   // neutral mines: { x, z, p } with p from -1 (Blue holds it) to 1 (Red)
    bridges: [],                                 // cell numbers of the bridges, in a fixed order
    seed: null,
    layout: null,
    twist: null,
    terrainVersion: 0,
    units: [],
    projectiles: [],
    events: [],
    nextId: 1,
    nextShot: 1,
    phase: 'build',
    winner: null,
    time: 0,
    gridVersion: 0,
  };
  if (seed !== undefined) {
    generate(g, seed);
    if (g.twist === 'bounty') for (const t of g.teams) t.gold += BOUNTY;
  }
  return g;
}

// ---------- terrain and twist, generated from one number so both browsers agree ----------

/**
 * Small seeded random number generator (mulberry32). The same seed always gives the same sequence,
 * on every device, which is what lets two browsers build the same field.
 * @param {number} seed Any integer; only its low 32 bits are used.
 * @returns {function(): number} Returns a new number in [0, 1) on every call.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The column that mirrors column x on the other half of the field.
const mirrorX = (x) => COLS - 1 - x;
// The terrain entry at cell (x, z): null for plain ground, and also for cells outside the field.
const cellAt = (g, x, z) => (x < 0 || z < 0 || x >= COLS || z >= ROWS ? null : g.terrain[idx(x, z)]);

/**
 * Fills in everything that depends on the seed: the layout, the round's twist, the terrain and the
 * neutral mines. Mutates g. The order of the random draws below is part of the contract: online,
 * both browsers run this with the same seed and must get the same field, so do not reorder them.
 * Layouts: 0 river crossing (bridges and a ford), 1 highlands (a hill plateau), 2 dark forest.
 * @param {Game} g A game that has just been created.
 * @param {number} seed Unsigned 32-bit integer.
 */
function generate(g, seed) {
  const rnd = mulberry32(seed);
  const int = (n) => Math.floor(rnd() * n);
  g.seed = seed >>> 0;
  g.layout = int(LAYOUTS.length);
  g.twist = TWISTS[int(TWISTS.length)].id;
  // Everything is made for the left half (columns 0 to 16) and mirrored, so neither side has the better ground.
  const set = (x, z, cell) => {
    g.terrain[idx(x, z)] = cell;
    g.terrain[idx(mirrorX(x), z)] = cell && { ...cell };
  };
  const node = (x, z) => g.nodes.push({ x, z, p: 0 });
  const middle = (x) => x >= ZONE && x < COLS - ZONE;

  if (g.layout === 0) {
    // a river down the middle, two bridges and one slow ford that always stays open
    for (let z = 0; z < ROWS; z++) set(16, z, { kind: 'deep' });
    for (const z of [2 + int(3), 8 + int(3)]) set(16, z, { kind: 'bridge', hp: BRIDGE_HP });
    set(16, 5 + int(3), { kind: 'ford' });
    for (let k = 0; k < 3; k++) {
      const cx = 12 + int(3);
      const cz = int(ROWS);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const x = cx + dx;
        const z = cz + dz;
        if (middle(x) && x < 16 && z >= 0 && z < ROWS && rnd() < 0.6) set(x, z, { kind: 'forest' });
      }
    }
    const z = 2 + int(9);
    set(14, z, null);
    node(14.5, z + 0.5);
    node(COLS - 14.5, z + 0.5);
  } else if (g.layout === 1) {
    // a plateau of slow hills with the richest mine on top
    for (let x = ZONE; x <= 16; x++) for (let z = 0; z < ROWS; z++) {
      const dx = (x + 0.5 - COLS / 2) / 4.7;
      const dz = (z + 0.5 - ROWS / 2) / 5.8;
      if (dx * dx + dz * dz < 1) set(x, z, { kind: 'hill' });
      else if ((z <= 2 || z >= ROWS - 3) && x >= 13 && rnd() < 0.5) set(x, z, { kind: 'forest' });
    }
    node(COLS / 2, ROWS / 2);
    const z = rnd() < 0.5 ? 1 + int(2) : ROWS - 2 - int(2);
    set(13, z, null);
    node(13.5, z + 0.5);
    node(COLS - 13.5, z + 0.5);
  } else {
    // thick forest with two open roads and a clearing in the middle
    const roads = [1 + int(4), 8 + int(4)];
    for (let x = 13; x <= 16; x++) for (let z = 0; z < ROWS; z++) {
      if (!roads.includes(z) && rnd() < 0.75) set(x, z, { kind: 'forest' });
    }
    for (let x = 15; x <= 16; x++) for (let z = 5; z <= 7; z++) set(x, z, null);
    node(COLS / 2, ROWS / 2);
    node(14.5, roads[int(2)] + 0.5);
    node(COLS - g.nodes[1].x, g.nodes[1].z);
  }
  g.terrain.forEach((c, i) => c?.kind === 'bridge' && g.bridges.push(i));
}

/**
 * Who holds a neutral mine.
 * @param {MapNode} n
 * @returns {0|1|-1} The owning team, or -1 while it is neutral or only partly captured.
 */
export const nodeOwner = (n) => (n.p <= -1 ? 0 : n.p >= 1 ? 1 : -1);

// What things cost in this round (a twist can change the price of blocks).
export function price(g, kind) {
  const base = kind === 'ball' ? BALL.cost : BUILD[kind] ? BUILD[kind].cost : UNITS[kind].cost;
  if (kind === 'wood' && g.twist === 'timber') return Math.round(base * TIMBER_PRICE);
  if (kind === 'stone' && g.twist === 'masons') return Math.round(base * MASON_PRICE);
  return base;
}

// How fast a soldier moves on the ground where it stands.
export function moveFactor(g, x, z) {
  const t = cellAt(g, Math.floor(x), Math.floor(z));
  return (t ? MOVE[t.kind] ?? 1 : 1) * (g.twist === 'march' ? MARCH_SPEED : 1);
}

/**
 * How far a soldier can attack, in cells. Only archers differ from the base range in UNITS:
 * the fog twist shortens it and standing on a hill adds HILL_RANGE.
 * @param {Game} g
 * @param {Unit} u
 * @returns {number}
 */
function rangeOf(g, u) {
  const def = UNITS[u.kind];
  if (u.kind !== 'archer') return def.range;
  const hill = cellAt(g, Math.floor(u.x), Math.floor(u.z))?.kind === 'hill';
  return def.range * (g.twist === 'fog' ? FOG_RANGE : 1) + (hill ? HILL_RANGE : 0);
}

/**
 * Whether the cell (x, z) is inside team t's 3x3 keep.
 * @param {0|1} t
 * @param {number} x Cell column.
 * @param {number} z Cell row.
 * @returns {boolean}
 */
export const inKeep = (t, x, z) => x >= KEEP[t].x && x < KEEP[t].x + 3 && z >= KEEP[t].z && z < KEEP[t].z + 3;

/**
 * Whether cell (x, z) is on team t's own side, the ZONE columns where it may build.
 * @param {0|1} t
 * @param {number} x Cell column.
 * @param {number} z Cell row.
 * @returns {boolean} False for cells outside the field.
 */
export function inZone(t, x, z) {
  if (x < 0 || z < 0 || x >= COLS || z >= ROWS) return false;
  return t === 0 ? x < ZONE : x >= COLS - ZONE;
}

// The cell in front of the keep door: the treasure stands here.
export const doorCell = (t) => ({ x: t === 0 ? KEEP[0].x + 3 : KEEP[1].x - 1, z: KEEP[t].z + 1 });
// The centre of the door cell: where team t's treasure rests, and where a thief must bring the
// enemy treasure to win.
const doorSpot = (t) => ({ x: doorCell(t).x + 0.5, z: doorCell(t).z + 0.5 });

/**
 * Whether team t may put something on cell (x, z): on its own side, but not inside the keep and
 * not on the door cell in front of it.
 * @param {0|1} t
 * @param {number} x Cell column.
 * @param {number} z Cell row.
 * @returns {boolean}
 */
export const canBuildAt = (t, x, z) =>
  inZone(t, x, z) && !inKeep(t, x, z) && !(x === doorCell(t).x && z === doorCell(t).z);

// ---------- build phase ----------

/**
 * Build phase: put a block or a guard on a cell and pay for it.
 *  - 'wood', 'stone' or 'mine' makes a block, or adds a layer on top of the team's own block
 *    (up to MAX_LEVEL layers; a mine block cannot be stacked on or under, and not placed on a guard).
 *  - 'sword' or 'archer' places a guard: one per cell, swordsmen on open ground only, archers also
 *    on top of blocks (but not on a mine), at most MAX_UNITS soldiers per team.
 * @param {Game} g
 * @param {0|1} t Team.
 * @param {string} kind A key of BUILD, or 'sword' / 'archer'.
 * @param {number} x Cell column.
 * @param {number} z Cell row.
 * @returns {boolean} True if it was placed; false (and nothing changes) if it is not allowed or
 *   the team cannot pay.
 */
export function place(g, t, kind, x, z) {
  if (g.phase !== 'build' || !canBuildAt(t, x, z)) return false;
  const team = g.teams[t];
  const cell = g.grid[idx(x, z)];
  const guard = g.units.find((u) => u.team === t && u.guard && Math.floor(u.x) === x && Math.floor(u.z) === z);

  if (BUILD[kind]) {
    const def = BUILD[kind];
    const cost = price(g, kind);
    if (team.gold < cost) return false;
    if (cell) {
      if (cell.team !== t || cell.kind === 'mine' || kind === 'mine' || cell.level >= MAX_LEVEL) return false;
      cell.level++;
      cell.kind = kind;
      cell.hp += def.hp;
      cell.max += def.hp;
      cell.layers.push(kind);
    } else {
      if (kind === 'mine' && guard) return false;
      g.grid[idx(x, z)] = { kind, team: t, level: 1, hp: def.hp, max: def.hp, layers: [kind] };
    }
    team.gold -= cost;
    if (guard) guard.y = g.grid[idx(x, z)].level;
    g.gridVersion++;
    return true;
  }

  // guards: 'sword' or 'archer' standing on the ground or (archers) on blocks
  if (kind !== 'sword' && kind !== 'archer') return false;
  if (guard || team.gold < price(g, kind)) return false;
  if (cell && (kind !== 'archer' || cell.kind === 'mine')) return false;
  if (g.units.filter((u) => u.team === t).length >= MAX_UNITS) return false;
  team.gold -= price(g, kind);
  const u = spawn(g, t, kind, x + 0.5, z + 0.5, true);
  u.y = cell ? cell.level : 0;
  return true;
}

/**
 * Build phase: take something back and get gold for it. A guard on the cell goes first; otherwise
 * the top layer of the team's own block is removed. The refund is the current price of what was
 * removed (a round twist can make that differ from what was paid).
 * @param {Game} g
 * @param {0|1} t Team.
 * @param {number} x Cell column.
 * @param {number} z Cell row.
 * @returns {boolean} True if something was removed.
 */
export function remove(g, t, x, z) {
  if (g.phase !== 'build' || !inZone(t, x, z)) return false;
  const gi = g.units.findIndex((u) => u.team === t && u.guard && Math.floor(u.x) === x && Math.floor(u.z) === z);
  if (gi >= 0) {
    g.teams[t].gold += price(g, g.units[gi].kind);
    g.units.splice(gi, 1);
    return true;
  }
  const cell = g.grid[idx(x, z)];
  if (!cell || cell.team !== t) return false;
  const kind = cell.layers.pop();
  g.teams[t].gold += price(g, kind);
  cell.level--;
  cell.hp -= BUILD[kind].hp;
  cell.max -= BUILD[kind].hp;
  if (cell.level === 0) g.grid[idx(x, z)] = null;
  else cell.kind = cell.layers[cell.level - 1];
  g.gridVersion++;
  return true;
}

// Buy (or with amount -1 refund) attack troops and cannonballs while building.
export function stock(g, t, kind, amount) {
  if (g.phase !== 'build') return false;
  const team = g.teams[t];
  const cost = price(g, kind);
  const have = kind === 'ball' ? team.balls : team.reserve[kind];
  if (amount > 0 && team.gold < cost) return false;
  if (amount < 0 && have < 1) return false;
  team.gold -= cost * amount;
  if (kind === 'ball') team.balls += amount;
  else team.reserve[kind] += amount;
  return true;
}

/**
 * End the build phase. From now on `step` advances the game and the build functions refuse.
 * @param {Game} g
 */
export function startBattle(g) {
  g.phase = 'battle';
}

// Refund everything on one side.
export function clearSide(g, t) {
  if (g.phase !== 'build') return;
  for (let z = 0; z < ROWS; z++) for (let x = 0; x < COLS; x++) while (remove(g, t, x, z));
  for (const kind of Object.keys(UNITS)) while (stock(g, t, kind, -1));
  while (stock(g, t, 'ball', -1));
}

// A fortress as plain data, relative to the player's own side so either player can load it.
const mirror = (t, x) => (t === 0 ? x : COLS - 1 - x);

/**
 * Save one team's fortress as plain data (used for "My last fortress" and to send it online).
 * Columns are mirrored for team 1, so either team can load it on its own side with importSide.
 * @param {Game} g
 * @param {0|1} t Team.
 * @returns {{blocks: Array<[number, number, string[]]>, guards: Array<[number, number, string]>,
 *   reserve: {sword: number, archer: number, breaker: number}, balls: number}}
 *   `blocks` are [column, row, layers]; `guards` are [column, row, kind].
 */
export function exportSide(g, t) {
  const blocks = [];
  g.grid.forEach((c, i) => {
    if (c && c.team === t) blocks.push([mirror(t, i % COLS), Math.floor(i / COLS), [...c.layers]]);
  });
  const guards = g.units.filter((u) => u.team === t && u.guard).map((u) => [mirror(t, Math.floor(u.x)), Math.floor(u.z), u.kind]);
  const { reserve, balls } = g.teams[t];
  return { blocks, guards, reserve: { ...reserve }, balls };
}

// Goes through the normal rules, so edited or broken data cannot cheat.
export function importSide(g, t, data) {
  clearSide(g, t);
  const list = (v) => (Array.isArray(v) ? v.slice(0, 200) : []);
  const rows = (v) => list(v).filter(Array.isArray);
  const own = (table, key) => typeof key === 'string' && Object.hasOwn(table, key);
  for (const [x, z, layers] of rows(data?.blocks)) {
    if (!Number.isInteger(x) || !Number.isInteger(z)) continue;
    for (const kind of list(layers)) if (own(BUILD, kind)) place(g, t, kind, mirror(t, x), z);
  }
  for (const [x, z, kind] of rows(data?.guards)) {
    if (Number.isInteger(x) && Number.isInteger(z) && own(UNITS, kind)) place(g, t, kind, mirror(t, x), z);
  }
  for (const kind of Object.keys(UNITS)) {
    for (let i = 0; i < Math.min(data?.reserve?.[kind] | 0, MAX_UNITS); i++) stock(g, t, kind, 1);
  }
  for (let i = 0; i < Math.min(data?.balls | 0, 20); i++) stock(g, t, 'ball', 1);
}

/**
 * Whether the match has reached sudden death (SUDDEN_DEATH seconds of battle): income triples
 * and walls take double damage from soldiers.
 * @param {Game} g
 * @returns {boolean}
 */
export const suddenDeath = (g) => g.time >= SUDDEN_DEATH;
// Multiplier for the damage soldiers do to blocks.
const siegeBoost = (g) => (suddenDeath(g) ? 2 : 1);

// Soldiers standing on top of each other drift apart, but never into walls or keeps.
function separate(g) {
  const ground = g.units.filter((u) => u.y === 0);
  for (let i = 0; i < ground.length; i++) {
    for (let j = i + 1; j < ground.length; j++) {
      const a = ground[i];
      const b = ground[j];
      let dx = b.x - a.x;
      let dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d >= 0.36) continue;
      if (d < 0.001) { dx = 0; dz = 1; } else { dx /= d; dz /= d; }
      const push = (0.36 - d) * 0.15;
      nudge(g, a, -dx * push, -dz * push);
      nudge(g, b, dx * push, dz * push);
    }
  }
}

// Move a soldier by (dx, dz) cells, unless that would put it outside the field, on a block, in deep
// water or inside a keep: then it stays where it is.
function nudge(g, u, dx, dz) {
  const x = Math.floor(u.x + dx);
  const z = Math.floor(u.z + dz);
  if (x < 0 || z < 0 || x >= COLS || z >= ROWS || g.grid[idx(x, z)] || cellAt(g, x, z)?.kind === 'deep' || inKeep(0, x, z) || inKeep(1, x, z)) return;
  u.x += dx;
  u.z += dz;
}

// ---------- battle ----------

/**
 * Create a soldier with full hit points and add it to g.units.
 * @param {Game} g
 * @param {0|1} team
 * @param {string} kind A key of UNITS.
 * @param {number} x Position in cells along the field length.
 * @param {number} z Position in cells across the field.
 * @param {boolean} guard True for a defender placed while building; it remembers its spawn as `home`.
 * @returns {Unit}
 */
function spawn(g, team, kind, x, z, guard) {
  const u = { id: g.nextId++, team, kind, x, z, y: 0, hp: UNITS[kind].hp, cd: 0, guard, home: { x, z }, carrying: false };
  g.units.push(u);
  return u;
}

// How many soldiers team t has on the field, guards included (dead ones are removed at the end of
// every step).
const alive = (g, t) => g.units.filter((u) => u.team === t).length;

/**
 * Battle phase: send one attacker out of the keep. It uses a soldier bought in advance (the
 * reserve) if there is one, otherwise it is recruited on the spot for the current price.
 * @param {Game} g
 * @param {0|1} t Team.
 * @param {'sword'|'archer'|'breaker'} kind
 * @returns {boolean} False if it is not the battle phase, the team already has MAX_UNITS soldiers,
 *   or there is no reserve and not enough gold.
 */
export function deploy(g, t, kind) {
  if (g.phase !== 'battle' || alive(g, t) >= MAX_UNITS) return false;
  const team = g.teams[t];
  if (team.reserve[kind] > 0) team.reserve[kind]--;
  else if (team.gold >= price(g, kind)) team.gold -= price(g, kind);
  else return false;
  const x = t === 0 ? KEEP[0].x + 3.4 : KEEP[1].x - 0.4;
  const z = KEEP[t].z + 0.5 + (g.nextId % 3);
  spawn(g, t, kind, x, z, false);
  g.events.push({ type: 'deploy', team: t });
  return true;
}

/**
 * Where cannonballs leave team t's cannon (the roof of its keep).
 * @param {0|1} t
 * @returns {{x: number, y: number, z: number}} Position in cells; y is the height.
 */
export function cannonMuzzle(t) {
  return { x: KEEP[t].x + 1.5, y: 3.9, z: KEEP[t].z + 1.5 };
}

// yaw: angle in the x/z plane (0 = +x), pitch: upwards in radians
export function ballVelocity(yaw, pitch) {
  return {
    vx: Math.cos(pitch) * Math.cos(yaw) * BALL.speed,
    vy: Math.sin(pitch) * BALL.speed,
    vz: Math.cos(pitch) * Math.sin(yaw) * BALL.speed,
  };
}

/**
 * Fire team t's cannon. A cannonball from the stock is used first; without one the shot is paid
 * for with gold. Starts the reload time and adds the ball to g.projectiles.
 * @param {Game} g
 * @param {0|1} t Team.
 * @param {number} yaw Direction in the x/z plane in radians (0 = along +x).
 * @param {number} pitch Elevation in radians.
 * @returns {boolean} False if it is not the battle phase, the cannon is still reloading, or there
 *   is neither a ball in stock nor enough gold.
 */
export function fire(g, t, yaw, pitch) {
  const team = g.teams[t];
  if (g.phase !== 'battle' || team.reload > 0) return false;
  if (team.balls > 0) team.balls--;
  else if (team.gold >= price(g, 'ball')) team.gold -= price(g, 'ball');
  else return false;
  team.reload = BALL.reload;
  g.projectiles.push({ id: g.nextShot++, type: 'ball', team: t, ...cannonMuzzle(t), ...ballVelocity(yaw, pitch) });
  g.events.push({ type: 'fire', team: t });
  return true;
}

/**
 * Damage a stack of blocks. The stack's hit points are shared by its layers: whenever they fall to
 * the total of the layers below, the top layer breaks off (one 'break' event each). When no layer
 * is left, the cell becomes empty.
 * @param {Game} g
 * @param {number} i Cell index (see idx).
 * @param {number} amount Hit points of damage.
 */
function damageCell(g, i, amount) {
  const cell = g.grid[i];
  if (!cell) return;
  cell.hp -= amount;
  while (cell.level > 0) {
    const below = cell.layers.slice(0, -1).reduce((s, k) => s + BUILD[k].hp, 0);
    if (cell.hp > below) break;
    cell.layers.pop();
    cell.level--;
    cell.max = below;
    if (cell.level) cell.kind = cell.layers[cell.level - 1];
    g.gridVersion++;
    g.events.push({ type: 'break', x: (i % COLS) + 0.5, y: cell.level + 0.5, z: Math.floor(i / COLS) + 0.5, kind: cell.kind });
  }
  if (cell.level === 0) g.grid[i] = null;
}

/**
 * A cannonball lands. Pushes a 'boom' event, then within BALL.radius: blocks take damage that
 * fades with distance from the centre, a bridge hit near the ground that runs out of hit points
 * turns into a ford, and soldiers close to the same height lose BALL.unitDamage.
 * @param {Game} g
 * @param {Projectile} p The cannonball; its position is the centre of the blast.
 */
function explode(g, p) {
  g.events.push({ type: 'boom', x: p.x, y: p.y, z: p.z });
  const r = BALL.radius;
  for (let z = Math.floor(p.z - r); z <= Math.floor(p.z + r); z++) {
    for (let x = Math.floor(p.x - r); x <= Math.floor(p.x + r); x++) {
      if (x < 0 || z < 0 || x >= COLS || z >= ROWS) continue;
      const d = Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z);
      if (d >= r) continue;
      const hit = BALL.damage * (1 - d / (r * 1.3));
      if (g.grid[idx(x, z)]) damageCell(g, idx(x, z), hit);
      const t = g.terrain[idx(x, z)];
      if (t?.kind === 'bridge' && p.y < 1.2 && (t.hp -= hit) <= 0) {
        g.terrain[idx(x, z)] = { kind: 'ford' };
        g.terrainVersion++;
        g.events.push({ type: 'break', x: x + 0.5, y: 0.3, z: z + 0.5, kind: 'bridge' });
      }
    }
  }
  for (const u of g.units) {
    if (Math.hypot(u.x - p.x, u.z - p.z) < r && Math.abs(u.y - p.y) < 2) u.hp -= BALL.unitDamage;
  }
}

// Cheapest route to a goal. Enemy blocks are passable at a price (the time to break them);
// own blocks and own keep are gates. Returns the next cell to step into.
/**
 * Path finding (Dijkstra with a binary heap) over the four-neighbour grid. The cost of a cell is
 * the time to cross its ground; an enemy block adds the time it takes this soldier to break it.
 * Keeps and deep water cannot be entered. Own blocks cost nothing: soldiers walk through them.
 * @param {Game} g
 * @param {Unit} u
 * @param {{x: number, z: number}} goal Position in cells.
 * @returns {{x: number, z: number, i: number}|null} Centre and index of the next cell to step into,
 *   or null when the soldier already stands in the goal's cell.
 */
function nextStep(g, u, goal) {
  const start = idx(Math.floor(u.x), Math.floor(u.z));
  const end = idx(Math.floor(goal.x), Math.floor(goal.z));
  if (start === end) return null;
  const def = UNITS[u.kind];
  const dist = new Float64Array(COLS * ROWS).fill(Infinity);
  const prev = new Int16Array(COLS * ROWS).fill(-1);
  const heap = [[0, start]];
  dist[start] = 0;
  const push = (item) => {
    heap.push(item);
    for (let i = heap.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[i][0] <= heap[c][0]) break;
        [heap[i], heap[c]] = [heap[c], heap[i]];
        i = c;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, i] = pop();
    if (i === end) break;
    if (d > dist[i]) continue;
    const x = i % COLS;
    const z = (i - x) / COLS;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= COLS || nz >= ROWS) continue;
      if (inKeep(0, nx, nz) || inKeep(1, nx, nz)) continue; // keeps are solid
      const j = idx(nx, nz);
      const ground = g.terrain[j];
      if (ground?.kind === 'deep') continue; // only bridges and fords cross a river
      const cell = g.grid[j];
      const breakCost = cell && cell.team !== u.team ? (cell.hp / def.siege) * def.cooldown * def.speed : 0;
      const nd = d + 1 / (ground ? MOVE[ground.kind] ?? 1 : 1) + breakCost;
      if (nd < dist[j]) {
        dist[j] = nd;
        prev[j] = i;
        push([nd, j]);
      }
    }
  }
  let i = end;
  while (prev[i] !== start && prev[i] >= 0) i = prev[i];
  return { x: (i % COLS) + 0.5, z: Math.floor(i / COLS) + 0.5, i };
}

/**
 * The closest living enemy soldier within `range` cells. Swordsmen and breakers ignore enemies
 * standing at a different height (archers up on blocks); archers can shoot them.
 * @param {Game} g
 * @param {Unit} u The soldier looking for a target.
 * @param {number} range Cells.
 * @returns {Unit|null}
 */
function nearestEnemy(g, u, range) {
  let best = null;
  let bestD = range;
  for (const e of g.units) {
    if (e.team === u.team || e.hp <= 0) continue;
    // swordsmen and breakers cannot reach archers standing on blocks
    if (u.kind !== 'archer' && Math.abs(e.y - u.y) > 0.5) continue;
    const d = Math.hypot(e.x - u.x, e.z - u.z);
    if (d <= bestD) {
      best = e;
      bestD = d;
    }
  }
  return best;
}

/**
 * One attack against a soldier: starts the unit's cooldown and turns it towards the target.
 * An archer releases an arrow that hits when it arrives (see updateProjectiles); swordsmen and
 * breakers hurt the target immediately.
 * @param {Game} g
 * @param {Unit} u The attacker.
 * @param {Unit} target
 */
function attack(g, u, target) {
  const def = UNITS[u.kind];
  u.cd = def.cooldown;
  u.face = Math.atan2(target.x - u.x, target.z - u.z);
  if (u.kind === 'archer') {
    g.events.push({ type: 'arrow' });
    g.projectiles.push({ id: g.nextShot++, type: 'arrow', team: u.team, x: u.x, y: u.y + 0.8, z: u.z, target: target.id, damage: def.damage });
  } else {
    target.hp -= def.damage;
    g.events.push({ type: 'hit', x: target.x, y: target.y + 0.5, z: target.z });
  }
}

/**
 * Move a soldier one step towards `goal` along the cheapest route (see nextStep). If the next cell
 * holds an enemy block and the soldier is next to it, it attacks the block (when its cooldown
 * allows) instead of moving. Speed depends on the unit, the ground it stands on and whether it
 * carries the treasure (70%).
 * @param {Game} g
 * @param {Unit} u
 * @param {{x: number, z: number}} goal Position in cells.
 * @param {number} dt Seconds.
 */
function walk(g, u, goal, dt) {
  const step = nextStep(g, u, goal);
  const to = step || goal;
  const def = UNITS[u.kind];
  const cell = step && g.grid[step.i];
  if (cell && cell.team !== u.team && Math.hypot(to.x - u.x, to.z - u.z) <= 1.05) {
    if (u.cd <= 0) {
      u.cd = def.cooldown;
      u.face = Math.atan2(to.x - u.x, to.z - u.z);
      damageCell(g, step.i, def.siege * siegeBoost(g));
      g.events.push({ type: 'hit', x: to.x, y: 0.6, z: to.z });
    }
    return;
  }
  const dx = to.x - u.x;
  const dz = to.z - u.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.01) return;
  const move = Math.min(d, def.speed * (u.carrying ? 0.7 : 1) * moveFactor(g, u.x, u.z) * dt);
  u.x += (dx / d) * move;
  u.z += (dz / d) * move;
  u.face = Math.atan2(dx, dz);
}

// The nearest neutral mine that is not ours and not too far away.
function wantedMine(g, u) {
  let best = null;
  let bestD = 20;
  for (const n of g.nodes) {
    if (nodeOwner(n) === u.team) continue;
    const d = Math.hypot(n.x - u.x, n.z - u.z);
    if (d < bestD) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

// A mine is captured by whoever stands next to it alone; with soldiers of both sides nothing happens.
function updateMines(g, dt) {
  for (const n of g.nodes) {
    const near = [0, 0];
    for (const u of g.units) if (u.hp > 0 && Math.hypot(u.x - n.x, u.z - n.z) <= NODE_RADIUS) near[u.team]++;
    if (!near[0] === !near[1]) continue;
    const t = near[1] ? 1 : 0;
    const before = nodeOwner(n);
    n.p = Math.max(-1, Math.min(1, n.p + (t ? 1 : -1) * (NODE_RATE + NODE_RATE_MORE * Math.min(near[t], 3)) * dt));
    const after = nodeOwner(n);
    if (after !== before && after >= 0) g.events.push({ type: 'capture', team: after, x: n.x, y: 1, z: n.z });
  }
}

/**
 * What one soldier does in one step (this is the whole "AI" of the units; the computer opponent
 * in ai.js only decides what to build and when to send soldiers).
 *  - Guards fight enemies that come near and otherwise walk back home. Archers on blocks get
 *    extra reach from their height.
 *  - Attackers fight enemies near them (breakers skip this and keep walking). Archers first
 *    capture neutral mines they can reach. Everyone else walks to the enemy treasure.
 *  - A swordsman who reaches the treasure picks it up and carries it back to his own door;
 *    reaching it wins the match. Archers and breakers only escort.
 * @param {Game} g
 * @param {Unit} u
 * @param {number} dt Seconds.
 */
function think(g, u, dt) {
  const def = UNITS[u.kind];
  u.cd -= dt;

  if (u.guard) {
    const up = u.y > 0;
    const range = u.kind === 'archer' ? rangeOf(g, u) + u.y * 1.2 : 4.5;
    const enemy = nearestEnemy(g, u, range);
    if (enemy) {
      const d = Math.hypot(enemy.x - u.x, enemy.z - u.z);
      if (u.kind === 'archer' || d <= def.range) {
        if (u.cd <= 0) attack(g, u, enemy);
      } else walk(g, u, enemy, dt);
    } else if (!up && Math.hypot(u.home.x - u.x, u.home.z - u.z) > 0.1) {
      walk(g, u, u.home, dt);
    }
    return;
  }

  const prize = g.teams[1 - u.team].treasure;

  if (!u.carrying) {
    const reach = rangeOf(g, u);
    const enemy = nearestEnemy(g, u, u.kind === 'archer' ? reach : 1.6);
    if (enemy && u.kind !== 'breaker') {
      if (Math.hypot(enemy.x - u.x, enemy.z - u.z) <= reach) {
        if (u.cd <= 0) attack(g, u, enemy);
      } else walk(g, u, enemy, dt);
      return;
    }
    // Archers first take the neutral mines they pass, then escort the others.
    if (u.kind === 'archer') {
      const mine = wantedMine(g, u);
      if (mine) {
        if (Math.hypot(mine.x - u.x, mine.z - u.z) > NODE_RADIUS * 0.5) walk(g, u, mine, dt);
        return;
      }
    }
  }

  // Swordsmen steal and carry home; archers and breakers escort.
  const goal = u.carrying ? doorSpot(u.team) : prize;
  walk(g, u, goal, dt);

  if (u.kind !== 'sword') return;
  if (!u.carrying && prize.carrier === null && Math.hypot(prize.x - u.x, prize.z - u.z) < 0.8) {
    u.carrying = true;
    prize.carrier = u.id;
    g.events.push({ type: 'stolen', team: 1 - u.team });
  } else if (u.carrying && Math.hypot(doorSpot(u.team).x - u.x, doorSpot(u.team).z - u.z) < 0.6) {
    g.winner = u.team;
    g.phase = 'over';
  }
}

/**
 * Keep team t's treasure up to date. While a thief carries it, it moves with him. If he dies it
 * stays where it fell for 12 seconds, then goes back to the door by itself, or sooner when one of
 * team t's own soldiers touches it (a 'returned' event is pushed).
 * @param {Game} g
 * @param {0|1} t Team that owns the treasure.
 * @param {number} dt Seconds.
 */
function updateTreasure(g, t, dt) {
  const tr = g.teams[t].treasure;
  const home = doorSpot(t);
  if (tr.carrier !== null) {
    const c = g.units.find((u) => u.id === tr.carrier && u.hp > 0);
    if (c) {
      tr.x = c.x;
      tr.z = c.z;
      return;
    }
    tr.carrier = null;
    tr.dropped = 12; // seconds until it returns by itself
  }
  if (tr.dropped > 0) {
    tr.dropped -= dt;
    const rescuer = g.units.some((u) => u.team === t && Math.hypot(u.x - tr.x, u.z - tr.z) < 0.9);
    if (rescuer || tr.dropped <= 0) {
      tr.dropped = 0;
      Object.assign(tr, home);
      g.events.push({ type: 'returned', team: t });
    }
  }
}

/**
 * Move all shots. Arrows fly straight at their target at ARROW_SPEED and hit when they arrive (an
 * arrow whose target is gone just disappears). Cannonballs fall with gravity and explode on the
 * ground, on an enemy block they are below the top of, or on the enemy keep; balls that leave the
 * playing area are dropped.
 * @param {Game} g
 * @param {number} dt Seconds.
 */
function updateProjectiles(g, dt) {
  const keep = [];
  for (const p of g.projectiles) {
    if (p.type === 'arrow') {
      const target = g.units.find((u) => u.id === p.target);
      if (!target) continue;
      const dx = target.x - p.x;
      const dy = target.y + 0.6 - p.y;
      const dz = target.z - p.z;
      const d = Math.hypot(dx, dy, dz);
      const step = ARROW_SPEED * dt;
      p.dir = { x: dx, y: dy, z: dz };
      if (d <= step) target.hp -= p.damage;
      else {
        p.x += (dx / d) * step;
        p.y += (dy / d) * step;
        p.z += (dz / d) * step;
        keep.push(p);
      }
      continue;
    }
    p.vy -= BALL.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    const x = Math.floor(p.x);
    const z = Math.floor(p.z);
    const inside = x >= 0 && z >= 0 && x < COLS && z < ROWS;
    const cell = inside ? g.grid[idx(x, z)] : null;
    const enemyKeep = inside && inKeep(1 - p.team, x, z) && p.y <= 3;
    if (p.y <= 0 || (cell && cell.team !== p.team && p.y <= cell.level) || enemyKeep) explode(g, p);
    else if (p.y > -1 && p.x > -10 && p.x < COLS + 10) keep.push(p);
  }
  g.projectiles = keep;
}

/**
 * Gold per second for team t: a base amount, plus each of its own mine blocks, plus each neutral
 * mine it holds (doubled by the gold rush twist); tripled during sudden death.
 * @param {Game} g
 * @param {0|1} t Team.
 * @returns {number}
 */
export function income(g, t) {
  const mines = g.grid.filter((c) => c && c.team === t && c.kind === 'mine').length;
  const held = g.nodes.filter((n) => nodeOwner(n) === t).length;
  return (BASE_INCOME + mines * MINE_INCOME + held * NODE_INCOME * (g.twist === 'goldrush' ? 2 : 1)) * (suddenDeath(g) ? 3 : 1);
}

/**
 * Advance the battle by `dt` seconds. Does nothing outside the battle phase. Order of work:
 * clock and sudden death, the time limit (a draw), income and cannon reload, every soldier's
 * `think`, keeping soldiers apart, neutral mines, shots, removing the dead, the two treasures.
 * Call it with a fixed small step (main.js uses 1/30 s) so results do not depend on frame rate.
 * @param {Game} g
 * @param {number} dt Seconds.
 */
export function step(g, dt) {
  if (g.phase !== 'battle') return;
  const before = suddenDeath(g);
  g.time += dt;
  if (!before && suddenDeath(g)) g.events.push({ type: 'sudden' });
  if (g.time >= TIME_LIMIT) {
    g.phase = 'over';
    return; // winner stays null: a draw
  }
  for (let t = 0; t < 2; t++) {
    g.teams[t].gold += income(g, t) * dt;
    g.teams[t].reload = Math.max(0, g.teams[t].reload - dt);
  }
  for (const u of g.units) {
    if (u.hp > 0 && g.phase === 'battle') think(g, u, dt);
    // a guard whose block was destroyed falls to the new height
    if (u.y > 0) {
      const cell = g.grid[idx(Math.floor(u.x), Math.floor(u.z))];
      u.y = cell ? Math.min(u.y, cell.level) : 0;
    }
  }
  separate(g);
  updateMines(g, dt);
  updateProjectiles(g, dt);
  g.units = g.units.filter((u) => u.hp > 0);
  updateTreasure(g, 0, dt);
  updateTreasure(g, 1, dt);
}
