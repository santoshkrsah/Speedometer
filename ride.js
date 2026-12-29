'use strict';
// Speedometer: the 3D ride under the dial. A walker, a bike, a car, a bus, a train and a plane, all
// own designs drawn with three.js (MIT, LICENSE-three.txt). speedo.js makes it with Ride(stage,
// caption) and feeds it the speed; this file only draws. Walking and flying are found by
// themselves; bike, car, bus or train is what the person picked (GPS cannot tell them apart).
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

// ---------- People: own figure, smooth body, no eyes or mouth (CMF-like) ----------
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
// profiles: [radius, height], bottom to top
const PROFILE = {
  torso: [[0, -0.1], [0.162, -0.1], [0.163, -0.07], [0.148, 0.02], [0.146, 0.1], [0.158, 0.2], [0.166, 0.28], [0.163, 0.33], [0.148, 0.37], [0.11, 0.405], [0.06, 0.425], [0, 0.43]],
  pelvis: [[0, -0.12], [0.11, -0.115], [0.142, -0.06], [0.145, 0.0], [0.13, 0.04], [0, 0.05]],
  sleeve: [[0, -0.14], [0.064, -0.14], [0.066, -0.12], [0.068, -0.05], [0.07, 0.0], [0.05, 0.05], [0, 0.06]],
  upperArm: [[0, -0.32], [0.038, -0.31], [0.04, -0.28], [0.045, -0.22], [0.05, -0.15], [0.048, -0.08], [0, -0.06]],
  forearm: [[0, -0.25], [0.029, -0.24], [0.034, -0.17], [0.043, -0.07], [0.043, -0.02], [0.038, 0.02], [0, 0.03]],
  shortsLeg: [[0, -0.24], [0.097, -0.24], [0.096, -0.225], [0.095, -0.12], [0.097, 0.0], [0, 0.04]],
  thigh: [[0, -0.48], [0.048, -0.47], [0.054, -0.44], [0.06, -0.4], [0.072, -0.3], [0.078, -0.2], [0, -0.17]],
  shin: [[0, -0.42], [0.034, -0.41], [0.036, -0.34], [0.05, -0.2], [0.057, -0.1], [0.052, -0.02], [0.048, 0.03], [0, 0.04]],
  neck: [[0, -0.02], [0.058, -0.02], [0.054, 0.05], [0.05, 0.12], [0, 0.12]],
};
function person(o = {}) {
  const top = o.top || TEE, arm = o.arm || SKIN, bottom = o.bottom || SHORTS, leg = o.leg || SKIN, shoe = o.shoe || SHOE, hand = o.glove || SKIN;
  const long = arm !== SKIN, trousers = leg !== SKIN;
  const root = new T.Group();
  const body = joint(root, 0, 0.965, 0);           // hips
  part(lathe(PROFILE.pelvis), bottom, body, 0, 0, 0, 1.12, 1, 0.8);
  const spine = joint(body, 0, 0.05, 0);
  part(lathe(PROFILE.torso, 36), top, spine, 0, 0, 0, 1.22, 1, 0.8);
  if (!o.helmet) { const collar = part(new T.TorusGeometry(0.062, 0.011, 10, 32), top, spine, 0, 0.405, 0.004, 1.12, 1, 0.95); collar.rotation.x = Math.PI / 2 - 0.12; }
  const chest = joint(spine, 0, 0.4, 0);
  part(lathe(PROFILE.neck), o.helmet ? top : SKIN, chest, 0, -0.02, 0, 1, 1, 0.95);
  const head = joint(chest, 0, 0.12, 0);
  part(new T.SphereGeometry(0.1, 40, 28), SKIN, head, 0, 0.105, -0.004, 0.88, 1.08, 1);           // skull
  part(new T.SphereGeometry(0.075, 32, 20), SKIN, head, 0, 0.055, 0.03, 0.86, 0.86, 0.92);         // jaw and chin
  if (o.helmet) {
    part(new T.SphereGeometry(0.15, 40, 28), HELMET, head, 0, 0.1, 0, 1, 1.02, 1.08);
    part(new T.SphereGeometry(0.152, 40, 16, -0.95, 1.9, Math.PI * 0.36, Math.PI * 0.26), GLASS, head, 0, 0.1, 0.006, 1.02, 1.02, 1.1);
  } else {
    const nose = new T.CapsuleGeometry(0.013, 0.03, 6, 12); nose.rotateX(-0.35);
    part(nose, SKIN, head, 0, 0.088, 0.093);
    for (const s of [-1, 1]) part(new T.SphereGeometry(0.024, 16, 12), SKIN, head, s * 0.087, 0.098, -0.004, 0.4, 1, 0.72);   // ears
    const hair = part(new T.SphereGeometry(0.107, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.52), HAIR, head, 0, 0.112, -0.012, 0.92, 1.1, 1.04);
    hair.rotation.x = -0.32;   // tilted back: low at the nape, a hairline on the forehead
    part(new T.SphereGeometry(0.07, 24, 14), HAIR, head, 0, 0.178, 0.012, 1.25, 0.6, 1.35);   // a little volume on top
  }
  const arms = [-1, 1].map(side => {
    const shoulder = joint(chest, side * 0.205, -0.03, 0);
    part(lathe(long ? PROFILE.sleeve.map(([r, y]) => [r, y === -0.14 ? -0.16 : y]) : PROFILE.sleeve), top, shoulder, 0, -0.01, 0);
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
    // a trainer: rounded upper, thicker grey sole, laces across the top, a heel tab
    const up = new T.CapsuleGeometry(0.048, 0.15, 8, 20); up.rotateX(Math.PI / 2);
    part(up, shoe, ankle, 0, -0.028, 0.048, 1.12, 0.78, 1);
    const sole = new T.CapsuleGeometry(0.03, 0.2, 6, 16); sole.rotateX(Math.PI / 2);
    part(sole, o.helmet ? BOOT : SOLE, ankle, 0, -0.058, 0.046, 1.85, 0.42, 1.05);
    if (!o.helmet) {
      for (let i = 0; i < 3; i++) part(new T.BoxGeometry(0.05, 0.006, 0.008), LACE, ankle, 0, 0.008 - i * 0.004, 0.035 + i * 0.022).rotation.x = -0.3;
      part(new T.BoxGeometry(0.03, 0.05, 0.012), SOLE, ankle, 0, -0.01, -0.052);
    }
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
function vehicle() { const g = new T.Group(); g.rotation.y = HEADING - Math.PI / 2; scene.add(g); const b = joint(g, 0, 0, 0); return { group: g, body: b, wheels: [] }; }

// ---------- The bike: own design, a road motorcycle with a rider ----------
const bike = vehicle();
{
  const b = bike.body, red = paint(0xd8452b);
  for (const x of [-0.72, 0.74]) {
    const w = joint(b, x, 0.34, 0);
    part(new T.TorusGeometry(0.27, 0.07, 16, 48), TYRE, w);
    const spin = joint(w, 0, 0, 0);
    part(new T.TorusGeometry(0.205, 0.022, 10, 40), METAL, spin);
    for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5; const sp = part(new T.BoxGeometry(0.03, 0.2, 0.03), METAL, spin, Math.sin(a) * 0.1, Math.cos(a) * 0.1, 0); sp.rotation.z = -a; }
    const hub = new T.CylinderGeometry(0.05, 0.05, 0.12, 16); hub.rotateX(Math.PI / 2); part(hub, CHROME, spin);
    if (x > 0) { const disc = new T.CylinderGeometry(0.15, 0.15, 0.01, 32); disc.rotateX(Math.PI / 2); part(disc, CHROME, spin, 0, 0, 0.07); }
    bike.wheels.push(spin);
  }
  const fender = part(new T.TorusGeometry(0.35, 0.03, 8, 24, Math.PI * 0.55), red, b, 0.74, 0.34, 0); fender.rotation.z = Math.PI * 0.2;
  // fork, handlebar, lamp
  for (const z of [-0.08, 0.08]) rod(b, CHROME, [0.74, 0.34, z], [0.52, 0.98, z], 0.026);
  rod(b, DARK, [0.5, 1.03, -0.34], [0.5, 1.03, 0.34], 0.018);
  for (const z of [-0.3, 0.3]) rod(b, BOOT, [0.5, 1.03, z * 0.9], [0.5, 1.03, z * 1.15], 0.03);
  const lampG = new T.CylinderGeometry(0.085, 0.07, 0.08, 24); lampG.rotateZ(Math.PI / 2); part(lampG, DARK, b, 0.6, 0.92, 0);
  const lens = new T.CircleGeometry(0.075, 24); lens.rotateY(Math.PI / 2); part(lens, light(0xfff6e0, 2.4), b, 0.641, 0.92, 0);
  // tank, seat, tail
  part(new T.SphereGeometry(1, 32, 20), red, b, 0.2, 0.86, 0, 0.36, 0.17, 0.2);
  const seat = new T.CapsuleGeometry(0.12, 0.42, 6, 16); seat.rotateZ(Math.PI / 2); part(seat, BOOT, b, -0.28, 0.84, 0, 1, 0.55, 1.05);
  const tail = part(new T.SphereGeometry(1, 24, 16), red, b, -0.62, 0.84, 0, 0.3, 0.09, 0.13); tail.rotation.z = 0.25;
  lampAt(b, 0xff3040, 1.6, -0.9, 0.9, 0, 0.12, 0.05);
  // frame, engine, exhaust, swing arm
  rod(b, DARK, [0.5, 0.95, 0], [-0.05, 0.48, 0], 0.035);
  rod(b, DARK, [0.15, 0.85, 0], [-0.45, 0.8, 0], 0.03);
  part(new T.BoxGeometry(0.42, 0.32, 0.28), METAL, b, 0.08, 0.5, 0);
  for (let i = 0; i < 4; i++) part(new T.BoxGeometry(0.03, 0.2, 0.3), DARK, b, -0.02 + i * 0.07, 0.6, 0);
  for (const z of [-0.1, 0.1]) rod(b, DARK, [0, 0.45, z], [-0.72, 0.34, z], 0.025);
  rod(b, CHROME, [0.12, 0.38, 0.16], [-0.25, 0.42, 0.18], 0.035);
  rod(b, CHROME, [-0.25, 0.42, 0.18], [-0.75, 0.56, 0.18], 0.05);
  for (const z of [-0.2, 0.2]) rod(b, DARK, [-0.08, 0.46, z], [-0.08, 0.46, z * 1.5], 0.015);
  // the rider sits on it, facing +x
  const R = person({ top: JACKET, arm: JACKET, bottom: JEANS, leg: JEANS, shoe: BOOT, glove: BOOT, helmet: true });
  R.root.rotation.y = Math.PI / 2; R.root.position.set(-0.36, 0, 0); b.add(R.root);
  R.body.position.y = 0.97;
  R.spine.rotation.x = 0.5; R.head.rotation.x = -0.42;
  for (const leg of R.legs) { leg.hip.rotation.x = -1.15; leg.hip.rotation.z = leg.side * 0.2; leg.knee.rotation.x = 1.95; leg.ankle.rotation.x = -0.5; }
  for (const arm of R.arms) { arm.shoulder.rotation.x = -0.9; arm.shoulder.rotation.z = arm.side * 0.2; arm.elbow.rotation.x = -0.55; }
  bike.rider = R; bike.r = 0.34;
}

// ---------- The car: own design, extruded side profile with a clear-coat paint ----------
const car = vehicle();
{
  const b = car.body;
  const side = new T.Shape();
  side.moveTo(-2.05, 0.32); side.lineTo(2.0, 0.32);
  side.quadraticCurveTo(2.2, 0.34, 2.18, 0.62); side.quadraticCurveTo(2.12, 0.86, 1.2, 0.93);
  side.lineTo(0.38, 1.34); side.quadraticCurveTo(-0.3, 1.43, -0.95, 1.36);
  side.lineTo(-1.72, 0.98); side.quadraticCurveTo(-2.18, 0.95, -2.2, 0.6); side.quadraticCurveTo(-2.18, 0.34, -2.05, 0.32);
  const depth = 1.56, coat = paint(0x4b4fe0);
  part(new T.ExtrudeGeometry(side, { depth, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.09, bevelSegments: 6, curveSegments: 32 }), coat, b, 0, 0, -depth / 2);
  const win = new T.Shape(); win.moveTo(1.08, 0.97); win.lineTo(0.36, 1.3); win.quadraticCurveTo(-0.3, 1.38, -0.88, 1.31); win.lineTo(-1.52, 1.0); win.closePath();
  part(new T.ExtrudeGeometry(win, { depth: depth + 0.27, bevelEnabled: false }), GLASS, b, 0, 0, -(depth + 0.27) / 2).castShadow = false;
  part(new T.BoxGeometry(0.07, 0.36, depth + 0.27), coat, b, -0.22, 1.16, 0).rotation.z = 0.12;
  // windshield: on the slope from the hood to the roof, just above the paint (the bevel adds 0.09)
  part(new T.BoxGeometry(0.9, 0.012, depth + 0.05), GLASS, b, 0.835, 1.224, 0).rotation.z = -0.4636;
  part(new T.BoxGeometry(0.74, 0.012, depth + 0.05), GLASS, b, -1.379, 1.262, 0).rotation.z = 0.4585;   // rear window, seen when turned
  part(new T.BoxGeometry(0.03, 0.12, 0.42), light(0xffffff, 0.15), b, -2.26, 0.52, 0);                     // number plate
  for (const z of [-0.6, 0.6]) { lampAt(b, 0xfff6e0, 2.2, 2.24, 0.72, z); lampAt(b, 0xff3040, 1.6, -2.25, 0.72, z); }
  const rimMat = new T.MeshStandardMaterial({ color: 0xc9ccd3, metalness: 1, roughness: 0.28 });
  for (const x of [-1.35, 1.3]) for (const zs of [-1, 1]) car.wheels.push(wheel(car.group, x, 0.36, zs * (depth / 2 + 0.05), 0.36, 0.26, rimMat, 5));
  car.r = 0.36;
}

// ---------- The bus: own design, a city bus in warm white with an indigo line ----------
const bus = vehicle();
{
  const b = bus.body, L = 5.3, depth = 2.4;
  const side = new T.Shape();
  side.moveTo(-L, 0.5); side.lineTo(L - 0.25, 0.5); side.quadraticCurveTo(L + 0.05, 0.5, L + 0.05, 0.85);
  side.lineTo(L + 0.12, 2.75); side.quadraticCurveTo(L + 0.12, 3.15, L - 0.3, 3.15);
  side.lineTo(-L + 0.3, 3.15); side.quadraticCurveTo(-L, 3.15, -L, 2.8); side.lineTo(-L, 0.5);
  const body = paint(0xeeece6); body.metalness = 0.1;
  part(new T.ExtrudeGeometry(side, { depth, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 4, curveSegments: 24 }), body, b, 0, 0, -depth / 2);
  const W = depth + 0.17;
  part(new T.BoxGeometry(2 * L - 0.6, 0.95, W + 0.02), GLASS, b, -0.3, 2.2, 0).castShadow = false;            // side windows
  for (let x = -L + 1.1; x < L - 1.2; x += 1.45) part(new T.BoxGeometry(0.09, 0.95, W + 0.04), body, b, x, 2.2, 0);   // pillars
  part(new T.BoxGeometry(0.06, 1.55, depth - 0.1), GLASS, b, L + 0.16, 1.98, 0).rotation.z = -0.03;           // windscreen
  part(new T.BoxGeometry(0.06, 0.22, depth - 0.5), light(0xffb547, 0.9), b, L + 0.16, 2.92, 0);              // route sign
  part(new T.BoxGeometry(2 * L + 0.1, 0.12, W + 0.03), paint(0x4b4fe0), b, 0, 1.5, 0);                        // the indigo line
  part(new T.BoxGeometry(2 * L + 0.12, 0.3, W + 0.01), DARK, b, 0, 0.62, 0);                                   // skirt
  part(new T.CapsuleGeometry(0.28, 2.4, 6, 16).rotateZ(Math.PI / 2), body, b, -1.2, 3.18, 0, 1, 0.7, 2.4);     // roof unit
  for (const z of [-0.85, 0.85]) { lampAt(b, 0xfff6e0, 2.2, L + 0.12, 0.95, z, 0.36, 0.12); lampAt(b, 0xff3040, 1.6, -L - 0.1, 1.0, z, 0.3, 0.24); }
  // the back, seen when turned: a window, the engine grille and the number plate
  part(new T.BoxGeometry(0.06, 0.8, depth - 0.5), GLASS, b, -L - 0.09, 2.3, 0);
  part(new T.BoxGeometry(0.05, 0.45, depth - 0.9), DARK, b, -L - 0.09, 1.3, 0);
  for (let y = 1.15; y < 1.5; y += 0.1) part(new T.BoxGeometry(0.06, 0.03, depth - 1), METAL, b, -L - 0.1, y, 0);
  part(new T.BoxGeometry(0.04, 0.16, 0.6), light(0xffffff, 0.15), b, -L - 0.1, 0.85, 0);
  const rimMat = new T.MeshStandardMaterial({ color: 0xb9bdc6, metalness: 1, roughness: 0.35 });
  for (const x of [-3.2, 3.6]) for (const zs of [-1, 1]) {
    const arch = new T.Mesh(new T.CircleGeometry(0.66, 32, 0, Math.PI), DARK); arch.position.set(x, 0.5, zs * (depth / 2 + 0.085)); if (zs < 0) arch.rotation.y = Math.PI; b.add(arch);
    bus.wheels.push(wheel(bus.group, x, 0.5, zs * (depth / 2 - 0.05), 0.5, 0.34, rimMat, 8));
  }
  bus.r = 0.5;
}

// ---------- The train: own design, a white electric train with a long nose ----------
const train = vehicle();
{
  const b = train.body, depth = 2.8, H0 = 0.95, H1 = 3.95;
  const white = paint(0xf2f3f6); white.metalness = 0.25;
  const blue = paint(0x4b4fe0), bevel = { depth, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 5, curveSegments: 40 };
  // the nose curve, from the low tip up to the roof
  const P0 = [7.3, 1.6], C = [6.5, 3.5], P2 = [3.6, H1];
  const nose = t => [(1 - t) ** 2 * P0[0] + 2 * (1 - t) * t * C[0] + t * t * P2[0], (1 - t) ** 2 * P0[1] + 2 * (1 - t) * t * C[1] + t * t * P2[1]];
  const COACH = 14.6;
  const COACHES = 2;   // the nose car and one more: turned to look from behind, a longer train would fill the view
  for (let c = 0; c < COACHES; c++) {
    const g = joint(b, -c * COACH, 0, 0), s = new T.Shape();
    if (c === 0) {
      s.moveTo(-7, H0); s.lineTo(5.2, H0); s.quadraticCurveTo(7.5, H0, ...P0); s.quadraticCurveTo(...C, ...P2);
      s.lineTo(-6.8, H1); s.quadraticCurveTo(-7, H1, -7, H1 - 0.2); s.lineTo(-7, H0);
      // a wrap-round windscreen laid on the nose
      const pts = [0.3, 0.38, 0.46, 0.54, 0.62].map(nose), sh = new T.Shape();
      sh.moveTo(pts[0][0] + 0.03, pts[0][1] + 0.03); for (const p of pts.slice(1)) sh.lineTo(p[0] + 0.02, p[1] + 0.04);
      for (const p of pts.slice().reverse()) sh.lineTo(p[0] - 0.25, p[1] - 0.12);
      part(new T.ExtrudeGeometry(sh, { depth: depth - 0.5, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 3 }), GLASS, g, 0, 0, -(depth - 0.5) / 2);
      for (const z of [-0.85, 0.85]) part(new T.SphereGeometry(0.11, 16, 12), light(0xfff6e0, 2.4), g, 6.95, 1.42, z, 1, 0.6, 1.6);
    } else {
      s.moveTo(-7, H0); s.lineTo(7, H0); s.lineTo(7, H1 - 0.2); s.quadraticCurveTo(7, H1, 6.8, H1);
      s.lineTo(-6.8, H1); s.quadraticCurveTo(-7, H1, -7, H1 - 0.2); s.lineTo(-7, H0);
      part(new T.BoxGeometry(0.7, 2.7, depth - 0.2), DARK, g, 7.3, 2.4, 0);   // the joint to the coach ahead
    }
    part(new T.ExtrudeGeometry(s, bevel), white, g, 0, 0, -depth / 2);
    const W = depth + 0.26, front = c === 0 ? 4.3 : 6.4;
    part(new T.BoxGeometry(front + 6.4, 0.8, W), GLASS, g, (front - 6.4) / 2, 2.72, 0).castShadow = false;   // window band
    part(new T.BoxGeometry(front + 6.6, 0.16, W + 0.01), blue, g, (front - 6.6) / 2, 1.85, 0);               // indigo line
    part(new T.BoxGeometry(c === 0 ? 12.4 : 14, 0.32, W - 0.02), DARK, g, c === 0 ? -0.8 : 0, 1.12, 0);      // skirt
    for (const x of [-4.9, 4.9]) {                                                                            // bogies
      part(new T.BoxGeometry(2.8, 0.38, 2.3), DARK, g, x, 0.62, 0);
      for (const dx of [-0.85, 0.85]) for (const zs of [-1, 1]) {
        const w = joint(g, x + dx, 0.42, zs * 0.76); const wg = new T.CylinderGeometry(0.42, 0.42, 0.14, 32); wg.rotateX(Math.PI / 2);
        const spin = joint(w, 0, 0, 0); part(wg, METAL, spin);
        const sp = part(new T.BoxGeometry(0.1, 0.62, 0.02), DARK, spin, 0, 0, zs * 0.08); train.wheels.push(spin);
      }
    }
    if (c === COACHES - 1) {   // the last coach's back, seen when turned: a door and red lamps
      part(new T.BoxGeometry(0.06, 2.2, 0.9), GLASS, g, -7.15, 2.15, 0);
      for (const z of [-1.05, 1.05]) part(new T.BoxGeometry(0.06, 0.16, 0.36), light(0xff3040, 1.6), g, -7.15, 1.45, z);
    }
    if (c === 1) {   // the arm that touches the wire
      rod(g, METAL, [1.5, H1 + 0.15, 0], [0.4, H1 + 0.9, 0], 0.03); rod(g, METAL, [0.4, H1 + 0.9, 0], [1.3, H1 + 1.45, 0], 0.03);
      part(new T.BoxGeometry(0.12, 0.04, 1.6), METAL, g, 1.3, H1 + 1.47, 0);
    }
  }
  train.r = 0.42; b.position.x = -3;   // the nose a little right of centre, the coaches trailing away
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
      const idle = 1 - shake, size = { bike: 1, car: 1, bus: 2, train: 0.5 }[mode];
      v.body.position.y = Math.sin(t * (mode === 'train' ? 5 : 9)) * (mode === 'bus' ? 0.012 : 0.006) * shake + (0.008 * Math.sin(t * 2.4) + 0.003 * Math.sin(t * 17)) * size * idle;
      v.body.rotation.x = 0.006 * Math.sin(t * 1.3) * size * idle;
      if (mode === 'bike') { v.body.rotation.x += Math.sin(t * 0.8) * 0.02 * shake; v.rider.head.rotation.y = Math.sin(t * 0.6) * 0.05 * shake + 0.35 * Math.sin(t * 0.32) * idle; v.rider.spine.rotation.x = 0.5 + 0.03 * Math.sin(t * 1.5) * idle; }
      if (mode === 'train') v.body.rotation.x += Math.sin(t * 1.3) * 0.002 * shake;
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
    if (!['bike', 'car', 'bus', 'train'].includes(name)) return;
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
