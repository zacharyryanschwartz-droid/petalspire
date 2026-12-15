// Petalspire: the cozy look of the Vegetable Garden and the Farm — procedural low-poly scenery only (no images).
// Trees, fences, flowers and grass tufts are InstancedMeshes (a handful of draw calls), so it stays light on iPhone.
// Palette: sage #B7D4B5 · blush #F7C5C5 · honey #F5D07A · moss #3D5A40 · sky mist #C8E0E8 · cream #FFF9F0.
import * as THREE from 'three';

export const PAL = { sage: '#B7D4B5', blush: '#F7C5C5', honey: '#F5D07A', moss: '#3D5A40', mist: '#C8E0E8', cream: '#FFF9F0' };
const WOOD = { post: '#8E6040', rail: '#B07D52', plank: '#B58656', plankD: '#A47A55', trim: '#D9B684', soil: '#5E4332', soilL: '#7A5A3E', trunk: '#8E6A4E' };

const mats = new Map();
const mat = (c, o = {}) => { const k = c + JSON.stringify(o); if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true, ...o })); return mats.get(k); };
const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; };
const box = (w, h, d, c, x, y, z, o) => { const m = mesh(new THREE.BoxGeometry(w, h, d), mat(c, o), x, y, z); return m; };
const cyl = (r0, r1, h, c, x, y, z, seg = 8, o) => mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat(c, o), x, y, z);
const ball = (r, c, x, y, z, o) => mesh(new THREE.IcosahedronGeometry(r, 0), mat(c, o), x, y, z);
const shade = (o, cast = true, recv = false) => { o.traverse((c) => { if (c.isMesh) { c.castShadow = cast; c.receiveShadow = recv; } }); return o; };
function rng(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

// join several geometries into one (positions + normals only), so a tuft or a flower is one instance
function merge(parts) {
  const pos = [], nor = [];
  for (const g0 of parts) { const g = g0.index ? g0.toNonIndexed() : g0; g.computeVertexNormals(); pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1))); return g; };

const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
// items: { x, y, z, ry, s | sx sy sz, color }
function inst(geo, m, items, cast = false, recv = false) {
  const im = new THREE.InstancedMesh(geo, m, Math.max(1, items.length)); im.count = items.length;
  items.forEach((it, i) => { _e.set(it.rx || 0, it.ry || 0, it.rz || 0); _q.setFromEuler(_e); _v.set(it.x, it.y || 0, it.z); const s = it.s || 1; _s.set(it.sx ?? s, it.sy ?? s, it.sz ?? s); _m4.compose(_v, _q, _s); im.setMatrixAt(i, _m4); if (it.color) im.setColorAt(i, _c.set(it.color)); });
  im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.castShadow = cast; im.receiveShadow = recv; im.frustumCulled = false; return im;
}

// ---------- shared geometry ----------
const canopyGeo = (() => { const g = new THREE.SphereGeometry(1, 12, 9), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p, i); const k = 1 + (Math.sin(v.x * 5.1 + v.y * 3.3) * Math.cos(v.z * 4.7 - v.y * 2.1)) * 0.16; p.setXYZ(i, v.x * k, v.y * k * 0.88, v.z * k); }
  g.computeVertexNormals(); return g; })();
const trunkGeo = (() => { const g = new THREE.CylinderGeometry(0.12, 0.2, 1.6, 7); g.translate(0, 0.8, 0); return g; })();
const tuftGeo = merge([at(new THREE.ConeGeometry(0.05, 0.34, 4), 0, 0.17, 0, 0.0, 0, 0.0), at(new THREE.ConeGeometry(0.045, 0.26, 4), 0.07, 0.13, 0.02, 0, 0, -0.38), at(new THREE.ConeGeometry(0.045, 0.28, 4), -0.07, 0.14, -0.02, 0, 0, 0.4), at(new THREE.ConeGeometry(0.04, 0.22, 4), 0.01, 0.11, 0.07, 0.4, 0, 0)]);
const stemGeo = (() => { const g = new THREE.CylinderGeometry(0.012, 0.014, 0.3, 4); g.translate(0, 0.15, 0); return g; })();
const bloomGeo = merge([at(new THREE.IcosahedronGeometry(0.085, 0), 0, 0.31, 0), at(new THREE.IcosahedronGeometry(0.05, 0), 0.07, 0.27, 0.03), at(new THREE.IcosahedronGeometry(0.05, 0), -0.06, 0.26, -0.04)]);
const flatDisc = (() => { const g = new THREE.CircleGeometry(1, 9); g.rotateX(-Math.PI / 2); return g; })();
const postGeo = new THREE.BoxGeometry(0.15, 0.95, 0.15), railGeo = new THREE.BoxGeometry(1, 0.075, 0.06);
const rockGeo = new THREE.DodecahedronGeometry(0.16, 0);

const TREE_COLS = ['#8FB487', '#A3C49A', '#7FA47D', '#B7D4B5', '#9DBF8F', '#F4C3C3', '#F7C5C5', '#B7D4B5'];

// a fence along a line, with a gap (a gate) where a pass-through is needed. Returns the post / rail items.
function fenceLine(posts, rails, x1, z1, x2, z2, gap) {
  const len = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(len / 1.9)), ang = Math.atan2(-(z2 - z1), x2 - x1);
  for (let i = 0; i <= n; i++) { const t = i / n, x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t; if (gap && Math.abs(x - gap.x) < gap.w && Math.abs(z - gap.z) < 1) continue; posts.push({ x, y: 0.47, z, ry: ang }); }
  for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n, ax = x1 + (x2 - x1) * t0, az = z1 + (z2 - z1) * t0, bx = x1 + (x2 - x1) * t1, bz = z1 + (z2 - z1) * t1, mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (gap && Math.abs(mx - gap.x) < gap.w && Math.abs(mz - gap.z) < 1) continue; const l = Math.hypot(bx - ax, bz - az);
    for (const y of [0.36, 0.7]) rails.push({ x: mx, y, z: mz, ry: ang, sx: l }); }
}

// a pitched roof: two slabs meeting in a ridge (along x), width w across, rise h
function roof(w, h, len, c, overhang = 0.18) {
  const g = new THREE.Group(), half = w / 2 + overhang, a = Math.atan2(h, w / 2), slope = Math.hypot(half, h * (half / (w / 2)));
  for (const s of [-1, 1]) { const slab = box(len + overhang * 2, 0.09, slope, c, 0, h / 2, s * half / 2); slab.rotation.x = s * a; g.add(slab); }
  g.add(box(len + overhang * 2, 0.1, 0.12, WOOD.post, 0, h + 0.02, 0));
  return g;
}
function gableEnds(w, h, len, c) { const g = new THREE.Group(); const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(0, h); sh.closePath();
  for (const s of [-1, 1]) { const m = mesh(new THREE.ShapeGeometry(sh), mat(c, { side: THREE.DoubleSide }), s * (len / 2 + 0.005), 0, 0); m.rotation.y = Math.PI / 2; g.add(m); } return g; }

// ---------- individual pieces ----------
export function bedMesh() {   // Vegetable Garden: a raised wooden bed with soil
  const g = new THREE.Group(), W = 3.5, H = 0.4, T = 0.12;
  g.add(box(W - 0.2, H - 0.12, W - 0.2, WOOD.soil, 0, 0.19, 0));
  g.add(box(W - 0.34, 0.05, W - 0.34, WOOD.soilL, 0, H - 0.07, 0));   // the loose, dark topsoil
  for (const s of [-1, 1]) {
    g.add(box(W, 0.2, T, WOOD.plank, 0, 0.11, s * (W / 2 - T / 2))); g.add(box(W, 0.2, T, WOOD.plankD, 0, 0.31, s * (W / 2 - T / 2)));
    g.add(box(T, 0.2, W - T * 2, WOOD.plank, s * (W / 2 - T / 2), 0.11, 0)); g.add(box(T, 0.2, W - T * 2, WOOD.plankD, s * (W / 2 - T / 2), 0.31, 0));
    g.add(box(W + 0.1, 0.05, 0.2, WOOD.trim, 0, 0.43, s * (W / 2 - 0.08))); g.add(box(0.2, 0.05, W - 0.2, WOOD.trim, s * (W / 2 - 0.08), 0.43, 0));
    for (const t of [-1, 1]) g.add(box(0.2, 0.5, 0.2, WOOD.post, s * (W / 2 - 0.06), 0.25, t * (W / 2 - 0.06)));
  }
  const r = rng(Math.floor(Math.random() * 1e6) + 1);
  for (let i = 0; i < 9; i++) g.add(ball(0.06 + r() * 0.05, i % 3 ? WOOD.soil : '#8A6545', (r() - 0.5) * 3, 0.36, (r() - 0.5) * 3));
  return shade(g, true, true);
}
export function rowMesh(len) {   // Farm: a ploughed ridge with a grassy verge, long enough for the 8 plants
  const g = new THREE.Group();
  g.add(box(len + 0.4, 0.05, 1.05, '#8FB075', 0, 0.025, 0));   // grass verge
  g.add(box(len + 0.3, 0.1, 0.8, '#7A5A3E', 0, 0.09, 0));
  const ridge = mesh(new THREE.CylinderGeometry(0.34, 0.46, len + 0.2, 6), mat(WOOD.soil), 0, 0.14, 0); ridge.rotation.z = Math.PI / 2; ridge.scale.set(0.55, 1, 1); g.add(ridge);
  for (const dz of [-0.36, 0.36]) g.add(box(len + 0.2, 0.05, 0.1, '#9A7452', 0, 0.115, dz));
  return shade(g, false, true);
}
export function cottageMesh() {   // the Kitchen (Vegetable Garden station): a little cream cottage, not a stand
  const g = new THREE.Group(); g.scale.setScalar(0.92);
  g.add(box(2.2, 0.16, 1.4, '#CDB083', 0, 0.08, 0));                                           // stone step / base
  g.add(box(2.0, 1.1, 1.2, PAL.cream, 0, 0.71, 0));                                            // walls
  for (const x of [-0.95, 0.95]) g.add(box(0.1, 1.1, 1.25, WOOD.plank, x, 0.71, 0));             // timber corners
  g.add(box(2.05, 0.08, 1.25, WOOD.plank, 0, 0.3, 0));
  const r = roof(1.2, 0.62, 2.0, PAL.sage, 0.2); r.position.y = 1.26; g.add(r);
  g.add(lift(gableEnds(1.2, 0.62, 2.0, PAL.cream), 1.26));
  g.add(box(0.34, 0.75, 0.34, '#D8CFC0', 0.62, 1.9, -0.18));  g.add(box(0.42, 0.08, 0.42, '#C7BEAF', 0.62, 2.3, -0.18));   // chimney
  g.add(box(0.46, 0.9, 0.06, PAL.moss, -0.5, 0.61, 0.62)); g.add(box(0.5, 0.06, 0.1, WOOD.trim, -0.5, 1.1, 0.64));     // door
  g.add(ball(0.035, PAL.honey, -0.34, 0.62, 0.67));
  g.add(box(0.62, 0.5, 0.05, PAL.mist, 0.55, 0.78, 0.62)); g.add(box(0.7, 0.06, 0.08, WOOD.trim, 0.55, 0.5, 0.65)); g.add(box(0.7, 0.06, 0.08, WOOD.trim, 0.55, 1.06, 0.65));
  for (const x of [0.2, 0.9]) g.add(box(0.12, 0.5, 0.05, PAL.blush, x, 0.78, 0.65));          // shutters
  g.add(box(0.8, 0.14, 0.2, WOOD.plankD, 0.55, 0.45, 0.76));                                    // window box
  for (let i = 0; i < 5; i++) g.add(ball(0.07, i % 2 ? PAL.blush : PAL.honey, 0.28 + i * 0.13, 0.58, 0.76)); for (let i = 0; i < 4; i++) g.add(ball(0.06, '#8FB487', 0.34 + i * 0.13, 0.53, 0.78));
  // a little bench of jars beside the door
  g.add(box(0.9, 0.06, 0.32, WOOD.plank, -0.55, 0.38, 0.95)); for (const x of [-0.95, -0.15]) g.add(box(0.06, 0.34, 0.28, WOOD.post, x, 0.19, 0.95));
  g.add(cyl(0.09, 0.09, 0.2, PAL.honey, -0.8, 0.51, 0.95, 8)); g.add(cyl(0.09, 0.09, 0.22, PAL.blush, -0.58, 0.52, 0.95, 8)); g.add(cyl(0.08, 0.08, 0.18, '#E0584A', -0.38, 0.5, 0.95, 8));
  return shade(g, true, false);
}
export function barnMesh() {
  const g = new THREE.Group();
  g.add(box(4.2, 2.3, 3.2, '#E9A9A0', 0, 1.15, 0)); g.add(box(4.3, 0.12, 3.3, '#FFF9F0', 0, 0.06, 0));
  const r = roof(3.2, 1.3, 4.2, PAL.moss, 0.25); r.position.y = 2.3; g.add(r); g.add(lift(gableEnds(3.2, 1.3, 4.2, '#E9A9A0'), 2.3));
  g.add(box(1.5, 1.7, 0.06, PAL.cream, 0, 0.9, 1.63)); for (const s of [-1, 1]) { const x = box(0.07, 2.1, 0.05, '#B5836B', s * 0.0, 0.9, 1.68); x.rotation.z = s * 0.6; x.scale.y = 0.8; g.add(x); }
  g.add(box(0.06, 1.7, 0.07, '#B5836B', 0, 0.9, 1.68)); g.add(box(1.6, 0.07, 0.07, '#B5836B', 0, 1.78, 1.68));
  g.add(box(0.7, 0.6, 0.06, PAL.cream, 0, 3.0, 1.62)); g.add(box(0.5, 0.4, 0.07, '#8E6A4E', 0, 3.0, 1.64));   // hayloft window
  return shade(g, true, false);
}
export function siloMesh() {
  const g = new THREE.Group(); g.add(cyl(0.9, 0.95, 4.0, PAL.mist, 0, 2.0, 0, 14));
  for (const y of [0.9, 1.8, 2.7, 3.5]) g.add(cyl(0.96, 0.96, 0.07, '#9DB8C2', 0, y, 0, 14));
  g.add(mesh(new THREE.SphereGeometry(0.95, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(PAL.moss), 0, 4.0, 0)); g.add(box(0.55, 0.9, 0.05, WOOD.plankD, 0, 0.45, 0.93));
  return shade(g, true, false);
}
export function shedMesh() {   // veg: the tool shed
  const g = new THREE.Group();
  g.add(box(2.0, 1.45, 1.6, PAL.sage, 0, 0.72, 0)); for (let i = -4; i <= 4; i++) g.add(box(0.025, 1.45, 1.62, '#A7C5A5', i * 0.22, 0.72, 0));
  const r = roof(1.6, 0.6, 2.0, PAL.blush, 0.22); r.position.y = 1.45; g.add(r); g.add(lift(gableEnds(1.6, 0.6, 2.0, PAL.sage), 1.45));
  g.add(box(0.6, 1.0, 0.06, '#8E6A4E', -0.4, 0.5, 0.82)); g.add(box(0.5, 0.5, 0.05, PAL.mist, 0.5, 0.85, 0.82)); g.add(box(0.62, 0.07, 0.08, WOOD.trim, 0.5, 0.58, 0.85)); g.add(box(0.62, 0.07, 0.08, WOOD.trim, 0.5, 1.12, 0.85));
  g.add(box(0.7, 0.14, 0.2, WOOD.plankD, 0.5, 0.5, 0.95)); for (let i = 0; i < 5; i++) g.add(ball(0.07, i % 2 ? PAL.blush : PAL.honey, 0.22 + i * 0.14, 0.64, 0.95));
  return shade(g, true, false);
}
function wheelbarrow() {
  const g = new THREE.Group();
  const tray = box(0.8, 0.25, 0.55, PAL.sage, 0.1, 0.5, 0); tray.rotation.z = 0.08; g.add(tray);
  const w = cyl(0.22, 0.22, 0.1, WOOD.post, -0.45, 0.22, 0, 10); w.rotation.x = Math.PI / 2; g.add(w);
  for (const z of [-0.2, 0.2]) { const h = box(0.9, 0.05, 0.05, WOOD.plank, 0.65, 0.42, z * 1.4); h.rotation.z = 0.1; g.add(h); g.add(box(0.05, 0.4, 0.05, WOOD.post, 0.45, 0.2, z)); }
  for (let i = 0; i < 6; i++) g.add(ball(0.09, ['#7FB069', PAL.blush, PAL.honey, '#E0584A'][i % 4], -0.1 + (i % 3) * 0.22, 0.68, (i % 2 - 0.5) * 0.25));
  return shade(g, true, false);
}
function wateringCan() {
  const g = new THREE.Group();
  g.add(cyl(0.17, 0.2, 0.3, PAL.mist, 0, 0.15, 0, 10)); const sp = cyl(0.03, 0.045, 0.4, PAL.mist, 0.3, 0.3, 0, 6); sp.rotation.z = -0.9; g.add(sp); { const rose = cyl(0.06, 0.06, 0.04, '#9DB8C2', 0.46, 0.46, 0, 8); rose.rotation.z = -0.9; g.add(rose); }
  const h = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.02, 5, 10, Math.PI), mat('#9DB8C2')); h.position.set(-0.04, 0.33, 0); g.add(h); g.add(box(0.28, 0.03, 0.03, '#9DB8C2', 0, 0.31, 0));
  return shade(g, true, false);
}
function crates(produce) {
  const g = new THREE.Group();
  const crate = (x, y, z, ry, items) => { const c = new THREE.Group(); c.add(box(0.7, 0.4, 0.5, WOOD.plank, 0, 0.2, 0)); for (const dy of [0.1, 0.3]) c.add(box(0.74, 0.04, 0.54, WOOD.plankD, 0, dy, 0)); for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) c.add(box(0.06, 0.42, 0.06, WOOD.post, sx * 0.34, 0.21, sz * 0.24));
    items.forEach((col, i) => c.add(ball(0.1, col, -0.22 + (i % 3) * 0.22, 0.42, (Math.floor(i / 3) - 0.5) * 0.2))); c.position.set(x, y, z); c.rotation.y = ry; g.add(c); };
  crate(0, 0, 0, 0.1, produce[0]); crate(0.8, 0, 0.1, -0.15, produce[1]); crate(0.35, 0.4, 0.02, 0.2, produce[2]);
  return shade(g, true, false);
}
function hayBale(round) {
  const g = new THREE.Group();
  if (round) { const b = cyl(0.5, 0.5, 0.8, '#E3C878', 0, 0.5, 0, 12); b.rotation.x = Math.PI / 2; g.add(b); for (const z of [-0.2, 0.2]) { const s = cyl(0.51, 0.51, 0.05, '#C9A94E', 0, 0.5, z, 12); s.rotation.x = Math.PI / 2; g.add(s); } }
  else { g.add(box(0.9, 0.45, 0.5, '#E3C878', 0, 0.225, 0)); for (const x of [-0.25, 0.25]) g.add(box(0.05, 0.47, 0.52, '#B5651D', x, 0.23, 0)); }
  return shade(g, true, false);
}
function trough() { const g = new THREE.Group(); g.add(box(1.5, 0.4, 0.55, WOOD.plankD, 0, 0.2, 0)); g.add(box(1.3, 0.04, 0.35, PAL.mist, 0, 0.38, 0, { roughness: 0.2, flatShading: false })); for (const x of [-0.65, 0.65]) g.add(box(0.1, 0.3, 0.6, WOOD.post, x, 0.15, 0)); return shade(g, true, false); }
function churns() { const g = new THREE.Group(); [[0, 0, 1], [0.38, 0.1, 0.9], [0.1, 0.4, 1.05]].forEach(([x, z, s]) => { const c = new THREE.Group(); c.add(cyl(0.15, 0.17, 0.5, '#D8E0E4', 0, 0.25, 0, 10)); c.add(cyl(0.1, 0.15, 0.1, '#D8E0E4', 0, 0.55, 0, 10)); c.add(cyl(0.11, 0.11, 0.05, PAL.cream, 0, 0.62, 0, 10)); c.add(cyl(0.175, 0.175, 0.04, PAL.blush, 0, 0.3, 0, 10)); c.scale.setScalar(s); c.position.set(x, 0, z); g.add(c); }); return shade(g, true, false); }
function cart() { const g = new THREE.Group(); g.add(box(1.3, 0.3, 0.8, WOOD.plank, 0, 0.55, 0)); for (const z of [-0.4, 0.4]) g.add(box(1.3, 0.25, 0.05, WOOD.plankD, 0, 0.78, z)); for (const x of [-0.65, 0.65]) g.add(box(0.05, 0.25, 0.8, WOOD.plankD, x, 0.78, 0));
  for (const z of [-0.45, 0.45]) { const w = cyl(0.3, 0.3, 0.07, WOOD.post, 0, 0.3, z, 12); w.rotation.x = Math.PI / 2; g.add(w); } g.add(box(1.2, 0.05, 0.05, WOOD.post, 1.15, 0.45, 0)); for (let i = 0; i < 7; i++) g.add(ball(0.13, ['#7FB069', '#E3C878', PAL.blush][i % 3], -0.4 + (i % 4) * 0.28, 0.82, (i % 2 - 0.5) * 0.35)); return shade(g, true, false); }
function stack(n) { const g = new THREE.Group(); const k = [[0, 0], [0.9, 0], [0.45, 0.45]]; for (let i = 0; i < n; i++) { const b = hayBale(false); b.position.set(k[i][0] - 0.4, i === 2 ? 0.45 : 0, 0); if (i < 2) b.position.z = 0; g.add(b); } return g; }

function lift(o, y) { o.position.y = y; return o; }
function place(g, o, x, z, ry = 0, s = 1) { o.position.set(x, 0, z); o.rotation.y = ry; o.scale.setScalar(s); g.add(o); return o; }

// ---------- the whole place ----------
// loc 'veg' | 'farm'; x0 = the place's centre in world x; roadZ0 = the road's near edge. Returns a Group (world coordinates).
export function buildScenery(loc, x0, roadZ0) {
  const g = new THREE.Group(), r = rng(loc === 'farm' ? 4242 : 1717), farm = loc === 'farm';
  const FX = farm ? 11.5 : 10.5, FB = farm ? -13 : -10.5, FF = roadZ0 - 0.5, gate = { x: x0, w: 1.45, z: FF };
  // dirt paths: flat, hand-laid looking patches (instanced discs)
  const pathPts = [];
  const lay = (ax, az, bx, bz, hw, step = 0.5) => { const len = Math.hypot(bx - ax, bz - az), n = Math.ceil(len / step); for (let i = 0; i <= n; i++) { const t = i / n; pathPts.push({ x: x0 + ax + (bx - ax) * t + (r() - 0.5) * 0.25, z: az + (bz - az) * t + (r() - 0.5) * 0.25, hw }); } };
  const rects = [];   // keep-clear zones for plants and props: [x1, z1, x2, z2]
  const clear = (x1, z1, x2, z2) => rects.push([x0 + Math.min(x1, x2), Math.min(z1, z2), x0 + Math.max(x1, x2), Math.max(z1, z2)]);
  if (!farm) {
    lay(0, FF + 0.2, 0, -7.2, 0.8); lay(-9.4, 1.95, 9.4, 1.95, 0.62); lay(-9.4, -7.0, 9.4, -7.0, 0.55);
    clear(-0.9, -7.8, 0.9, FF + 0.3); clear(-9.5, 1.3, 9.5, 2.6); clear(-9.5, -7.6, 9.5, -6.4);
  } else {
    lay(0, FF + 0.2, 0, 1.2, 1.0); for (let k = 0; k < 4; k++) lay(-9.6, 1.75 + k * 0.4, 9.6, 1.75 + k * 0.4, 0.62, 0.8); lay(-8.9, 1.5, -8.9, -9, 0.55); lay(-4.2, -9.8, 4.2, -9.8, 0.5);
    clear(-1.0, 1.0, 1.0, FF + 0.3); clear(-9.8, 1.0, 9.8, 4.2); clear(-9.6, -10, -8.2, 1.5); clear(-4.8, -10.4, 4.8, -9.2);
  }
  const dirt = ['#E6D2A8', '#EBDAB5', '#E0C99D', '#E8D5AC'];
  g.add(inst(flatDisc, mat('#FFFFFF', { flatShading: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), pathPts.map((p, i) => ({ x: p.x, y: 0.03 + (i % 3) * 0.004, z: p.z, ry: r() * 6, sx: p.hw * (0.85 + r() * 0.3), sz: p.hw * (0.85 + r() * 0.3), sy: 1, color: dirt[i % 4] })), false, true));
  const pebbles = []; for (const p of pathPts) if (r() < (farm ? 0.12 : 0.28)) { const side = r() < 0.5 ? -1 : 1; pebbles.push({ x: p.x + side * (p.hw + 0.05) * (r() < 0.5 ? 1 : 0.3), y: 0.04, z: p.z + (r() - 0.5) * 0.3, ry: r() * 6, s: 0.45 + r() * 0.55, sy: 0.55, color: ['#D8CFC0', '#C7BEAF', '#E9DFCF'][Math.floor(r() * 3)] }); }
  g.add(inst(rockGeo, mat('#FFFFFF'), pebbles, true, false));
  // wooden fence round the plot, with a gate gap on the lane
  const posts = [], rails = [];
  fenceLine(posts, rails, x0 - FX, FF, x0 + FX, FF, gate); fenceLine(posts, rails, x0 - FX, FF, x0 - FX, FB); fenceLine(posts, rails, x0 + FX, FF, x0 + FX, FB); fenceLine(posts, rails, x0 - FX, FB, x0 + FX, FB);
  g.add(inst(postGeo, mat(WOOD.post), posts, true, false), inst(railGeo, mat(WOOD.rail), rails, true, false));
  // gate posts with a little flowering arch
  for (const s of [-1, 1]) { const p = box(0.2, 1.3, 0.2, WOOD.post, x0 + s * 1.5, 0.65, FF); g.add(shade(p)); g.add(ball(0.16, s > 0 ? PAL.blush : PAL.honey, x0 + s * 1.5, 1.38, FF)); for (let i = 0; i < 3; i++) g.add(ball(0.11, '#8FB487', x0 + s * (1.5 - 0.0 * i), 0.5 + i * 0.35, FF + 0.12)); }
  // trees: a ring outside the fence in the sage and blush canopy style of Home
  const cans = {}, trunks = [];
  const tree = (x, z, s) => { const ci = Math.floor(r() * TREE_COLS.length), col = TREE_COLS[ci]; trunks.push({ x, z, s, ry: r() * 6 }); const L = s > 1.2 ? 3 : 2;
    for (let k = 0; k < L; k++) (cans[col] ||= []).push({ x: x + (r() - 0.5) * 0.6 * s, y: (1.85 + k * 0.72) * s, z: z + (r() - 0.5) * 0.6 * s, s: s * (0.95 - k * 0.18), ry: r() * 6 }); };
  const ring = (n, d0, d1, s0, s1) => { const sideLen = FF - FB, top = 2 * FX, all = 2 * sideLen + top;
    for (let k = 0; k < n; k++) { const d = d0 + r() * (d1 - d0), q = r() * all; let x, z;
      if (q < sideLen) { x = x0 - FX - d; z = FF - q; } else if (q < 2 * sideLen) { x = x0 + FX + d; z = FF - (q - sideLen); } else { x = x0 - FX + (q - 2 * sideLen); z = FB - d; }
      x += (r() - 0.5) * 1.5; z += (r() - 0.5) * 1.5; tree(x, z, s0 + r() * (s1 - s0)); } };
  ring(farm ? 40 : 34, 1.6, 5.5, 0.85, 1.35); ring(farm ? 34 : 30, 5.5, 13, 1.0, 1.7);
  for (const x of [-16, -19, -22, 16, 19, 22]) for (const z of [1, -4, -9]) tree(x0 + x + (r() - 0.5) * 2, z + (r() - 0.5) * 2, 1.2 + r() * 0.8);
  for (const [col, items] of Object.entries(cans)) g.add(inst(canopyGeo, mat(col), items, true, false));
  g.add(inst(trunkGeo, mat(WOOD.trunk), trunks, true, false));
  // flowering bushes along the inside of the fence
  const bushes = []; for (let i = 0; i < 16; i++) { const side = i % 4, t = r(); const x = side === 0 ? -FX + 0.9 : side === 1 ? FX - 0.9 : (-FX + 1 + t * (2 * FX - 2)), z = side < 2 ? FB + 1 + t * (FF - FB - 3) : side === 2 ? FB + 0.9 : FF - 0.9;
    if (side === 3) continue; bushes.push({ x: x0 + x, y: 0.28, z, s: 0.55 + r() * 0.35, sy: 0.7, ry: r() * 6, color: ['#8FB487', '#A3C49A', PAL.sage, PAL.blush, '#F4C3C3'][i % 5] }); }
  g.add(inst(canopyGeo, mat('#FFFFFF'), bushes, true, false));
  // grass tufts and flowers, scattered (kept off the paths and out of the bed rows' way)
  const free = (x, z, pad = 0.35) => { for (const p of pathPts) if (Math.abs(p.x - x) < p.hw + pad && Math.abs(p.z - z) < p.hw + pad) return false; return true; };
  const tufts = [], stems = [], blooms = [], PET = [PAL.blush, PAL.honey, PAL.cream, '#F4C3C3', PAL.mist, '#FFE7A8'];
  for (let i = 0, n = 0; i < 1400 && n < 330; i++) { const x = x0 + (r() * 2 - 1) * (FX + 1.5), z = FB - 1 + r() * (FF - FB + 0.5); if (!free(x, z)) continue; n++;
    tufts.push({ x, z, ry: r() * 6, s: 0.8 + r() * 0.9, color: ['#8FB487', '#9DC293', '#7FA47D', '#A9CDA6'][i % 4] }); }
  for (let i = 0, n = 0; i < 1400 && n < 230; i++) { const x = x0 + (r() * 2 - 1) * (FX + 1), z = FB - 1 + r() * (FF - FB + 0.5); if (!free(x, z)) continue; n++;
    const s = 0.8 + r() * 0.7; stems.push({ x, z, ry: r() * 6, s }); blooms.push({ x, z, ry: r() * 6, s, color: PET[i % PET.length] }); }
  g.add(inst(tuftGeo, mat('#FFFFFF'), tufts, false, false), inst(stemGeo, mat('#7FA47D'), stems, false, false), inst(bloomGeo, mat('#FFFFFF'), blooms, false, false));
  // buildings and props
  if (!farm) {
    place(g, shedMesh(), x0 - 8.2, -9.1, 0.15); place(g, wheelbarrow(), x0 + 3.6, 3.15, 0.35); place(g, wateringCan(), x0 - 2.6, 3.2, 0.6, 1.1);
    place(g, crates([['#7FB069', '#7FB069', '#E0584A', '#7FB069', '#E8893A', '#7FB069'], ['#E8893A', '#E8893A', '#E8893A', '#C9A26B', '#E8893A', '#C9A26B'], ['#E0584A', '#E0584A', '#F08A3A', '#E0584A', '#E0584A', '#F08A3A']]), x0 + 7.4, 3.2, -0.3);
    place(g, wateringCan(), x0 + 9.0, -1.2, 2.2, 0.9);
    const bar = cyl(0.42, 0.36, 0.7, WOOD.plankD, x0 - 9.0, 0.35, 1.2, 10); g.add(shade(bar)); g.add(cyl(0.38, 0.38, 0.03, PAL.mist, x0 - 9.0, 0.7, 1.2, 10));   // rain barrel
  } else {
    place(g, barnMesh(), x0 - 8.8, -9.2, 0.1); place(g, siloMesh(), x0 - 5.4, -11.3, 0); place(g, cart(), x0 + 8.4, -9.4, 0.5);
    for (const [x, z, ry, rd] of [[-6.2, -5.8, 0.3, true], [-6.9, -6.7, 0.1, true], [-9.7, -3.9, 0.2, false], [-9.9, -4.5, 0.1, false], [9.0, -5.4, 0.3, true], [-9.4, 0.2, 0.15, false]]) place(g, hayBale(rd), x0 + x, z, ry);
    place(g, stack(3), x0 - 7.7, -4.4, 0.05); place(g, trough(), x0 + 8.8, 0.3, Math.PI / 2); place(g, churns(), x0 + 3.5, 3.4, 0); place(g, wheelbarrow(), x0 - 2.9, 3.4, 2.6); place(g, wateringCan(), x0 - 1.8, 3.35, 0.2, 1.0);
    place(g, crates([['#E3C878', '#E3C878', '#F5D07A', '#E3C878', '#F5D07A', '#E3C878'], ['#E8913A', '#E8913A', '#E8913A', '#E8913A', '#E8913A', '#E8913A'], ['#7FB069', '#E3C878', '#7FB069', '#E3C878', '#7FB069', '#E3C878']]), x0 + 9.4, 2.2, -0.5);
    // stripes of golden grain and green pasture beyond the fence
    for (const s of [-1, 1]) { const f = new THREE.PlaneGeometry(9, 12, 1, 8); f.rotateX(-Math.PI / 2); const pp = f.attributes.position, cc = new Float32Array(pp.count * 3), a = new THREE.Color('#C9D58C'), b = new THREE.Color('#E3D08A'), t = new THREE.Color();
      for (let i = 0; i < pp.count; i++) { t.copy(Math.floor((pp.getZ(i) + 6) / 1.5) % 2 ? a : b); cc.set([t.r, t.g, t.b], i * 3); } f.setAttribute('color', new THREE.BufferAttribute(cc, 3));
      const m = new THREE.Mesh(f, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })); m.position.set(x0 + s * 19.5, 0.04, -5.5); g.add(m); }
  }
  g.userData.free = free; g.userData.rects = rects;
  return g;
}
