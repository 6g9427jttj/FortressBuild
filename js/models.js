/**
 * Low-poly models and textures, all generated in code (no asset files).
 *
 * How a model is made: it is a list of "parts" (a box, tube or blob with a colour, size,
 * position and rotation). `build(parts)` merges all parts into ONE mesh with a colour stored on
 * every vertex, so even a detailed castle costs a single draw call and needs no texture.
 * Textures (wood, brick, grass) are painted on a 2D canvas at start-up with a seeded random
 * generator, so they look the same on every visit.
 *
 * Used by render.js and scenery.js. This module only creates Three.js objects; it never reads
 * the game state.
 */
import * as THREE from '../vendor/three.module.min.js';

/** Team colours as hex numbers: 0 is Blue, 1 is Red. */
export const TEAM = [0x2f6fe0, 0xd8463a];

const BOX = new THREE.BoxGeometry(1, 1, 1);
const cylinders = new Map();
const cylinder = (top, bottom, seg) => {
  const key = `${top},${bottom},${seg}`;
  if (!cylinders.has(key)) cylinders.set(key, new THREE.CylinderGeometry(top, bottom, 1, seg));
  return cylinders.get(key);
};
const BALL = new THREE.IcosahedronGeometry(1, 0);

// A part is a shape with a colour, size, position and optional rotation.
// The three helpers below make parts from the shared geometries. Sizes and positions are in
// world units (one grid cell = 1); `rot` is Euler angles [x, y, z] in radians.
//   box(color, width, height, depth, x, y, z, rot)
//   tube(color, topRadius, bottomRadius, height, x, y, z, segments, rot): cone, cylinder, trunk
//   blob(color, width, height, depth, x, y, z): rounded lump for leaves, rocks and heads
const part = (geo, color, scale, pos, rot = [0, 0, 0]) => ({ geo, color, scale, pos, rot });
export const box = (color, w, h, d, x, y, z, rot) => part(BOX, color, [w, h, d], [x, y, z], rot);
export const tube = (color, rTop, rBottom, h, x, y, z, seg = 10, rot) => part(cylinder(rTop, rBottom, seg), color, [1, h, 1], [x, y, z], rot);
export const blob = (color, w, h, d, x, y, z) => part(BALL, color, [w, h, d], [x, y, z]);

const vertexMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

/**
 * Merge many parts into one mesh, so a detailed model costs a single draw call.
 * Every part's triangles are transformed into place and copied into one buffer, with the part's
 * colour written to each of its vertices.
 * @param {Array<object>} parts Parts made with `box`, `tube` or `blob`.
 * @param {THREE.Material} [material] Defaults to a flat-shaded material that uses vertex colours.
 * @returns {THREE.Mesh} A mesh that casts and receives shadows.
 */
export function build(parts, material = vertexMat) {
  const position = [];
  const normal = [];
  const color = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const c = new THREE.Color();
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    q.setFromEuler(new THREE.Euler(...p.rot));
    m.compose(new THREE.Vector3(...p.pos), q, new THREE.Vector3(...p.scale));
    g.applyMatrix4(m);
    c.set(p.color);
    const pos = g.attributes.position.array;
    const nor = g.attributes.normal.array;
    for (let i = 0; i < pos.length; i++) {
      position.push(pos[i]);
      normal.push(nor[i]);
    }
    for (let i = 0; i < pos.length / 3; i++) color.push(c.r, c.g, c.b);
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Small deterministic random generator so the world looks the same every visit
 * (a Lehmer / Park-Miller generator).
 * @param {number} seed Any positive integer.
 * @returns {function(): number} Returns a new number between 0 and 1 on every call.
 */
export function seeded(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/**
 * Paint a square texture with the 2D canvas API.
 * @param {number} size Width and height in pixels.
 * @param {function(CanvasRenderingContext2D, number, function(): number): void} paint Draws the
 *   texture; receives the context, the size, and a seeded random function.
 * @returns {THREE.CanvasTexture} A texture in sRGB colour space.
 */
export function canvasTexture(size, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d'), size, seeded(7));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const speckle = (ctx, size, rnd, count, alpha) => {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`;
    ctx.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 2, 1 + rnd() * 2);
  }
};

export const woodTexture = () => canvasTexture(64, (ctx, s, rnd) => {
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = ['#b07a42', '#a06c38', '#bb854b', '#98652f'][i];
    ctx.fillRect(i * 16, 0, 16, s);
    ctx.fillStyle = '#5d3b1c';
    ctx.fillRect(i * 16, 0, 1, s);
  }
  for (const y of [5, s - 11]) {
    ctx.fillStyle = '#6a4522';
    ctx.fillRect(0, y, s, 6);
    ctx.fillStyle = '#2d2d30';
    for (let i = 0; i < 4; i++) ctx.fillRect(i * 16 + 7, y + 2, 2, 2);
  }
  speckle(ctx, s, rnd, 120, 0.12);
});

export const brickTexture = (mortar, shades) => () => canvasTexture(64, (ctx, s, rnd) => {
  ctx.fillStyle = mortar;
  ctx.fillRect(0, 0, s, s);
  for (let row = 0; row < 4; row++) {
    for (let x = row % 2 ? -16 : 0; x < s; x += 32) {
      ctx.fillStyle = shades[Math.floor(rnd() * shades.length)];
      ctx.fillRect(x + 1, row * 16 + 1, 30, 14);
    }
  }
  speckle(ctx, s, rnd, 160, 0.1);
});

export const grassTexture = (base) => canvasTexture(256, (ctx, s, rnd) => {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, s, s);
  speckle(ctx, s, rnd, 2600, 0.06);
});

// ---------- soldiers (facing +z) ----------

const SKIN = 0xf0c39a;
const STEEL = 0xc3ccd6;
const LEATHER = 0x6b4423;
const DARK = 0x33343a;

const unitCache = new Map();

function unitParts(kind, team) {
  const t = TEAM[team];
  const w = kind === 'breaker' ? 0.46 : 0.32;
  const arm = w / 2 + 0.06;
  const p = [
    box(t, w, 0.34, 0.24, 0, 0.47, 0), // tunic
    box(LEATHER, w + 0.02, 0.06, 0.26, 0, 0.32, 0), // belt
    box(SKIN, 0.22, 0.2, 0.2, 0, 0.76, 0),
    box(DARK, 0.04, 0.04, 0.02, -0.05, 0.77, 0.105),
    box(DARK, 0.04, 0.04, 0.02, 0.05, 0.77, 0.105),
  ];
  for (const side of [-1, 1]) p.push(box(t, 0.1, 0.3, 0.12, side * arm, 0.49, 0), box(SKIN, 0.09, 0.09, 0.1, side * arm, 0.31, 0.02));
  if (kind === 'sword') {
    p.push(
      tube(STEEL, 0.07, 0.15, 0.16, 0, 0.93, 0), box(t, 0.04, 0.09, 0.2, 0, 1.05, 0), // helmet and crest
      box(STEEL, 0.05, 0.5, 0.02, arm, 0.6, 0.18, [0.25, 0, 0]), box(LEATHER, 0.17, 0.05, 0.06, arm, 0.36, 0.12), // sword
      tube(STEEL, 0.19, 0.19, 0.05, -arm - 0.04, 0.45, 0.1, 12, [Math.PI / 2, 0, 0]), // shield
      tube(t, 0.12, 0.12, 0.07, -arm - 0.04, 0.45, 0.1, 12, [Math.PI / 2, 0, 0]),
    );
  } else if (kind === 'archer') {
    p.push(
      tube(0x2f6b34, 0, 0.18, 0.24, 0, 0.97, -0.01, 8), // hood
      box(LEATHER, 0.14, 0.36, 0.1, 0.05, 0.55, -0.19, [0, 0, -0.4]), // quiver
      box(0xf2efe4, 0.1, 0.07, 0.04, 0.14, 0.75, -0.19),
    );
    for (let i = -2; i <= 2; i++) p.push(box(LEATHER, 0.035, 0.16, 0.04, -arm - 0.02, 0.45 + i * 0.14, 0.18 - i * i * 0.025, [-i * 0.3, 0, 0]));
    p.push(box(0xeeeeee, 0.008, 0.56, 0.008, -arm - 0.02, 0.45, 0.08));
  } else {
    p.push(
      box(DARK, 0.28, 0.12, 0.26, 0, 0.9, 0), box(STEEL, 0.05, 0.16, 0.05, -0.13, 0.99, 0, [0, 0, 0.5]), box(STEEL, 0.05, 0.16, 0.05, 0.13, 0.99, 0, [0, 0, -0.5]),
      box(STEEL, 0.16, 0.1, 0.28, -arm, 0.66, 0), box(STEEL, 0.16, 0.1, 0.28, arm, 0.66, 0), // pauldrons
      box(LEATHER, 0.07, 0.75, 0.07, arm, 0.62, 0.17, [0.3, 0, 0]), box(0x50545c, 0.22, 0.22, 0.36, arm, 0.98, 0.28), // hammer
    );
  }
  return p;
}

export function unitModel(kind, team) {
  const key = kind + team;
  if (!unitCache.has(key)) {
    const body = build(unitParts(kind, team));
    const leg = build([box(DARK, 0.12, 0.26, 0.13, 0, -0.13, 0), box(LEATHER, 0.13, 0.08, 0.18, 0, -0.27, 0.02)]);
    unitCache.set(key, { body, leg });
  }
  const proto = unitCache.get(key);
  const g = new THREE.Group();
  const body = proto.body.clone();
  const legs = [-0.09, 0.09].map((x) => {
    const l = proto.leg.clone();
    l.position.set(x, 0.31, 0);
    return l;
  });
  g.add(body, ...legs);
  g.userData = { body, legs, phase: 0, swing: 0, cd: 0 };
  return g;
}

// ---------- keep, cannon, chest, mine ----------

export function keepModel(team) {
  const t = TEAM[team];
  const stone = 0xc9c1b2;
  const trim = 0xa79f92;
  const front = team === 0 ? 1 : -1;
  const wall = new THREE.MeshLambertMaterial({ map: brickTexture('#8f877a', ['#cfc7b8', '#c4bcae', '#d6cfc2'])() });
  wall.map.wrapS = wall.map.wrapT = THREE.RepeatWrapping;
  wall.map.repeat.set(3, 3);
  const core = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3, 2.5), wall);
  core.position.y = 1.5;
  core.castShadow = core.receiveShadow = true;
  const p = [
    box(trim, 2.9, 0.3, 2.9, 0, 0.15, 0),
    box(stone, 2.8, 0.2, 2.8, 0, 3.05, 0),
    box(t, 2.3, 0.04, 2.3, 0, 3.17, 0),
  ];
  for (let i = -2; i <= 2; i++) {
    for (const s of [-1.3, 1.3]) p.push(box(stone, 0.28, 0.3, 0.2, i * 0.42, 3.3, s), box(stone, 0.2, 0.3, 0.28, s, 3.3, i * 0.42));
  }
  for (const x of [-1.2, 1.2]) {
    for (const z of [-1.2, 1.2]) {
      p.push(
        tube(stone, 0.28, 0.32, 3.8, x, 1.9, z), tube(trim, 0.36, 0.3, 0.2, x, 3.85, z),
        tube(t, 0, 0.42, 0.75, x, 4.3, z), box(DARK, 0.08, 0.3, 0.08, x + front * 0.27, 2.6, z),
      );
    }
  }
  p.push(
    box(trim, 0.12, 1.25, 1.05, front * 1.27, 0.62, 0), box(LEATHER, 0.14, 1.1, 0.82, front * 1.28, 0.55, 0),
    box(DARK, 0.16, 0.08, 0.82, front * 1.28, 0.75, 0), box(DARK, 0.16, 0.08, 0.82, front * 1.28, 0.3, 0),
    box(DARK, 0.06, 0.45, 0.25, front * 1.27, 2.05, 0), box(t, 0.04, 0.9, 0.35, front * 1.28, 2.2, -0.65), box(t, 0.04, 0.9, 0.35, front * 1.28, 2.2, 0.65),
  );
  const g = new THREE.Group();
  g.add(core, build(p));

  // waving flags on the two rear towers
  const flags = [-1.2, 1.2].map((z) => {
    const pole = build([tube(DARK, 0.03, 0.03, 0.9, 0, 0, 0, 6)]);
    pole.position.set(-front * 1.2, 5.0, z);
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.42, 6, 1), new THREE.MeshLambertMaterial({ color: t, side: THREE.DoubleSide }));
    cloth.position.set(-front * 1.2 + 0.39, 5.22, z);
    cloth.userData.base = Float32Array.from(cloth.geometry.attributes.position.array);
    g.add(pole, cloth);
    return cloth;
  });
  return { group: g, flags };
}

export function cannonModel() {
  const along = [0, 0, -Math.PI / 2];
  const across = [Math.PI / 2, 0, 0];
  const p = [
    tube(0x2b2f37, 0.15, 0.23, 1.25, 0.45, 0.05, 0, 14, along),
    tube(0x454b55, 0.19, 0.19, 0.1, 1.05, 0.05, 0, 14, along),
    tube(0x454b55, 0.25, 0.25, 0.1, 0.15, 0.05, 0, 14, along),
    blob(0x2b2f37, 0.22, 0.22, 0.22, -0.2, 0.05, 0),
    box(LEATHER, 0.7, 0.16, 0.34, 0, -0.2, 0),
  ];
  for (const z of [-0.28, 0.28]) {
    p.push(tube(LEATHER, 0.26, 0.26, 0.09, 0, -0.22, z, 12, across), tube(DARK, 0.07, 0.07, 0.12, 0, -0.22, z, 8, across));
  }
  const g = new THREE.Group();
  g.add(build(p));
  return g;
}

export function chestModel(team) {
  const gold = 0xffcc22;
  const p = [
    box(0x7a4a22, 0.55, 0.3, 0.4, 0, 0, 0),
    tube(0x8d5a2c, 0.2, 0.2, 0.55, 0, 0.15, 0, 10, [0, 0, Math.PI / 2]),
    box(gold, 0.57, 0.05, 0.42, 0, 0.15, 0),
    box(gold, 0.1, 0.14, 0.04, 0, 0.1, 0.21),
  ];
  for (const x of [-0.2, 0.2]) p.push(box(gold, 0.06, 0.32, 0.42, x, 0, 0), tube(gold, 0.21, 0.21, 0.06, x, 0.15, 0, 10, [0, 0, Math.PI / 2]));
  p.push(tube(TEAM[team], 0.45, 0.45, 0.04, 0, -0.17, 0, 16));
  return build(p);
}

// Decoration standing on top of a gold mine block.
export function mineTop(team) {
  const p = [box(DARK, 0.5, 0.04, 0.5, 0, 0, 0)];
  const rnd = seeded(11);
  for (let i = 0; i < 9; i++) p.push(blob(i % 3 ? 0xffd54a : 0xffb81f, 0.11, 0.1, 0.11, (rnd() - 0.5) * 0.4, 0.06 + rnd() * 0.08, (rnd() - 0.5) * 0.4));
  for (const x of [-0.38, 0.38]) p.push(box(LEATHER, 0.09, 0.5, 0.09, x, 0.22, 0));
  p.push(box(LEATHER, 0.95, 0.09, 0.12, 0, 0.5, 0), box(TEAM[team], 0.4, 0.18, 0.04, 0, 0.38, 0));
  return build(p);
}
