// All balancing numbers live here.
export const COLS = 34;            // field length (x)
export const ROWS = 13;            // field width (z)
export const ZONE = 12;            // build depth of each side
export const START_GOLD = 600;
export const BASE_INCOME = 2;      // gold per second in battle
export const MINE_INCOME = 4;
export const MAX_LEVEL = 3;        // blocks that can be stacked
export const MAX_UNITS = 40;       // per team

export const BUILD = {
  wood:  { name: 'Wood block',  cost: 8,   hp: 110 },
  stone: { name: 'Stone block', cost: 20,  hp: 300 },
  mine:  { name: 'Gold mine',   cost: 120, hp: 220 },
};

export const UNITS = {
  sword:   { name: 'Swordsman', cost: 30, hp: 100, speed: 1.7, damage: 18, siege: 9,  range: 0.9, cooldown: 0.8 },
  archer:  { name: 'Archer',    cost: 40, hp: 55,  speed: 1.5, damage: 13, siege: 2,  range: 4.5, cooldown: 1.3 },
  breaker: { name: 'Breaker',   cost: 55, hp: 150, speed: 1.1, damage: 8,  siege: 60, range: 0.9, cooldown: 1.2 },
};

export const BALL = { cost: 90, damage: 340, unitDamage: 140, radius: 1.6, speed: 17, gravity: 9, reload: 2.5 };

// Home building (3x3) per team. Team 0 is on the left, team 1 on the right.
export const KEEP = [ { x: 1, z: 5 }, { x: COLS - 4, z: 5 } ];
export const TIME_LIMIT = 480;      // seconds, then the match is a draw
export const SUDDEN_DEATH = 300;    // then income triples and walls fall twice as fast

// ---------- the battlefield: generated again every round ----------
export const LAYOUTS = ['River crossing', 'Highlands', 'Dark forest'];
// Speed on each kind of ground (deep water cannot be entered at all).
export const MOVE = { forest: 0.55, hill: 0.7, ford: 0.5, bridge: 1 };
export const HILL_RANGE = 1.5;     // extra archer range on a hill
export const BRIDGE_HP = 220;      // a destroyed bridge becomes a slow ford
// Neutral mines in the middle: stand next to one to capture it.
export const NODE_RADIUS = 1.8;
export const NODE_INCOME = 3;      // gold per second for each one you hold
export const NODE_RATE = 0.08;     // capture progress per second, plus NODE_RATE_MORE for each soldier (up to 3)
export const NODE_RATE_MORE = 0.04;

// One twist is drawn for every round, so both players know it while building.
export const BOUNTY = 200;        // twist: extra starting gold
export const TIMBER_PRICE = 0.5;  // twist: wood price factor
export const MASON_PRICE = 0.6;   // twist: stone price factor
export const FOG_RANGE = 0.6;     // twist: archer range factor
export const MARCH_SPEED = 1.25;  // twist: unit speed factor
export const ARROW_SPEED = 11;    // cells per second
export const AIM = { yaw: 0.6, pitchMin: -0.15, pitchMax: 0.9 }; // cannon aim limits
const pct = (f) => Math.round(Math.abs(1 - f) * 100);
export const TWISTS = [
  { id: 'bounty', name: 'Royal bounty', text: `Both sides start with ${BOUNTY} extra gold.` },
  { id: 'timber', name: 'Timber sale', text: `Wood blocks cost ${pct(TIMBER_PRICE) === 50 ? 'half' : pct(TIMBER_PRICE) + '% less'}.` },
  { id: 'masons', name: "Masons' guild", text: `Stone blocks are ${pct(MASON_PRICE)}% cheaper.` },
  { id: 'goldrush', name: 'Gold rush', text: 'Neutral mines pay double.' },
  { id: 'fog', name: 'Thick fog', text: `Archers see only ${Math.round(FOG_RANGE * 100)}% as far.` },
  { id: 'march', name: 'Forced march', text: `Everyone moves ${pct(MARCH_SPEED)}% faster.` },
];
