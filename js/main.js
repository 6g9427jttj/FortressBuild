// Screens, input and the game loop.
import * as sim from './sim.js?v=6';
import { createAI, aiBuild, LEVELS } from './ai.js?v=6';
import * as audio from './audio.js?v=6';
import { createRenderer } from './render.js?v=6';
import { BUILD, UNITS, BALL, TIME_LIMIT, SUDDEN_DEATH } from './config.js?v=6';

const $ = (id) => document.getElementById(id);
const NAMES = ['Blue', 'Red'];

let view3d;
try {
  view3d = createRenderer($('view'));
} catch (err) {
  $('text').textContent = 'This browser could not start 3D graphics (WebGL).';
  $('choices').hidden = true;
  throw err;
}

let game = sim.createGame();
let mode = null; // 'ai' or 'two'
let builder = 0;
let tool = 'wood';
let ai = null;
let aim = null;
let paused = true;

// Small conveniences remembered in this browser only.
const store = {
  get(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  },
};
let level = ['easy', 'normal', 'hard'].includes(store.get('fb-level')) ? store.get('fb-level') : 'normal';
window.addEventListener('pointerdown', audio.unlock, true);
window.addEventListener('keydown', audio.unlock, true);
view3d.view('field');

// ---------- helpers ----------

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2200);
}

function button(label, sub, onClick) {
  const b = document.createElement('button');
  b.innerHTML = sub ? `${label}<small>${sub}</small>` : label;
  b.addEventListener('click', onClick);
  return b;
}

function overlay(title, text, choices) {
  $('levels').hidden = true;
  paused = true;
  held.clear();
  $('qr').hidden = true;
  $('title').textContent = title;
  $('text').textContent = text;
  $('choices').replaceChildren(...choices);
  $('overlay').hidden = false;
}

const closeOverlay = () => {
  $('overlay').hidden = true;
  paused = false;
};

function deny(message) {
  toast(message);
  audio.play('deny');
}

// ---------- build phase ----------

const TOOLS = [
  ['wood', 'Wood', BUILD.wood.cost],
  ['stone', 'Stone', BUILD.stone.cost],
  ['mine', 'Gold mine', BUILD.mine.cost],
  ['sword', 'Sword guard', UNITS.sword.cost],
  ['archer', 'Archer guard', UNITS.archer.cost],
  ['remove', 'Remove', null],
];

const toolButtons = TOOLS.map(([id, label, cost]) => {
  const b = button(label, cost ? `${cost} g` : 'refund', () => (tool = id));
  b.dataset.tool = id;
  return b;
});
$('tools').replaceChildren(...toolButtons);

const stockLabels = {};
$('shop').replaceChildren(
  ...[
    ['sword', 'Attackers: swords', UNITS.sword.cost],
    ['archer', 'bows', UNITS.archer.cost],
    ['breaker', 'breakers', UNITS.breaker.cost],
    ['ball', 'cannonballs', BALL.cost],
  ].map(([kind, label, cost]) => {
    const box = document.createElement('div');
    box.className = 'stock';
    const span = document.createElement('span');
    stockLabels[kind] = { span, label: label.replace('Attackers: ', ''), cost };
    const change = (n) => {
      if (sim.stock(game, builder, kind, n)) audio.play('place');
      else if (n > 0) deny('Not enough gold');
    };
    box.append(button('−', '', () => change(-1)), span, button('+', '', () => change(1)));
    return box;
  }),
);

$('auto').addEventListener('click', () => {
  sim.clearSide(game, builder);
  aiBuild(game, builder);
  audio.play('place');
  toast('Fortress built. Change anything you like.');
});
$('load').addEventListener('click', () => {
  const saved = store.get('fb-fortress');
  if (!saved) return;
  sim.importSide(game, builder, saved);
  audio.play('place');
});
$('clear').addEventListener('click', () => sim.clearSide(game, builder));

function startBuild(t) {
  builder = t;
  tool = 'wood';
  view3d.view(t);
  $('build').hidden = false;
  $('load').disabled = !store.get('fb-fortress');
  closeOverlay();
  toast(`${NAMES[t]}: build your defence and buy your attack army`);
}

$('ready').addEventListener('click', () => {
  store.set('fb-fortress', sim.exportSide(game, builder));
  if (mode === 'two' && builder === 0) {
    $('build').hidden = true;
    builder = 1;
    view3d.view(1);
    overlay('Pass the device', 'Blue is done. Red, it is your turn to build. No peeking, Blue!', [button('Red is ready', '', () => startBuild(1))]);
    return;
  }
  $('build').hidden = true;
  if (mode === 'ai') {
    game.teams[1].gold += LEVELS[level].bonus;
    aiBuild(game, 1);
    ai = createAI(1, Math.random, level);
  }
  overlay('Battle!', 'Send soldiers to break in. A swordsman must carry the enemy treasure home to win.', [
    button('Fight', '', () => {
      sim.startBattle(game);
      view3d.view('field');
      makeBattleBar();
      closeOverlay();
    }),
  ]);
});

// ---------- battle ----------

// Keyboard: one row of four keys per player (sword, archer, breaker, cannon).
const DEPLOY_KEYS = [
  ['KeyA', 'KeyS', 'KeyD', 'KeyF'],
  ['KeyH', 'KeyJ', 'KeyK', 'KeyL'],
];
// While in the cannon, the owner's keys aim instead.
const AIM_KEYS = [
  { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS', fire: ['KeyF', 'Space'], leave: ['KeyQ'], hint: 'A/D turn · W/S up and down · F fire · Q leave' },
  { left: 'KeyH', right: 'KeyL', up: 'KeyK', down: 'KeyJ', fire: ['Enter'], leave: ['Backspace'], hint: 'H/L turn · K/J up and down · Enter fire · Backspace leave' },
];
const KINDS = ['sword', 'archer', 'breaker'];
const keyName = (code) => code.replace('Key', '');
const hasKeyboard = window.matchMedia('(any-pointer: fine)').matches;
const held = new Set();

function send(t, kind) {
  if (!sim.deploy(game, t, kind)) deny(`${NAMES[t]}: not enough gold, or army is full`);
}

let battleButtons = [];
function makeBattleBar() {
  battleButtons = [];
  const rows = (mode === 'two' ? [0, 1] : [0]).map((t) => {
    const row = document.createElement('div');
    row.className = `row team${t}`;
    const title = document.createElement('b');
    row.append(title);
    for (const kind of ['sword', 'archer', 'breaker']) {
      const b = button('', '', () => send(t, kind));
      battleButtons.push({ b, t, kind, title });
      row.append(b);
    }
    const c = button('', '', () => enterCannon(t));
    battleButtons.push({ b: c, t, kind: 'ball', title });
    row.append(c);
    return row;
  });
  $('battle').replaceChildren(...rows);
  $('battle').hidden = false;
}

function refreshBattleBar() {
  for (const { b, t, kind, title } of battleButtons) {
    const team = game.teams[t];
    const ball = kind === 'ball';
    const have = ball ? team.balls : team.reserve[kind];
    const cost = ball ? BALL.cost : UNITS[kind].cost;
    const key = hasKeyboard ? `<kbd>${keyName(DEPLOY_KEYS[t][ball ? 3 : KINDS.indexOf(kind)])}</kbd>` : '';
    const label = (ball ? 'Cannon' : `Send ${UNITS[kind].name.toLowerCase()}`) + key;
    const html = `${label}<small>${have ? `${have} ready` : `${cost} g`}</small>`;
    if (b.innerHTML !== html) b.innerHTML = html;
    b.classList.toggle('active', have > 0);
    b.style.opacity = have || team.gold >= cost ? 1 : 0.45;
    title.textContent = `${NAMES[t]}: ${Math.floor(team.gold)} gold (+${sim.income(game, t)}/s)`;
  }
}

// ---------- cannon (first person) ----------

function enterCannon(t) {
  aim = { team: t, yaw: t === 0 ? 0 : Math.PI, pitch: 0.35 };
  $('cannon').hidden = false;
  $('aimhint').textContent = hasKeyboard ? `Drag or: ${AIM_KEYS[t].hint}` : 'Drag to aim';
  $('battle').hidden = true;
  $('top').hidden = false;
}

function leaveCannon() {
  aim = null;
  $('cannon').hidden = true;
  $('battle').hidden = game.phase !== 'battle';
}

function turnCannon(dyaw, dpitch) {
  const base = aim.team === 0 ? 0 : Math.PI;
  aim.yaw = base + Math.max(-0.6, Math.min(0.6, aim.yaw - base + dyaw));
  aim.pitch = Math.max(-0.15, Math.min(0.9, aim.pitch + dpitch));
}

function shoot() {
  if (!aim) return;
  if (!sim.fire(game, aim.team, aim.yaw, aim.pitch)) deny(game.teams[aim.team].reload > 0 ? 'Reloading…' : 'No cannonball and not enough gold');
}

$('leave').addEventListener('click', leaveCannon);
$('shoot').addEventListener('click', shoot);

// ---------- pointer and keyboard ----------

const canvas = $('view');
const pointers = new Map();
let travelled = 0;

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  if (!pointers.size) travelled = 0;
  else travelled = 99; // a second finger is never a tap
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x;
  const dy = e.clientY - p.y;
  travelled += Math.abs(dx) + Math.abs(dy);
  const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)?.[1];
  if (aim) turnCannon(dx * 0.003, -dy * 0.003);
  else if (other) {
    const before = Math.hypot(p.x - other.x, p.y - other.y);
    const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (after > 0) view3d.zoom(before / after);
    view3d.pan(dx / 2, dy / 2);
  } else if (p.button === 2 || e.shiftKey) view3d.pan(dx, dy);
  else if (travelled > 8) view3d.rotate(dx, dy);
  p.x = e.clientX;
  p.y = e.clientY;
});
function canPlace(cell) {
  const team = game.teams[builder];
  const c = game.grid[sim.idx(cell.x, cell.z)];
  const guard = game.units.some((u) => u.team === builder && Math.floor(u.x) === cell.x && Math.floor(u.z) === cell.z);
  if (tool === 'remove') return guard || c?.team === builder;
  if (!sim.canBuildAt(builder, cell.x, cell.z) || team.gold < (BUILD[tool] || UNITS[tool]).cost) return false;
  if (tool === 'sword') return !c && !guard;
  if (tool === 'archer') return !guard && c?.kind !== 'mine';
  if (tool === 'mine') return !c && !guard;
  return !c || (c.kind !== 'mine' && c.level < 3);
}
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const cell = !paused && game.phase === 'build' && !e.buttons ? view3d.pick(e.clientX, e.clientY) : null;
  const inside = cell && sim.inZone(builder, cell.x, cell.z);
  view3d.hover(game, inside ? cell : null, inside && canPlace(cell));
});
canvas.addEventListener('pointerleave', () => view3d.hover(game, null));

const release = (e) => {
  const p = pointers.get(e.pointerId);
  pointers.delete(e.pointerId);
  if (!p || e.type !== 'pointerup' || p.button !== 0 || travelled > 8 || paused || game.phase !== 'build') return;
  const cell = view3d.pick(e.clientX, e.clientY);
  if (!cell) return;
  const ok = tool === 'remove' ? sim.remove(game, builder, cell.x, cell.z) : sim.place(game, builder, tool, cell.x, cell.z);
  if (ok) audio.play('place');
  if (e.pointerType === 'mouse') view3d.hover(game, sim.inZone(builder, cell.x, cell.z) ? cell : null, sim.inZone(builder, cell.x, cell.z) && canPlace(cell));
  if (!ok && tool !== 'remove') {
    const cost = (BUILD[tool] || UNITS[tool]).cost;
    deny(!sim.canBuildAt(builder, cell.x, cell.z) ? 'Build on your own coloured ground' : game.teams[builder].gold < cost ? 'Not enough gold' : "That can't go there");
  }
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!aim) view3d.zoom(e.deltaY > 0 ? 1.1 : 0.9);
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (paused || e.ctrlKey || e.metaKey || e.altKey) return;
  if (game.phase === 'build') {
    const n = Number(e.key);
    if (n >= 1 && n <= TOOLS.length) tool = TOOLS[n - 1][0];
    return;
  }
  if (game.phase !== 'battle') return;
  const code = e.code;
  if (aim) {
    const keys = AIM_KEYS[aim.team];
    const arrow = code.startsWith('Arrow');
    if (arrow || [keys.left, keys.right, keys.up, keys.down].includes(code)) {
      held.add(code);
      return e.preventDefault();
    }
    if (keys.fire.includes(code) || code === 'Space') {
      if (!e.repeat) shoot();
      return e.preventDefault();
    }
    if (keys.leave.includes(code) || code === 'Escape') {
      leaveCannon();
      return e.preventDefault();
    }
  }
  const players = mode === 'two' ? [0, 1] : [0];
  for (const t of players) {
    const i = DEPLOY_KEYS[t].indexOf(code);
    if (i < 0 || (aim && aim.team === t)) continue;
    e.preventDefault();
    if (e.repeat) return;
    if (i < 3) send(t, KINDS[i]);
    else if (aim) toast('The other cannon is in use');
    else enterCannon(t);
  }
});
window.addEventListener('keyup', (e) => held.delete(e.code));
window.addEventListener('blur', () => held.clear());

function aimWithKeys(dt) {
  if (!aim) return held.clear();
  const k = AIM_KEYS[aim.team];
  const axis = (minus, plus) =>
    (held.has(k[plus]) || held.has(`Arrow${plus[0].toUpperCase()}${plus.slice(1)}`) ? 1 : 0) -
    (held.has(k[minus]) || held.has(`Arrow${minus[0].toUpperCase()}${minus.slice(1)}`) ? 1 : 0);
  turnCannon(axis('left', 'right') * 0.6 * dt, axis('down', 'up') * 0.4 * dt);
}

for (const b of document.querySelectorAll('[data-view]')) {
  b.addEventListener('click', () => {
    if (aim) leaveCannon();
    const v = b.dataset.view;
    if (game.phase === 'build' && v !== 'field' && Number(v) !== builder) return toast('The enemy base is secret until the battle');
    view3d.view(v === 'field' ? v : Number(v));
  });
}

// ---------- match flow ----------

function newGame(chosen) {
  mode = chosen;
  game = sim.createGame();
  ai = null;
  view3d.reset();
  $('top').hidden = false;
  $('battle').hidden = true;
  leaveCannon();
  startBuild(0);
}

// The in-game menu pauses the match; Continue returns to exactly where it was.
function menu() {
  overlay('Paused', 'Continue your match, or start a new one.', [
    button('Continue', '', closeOverlay),
    button('New game vs computer', '', () => newGame('ai')),
    button('New 2 player game', '', () => newGame('two')),
  ]);
  $('choices').firstChild.className = 'primary';
}
$('quit').addEventListener('click', menu);
function showLevel() {
  for (const b of document.querySelectorAll('[data-level]')) b.classList.toggle('active', b.dataset.level === level);
}
for (const b of document.querySelectorAll('[data-level]')) {
  b.addEventListener('click', () => {
    level = b.dataset.level;
    store.set('fb-level', level);
    showLevel();
  });
}
showLevel();
const soundLabel = () => {
  $('sound').textContent = audio.isMuted() ? '🔇' : '🔊';
  $('sound').setAttribute('aria-label', audio.isMuted() ? 'Sound is off' : 'Sound is on');
};
$('sound').addEventListener('click', () => {
  audio.toggleMute();
  soundLabel();
});
soundLabel();
$('share').addEventListener('click', () => {
  $('qr').hidden = !$('qr').hidden;
  $('share').setAttribute('aria-expanded', String(!$('qr').hidden));
  if (!$('qr').hidden) $('qr').scrollIntoView({ block: 'nearest' });
});
for (const b of document.querySelectorAll('#choices [data-mode]')) b.addEventListener('click', () => newGame(b.dataset.mode));

function finish() {
  leaveCannon();
  $('battle').hidden = true;
  const w = game.winner;
  const title = w === null ? 'Draw' : mode === 'ai' ? (w === 0 ? 'Victory!' : 'Defeat') : `${NAMES[w]} wins!`;
  audio.play(mode === 'ai' && w === 1 ? 'lose' : 'win');
  const took = `${Math.floor(game.time / 60)}:${String(Math.floor(game.time % 60)).padStart(2, '0')}`;
  overlay(title, w === null ? 'Time ran out.' : `${NAMES[w]} carried the treasure home after ${took}.`, [
    button('Play again', '', () => newGame(mode)),
  ]);
}

// ---------- loop ----------

let last = performance.now();
let acc = 0;
const STEP = 1 / 30;

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  aimWithKeys(dt);
  const events = [];
  if (!paused && game.phase === 'battle') {
    for (acc += dt; acc >= STEP; acc -= STEP) {
      ai?.(game, STEP);
      sim.step(game, STEP);
      events.push(...game.events.splice(0));
    }
    for (const e of events) {
      audio.play(e.type);
      if (e.type === 'sudden') toast('Sudden death! Triple gold, weaker walls');
      if (e.type === 'stolen') toast(`${NAMES[e.team]} treasure has been stolen!`);
      if (e.type === 'returned') toast(`${NAMES[e.team]} treasure is back home`);
    }
    refreshBattleBar();
    if (game.phase === 'over') finish();
  }
  game.events = events;

  const team = game.teams[builder];
  if (game.phase === 'build') {
    $('status').textContent = mode ? `${NAMES[builder]} is building · ${team.gold} gold` : '';
    for (const b of toolButtons) b.classList.toggle('active', b.dataset.tool === tool);
    for (const [kind, s] of Object.entries(stockLabels)) {
      const n = kind === 'ball' ? team.balls : team.reserve[kind];
      s.span.textContent = `${s.label} ${n} · ${s.cost}g`;
    }
  } else {
    const left = Math.max(0, Math.ceil(TIME_LIMIT - game.time));
    const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    $('status').textContent = aim
      ? `${NAMES[aim.team]} cannon · ${game.teams[aim.team].balls} balls · ${Math.floor(game.teams[aim.team].gold)} gold`
      : sim.suddenDeath(game)
        ? `${clock} · SUDDEN DEATH`
        : `${clock} · sudden death in ${Math.ceil(SUDDEN_DEATH - game.time)}s`;
    // the shared screen shows the cannon, so tell the other player how they are doing
    if (aim && mode === 'two') {
      const o = 1 - aim.team;
      $('status').textContent += ` · ${NAMES[o]} ${Math.floor(game.teams[o].gold)} gold (${DEPLOY_KEYS[o].slice(0, 3).map(keyName).join(' ')} send)`;
    }
  }

  // while building, the other player's base stays hidden
  view3d.draw(game, dt, { hidden: game.phase === 'build' ? 1 - builder : -1, aim });
  game.events = [];
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
