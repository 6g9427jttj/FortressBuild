/**
 * @file ai.js - the computer opponent.
 *
 * What it does: aiBuild spends the AI's gold on a fixed fortress during the build phase, and createAI
 * returns an update function that sends waves of soldiers and fires the cannon during the battle. aimAt is the
 * ballistic aiming helper it uses.
 * What it does NOT do: no DOM, no drawing and no timers of its own. It acts only through the public rules
 * in sim.js (place, stock, deploy, fire), so it pays the same prices and obeys the same limits as a human
 * (the one exception is LEVELS.hard.bonus, extra starting gold that main.js adds to the AI team).
 * All randomness comes from the `random` argument (default Math.random), so tests can fix it.
 *
 * Imported by: main.js (createAI, aiBuild, LEVELS). The AI plays whichever team index t it is given.
 * Coordinates and units are those of sim.js: cells, seconds, radians for angles.
 */
// Computer opponent. It plays by the same rules and the same gold as a human.
import { KEEP, UNITS, BALL, COLS } from './config.js?v=10';
import { place, stock, deploy, fire, cannonMuzzle, idx } from './sim.js?v=10';

/**
 * Build phase: places a mine, a front wall across the keep's entrance (wood with a 3-cell stone section
 * at a random place), wood backing walls, two stone-and-archer posts at the wall ends and two swordsman guards,
 * then buys reserve troops (3 swordsmen, 1 breaker, 1 archer). Positions are mirrored for team 1.
 * The return values of place/stock are ignored: if gold runs out, the remaining items are
 * simply skipped. Mutates g.
 * @param {Game} g Game in the build phase.
 * @param {number} t The AI's team index (0 or 1).
 * @param {() => number} [random] Source of numbers in [0, 1).
 * @returns {void}
 */
export function aiBuild(g, t, random = Math.random) {
  const k = KEEP[t];
  // front: column of the front wall (one empty cell lies between it and the keep).
  // dir: +1 for team 0, -1 for team 1, i.e. the direction towards the enemy.
  const front = t === 1 ? k.x - 2 : k.x + 4;
  const dir = t === 1 ? -1 : 1;
  place(g, t, 'mine', t === 1 ? COLS - 2 : 1, random() < 0.5 ? 1 : 11);
  // front wall, with a randomly placed stone section
  const stoneAt = 3 + Math.floor(random() * 4);
  for (let z = 3; z <= 9; z++) place(g, t, Math.abs(z - stoneAt) <= 1 ? 'stone' : 'wood', front, z);
  for (const x of [front - dir, front - 2 * dir, front - 3 * dir]) {
    place(g, t, 'wood', x, 3);
    place(g, t, 'wood', x, 9);
  }
  for (const z of [3, 9]) {
    place(g, t, 'stone', front, z);
    place(g, t, 'archer', front, z);
  }
  place(g, t, 'sword', front - dir, 5);
  place(g, t, 'sword', front - dir, 7);
  stock(g, t, 'sword', 1);
  stock(g, t, 'sword', 1);
  stock(g, t, 'sword', 1);
  stock(g, t, 'breaker', 1);
  stock(g, t, 'archer', 1);
}

/**
 * Difficulty settings, looked up by key in createAI.
 *   first:  seconds until the first attack wave
 *   wave:   seconds between waves (plus a random 0 to 5)
 *   size:   most soldiers sent per wave
 *   shot:   seconds between cannon shots (plus a random 0 to 15; the first shot waits an extra 15)
 *   spread: aiming error in cells (each target coordinate is off by up to half of this either way)
 *   bonus:  extra starting gold for the AI team (applied by main.js, not in this file)
 * @type {Record<'easy'|'normal'|'hard', {first: number, wave: number, size: number, shot: number,
 *   spread: number, bonus: number}>}
 */
export const LEVELS = {
  easy: { first: 22, wave: 17, size: 3, shot: 45, spread: 3.5, bonus: 0 },
  normal: { first: 14, wave: 11, size: 4, shot: 20, spread: 2, bonus: 0 },
  hard: { first: 10, wave: 9, size: 5, shot: 14, spread: 1, bonus: 150 },
};

/**
 * Creates the battle-time controller for one AI team. The returned function keeps its own countdowns, so
 * make one controller per match. Call it once per simulation step, before step() in sim.js.
 * Each wave tries to deploy up to `size` soldiers in a fixed order (breaker, sword, sword, archer, sword),
 * using reserve troops first and gold otherwise; deploy() refuses by itself when the team cannot pay. The cannon
 * fires only if the team owns a ball or has more than two balls' worth of gold, so troops stay affordable.
 * @param {number} t The AI's team index (0 or 1).
 * @param {() => number} [random] Source of numbers in [0, 1).
 * @param {'easy'|'normal'|'hard'} [level] Key of LEVELS; unknown names fall back to 'normal'.
 * @returns {(g: Game, dt: number) => void} update(g, dt): does nothing outside the battle phase; dt is in
 *   seconds. Mutates g through deploy and fire.
 */
export function createAI(t, random = Math.random, level = 'normal') {
  const skill = LEVELS[level] || LEVELS.normal;
  let wave = skill.first;
  let shot = skill.shot + 15;
  return function update(g, dt) {
    if (g.phase !== 'battle') return;
    const team = g.teams[t];
    wave -= dt;
    shot -= dt;
    if (wave <= 0) {
      wave = skill.wave + random() * 5;
      const order = ['breaker', 'sword', 'sword', 'archer', 'sword'];
      let sent = 0;
      for (const kind of order) {
        if (sent < skill.size && (team.reserve[kind] > 0 || team.gold >= UNITS[kind].cost) && deploy(g, t, kind)) sent++;
      }
    }
    if (shot <= 0 && (team.balls > 0 || team.gold > BALL.cost * 2)) {
      shot = skill.shot + random() * 15;
      const target = pickTarget(g, 1 - t, random);
      const aim = aimAt(t, target.x + (random() - 0.5) * skill.spread, target.z + (random() - 0.5) * skill.spread);
      fire(g, t, aim.yaw, aim.pitch);
    }
  };
}

/**
 * Chooses what the cannon shoots at: a uniformly random cell that holds a block of the enemy team, or the
 * middle of the enemy keep if the enemy has no blocks left.
 * @param {Game} g
 * @param {number} enemy Team index of the side to shoot at.
 * @param {() => number} random Source of numbers in [0, 1).
 * @returns {{x: number, z: number, i?: number}} Target point in cells (centre of the chosen cell).
 */
function pickTarget(g, enemy, random) {
  const cells = [];
  g.grid.forEach((c, i) => {
    if (c && c.team === enemy) cells.push(i);
  });
  if (!cells.length) return { x: KEEP[enemy].x + 1.5, z: KEEP[enemy].z + 1.5 };
  const i = cells[Math.floor(random() * cells.length)];
  return { x: (i % COLS) + 0.5, z: Math.floor(i / COLS) + 0.5, i: idx(i % COLS, Math.floor(i / COLS)) };
}

// Low-arc firing solution for a target on the ground.
/**
 * Aim for the cannon of team t so that a ball lands on the ground at (x, z). It solves the usual projectile
 * equation for the flat (low) arc, using BALL.speed, BALL.gravity and the muzzle height from cannonMuzzle.
 * If the target is out of reach the pitch falls back to 45 degrees (the ball then falls short).
 * @param {number} t Team index whose cannon fires.
 * @param {number} x Target x in cells.
 * @param {number} z Target z in cells.
 * @returns {{yaw: number, pitch: number}} Radians, in the convention of ballVelocity in sim.js
 *   (yaw 0 = towards +x, pitch upwards). Not limited by AIM; only network commands are clamped.
 */
export function aimAt(t, x, z) {
  const m = cannonMuzzle(t);
  const d = Math.hypot(x - m.x, z - m.z);
  const v2 = BALL.speed ** 2;
  const gv = BALL.gravity;
  const root = v2 * v2 - gv * (gv * d * d - 2 * m.y * v2);
  const pitch = root < 0 ? Math.PI / 4 : Math.atan((v2 - Math.sqrt(root)) / (gv * d));
  return { yaw: Math.atan2(z - m.z, x - m.x), pitch };
}
