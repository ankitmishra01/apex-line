// Post-race podium: three steps in the pit lane (or beside the start straight), the top three on them,
// a confetti burst in the drivers' colours and a slow camera swing. Cheap: a handful of boxes, one
// InstancedMesh of paper bits (fewer on Low) and canvas-texture numbers.
// The drivers stand beside their cars, helmets off, and celebrate (celebrate.js); the camera cuts between a
// wide shot and close-ups of each driver's face.
//   const pod = createPodium(scene, world.podium, { colors, count, drivers, calm })
//     drivers: [{ livery, player, name, kind }] in finishing order (optional: no figures without it)
//   pod.poses(top3)  -> [{x, z, h, airY}] where to put each car (P1, P2, P3)
//   pod.update(dt, figDt)   pod.camera(camera, t, reduced)   pod.celebration   pod.dispose()
import * as THREE from '../vendor/three.module.js';
import { createCelebration } from './celebrate.js';

const STEP_H = [1.5, 1.05, 0.7];           // P1, P2, P3
const STEP_W = 5.2, STEP_D = 6.4;

function numberTex(txt, bg, fg) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 128, 128);
  x.fillStyle = fg; x.font = 'bold 96px "DIN Condensed", "Bahnschrift", Arial, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createPodium(scene, spot, { colors = [0xff6a13], count = 400, drivers = null, calm = false } = {}) {
  const g = new THREE.Group();
  const { x, z, tx, tz, nx, nz, o } = spot;
  // f: direction the podium faces (toward the track); along: the steps line up along the track
  const fx = -o * nx, fz = -o * nz, ax = tx, az = tz;
  g.position.set(x, 0, z);
  g.rotation.y = -Math.atan2(fz, fx);          // local +x = facing direction, local z = along the track
  scene.add(g);
  const mats = [];
  const stepMat = new THREE.MeshStandardMaterial({ color: 0xe9edf2, roughness: 0.6 }); mats.push(stepMat);
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xffb21f, roughness: 0.5, emissive: 0x4a2a00 }); mats.push(trimMat);
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x1c2532, roughness: 0.85 }); mats.push(baseMat);
  // a low dark plinth under the three steps
  const base = new THREE.Mesh(new THREE.BoxGeometry(STEP_D + 1.4, 0.18, STEP_W * 3 + 1.6), baseMat);
  base.position.y = 0.09; base.receiveShadow = true; g.add(base);
  // slots: P2 on the left (seen from the track), P1 in the middle, P3 on the right
  const slotZ = [0, STEP_W, -STEP_W];          // local +z is the viewer's left
  const geos = [];
  for (let k = 0; k < 3; k++) {
    const h = STEP_H[k];
    const geo = new THREE.BoxGeometry(STEP_D, h, STEP_W - 0.08); geos.push(geo);
    const m = new THREE.Mesh(geo, stepMat);
    m.position.set(0, 0.18 + h / 2, slotZ[k]); m.castShadow = m.receiveShadow = true; g.add(m);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, STEP_W - 0.1), trimMat);
    trim.position.set(STEP_D / 2 + 0.03, 0.18 + h - 0.12, slotZ[k]); g.add(trim);
    const tex = numberTex(String(k + 1), '#e9edf2', k === 0 ? '#c98700' : '#1c2532');
    const numMat = new THREE.MeshBasicMaterial({ map: tex }); mats.push(numMat);
    const num = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(0.9, h * 0.7), Math.min(0.9, h * 0.7)), numMat);
    num.position.set(STEP_D / 2 + 0.01, 0.18 + h * 0.45, slotZ[k]); num.rotation.y = Math.PI / 2; g.add(num);
  }
  // backboard: a tall amber-edged panel behind the steps
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.2, STEP_W * 3 + 1.2), baseMat);
  board.position.set(-STEP_D / 2 - 0.6, 2.1, 0); board.castShadow = true; g.add(board);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, STEP_W * 3 + 1.2), trimMat);
  edge.position.set(-STEP_D / 2 - 0.6, 4.2, 0); g.add(edge);

  // confetti: small paper bits that flutter down; recycled at the top
  const N = count;
  const paper = new THREE.PlaneGeometry(0.16, 0.09);
  const pMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }); mats.push(pMat);
  const conf = new THREE.InstancedMesh(paper, pMat, N);
  conf.frustumCulled = false;
  const palette = [...colors.map((c) => new THREE.Color(c)), new THREE.Color(0xffb21f), new THREE.Color(0xffffff), new THREE.Color(0xffe27a)];
  const P = new Float32Array(N * 7);   // x y z vy phase spin speed
  const rnd = (a, b) => a + Math.random() * (b - a);
  const respawn = (i, first) => {
    P[i * 7] = rnd(-STEP_D, STEP_D * 0.5);   // not in front of the close-up camera P[i * 7 + 1] = first ? rnd(2, 16) : rnd(11, 16); P[i * 7 + 2] = rnd(-STEP_W * 2, STEP_W * 2);
    P[i * 7 + 3] = rnd(0.7, 1.5); P[i * 7 + 4] = rnd(0, 6.28); P[i * 7 + 5] = rnd(2, 7); P[i * 7 + 6] = rnd(0.6, 1.6);
  };
  const tmpC = new THREE.Color();
  for (let i = 0; i < N; i++) {
    respawn(i, true);
    tmpC.copy(palette[i % palette.length]).multiplyScalar(i % 7 === 0 ? 2.2 : 1);    // a few bright bits sparkle under bloom
    conf.setColorAt(i, tmpC);
  }
  g.add(conf);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  let time = 0, burst = 1, drawn = false;

  // world position of a local point
  const toWorld = (lx, ly, lz) => {
    const c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y);
    return new THREE.Vector3(x + lx * c + lz * s, ly, z - lx * s + lz * c);
  };
  const lzW = toWorld(0, 0, 1).sub(toWorld(0, 0, 0));          // world direction of local +z

  // the drivers: beside their cars on the side toward the winner's step (P1 toward P2), a little ahead of the
  // car's middle; the helmet sits on the step on the far side of their feet
  let cel = null;
  const standAt = [];
  if (drivers && drivers.length) {
    const sideOf = [1, -1, 1];
    const halfW = (d) => (d.kind === 'bike' ? 0.45 : d.kind === 'truck' ? 1.3 : 1.05);
    const list = drivers.slice(0, 3).map((d, k) => {
      const off = Math.min(STEP_W / 2 - 0.36, halfW(d) + 0.55);
      const p = { ...d, x: 0.9, y: 0.18 + STEP_H[k], z: slotZ[k] + sideOf[k] * off, side: sideOf[k] };
      standAt.push(p);
      return p;
    });
    for (const p of list) p.winnerAt = [list[0].x, list[0].z];
    cel = createCelebration(g, list, { calm });
  }
  // shot list after the opening wide shot: close-ups (who = finishing position) and wide shots (-1).
  // The player's driver comes first when on the podium; second place early enough to catch the rueful moment.
  const n = standAt.length;
  const you = drivers ? drivers.slice(0, 3).findIndex((d) => d.player) : -1;
  const order = you > 0 ? [you, 0, ...[1, 2].filter((k) => k !== you)] : [0, 1, 2];
  const shots = [{ who: -1, d: 2.2 }];
  for (const k of order) if (k < n) shots.push({ who: k, d: k === 0 ? 4.2 : 3.4 });
  shots.push({ who: -1, d: 4.5 });
  if (n) shots.push({ who: you >= 0 ? you : 0, d: 3.6 }, { who: -1, d: 3.5 });
  const loopFrom = 1;
  const shotAt = (t) => {
    let a = 0, i = 0;
    while (t >= a + shots[i].d) { a += shots[i].d; i++; if (i >= shots.length) i = loopFrom; }
    return { ...shots[i], i, start: a };
  };
  const _b = new THREE.Vector3();
  return {
    group: g,
    // where each finisher stands, facing the track
    poses(n = 3) {
      const out = [];
      for (let k = 0; k < Math.min(3, n); k++) {
        const w = toWorld(-0.2, 0, slotZ[k]);
        out.push({ x: w.x, z: w.z, h: Math.atan2(fz, fx), airY: 0.18 + STEP_H[k] });
      }
      return out;
    },
    centre: toWorld(0, 1.6, 0),
    facing: new THREE.Vector3(fx, 0, fz),
    along: new THREE.Vector3(ax, 0, az),
    // camera: starts wide from the track, swings slowly in an arc in front of the podium
    camera(camera, t, reduced) {
      if (cel && !reduced) {
        const sh = shotAt(t);
        if (sh.who >= 0 && cel.figures[sh.who]) {
          // close-up: a three-quarter view from the driver's open side, framing feet to raised fists; a slow push in
          const f = cel.figures[sh.who], st = standAt[sh.who], u = Math.min(1, (t - sh.start) / sh.d);
          f.root.parent.localToWorld(_b.set(st.x, st.y, st.z));
          const side = st.side * (sh.i % 2 ? 1 : 0.6);
          const dist = 4.3 - 0.7 * u;
          const air = f.root.position.y - st.y;
          camera.position.set(_b.x + fx * dist + lzW.x * side * 1.3, _b.y + 1.65 + air * 0.4, _b.z + fz * dist + lzW.z * side * 1.3);
          camera.lookAt(_b.x, _b.y + 1.42 + air * 0.75, _b.z);
          camera.fov = 36; camera.updateProjectionMatrix();
          return;
        }
      }
      const ctr = toWorld(0, 1.7, 0);
      const swing = reduced ? 0.3 : Math.sin(t * 0.2) * 0.6;
      const r = reduced ? 23 : 32 - Math.min(9, t * 1.2);
      const dx = fx * Math.cos(swing) + ax * Math.sin(swing);   // in the plane of facing/along
      const dz = fz * Math.cos(swing) + az * Math.sin(swing);
      camera.position.set(ctr.x + dx * r, 5.5 + (reduced ? 0 : Math.max(0, 6 - t * 1.2)), ctr.z + dz * r);
      camera.lookAt(ctr.x, 1.7, ctr.z);
      camera.fov = 36; camera.updateProjectionMatrix();
    },
    update(dt, figDt = dt) {
      cel?.update(figDt);
      if (!(dt > 0) && drawn) return;         // frozen (reduced motion): keep the first frame's confetti
      drawn = true;
      time += dt; burst = Math.max(0.15, burst - dt * 0.08);
      for (let i = 0; i < N; i++) {
        const b = i * 7;
        P[b + 1] -= P[b + 3] * dt;
        P[b + 4] += P[b + 5] * dt;
        const sway = Math.sin(P[b + 4]) * 0.6 * P[b + 6];
        if (P[b + 1] < 0.2) { if (Math.random() < burst + 0.25) respawn(i, false); else P[b + 1] = -50; }
        V.set(P[b] + Math.sin(P[b + 4] * 0.5) * 0.4, P[b + 1], P[b + 2] + Math.cos(P[b + 4] * 0.7) * 0.4);
        E.set(P[b + 4], P[b + 4] * 0.7, sway);
        Q.setFromEuler(E);
        M.compose(V, Q, S);
        conf.setMatrixAt(i, M);
      }
      conf.instanceMatrix.needsUpdate = true;
    },
    get celebration() { return cel; },
    setVisible(v) { g.visible = v; },
    dispose() {
      cel?.dispose();
      scene.remove(g);
      conf.dispose();
      g.traverse((m) => m.geometry?.dispose());
      mats.forEach((m) => { m.map?.dispose(); m.dispose(); });
    },
  };
}
