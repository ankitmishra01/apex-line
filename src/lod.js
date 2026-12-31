// Vehicle level of detail for Low graphics. Twelve cars or bikes double the vehicle draw calls, and the
// shadow pass draws them all again, so on Low:
//   - only the NEAR_SHADOWS vehicles nearest the camera cast shadows;
//   - beyond FAR metres the small parts (meshes under SMALL_R: nuts, valves, gloves, lights, mirrors,
//     levers ...) are hidden: at that range they are a pixel or two. Bodies, wheels and riders stay.
// Medium and High draw everything. Call once a frame after the vehicles' mesh updates (they set their own
// wheel / wing / rider visibility each frame, which this then overrides for distant vehicles).
export const LOD = { FAR: 120, NEAR_SHADOWS: 4, SMALL_R: 0.2 };   // SMALL_R: bounding radius (m) of a "small" part

function prep(root) {
  const ud = root.userData;
  if (ud._lod) return ud._lod;
  const casters = [], small = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.castShadow) casters.push(o);
    const g = o.geometry;
    if (!g) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const r = g.boundingSphere.radius * Math.max(o.scale.x, o.scale.y, o.scale.z);
    if (r < LOD.SMALL_R) small.push(o);
  });
  ud._lod = { casters, small, hidden: new Set(), shadows: true, far: false };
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
    const shadows = !low || k < LOD.NEAR_SHADOWS;
    if (shadows !== L.shadows) { L.shadows = shadows; for (const o of L.casters) o.castShadow = shadows; }
    const far = low && L.d > LOD.FAR;
    if (far) {
      for (const o of L.small) if (o.visible) { o.visible = false; L.hidden.add(o); }
    } else if (L.hidden.size) {
      for (const o of L.hidden) o.visible = true;   // the mesh updates re-set the parts they manage next frame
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
