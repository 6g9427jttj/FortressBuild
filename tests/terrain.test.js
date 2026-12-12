import assert from 'node:assert/strict';
import * as sim from '../js/sim.js';
import { aiBuild, createAI, aimAt } from '../js/ai.js';
import { COLS, ROWS, LAYOUTS, TWISTS, START_GOLD, BOUNTY, NODE_INCOME, BASE_INCOME, BRIDGE_HP } from '../js/config.js';

const seedFor = (pred) => {
  for (let s = 0; s < 1000; s++) if (pred(sim.createGame(s))) return s;
  throw new Error('no seed found');
};
const run = (g, seconds, each) => {
  for (let i = 0; i < seconds * 20 && g.phase === 'battle'; i++) {
    each?.(g, 0.05);
    sim.step(g, 0.05);
    g.events.length = 0;
  }
};

// the same number always gives the same field and twist; without one the field is flat
const a = sim.createGame(1234);
const b = sim.createGame(1234);
assert.deepEqual(a.terrain, b.terrain);
assert.deepEqual(a.nodes, b.nodes);
assert.equal(a.twist, b.twist);
assert.ok(sim.createGame().terrain.every((c) => c === null) && sim.createGame().nodes.length === 0 && sim.createGame().twist === null);

// 400 fields: fair, connected, and every layout and twist turns up
const layouts = new Set();
const twists = new Set();
const door = [sim.doorCell(0), sim.doorCell(1)];
for (let seed = 0; seed < 400; seed++) {
  const g = sim.createGame(seed);
  layouts.add(g.layout);
  twists.add(g.twist);
  assert.ok(g.nodes.length >= 2 && g.nodes.length <= 3);
  for (let z = 0; z < ROWS; z++) {
    for (let x = 0; x < COLS; x++) {
      const t = g.terrain[sim.idx(x, z)];
      const m = g.terrain[sim.idx(COLS - 1 - x, z)];
      assert.equal(t?.kind ?? null, m?.kind ?? null, `seed ${seed}: field is not mirrored at ${x},${z}`);
      if (t) assert.ok(x >= 12 && x < COLS - 12, 'terrain only in the middle');
    }
  }
  for (const n of g.nodes) {
    const twin = g.nodes.find((o) => Math.abs(o.x - (COLS - n.x)) < 1e-9 && o.z === n.z);
    assert.ok(twin, `seed ${seed}: a mine without a mirror image`);
    assert.notEqual(g.terrain[sim.idx(Math.floor(n.x), Math.floor(n.z))]?.kind, 'deep');
  }
  // walking from one door to the other without crossing deep water must be possible,
  // and every mine must be reachable too
  const seen = new Set([sim.idx(door[0].x, door[0].z)]);
  const queue = [door[0]];
  while (queue.length) {
    const { x, z } = queue.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= COLS || nz >= ROWS || sim.inKeep(0, nx, nz) || sim.inKeep(1, nx, nz)) continue;
      if (g.terrain[sim.idx(nx, nz)]?.kind === 'deep' || seen.has(sim.idx(nx, nz))) continue;
      seen.add(sim.idx(nx, nz));
      queue.push({ x: nx, z: nz });
    }
  }
  assert.ok(seen.has(sim.idx(door[1].x, door[1].z)), `seed ${seed}: the two sides are cut off`);
  for (const n of g.nodes) assert.ok(seen.has(sim.idx(Math.floor(n.x), Math.floor(n.z))), `seed ${seed}: unreachable mine`);
}
assert.equal(layouts.size, LAYOUTS.length);
assert.equal(twists.size, TWISTS.length);
console.log('field generation tests passed');

// twists change prices and the start gold, and refunds match what was paid
const timber = sim.createGame(seedFor((g) => g.twist === 'timber'));
assert.equal(sim.price(timber, 'wood'), 4);
assert.ok(sim.place(timber, 0, 'wood', 8, 4));
assert.equal(timber.teams[0].gold, START_GOLD - 4);
sim.remove(timber, 0, 8, 4);
assert.equal(timber.teams[0].gold, START_GOLD);
const masons = sim.createGame(seedFor((g) => g.twist === 'masons'));
assert.equal(sim.price(masons, 'stone'), 12);
assert.equal(sim.price(masons, 'wood'), 8);
const bounty = sim.createGame(seedFor((g) => g.twist === 'bounty'));
assert.equal(bounty.teams[1].gold, START_GOLD + BOUNTY);
sim.clearSide(bounty, 1);
assert.equal(bounty.teams[1].gold, START_GOLD + BOUNTY);

// slow ground, fast march
const forestSeed = seedFor((g) => g.terrain.some((c) => c?.kind === 'forest') && g.twist !== 'march');
const forest = sim.createGame(forestSeed);
const fi = forest.terrain.findIndex((c) => c?.kind === 'forest');
assert.ok(sim.moveFactor(forest, (fi % COLS) + 0.5, Math.floor(fi / COLS) + 0.5) < 1);
assert.equal(sim.moveFactor(forest, 2.5, 2.5), 1);
const march = sim.createGame(seedFor((g) => g.twist === 'march'));
assert.equal(sim.moveFactor(march, 2.5, 2.5), 1.25);

// capturing a neutral mine: alone it works, with an enemy next to it nothing happens
let g = sim.createGame(seedFor((x) => x.twist !== 'goldrush' && x.twist !== 'bounty'));
sim.startBattle(g);
const mine = g.nodes[0];
const guard = (team, dx = 0) => {
  const u = sim.deploy(g, team, 'sword') && g.units.at(-1);
  Object.assign(u, { x: mine.x + dx, z: mine.z, guard: true, home: { x: mine.x + dx, z: mine.z } });
  return u;
};
const before = sim.income(g, 0);
guard(0);
run(g, 4);
assert.ok(g.nodes[0].p < 0 && sim.nodeOwner(g.nodes[0]) === -1, 'capture takes time');
run(g, 12);
assert.equal(sim.nodeOwner(g.nodes[0]), 0);
assert.equal(sim.income(g, 0), before + NODE_INCOME);
// a lone enemy starts taking it back; a pair of rivals stops all progress
const p0 = g.nodes[0].p;
const enemy = guard(1, 0.5);
enemy.hp = 1e9;
g.units[0].hp = 1e9;
run(g, 3);
assert.ok(Math.abs(g.nodes[0].p - p0) < 1e-9 || g.units.length < 2, 'contested mines do not move');
console.log('mine capture tests passed');

// archers go for the mines on their own
g = sim.createGame(seedFor((x) => x.layout === 1));
sim.startBattle(g);
sim.deploy(g, 0, 'archer');
run(g, 40);
assert.ok(g.nodes.some((n) => sim.nodeOwner(n) === 0), 'an archer takes a mine');

// a cannonball can destroy a bridge, which then becomes a slow ford
g = sim.createGame(seedFor((x) => x.layout === 0));
sim.startBattle(g);
const bz = Math.floor(g.bridges[0] / COLS);
assert.equal(g.terrain[g.bridges[0]].hp, BRIDGE_HP);
const version = g.terrainVersion;
for (let shot = 0; shot < 4 && g.terrain[g.bridges[0]].kind === 'bridge'; shot++) {
  const aim = aimAt(0, 16.9, bz + 0.5);
  g.teams[0].reload = 0;
  sim.fire(g, 0, aim.yaw, aim.pitch);
  run(g, 4);
}
assert.equal(g.terrain[g.bridges[0]].kind, 'ford');
assert.ok(g.terrainVersion > version);
const ford = g.terrain[g.bridges[0]];
assert.ok(sim.moveFactor(g, 16.5, bz + 0.5) < 1 && ford.hp === undefined);
console.log('bridge test passed');

// a lone swordsman crosses every kind of field and steals the treasure
for (const layout of [0, 1, 2]) {
  g = sim.createGame(seedFor((x) => x.layout === layout));
  sim.startBattle(g);
  sim.deploy(g, 0, 'sword');
  run(g, 200);
  assert.equal(g.winner, 0, `layout ${layout}: the thief never made it`);
}

// whole matches on many fields: nobody enters deep water, nothing breaks, count how they end
const ends = { win0: 0, win1: 0, draw: 0 };
const byLayout = [0, 0, 0];
let capturesSeen = 0;
for (let seed = 0; seed < 60; seed++) {
  g = sim.createGame(seed);
  aiBuild(g, 0, () => 0.3 + (seed % 7) / 20);
  aiBuild(g, 1, () => 0.7 - (seed % 5) / 20);
  sim.startBattle(g);
  let n = seed * 977 + 1;
  const random = () => (n = (n * 16807 + 11) % 233280) / 233280;
  const bots = [createAI(0, random, 'normal'), createAI(1, random, 'normal')];
  const owners = g.nodes.map(() => -1);
  run(g, 600, (game, dt) => {
    bots.forEach((bot) => bot(game, dt));
    for (const u of game.units) {
      assert.notEqual(game.terrain[sim.idx(Math.floor(u.x), Math.floor(u.z))]?.kind, 'deep', `seed ${seed}: soldier in deep water`);
      assert.ok(Number.isFinite(u.x) && Number.isFinite(u.z));
    }
    game.nodes.forEach((m, i) => {
      const owner = sim.nodeOwner(m);
      if (owner !== owners[i] && owner >= 0) capturesSeen++;
      owners[i] = owner;
    });
  });
  assert.equal(g.phase, 'over');
  ends[g.winner === null ? 'draw' : `win${g.winner}`]++;
  if (g.winner !== null) byLayout[g.layout]++;
}
console.log('60 AI matches:', JSON.stringify(ends), 'decided per layout', byLayout, 'captures', capturesSeen);
console.log('terrain tests passed');
