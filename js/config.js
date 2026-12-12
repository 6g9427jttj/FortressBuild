/**
 * @file config.js - every balancing number and data table of FortressBuild, in one place.
 *
 * What it does: exports plain constants (field size, prices, hit points, speeds, timings, round twists).
 * What it does NOT do: it contains no logic beyond building the TWISTS description texts, and it has no
 * state, no DOM and no imports, so any module (and Node tests) can load it.
 *
 * Imported by: sim.js (rules), ai.js (computer opponent), protocol.js (aim limits, block and unit tables),
 * render.js and scenery.js (field geometry), online.js and main.js (UI numbers and shot physics).
 *
 * Units used throughout: lengths and positions in grid cells, times in seconds, speeds in cells per second,
 * gold in coins (income adds fractions). The grid is COLS x ROWS cells: x runs along the field length,
 * z across its width.
 * Team 0 (Blue) owns the left side (small x), team 1 (Red) the right side (large x). See sim.js for the
 * typedefs that describe the game state.
 * Importers load this file with a "?v=10" cache-busting suffix; keep the suffix identical everywhere.
 */
// All balancing numbers live here.
// ---------- field size ----------
/** @type {number} Number of cells along the field length (x axis, 0 to COLS-1). */
export const COLS = 34;            // field length (x)
/** @type {number} Number of cells across the field width (z axis, 0 to ROWS-1). */
export const ROWS = 13;            // field width (z)
/** @type {number} Columns each player may build in: team 0 x < ZONE, team 1 x >= COLS - ZONE. */
export const ZONE = 12;            // build depth of each side
// ---------- economy and limits ----------
/** @type {number} Gold each team starts the round with (a twist may add more). */
export const START_GOLD = 600;
/** @type {number} Gold per second every team earns during the battle, before mines. */
export const BASE_INCOME = 2;      // gold per second in battle
/** @type {number} Extra gold per second for each Gold mine block a team owns. */
export const MINE_INCOME = 4;
/** @type {number} Most block layers that can be stacked on one cell. */
export const MAX_LEVEL = 3;        // blocks that can be stacked
/** @type {number} Most soldiers (guards and attackers together) one team may have alive. */
export const MAX_UNITS = 40;       // per team

/**
 * Block types a player can place. Each layer of a stack adds its own hp.
 * @type {Record<'wood'|'stone'|'mine', {name: string, cost: number, hp: number}>}
 * cost is in gold per layer (see price() in sim.js for twist discounts), hp is hit points per layer.
 */
export const BUILD = {
  wood:  { name: 'Wood block',  cost: 8,   hp: 110 },
  stone: { name: 'Stone block', cost: 20,  hp: 300 },
  mine:  { name: 'Gold mine',   cost: 120, hp: 220 },
};

/**
 * Soldier types. speed is cells/s, damage is per hit against soldiers, siege is damage per hit against
 * blocks, range is the attack distance in cells, cooldown is seconds between attacks.
 * Swordsmen and archers can also be placed as guards in the build phase; breakers only attack.
 * @type {Record<'sword'|'archer'|'breaker', {name: string, cost: number, hp: number, speed: number,
 *   damage: number, siege: number, range: number, cooldown: number}>}
 */
export const UNITS = {
  sword:   { name: 'Swordsman', cost: 30, hp: 100, speed: 1.7, damage: 18, siege: 9,  range: 0.9, cooldown: 0.8 },
  archer:  { name: 'Archer',    cost: 40, hp: 55,  speed: 1.5, damage: 13, siege: 2,  range: 4.5, cooldown: 1.3 },
  breaker: { name: 'Breaker',   cost: 55, hp: 150, speed: 1.1, damage: 8,  siege: 60, range: 0.9, cooldown: 1.2 },
};

/**
 * The cannon. cost: gold per ball bought during the battle; damage: damage to blocks at the blast centre
 * (falls off with distance); unitDamage: flat damage to each soldier inside radius; radius: blast radius in
 * cells; speed: muzzle speed in cells/s; gravity: cells/s^2; reload: seconds between shots.
 */
export const BALL = { cost: 90, damage: 340, unitDamage: 140, radius: 1.6, speed: 17, gravity: 9, reload: 2.5 };

// ---------- keeps and match length ----------
/** Top-left cell {x, z} of each team's 3x3 keep, indexed by team (blocks cannot be built inside a keep). */
// Home building (3x3) per team. Team 0 is on the left, team 1 on the right.
export const KEEP = [ { x: 1, z: 5 }, { x: COLS - 4, z: 5 } ];
/** @type {number} Match length in seconds of battle time; when reached the match is a draw. */
export const TIME_LIMIT = 480;      // seconds, then the match is a draw
/** @type {number} Battle time (s) when sudden death begins; see suddenDeath() in sim.js. */
export const SUDDEN_DEATH = 300;    // then income triples and walls fall twice as fast

// ---------- the battlefield: generated again every round ----------
/** Battlefield names; the index into this array is g.layout in sim.js (0 river, 1 highlands, 2 forest). */
export const LAYOUTS = ['River crossing', 'Highlands', 'Dark forest'];
// Speed on each kind of ground (deep water cannot be entered at all).
/**
 * Speed multiplier per ground kind (1 = normal ground). 'deep' water is left out on purpose: impassable.
 * @type {Record<string, number>}
 */
export const MOVE = { forest: 0.55, hill: 0.7, ford: 0.5, bridge: 1 };
/** @type {number} Cells added to an archer's range while it stands on a hill cell. */
export const HILL_RANGE = 1.5;     // extra archer range on a hill
/** @type {number} Hit points of one bridge cell. */
export const BRIDGE_HP = 220;      // a destroyed bridge becomes a slow ford
// Neutral mines in the middle: stand next to one to capture it.
/** @type {number} Distance in cells within which a soldier counts as "next to" a neutral mine. */
export const NODE_RADIUS = 1.8;
/** @type {number} Gold per second for each neutral mine a team holds (doubled by the Gold rush twist). */
export const NODE_INCOME = 3;      // gold per second for each one you hold
/**
 * @type {number} Capture progress per second on the -1..1 scale of a mine's p (see updateMines in sim.js).
 * Progress for the lone side is NODE_RATE + NODE_RATE_MORE * min(soldiers nearby, 3).
 */
export const NODE_RATE = 0.08;     // capture progress per second, plus NODE_RATE_MORE for each soldier (up to 3)
/** @type {number} Extra capture progress per second per nearby soldier of the capturing side (max 3). */
export const NODE_RATE_MORE = 0.04;

// One twist is drawn for every round, so both players know it while building.
// ---------- round twists: BOUNTY to MARCH_SPEED are the numbers behind the twist ids in TWISTS ----------
/** @type {number} Royal bounty twist: gold added to each team at the start. */
export const BOUNTY = 200;        // twist: extra starting gold
/** @type {number} Timber sale twist: multiplier on the wood block price. */
export const TIMBER_PRICE = 0.5;  // twist: wood price factor
/** @type {number} Masons' guild twist: multiplier on the stone block price. */
export const MASON_PRICE = 0.6;   // twist: stone price factor
/** @type {number} Thick fog twist: multiplier on archer range. */
export const FOG_RANGE = 0.6;     // twist: archer range factor
/** @type {number} Forced march twist: multiplier on every soldier's speed. */
export const MARCH_SPEED = 1.25;  // twist: unit speed factor
/** @type {number} Flight speed of arrows in cells per second (not affected by twists). */
export const ARROW_SPEED = 11;    // cells per second
/**
 * Cannon aim limits in radians: yaw is the largest turn to either side of straight ahead; pitch runs from
 * pitchMin (slightly down) to pitchMax (upwards). protocol.js uses these to clamp commands from the guest.
 */
export const AIM = { yaw: 0.6, pitchMin: -0.15, pitchMax: 0.9 }; // cannon aim limits
/** Percent by which a factor differs from 1, for the twist texts: 0.6 gives 40, 1.25 gives 25. */
const pct = (f) => Math.round(Math.abs(1 - f) * 100);
/**
 * One twist is drawn per round (generate() in sim.js). id is stored in g.twist and tested by sim.js rules;
 * name and text are shown to the players while they build.
 * @type {{id: 'bounty'|'timber'|'masons'|'goldrush'|'fog'|'march', name: string, text: string}[]}
 */
export const TWISTS = [
  { id: 'bounty', name: 'Royal bounty', text: `Both sides start with ${BOUNTY} extra gold.` },
  { id: 'timber', name: 'Timber sale', text: `Wood blocks cost ${pct(TIMBER_PRICE) === 50 ? 'half' : pct(TIMBER_PRICE) + '% less'}.` },
  { id: 'masons', name: "Masons' guild", text: `Stone blocks are ${pct(MASON_PRICE)}% cheaper.` },
  { id: 'goldrush', name: 'Gold rush', text: 'Neutral mines pay double.' },
  { id: 'fog', name: 'Thick fog', text: `Archers see only ${Math.round(FOG_RANGE * 100)}% as far.` },
  { id: 'march', name: 'Forced march', text: `Everyone moves ${pct(MARCH_SPEED)}% faster.` },
];
