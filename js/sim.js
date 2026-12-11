// Pure game rules: no DOM, no 3D, so it can be tested in Node.
import { COLS, ROWS, ZONE, START_GOLD, BASE_INCOME, MINE_INCOME, MAX_LEVEL, MAX_UNITS, TIME_LIMIT, SUDDEN_DEATH, BUILD, UNITS, BALL, KEEP } from './config.js?v=7';

export const idx = (x, z) => z * COLS + x;

export function createGame() {
  return {
    teams: [0, 1].map((t) => ({
      gold: START_GOLD,
      balls: 0,
      reserve: { sword: 0, archer: 0, breaker: 0 },
      reload: 0,
      treasure: { ...doorSpot(t), carrier: null, dropped: 0 },
    })),
    grid: new Array(COLS * ROWS).fill(null),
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
}

export const inKeep = (t, x, z) => x >= KEEP[t].x && x < KEEP[t].x + 3 && z >= KEEP[t].z && z < KEEP[t].z + 3;

export function inZone(t, x, z) {
  if (x < 0 || z < 0 || x >= COLS || z >= ROWS) return false;
  return t === 0 ? x < ZONE : x >= COLS - ZONE;
}

// The cell in front of the keep door: the treasure stands here.
export const doorCell = (t) => ({ x: t === 0 ? KEEP[0].x + 3 : KEEP[1].x - 1, z: KEEP[t].z + 1 });
export const doorSpot = (t) => ({ x: doorCell(t).x + 0.5, z: doorCell(t).z + 0.5 });

export const canBuildAt = (t, x, z) =>
  inZone(t, x, z) && !inKeep(t, x, z) && !(x === doorCell(t).x && z === doorCell(t).z);

// ---------- build phase ----------

export function place(g, t, kind, x, z) {
  if (g.phase !== 'build' || !canBuildAt(t, x, z)) return false;
  const team = g.teams[t];
  const cell = g.grid[idx(x, z)];
  const guard = g.units.find((u) => u.team === t && u.guard && Math.floor(u.x) === x && Math.floor(u.z) === z);

  if (BUILD[kind]) {
    const def = BUILD[kind];
    if (team.gold < def.cost) return false;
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
    team.gold -= def.cost;
    if (guard) guard.y = g.grid[idx(x, z)].level;
    g.gridVersion++;
    return true;
  }

  // guards: 'sword' or 'archer' standing on the ground or (archers) on blocks
  if (kind !== 'sword' && kind !== 'archer') return false;
  if (guard || team.gold < UNITS[kind].cost) return false;
  if (cell && (kind !== 'archer' || cell.kind === 'mine')) return false;
  if (g.units.filter((u) => u.team === t).length >= MAX_UNITS) return false;
  team.gold -= UNITS[kind].cost;
  const u = spawn(g, t, kind, x + 0.5, z + 0.5, true);
  u.y = cell ? cell.level : 0;
  return true;
}

export function remove(g, t, x, z) {
  if (g.phase !== 'build' || !inZone(t, x, z)) return false;
  const gi = g.units.findIndex((u) => u.team === t && u.guard && Math.floor(u.x) === x && Math.floor(u.z) === z);
  if (gi >= 0) {
    g.teams[t].gold += UNITS[g.units[gi].kind].cost;
    g.units.splice(gi, 1);
    return true;
  }
  const cell = g.grid[idx(x, z)];
  if (!cell || cell.team !== t) return false;
  const kind = cell.layers.pop();
  g.teams[t].gold += BUILD[kind].cost;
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
  const cost = kind === 'ball' ? BALL.cost : UNITS[kind].cost;
  const have = kind === 'ball' ? team.balls : team.reserve[kind];
  if (amount > 0 && team.gold < cost) return false;
  if (amount < 0 && have < 1) return false;
  team.gold -= cost * amount;
  if (kind === 'ball') team.balls += amount;
  else team.reserve[kind] += amount;
  return true;
}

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

export const suddenDeath = (g) => g.time >= SUDDEN_DEATH;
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

function nudge(g, u, dx, dz) {
  const x = Math.floor(u.x + dx);
  const z = Math.floor(u.z + dz);
  if (x < 0 || z < 0 || x >= COLS || z >= ROWS || g.grid[idx(x, z)] || inKeep(0, x, z) || inKeep(1, x, z)) return;
  u.x += dx;
  u.z += dz;
}

// ---------- battle ----------

function spawn(g, team, kind, x, z, guard) {
  const u = { id: g.nextId++, team, kind, x, z, y: 0, hp: UNITS[kind].hp, cd: 0, guard, home: { x, z }, carrying: false };
  g.units.push(u);
  return u;
}

const alive = (g, t) => g.units.filter((u) => u.team === t).length;

// Send one attacker: uses the reserve first, otherwise recruits it with gold.
export function deploy(g, t, kind) {
  if (g.phase !== 'battle' || alive(g, t) >= MAX_UNITS) return false;
  const team = g.teams[t];
  if (team.reserve[kind] > 0) team.reserve[kind]--;
  else if (team.gold >= UNITS[kind].cost) team.gold -= UNITS[kind].cost;
  else return false;
  const x = t === 0 ? KEEP[0].x + 3.4 : KEEP[1].x - 0.4;
  const z = KEEP[t].z + 0.5 + (g.nextId % 3);
  spawn(g, t, kind, x, z, false);
  g.events.push({ type: 'deploy', team: t });
  return true;
}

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

export function fire(g, t, yaw, pitch) {
  const team = g.teams[t];
  if (g.phase !== 'battle' || team.reload > 0) return false;
  if (team.balls > 0) team.balls--;
  else if (team.gold >= BALL.cost) team.gold -= BALL.cost;
  else return false;
  team.reload = BALL.reload;
  g.projectiles.push({ id: g.nextShot++, type: 'ball', team: t, ...cannonMuzzle(t), ...ballVelocity(yaw, pitch) });
  g.events.push({ type: 'fire', team: t });
  return true;
}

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

function explode(g, p) {
  g.events.push({ type: 'boom', x: p.x, y: p.y, z: p.z });
  const r = BALL.radius;
  for (let z = Math.floor(p.z - r); z <= Math.floor(p.z + r); z++) {
    for (let x = Math.floor(p.x - r); x <= Math.floor(p.x + r); x++) {
      if (x < 0 || z < 0 || x >= COLS || z >= ROWS || !g.grid[idx(x, z)]) continue;
      const d = Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z);
      if (d < r) damageCell(g, idx(x, z), BALL.damage * (1 - d / (r * 1.3)));
    }
  }
  for (const u of g.units) {
    if (Math.hypot(u.x - p.x, u.z - p.z) < r && Math.abs(u.y - p.y) < 2) u.hp -= BALL.unitDamage;
  }
}

// Cheapest route to a goal. Enemy blocks are passable at a price (the time to break them);
// own blocks and own keep are gates. Returns the next cell to step into.
export function nextStep(g, u, goal) {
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
      const cell = g.grid[j];
      const breakCost = cell && cell.team !== u.team ? (cell.hp / def.siege) * def.cooldown * def.speed : 0;
      const nd = d + 1 + breakCost;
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
  const move = Math.min(d, def.speed * (u.carrying ? 0.7 : 1) * dt);
  u.x += (dx / d) * move;
  u.z += (dz / d) * move;
  u.face = Math.atan2(dx, dz);
}

function think(g, u, dt) {
  const def = UNITS[u.kind];
  u.cd -= dt;

  if (u.guard) {
    const up = u.y > 0;
    const range = u.kind === 'archer' ? def.range + u.y * 1.2 : 4.5;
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
    const enemy = nearestEnemy(g, u, u.kind === 'archer' ? def.range : 1.6);
    if (enemy && u.kind !== 'breaker') {
      if (Math.hypot(enemy.x - u.x, enemy.z - u.z) <= def.range) {
        if (u.cd <= 0) attack(g, u, enemy);
      } else walk(g, u, enemy, dt);
      return;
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
      const step = 11 * dt;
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

export function income(g, t) {
  const mines = g.grid.filter((c) => c && c.team === t && c.kind === 'mine').length;
  return (BASE_INCOME + mines * MINE_INCOME) * (suddenDeath(g) ? 3 : 1);
}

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
  updateProjectiles(g, dt);
  g.units = g.units.filter((u) => u.hp > 0);
  updateTreasure(g, 0, dt);
  updateTreasure(g, 1, dt);
}
