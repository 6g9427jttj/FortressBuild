import assert from 'node:assert/strict';
import * as sim from '../js/sim.js';
import { aiBuild, createAI, aimAt } from '../js/ai.js';
import { START_GOLD, KEEP, UNITS } from '../js/config.js';

const run = (g, seconds, each) => {
  for (let i = 0; i < seconds * 20 && g.phase === 'battle'; i++) {
    each?.(g, 0.05);
    sim.step(g, 0.05);
    g.events.length = 0;
  }
};

// build, stack and refund
let g = sim.createGame();
assert.ok(sim.place(g, 0, 'wood', 8, 4));
assert.ok(sim.place(g, 0, 'stone', 8, 4));
assert.ok(sim.place(g, 0, 'archer', 8, 4));
assert.equal(sim.place(g, 0, 'wood', 20, 4), false, 'cannot build outside own side');
assert.equal(sim.place(g, 0, 'wood', KEEP[0].x, KEEP[0].z), false, 'cannot build on keep');
sim.remove(g, 0, 8, 4);
sim.remove(g, 0, 8, 4);
sim.remove(g, 0, 8, 4);
assert.equal(g.teams[0].gold, START_GOLD);

// an unopposed swordsman steals the treasure and wins
g = sim.createGame();
sim.startBattle(g);
assert.ok(sim.deploy(g, 0, 'sword'));
run(g, 120);
assert.equal(g.winner, 0);

// a full wall has to be broken through
g = sim.createGame();
for (let z = 0; z < 13; z++) sim.place(g, 1, 'wood', 24, z);
sim.startBattle(g);
sim.deploy(g, 0, 'breaker');
run(g, 30);
assert.ok(g.grid.filter(Boolean).length < 13);

// a cannonball damages what it is aimed at
g = sim.createGame();
sim.place(g, 1, 'wood', 23, 6);
sim.startBattle(g);
const aim = aimAt(0, 23.5, 6.5);
assert.ok(sim.fire(g, 0, aim.yaw, aim.pitch));
run(g, 6);
assert.equal(g.grid[sim.idx(23, 6)], null);

// two computer players can play a whole match
g = sim.createGame();
aiBuild(g, 0, () => 0.3);
aiBuild(g, 1, () => 0.7);
assert.ok(g.teams.every((t) => t.gold >= 0));
console.log('gold left after AI build', g.teams.map((t) => t.gold));
sim.startBattle(g);
const bots = [createAI(0), createAI(1)];
run(g, 600, (game, dt) => bots.forEach((b) => b(game, dt)));
console.log(`AI match: winner=${g.winner} after ${g.time.toFixed(0)}s, units alive ${g.units.length}`);
console.log('all tests passed');

// keeps are solid: nobody ever walks into one, and the treasure can still be won
g = sim.createGame();
sim.startBattle(g);
sim.deploy(g, 0, 'sword');
sim.deploy(g, 1, 'archer');
run(g, 120, (game) => {
  for (const u of game.units) {
    for (const t of [0, 1]) assert.ok(!sim.inKeep(t, Math.floor(u.x), Math.floor(u.z)), 'unit inside a keep');
  }
});
assert.equal(g.winner, 0);
console.log('keep collision test passed');

// a saved fortress can be reloaded, also on the other side, at the same price
g = sim.createGame();
aiBuild(g, 0, () => 0.3);
const saved = JSON.parse(JSON.stringify(sim.exportSide(g, 0)));
const spent = START_GOLD - g.teams[0].gold;
sim.importSide(g, 1, saved);
assert.equal(START_GOLD - g.teams[1].gold, spent);
const sorted = (d) => ({ ...d, blocks: [...d.blocks].sort((a, b) => a[1] - b[1] || a[0] - b[0]) });
assert.deepEqual(sorted(sim.exportSide(g, 1)), sorted(saved));
sim.clearSide(g, 1);
assert.equal(g.teams[1].gold, START_GOLD);
// edited save data cannot break the rules
sim.importSide(g, 1, { blocks: [[999, 1, ['wood']], [1, 1, ['toString']], 'x'.split('')], guards: [[1, 1, 'constructor']], reserve: { sword: 1e9 }, balls: -5 });
assert.ok(g.teams[1].gold >= 0);

// every difficulty can finish building and fight; count how matches end
for (const level of ['easy', 'normal', 'hard']) {
  const results = [];
  for (const seed of [0.15, 0.4, 0.65, 0.9]) {
    g = sim.createGame();
    aiBuild(g, 0, () => seed);
    aiBuild(g, 1, () => 1 - seed);
    sim.startBattle(g);
    let n = seed * 1000;
    const random = () => (n = (n * 16807 + 11) % 233280) / 233280;
    const pair = [createAI(0, random, level), createAI(1, random, level)];
    run(g, 600, (game, dt) => pair.forEach((b) => b(game, dt)));
    assert.equal(g.phase, 'over');
    for (const u of g.units) assert.ok(Number.isFinite(u.x) && Number.isFinite(u.z));
    results.push(g.winner === null ? 'draw' : `team ${g.winner} at ${g.time.toFixed(0)}s`);
  }
  console.log(level, results.join(', '));
}
console.log('save/load and difficulty tests passed');
