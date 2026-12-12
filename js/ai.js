// Computer opponent. It plays by the same rules and the same gold as a human.
import { KEEP, UNITS, BALL, COLS } from './config.js?v=8';
import { place, stock, deploy, fire, cannonMuzzle, idx } from './sim.js?v=8';

export function aiBuild(g, t, random = Math.random) {
  const k = KEEP[t];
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

export const LEVELS = {
  easy: { first: 22, wave: 17, size: 3, shot: 45, spread: 3.5, bonus: 0 },
  normal: { first: 14, wave: 11, size: 4, shot: 20, spread: 2, bonus: 0 },
  hard: { first: 10, wave: 9, size: 5, shot: 14, spread: 1, bonus: 150 },
};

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
export function aimAt(t, x, z) {
  const m = cannonMuzzle(t);
  const d = Math.hypot(x - m.x, z - m.z);
  const v2 = BALL.speed ** 2;
  const gv = BALL.gravity;
  const root = v2 * v2 - gv * (gv * d * d - 2 * m.y * v2);
  const pitch = root < 0 ? Math.PI / 4 : Math.atan((v2 - Math.sqrt(root)) / (gv * d));
  return { yaw: Math.atan2(z - m.z, x - m.x), pitch };
}
