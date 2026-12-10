// Everything 3D: scene, cameras and keeping meshes in step with the game state.
import * as THREE from 'three';
import { COLS, ROWS, ZONE, KEEP } from './config.js';
import { idx, cannonMuzzle, ballVelocity } from './sim.js';
import { BALL } from './config.js';

const TEAM = [0x2f6fe0, 0xd8463a];

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd0ee);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 300);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x556b44, 1.6));
  const sun = new THREE.DirectionalLight(0xfff2d0, 1.6);
  sun.position.set(8, 20, 12);
  scene.add(sun);

  const mat = (color) => new THREE.MeshLambertMaterial({ color });
  const box = (w, h, d, color, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof color === 'number' ? mat(color) : color);
    m.position.set(x, y, z);
    return m;
  };

  // ground, build zones and grid lines
  scene.add(box(COLS + 30, 1, ROWS + 24, 0x6aa352, COLS / 2, -0.52, ROWS / 2));
  for (let t = 0; t < 2; t++) {
    const cx = t === 0 ? ZONE / 2 : COLS - ZONE / 2;
    scene.add(box(ZONE, 0.02, ROWS, t === 0 ? 0x7d9fbe : 0xbf948a, cx, -0.01, ROWS / 2));
  }
  const lines = [];
  for (let x = 0; x <= COLS; x++) lines.push(x, 0.01, 0, x, 0.01, ROWS);
  for (let z = 0; z <= ROWS; z++) lines.push(0, 0.01, z, COLS, 0.01, z);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  scene.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.12 })));

  // keeps with rooftop cannons
  const keeps = [0, 1].map((t) => {
    const k = new THREE.Group();
    k.add(box(2.9, 3, 2.9, 0xb9b2a6));
    k.children[0].position.y = 1.5;
    k.add(box(3, 0.25, 3, TEAM[t], 0, 3.1, 0));
    for (const x of [-1.35, 1.35]) for (const z of [-1.35, 1.35]) k.add(box(0.3, 0.5, 0.3, 0xb9b2a6, x, 3.45, z));
    k.add(box(0.05, 1.1, 0.8, 0x5a3b22, t === 0 ? 1.46 : -1.46, 0.55, 0));
    const cannon = new THREE.Group();
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.23, 1.2, 12), mat(0x22252b));
    barrel.rotation.z = -Math.PI / 2;
    barrel.position.x = 0.45;
    cannon.add(barrel, box(0.5, 0.3, 0.6, 0x5a3b22, 0, -0.2, 0));
    cannon.position.y = 3.7;
    cannon.rotation.y = t === 0 ? 0 : Math.PI;
    k.add(cannon);
    k.position.set(KEEP[t].x + 1.5, 0, KEEP[t].z + 1.5);
    scene.add(k);
    return { group: k, cannon };
  });

  const treasures = [0, 1].map((t) => {
    const g = new THREE.Group();
    g.add(box(0.55, 0.35, 0.4, 0xffcc22), box(0.6, 0.12, 0.45, TEAM[t], 0, 0.23, 0));
    scene.add(g);
    return g;
  });

  const blockMats = { wood: mat(0xa8743f), stone: mat(0x8d929a), mine: mat(0x5b4b3a) };
  const blocks = new THREE.Group();
  scene.add(blocks);
  const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.98, 0.98, 0.98));
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x333333 });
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
        const cube = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.98, 0.98), m);
        cube.position.set(x, level + 0.49, z);
        cube.userData = { cell: { x: i % COLS, z: Math.floor(i / COLS) }, own: damaged };
        cube.add(new THREE.LineSegments(edgeGeo, edgeMat));
        if (kind === 'mine') cube.add(box(0.5, 0.2, 0.5, 0xffd54a, 0, 0.55, 0), box(1, 0.12, 1, TEAM[c.team], 0, 0.3, 0));
        blocks.add(cube);
      });
    });
  }

  // soldiers
  const unitMeshes = new Map();
  function makeUnit(u) {
    const g = new THREE.Group();
    const wide = u.kind === 'breaker' ? 0.5 : 0.32;
    g.add(
      box(wide, 0.45, 0.25, TEAM[u.team], 0, 0.42, 0),
      box(0.24, 0.24, 0.24, 0xf0c39a, 0, 0.78, 0),
      box(0.1, 0.22, 0.12, 0x333333, -0.09, 0.1, 0),
      box(0.1, 0.22, 0.12, 0x333333, 0.09, 0.1, 0),
    );
    const hand = wide / 2 + 0.07;
    if (u.kind === 'sword') g.add(box(0.06, 0.55, 0.06, 0xdfe6ee, hand, 0.68, 0.12), box(0.28, 0.1, 0.28, 0x9aa0a8, 0, 0.93, 0));
    if (u.kind === 'archer') g.add(box(0.05, 0.6, 0.05, 0x6b4423, hand, 0.55, 0.15), box(0.28, 0.14, 0.28, 0x2f6b34, 0, 0.93, 0));
    if (u.kind === 'breaker') g.add(box(0.08, 0.7, 0.08, 0x6b4423, hand, 0.6, 0.1), box(0.34, 0.24, 0.24, 0x44474d, hand, 0.98, 0.1));
    g.scale.setScalar(1.15);
    g.rotation.y = u.team === 0 ? Math.PI / 2 : -Math.PI / 2;
    scene.add(g);
    return g;
  }

  const arrowGeo = new THREE.BoxGeometry(0.05, 0.05, 0.45);
  const ballGeo = new THREE.SphereGeometry(0.25, 12, 8);
  const arrowMat = mat(0x3a2a18);
  const ballMat = mat(0x15171b);
  const shots = new Map();
  const particles = [];
  const bit = new THREE.BoxGeometry(0.14, 0.14, 0.14);

  function burst(e) {
    const color = e.type === 'boom' ? 0xff8a2a : e.type === 'break' ? 0x9b7a52 : 0xffffff;
    const count = e.type === 'boom' ? 30 : e.type === 'break' ? 14 : 3;
    const m = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < count; i++) {
      const p = new THREE.Mesh(bit, m);
      p.position.set(e.x, e.y, e.z);
      const s = e.type === 'boom' ? 6 : 2.5;
      p.userData = { v: new THREE.Vector3((Math.random() - 0.5) * s, Math.random() * s, (Math.random() - 0.5) * s), life: 0.5 + Math.random() * 0.4 };
      scene.add(p);
      particles.push(p);
    }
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
  function view(which) {
    const narrow = camera.aspect < 1;
    if (which === 'field') {
      orbit.target.set(COLS / 2, 0, ROWS / 2);
      orbit.yaw = narrow ? -Math.PI / 2 : 0;
      orbit.pitch = 0.9;
      orbit.distance = narrow ? 42 : 27;
    } else {
      orbit.target.set(which === 0 ? ZONE / 2 : COLS - ZONE / 2, 0, ROWS / 2);
      orbit.yaw = which === 0 ? -Math.PI / 2 : Math.PI / 2;
      orbit.pitch = 1.0;
      orbit.distance = narrow ? 30 : 17;
      // keep the base above the build panel on tall screens
      if (narrow) orbit.target.x += which === 0 ? -6 : 6;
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
    for (const m of unitMeshes.values()) scene.remove(m);
    unitMeshes.clear();
    for (const m of shots.values()) scene.remove(m);
    shots.clear();
  }

  // hidden: team whose build is secret right now; aim: {team, yaw, pitch} in first person
  function draw(g, dt, { hidden = -1, aim = null } = {}) {
    syncBlocks(g, hidden);

    const seen = new Set();
    for (const u of g.units) {
      if (g.phase === 'build' && u.team === hidden) continue;
      let m = unitMeshes.get(u.id);
      if (!m) unitMeshes.set(u.id, (m = makeUnit(u)));
      seen.add(u.id);
      m.position.set(u.x, u.y, u.z);
      if (u.face !== undefined) m.rotation.y = u.face;
    }
    for (const [id, m] of unitMeshes) {
      if (!seen.has(id)) {
        scene.remove(m);
        unitMeshes.delete(id);
      }
    }

    const live = new Set(g.projectiles);
    for (const p of g.projectiles) {
      let m = shots.get(p);
      if (!m) {
        m = new THREE.Mesh(p.type === 'ball' ? ballGeo : arrowGeo, p.type === 'ball' ? ballMat : arrowMat);
        shots.set(p, m);
        scene.add(m);
      }
      m.position.set(p.x, p.y, p.z);
      if (p.dir) m.lookAt(p.x + p.dir.x, p.y + p.dir.y, p.z + p.dir.z);
    }
    for (const [p, m] of shots) {
      if (!live.has(p)) {
        scene.remove(m);
        shots.delete(p);
      }
    }

    treasures.forEach((mesh, t) => {
      const tr = g.teams[t].treasure;
      const atHome = tr.carrier === null && !tr.dropped;
      // at home the chest sits in front of the keep door so it can be seen
      mesh.position.set(atHome ? tr.x + (t === 0 ? 1.8 : -1.8) : tr.x, tr.carrier === null ? 0.2 : 1.45, tr.z);
    });

    for (const e of g.events) if (e.type === 'boom' || e.type === 'break' || e.type === 'hit') burst(e);
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.userData.v.y -= 9 * dt;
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
    renderer.render(scene, camera);
    keeps.forEach((k) => (k.group.visible = true));
  }

  return { draw, view, rotate, zoom, pan, pick, reset };
}
