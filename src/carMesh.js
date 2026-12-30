// Low-poly open-wheel single-seater built from primitives. Local +X is forward, +Y up.
import * as THREE from '../vendor/three.module.js';

const mat = (color, rough = 0.45, metal = 0.25) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

function box(w, h, d, m, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

export function buildCarMesh(livery) {
  const g = new THREE.Group();
  const body = mat(livery.main, 0.35, 0.35);
  const accent = mat(livery.accent, 0.4, 0.2);
  const carbon = mat(0x15171c, 0.6, 0.2);
  const tyre = mat(0x111111, 0.9, 0);
  const rim = mat(0x9aa0a8, 0.3, 0.8);

  // floor / plank
  g.add(box(4.4, 0.08, 1.5, carbon, -0.2, 0.14, 0));
  // monocoque and cockpit surround
  g.add(box(2.4, 0.5, 0.86, body, 0.3, 0.45, 0));
  // nose cone, tapering forward
  const noseGeo = new THREE.CylinderGeometry(0.1, 0.34, 1.75, 10);
  noseGeo.rotateZ(-Math.PI / 2);
  noseGeo.scale(1, 0.55, 1);
  const nose = new THREE.Mesh(noseGeo, body);
  nose.position.set(2.3, 0.36, 0); nose.castShadow = true;
  g.add(nose);
  g.add(box(0.95, 0.06, 0.3, accent, 2.35, 0.5, 0)); // nose stripe
  // front wing: two elements and endplates
  const fw = new THREE.Group(); fw.position.set(2.7, 0.12, 0);
  fw.add(box(0.5, 0.05, 2.05, carbon, 0.25, 0, 0));
  fw.add(box(0.32, 0.05, 1.9, accent, 0.12, 0.1, 0));
  for (const s of [-1, 1]) fw.add(box(0.6, 0.28, 0.04, carbon, 0.2, 0.08, s * 1.03));
  g.add(fw);
  // sidepods
  for (const s of [-1, 1]) {
    g.add(box(1.7, 0.48, 0.42, body, -0.15, 0.4, s * 0.62));
    g.add(box(0.12, 0.34, 0.34, carbon, 0.72, 0.42, s * 0.62)); // radiator inlet
  }
  // engine cover and airbox / roll hoop
  const cover = box(1.9, 0.55, 0.5, body, -1.25, 0.62, 0);
  g.add(cover);
  g.add(box(1.9, 0.08, 0.12, accent, -1.25, 0.92, 0));
  g.add(box(0.45, 0.42, 0.34, body, -0.45, 1.02, 0));
  g.add(box(0.12, 0.2, 0.2, carbon, -0.2, 1.08, 0)); // intake
  // cockpit opening, driver helmet
  g.add(box(0.75, 0.1, 0.52, carbon, 0.45, 0.72, 0));
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), mat(livery.helmet, 0.3, 0.3));
  helmet.position.set(0.25, 0.9, 0); helmet.castShadow = true;
  g.add(helmet);
  // halo: a flat loop around the cockpit with a centre strut
  const haloGeo = new THREE.TorusGeometry(0.42, 0.035, 6, 20, Math.PI);
  haloGeo.rotateX(Math.PI / 2); haloGeo.rotateY(Math.PI / 2); // flat arc, open to the rear
  const halo = new THREE.Mesh(haloGeo, carbon);
  halo.position.set(0.1, 1.02, 0);
  g.add(halo);
  const strut = box(0.5, 0.04, 0.05, carbon, 0.62, 0.92, 0);
  strut.rotation.z = -0.35;
  g.add(strut);
  // rear wing
  g.add(box(0.42, 0.06, 1.45, carbon, -2.45, 0.98, 0));
  g.add(box(0.26, 0.05, 1.45, accent, -2.32, 1.1, 0));
  for (const s of [-1, 1]) g.add(box(0.7, 0.62, 0.04, body, -2.4, 0.8, s * 0.74));
  g.add(box(0.12, 0.5, 0.1, carbon, -2.3, 0.6, 0)); // pylon
  // rear light
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x551010, emissive: 0xff1a1a, emissiveIntensity: 0.6 });
  const light = box(0.04, 0.12, 0.22, lightMat, -2.68, 0.55, 0);
  g.add(light);

  // wheels: pivot (steer) -> spinner (roll)
  const wheels = [];
  const mkWheel = (x, z, r, w, front) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, r, z);
    const spin = new THREE.Group();
    const tGeo = new THREE.CylinderGeometry(r, r, w, 22); tGeo.rotateX(Math.PI / 2);
    const t = new THREE.Mesh(tGeo, tyre); t.castShadow = true;
    const rGeo = new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.02, 12); rGeo.rotateX(Math.PI / 2);
    const rm = new THREE.Mesh(rGeo, rim);
    const sGeo = new THREE.BoxGeometry(r * 1.1, 0.06, w + 0.04);
    const spoke = new THREE.Mesh(sGeo, carbon);
    spin.add(t, rm, spoke);
    pivot.add(spin);
    g.add(pivot);
    // suspension arms to the body
    const arm = box(0.06, 0.04, Math.abs(z) - 0.4, carbon, x, r + 0.05, z / 2 + Math.sign(z) * 0.2);
    g.add(arm);
    wheels.push({ pivot, spin, front });
  };
  mkWheel(1.75, 0.98, 0.35, 0.36, true);
  mkWheel(1.75, -0.98, 0.35, 0.36, true);
  mkWheel(-1.75, 0.95, 0.38, 0.46, false);
  mkWheel(-1.75, -0.95, 0.38, 0.46, false);

  g.userData.wheels = wheels;
  g.userData.frontWing = fw;
  g.userData.rearLight = lightMat;
  return g;
}

export function updateCarMesh(mesh, c) {
  mesh.position.set(c.x, c.airY || 0, c.z);
  mesh.rotation.y = -c.h;
  for (const w of mesh.userData.wheels) {
    if (w.front) w.pivot.rotation.y = -c.steer;
    w.spin.rotation.z = -c.wheelRot;
  }
  const d = mesh.userData;
  const wd = c.wingDamage || 0;
  d.frontWing.visible = wd < 0.9;
  d.frontWing.rotation.z = -wd * 0.35;          // a damaged wing droops
  d.frontWing.rotation.x = wd * 0.25;
  d.rearLight.emissiveIntensity = (c.input?.brake || 0) > 0.1 ? 3.5 : 0.6;
}
