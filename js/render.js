// Everything 3D: scene, cameras and keeping meshes in step with the game state.
import * as THREE from '../vendor/three.module.min.js';
import { COLS, ROWS, ZONE, KEEP, UNITS, NODE_RADIUS, BRIDGE_HP } from './config.js?v=8';
import { idx, cannonMuzzle, ballVelocity, nodeOwner } from './sim.js?v=8';
import { BALL } from './config.js?v=8';
import { TEAM, unitModel, keepModel, cannonModel, chestModel, mineTop, woodTexture, brickTexture, grassTexture, box as partBox, tube, blob, build, seeded } from './models.js?v=8';
import { createScenery } from './scenery.js?v=8';

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const touch = window.matchMedia('(pointer: coarse)').matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
  scene.add(new THREE.HemisphereLight(0xdcefff, 0x59703f, 1.5));
  const sun = new THREE.DirectionalLight(0xffedc4, 1.9);
  sun.position.set(COLS / 2 - 10, 22, ROWS / 2 + 14);
  sun.target.position.set(COLS / 2, 0, ROWS / 2);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(touch ? 1024 : 2048); // lighter on phones
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 18, bottom: -18, near: 1, far: 70 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const scenery = createScenery(scene);

  const mat = (color) => new THREE.MeshLambertMaterial({ color });
  const box = (w, h, d, color, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof color === 'number' ? mat(color) : color);
    m.position.set(x, y, z);
    return m;
  };

  // battlefield: tinted build zones, a trampled strip in the middle, grid lines
  const turf = (color, x, width) => {
    const map = grassTexture(color);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(width / 6, ROWS / 6);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, ROWS), new THREE.MeshLambertMaterial({ map }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, -0.005, ROWS / 2);
    m.receiveShadow = true;
    scene.add(m);
  };
  turf('#7f9fb4', ZONE / 2, ZONE);
  turf('#bd9482', COLS - ZONE / 2, ZONE);
  turf('#8d9a52', COLS / 2, COLS - 2 * ZONE);
  const road = box(COLS - 6, 0.01, 2.2, 0xa98c5c, COLS / 2, -0.001, ROWS / 2);
  road.receiveShadow = true;
  scene.add(road);
  // low border posts around the field
  for (let x = 0; x <= COLS; x += 2) for (const z of [-0.25, ROWS + 0.25]) scene.add(box(0.18, 0.4, 0.18, x < ZONE ? TEAM[0] : x > COLS - ZONE ? TEAM[1] : 0x7a5a36, x, 0.2, z));
  const lines = [];
  for (let x = 0; x <= COLS; x++) lines.push(x, 0.01, 0, x, 0.01, ROWS);
  for (let z = 0; z <= ROWS; z++) lines.push(0, 0.01, z, COLS, 0.01, z);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  scene.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.12 })));

  // ---------- terrain generated for this round, and the neutral mines ----------
  const LIFT = { hill: 0.4, bridge: 0.16 }; // how high a soldier stands above the flat ground
  const liftAt = (g, x, z) => LIFT[g.terrain[idx(Math.max(0, Math.min(COLS - 1, Math.floor(x))), Math.max(0, Math.min(ROWS - 1, Math.floor(z))))]?.kind] ?? 0;
  const terrainGroup = new THREE.Group();
  scene.add(terrainGroup);
  let terrainSig = '';
  let mineViews = [];
  const disc = new THREE.CircleGeometry(NODE_RADIUS, 40);
  const ring = new THREE.RingGeometry(NODE_RADIUS - 0.12, NODE_RADIUS, 40);
  const flagGeo = new THREE.PlaneGeometry(0.5, 0.3);
  const flagColor = new THREE.Color();

  function syncTerrain(g) {
    const sig = `${g.seed}:${g.terrainVersion}`;
    if (sig === terrainSig) return;
    terrainSig = sig;
    for (const m of terrainGroup.children) m.geometry?.dispose();
    for (const v of mineViews) for (const m of [v.disc.material, v.ring.material, v.flag.material]) m.dispose();
    terrainGroup.clear();
    mineViews = [];
    const parts = [];
    g.terrain.forEach((c, i) => {
      if (!c) return;
      const x = (i % COLS) + 0.5;
      const z = Math.floor(i / COLS) + 0.5;
      const rnd = seeded(i * 31 + 7);
      if (c.kind === 'deep') parts.push(partBox(rnd() < 0.5 ? 0x2f78c4 : 0x3585d3, 1, 0.07, 1, x, 0.035, z));
      else if (c.kind === 'ford') {
        parts.push(partBox(0x73b6cf, 1, 0.05, 1, x, 0.025, z));
        for (let k = 0; k < 3; k++) parts.push(blob(0xcdb98a, 0.1, 0.05, 0.1, x + (rnd() - 0.5) * 0.7, 0.06, z + (rnd() - 0.5) * 0.7));
      } else if (c.kind === 'bridge') {
        const wood = c.hp < BRIDGE_HP / 2 ? 0x6d5638 : 0x9a6b3c;
        parts.push(partBox(wood, 1, 0.12, 1, x, 0.1, z), partBox(0x5a3a1e, 1, 0.25, 0.08, x, 0.22, z - 0.46), partBox(0x5a3a1e, 1, 0.25, 0.08, x, 0.22, z + 0.46));
        for (const d of [-0.3, 0, 0.3]) parts.push(partBox(0x7a5230, 0.06, 0.14, 0.9, x + d, 0.11, z));
      } else if (c.kind === 'hill') {
        const h = 0.38 + rnd() * 0.08;
        parts.push(tube(rnd() < 0.5 ? 0x86a653 : 0x7b9a4a, 0.6, 0.8, h, x, h / 2, z, 8));
      } else if (c.kind === 'forest') {
        for (let k = 0; k < 2; k++) {
          const tx = x + (rnd() - 0.5) * 0.55;
          const tz = z + (rnd() - 0.5) * 0.55;
          const size = 0.8 + rnd() * 0.5;
          parts.push(tube(0x6b4a2b, 0.07, 0.09, 0.45, tx, 0.22, tz, 6), tube(0x2f6b35, 0, 0.38 * size, 1.0 * size, tx, 0.45 + 0.5 * size, tz, 7), tube(0x3f8a45, 0, 0.3 * size, 0.7 * size, tx, 0.45 + 1.0 * size, tz, 7));
        }
      }
    });
    if (parts.length) terrainGroup.add(build(parts));
    for (const n of g.nodes) {
      const y = liftAt(g, n.x, n.z);
      const pile = [partBox(0x33291f, 0.9, 0.5, 0.9, 0, 0.25, 0), partBox(0x5a3a1e, 0.06, 1.5, 0.06, 0.38, 0.75, 0.38)];
      const rndPile = seeded(5);
      for (let k = 0; k < 8; k++) pile.push(blob(k % 3 ? 0xffd54a : 0xffb81f, 0.16, 0.14, 0.16, (rndPile() - 0.5) * 0.6, 0.55 + rndPile() * 0.08, (rndPile() - 0.5) * 0.6));
      const body = build(pile);
      body.position.set(n.x, y, n.z);
      const area = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.28, depthWrite: false }));
      const edge = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false }));
      const flag = new THREE.Mesh(flagGeo, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }));
      for (const m of [area, edge]) {
        m.rotation.x = -Math.PI / 2;
        m.position.set(n.x, y + 0.09, n.z);
        m.renderOrder = 1;
      }
      flag.position.set(n.x + 0.38 + 0.25, y + 1.35, n.z + 0.38);
      terrainGroup.add(body, area, edge, flag);
      mineViews.push({ disc: area, ring: edge, flag });
    }
  }

  // colour of each mine: grey while nobody holds it, tinted by how far a team has come
  function drawMines(g) {
    g.nodes.forEach((n, i) => {
      const v = mineViews[i];
      if (!v) return;
      const owner = nodeOwner(n);
      flagColor.set(TEAM[n.p < 0 ? 0 : 1]);
      v.disc.material.color.set(0xd8d8d8).lerp(flagColor, Math.abs(n.p));
      v.ring.material.color.set(owner < 0 ? 0xffffff : TEAM[owner]);
      v.flag.material.color.set(owner < 0 ? 0xcfcfcf : TEAM[owner]);
    });
  }

  // keeps with rooftop cannons
  const keeps = [0, 1].map((t) => {
    const { group, flags } = keepModel(t);
    const cannon = cannonModel();
    cannon.position.y = 3.7;
    cannon.rotation.y = t === 0 ? 0 : Math.PI;
    group.add(cannon);
    group.position.set(KEEP[t].x + 1.5, 0, KEEP[t].z + 1.5);
    scene.add(group);
    return { group, cannon, flags };
  });

  const treasures = [0, 1].map((t) => {
    const chest = chestModel(t);
    scene.add(chest);
    return chest;
  });

  const textured = (map) => new THREE.MeshLambertMaterial({ map });
  const blockMats = {
    wood: textured(woodTexture()),
    stone: textured(brickTexture('#5d626b', ['#9aa0aa', '#8b919b', '#a7adb5'])()),
    mine: textured(brickTexture('#33291f', ['#6d5a45', '#5d4b39', '#7a664e'])()),
  };
  const cubeGeo = new THREE.BoxGeometry(0.98, 0.98, 0.98);
  const blocks = new THREE.Group();
  scene.add(blocks);
  const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.98, 0.98, 0.98));
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x333333, transparent: true, opacity: 0.5 });
  let signature = '';

  function syncBlocks(g, hidden) {
    const sig = `${g.gridVersion}:${hidden}:${g.grid.map((c) => (c ? c.kind[0] + Math.ceil((4 * c.hp) / c.max) : '')).join()}`;
    if (sig === signature) return;
    signature = sig;
    for (const m of blocks.children) if (m.userData.own) m.material.dispose();
    blocks.clear();
    g.grid.forEach((c, i) => {
      if (!c || c.team === hidden) return;
      const x = (i % COLS) + 0.5;
      const z = Math.floor(i / COLS) + 0.5;
      c.layers.forEach((kind, level) => {
        const damaged = level === c.level - 1 && c.hp < c.max * 0.75;
        let m = blockMats[kind];
        if (damaged) {
          m = m.clone();
          m.color.multiplyScalar(0.45 + (0.55 * c.hp) / c.max);
        }
        const cube = new THREE.Mesh(cubeGeo, m);
        cube.position.set(x, level + 0.49, z);
        cube.userData = { cell: { x: i % COLS, z: Math.floor(i / COLS) }, own: damaged };
        cube.castShadow = cube.receiveShadow = true;
        cube.add(new THREE.LineSegments(edgeGeo, edgeMat));
        if (kind === 'mine') {
          const top = mineTop(c.team);
          top.position.y = 0.5;
          cube.add(top);
        }
        blocks.add(cube);
      });
    });
  }

  // soldiers
  const unitMeshes = new Map();
  function makeUnit(u) {
    const g = unitModel(u.kind, u.team);
    g.scale.setScalar(1.15);
    g.rotation.y = u.team === 0 ? Math.PI / 2 : -Math.PI / 2;
    g.position.set(u.x, u.y, u.z);
    scene.add(g);
    return g;
  }

  // Smooth movement, walking legs, turning and a lunge when the unit strikes.
  // The game steps less often than the screen redraws, so the mesh glides after the unit.
  const target = new THREE.Vector3();
  function animate(m, u, dt, lift) {
    const a = m.userData;
    const { x, z } = m.position;
    m.position.lerp(target.set(u.x, u.y + lift, u.z), 1 - Math.exp(-dt * 18));
    const moved = Math.hypot(m.position.x - x, m.position.z - z);
    const walking = dt > 0 && moved / dt > 0.25;
    if (walking) a.phase += moved * 7; // distance based, so feet match the ground speed
    const leg = walking ? Math.sin(a.phase) * 0.6 : 0;
    const ease = 1 - Math.exp(-dt * 20);
    a.legs[0].rotation.x += (leg - a.legs[0].rotation.x) * ease;
    a.legs[1].rotation.x += (-leg - a.legs[1].rotation.x) * ease;
    if (u.face !== undefined) {
      const turn = Math.atan2(Math.sin(u.face - m.rotation.y), Math.cos(u.face - m.rotation.y));
      m.rotation.y += turn * (1 - Math.exp(-dt * 12));
    }
    if (u.cd > a.cd + 0.1) a.swing = 0.3;
    a.cd = u.cd;
    a.swing = Math.max(0, a.swing - dt);
    a.body.rotation.x = Math.sin((a.swing / 0.3) * Math.PI) * 0.45;
    a.body.position.y = walking ? Math.abs(Math.sin(a.phase)) * 0.03 : 0;
  }

  // health bars, shown once a soldier is hurt
  const barBack = new THREE.SpriteMaterial({ color: 0x1b1d22, depthTest: false });
  const barFill = [0x6ee06e, 0xffc83d, 0xff5a4a].map((color) => new THREE.SpriteMaterial({ color, depthTest: false }));
  function healthBar(m, u) {
    let bar = m.userData.bar;
    const left = Math.max(0.02, u.hp / UNITS[u.kind].hp);
    if (!bar) {
      if (left >= 1) return;
      bar = m.userData.bar = [new THREE.Sprite(barBack), new THREE.Sprite(barFill[0])];
      bar.forEach((s, i) => {
        s.position.y = 1.35;
        s.renderOrder = 2 + i;
        m.add(s);
      });
      bar[0].scale.set(0.56, 0.1, 1);
    }
    bar[1].material = barFill[left > 0.6 ? 0 : left > 0.3 ? 1 : 2];
    bar[1].scale.set(0.52 * left, 0.065, 1);
    bar[1].center.set(0.5 / left, 0.5); // shrink towards the left
  }

  // spinning marker above whoever carries a treasure
  const markers = [0, 1].map((t) => {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.28), new THREE.MeshBasicMaterial({ color: TEAM[t] }));
    m.visible = false;
    scene.add(m);
    return m;
  });

  // square showing where a block would go
  const cursor = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.96), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false }));
  cursor.rotation.x = -Math.PI / 2;
  cursor.visible = false;
  scene.add(cursor);
  function hover(g, cell, ok) {
    cursor.visible = !!cell && cell.x >= 0 && cell.z >= 0 && cell.x < COLS && cell.z < ROWS;
    if (!cursor.visible) return;
    const c = g.grid[idx(cell.x, cell.z)];
    cursor.position.set(cell.x + 0.5, (c ? c.level : 0) + 0.04, cell.z + 0.5);
    cursor.material.color.set(ok ? 0x7dff7d : 0xff4d4d);
  }
  let shake = 0;

  const arrowGeo = new THREE.BoxGeometry(0.05, 0.05, 0.45);
  const ballGeo = new THREE.SphereGeometry(0.25, 12, 8);
  const arrowMat = mat(0x3a2a18);
  const ballMat = mat(0x15171b);
  const shots = new Map();
  const particles = [];
  const bit = new THREE.BoxGeometry(0.14, 0.14, 0.14);

  const bursts = new Map();
  const burstMat = (color) => {
    if (!bursts.has(color)) bursts.set(color, new THREE.MeshBasicMaterial({ color }));
    return bursts.get(color);
  };
  function spray(e, color, count, speed, size, gravity, life) {
    for (let i = 0; i < count; i++) {
      const p = new THREE.Mesh(bit, burstMat(color));
      p.position.set(e.x, e.y, e.z);
      p.scale.setScalar(size * (0.6 + Math.random() * 0.8));
      p.userData = {
        v: new THREE.Vector3((Math.random() - 0.5) * speed, Math.random() * speed, (Math.random() - 0.5) * speed),
        gravity,
        life: life * (0.6 + Math.random() * 0.6),
      };
      scene.add(p);
      particles.push(p);
    }
  }
  function burst(e) {
    if (e.type === 'boom') {
      spray(e, 0xff8a2a, 22, 6, 1.3, 9, 0.7);
      spray(e, 0xffd54a, 10, 4, 1, 9, 0.5);
      spray(e, 0x77716a, 14, 1.6, 2.6, -0.6, 1.3); // smoke rises
      shake = 0.35;
    } else if (e.type === 'break') spray(e, e.kind === 'bridge' ? 0x6fb7e0 : 0x9b7a52, 16, 3, 1.2, 9, 0.8);
    else if (e.type === 'capture') spray(e, TEAM[e.team] ?? 0xffffff, 18, 3.5, 1, 6, 1);
    else spray(e, 0xffffff, 3, 2.5, 0.6, 9, 0.5);
  }

  // aiming preview
  const dots = Array.from({ length: 28 }, () => {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    d.visible = false;
    scene.add(d);
    return d;
  });

  // orbit camera
  const orbit = { target: new THREE.Vector3(), yaw: 0, pitch: 0.85, distance: 20 };
  // from: the team looking, so a phone shows your own base at the bottom
  function view(which, from = 0) {
    const narrow = camera.aspect < 1;
    if (which === 'field') {
      orbit.target.set(COLS / 2, 0, ROWS / 2);
      orbit.yaw = narrow ? (from === 1 ? Math.PI / 2 : -Math.PI / 2) : 0;
      orbit.pitch = 0.9;
      orbit.distance = narrow ? 42 : 27;
    } else {
      orbit.target.set(which === 0 ? ZONE / 2 : COLS - ZONE / 2, 0, ROWS / 2);
      orbit.yaw = which === 0 ? -Math.PI / 2 : Math.PI / 2;
      orbit.pitch = 1.0;
      orbit.distance = narrow ? 30 : 21;
      // keep the base above the build panel on tall screens
      orbit.target.x += (which === 0 ? -1 : 1) * (narrow ? 6 : 4.5);
    }
  }
  const rotate = (dx, dy) => {
    orbit.yaw -= dx * 0.006;
    orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + dy * 0.005, 0.2, 1.45);
  };
  const zoom = (factor) => {
    orbit.distance = THREE.MathUtils.clamp(orbit.distance * factor, 5, 55);
  };
  function pan(dx, dy) {
    const k = orbit.distance * 0.0018;
    const s = Math.sin(orbit.yaw);
    const c = Math.cos(orbit.yaw);
    orbit.target.x = THREE.MathUtils.clamp(orbit.target.x - (dx * c + dy * s) * k, 0, COLS);
    orbit.target.z = THREE.MathUtils.clamp(orbit.target.z - (-dx * s + dy * c) * k, 0, ROWS);
  }

  const ray = new THREE.Raycaster();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function pick(px, py) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(blocks.children, false)[0];
    if (hit) return hit.object.userData.cell;
    const p = ray.ray.intersectPlane(ground, new THREE.Vector3());
    return p ? { x: Math.floor(p.x), z: Math.floor(p.z) } : null;
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  function reset() {
    signature = '';
    terrainSig = '';
    for (const m of unitMeshes.values()) scene.remove(m);
    unitMeshes.clear();
    for (const m of shots.values()) scene.remove(m);
    shots.clear();
  }

  // hidden: team whose build is secret right now; aim: {team, yaw, pitch} in first person
  function draw(g, dt, { hidden = -1, aim = null } = {}) {
    syncTerrain(g);
    drawMines(g);
    syncBlocks(g, hidden);

    const seen = new Set();
    for (const u of g.units) {
      if (g.phase === 'build' && u.team === hidden) continue;
      let m = unitMeshes.get(u.id);
      if (!m) unitMeshes.set(u.id, (m = makeUnit(u)));
      seen.add(u.id);
      animate(m, u, dt, liftAt(g, u.x, u.z));
      healthBar(m, u);
    }
    for (const [id, m] of unitMeshes) {
      if (!seen.has(id)) {
        scene.remove(m);
        unitMeshes.delete(id);
      }
    }

    const live = new Set(g.projectiles.map((p) => p.id));
    for (const p of g.projectiles) {
      let m = shots.get(p.id);
      if (!m) {
        m = new THREE.Mesh(p.type === 'ball' ? ballGeo : arrowGeo, p.type === 'ball' ? ballMat : arrowMat);
        shots.set(p.id, m);
        scene.add(m);
      }
      m.position.set(p.x, p.y, p.z);
      if (p.dir) m.lookAt(p.x + p.dir.x, p.y + p.dir.y, p.z + p.dir.z);
    }
    for (const [id, m] of shots) {
      if (!live.has(id)) {
        scene.remove(m);
        shots.delete(id);
      }
    }

    treasures.forEach((mesh, t) => {
      const tr = g.teams[t].treasure;
      mesh.position.set(tr.x, tr.carrier === null ? 0.2 : 1.45, tr.z);
    });

    scenery.update(dt);
    const time = performance.now() / 250;
    for (const k of keeps) {
      for (const flag of k.flags) {
        const pos = flag.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const x = flag.userData.base[i * 3];
          pos.setZ(i, Math.sin(time + x * 8) * 0.09 * (x + 0.375));
        }
        pos.needsUpdate = true;
      }
    }

    markers.forEach((mark, t) => {
      const tr = g.teams[t].treasure;
      mark.visible = tr.carrier !== null || tr.dropped > 0;
      mark.position.set(tr.x, 2.2 + Math.sin(time) * 0.15, tr.z);
      mark.rotation.y = time * 0.5;
    });
    if (g.phase !== 'build') cursor.visible = false;

    for (const e of g.events) if (e.type === 'boom' || e.type === 'break' || e.type === 'hit' || e.type === 'capture') burst(e);
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.userData.v.y -= p.userData.gravity * dt;
      p.position.addScaledVector(p.userData.v, dt);
      p.userData.life -= dt;
      if (p.userData.life <= 0) {
        scene.remove(p);
        particles.splice(i, 1);
      }
    }

    keeps.forEach((k, t) => (k.cannon.visible = !aim || aim.team !== t));
    for (const d of dots) d.visible = false;
    if (aim) {
      const m = cannonMuzzle(aim.team);
      const v = ballVelocity(aim.yaw, aim.pitch);
      camera.position.set(m.x - Math.cos(aim.yaw) * 1.2, m.y + 0.8, m.z - Math.sin(aim.yaw) * 1.2);
      const look = Math.min(aim.pitch, 0.35) - 0.2;
      camera.lookAt(camera.position.x + Math.cos(aim.yaw), camera.position.y + Math.tan(look), camera.position.z + Math.sin(aim.yaw));
      keeps[aim.team].group.visible = false;
      for (let i = 0; i < dots.length; i++) {
        const s = 0.2 + i * 0.11;
        const y = m.y + v.vy * s - 0.5 * BALL.gravity * s * s;
        if (y < 0) break;
        const x = m.x + v.vx * s;
        const z = m.z + v.vz * s;
        const c = x >= 0 && z >= 0 && x < COLS && z < ROWS ? g.grid[idx(Math.floor(x), Math.floor(z))] : null;
        dots[i].position.set(x, y, z);
        dots[i].visible = true;
        if (c && c.team !== aim.team && y <= c.level) break;
      }
    } else {
      const flat = Math.cos(orbit.pitch) * orbit.distance;
      camera.position.set(
        orbit.target.x + Math.sin(orbit.yaw) * flat,
        Math.sin(orbit.pitch) * orbit.distance,
        orbit.target.z + Math.cos(orbit.yaw) * flat,
      );
      camera.lookAt(orbit.target);
    }
    if (shake > 0) {
      shake = Math.max(0, shake - dt);
      camera.position.x += (Math.random() - 0.5) * shake * 0.5;
      camera.position.y += (Math.random() - 0.5) * shake * 0.5;
    }
    renderer.render(scene, camera);
    keeps.forEach((k) => (k.group.visible = true));
  }

  return { draw, view, rotate, zoom, pan, pick, reset, hover };
}
