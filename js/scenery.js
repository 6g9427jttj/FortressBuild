/**
 * The world around the battlefield: sky, hills, forests, rocks, tents and clouds.
 *
 * It is pure decoration, built once at start-up from a fixed seed (so it looks the same every
 * time) and never changes during a match. The playing field itself (ground tiles, blocks,
 * rivers, units) is drawn by render.js from the game state. The decoration is kept away from the
 * field and low on the near side, so it never hides the battle.
 *
 * Imported by render.js.
 */
import * as THREE from '../vendor/three.module.min.js';
import { COLS, ROWS } from './config.js?v=10';
import { box, tube, blob, build, seeded, canvasTexture, grassTexture } from './models.js?v=10';

/**
 * Add the surroundings to a Three.js scene and set its sky and fog.
 * @param {THREE.Scene} scene The scene to fill.
 * @returns {{update: function(number): void}} `update(dt)` moves the river texture and drifts the
 *   clouds; call it once per frame with the elapsed time in seconds.
 */
export function createScenery(scene) {
  const rnd = seeded(42);
  const between = (a, b) => a + rnd() * (b - a);

  const sky = canvasTexture(256, (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, '#4f93d9');
    g.addColorStop(0.55, '#a9d6f2');
    g.addColorStop(1, '#e6f2f0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
  scene.background = sky;
  scene.fog = new THREE.Fog(0xcfe6ee, 65, 170);

  const grass = grassTexture('#6fa84c');
  grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
  grass.repeat.set(24, 24);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshLambertMaterial({ map: grass }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(COLS / 2, -0.06, ROWS / 2);
  ground.receiveShadow = true;
  scene.add(ground);

  const parts = [];
  // a river on the near side, opposite the high mountains
  const riverZ = (x) => ROWS + 4.8 + Math.sin(x * 0.17) * 0.9;
  const wet = (x, z) => Math.abs(z - riverZ(x)) < 2.4;
  const pine = (x, z, s) => {
    const green = [0x2f6b3a, 0x3b7d42, 0x28603a][Math.floor(rnd() * 3)];
    parts.push(tube(0x6b4423, 0.12 * s, 0.16 * s, 0.8 * s, x, 0.4 * s, z, 6));
    for (let i = 0; i < 3; i++) parts.push(tube(green, 0, (0.95 - i * 0.22) * s, 1.1 * s, x, (1.1 + i * 0.6) * s, z, 7));
  };
  const oak = (x, z, s) => {
    parts.push(tube(0x7a5230, 0.14 * s, 0.2 * s, 1.1 * s, x, 0.55 * s, z, 6));
    parts.push(blob(0x4f9a45, 0.9 * s, 0.75 * s, 0.9 * s, x, 1.6 * s, z), blob(0x62ad4e, 0.6 * s, 0.55 * s, 0.6 * s, x + 0.4 * s, 2.05 * s, z + 0.2 * s));
  };
  const tree = (x, z, s) => {
    if (!wet(x, z)) (rnd() < 0.65 ? pine : oak)(x, z, s);
  };
  const rock = (x, z, s) => !wet(x, z) && parts.push(blob(rnd() < 0.5 ? 0x8d929a : 0x7c8088, s, s * 0.65, s * 0.85, x, s * 0.25, z));

  // forests behind both keeps and along the far side
  for (let i = 0; i < 70; i++) {
    tree(between(-20, -4), between(-10, ROWS + 10), between(0.8, 1.4));
    tree(between(COLS + 4, COLS + 20), between(-10, ROWS + 10), between(0.8, 1.4));
  }
  for (let i = 0; i < 80; i++) tree(between(-18, COLS + 18), between(-26, -4), between(0.8, 1.7));
  // the near side stays low so it never hides the battle
  for (let i = 0; i < 45; i++) {
    const x = between(-6, COLS + 6);
    const z = between(ROWS + 2, ROWS + 11);
    if (i % 3) !wet(x, z) && parts.push(blob(0x4a8f3f, between(0.3, 0.6), 0.35, between(0.3, 0.6), x, 0.2, z));
    else rock(x, z, between(0.25, 0.6));
  }
  for (let i = 0; i < 25; i++) rock(between(-4, COLS + 4), between(-4, -1), between(0.2, 0.7));
  for (let i = 0; i < 240; i++) {
    const x = between(-8, COLS + 8);
    const z = rnd() < 0.5 ? between(-6, -0.6) : between(ROWS + 0.6, ROWS + 8);
    if (!wet(x, z)) parts.push(blob([0xfff4a8, 0xffffff, 0xf29ac0, 0x86c15a, 0x5e9b43][i % 5], 0.08, 0.1, 0.08, x, 0.04, z));
  }
  // snow-capped mountains on the horizon
  for (let x = -60; x <= COLS + 60; x += 17) {
    const h = between(11, 22);
    const z = between(-70, -52);
    const r = h * 0.95;
    parts.push(tube(0x71859a, 0, r, h, x, h / 2, z, 7), tube(0xf4f8fb, 0, r * 0.31, h * 0.3, x, h * 0.86, z, 7));
  }
  for (const x of [-48, COLS + 48]) for (let z = -30; z < 60; z += 18) {
    const h = between(8, 14);
    parts.push(tube(0x5f8a55, 0, h * 1.3, h, x + between(-5, 5), h / 2, z, 8));
  }
  // army camps with tents and a campfire behind each keep
  for (const [cx, team] of [[-2.8, 0x2f6fe0], [COLS + 2.8, 0xd8463a]]) {
    for (const z of [1.5, ROWS - 1.5]) {
      parts.push(tube(0xeee3c8, 0, 1.1, 1.3, cx, 0.65, z, 6), tube(team, 0, 0.38, 0.45, cx, 1.1, z, 6), box(0x4a3320, 0.35, 0.6, 0.05, cx, 0.3, z + 0.9));
    }
    for (let i = 0; i < 4; i++) parts.push(box(0x6b4423, 0.9, 0.12, 0.12, cx, 0.1, ROWS / 2, [0, (i * Math.PI) / 4, 0]));
    parts.push(tube(0xff8a2a, 0, 0.28, 0.6, cx, 0.4, ROWS / 2, 6), tube(0xffd54a, 0, 0.16, 0.4, cx, 0.42, ROWS / 2 + 0.1, 5));
  }
  // sandy banks, flowing water and stones along the edges
  const ribbon = (width, y, material) => {
    const geo = new THREE.PlaneGeometry(300, width, 300, 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + COLS / 2;
      pos.setXYZ(i, x, y, riverZ(x) + pos.getZ(i));
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    scene.add(mesh);
  };
  const water = canvasTexture(128, (ctx, s, r) => {
    ctx.fillStyle = '#3f8fcb';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.3)' : 'rgba(20,70,130,0.3)';
      ctx.fillRect(r() * s, r() * s, 8 + r() * 18, 2);
    }
  });
  water.wrapS = water.wrapT = THREE.RepeatWrapping;
  water.repeat.set(60, 1);
  ribbon(4.2, -0.04, new THREE.MeshLambertMaterial({ color: 0xd9c48f }));
  ribbon(3, -0.02, new THREE.MeshLambertMaterial({ map: water }));
  for (let i = 0; i < 90; i++) {
    const x = between(-30, COLS + 30);
    parts.push(blob(i % 2 ? 0x8d929a : 0x7c8088, between(0.12, 0.35), 0.18, between(0.12, 0.3), x, 0.04, riverZ(x) + (i % 2 ? 1 : -1) * between(1.5, 1.9)));
  }

  const world = build(parts);
  world.castShadow = false;
  scene.add(world);

  // drifting clouds, kept far enough away that they never cover the field
  const cloudMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x8899aa, fog: false });
  const clouds = Array.from({ length: 11 }, (_, i) => {
    const puffs = [];
    for (let j = 0; j < 6; j++) {
      const r = between(1, 2.4);
      puffs.push(blob(0xffffff, r * 1.4, r * 0.7, r, (j - 2.5) * 1.5, between(-0.3, 0.6), between(-0.8, 0.8)));
    }
    const cloud = build(puffs, cloudMat);
    cloud.castShadow = cloud.receiveShadow = false;
    cloud.position.set(-60 + i * 15 + between(-4, 4), between(9, 22), between(-48, -28));
    scene.add(cloud);
    return cloud;
  });

  return {
    update(dt) {
      water.offset.x = (water.offset.x - dt * 0.35) % 1;
      for (const c of clouds) {
        c.position.x += dt * 0.5;
        if (c.position.x > 100) c.position.x = -70;
      }
    },
  };
}
