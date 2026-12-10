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
