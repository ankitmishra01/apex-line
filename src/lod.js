// Vehicle level of detail for Low graphics. Twelve cars or bikes double the vehicle draw calls, and the
// shadow pass draws them all again, so on Low:
//   - only the NEAR_SHADOWS vehicles nearest the camera cast shadows;
//   - beyond FAR metres the small parts (meshes under SMALL_R: nuts, valves, gloves, lights, mirrors,
//     levers ...) are hidden: at that range they are a pixel or two. Bodies, wheels and riders stay.
// Level 'full' (menu, replay, podium) draws everything; Medium and High trim shadows only (see MINOR_D, SHADOW_D). Call once a frame BEFORE the vehicles' mesh updates: a part
// this restores is then re-hidden at once by the update if the update manages it (wheel valve, spokes, wing).
// Medium and High while racing: small parts (radius < SHADOW_R) cast only on vehicles within MINOR_D metres, and
// a vehicle beyond SHADOW_D casts none. There it falls in High's far shadow cascade (about 8 cm a texel: a car's
// shadow is a few pixels, a mirror's nothing) or outside Medium's shadow box altogether, but each of its ~20
// parts was another draw call in the shadow pass (High's second cascade cost ~15% of the frame rate).
export const LOD = { FAR: 120, NEAR_SHADOWS: 3, MINOR_D: 45, SHADOW_D: 80,   // PERF: 4 -> 3
   SMALL_R: 0.2, SHADOW_R: 0.3 };   // PERF SHADOW_R: on Low only parts at least this big cast shadows   // SMALL_R: bounding radius (m) of a "small" part

function prep(root) {
  const ud = root.userData;
  if (ud._lod) return ud._lod;
  const casters = [], small = [], minor = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.castShadow) casters.push(o);
    const g = o.geometry;
    if (!g) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const r = g.boundingSphere.radius * Math.max(o.scale.x, o.scale.y, o.scale.z);
    if (r < LOD.SMALL_R) small.push(o);
    if (o.castShadow && r < LOD.SHADOW_R) minor.push(o);   // PERF
  });
  ud._lod = { casters, small, minor, hidden: new Set(), shadows: true, minorShadows: true, far: false };
  return ud._lod;
}

const order = [];
export function vehicleLod(meshes, camera, level) {
  const low = level === 'low';
  const cx = camera.position.x, cz = camera.position.z;
  order.length = 0;
  for (const m of meshes) {
    if (!m) continue;
    const L = prep(m);
    L.d = Math.hypot(m.position.x - cx, m.position.z - cz);
    order.push(m);
  }
  if (low) order.sort((a, b) => a.userData._lod.d - b.userData._lod.d);
  order.forEach((m, k) => {
    const L = m.userData._lod;
    const shadows = low ? k < LOD.NEAR_SHADOWS : level === 'full' || L.d < LOD.SHADOW_D;
    if (shadows !== L.shadows) { L.shadows = shadows; for (const o of L.casters) o.castShadow = shadows; L.minorShadows = shadows; }
    // PERF: on Low the small parts (radius < SHADOW_R) never cast: a 1024 shadow map cannot show them
    const minorShadows = shadows && !low && (level === 'full' || L.d < LOD.MINOR_D);
    if (minorShadows !== L.minorShadows) { L.minorShadows = minorShadows; for (const o of L.minor) o.castShadow = minorShadows; }
    const far = low && L.d > LOD.FAR;
    if (far) {
      for (const o of L.small) if (o.visible) { o.visible = false; L.hidden.add(o); }
    } else if (L.hidden.size) {
      for (const o of L.hidden) o.visible = true;   // the mesh update that follows re-hides the parts it manages
      L.hidden.clear();
    }
    L.far = far;
  });
}

// Debug / tests: how many vehicles are drawn simplified and how many cast shadows.
export function lodStats(meshes) {
  let far = 0, shadows = 0, hidden = 0;
  for (const m of meshes) { const L = m?.userData._lod; if (!L) continue; far += L.far; shadows += L.shadows; hidden += L.hidden.size; }
  return { far, shadows, hidden };
}
