import assert from 'node:assert/strict';
import * as sim from '../js/sim.js?v=10';
import { aiBuild, createAI } from '../js/ai.js?v=10';
import { PROTOCOL, makeCode, readCode, makeSeed, readSeed, parseCommand, encodeState, encodeGrid, applyState } from '../js/protocol.js?v=10';

// game codes
const code = makeCode();
assert.equal(readCode(code), code);
assert.equal(readCode(` ${code.slice(0, 3).toLowerCase()}-${code.slice(3)} `), code);
assert.equal(readCode(`https://example.com/game/?join=${code}`), code);
for (const bad of ['', null, 'ABC', 'ABCDEFG', 'ABC10O', '<img>x']) assert.equal(readCode(bad), null);

// the round's seed: only whole numbers that fit in 32 bits are accepted
assert.equal(PROTOCOL, 2);
assert.ok(readSeed(makeSeed()) !== null);
for (const bad of [-1, 1.5, 2 ** 32, '5', NaN, null, undefined, {}]) assert.equal(readSeed(bad), null);
assert.equal(readSeed(0), 0);

// only well-formed commands get through, aimed within the cannon's limits
assert.deepEqual(parseCommand({ type: 'deploy', kind: 'sword', team: 0 }), { type: 'deploy', kind: 'sword' });
assert.equal(parseCommand({ type: 'deploy', kind: 'dragon' }), null);
assert.equal(parseCommand({ type: 'fire', yaw: NaN, pitch: 0 }), null);
assert.equal(parseCommand({ type: 'fire', yaw: 0, pitch: 9 }).yaw, Math.PI - 0.6);
assert.equal(parseCommand(null), null);

// the guest's copy matches the host's game in the middle of a battle, on every kind of field:
// the guest builds the field from the seed alone and then follows what the host sends
let checks = 0;
const layoutsSeen = new Set();
for (const seed of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
  const host = sim.createGame(seed);
  layoutsSeen.add(host.layout);
  aiBuild(host, 0, () => 0.3);
  aiBuild(host, 1, () => 0.7);
  sim.startBattle(host);
  const bots = [createAI(0, () => 0.4), createAI(1, () => 0.6)];
  const guest = sim.createGame(seed);
  assert.deepEqual(guest.terrain, host.terrain);
  assert.equal(guest.twist, host.twist);
  for (let i = 0; i < 20 * 150 && host.phase === 'battle'; i++) {
    bots.forEach((b) => b(host, 0.05));
    sim.step(host, 0.05);
    if (i % 40) {
      host.events.length = 0;
      continue;
    }
    const msg = JSON.parse(JSON.stringify({ ...encodeState(host), grid: encodeGrid(host), events: host.events }));
    applyState(guest, msg);
    const plain = (x) => JSON.parse(JSON.stringify({ ...encodeState(x), grid: encodeGrid(x) })); // JSON turns -0 into 0
    assert.deepEqual(plain(guest), plain(host));
    assert.equal(sim.income(guest, 0), sim.income(host, 0));
    assert.equal(sim.income(guest, 1), sim.income(host, 1));
    host.events.length = 0;
    checks++;
  }
}
assert.equal(layoutsSeen.size, 3);
assert.ok(checks > 200);

// a destroyed bridge reaches the guest
{
  const seed = [...Array(200).keys()].find((k) => sim.createGame(k).layout === 0);
  const host = sim.createGame(seed);
  const guest = sim.createGame(seed);
  const v = guest.terrainVersion;
  host.terrain[host.bridges[0]] = { kind: 'ford' };
  applyState(guest, JSON.parse(JSON.stringify(encodeState(host))));
  assert.equal(guest.terrain[guest.bridges[0]].kind, 'ford');
  assert.equal(guest.terrain[guest.bridges[1]].kind, 'bridge');
  assert.ok(guest.terrainVersion > v);
}

// a state message full of rubbish does not break the guest or get text into the page
const stranger = sim.createGame(3);
applyState(stranger, { teams: [['<b>']], units: [[1, 0, 9], 'x'], shots: [null], grid: [[-1, 0, 'w', 1], [5, 0, '?', 1], 7], events: [{ type: 'constructor' }], nodes: ['x', 5, null], bridges: [-1, 'y'] });
assert.ok(stranger.nodes.every((m) => m.p >= -1 && m.p <= 1));
assert.equal(stranger.teams[0].gold, 0);
assert.equal(stranger.units.length + stranger.projectiles.length + stranger.events.length, 0);

// neither does a bad fortress on the host
const g = sim.createGame();
for (const bad of [null, 5, { blocks: [7, null, 'x'], guards: [3], reserve: null }]) sim.importSide(g, 1, bad);

console.log('protocol tests passed');
