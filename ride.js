'use strict';
// Speedometer: the 3D ride under the dial. A walker, a bike, a car, a bus, a train and a plane, all
// own designs drawn with three.js (MIT, LICENSE-three.txt). speedo.js makes it with Ride(stage,
// caption) and feeds it the speed; this file only draws. Walking and flying are found by
// themselves; bike, auto, car, bus or train is what the person picked (GPS cannot tell them apart).
// The walking person is shown on film (videos rendered in Blender, man/) once it loads; see 'The person on film'.
window.Ride = function (stage, caption, opts = {}) {
const T = THREE;
const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.outputColorSpace = T.SRGBColorSpace;
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.setClearColor(0x000000, 0);
stage.prepend(renderer.domElement);

const scene = new T.Scene();
const camera = new T.PerspectiveCamera(26, 16 / 10, 0.1, 400);

// ---------- Studio light: soft boxes in a reflection map, a key light, a cool rim light ----------
{
  const env = new T.Scene();
  const dome = new T.Mesh(new T.SphereGeometry(20, 32, 16), new T.MeshBasicMaterial({ side: T.BackSide, vertexColors: true }));
  const pos = dome.geometry.attributes.position, colors = [];
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i) / 20, c = 0.08 + 0.5 * Math.max(0, y); colors.push(c, c, c * 1.05); }
  dome.geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  env.add(dome);
  const box = (w, h, x, y, z, k) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(k, k, k), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
  box(10, 4, 0, 12, 4, 6); box(6, 6, 10, 4, 6, 3); box(6, 6, -10, 3, -6, 2);
  scene.environment = new T.PMREMGenerator(renderer).fromScene(env, 0.04).texture;
}
scene.add(new T.HemisphereLight(0xe8ecff, 0x1a1a1f, 0.5));
const key = new T.DirectionalLight(0xfff4ea, 2.4);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 6; key.shadow.bias = -0.0004;
scene.add(key, key.target);
const rim = new T.DirectionalLight(0xaab6ff, 1.8); rim.position.set(-4, 3, -5); scene.add(rim);
const keyBase = new T.Vector3(3, 6, 5), rimBase = new T.Vector3(-4, 3, -5), UP = new T.Vector3(0, 1, 0);
function lightFor(size) {   // the shadow box grows with the vehicle, so a bus or a train gets its whole shadow
  keyBase.set(3, 6, 5).multiplyScalar(size / 4);
  Object.assign(key.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 0.5, far: size * 6 });
  key.shadow.camera.updateProjectionMatrix();
}

// ---------- Floor: a soft pool of light that fades out, with a moving pattern ----------
function canvasTexture(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; }
const fade = canvasTexture(256, 256, (g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); r.addColorStop(0, '#fff'); r.addColorStop(0.45, '#bbb'); r.addColorStop(1, '#000'); g.fillStyle = r; g.fillRect(0, 0, s, s); });
fade.colorSpace = T.NoColorSpace;
const FLOOR = 60;
const dots = canvasTexture(128, 128, (g, s) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s); g.fillStyle = '#cfcfcf'; g.beginPath(); g.arc(s / 2, s / 2, 5, 0, 7); g.fill(); });
dots.wrapS = dots.wrapT = T.RepeatWrapping; dots.repeat.set(FLOOR / 1.5, FLOOR / 1.5);
const lanes = canvasTexture(256, 256, (g, s) => { g.fillStyle = '#6a6a6a'; g.fillRect(0, 0, s, s); g.fillStyle = '#ffffff'; g.fillRect(s * 0.47, 0, s * 0.06, s * 0.55); });
lanes.wrapS = lanes.wrapT = T.RepeatWrapping; lanes.repeat.set(FLOOR / 4, FLOOR / 4); lanes.offset.x = 0.5;   // lane lines 2 m either side of the middle, never under the vehicle
const floorMat = new T.MeshStandardMaterial({ map: dots, alphaMap: fade, transparent: true, roughness: 0.9, depthWrite: false });
const roadMat = new T.MeshStandardMaterial({ map: lanes, alphaMap: fade, transparent: true, roughness: 0.85, depthWrite: false, opacity: 0 });
// the floor turns with the heading, so lane lines run the way the vehicle goes
const ground = new T.Group(); scene.add(ground);
const floor = new T.Mesh(new T.PlaneGeometry(FLOOR, FLOOR), floorMat); floor.rotation.x = -Math.PI / 2; ground.add(floor);
const road = new T.Mesh(new T.PlaneGeometry(FLOOR, FLOOR), roadMat); road.rotation.x = -Math.PI / 2; road.position.y = 0.001; ground.add(road);
// a railway: a bed of sleepers that slides back, two steel rails that look the same at any speed
const BED = 160, SLEEPER = 0.65;
const sleepers = canvasTexture(64, 64, (g, w, h) => {
  g.fillStyle = '#8b8b8b'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) { const k = 110 + Math.random() * 60 | 0; g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  g.fillStyle = '#4e4a46'; g.fillRect(4, h * 0.32, w - 8, h * 0.36);
});
sleepers.wrapS = sleepers.wrapT = T.RepeatWrapping; sleepers.repeat.set(1, BED / SLEEPER);
const bedFade = canvasTexture(4, 256, (g, w, h) => { const r = g.createLinearGradient(0, 0, 0, h); r.addColorStop(0, '#000'); r.addColorStop(0.3, '#fff'); r.addColorStop(0.7, '#fff'); r.addColorStop(1, '#000'); g.fillStyle = r; g.fillRect(0, 0, w, h); });
bedFade.colorSpace = T.NoColorSpace;
const bedMat = new T.MeshStandardMaterial({ map: sleepers, alphaMap: bedFade, transparent: true, roughness: 0.95, depthWrite: false, opacity: 0 });
const bed = new T.Mesh(new T.PlaneGeometry(3.6, BED), bedMat); bed.rotation.x = -Math.PI / 2; bed.position.y = 0.003; ground.add(bed);
const railMat = new T.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 1, roughness: 0.3, transparent: true, opacity: 0 });
const rails = new T.Group(); ground.add(rails);   // hidden when not on a train: even see-through, they would cut the floor
for (const x of [-0.76, 0.76]) { const r = new T.Mesh(new T.BoxGeometry(0.08, 0.12, BED), railMat); r.position.set(x, 0.06, 0); rails.add(r); }
const shadow = new T.Mesh(new T.PlaneGeometry(FLOOR, FLOOR), new T.ShadowMaterial({ opacity: 0.32 })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.004; shadow.receiveShadow = true; scene.add(shadow);

// The way everything faces: three quarters towards the camera. LEFT is the way across.
const HEADING = 0.72, FWD = new T.Vector3(Math.sin(HEADING), 0, Math.cos(HEADING)), ACROSS = new T.Vector3(Math.cos(HEADING), 0, -Math.sin(HEADING));
ground.rotation.y = HEADING;

// ---------- Shared parts ----------
const mat = (color, roughness, extra = {}) => new T.MeshStandardMaterial({ color, roughness, ...extra });
const paint = color => new T.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 });
const GLASS = new T.MeshPhysicalMaterial({ color: 0x0d1016, metalness: 0.3, roughness: 0.06, clearcoat: 1 });
const TYRE = mat(0x111215, 0.85), CHROME = new T.MeshStandardMaterial({ color: 0xd4d7de, metalness: 1, roughness: 0.18 }), METAL = new T.MeshStandardMaterial({ color: 0x9a9ea8, metalness: 1, roughness: 0.35 });
const DARK = mat(0x24262c, 0.6);
const light = (color, k) => new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: k });
function part(geo, material, parent, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) { const m = new T.Mesh(geo, material); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; parent.add(m); return m; }
const joint = (parent, x, y, z) => { const g = new T.Group(); g.position.set(x, y, z); parent.add(g); return g; };
const cap = (r, len) => new T.CapsuleGeometry(r, len, 8, 20);
function rod(parent, material, a, b, r) {   // a round bar from point a to point b
  const A = new T.Vector3(...a), B = new T.Vector3(...b), len = A.distanceTo(B);
  const m = part(new T.CylinderGeometry(r, r, len, 16), material, parent);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), B.sub(A).normalize()); return m;
}
function wheel(parent, x, y, z, r, width, rimMat, spokes) {   // returns the part that spins
  const g = joint(parent, x, y, z);
  const tg = new T.CylinderGeometry(r, r, width, 40); tg.rotateX(Math.PI / 2); part(tg, TYRE, g);
  const spin = joint(g, 0, 0, 0);
  const rg = new T.CylinderGeometry(r * 0.64, r * 0.64, width + 0.01, 32); rg.rotateX(Math.PI / 2); part(rg, rimMat, spin);
  const side = z >= 0 ? 1 : -1;
  for (let i = 0; i < spokes; i++) { const a = i * Math.PI * 2 / spokes; const sp = part(new T.BoxGeometry(r * 0.14, r * 0.56, 0.02), DARK, spin, Math.sin(a) * r * 0.3, Math.cos(a) * r * 0.3, side * (width / 2 + 0.006)); sp.rotation.z = -a; }
  return spin;
}
const lampAt = (parent, color, k, x, y, z, w = 0.34, h = 0.08) => part(new T.BoxGeometry(0.06, h, w), light(color, k), parent, x, y, z);
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// The flat sides of an extruded shape are a few long thin triangles; bent, they would shade in streaks.
// This cuts the flat sides along one square grid (cells of size step): neighbours are cut at the same
// lines, and the count grows with the area, not the shape's length. The rounded edges are left as they
// are, so hairline gaps can open along their seam when bent: draw such shells from both sides (see DOUBLE).
function refine(geo, step = 0.35) {
  const p = geo.attributes.position, out = [], A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), n = new T.Vector3();
  const clip = (poly, axis, v, keepBelow) => {   // Sutherland-Hodgman against one grid line
    const res = [];
    for (let i = 0; i < poly.length; i++) {
      const P = poly[i], Q = poly[(i + 1) % poly.length], pin = keepBelow ? P[axis] <= v : P[axis] >= v, qin = keepBelow ? Q[axis] <= v : Q[axis] >= v;
      if (pin) res.push(P);
      if (pin !== qin) { const [U, W] = P[axis] < Q[axis] ? [P, Q] : [Q, P], t = (v - U[axis]) / (W[axis] - U[axis]), X = [U[0] + (W[0] - U[0]) * t, U[1] + (W[1] - U[1]) * t]; X[axis] = v; res.push(X); }
    }
    return res;
  };
  for (let i = 0; i < p.count; i += 3) {
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); C.fromBufferAttribute(p, i + 2);
    n.subVectors(C, B).cross(new T.Vector3().subVectors(A, B)).normalize();
    if (Math.abs(n.z) <= 0.98) { out.push(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z); continue; }
    const z = (A.z + B.z + C.z) / 3, tri = [[A.x, A.y], [B.x, B.y], [C.x, C.y]];
    const x0 = Math.floor(Math.min(A.x, B.x, C.x) / step), x1 = Math.ceil(Math.max(A.x, B.x, C.x) / step);
    const y0 = Math.floor(Math.min(A.y, B.y, C.y) / step), y1 = Math.ceil(Math.max(A.y, B.y, C.y) / step);
    for (let gx = x0; gx < x1; gx++) {
      const col = clip(clip(tri, 0, gx * step, false), 0, (gx + 1) * step, true);
      if (col.length < 3) continue;
      for (let gy = y0; gy < y1; gy++) {
        const cell = clip(clip(col, 1, gy * step, false), 1, (gy + 1) * step, true);
        for (let k = 1; k + 1 < cell.length; k++) {
          const [a, b, c] = [cell[0], cell[k], cell[k + 1]];
          if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) < 1e-9) continue;   // a sliver with no area would light up as a dot
          out.push(a[0], a[1], z, b[0], b[1], z, c[0], c[1], z);
        }
      }
    }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(out, 3)); return g;
}
// a bent shell drawn from both sides, so a hairline gap shows the same paint, not the road behind
const DOUBLE = m => { const d = m.clone(); d.side = T.DoubleSide; return d; };
function reshape(geo, f) {
  const p = geo.attributes.position, v = new T.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); f(v); p.setXYZ(i, v.x, v.y, v.z); }
  geo.computeVertexNormals(); return smoothNormals(geo);
}
// where a ray from a point meets a shape
const hitOn = (geo, from, dir) => { const m = new T.Mesh(geo); m.updateMatrixWorld(); return new T.Raycaster(from, dir).intersectObject(m)[0]?.point; };
// how far out the side of a shape is at x, y (looking at it from +z), so trim can sit on the skin
function sideAt(geo, x, y) { const m = new T.Mesh(geo); m.updateMatrixWorld(); return new T.Raycaster(new T.Vector3(x, y, 20), new T.Vector3(0, 0, -1)).intersectObject(m)[0]?.point.z ?? 0; }

// ---------- People: own figure, smooth body, a simple face ----------
// Each body part is turned (lathe) from a side profile, so limbs taper like real ones.
// Fabric gets a fine weave as a bump map; skin a soft sheen.
const weave = canvasTexture(64, 64, (g, w, h) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { const k = 100 + Math.random() * 56 | 0; g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
  g.globalAlpha = 0.25; g.fillStyle = '#000'; for (let y = 0; y < h; y += 2) g.fillRect(0, y, w, 1);
});
weave.colorSpace = T.NoColorSpace; weave.wrapS = weave.wrapT = T.RepeatWrapping; weave.repeat.set(6, 6);
const cloth = (color, roughness) => new T.MeshStandardMaterial({ color, roughness, bumpMap: weave, bumpScale: 0.6 });
const SKIN = new T.MeshPhysicalMaterial({ color: 0xc08a72, roughness: 0.52, sheen: 0.5, sheenColor: new T.Color(0xffb8a0), sheenRoughness: 0.5 });
const TEE = cloth(0x8c919b, 0.9), SHORTS = cloth(0x24272e, 0.8), SHOE = mat(0xeef0f3, 0.42), SOLE = mat(0x7d828c, 0.6), HAIR = mat(0x241e1a, 0.62), SOCK = cloth(0xf2f2f2, 0.95), LACE = mat(0x9aa0aa, 0.6);
const JACKET = cloth(0x3b3f48, 0.7), JEANS = cloth(0x2d3444, 0.85), BOOT = mat(0x1c1d21, 0.6), HELMET = new T.MeshPhysicalMaterial({ color: 0xeceef2, metalness: 0.1, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 });
const THIGH = 0.44, SHIN = 0.43, FOOT = 0.067;
const lathe = (pts, seg = 28) => new T.LatheGeometry(pts.map(([r, y]) => new T.Vector2(r, y)), seg);
// The torso is oval: [height, half width, half depth], bottom to top. It widens into the shoulders
// and slopes down from the neck, so the sleeves sit under the shoulder line, not on top of it.
const TORSO = [[-0.1, 0, 0], [-0.1, 0.198, 0.13], [-0.07, 0.199, 0.13], [0.02, 0.181, 0.118], [0.1, 0.178, 0.117], [0.2, 0.193, 0.126],
  [0.28, 0.205, 0.13], [0.33, 0.214, 0.124], [0.362, 0.216, 0.11], [0.386, 0.204, 0.093], [0.402, 0.172, 0.078], [0.416, 0.115, 0.064], [0.427, 0.066, 0.056], [0.432, 0, 0]];
// the hips: rounded down between the legs, nearly upright in front (a surface facing down looks dark),
// so the shorts read as one piece with no dark wedge in front
const PELVIS = [[-0.17, 0, 0], [-0.166, 0.05, 0.04], [-0.152, 0.1, 0.078], [-0.125, 0.15, 0.092], [-0.06, 0.162, 0.1], [-0.02, 0.162, 0.112], [0, 0.162, 0.116], [0.04, 0.146, 0.104], [0.05, 0, 0]];
function oval(rows, seg = 40) {
  const g = new T.LatheGeometry(rows.map(([y, x]) => new T.Vector2(x, y)), seg), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const [, x, z] = rows[i % rows.length]; if (x) p.setZ(i, p.getZ(i) * z / x); }
  g.computeVertexNormals(); return g;
}
// profiles: [radius, height], bottom to top
const PROFILE = {
  sleeve: [[0, -0.14], [0.064, -0.14], [0.066, -0.12], [0.068, -0.05], [0.07, 0.0], [0.05, 0.05], [0, 0.06]],
  upperArm: [[0, -0.32], [0.038, -0.31], [0.04, -0.28], [0.045, -0.22], [0.05, -0.15], [0.048, -0.08], [0, -0.06]],
  forearm: [[0, -0.25], [0.029, -0.24], [0.034, -0.17], [0.043, -0.07], [0.043, -0.02], [0.038, 0.02], [0, 0.03]],
  shortsLeg: [[0, -0.24], [0.097, -0.24], [0.096, -0.225], [0.095, -0.12], [0.097, 0.0], [0, 0.04]],
  thigh: [[0, -0.48], [0.048, -0.47], [0.054, -0.44], [0.06, -0.4], [0.072, -0.3], [0.078, -0.2], [0, -0.17]],
  shin: [[0, -0.42], [0.034, -0.41], [0.036, -0.34], [0.05, -0.2], [0.057, -0.1], [0.052, -0.02], [0.048, 0.03], [0, 0.04]],
  neck: [[0, -0.04], [0.066, -0.04], [0.058, 0.02], [0.05, 0.07], [0.047, 0.12], [0, 0.13]],
};
// The head: one smooth egg, narrower and longer below, so the jaw and chin run into the skull without a seam
function headShape(fine = 1) {
  const g = new T.SphereGeometry(0.1, 48 * fine, 36 * fine), p = g.attributes.position, v = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const low = Math.max(0, -v.y / 0.1) ** 2;   // 0 at the middle of the head, 1 at the chin
    v.x *= 0.86 * (1 - 0.24 * low); v.z *= 1 - 0.14 * low;
    v.y *= v.y < 0 ? 1.25 : 1.05;
    v.z += 0.014 * low;                          // the jaw comes forward a little
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); return g;
}
// Hair: the head shape a little larger, with fine strands as a bump map. Below the hairline it sinks
// under the skin, so the edge is soft: high on the forehead, above the ears, low at the nape.
const strands = canvasTexture(128, 128, (g, w, h) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 500; i++) { const k = 70 + Math.random() * 120 | 0, x = Math.random() * w; g.strokeStyle = `rgb(${k},${k},${k})`; g.beginPath(); g.moveTo(x, Math.random() * h * 0.5); g.lineTo(x + (Math.random() - 0.5) * 6, h * (0.5 + Math.random() * 0.5)); g.stroke(); }
});
strands.colorSpace = T.NoColorSpace; strands.wrapS = strands.wrapT = T.RepeatWrapping; strands.repeat.set(3, 1);
HAIR.bumpMap = strands; HAIR.bumpScale = 1.2;
function hairShape() {
  const g = headShape(2), p = g.attributes.position, v = new T.Vector3();
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.x, v.z), c = Math.cos(a);   // a: 0 in front, ±pi at the back
    const line = c > 0 ? -0.004 + 0.056 * c + 0.01 * Math.exp(-(((Math.abs(a) - 0.65) / 0.25) ** 2))   // forehead, temples a little higher
      : -0.004 - 0.085 * smooth(0, 0.55, -c);                                                          // over the ears, down to the nape
    const on = smooth(line - 0.012, line + 0.006, v.y);
    const up = Math.max(0, v.y / 0.105);
    const k = 0.95 + on * (0.075 + 0.045 * up * up + 0.02 * up * Math.max(0, c));   // fuller on top, a little lift at the front
    p.setXYZ(i, v.x * k, v.y * k + 0.004 * on, v.z * k);
  }
  g.computeVertexNormals(); return g;
}
// A trainer: a foot-shaped sole (white midsole on a grey outsole, toe turned up a little), an upper
// that is high at the heel and low at the toe, laces over the instep and a padded collar.
const MIDSOLE = mat(0xf4f4f2, 0.5), OUTSOLE = mat(0x3a3e45, 0.8);
const footprint = side => {
  const pts = [[0, -0.08], [0.029, -0.07], [0.036, -0.035], [0.035, 0.03], [0.046, 0.1], [0.041, 0.15], [0.02, 0.178], [0, 0.183],
    [-0.022, 0.177], [-0.043, 0.142], [-0.046, 0.1], [-0.031, 0.04], [-0.033, -0.03], [-0.028, -0.068]];
  const s = new T.Shape(); s.moveTo(0, -0.08); s.splineThru([...pts.slice(1), pts[0]].map(([x, z]) => new T.Vector2(x * side, z))); return s;
};
const SOLE_TOP = -0.044, toeUp = z => 0.014 * Math.max(0, (z - 0.09) / 0.093) ** 2;
const collarAt = z => z < -0.01 ? 0.062 : z < 0.05 ? 0.062 - 0.004 * ((z + 0.01) / 0.06) : 0.058 - 0.034 * Math.min(1, (z - 0.05) / 0.13) ** 1.3;
// the same normal for every copy of a point, so the upper has no crease where its sides meet its top
function smoothNormals(g) {
  const p = g.attributes.position, n = g.attributes.normal, sum = new Map(), key = i => p.getX(i).toFixed(4) + p.getY(i).toFixed(4) + p.getZ(i).toFixed(4);
  for (let i = 0; i < p.count; i++) { const k = key(i), v = sum.get(k) || [0, 0, 0]; v[0] += n.getX(i); v[1] += n.getY(i); v[2] += n.getZ(i); sum.set(k, v); }
  for (let i = 0; i < p.count; i++) { const [x, y, z] = sum.get(key(i)), l = Math.hypot(x, y, z) || 1; n.setXYZ(i, x / l, y / l, z / l); }
  return g;
}
function footGeo(side, depth, steps, place) {
  const g = new T.ExtrudeGeometry(footprint(side), { depth, steps, bevelEnabled: false, curveSegments: 6 }), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const out = place(p.getX(i), p.getY(i), p.getZ(i) / depth); p.setXYZ(i, out[0], out[1], out[2]); }
  g.computeVertexNormals(); return g;
}
// the upper: each level of the footprint goes up and in along a quarter ellipse, so it is round, not a box
const ROUND = Math.PI / 2 * 0.9;
const upperAt = (x, z, h) => {
  const a = h * ROUND, c = Math.cos(a);
  return [x * 0.97 * c, SOLE_TOP + collarAt(z) * Math.sin(a) / Math.sin(ROUND) + toeUp(z), 0.055 + (z - 0.055) * (0.985 - 0.2 * (1 - c))];
};
function trainer(ankle, side, upperMat, laces) {
  const parts = joint(ankle, 0, 0, 0);
  part(footGeo(side, 1, 1, (x, z, h) => [x * 1.01, -0.072 + 0.01 * h + toeUp(z), z * 1.005 + 0.002]), laces ? OUTSOLE : BOOT, parts);
  part(footGeo(side, 1, 2, (x, z, h) => [x * (1 - 0.03 * h), -0.062 + 0.018 * h + toeUp(z), z]), laces ? MIDSOLE : BOOT, parts);
  part(smoothNormals(footGeo(side, 1, 14, upperAt)), upperMat, parts);
  if (!laces) return;
  for (let i = 0; i < 4; i++) {   // laces follow the top of the instep
    const [, y, z] = upperAt(0, 0.045 + i * 0.022, 0.97);
    const l = part(new T.CapsuleGeometry(0.0028, 0.022, 4, 8), LACE, parts, 0, y + 0.002, z); l.rotation.set(-0.3, 0, Math.PI / 2);
  }
}
const EYE = new T.MeshPhysicalMaterial({ color: 0x17130f, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 });
const LIP = mat(0x8e4c43, 0.5), BROW = mat(0x2a221d, 0.7);
function person(o = {}) {
  const top = o.top || TEE, arm = o.arm || SKIN, bottom = o.bottom || SHORTS, leg = o.leg || SKIN, shoe = o.shoe || SHOE, hand = o.glove || SKIN;
  const long = arm !== SKIN, trousers = leg !== SKIN;
  const root = new T.Group();
  const body = joint(root, 0, 0.965, 0);           // hips
  const hips = bottom.clone(); hips.color.multiplyScalar(1.7);   // it faces the camera square on, so it reads darker than the round legs
  part(oval(PELVIS), hips, body);
  const spine = joint(body, 0, 0.05, 0);
  part(oval(TORSO), top, spine);
  if (!o.helmet) { const collar = part(new T.TorusGeometry(0.058, 0.0055, 8, 32), top, spine, 0, 0.424, 0.004, 1.1, 1, 0.95); collar.rotation.x = Math.PI / 2 - 0.12; }
  const chest = joint(spine, 0, 0.4, 0);
  part(lathe(PROFILE.neck), o.helmet ? top : SKIN, chest, 0, -0.02, 0, 1, 1, 0.95);
  const head = joint(chest, 0, o.helmet ? 0.1 : 0.072, 0);   // a rider keeps the helmet clear of the jacket
  const skull = headShape();
  part(skull, SKIN, head, 0, 0.11, 0);
  if (o.helmet) {
    part(new T.SphereGeometry(0.15, 40, 28), HELMET, head, 0, 0.1, 0, 1, 1.02, 1.08);
    part(new T.SphereGeometry(0.152, 40, 16, -0.95, 1.9, Math.PI * 0.36, Math.PI * 0.26), GLASS, head, 0, 0.1, 0.006, 1.02, 1.02, 1.1);
  } else {
    // the face: features sit on the skin, found by looking at the head from the front
    const probe = new T.Mesh(skull); probe.position.y = 0.11; probe.updateMatrixWorld();
    const cast = new T.Raycaster();
    const front = (x, y) => { cast.set(new T.Vector3(x, y, 1), new T.Vector3(0, 0, -1)); return cast.intersectObject(probe)[0]?.point.z ?? 0.09; };
    part(new T.SphereGeometry(0.016, 20, 14), SKIN, head, 0, 0.082, front(0, 0.082) - 0.006, 0.72, 1.2, 0.9);   // nose
    for (const s of [-1, 1]) {
      const eye = part(new T.SphereGeometry(0.0115, 20, 14), EYE, head, s * 0.034, 0.108, front(s * 0.034, 0.108) - 0.002, 0.9, 1.15, 0.5);
      eye.rotation.y = s * 0.3;
      const brow = part(new T.CapsuleGeometry(0.0042, 0.022, 4, 10), BROW, head, s * 0.036, 0.133, front(s * 0.036, 0.133) - 0.001);
      brow.rotation.set(0, s * 0.3, Math.PI / 2 + s * 0.12);
    }
    // a soft smile: the bottom of a thin ring
    const arc = 1.5, smile = part(new T.TorusGeometry(0.022, 0.0036, 8, 24, arc), LIP, head, 0, 0.05 + 0.022, front(0, 0.05) - 0.002);
    smile.rotation.z = -Math.PI / 2 - arc / 2;
    for (const s of [-1, 1]) part(new T.SphereGeometry(0.024, 16, 12), SKIN, head, s * 0.087, 0.098, -0.004, 0.4, 1, 0.72);   // ears
    part(hairShape(), HAIR, head, 0, 0.11, 0);
  }
  const arms = [-1, 1].map(side => {
    const shoulder = joint(chest, side * 0.205, -0.03, 0);
    part(lathe(long ? PROFILE.sleeve.map(([r, y]) => [r, y === -0.14 ? -0.16 : y]) : PROFILE.sleeve), top, shoulder, 0, -0.035, 0);
    part(lathe(PROFILE.upperArm), arm, shoulder, 0, 0, 0, long ? 1.25 : 1.12, 1, long ? 1.25 : 1.12);
    const elbow = joint(shoulder, 0, -0.29, 0);
    part(new T.SphereGeometry(0.039, 16, 12), arm, elbow, 0, 0, 0, long ? 1.2 : 1.1, 1, long ? 1.2 : 1.1);
    part(lathe(PROFILE.forearm), arm, elbow, 0, 0, 0, long ? 1.25 : 1.08, 1, long ? 1.25 : 1.08);
    // a hand: palm and closed fingers, the thumb in front; the palm faces the body
    const h = joint(elbow, 0, -0.245, 0);
    part(new T.CapsuleGeometry(0.03, 0.045, 6, 14), hand, h, 0, -0.045, 0.004, 0.62, 1, 1.32);
    const fingers = part(new T.CapsuleGeometry(0.026, 0.04, 6, 14), hand, h, side * 0.004, -0.095, 0.012, 0.58, 1, 1.25); fingers.rotation.x = 0.28;
    const thumb = part(new T.CapsuleGeometry(0.013, 0.034, 6, 10), hand, h, -side * 0.01, -0.04, 0.036); thumb.rotation.x = -0.45; thumb.rotation.z = side * 0.25;
    return { shoulder, elbow, side };
  });
  const legs = [-1, 1].map(side => {
    const hip = joint(body, side * 0.088, -0.02, 0);
    if (trousers) part(lathe([[0, -0.45], [0.066, -0.44], [0.08, -0.3], [0.094, -0.1], [0.098, 0.0], [0, 0.04]]), bottom, hip);
    else { part(lathe(PROFILE.shortsLeg), bottom, hip); part(lathe(PROFILE.thigh), leg, hip); }
    const knee = joint(hip, 0, -0.44, 0);
    part(new T.SphereGeometry(trousers ? 0.064 : 0.05, 16, 12), leg, knee, 0, 0, 0.004);
    part(lathe(PROFILE.shin), leg, knee, 0, 0, 0, trousers ? 1.2 : 1, 1, trousers ? 1.2 : 1);
    const ankle = joint(knee, 0, -0.43, 0);
    if (o.helmet) part(new T.CylinderGeometry(0.052, 0.056, 0.12, 20), shoe, ankle, 0, 0.02, 0);      // boot leg
    else part(new T.CylinderGeometry(0.039, 0.041, 0.06, 20), SOCK, ankle, 0, 0.005, 0);
    trainer(ankle, side, shoe, !o.helmet);
    return { hip, knee, ankle, side };
  });
  return { root, body, spine, chest, head, arms, legs };
}

// Walk and jog cycle. phase moves one stride per 2 pi; s is how much the figure moves (0 stands).
function pose(P, phase, s, run, t) {
  const amp = 0.38 + 0.2 * run, kneeSwing = 0.95 + 0.7 * run;
  for (const leg of P.legs) {
    const p = phase + (leg.side > 0 ? Math.PI : 0);
    const thigh = -amp * Math.sin(p) * s;
    const knee = (0.1 + kneeSwing * Math.max(0, Math.cos(p)) ** 1.7) * s + 0.04;
    leg.hip.rotation.x = thigh; leg.knee.rotation.x = knee;
    // heel first, then the toes: toes up as the foot lands in front, heel up as it pushes off behind
    const roll = -0.2 * Math.max(0, Math.sin(p)) ** 3 + (0.32 + 0.25 * run) * Math.max(0, -Math.sin(p)) ** 3;
    leg.ankle.rotation.x = -(thigh + knee) * 0.92 + roll * s;
    leg.drop = THIGH * Math.cos(thigh) + SHIN * Math.cos(thigh + knee) + FOOT;   // height of this foot under the hip
  }
  P.body.position.y = 0.02 + Math.max(...P.legs.map(l => l.drop)) + 0.012 * run * Math.abs(Math.sin(2 * phase)) * s;
  P.body.rotation.y = -0.09 * Math.sin(phase) * s;
  P.body.rotation.z = 0.03 * Math.cos(phase) * s;
  // standing still he breathes, sways a little and looks around, so the figure is clearly alive
  const idle = 1 - s;
  P.spine.rotation.x = (0.05 + 0.1 * run) * s + 0.035 * Math.sin(t * 1.5) * idle;   // lean forward when moving
  P.spine.rotation.z = 0.035 * Math.sin(t * 0.55) * idle;
  P.chest.rotation.y = 0.16 * Math.sin(phase) * s + 0.08 * Math.sin(t * 0.4 + 1) * idle;
  P.head.rotation.y = -0.07 * Math.sin(phase) * s + 0.38 * Math.sin(t * 0.32) * idle;
  P.head.rotation.x = -0.04 * s + 0.06 * Math.sin(t * 0.5 + 2) * idle;
  for (const arm of P.arms) {
    const p = phase + (arm.side > 0 ? 0 : Math.PI);
    arm.shoulder.rotation.x = -(0.42 + 0.25 * run) * Math.sin(p) * s + 0.08 * Math.sin(t * 0.55 + arm.side) * idle;
    arm.shoulder.rotation.z = arm.side * (0.07 + 0.05 * run);
    arm.elbow.rotation.x = -(0.22 + (0.25 + 1.1 * run) * s + 0.25 * s * Math.max(0, -Math.sin(p)));
  }
}

const walkerP = person();
const walker = walkerP.root; scene.add(walker);
walker.rotation.y = HEADING;

// Every vehicle is built facing +x, then turned to the heading.
const RIDER_LEAN = 0.22;   // how far the bike rider leans forward: sitting up
function vehicle() { const g = new T.Group(); g.rotation.y = HEADING - Math.PI / 2; scene.add(g); const b = joint(g, 0, 0, 0); return { group: g, body: b, wheels: [] }; }

// ---------- The bike: own design, a classic single-cylinder roadster with an upright rider ----------
const bike = vehicle();
{
  const b = bike.body, FX = 0.72, RX = -0.66;
  const coat = new T.MeshPhysicalMaterial({ color: 0x15161a, metalness: 0.4, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 });
  const GOLD = new T.MeshStandardMaterial({ color: 0xd2a446, metalness: 1, roughness: 0.3 });
  const LEATHER = mat(0x5b3a26, 0.7), ALLOY = new T.MeshStandardMaterial({ color: 0xb9bdc4, metalness: 1, roughness: 0.4 });
  // wire-spoked wheels: tyre, chrome rim, many thin spokes, a big drum hub
  for (const [x, r] of [[RX, 0.33], [FX, 0.34]]) {
    const w = joint(b, x, r, 0);
    part(new T.TorusGeometry(r - 0.06, 0.06, 16, 48), TYRE, w);
    const spin = joint(w, 0, 0, 0);
    part(new T.TorusGeometry(r - 0.115, 0.016, 8, 48), CHROME, spin);
    const hub = new T.CylinderGeometry(0.075, 0.075, 0.13, 24); hub.rotateX(Math.PI / 2); part(hub, ALLOY, spin);
    for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12, z = (i % 2 ? 1 : -1) * 0.05;
      rod(spin, METAL, [Math.sin(a) * 0.07, Math.cos(a) * 0.07, z], [Math.sin(a + 0.3) * (r - 0.12), Math.cos(a + 0.3) * (r - 0.12), z * 0.2], 0.004);
    }
    bike.wheels.push(spin);
    // a deep mudguard over each wheel, in the paint
    const guard = part(new T.TorusGeometry(r + 0.04, 0.05, 8, 32, Math.PI * (x > 0 ? 0.55 : 0.7)), coat, b, x, r, 0);
    guard.rotation.z = x > 0 ? Math.PI * 0.18 : Math.PI * 0.2; guard.scale.z = 1.6;
  }
  // frame tubes, in black
  rod(b, DARK, [0.5, 1.0, 0], [0.18, 0.3, 0], 0.03);        // down tube
  rod(b, DARK, [0.5, 1.0, 0], [-0.3, 0.86, 0], 0.028);      // top tube
  rod(b, DARK, [-0.3, 0.86, 0], [-0.2, 0.3, 0], 0.028);     // seat tube
  for (const z of [-0.1, 0.1]) {
    rod(b, DARK, [-0.18, 0.34, z], [RX, 0.33, z], 0.025);   // swing arm
    rod(b, DARK, [-0.3, 0.84, z], [-0.85, 0.72, z], 0.02);  // rear frame
    rod(b, CHROME, [RX + 0.04, 0.36, z * 1.3], [-0.5, 0.8, z * 1.3], 0.022);   // twin shocks
    for (let k = 0; k < 6; k++) { const t = 0.2 + k * 0.11, p = new T.Vector3(RX + 0.04, 0.36, z * 1.3).lerp(new T.Vector3(-0.5, 0.8, z * 1.3), t); part(new T.TorusGeometry(0.03, 0.007, 6, 16), CHROME, b, p.x, p.y, p.z).rotation.set(Math.PI / 2, 0, 0.35); }
  }
  // the engine: a tall finned cylinder over a rounded crankcase with bright covers
  const cyl = joint(b, 0.12, 0.6, 0); cyl.rotation.z = -0.22;
  for (let k = 0; k < 9; k++) part(new T.CylinderGeometry(k % 2 ? 0.07 : 0.1, k % 2 ? 0.07 : 0.1, 0.025, 24), k % 2 ? DARK : ALLOY, cyl, 0, k * 0.028, 0);
  part(new T.CylinderGeometry(0.085, 0.085, 0.06, 24), ALLOY, cyl, 0, 0.26, 0);
  part(new T.CapsuleGeometry(0.13, 0.22, 8, 20).rotateZ(Math.PI / 2), ALLOY, b, 0.0, 0.4, 0, 1, 1, 0.9);
  for (const zs of [-1, 1]) { const c = new T.CylinderGeometry(0.1, 0.1, 0.02, 28); c.rotateX(Math.PI / 2); part(c, CHROME, b, zs > 0 ? 0.08 : -0.08, 0.4, zs * 0.12); }
  // the exhaust: from the front of the cylinder, down and back along the right side to a long pipe
  rod(b, CHROME, [0.2, 0.72, 0.06], [0.28, 0.42, 0.12], 0.028);
  rod(b, CHROME, [0.28, 0.42, 0.12], [0.1, 0.26, 0.16], 0.028);
  rod(b, CHROME, [0.1, 0.26, 0.16], [-0.35, 0.3, 0.17], 0.03);
  rod(b, CHROME, [-0.35, 0.3, 0.17], [-0.92, 0.42, 0.17], 0.045);
  // a teardrop tank with a gold line, a sprung saddle and a pillion pad, tool boxes either side
  part(new T.SphereGeometry(1, 36, 24), coat, b, 0.24, 0.98, 0, 0.32, 0.13, 0.16);
  part(new T.TorusGeometry(1, 0.012, 6, 48), GOLD, b, 0.24, 0.98, 0, 0.27, 0.11, 0.165).rotation.x = Math.PI / 2;
  part(new T.CylinderGeometry(0.03, 0.03, 0.02, 16), CHROME, b, 0.18, 1.105, 0);   // filler cap
  const saddle = new T.CapsuleGeometry(0.1, 0.12, 6, 16); saddle.rotateZ(Math.PI / 2); part(saddle, LEATHER, b, -0.24, 0.9, 0, 1, 0.4, 1.25);
  for (const z of [-0.07, 0.07]) part(new T.CylinderGeometry(0.018, 0.018, 0.07, 10), CHROME, b, -0.36, 0.85, z);
  const pillion = new T.CapsuleGeometry(0.07, 0.12, 6, 12); pillion.rotateZ(Math.PI / 2); part(pillion, LEATHER, b, -0.56, 0.86, 0, 1, 0.45, 1.2);
  for (const zs of [-1, 1]) part(new T.BoxGeometry(0.22, 0.17, 0.08), coat, b, -0.32, 0.64, zs * 0.14);
  // forks, the headlamp with two small lamps, a round speedometer, a wide bar and round mirrors
  for (const z of [-0.08, 0.08]) { rod(b, CHROME, [FX, 0.34, z], [0.56, 0.82, z], 0.02); rod(b, coat, [0.56, 0.82, z], [0.5, 1.02, z], 0.03); }
  const lampG = new T.CylinderGeometry(0.1, 0.085, 0.12, 28); lampG.rotateZ(Math.PI / 2); part(lampG, coat, b, 0.62, 0.95, 0);
  const ring = part(new T.TorusGeometry(0.095, 0.012, 8, 32), CHROME, b, 0.685, 0.95, 0); ring.rotation.y = Math.PI / 2;
  const lens = new T.CircleGeometry(0.088, 28); lens.rotateY(Math.PI / 2); part(lens, light(0xfff6e0, 2.4), b, 0.684, 0.95, 0);
  for (const zs of [-1, 1]) { part(new T.SphereGeometry(0.03, 12, 10), light(0xfff0d0, 1.4), b, 0.62, 0.95, zs * 0.16); rod(b, CHROME, [0.58, 0.95, zs * 0.08], [0.62, 0.95, zs * 0.15], 0.006); }
  const dial = new T.CylinderGeometry(0.045, 0.045, 0.03, 20); part(dial, CHROME, b, 0.52, 1.06, 0);
  rod(b, CHROME, [0.5, 1.06, 0], [0.42, 1.12, 0.36], 0.013); rod(b, CHROME, [0.5, 1.06, 0], [0.42, 1.12, -0.36], 0.013);
  for (const zs of [-1, 1]) {
    rod(b, BOOT, [0.43, 1.115, zs * 0.3], [0.41, 1.125, zs * 0.4], 0.02);
    rod(b, CHROME, [0.45, 1.11, zs * 0.25], [0.44, 1.3, zs * 0.3], 0.006);
    const m = part(new T.CylinderGeometry(0.045, 0.045, 0.012, 20), CHROME, b, 0.44, 1.32, zs * 0.3); m.rotation.z = Math.PI / 2;
  }
  // tail lamp and number plate on the rear mudguard
  part(new T.BoxGeometry(0.04, 0.04, 0.09), light(0xff3040, 1.8), b, -0.98, 0.62, 0).rotation.z = 0.5;
  part(new T.BoxGeometry(0.012, 0.1, 0.18), light(0xffffff, 0.15), b, -1.0, 0.52, 0).rotation.z = -0.2;
  // the rider sits upright, hands on the wide bar, feet on pegs by the engine
  const P = person({ top: JACKET, arm: JACKET, bottom: JEANS, leg: JEANS, shoe: BOOT, glove: BOOT, helmet: true });
  P.root.rotation.y = Math.PI / 2; P.root.position.set(-0.3, 0, 0); b.add(P.root);
  P.body.position.y = 0.95;
  P.spine.rotation.x = RIDER_LEAN; P.head.rotation.x = -0.18;
  for (const leg of P.legs) { leg.hip.rotation.x = -1.3; leg.hip.rotation.z = leg.side * 0.18; leg.knee.rotation.x = 1.55; leg.ankle.rotation.x = -0.2; }
  for (const arm of P.arms) { arm.shoulder.rotation.x = -0.85; arm.shoulder.rotation.z = arm.side * 0.25; arm.elbow.rotation.x = -0.45; }
  bike.rider = P; bike.r = 0.34;
}

// ---------- The car: own design, a low mid-engine sports car (wedge nose, cab forward, wide hips) ----------
// The side profile is extruded across, then bent: the cabin narrows towards the roof, the nose tapers,
// the rear haunches swell over the wheels. Glass and trim are laid on the skin, found by looking at it.
// a sporty wheel: low tyre, dark ten-spoke rim with a bright lip, a brake disc and a coloured caliper that does not turn
function sportWheel(parent, x, z, r, width, caliperMat) {
  const g = joint(parent, x, r, z), out = Math.sign(z), face = out * width / 2;
  const tg = new T.CylinderGeometry(r, r, width, 44); tg.rotateX(Math.PI / 2); part(tg, TYRE, g);
  const spin = joint(g, 0, 0, 0), RIM = new T.MeshStandardMaterial({ color: 0x2c2f36, metalness: 0.9, roughness: 0.3 });
  const dish = new T.CylinderGeometry(r * 0.7, r * 0.7, 0.01, 40); dish.rotateX(Math.PI / 2); part(dish, DARK, spin, 0, 0, face - out * 0.05);
  const disc = new T.CylinderGeometry(r * 0.52, r * 0.52, 0.02, 40); disc.rotateX(Math.PI / 2); part(disc, METAL, spin, 0, 0, face - out * 0.035);
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; const sp = part(new T.BoxGeometry(0.022, r * 0.58, 0.02), RIM, spin, Math.sin(a) * r * 0.37, Math.cos(a) * r * 0.37, face - out * 0.008); sp.rotation.z = -a; }
  const lip = part(new T.TorusGeometry(r * 0.71, 0.013, 8, 48), CHROME, spin, 0, 0, face - out * 0.006);
  const hub = new T.CylinderGeometry(0.045, 0.045, 0.03, 20); hub.rotateX(Math.PI / 2); part(hub, RIM, spin, 0, 0, face);
  part(new T.BoxGeometry(0.16, 0.09, 0.05), caliperMat, g, r * 0.3, r * 0.38, face - out * 0.06).rotation.z = -0.6;
  return spin;
}
const car = vehicle();
{
  const b = car.body, D = 1.7, WB = 1.4, AR = 0.43, R = 0.34;
  const dy = 0.2 - R, dx = Math.sqrt(AR * AR - dy * dy), sA = Math.atan2(dy, dx);
  const s = new T.Shape();
  s.moveTo(2.15, 0.2);
  s.lineTo(WB + dx, 0.2); s.absarc(WB, R, AR, sA, Math.PI - sA, false);      // front wheel arch
  s.lineTo(-WB + dx, 0.2); s.absarc(-WB, R, AR, sA, Math.PI - sA, false);    // rear wheel arch
  s.lineTo(-2.15, 0.2);
  s.quadraticCurveTo(-2.36, 0.22, -2.36, 0.46); s.lineTo(-2.33, 0.82); s.quadraticCurveTo(-2.31, 0.9, -2.12, 0.9);   // the tail
  s.lineTo(-1.35, 0.93); s.quadraticCurveTo(-0.75, 0.97, -0.35, 1.06);       // engine cover up to the roof
  s.quadraticCurveTo(-0.02, 1.12, 0.28, 1.07);                                // a short roof
  s.lineTo(1.0, 0.85);                                                        // a steep windshield
  s.quadraticCurveTo(1.75, 0.8, 2.22, 0.6); s.quadraticCurveTo(2.42, 0.52, 2.39, 0.36); s.quadraticCurveTo(2.34, 0.2, 2.15, 0.2);   // long hood, low nose
  const bend = v => {
    const cabin = 1 - 0.34 * smoothstep(0.8, 1.12, v.y);
    const nose = 1 - 0.2 * smoothstep(1.5, 2.45, v.x) ** 1.3, tail = 1 - 0.07 * smoothstep(-1.9, -2.45, v.x);
    const hips = 1 + 0.06 * Math.exp(-(((v.x + 1.3) / 0.7) ** 2)) * smoothstep(0.35, 0.65, v.y) * (1 - smoothstep(0.78, 0.95, v.y));
    v.z *= cabin * nose * tail * hips;
  };
  const shell = refine(new T.ExtrudeGeometry(s, { depth: D, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.05, bevelSegments: 5, curveSegments: 40 }).translate(0, 0, -D / 2));
  reshape(shell, bend);
  const coat = paint(0xc0171d);
  part(shell, DOUBLE(coat), b);
  const top = (x, z = 0) => hitOn(shell, new T.Vector3(x, 5, z), new T.Vector3(0, -1, 0))?.y ?? 1;
  const back = y => hitOn(shell, new T.Vector3(-6, y, 0), new T.Vector3(1, 0, 0))?.x ?? -2.3;
  const front = (y, z) => hitOn(shell, new T.Vector3(6, y, z), new T.Vector3(-1, 0, 0))?.x ?? 2.3;
  // glass laid on the skin: a band that follows the top from x0 to x1, as wide as w, bent like the body
  const band = (x0, x1, w, material, n) => {
    const up = [], sh = new T.Shape();
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n; up.push([x, top(x) + 0.014]); }
    sh.moveTo(up[0][0], up[0][1] + 0.012); for (const [x, y] of up.slice(1)) sh.lineTo(x, y + 0.012);
    for (const [x, y] of up.slice().reverse()) sh.lineTo(x, y);
    const g = new T.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false, curveSegments: 4 }); g.translate(0, 0, -w / 2);
    return part(reshape(g, bend), material, b);
  };
  band(0.3, 0.99, D * 0.9, GLASS, 1);           // windshield: one flat pane
  band(-0.42, -1.25, 0.95, GLASS, 8);           // the glass over the engine, in slats
  // side windows: a teardrop just outside the skin
  const win = new T.Shape(); win.moveTo(0.95, 0.865); win.lineTo(0.32, 1.04); win.lineTo(-0.28, 1.045); win.lineTo(-0.95, 0.93); win.lineTo(-0.2, 0.87); win.closePath();
  const wg = new T.ExtrudeGeometry(win, { depth: D + 0.16, bevelEnabled: false }); wg.translate(0, 0, -(D + 0.16) / 2);
  part(reshape(wg, bend), GLASS, b).castShadow = false;
  for (const zs of [-1, 1]) {
    // a deep air intake in front of the rear wheel, and the door's front edge
    const z = zs * sideAt(shell, -0.6, 0.6);
    const ia = new T.Shape(); ia.moveTo(-0.22, 0.42); ia.lineTo(-0.92, 0.42); ia.lineTo(-0.92, 0.72); ia.quadraticCurveTo(-0.6, 0.8, -0.3, 0.74); ia.closePath();
    const ig = new T.ExtrudeGeometry(ia, { depth: 0.02, bevelEnabled: false }); ig.translate(0, 0, -0.01);
    part(ig, DARK, b, 0, 0, z);
    part(new T.BoxGeometry(0.008, 0.48, 0.01), DARK, b, 0.97, 0.56, zs * sideAt(shell, 0.97, 0.56));
    // a mirror on a thin stalk
    const mz = zs * (sideAt(shell, 0.86, 0.86) + 0.1);
    rod(b, DARK, [0.88, 0.86, zs * sideAt(shell, 0.88, 0.86)], [0.86, 0.92, mz], 0.012);
    part(new T.SphereGeometry(1, 16, 12), coat, b, 0.84, 0.93, mz, 0.09, 0.05, 0.07);
    // a dark well in the arch, so it does not look hollow
  }
  for (const x of [-WB, WB]) { const well = new T.CylinderGeometry(AR + 0.01, AR + 0.01, 1.2, 32); well.rotateX(Math.PI / 2); part(well, DARK, b, x, R, 0); }
  // the nose: thin headlights on the hood corners, low intakes; the tail: a light bar, a diffuser and two pipes
  for (const zs of [-1, 1]) {
    const hx = 2.1, hz = zs * 0.6, y0 = top(hx - 0.12, hz), y1 = top(hx + 0.12, hz);
    const lamp = part(new T.BoxGeometry(0.26, 0.02, 0.22), light(0xfff6e0, 2.4), b, hx, (y0 + y1) / 2 + 0.006, hz);
    lamp.rotation.z = Math.atan2(y1 - y0, 0.24); lamp.rotation.y = -zs * 0.25;
    part(new T.BoxGeometry(0.05, 0.13, 0.42), DARK, b, front(0.32, zs * 0.5) - 0.01, 0.32, zs * 0.5);
    part(new T.CylinderGeometry(0.055, 0.055, 0.14, 20).rotateZ(Math.PI / 2), CHROME, b, back(0.36) + 0.02, 0.36, zs * 0.14);
    part(new T.BoxGeometry(0.05, 0.09, 0.16), light(0xff3040, 1.6), b, back(0.74) + 0.01, 0.74, zs * 0.72);
  }
  part(new T.BoxGeometry(0.05, 0.09, 0.55), DARK, b, front(0.3, 0) - 0.01, 0.3, 0);
  part(new T.BoxGeometry(0.04, 0.035, 1.25), light(0xff3040, 1.6), b, back(0.78) + 0.005, 0.78, 0);
  part(new T.BoxGeometry(0.03, 0.1, 0.38), light(0xffffff, 0.15), b, back(0.58) - 0.005, 0.58, 0);   // number plate
  part(new T.BoxGeometry(0.4, 0.1, 1.2), DARK, b, back(0.26) + 0.18, 0.25, 0);                       // diffuser
  const caliper = mat(0xf0b429, 0.4);
  for (const [x, w] of [[WB, 0.28], [-WB, 0.33]]) for (const zs of [-1, 1]) car.wheels.push(sportWheel(car.group, x, zs * (0.58 + w / 2), R, w, caliper));
  car.r = R;
}

// ---------- The bus: own design, a long-distance coach: tall, smooth, a big raked windscreen ----------
const bus = vehicle();
{
  const b = bus.body, L = 6, D = 2.4, R = 0.52, AR = 0.62, BOT = 0.42, H = 3.62, AXLES = [3.65, -2.6, -3.95];
  const dy = BOT - R, dx = Math.sqrt(AR * AR - dy * dy), sA = Math.atan2(dy, dx);
  const s = new T.Shape();
  s.moveTo(L - 0.2, BOT);
  for (const x of AXLES) { s.lineTo(x + dx, BOT); s.absarc(x, R, AR, sA, Math.PI - sA, false); }   // wheel arches, front to back
  s.lineTo(-L + 0.2, BOT); s.quadraticCurveTo(-L, BOT, -L, BOT + 0.2);
  s.lineTo(-L, H - 0.3); s.quadraticCurveTo(-L, H, -L + 0.35, H);         // the back
  s.lineTo(L - 0.9, H); s.quadraticCurveTo(L - 0.25, H, L - 0.18, H - 0.35);   // roof, curving into the front
  s.lineTo(L + 0.1, 1.25); s.quadraticCurveTo(L + 0.14, 0.9, L + 0.08, 0.6); s.quadraticCurveTo(L + 0.02, BOT, L - 0.2, BOT);
  const shell = refine(new T.ExtrudeGeometry(s, { depth: D, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 4, curveSegments: 24 }).translate(0, 0, -D / 2), 0.3);
  reshape(shell, v => { v.z *= (1 - 0.07 * smoothstep(H - 0.5, H + 0.06, v.y)) * (1 - 0.05 * smoothstep(L - 0.7, L + 0.15, v.x)); });
  const pearl = paint(0xf1f1ee); pearl.metalness = 0.15;
  part(shell, DOUBLE(pearl), b);
  const W = D + 0.16 + 0.02;   // just outside the skin on both sides
  const rounded = (x0, y0, x1, y1, r) => { const q = new T.Shape(); q.moveTo(x0 + r, y0); q.lineTo(x1 - r, y0); q.quadraticCurveTo(x1, y0, x1, y0 + r); q.lineTo(x1, y1 - r); q.quadraticCurveTo(x1, y1, x1 - r, y1); q.lineTo(x0 + r, y1); q.quadraticCurveTo(x0, y1, x0, y1 - r); q.lineTo(x0, y0 + r); q.quadraticCurveTo(x0, y0, x0 + r, y0); return q; };
  const slab = (shape, depth, material) => part(new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -depth / 2), material, b);
  slab(rounded(-L + 0.35, 1.9, L - 1.25, 3.25, 0.18), W, GLASS).castShadow = false;            // one long dark band of windows
  slab(rounded(L - 1.1, 1.55, L - 0.45, 3.2, 0.12), W, GLASS).castShadow = false;               // the driver's window
  part(new T.BoxGeometry(2 * L - 0.2, 0.1, W + 0.01), paint(0x4b4fe0), b, -0.1, 1.72, 0);        // an indigo line under the windows
  const SILVER = mat(0x9a9ea7, 0.4, { metalness: 0.6 });   // a silver skirt, broken by the wheel arches
  for (const [x0, x1] of [[-L + 0.1, AXLES[2] - AR - 0.02], [AXLES[1] + AR + 0.02, AXLES[0] - AR - 0.02], [AXLES[0] + AR + 0.02, L - 0.1]]) part(new T.BoxGeometry(x1 - x0, 0.5, W - 0.01), SILVER, b, (x0 + x1) / 2, 0.68, 0);
  // the windscreen: one big pane on the raked front, a dark band for the route sign, and wipers
  const top = new T.Vector3(L - 0.18 + 0.075, H - 0.42, 0), low = new T.Vector3(L + 0.1 + 0.075, 1.3, 0), mid = top.clone().lerp(low, 0.5);
  const screen = part(new T.BoxGeometry(0.03, top.distanceTo(low), D - 0.12), GLASS, b, mid.x, mid.y, 0); screen.rotation.z = Math.atan2(low.x - top.x, top.y - low.y);
  const sign = part(new T.BoxGeometry(0.035, 0.18, D - 0.6), light(0xffb547, 0.8), b, top.x - 0.02, H - 0.62, 0); sign.rotation.z = screen.rotation.z;
  for (const z of [-0.45, 0.45]) rod(b, DARK, [low.x + 0.02, 1.42, z], [low.x - 0.05, 2.1, z + 0.35], 0.012);
  // the nose: slim lamps at the corners, a grille, a bumper; rabbit-ear mirrors on arms
  for (const zs of [-1, 1]) {
    lampAt(b, 0xfff6e0, 2.2, L + 0.18, 0.98, zs * 0.86, 0.42, 0.1);
    rod(b, DARK, [L - 0.35, H - 0.2, zs * 1.16], [L + 0.35, H - 0.35, zs * 1.22], 0.025);
    rod(b, DARK, [L + 0.35, H - 0.35, zs * 1.22], [L + 0.45, 2.75, zs * 1.2], 0.025);
    part(new T.BoxGeometry(0.08, 0.42, 0.22), DARK, b, L + 0.45, 2.55, zs * 1.2);
    // the back: tall red lamps at the corners
    part(new T.BoxGeometry(0.05, 0.9, 0.16), light(0xff3040, 1.6), b, -L - 0.09, 1.4, zs * 1.08);
  }
  part(new T.BoxGeometry(0.06, 0.32, 1.3), DARK, b, L + 0.17, 0.75, 0);                                  // grille
  part(new T.BoxGeometry(0.12, 0.16, D + 0.05), DARK, b, L + 0.12, 0.48, 0);                             // bumper
  part(new T.BoxGeometry(0.04, 0.16, 0.6), light(0xffffff, 0.15), b, L + 0.2, 0.75, 0).position.z = 0;  // number plate on the grille
  part(new T.BoxGeometry(0.05, 0.7, 1.4), DARK, b, -L - 0.09, 1.0, 0);                                   // engine grille at the back
  for (let y = 0.75; y < 1.3; y += 0.09) part(new T.BoxGeometry(0.06, 0.025, 1.3), METAL, b, -L - 0.1, y, 0);
  part(new T.BoxGeometry(0.06, 0.12, 2.0), light(0xff3040, 1.2), b, -L - 0.09, 3.3, 0);                // a light bar high on the back
  // luggage bays: thin panel lines between the axles; the door on the left (kerb) side
  for (const x of [-1.85, -0.6, 0.65, 1.9]) part(new T.BoxGeometry(0.02, 1.0, W + 0.005), DARK, b, x, 1.15, 0);
  part(new T.BoxGeometry(5.4, 0.02, W + 0.005), DARK, b, -0.6, 1.66, 0);
  const door = slab(rounded(L - 2.05, 0.55, L - 1.2, 3.15, 0.08), 0.04, GLASS); door.position.z = -(D / 2 + 0.1);
  part(new T.BoxGeometry(0.03, 2.6, 0.05), DARK, b, L - 1.625, 1.85, -(D / 2 + 0.11));
  part(new T.CapsuleGeometry(0.3, 3.4, 6, 16).rotateZ(Math.PI / 2), pearl, b, -1.5, H + 0.02, 0, 1, 0.55, 2.6);   // the cooling unit on the roof
  const rimMat = new T.MeshStandardMaterial({ color: 0xc9ccd3, metalness: 1, roughness: 0.3 });
  for (const x of AXLES) {
    const well = new T.CylinderGeometry(AR + 0.01, AR + 0.01, D - 0.7, 32); well.rotateX(Math.PI / 2); part(well, DARK, b, x, R, 0);
    for (const zs of [-1, 1]) bus.wheels.push(wheel(bus.group, x, R, zs * (D / 2 - 0.12), R, 0.32, rimMat, 8));
  }
  bus.r = R;
}

// ---------- The train: own design, a high-speed train with a very long, low nose ----------
const train = vehicle();
{
  const b = train.body, D = 2.8, H0 = 0.95, H1 = 3.95, COACH = 14.6;
  const COACHES = 2;   // the nose car and one more: turned to look from behind, a longer train would fill the view
  const white = paint(0xf4f5f7); white.metalness = 0.2;
  const blue = paint(0x4b4fe0), W = D + 0.24 + 0.02, DOOR = paint(0xe2e4e8); DOOR.metalness = 0.2;
  // round in section: the roof and the floor pull in; the nose narrows to a rounded point
  const bend = v => {
    const roof = 1 - 0.2 * smoothstep(2.6, H1 + 0.12, v.y), floor = 1 - 0.07 * smoothstep(1.5, 0.83, v.y);
    const nose = v.nose ? 1 - 0.62 * smoothstep(0.8, 7.9, v.x) ** 1.5 : 1;
    v.z *= roof * floor * nose;
  };
  for (let c = 0; c < COACHES; c++) {
    const g = joint(b, -c * COACH, 0, 0), s = new T.Shape(), first = c === 0;
    if (first) {
      s.moveTo(-7, H0); s.lineTo(5.6, H0); s.quadraticCurveTo(7.5, H0, 7.85, 1.3);   // the chin rises to a low tip
      s.bezierCurveTo(7.2, 2.0, 4.8, 3.35, 0.8, H1);                                  // a long, gentle nose up to the roof
      s.lineTo(-6.8, H1); s.quadraticCurveTo(-7, H1, -7, H1 - 0.2); s.lineTo(-7, H0);
    } else {
      s.moveTo(-7, H0); s.lineTo(7, H0); s.lineTo(7, H1 - 0.2); s.quadraticCurveTo(7, H1, 6.8, H1);
      s.lineTo(-6.8, H1); s.quadraticCurveTo(-7, H1, -7, H1 - 0.2); s.lineTo(-7, H0);
    }
    const shell = refine(new T.ExtrudeGeometry(s, { depth: D, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 5, curveSegments: 48 }).translate(0, 0, -D / 2), 0.3);
    reshape(shell, v => { v.nose = first; bend(v); });
    part(shell, DOUBLE(white), g);
    const end = first ? 1.2 : 6.6;
    part(new T.BoxGeometry(end + 6.6, 0.55, W), GLASS, g, (end - 6.6) / 2, 2.72, 0).castShadow = false;   // windows
    part(new T.BoxGeometry(end + 6.8, 0.14, W + 0.005), blue, g, (end - 6.8) / 2, 2.2, 0);                // indigo line
    // doors: a pale panel with a dark seam round it and a small window, flat like the window band, which they cut through
    const doorAt = (w, h, x, y, z, m) => part(new T.BoxGeometry(w, h, 0.01), m, g, x, y, z);
    for (const x of first ? [-5.9, -0.2] : [-5.9, 5.9]) for (const zs of [-1, 1]) {
      const z = zs * W / 2;
      doorAt(0.98, 2.16, x, 2.13, z + zs * 0.006, DARK);
      doorAt(0.92, 2.1, x, 2.13, z + zs * 0.012, DOOR);
      doorAt(0.4, 0.55, x, 2.72, z + zs * 0.018, GLASS);
    }
    if (first) {
      // the cockpit glass on top of the nose, and slim lamps low on its sides
      const top = x => hitOn(shell, new T.Vector3(x, 9, 0), new T.Vector3(0, -1, 0))?.y ?? H1;
      // a grid laid on the skin itself, with rounded ends, so the glass follows the nose everywhere
      const NX = 22, NZ = 8, X0 = 2.3, X1 = 4.7, pos = [], idx = [], down = new T.Vector3(0, -1, 0);
      for (let i = 0; i <= NX; i++) {
        const x = X0 + (X1 - X0) * i / NX, e = (2 * i / NX - 1), half = 0.82 * Math.sqrt(Math.max(0, 1 - e ** 6)) * (1 - 0.25 * i / NX);
        for (let j = 0; j <= NZ; j++) { const z = half * (2 * j / NZ - 1), y = hitOn(shell, new T.Vector3(x, 9, z), down)?.y ?? top(x); pos.push(x, y + 0.012, z); }
      }
      for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) { const a = i * (NZ + 1) + j, c = a + NZ + 1; idx.push(a, a + 1, c, a + 1, c + 1, c); }
      const cg = new T.BufferGeometry(); cg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); cg.setIndex(idx); cg.computeVertexNormals();
      const glass = part(cg, GLASS, g); glass.material = GLASS.clone(); glass.material.side = T.DoubleSide; glass.castShadow = false;
      for (const zs of [-1, 1]) {
        const z = zs * (hitOn(shell, new T.Vector3(6.5, 1.5, 9 * zs), new T.Vector3(0, 0, -zs))?.z ?? 0.6) * zs;
        const lamp = part(new T.CapsuleGeometry(0.06, 0.4, 4, 12).rotateZ(Math.PI / 2 - 0.25), light(0xfff6e0, 2.4), g, 6.5, 1.5, zs * Math.abs(z)); lamp.rotation.y = zs * 0.45;
      }
    } else {
      part(new T.BoxGeometry(0.7, 2.6, D - 0.4), DARK, g, 7.3, 2.4, 0);   // the joint to the car ahead
      // the arm that touches the wire, behind a low fairing
      rod(g, METAL, [1.5, H1 + 0.15, 0], [0.4, H1 + 0.9, 0], 0.03); rod(g, METAL, [0.4, H1 + 0.9, 0], [1.3, H1 + 1.45, 0], 0.03);
      part(new T.BoxGeometry(0.12, 0.04, 1.6), METAL, g, 1.3, H1 + 1.47, 0);
      part(new T.CapsuleGeometry(0.2, 1.4, 4, 12).rotateZ(Math.PI / 2), white, g, 3.0, H1 + 0.08, 0, 1, 0.8, 2.2);
    }
    for (const x of [-4.9, 4.9]) {                                                                           // bogies
      part(new T.BoxGeometry(2.8, 0.38, 2.1), DARK, g, x, 0.62, 0);
      for (const dx of [-0.85, 0.85]) for (const zs of [-1, 1]) {
        const w = joint(g, x + dx, 0.42, zs * 0.76); const wg = new T.CylinderGeometry(0.42, 0.42, 0.14, 32); wg.rotateX(Math.PI / 2);
        const spin = joint(w, 0, 0, 0); part(wg, METAL, spin);
        part(new T.BoxGeometry(0.1, 0.62, 0.02), DARK, spin, 0, 0, zs * 0.08); train.wheels.push(spin);
      }
    }
    if (c === COACHES - 1) {   // the last car's back, seen when turned: a door and red lamps
      part(new T.BoxGeometry(0.06, 2.2, 0.9), GLASS, g, -7.15, 2.15, 0);
      for (const z of [-1.0, 1.0]) part(new T.BoxGeometry(0.06, 0.16, 0.36), light(0xff3040, 1.6), g, -7.15, 1.45, z);
    }
  }
  train.r = 0.42; b.position.x = -3;   // the nose a little right of centre, the coaches trailing away
}

// ---------- The auto: own design, a three-wheeled auto-rickshaw, green below and a yellow canvas top ----------
// Narrow at the driver, wide at the passenger bench; open sides; the engine sits under the bench.
const auto = vehicle();
{
  const b = auto.body, R = 0.2, FX = 0.98, RX = -0.62, TRACK = 0.55;
  const green = paint(0x1d8a49), greenIn = green.clone(); greenIn.side = T.DoubleSide;
  const CANVAS = cloth(0xf0c020, 0.85), SEAT = cloth(0x1b1c20, 0.7), RUBBER = mat(0x141518, 0.8);
  // a block with rounded edges: size lx, ly, lz, edge radius e
  const pad = (lx, ly, lz, e) => {
    const s = new T.Shape(); s.moveTo(-lx / 2 + e, -ly / 2 + e); s.lineTo(lx / 2 - e, -ly / 2 + e); s.lineTo(lx / 2 - e, ly / 2 - e); s.lineTo(-lx / 2 + e, ly / 2 - e); s.closePath();
    return new T.ExtrudeGeometry(s, { depth: lz - 2 * e, bevelEnabled: true, bevelThickness: e, bevelSize: e, bevelSegments: 3 }).translate(0, 0, -(lz - 2 * e) / 2);
  };
  const halfW = x => 0.6 - 0.13 * smoothstep(-0.1, 0.75, x);   // half the body width: narrow at the front

  // the front: a tall rounded shield over the front wheel, the headlamp in its middle
  const f = new T.Shape();
  f.moveTo(0.8, 0.44); f.lineTo(1.05, 0.44); f.quadraticCurveTo(1.15, 0.52, 1.14, 0.78); f.quadraticCurveTo(1.11, 1.04, 1.0, 1.13); f.lineTo(0.8, 1.13); f.closePath();
  const nose = refine(new T.ExtrudeGeometry(f, { depth: 0.9, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.035, bevelSegments: 4, curveSegments: 24 }).translate(0, 0, -0.45), 0.08);
  reshape(nose, v => { v.z *= 0.9 + 0.12 * smoothstep(0.44, 1.1, v.y); v.x -= 0.1 * (v.z / 0.5) ** 2 * smoothstep(0.85, 1.05, v.x); });
  part(nose, greenIn, b);
  const faceAt = y => hitOn(nose, new T.Vector3(2, y, 0), new T.Vector3(-1, 0, 0))?.x ?? 1.15;

  // the floor and the box under the passenger bench (the engine lives there)
  const fl = new T.Shape(); fl.moveTo(0.8, -0.45); fl.lineTo(0.8, 0.45); fl.lineTo(-0.1, 0.58); fl.lineTo(-1.18, 0.6); fl.quadraticCurveTo(-1.24, 0.6, -1.24, 0.5); fl.lineTo(-1.24, -0.5); fl.quadraticCurveTo(-1.24, -0.6, -1.18, -0.6); fl.lineTo(-0.1, -0.58); fl.closePath();
  const floorG = new T.ExtrudeGeometry(fl, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 }); floorG.rotateX(-Math.PI / 2);
  part(floorG, DARK, b, 0, 0.34, 0);
  part(new T.BoxGeometry(1.0, 0.012, 0.86), RUBBER, b, 0.28, 0.43, 0);                 // a rubber mat at the driver's feet
  part(pad(0.86, 0.36, 1.18, 0.04), green, b, -0.8, 0.58, 0);                          // the bench box
  part(pad(0.44, 0.11, 1.12, 0.045), SEAT, b, -0.56, 0.81, 0);                         // the bench cushion
  const back = part(pad(0.1, 0.42, 1.12, 0.04), SEAT, b, -0.95, 1.08, 0); back.rotation.z = 0.12;   // its backrest
  // the driver's seat on a post, with a small backrest
  part(pad(0.34, 0.09, 0.46, 0.035), SEAT, b, 0.38, 0.74, 0);
  part(new T.BoxGeometry(0.2, 0.28, 0.26), DARK, b, 0.38, 0.56, 0);
  part(pad(0.06, 0.2, 0.4, 0.025), SEAT, b, 0.2, 0.9, 0).rotation.z = 0.15;

  // the sides: low where you climb in, rising round the bench, with an arch over each rear wheel
  const sd = new T.Shape();
  sd.moveTo(0.8, 0.36); sd.lineTo(RX + 0.3, 0.36); sd.absarc(RX, 0.32, 0.3, 0, Math.PI, false); sd.lineTo(-1.16, 0.36); sd.quadraticCurveTo(-1.25, 0.36, -1.25, 0.46);
  sd.lineTo(-1.25, 0.98); sd.quadraticCurveTo(-1.25, 1.03, -1.18, 1.03); sd.lineTo(-0.98, 1.03);
  sd.bezierCurveTo(-0.86, 1.03, -0.88, 0.76, -0.6, 0.74); sd.lineTo(-0.2, 0.72); sd.bezierCurveTo(0.05, 0.71, 0.1, 0.6, 0.3, 0.6); sd.lineTo(0.8, 0.62); sd.closePath();
  for (const zs of [-1, 1]) {
    const g = refine(new T.ExtrudeGeometry(sd, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2, curveSegments: 20 }), 0.12);
    part(reshape(g, v => { v.z = zs * (halfW(v.x) + v.z - 0.03); }), greenIn, b);
  }
  // the top of each side gets a black rubber edge, and a chrome grab bar runs along the passenger opening
  for (const zs of [-1, 1]) {
    rod(b, CHROME, [0.12, 1.02, zs * halfW(0.12)], [-0.72, 1.06, zs * (halfW(-0.72) + 0.01)], 0.012);
    rod(b, RUBBER, [0.8, 0.63, zs * (halfW(0.8) - 0.015)], [0.3, 0.61, zs * (halfW(0.3) - 0.015)], 0.016);
  }

  // the canvas top: a little dip over the windscreen, a curved roof, closed at the back with a small window
  const c = new T.Shape();
  c.moveTo(1.02, 1.66); c.quadraticCurveTo(1.06, 1.74, 0.96, 1.8); c.quadraticCurveTo(0, 1.92, -1.12, 1.84); c.quadraticCurveTo(-1.28, 1.82, -1.28, 1.7); c.lineTo(-1.24, 1.68); c.quadraticCurveTo(0, 1.8, 1.02, 1.66);
  const top = refine(new T.ExtrudeGeometry(c, { depth: 1.28, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.025, bevelSegments: 4, curveSegments: 20 }).translate(0, 0, -0.64), 0.1);
  part(reshape(top, v => { v.y -= 0.06 * (v.z / 0.69) ** 2; }), DOUBLE(CANVAS), b);
  for (const zs of [-1, 1]) rod(b, RUBBER, [1.0, 1.66, zs * 0.62], [-1.24, 1.66, zs * 0.62], 0.012);   // the hem of the canvas
  const bk = new T.Shape(); bk.moveTo(-1.25, 1.0); bk.lineTo(-0.95, 1.0); bk.bezierCurveTo(-0.84, 1.2, -0.86, 1.5, -0.8, 1.72); bk.lineTo(-1.26, 1.72); bk.closePath();
  const bkG = new T.ExtrudeGeometry(bk, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2, curveSegments: 16 });
  for (const zs of [-1, 1]) part(bkG, CANVAS, b, 0, 0, zs * 0.61 - 0.01);              // canvas wrapping round the back corners
  part(pad(0.04, 0.72, 1.24, 0.015), CANVAS, b, -1.255, 1.36, 0);                       // and closing the back
  part(pad(0.02, 0.2, 0.56, 0.01), GLASS, b, -1.28, 1.44, 0);                           // the back window
  // posts: two up the windscreen, one each side behind the driver
  const SCREEN = new T.MeshPhysicalMaterial({ color: 0xa6b8cc, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.26, clearcoat: 1, depthWrite: false });
  for (const zs of [-1, 1]) {
    rod(b, RUBBER, [0.99, 1.12, zs * 0.46], [0.93, 1.69, zs * 0.5], 0.018);
    rod(b, RUBBER, [0.14, 0.62, zs * (halfW(0.14) - 0.01)], [0.1, 1.7, zs * 0.6], 0.016);
    rod(b, RUBBER, [-1.2, 1.0, zs * 0.6], [-1.2, 1.7, zs * 0.6], 0.016);
  }
  const ws = part(new T.BoxGeometry(0.015, 0.56, 0.92), SCREEN, b, 0.96, 1.405, 0); ws.rotation.z = -0.105; ws.castShadow = false;
  rod(b, RUBBER, [1.0, 1.13, -0.47], [1.0, 1.13, 0.47], 0.016); rod(b, RUBBER, [0.93, 1.68, -0.5], [0.93, 1.68, 0.5], 0.016);
  rod(b, DARK, [0.995, 1.16, -0.02], [0.955, 1.48, 0.2], 0.007);                        // one wiper
  // round mirrors on stalks
  for (const zs of [-1, 1]) {
    rod(b, DARK, [0.97, 1.3, zs * 0.49], [1.04, 1.38, zs * 0.66], 0.008);
    const mg = new T.CylinderGeometry(0.06, 0.06, 0.02, 24); mg.rotateZ(Math.PI / 2);
    const m = part(mg, DARK, b, 1.04, 1.42, zs * 0.68); m.rotation.y = zs * 0.4;
    const mm = new T.CircleGeometry(0.052, 24); mm.rotateY(-Math.PI / 2); part(mm, CHROME, m, -0.012, 0, 0);
  }
  // the face: a round headlamp under a little hood, two indicators up top, a horn grille, a plate
  const hy = 0.84, hx = faceAt(hy);
  const ring = new T.CylinderGeometry(0.1, 0.1, 0.06, 32); ring.rotateZ(Math.PI / 2); part(ring, CHROME, b, hx, hy, 0);
  const lens = new T.CircleGeometry(0.085, 32); lens.rotateY(Math.PI / 2); part(lens, light(0xfff6e0, 2.4), b, hx + 0.031, hy, 0);
  for (const zs of [-1, 1]) { const iy = 1.04, ix = faceAt(iy) - 0.03; part(new T.SphereGeometry(0.035, 16, 10), light(0xffa531, 1.2), b, ix, iy, zs * 0.33, 0.7, 1, 1); }
  const gy = 0.6, gx = faceAt(gy);
  for (let i = 0; i < 4; i++) part(new T.BoxGeometry(0.02, 0.012, 0.2), RUBBER, b, gx - 0.004, gy + 0.03 - i * 0.022, 0);
  part(new T.BoxGeometry(0.02, 0.09, 0.26), mat(0xf2f2ee, 0.5), b, faceAt(0.5) + 0.004, 0.5, 0).rotation.z = -0.3;

  // the front wheel on a short fork under a green mudguard; two at the back under the arches
  const rimMat = new T.MeshStandardMaterial({ color: 0xb9bdc6, metalness: 1, roughness: 0.3 });
  auto.wheels.push(wheel(auto.group, FX, R, 0, R, 0.11, rimMat, 5));
  for (const zs of [-1, 1]) rod(b, DARK, [FX, R, zs * 0.075], [0.94, 0.48, zs * 0.075], 0.018);
  const guard = new T.CylinderGeometry(R + 0.03, R + 0.03, 0.125, 28, 1, true, 1.8, 2.0); guard.rotateX(Math.PI / 2);
  part(guard, greenIn, b, FX, R, 0);
  for (const zs of [-1, 1]) auto.wheels.push(wheel(auto.group, RX, R, zs * TRACK, R, 0.13, rimMat, 5));
  // the back: a spare wheel, red lamps on the corners, a plate, a short exhaust
  const spare = new T.CylinderGeometry(0.19, 0.19, 0.12, 32); spare.rotateZ(Math.PI / 2); part(spare, TYRE, b, -1.34, 0.78, 0);
  const hub = new T.CylinderGeometry(0.12, 0.12, 0.125, 24); hub.rotateZ(Math.PI / 2); part(hub, rimMat, b, -1.34, 0.78, 0);
  for (const zs of [-1, 1]) part(pad(0.04, 0.12, 0.1, 0.012), light(0xff2a3a, 1.6), b, -1.255, 0.86, zs * 0.5);
  part(pad(0.02, 0.1, 0.3, 0.008), mat(0xf2f2ee, 0.5), b, -1.26, 0.5, 0);
  const ex = new T.CylinderGeometry(0.025, 0.025, 0.2, 12); ex.rotateZ(Math.PI / 2); part(ex, METAL, b, -1.28, 0.3, -0.32);

  // the handlebar comes out of the dash, like a scooter's
  rod(b, DARK, [0.82, 1.0, 0], [0.66, 1.14, 0], 0.022);
  rod(b, CHROME, [0.64, 1.14, -0.3], [0.64, 1.14, 0.3], 0.014);
  for (const zs of [-1, 1]) rod(b, RUBBER, [0.64, 1.14, zs * 0.22], [0.64, 1.14, zs * 0.32], 0.022);
  part(pad(0.04, 0.12, 0.2, 0.015), DARK, b, 0.7, 1.2, 0).rotation.z = 0.4;           // the meter
  // the driver, sitting up, hands on the bar
  const P = person({ top: TEE, bottom: JEANS, leg: JEANS });
  P.root.rotation.y = Math.PI / 2; P.root.position.set(0.36, 0, 0); b.add(P.root);
  P.body.position.y = 0.92; P.spine.rotation.x = 0.08;
  for (const leg of P.legs) { leg.hip.rotation.x = -1.5; leg.hip.rotation.z = leg.side * 0.08; leg.knee.rotation.x = 1.45; leg.ankle.rotation.x = 0.05; }
  for (const arm of P.arms) { arm.shoulder.rotation.x = -1.0; arm.shoulder.rotation.z = arm.side * 0.2; arm.elbow.rotation.x = -0.4; }
  auto.driver = P; auto.r = R;
}

// ---------- The plane: own design, a twin-engine airliner, white with an indigo tail ----------
const plane = vehicle();
{
  const b = plane.body, white = paint(0xf3f4f7), grey = new T.MeshStandardMaterial({ color: 0xc8ccd4, metalness: 0.6, roughness: 0.35 }), blue = paint(0x4b4fe0);
  white.metalness = 0.15;
  const prof = [[0, -6.05], [0.14, -6], [0.42, -5], [0.72, -3.6], [0.8, -2.6], [0.8, 3.4], [0.74, 4.5], [0.6, 5.2], [0.38, 5.7], [0.16, 5.98], [0, 6.05]].map(([r, y]) => new T.Vector2(r, y));
  const fus = new T.LatheGeometry(prof, 48); fus.rotateZ(-Math.PI / 2); part(fus, white, b);
  part(new T.SphereGeometry(1, 24, 12), GLASS, b, 5.15, 0.3, 0, 0.42, 0.16, 0.5);   // cockpit windows
  const winG = new T.SphereGeometry(0.06, 10, 8), wins = new T.InstancedMesh(winG, GLASS, 40), m4 = new T.Matrix4();
  let n = 0; for (let x = -3.2; x <= 3.6; x += 0.36) for (const z of [-0.77, 0.77]) { if (n < 40) wins.setMatrixAt(n++, m4.makeScale(1, 1.3, 0.6).setPosition(x, 0.24, z)); }
  wins.count = n; b.add(wins);
  const flat = (pts, thick, material, y, dihedral) => {   // a wing-like plate from a plan view (x forward, z out)
    const s = new T.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) s.lineTo(p[0], p[1]);
    const g = new T.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
    g.rotateX(Math.PI / 2); const m = part(g, material, b, 0, y + thick / 2, 0); m.rotation.x = dihedral; return m;
  };
  for (const s of [-1, 1]) {
    flat([[1.4, 0], [-1.6, s * 5.8], [-2.3, s * 5.8], [-1.1, 0]], 0.12, grey, -0.42, -s * 0.06);   // wings
    flat([[-4.5, 0], [-5.5, s * 2.3], [-6.0, s * 2.3], [-5.7, 0]], 0.08, grey, 0.2, -s * 0.04);     // tail planes
    const z = s * 2.1, ng = new T.CylinderGeometry(0.34, 0.3, 1.5, 32); ng.rotateZ(Math.PI / 2);
    part(ng, white, b, 0.75, -0.78, z);
    const ig = new T.CircleGeometry(0.29, 32); ig.rotateY(Math.PI / 2); part(ig, DARK, b, 1.51, -0.78, z);
    part(new T.BoxGeometry(0.9, 0.3, 0.08), grey, b, 0.35, -0.55, z);
  }
  const fin = new T.Shape(); fin.moveTo(-3.7, 0.4); fin.lineTo(-5.5, 2.55); fin.lineTo(-6.1, 2.55); fin.lineTo(-5.95, 0.4);
  part(new T.ExtrudeGeometry(fin, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 }), blue, b, 0, 0, -0.05);
  plane.group.traverse(o => { o.castShadow = false; });
  plane.r = 1;
}
const PLANE_Y = 4;

// clouds: soft puffs that drift back past the plane
// one painted puff: overlapping soft blobs, lit from above, so it needs no light of its own
const puff = canvasTexture(256, 128, (g, w, h) => {
  const blobs = [[0.3, 0.62, 0.22], [0.48, 0.45, 0.28], [0.68, 0.58, 0.22], [0.58, 0.68, 0.2], [0.4, 0.7, 0.18], [0.2, 0.72, 0.13], [0.82, 0.72, 0.12]];
  for (const [bx, by, br] of blobs) {
    const r = g.createRadialGradient(bx * w, by * h, 0, bx * w, by * h, br * w);
    r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(0.55, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  }
  g.globalCompositeOperation = 'source-atop';   // a cooler underside
  const s = g.createLinearGradient(0, h * 0.35, 0, h); s.addColorStop(0, 'rgba(255,255,255,0)'); s.addColorStop(1, 'rgba(150,160,185,0.55)');
  g.fillStyle = s; g.fillRect(0, 0, w, h);
});
const cloudMat = new T.SpriteMaterial({ map: puff, transparent: true, opacity: 0, depthWrite: false, fog: true });
const clouds = [];
{
  // across: sideways from the flight line (the camera sits at about -19); y: above or below the plane
  const spots = [[14, -8], [-16, -3], [26, 4], [-28, 8], [8, -12], [-10, 11], [36, -5], [-38, -9]];   // both sides, as the view can turn
  for (let i = 0; i < 16; i++) {
    const c = new T.Group(); scene.add(c);
    const k = 9 + (i * 7 % 5) * 2;
    const own = cloudMat.clone();   // each cloud fades on its own when it comes near the camera
    for (let j = 0; j < 3; j++) { const s = new T.Sprite(own); s.position.set((j - 1) * k * 0.45, Math.sin(j * 2.1 + i) * k * 0.06, (j - 1) * k * 0.2); s.scale.set(k * (0.8 + 0.2 * j), k * (0.4 + 0.1 * j), 1); c.add(s); }
    const [across, y] = spots[i % spots.length];
    c.userData = { along: -70 + i * 140 / 16, across: across + Math.sign(across) * (i % 3) * 2, y, mat: own };
    clouds.push(c);
  }
}

// The floor and colours take the page theme: dark melts into the black stage, light into the white one
function applyTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  floorMat.color.set(dark ? 0x17181c : 0xe6e8ee);
  roadMat.color.set(dark ? 0x3a3b40 : 0xb9bcc4);
  bedMat.color.set(dark ? 0x55575e : 0xc4c6cc);
  cloudMat.color.set(dark ? 0x7d8290 : 0xffffff); for (const c of clouds) c.userData.mat.color.copy(cloudMat.color);
  shadowStrength = dark ? 0.55 : 0.28;
  scene.fog = new T.Fog(dark ? 0x141518 : 0xeceef3, 5, 14);   // the far floor melts into the stage, no horizon line
  key.intensity = dark ? 2.6 : 2.2;
}
let shadowStrength = 0.4;
new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

// ---------- What each ride looks like ----------
// shot: camera distance, height and where it looks; floor: which floor shows; top: the fastest the floor moves (m/s), so it never blurs
const RIDES = {
  walk:  { obj: walker,       shot: { dist: 4.4,  y: 1.02, look: 0.9, rise: 0, back: 0 }, light: 4,  floor: 'dots', caption: (k, ms) => k < 0.6 ? 'Standing still' : ms > 2.2 ? 'Jogging' : 'Walking' },
  bike:  { obj: bike.group,   shot: { dist: 7.6,  y: 1.55, look: 0.78, rise: 0, back: 0 }, light: 4,  floor: 'road', top: 24, v: bike, caption: k => k < 1 ? 'By bike, stopped' : 'By bike' },
  car:   { obj: car.group,    shot: { dist: 11.5, y: 2.1,  look: 0.75, rise: 0, back: 0 }, light: 5,  floor: 'road', top: 30, v: car,  caption: k => k < 1 ? 'By car, stopped' : 'By car' },
  bus:   { obj: bus.group,    shot: { dist: 22,   y: 4,    look: 1.5, rise: 1.5, back: 4 },  light: 9,  floor: 'road', top: 22, v: bus,  caption: k => k < 1 ? 'By bus, stopped' : 'By bus' },
  auto:  { obj: auto.group,   shot: { dist: 8,    y: 1.75, look: 0.85, rise: 0, back: 0 }, light: 4,  floor: 'road', top: 20, v: auto, caption: k => k < 1 ? 'By auto, stopped' : 'By auto' },
  train: { obj: train.group,  shot: { dist: 30,   y: 5.6,  look: 1.6, rise: 3, back: 14 },  light: 14, floor: 'rail', top: 36, v: train, caption: k => k < 1 ? 'By train, stopped' : 'By train' },
  plane: { obj: plane.group,  shot: { dist: 28,   y: 6.8,  look: PLANE_Y - 0.3, rise: 0, back: 0 }, light: 8, floor: 'sky', top: 45, v: plane, caption: () => 'Flying' },
};
for (const r of Object.values(RIDES)) { r.away = Math.max(30, r.shot.dist * 2.2); r.enter = Math.max(16, r.shot.dist * 1.2); r.place = r.away; }
RIDES.walk.place = 0;
const view = { ...RIDES.walk.shot };

let mode = 'walk', picked = 'car', target = 0, x = 0, vel = 0, phase = 0, travel = 0, skyTravel = 0;
let steps = false, sensor = false, want = 'walk', wantSince = 0, shownCaption = '';
const KMH = 1 / 3.6;   // one km/h in m/s

// Which ride shows. Walking: the phone feels steps, or without a motion sensor a walking pace.
// A plane: over 250 km/h, and it stays a plane until you walk. Otherwise the ride you picked.
// Standing still keeps the last ride ("stopped").
function decide(ms) {
  if (ms < 15 * KMH && (steps || (!sensor && ms > 0.6 && ms < 8 * KMH))) return 'walk';
  if (ms > 250 * KMH || mode === 'plane') return 'plane';
  if (ms >= (sensor ? 2 : 8) * KMH) return picked;
  return mode;
}
// A change must hold a moment, so one missed step or one GPS jump does not flip it: 2 seconds, 5 for a plane.
function choose(now) {
  const m = decide(target);
  if (m !== want) { want = m; wantSince = now; }
  if (want !== mode && now - wantSince >= (want === 'plane' ? 5000 : 2000)) setMode(want);
}
function setMode(m) {
  if (m === mode) return;
  mode = m; const r = RIDES[m];
  if (Math.abs(r.place) > r.away * 0.5) r.place = -r.enter;   // it comes in from behind
  lightFor(r.light);
}
lightFor(4);

function resize() { const r = stage.getBoundingClientRect(); if (!r.width) return; renderer.setSize(r.width, r.height, false); camera.aspect = r.width / r.height; camera.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(stage); resize();

// ---- Turning with a finger (or the mouse) ----
// A sideways drag turns the view round the model; it keeps turning a little after the finger lets go
// and then stays where it was left. A double tap brings it back to the first view. Up and down still
// scroll the page (touch-action: pan-y on the stage).
const TURN = { perWidth: 1.2 * Math.PI, friction: 3.5, home: 7 };   // half-turns for one stage width; how fast it slows; how fast it comes back
let spin = 0, spinVel = 0, homing = false, drag = null, lastTap = 0;
const canvas = renderer.domElement;
canvas.style.cursor = 'grab';
canvas.addEventListener('pointerdown', e => {
  if (e.button > 0) return;
  drag = { id: e.pointerId, x: e.clientX, t: performance.now(), moved: 0 };
  spinVel = 0; homing = false; snapping = false;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  canvas.style.cursor = 'grabbing';
  run();
});
canvas.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const now = performance.now(), dx = e.clientX - drag.x, turn = -dx / Math.max(1, stage.clientWidth) * TURN.perWidth;
  spin += turn; drag.moved += Math.abs(dx);
  const secs = Math.max(0.008, (now - drag.t) / 1000);
  spinVel = spinVel * 0.4 + turn / secs * 0.6;   // smoothed, for the glide after letting go
  drag.x = e.clientX; drag.t = now;
  if (drag.moved > 6) opts.onTurn?.();
});
const endDrag = e => {
  if (!drag || e.pointerId !== drag.id) return;
  const now = performance.now();
  if (now - drag.t > 80) spinVel = 0;   // the finger stopped before it let go: no glide
  if (drag.moved <= 6 && e.type === 'pointerup') {   // a tap; two quick taps bring the first view back
    if (now - lastTap < 350) { homing = true; spinVel = 0; lastTap = 0; } else lastTap = now;
  }
  drag = null; canvas.style.cursor = 'grab';
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
function turnStep(dt) {
  if (drag) return;
  if (homing) {
    spin = Math.atan2(Math.sin(spin), Math.cos(spin));   // the short way back
    const w = TURN.home; spinVel += (-w * w * spin - 2 * w * spinVel) * dt; spin += spinVel * dt;
    if (Math.abs(spin) < 0.0005 && Math.abs(spinVel) < 0.001) { spin = 0; spinVel = 0; homing = false; }
  } else if (filmOn() && (snapping || Math.abs(spinVel) < 0.6)) {   // the film has a video every 45 degrees: settle on the nearest
    snapping = true;
    const goal = Math.round(spin / QUARTER) * QUARTER, w = TURN.home;
    spinVel += (w * w * (goal - spin) - 2 * w * spinVel) * dt; spin += spinVel * dt;
    if (Math.abs(goal - spin) < 0.002 && Math.abs(spinVel) < 0.02) { spin = goal; spinVel = 0; snapping = false; }
  } else if (spinVel) {
    spin += spinVel * dt; spinVel *= Math.exp(-TURN.friction * dt);
    if (Math.abs(spinVel) < 0.002) spinVel = 0;
  }
}
const QUARTER = Math.PI / 4;
const FILM_CAPTION = { idle: 'Standing still', walk: 'Walking', jog: 'Jogging' };
let snapping = false;

// ---------- The person on film: rendered in Blender ahead of time (man/), shown once it has loaded ----------
// The person is made with MakeHuman and moves by Quaternius (both CC0, LICENSE-man.txt). For standing,
// walking and jogging there is a looping video from every 45 degrees and a photo every 10 degrees for
// turning, for the dark and the light page. While a finger turns him the photos show; when the turn ends,
// the view settles on the nearest 45 degrees and that video plays on from the same moment. Until the
// first video has loaded, or when one cannot load (offline, for example), the drawn walker shows instead.
const FILM = { dir: 'man/', video: 45, photo: 10 };
const filmBox = document.createElement('div'); filmBox.className = 'film'; filmBox.style.opacity = 0;
const reels = [0, 1].map(() => {
  const v = document.createElement('video');
  v.muted = true; v.loop = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto'; v.className = 'off';
  filmBox.append(v); return v;
});
const still = document.createElement('img'); still.alt = ''; still.className = 'off'; filmBox.append(still);
canvas.after(filmBox);
let reel = 0, filmUrl = '', filmMove = 'idle', playingMove = '', filmReady = false, filmBroken = false, filmShow = 0;
const kept = {};   // the turning photos of a move, loaded once he has shown for a moment, so the first turn is smooth
let filmSeen = 0;
function keepPhotos() {
  const key = pageTheme() + filmMove;
  if (!kept[key]) kept[key] = Array.from({ length: 360 / FILM.photo }, (_, i) => { const p = new Image(); p.src = filmPhoto(filmMove, i * FILM.photo); return p; });
}
const pageTheme = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
const deg = a => ((Math.round(a) % 360) + 360) % 360;
const filmAngle = () => -spin * 180 / Math.PI;   // turning the view one way turns him the other way
const filmVideo = (m, a) => `${FILM.dir}${pageTheme()}/${m}-${deg(Math.round(a / FILM.video) * FILM.video)}.mp4`;
const filmPhoto = (m, a) => `${FILM.dir}${pageTheme()}/${m}-turn-${String(deg(Math.round(a / FILM.photo) * FILM.photo)).padStart(3, '0')}.webp`;
function filmOn() { return mode === 'walk' && filmReady && !filmBroken; }
function filmRate(kmh) {   // the steps keep pace with the speed
  if (filmMove === 'walk') return Math.min(1.6, Math.max(0.7, kmh / 3.5));
  if (filmMove === 'jog') return Math.min(1.3, Math.max(0.8, kmh / 10));
  return 1;
}
// load a loop in the hidden video, start it where the old one was (same move) or at 0, then fade over
function filmPlay(url, keepTime) {
  if (url === filmUrl) return;
  filmUrl = url;
  const from = reels[reel], to = reels[1 - reel], t = keepTime ? from.currentTime : 0;
  to.onloadeddata = () => {
    if (filmUrl !== url) return;
    try { to.currentTime = t % (to.duration || 1); } catch {}
    to.classList.remove('off'); from.classList.add('off'); reel = 1 - reel;
    setTimeout(() => from.pause(), 300);
    filmReady = true;
  };
  to.onerror = () => { if (filmUrl === url) filmBroken = true; };   // the drawn walker comes back
  to.src = url;
}
function filmStep(dt, kmh) {
  const want = mode === 'walk' && !filmBroken;
  // the move, with a little room either side so a speed near a limit does not flip it
  const m = filmMove;
  filmMove = kmh < (m === 'idle' ? 1 : 0.6) ? 'idle' : kmh > (m === 'jog' ? 7.6 : 8.2) ? 'jog' : 'walk';
  const settled = !drag && !homing && !snapping && !spinVel && Math.abs(spin - Math.round(spin / QUARTER) * QUARTER) < 1e-6;
  const live = reels[reel];
  if (want && (settled || !filmReady)) {
    filmPlay(filmVideo(filmMove, filmAngle()), playingMove === filmMove);
    playingMove = filmMove;
    if (filmReady && live.src.endsWith(filmUrl)) { still.classList.add('off'); if (live.paused && !holds.size) live.play().catch(() => {}); }
  } else if (want) {
    // turning: the photos, once they are there (the video waits where it was)
    keepPhotos();
    const u = filmPhoto(filmMove, filmAngle()); if (still.getAttribute('src') !== u) still.src = u;
    if (still.complete && still.naturalWidth) { still.classList.remove('off'); live.pause(); }
  }
  live.playbackRate = filmRate(kmh);
  filmShow += ((filmOn() ? 1 : 0) - filmShow) * Math.min(1, dt * 5);
  if (filmShow < 0.01) { filmShow = 0; for (const v of reels) v.pause(); }
  if (filmShow > 0.995) filmShow = 1;
  filmBox.style.opacity = filmShow;
  // about 180 KB per move, only after he has shown for 1.5 seconds (not for a quick look)
  if (filmShow === 1) { filmSeen += dt; if (filmSeen > 1.5) keepPhotos(); } else filmSeen = 0;
}

// Drawing stops while the stage is out of view, the HUD covers it, or the 3D ride is off.
const holds = new Set();
let raf = 0, last = 0, start = performance.now(), slow = 0, counted = 0;
function run() { if (!raf && !holds.size) { last = performance.now(); raf = requestAnimationFrame(frame); } }
function hold(reason, on) { if (on) holds.add(reason); else holds.delete(reason); if (holds.size) for (const v of reels) v.pause(); run(); }
new IntersectionObserver(e => hold('unseen', !e[e.length - 1].isIntersecting)).observe(stage);

const fadeTo = (m, goal, dt) => { m.opacity += (goal - m.opacity) * Math.min(1, dt * 3); };
function frame(now) {
  raf = 0;
  if (holds.size) return;
  raf = requestAnimationFrame(frame);
  const gap = now - last, dt = Math.min(0.05, gap / 1000), t = (now - start) / 1000; last = now;
  // a slow phone: after 2 seconds of frames over 28 ms, draw fewer pixels
  if (counted < 120) { counted++; if (gap > 28) slow++; if (counted === 120 && slow > 60 && renderer.getPixelRatio() > 1) { renderer.setPixelRatio(1); resize(); } }
  const w = 2.4; vel += (w * w * (target - x) - 2 * w * vel) * dt; x += vel * dt;     // the speed glides, as on the dial
  const ms = Math.max(0, x), kmh = ms * 3.6;
  choose(now);

  // the one going moves on ahead and out of view, the one coming arrives from behind
  for (const [name, r] of Object.entries(RIDES)) {
    const on = name === mode;
    r.place += ((on ? 0 : r.away) - r.place) * Math.min(1, dt * (on ? 2.4 : 1.2));
    r.obj.position.copy(FWD).multiplyScalar(r.place); if (name === 'plane') r.obj.position.y = PLANE_Y;
    r.obj.visible = on || r.place < r.away * 0.92;
  }
  filmStep(dt, kmh);
  if (filmShow === 1) walker.visible = false;   // the film covers him
  const R = RIDES[mode];
  for (const k of Object.keys(view)) view[k] += (R.shot[k] - view[k]) * Math.min(1, dt * 2.2);
  turnStep(dt);
  // looking from behind along a long train, the camera goes up so it looks over the coaches
  // ...and further back, so it stays behind the last coach
  const behind = Math.max(0, -Math.cos(spin - HEADING)) ** 2, far = view.dist + view.back * behind;
  camera.position.set(Math.sin(spin) * far, view.y + view.rise * behind, Math.cos(spin) * far); camera.lookAt(0, view.look, 0);
  key.position.copy(keyBase).applyAxisAngle(UP, spin); rim.position.copy(rimBase).applyAxisAngle(UP, spin);   // the light turns with the view, as in a studio
  if (scene.fog) { scene.fog.near = view.dist * 1.5; scene.fog.far = view.dist * 3 + 5; }

  let move = 0;  // metres the floor moves this frame
  if (mode === 'walk') {
    const s = Math.min(1, ms / 1.1), run = Math.max(0, Math.min(1, (ms - 1.9) / 0.8));
    const stride = 2 * (THIGH + SHIN) * Math.sin((0.38 + 0.2 * run) * Math.max(s, 0.01));   // one step, in metres
    const rate = ms > 0.15 ? Math.PI * ms / Math.max(0.25, stride) : 0;                     // phase per second
    phase += rate * dt;
    if (ms <= 0.15) phase += (Math.round(phase / Math.PI) * Math.PI - phase) * Math.min(1, dt * 5);   // settle into a stand
    pose(walkerP, phase, s, run, t);
    move = ms * dt;
  } else {
    move = Math.min(ms, R.top) * dt * 0.9;
    const v = R.v, shake = Math.min(1, ms / 8);
    if (mode === 'plane') {
      skyTravel += move;
      v.body.position.y = Math.sin(t * 0.9) * 0.25; v.body.rotation.x = Math.sin(t * 0.5) * 0.05; v.body.rotation.z = 0.02 + Math.sin(t * 0.7) * 0.035;
    } else {
      for (const spin of v.wheels) spin.rotation.z -= move / v.r;
      // standing still the engine runs: a soft rock on the springs (a train only breathes a little)
      const idle = 1 - shake, size = { bike: 1, auto: 1.3, car: 1, bus: 2, train: 0.5 }[mode];
      v.body.position.y = Math.sin(t * (mode === 'train' ? 5 : 9)) * (mode === 'bus' ? 0.012 : 0.006) * shake + (0.008 * Math.sin(t * 2.4) + 0.003 * Math.sin(t * 17)) * size * idle;
      v.body.rotation.x = 0.006 * Math.sin(t * 1.3) * size * idle;
      if (mode === 'bike') { v.body.rotation.x += Math.sin(t * 0.8) * 0.02 * shake; v.rider.head.rotation.y = Math.sin(t * 0.6) * 0.05 * shake + 0.35 * Math.sin(t * 0.32) * idle; v.rider.spine.rotation.x = RIDER_LEAN + 0.03 * Math.sin(t * 1.5) * idle; }
      if (mode === 'train') v.body.rotation.x += Math.sin(t * 1.3) * 0.002 * shake;
      if (mode === 'auto') { v.body.rotation.z = Math.sin(t * 11) * 0.004 * shake; v.driver.head.rotation.y = 0.3 * Math.sin(t * 0.32) * idle; }   // an auto rattles along
    }
  }
  travel += mode === 'plane' ? 0 : move;
  for (const tex of [dots, lanes]) tex.offset.y = -travel / (FLOOR / tex.repeat.y);   // the floor slides back under the feet and wheels
  sleepers.offset.y = -travel / SLEEPER;
  const floorKind = R.floor;
  fadeTo(floorMat, floorKind === 'dots' || floorKind === 'rail' ? 1 : 0, dt);
  fadeTo(roadMat, floorKind === 'road' ? 1 : 0, dt);
  fadeTo(bedMat, floorKind === 'rail' ? 1 : 0, dt); railMat.opacity = bedMat.opacity; rails.visible = bed.visible = bedMat.opacity > 0.01;
  fadeTo(cloudMat, floorKind === 'sky' ? 1 : 0, dt);
  shadow.material.opacity += ((floorKind === 'sky' ? 0 : shadowStrength) - shadow.material.opacity) * Math.min(1, dt * 3);
  for (const c of clouds) {
    const u = c.userData, along = ((u.along - skyTravel) % 140 + 210) % 140 - 70;
    c.position.copy(FWD).multiplyScalar(along).addScaledVector(ACROSS, u.across); c.position.y = PLANE_Y + u.y;
    const near = Math.min(1, Math.max(0, (c.position.distanceTo(camera.position) - 16) / 14));
    u.mat.opacity = cloudMat.opacity * near; c.visible = u.mat.opacity > 0.01;
  }
  const text = filmOn() ? FILM_CAPTION[filmMove] : R.caption(kmh, ms); if (text !== shownCaption) caption.textContent = shownCaption = text;
  if (filmShow < 1) renderer.render(scene, camera);   // nothing to draw while the film covers the stage
}

applyTheme();
renderer.compile(scene, camera);   // every material now, so the first bus or plane does not stutter
caption.textContent = shownCaption = RIDES.walk.caption(0, 0);
run();

return {
  // ms: the speed in m/s (0 when standing or the signal is lost); walking: the phone feels steps;
  // motion: the phone has a working motion sensor
  feed(ms, walking, motion) { target = ms; steps = walking; sensor = motion; choose(performance.now()); },   // the ride is right even while nothing is drawn
  pick(name) {
    if (!['bike', 'auto', 'car', 'bus', 'train'].includes(name)) return;
    picked = name;
    if (mode !== 'walk' && mode !== 'plane') { want = name; setMode(name); }
  },
  hold,
  // for tests and screenshots: straight to a ride at a speed, without the glide
  jump(ms, walking, motion) {
    target = x = ms; vel = 0; steps = walking; sensor = motion;
    setMode(decide(ms)); want = mode;
    for (const [name, r] of Object.entries(RIDES)) r.place = name === mode ? 0 : r.away;
    Object.assign(view, RIDES[mode].shot);
  },
  get mode() { return mode; },
  get spin() { return spin; },
  get film() { return { ready: filmReady, broken: filmBroken, move: filmMove, url: filmUrl, show: filmShow, snapping, photo: !still.classList.contains('off') }; },
  turn(a) { spin = a; spinVel = 0; homing = false; },   // for screenshots
};
};
