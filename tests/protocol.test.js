import assert from 'node:assert/strict';
import * as sim from '../js/sim.js?v=7';
import { aiBuild, createAI } from '../js/ai.js?v=7';
import { makeCode, readCode, parseCommand, encodeState, encodeGrid, applyState } from '../js/protocol.js?v=7';

// game codes
const code = makeCode();
assert.equal(readCode(code), code);
assert.equal(readCode(` ${code.slice(0, 3).toLowerCase()}-${code.slice(3)} `), code);
assert.equal(readCode(`https://example.com/game/?join=${code}`), code);
for (const bad of ['', null, 'ABC', 'ABCDEFG', 'ABC10O', '<img>x']) assert.equal(readCode(bad), null);

// only well-formed commands get through, aimed within the cannon's limits
assert.deepEqual(parseCommand({ type: 'deploy', kind: 'sword', team: 0 }), { type: 'deploy', kind: 'sword' });
assert.equal(parseCommand({ type: 'deploy', kind: 'dragon' }), null);
assert.equal(parseCommand({ type: 'fire', yaw: NaN, pitch: 0 }), null);
assert.equal(parseCommand({ type: 'fire', yaw: 0, pitch: 9 }).yaw, Math.PI - 0.6);
assert.equal(parseCommand(null), null);

// the guest's copy matches the host's game in the middle of a battle
const host = sim.createGame();
aiBuild(host, 0, () => 0.3);
aiBuild(host, 1, () => 0.7);
sim.startBattle(host);
const bots = [createAI(0, () => 0.4), createAI(1, () => 0.6)];
const guest = sim.createGame();
let checks = 0;
for (let i = 0; i < 20 * 120 && host.phase === 'battle'; i++) {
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
  host.events.length = 0;
  checks++;
}
assert.ok(checks > 20);

// a state message full of rubbish does not break the guest or get text into the page
applyState(guest, { teams: [['<b>']], units: [[1, 0, 9], 'x'], shots: [null], grid: [[-1, 0, 'w', 1], [5, 0, '?', 1], 7], events: [{ type: 'constructor' }] });
assert.equal(guest.teams[0].gold, 0);
assert.equal(guest.units.length + guest.projectiles.length + guest.events.length, 0);

// neither does a bad fortress on the host
const g = sim.createGame();
for (const bad of [null, 5, { blocks: [7, null, 'x'], guards: [3], reserve: null }]) sim.importSide(g, 1, bad);

console.log('protocol tests passed');
