// Walker shell, three stages: compound -> aerial of the plate -> inside the flat.
// First person at 1.60 m, thumb stick and drag to look, glTF, capsule collision.
// Placeholder site, plate and room today; real assets are a swap because every
// stage is driven by names in the glTF.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const qs = new URLSearchParams(location.search);
const SITE_URL = qs.get('site') || 'assets/compound.glb';
const PLOT_URL = qs.get('plot') || 'assets/plot.glb';
const NEIGHBOURS_URL = qs.get('neighbours') || '';   // merged into view.glb now
const PLATE_URL = qs.get('plate') || 'assets/plate-real.glb';
const ROOM_ID = qs.get('roomid') || 'room02';
const NO_LIGHTMAP = qs.get('nolightmap') === '1';
const NO_CURTAIN = qs.get('nocurtain') === '1';   // test flag: judge the glass without the sheer
const FLAT_MODE = qs.get('flat') === '1';
const PORTALS = qs.get('portals') !== '0';
const MERGE_SHELL = qs.get('merge') !== '0';
// Each room is a unit: its own GLB, its own lightmap, its own floor. Rooms are
// loaded by id, so a flat can stream them one doorway at a time later.
const ROOM_DEFS = {
  room02: { glb: qs.get('room') || 'assets/living-baked.glb', lightmap: qs.get('lightmap') || 'assets/living_lightmap.ktx2', place: [0, 3.2] },
  placeholder: { glb: qs.get('room') || 'assets/placeholder.glb', lightmap: null, place: [0, 3.2] },
  corridor: { glb: 'assets/corridor.glb', lightmap: null, place: [0, 0] },
};
const EYE = 1.60;
const RADIUS = 0.28;
const WALK = 1.50;
const FLOOR_H = 3.12;
// Bearings. The unit's window normal points 192 deg from north, which is just
// past -z in the backdrop's frame (x east, z south). The backdrop stays in its
// authored frame, because the plot, the road and the neighbours are authored in
// it too: the gate sits 8 m from the road edge at -z. The room turns to face the
// same side, so nothing in the scene is rotated against anything else.
const ROOM_YAW = qs.get('yaw') !== null ? parseFloat(qs.get('yaw')) : -Math.PI / 2;
const TRANSMISSION = qs.get('transmission') === '1';
const AERIAL_UP = qs.get('up') === '0' ? -1 : 1;   // +z: the plate's names read upright   // which way the plan's names read up the screen
const BACKDROP_YAW = qs.get('bdyaw') !== null ? parseFloat(qs.get('bdyaw')) : 0;
const UP = new THREE.Vector3(0, 1, 0);
// Datum: the y of the street in the backdrop export. The floor ladder hangs off
// it, so the picked floor is the real storey above the real ground. The site,
// the plate and the room all move with it; nothing in the backdrop moves.
const GROUND_Y = parseFloat(qs.get('ground') || '-12.48');
const KEY = 'walker.v4';

const OUTSIDE = 'outside', LIFT = 'lift', AERIAL = 'aerial', DROP = 'drop', INSIDE = 'inside';

const el = (id) => document.getElementById(id);
const canvas = el('view'), hint = el('hint'), statsEl = el('stats');
const caption = el('caption'), backBtn = el('back'), enterBtn = el('enter'), fadeEl = el('fade');
const msg = el('msg'), msgH = el('msg-h'), msgP = el('msg-p'), msgB = el('msg-b');
const loadWrap = el('load'), bar = el('bar'), stickEl = el('stick'), thumb = el('thumb');
const bootEl = el('boot'), bootNum = el('boot-num'), bootFill = el('boot-fill'), bootMb = el('boot-mb');
const mb = (b) => (b / 1048576).toFixed(1);
// One place that paints every loading signal: hairline, aria, boot overlay and megabytes.
const progressSrc = { boot: {}, room: {} };
const BOOT_ESTIMATE = 5.0 * 1048576;   // site GLB + view.glb, so the bar never sits at 0 while vendor scripts load
function paintProgress(phase, key, loaded, total, label) {
  const bucket = progressSrc[phase] || progressSrc.boot;
  if (total > 0) bucket[key] = { loaded, total };
  let bootLoaded = 0, bootTotal = 0;
  for (const k in bucket) { bootLoaded += bucket[k].loaded; bootTotal += bucket[k].total; }
  if (phase === 'boot' && bootTotal < BOOT_ESTIMATE) bootTotal = BOOT_ESTIMATE;
  const pct = bootTotal > 0 ? Math.min(100, (bootLoaded / bootTotal) * 100) : 0;
  bar.style.width = pct + '%';
  loadWrap.setAttribute('aria-valuenow', String(Math.round(pct)));
  if (bootNum) bootNum.textContent = String(Math.round(pct));
  if (bootFill) bootFill.style.width = pct + '%';
  if (bootMb) {
    bootMb.textContent = bootTotal > 0
      ? mb(bootLoaded) + ' من ' + mb(bootTotal) + ' م.ب'
      : label || (mb(bootLoaded) + ' م.ب');
  }
}
paintProgress('boot', 'seed', 0, 0);   // paint a real 0 of 5.0 MB before the first byte
function bootDone() {
  if (bootEl) { bootEl.classList.add('done'); setTimeout(() => { if (bootEl.parentNode) bootEl.style.display = 'none'; }, 600); }
}

let lite = qs.get('lite') === '1' || (navigator.deviceMemory || 8) <= 4 || localStorage.getItem(KEY + ':lite') === '1';
let statsOn = qs.get('stats') === '1';
let lost = false;
let mode = OUTSIDE;

function showMsg(t, b, btn) { msgH.textContent = t; msgP.textContent = b; msgB.textContent = btn || 'إعادة التحميل'; msg.classList.add('on'); }
msgB.addEventListener('click', () => location.reload());

// ---------------------------------------------------------------- renderer
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite, powerPreference: 'high-performance' }); }
catch (e) { showMsg('المتصفح لا يدعم العرض ثلاثي الأبعاد', 'هذا المتصفح لا يستطيع تشغيل المشهد. جرّب متصفحاً أحدث، أو افتح الصفحة على حاسب.'); throw e; }
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lite ? 1 : 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.setClearColor(0xa8bccd, 1);

const gl = renderer.getContext();
const dbg = gl.getExtension('WEBGL_debug_renderer_info');
const GPU = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'unknown';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.08, lite ? 600 : 1500);
camera.rotation.order = 'YXZ';
camera.position.set(0, GROUND_Y + EYE, 15);

const hemi = new THREE.HemisphereLight(0xdfe9f5, 0x6b5a4a, 2.0);
const key = new THREE.DirectionalLight(0xfff3e0, 1.7); key.position.set(6, 12, 9);
scene.add(hemi, key);

// ---------------------------------------------------------------- state
const player = { x: 0, z: -15, yaw: Math.PI, pitch: 0 };
const vel = new THREE.Vector3();
const stick = { x: 0, y: 0 };
const keys = new Set();
let groundY = GROUND_Y, boxes = [];

const site = { root: null, bands: [] };
const plate = { root: null, ready: false, loading: false, floor: -1, units: [], chosen: null, rooms: [] };

// Room names live in the DOM, not in geometry: crisp at any pixel ratio, sized
// in CSS pixels, translatable without re-exporting the plate.
const labelLayer = document.createElement('div');
labelLayer.id = 'plan-labels';
labelLayer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;overflow:hidden;display:none;';
document.body.appendChild(labelLayer);
const labelEls = [];
const rooms = new Map();   // id -> { root, grid, floorY, center, ready, ms }
const flat = { active: false, rooms: [], visible: 0 };
const backdrop = { root: null, ready: false, ms: 0 };
const scenery = [];   // plot ground + neighbours: hidden under the plan, same as the backdrop
const PROP_DIST = 9;
let activeRoomId = null;
const activeRoom = () => (activeRoomId ? rooms.get(activeRoomId) : null);
const outsidePose = { x: 0, z: -15, yaw: Math.PI, pitch: 0 };

const move = {
  active: false, phase: 'up', t0: 0, floor: 0,
  p0: new THREE.Vector3(), p1: new THREE.Vector3(), p2: new THREE.Vector3(),
  look0: new THREE.Vector3(), lookMid: new THREE.Vector3(), look1: new THREE.Vector3(),
};

const floorY = (i) => GROUND_Y + i * FLOOR_H;

// ---------------------------------------------------------------- collision
function collides(x, z) {
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.y1 < groundY + 0.12 || b.y0 > groundY + EYE + 0.15) continue;
    const cx = Math.max(b.x0, Math.min(x, b.x1));
    const cz = Math.max(b.z0, Math.min(z, b.z1));
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz < RADIUS * RADIUS) return true;
  }
  return false;
}
function rebuildColliders(root) {
  boxes = []; groundY = GROUND_Y;
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    if (!o.isMesh || !o.name.startsWith('col_')) return;
    const b = new THREE.Box3().setFromObject(o);
    if (/floor|ground|slab/.test(o.name)) { groundY = Math.max(groundY, b.max.y); return; }
    boxes.push({ x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, y0: b.min.y, y1: b.max.y });
  });
}

// ---------------------------------------------------------------- input
const dismissHint = () => hint.classList.add('gone');
setTimeout(dismissHint, 7000);

let lookId = null, lastX = 0, lastY = 0, downX = 0, downY = 0, downT = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (mode === LIFT || mode === DROP) return;
  lookId = e.pointerId; lastX = e.clientX; lastY = e.clientY;
  downX = e.clientX; downY = e.clientY; downT = performance.now();
  canvas.setPointerCapture(e.pointerId);
  dismissHint();
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== lookId) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  player.yaw -= dx * 0.0032;
  player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch - dy * 0.0032));
});
canvas.addEventListener('pointerup', (e) => {
  if (e.pointerId !== lookId) return;
  lookId = null;
  if (Math.hypot(e.clientX - downX, e.clientY - downY) < 10 && performance.now() - downT < 600 && mode === OUTSIDE) {
    const i = pickFloorAt(e.clientX, e.clientY);
    if (i >= 0) startLift(i);
  }
});
canvas.addEventListener('pointercancel', () => { lookId = null; });

let hoverFloor = -1, hoverAt = 0;
canvas.addEventListener('pointermove', (e) => {
  if (mode !== OUTSIDE || e.pointerType === 'touch') return;
  const now = performance.now();
  if (now - hoverAt < 90) return;
  hoverAt = now;
  const i = pickFloorAt(e.clientX, e.clientY);
  if (i !== hoverFloor) { setHover(hoverFloor, i); hoverFloor = i; canvas.style.cursor = i >= 0 ? 'pointer' : 'grab'; }
});

let stickId = null;
const STICK_R = 46;
function moveStick(e) {
  const r = stickEl.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const len = Math.hypot(dx, dy) || 1;
  if (len > STICK_R) { dx = (dx / len) * STICK_R; dy = (dy / len) * STICK_R; }
  thumb.style.transform = `translate(${dx}px, ${dy}px)`;
  stick.x = dx / STICK_R; stick.y = -dy / STICK_R;
}
stickEl.addEventListener('pointerdown', (e) => {
  if (mode === LIFT || mode === DROP || mode === AERIAL) return;
  stickId = e.pointerId; stickEl.setPointerCapture(e.pointerId);
  moveStick(e); dismissHint(); e.preventDefault();
});
stickEl.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
function endStick(e) { if (e.pointerId !== stickId) return; stickId = null; stick.x = 0; stick.y = 0; thumb.style.transform = 'translate(0px,0px)'; }
stickEl.addEventListener('pointerup', endStick);
stickEl.addEventListener('pointercancel', endStick);

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  keys.add(k);
  if (['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(k)) e.preventDefault();
  if (k === 'p') toggleStats();
  if (k === 'enter' && mode === AERIAL) enterUnit();
  if (k >= '1' && k <= '6' && mode === OUTSIDE) startLift(Number(k) - 1);
  dismissHint();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

function readKeys() {
  let x = 0, y = 0;
  if (keys.has('w')) y += 1;
  if (keys.has('s')) y -= 1;
  if (keys.has('a')) x -= 1;
  if (keys.has('d')) x += 1;
  if (x || y) { stick.x = x; stick.y = y; }
  const turn = 1.7 / 60;
  if (keys.has('arrowleft')) player.yaw += turn;
  if (keys.has('arrowright')) player.yaw -= turn;
  if (keys.has('arrowup')) player.pitch = Math.min(1.45, player.pitch + turn);
  if (keys.has('arrowdown')) player.pitch = Math.max(-1.45, player.pitch - turn);
}

// ---------------------------------------------------------------- picking
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const floorFromName = (n) => { const m = /(?:pick_floor|win_floor)_(\d+)/.exec(n || ''); return m ? Number(m[1]) : -1; };
function pickFloorAt(cx, cy) {
  if (!site.root) return -1;
  const r = canvas.getBoundingClientRect();
  ndc.x = ((cx - r.left) / r.width) * 2 - 1;
  ndc.y = -((cy - r.top) / r.height) * 2 + 1;
  ray.setFromCamera(ndc, camera);
  for (const h of ray.intersectObjects(site.root.children, true)) {
    const i = floorFromName(h.object.name);
    if (i >= 0) return i;
  }
  return -1;
}
const band = (i) => site.bands.find((b) => b.i === i);
function setHover(prev, next) {
  if (prev >= 0) { const b = band(prev); if (b) b.mesh.material.color.copy(b.base); }
  if (next >= 0) { const b = band(next); if (b) b.mesh.material.color.copy(b.base).offsetHSL(0, 0.05, 0.12); }
}

// ---------------------------------------------------------------- stage 1: lift to the aerial
function startLift(i) {
  if (mode !== OUTSIDE || !site.root) return;
  move.active = true; move.phase = 'up'; move.t0 = performance.now(); move.floor = i;
  mode = LIFT;
  outsidePose.x = player.x; outsidePose.z = player.z; outsidePose.yaw = player.yaw; outsidePose.pitch = player.pitch;
  const y = floorY(i);
  move.p0.copy(camera.position);
  move.p1.set(0, y + 37.7, 15.2);     // aerial: 68 deg from horizontal, plate width framed
  move.p2.set(0, y + EYE, 4.6);       // standing inside the unit
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).multiplyScalar(6).add(camera.position);
  move.look0.copy(fwd);
  move.lookMid.set(0, y, 0);
  move.look1.set(0, y + 1.4, 3.2);
  stick.x = 0; stick.y = 0;
  hint.classList.add('gone');
  caption.textContent = 'الدور ' + (i + 1) + ' · مخطط الدور';
  caption.classList.add('on');
  ensurePlate(i);
  save();
}

function ensurePlate(i) {
  plate.floor = i;
  if (plate.ready) { placePlate(i); return; }
  if (plate.loading) return;
  plate.loading = true;
  loader.load(PLATE_URL, (gltf) => {
    plate.root = gltf.scene;
    plate.root.visible = false;
    scene.add(plate.root);
    // the export is emission-only by design: leave its materials alone
    plate.root.traverse((o) => {
      if (o.isMesh) o.raycast = () => {};
      const rj = o.userData && o.userData.rooms_json;
      if (rj && !plate.rooms.length) { try { plate.rooms = JSON.parse(rj); } catch (e) { console.warn('rooms_json', e); } }
    });
    if (!plate.rooms.length) {
      const rj = gltf.scene.userData && gltf.scene.userData.rooms_json;
      if (rj) { try { plate.rooms = JSON.parse(rj); } catch (e) { console.warn('rooms_json', e); } }
    }
    plate.ready = true; plate.loading = false;
    placePlate(i);
    if (mode === LIFT && move.phase === 'hold') enterAerial();
  }, undefined, (err) => { console.error(err); plate.loading = false; caption.textContent = 'المخطط لم يُحمّل'; });
}

function placePlate(i) {
  // the plate is authored at its own height (0.02, floor 4's plan): never move it
  plate.root.visible = i === 4;
  plate.root.updateWorldMatrix(true, true);
  // the unit the picked window belongs to: nearest unit centre to x = 0 on the north side
  let best = null, bestD = Infinity;
  for (const u of plate.units) {
    const b = new THREE.Box3().setFromObject(u.mesh);
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    const d = Math.abs(cx) + Math.abs(cz - 3.5);
    if (d < bestD) { bestD = d; best = u; }
  }
  if (best) {
    plate.chosen = best;
    for (const u of plate.units) u.mesh.material.color.copy(u.base);
    best.mesh.material.color.copy(best.base).offsetHSL(0.08, 0.35, 0.06);
  }
}

const aerialPose = { pos: new THREE.Vector3(), look: new THREE.Vector3(), on: false };

// Stage 2 is a plan, so the camera has to be above it and looking down, framed
// to the plate's own bounding box. The walking camera is pinned to eye height,
// which is why the aerial used to read as a wall rather than a plan.
function frameAerial() {
  const c = new THREE.Vector3(0, floorY(move.floor), 0);
  const size = new THREE.Vector3(24, 1, 12);
  if (plate.rooms.length) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const r of plate.rooms) {
      const b = r.rect_xz; if (!b) continue;
      x0 = Math.min(x0, b[0], b[2]); x1 = Math.max(x1, b[0], b[2]);
      z0 = Math.min(z0, b[1], b[3]); z1 = Math.max(z1, b[1], b[3]);
    }
    if (isFinite(x0)) {
      c.set((x0 + x1) / 2, 0.02, (z0 + z1) / 2);
      size.set(x1 - x0, 1, z1 - z0);
      if (plate.root) c.applyMatrix4(plate.root.matrixWorld);
    }
  } else if (plate.root) {
    const b = new THREE.Box3().setFromObject(plate.root);
    if (!b.isEmpty()) { b.getCenter(c); b.getSize(size); }
  }
  // A plan is read from directly above. The plate's long axis is turned to run
  // up the portrait frame (camera up = +x), so the plan fills a phone screen
  // landscape, and the fit is set by whichever side runs out first.
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  const fitLong = (size.z / 2) / Math.tan(vFov / 2);
  const fitShort = (size.x / 2) / Math.tan(hFov / 2);
  const dist = Math.max(fitLong, fitShort) * 1.06;
  aerialPose.look.copy(c);
  aerialPose.pos.set(c.x, c.y + dist, c.z);
  aerialPose.on = true;
  // the lift animates to move.p1 and writes the camera itself, so it has to land
  // on the same pose or it overwrites the plan view
  move.p1.copy(aerialPose.pos);
  move.lookMid.copy(aerialPose.look);
  camera.up.set(0, 0, AERIAL_UP);
  return { dist: +dist.toFixed(1), pitch: 90, size: [+size.x.toFixed(1), +size.z.toFixed(1)] };
}

function buildPlanLabels() {
  labelLayer.innerHTML = '';
  labelEls.length = 0;
  if (!plate.root || !plate.rooms.length) return;
  for (const r of plate.rooms) {
    const el = document.createElement('span');
    el.textContent = r.name_en || r.name || r.key;
    el.style.cssText = 'position:absolute;transform:translate(-50%,-50%);font:500 12px/1.1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;' +
      'color:#2b2a26;letter-spacing:.02em;white-space:nowrap;text-shadow:0 0 3px rgba(255,255,255,.9);';
    labelLayer.appendChild(el);
    const v = new THREE.Vector3(r.centre_xz[0], 0.04, r.centre_xz[1]).applyMatrix4(plate.root.matrixWorld);
    labelEls.push({ el, v });
  }
  labelLayer.style.display = 'block';
}

function placePlanLabels() {
  if (!labelEls.length) return;
  const w = window.innerWidth, h = window.innerHeight;
  const p = new THREE.Vector3();
  for (const { el, v } of labelEls) {
    p.copy(v).project(camera);
    if (p.z > 1 || p.x < -1.1 || p.x > 1.1 || p.y < -1.1 || p.y > 1.1) { el.style.display = 'none'; continue; }
    el.style.display = 'block';
    el.style.left = ((p.x * 0.5 + 0.5) * w).toFixed(1) + 'px';
    el.style.top = ((-p.y * 0.5 + 0.5) * h).toFixed(1) + 'px';
  }
}

function enterAerial() {
  mode = AERIAL;
  frameAerial();
  buildPlanLabels();
  placePlanLabels();
  camera.up.set(0, 0, AERIAL_UP);
  camera.position.copy(aerialPose.pos);
  camera.lookAt(aerialPose.look);
  move.active = false;
  site.root.visible = false;      // the exterior is unloaded from view here; see README
  if (backdrop.root) backdrop.root.visible = false;   // a plan has no sky
  scenery.forEach((s) => { s.visible = false; });     // nor a paved forecourt under the plate
  scene.background = null;
  renderer.setClearColor(0x14130f, 1);
  { const r0 = activeRoom(); if (r0 && r0.root) r0.root.visible = false; }
  caption.textContent = 'الدور ' + (move.floor + 1) + ' · الوحدة محددة';
  enterBtn.classList.add('on');
  hint.textContent = 'المخطط من البروشور · اضغط للدخول';
  hint.classList.remove('gone');
  ensureRoom(move.floor);         // the flat streams in while the buyer looks at the plate
  save();
}

// ---------------------------------------------------------------- stage 2: drop into the unit
function enterUnit() {
  if (mode !== AERIAL) return;
  if (backdrop.root && !qs.get('nobd')) backdrop.root.visible = true;
  scenery.forEach((s) => { s.visible = true; });
  labelLayer.style.display = 'none';
  scene.background = qs.get('nosky') ? null : SKY_TEX;
  renderer.setClearColor(0xa8bccd, 1);
  camera.up.set(0, 1, 0);
  { const r1 = activeRoom(); if (r1 && r1.root) r1.root.visible = true; }
  const rec = activeRoom();
  if (!rec || !rec.ready) { caption.textContent = 'بفتح الشقة'; return; }
  setDropTarget(rec);
  mode = DROP;
  move.active = true; move.phase = 'down'; move.t0 = performance.now();
  move.p0.copy(camera.position);
  move.look0.set(0, floorY(move.floor), 0);
  enterBtn.classList.remove('on');
  hint.classList.add('gone');
  caption.textContent = 'الدور ' + (move.floor + 1) + ' · بندخل';
}


// ---------------------------------------------------------------- sky + backdrop
// Placeholder dusk gradient until the equirect HDRI arrives; swap the texture
// and nothing else changes.
function makeSkyTexture() {
  const W = 1024, H = 512;               // equirect: v=0 zenith, v=0.5 horizon
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0.00, '#07101d');
  grad.addColorStop(0.18, '#0b192c');
  grad.addColorStop(0.30, '#142640');
  grad.addColorStop(0.38, '#1e334d');
  grad.addColorStop(0.43, '#2c4258');
  grad.addColorStop(0.455, '#41546a');
  grad.addColorStop(0.470, '#5c6473');
  grad.addColorStop(0.480, '#7a6f6d');
  grad.addColorStop(0.487, '#9a7c68');
  grad.addColorStop(0.493, '#b98d68');
  grad.addColorStop(0.498, '#cf9d68');
  grad.addColorStop(0.500, '#d7a26a');
  grad.addColorStop(0.506, '#b8875c');
  grad.addColorStop(0.520, '#7e6248');
  grad.addColorStop(0.560, '#40352b');
  grad.addColorStop(0.700, '#1b1714');
  grad.addColorStop(1.00, '#0f0c0a');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);

  // the afterglow sits on one azimuth, so the sky has a bright side
  const glow = g.createRadialGradient(W * 0.5, H * 0.5, 0, W * 0.5, H * 0.5, W * 0.42);
  glow.addColorStop(0.0, 'rgba(255,186,118,0.34)');
  glow.addColorStop(0.40, 'rgba(233,150,92,0.18)');
  glow.addColorStop(1.0, 'rgba(233,150,92,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);

  // low cloud: flat ellipses, drawn at x and x±W so the equirect wraps clean
  const band = (cy, rx, ry, alpha, rgb) => {
    for (const dx of [-W, 0, W]) {
      g.save();
      g.translate(W * 0.5 + dx, cy);
      g.scale(rx, ry);
      const rg = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      rg.addColorStop(0.0, 'rgba(' + rgb + ',' + alpha + ')');
      rg.addColorStop(0.55, 'rgba(' + rgb + ',' + (alpha * 0.55) + ')');
      rg.addColorStop(1.0, 'rgba(' + rgb + ',0)');
      g.fillStyle = rg;
      g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  };
  const HZ = H * 0.5;
  band(HZ - 26, 300, 13, 0.30, '58,66,86');     // slate deck above the glow
  band(HZ - 44, 210, 9, 0.22, '72,80,98');
  band(HZ - 12, 380, 15, 0.26, '255,198,150');  // warm underside near the horizon
  band(HZ - 6, 240, 8, 0.30, '255,214,176');
  band(HZ + 10, 420, 16, 0.20, '96,80,70');     // haze just under the horizon
  band(HZ - 70, 340, 10, 0.12, '40,52,74');
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// Visible background: a gradient, because the HDRI has a huge blown sun that
// reads as a white ellipse through a window. Environment: the real HDRI at the
// intensity the room was baked under, so the lighting matches the bake.
const SKY_TEX = makeSkyTexture();
scene.background = qs.get('nosky') ? null : SKY_TEX;
const ENVSKY = qs.get('envsky') === '1';   // test: light the outside from the sky that is drawn
let hdriTex = null;
const envLoader = new THREE.TextureLoader();
envLoader.load('assets/sky_equirect.jpg', (tex) => {
  hdriTex = tex;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  scene.environment = tex;
  scene.environmentIntensity = parseFloat(qs.get('env') || '0.35');
});

// One backdrop for the whole flat, loaded once at the origin and merged by
// material: 91 meshes become one per material, and every room shares it.
function loadBackdrop(url = 'assets/backdrop.glb') {
  const t0b = performance.now();
  loader.load(url, (gltf) => {
    const root = gltf.scene;
    root.updateWorldMatrix(true, true);
    const groups = new Map();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      if (!g.index) { const n = g.attributes.position.count; const idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      const key = o.material.uuid;
      if (!groups.has(key)) groups.set(key, { mat: o.material, geos: [] });
      groups.get(key).geos.push(g);
    });
    const out = new THREE.Group();
    out.name = 'backdrop';
    for (const { mat, geos } of groups.values()) {
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = 'backdrop_' + (mat.name || 'mat');
      mesh.matrixAutoUpdate = false;
      out.add(mesh);
    }
    out.visible = !qs.get('nobd');
    out.rotation.y = BACKDROP_YAW;
    scene.add(out);
    backdrop.root = out;
    backdrop.ready = true;
    backdrop.ms = Math.round(performance.now() - t0b);
    backdrop.meshes = out.children.length;
  }, (xhr) => {
    if (xhr.total) paintProgress('boot', 'view', xhr.loaded, xhr.total);
  }, (e) => console.error('backdrop', e));
}

// ---------------------------------------------------------------- rooms
// A room is a unit: its own GLB, its own lightmap, its own walkable floor.
// loadRoom(id) resolves with a record, so a flat can stream room by room later
// without changing this shape.
function buildFloorGrid(mesh) {
  const g = mesh.geometry;
  const pos = g.attributes.position;
  const idx = g.index;
  const mw = new THREE.Matrix4().copy(mesh.matrixWorld);
  const box = new THREE.Box3();
  const tris = [];
  const n = idx ? idx.count : pos.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2;
    a.fromBufferAttribute(pos, ia).applyMatrix4(mw);
    b.fromBufferAttribute(pos, ib).applyMatrix4(mw);
    c.fromBufferAttribute(pos, ic).applyMatrix4(mw);
    box.expandByPoint(a); box.expandByPoint(b); box.expandByPoint(c);
    tris.push(a.x, a.z, b.x, b.z, c.x, c.z);
  }
  const cell = 0.1;
  const minX = box.min.x, minZ = box.min.z;
  const w = Math.max(1, Math.ceil((box.max.x - minX) / cell));
  const h = Math.max(1, Math.ceil((box.max.z - minZ) / cell));
  const grid = new Uint8Array(w * h);
  for (let t = 0; t < tris.length; t += 6) {
    const ax = tris[t], az = tris[t + 1], bx = tris[t + 2], bz = tris[t + 3], cx = tris[t + 4], cz = tris[t + 5];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - minX) / cell));
    const i1 = Math.min(w - 1, Math.ceil((Math.max(ax, bx, cx) - minX) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - minZ) / cell));
    const j1 = Math.min(h - 1, Math.ceil((Math.max(az, bz, cz) - minZ) / cell));
    for (let j = j0; j <= j1; j++) {
      const pz = minZ + (j + 0.5) * cell;
      for (let i = i0; i <= i1; i++) {
        const px = minX + (i + 0.5) * cell;
        const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d;
        const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d;
        if (l1 >= 0 && l2 >= 0 && l1 + l2 <= 1) grid[j * w + i] = 1;
      }
    }
  }
  return { grid, w, h, cell, minX, minZ };
}

function roomWalkable(rec, x, z) {
  const g = rec.floorGrid;
  if (!g) return true;
  const ox = rec.root.position.x, oz = rec.root.position.z;
  const yaw = rec.root.rotation.y;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const inside = (wx, wz) => {
    const dx = wx - ox, dz = wz - oz;
    const lx = cy * dx - sy * dz;
    const lz = sy * dx + cy * dz;
    const i = Math.floor((lx - g.minX) / g.cell);
    const j = Math.floor((lz - g.minZ) / g.cell);
    if (i < 0 || j < 0 || i >= g.w || j >= g.h) return false;
    return g.grid[j * g.w + i] === 1;
  };
  const r = RADIUS;
  return inside(x, z) && inside(x + r, z) && inside(x - r, z) && inside(x, z + r) && inside(x, z - r);
}

function loadRoom(id) {
  if (rooms.has(id)) return Promise.resolve(rooms.get(id));
  const def = ROOM_DEFS[id] || ROOM_DEFS.room02;
  const rec = { id, def, root: null, floorGrid: null, floorY: 0, center: { x: 0, z: 0 }, ready: false, ms: 0 };
  rooms.set(id, rec);
  const t0 = performance.now();
  return new Promise((resolve) => {
    loader.load(def.glb, (gltf) => {
      const root = gltf.scene;
      rec.root = root;
      root.visible = false;
      scene.add(root);
      root.updateWorldMatrix(true, true);
      let floorMesh = null;
      root.traverse((o) => { if (o.isMesh && !floorMesh && /floor/i.test(o.name)) floorMesh = o; });
      if (!floorMesh) root.traverse((o) => { if (o.isMesh && !floorMesh) floorMesh = o; });
      const bb = new THREE.Box3().setFromObject(floorMesh);
      rec.floorY = bb.max.y;
      rec.center = { x: (bb.min.x + bb.max.x) / 2, z: (bb.min.z + bb.max.z) / 2 };
      rec.floorGrid = buildFloorGrid(floorMesh);
      rec.ms = Math.round(performance.now() - t0);
      rec.ready = true;
      setGlassPath(root);
      if (MERGE_SHELL) { rec.merge = mergeStaticShell(root); }
      if (!def.lightmap || NO_LIGHTMAP) { resolve(rec); return; }
      ktx2.load(def.lightmap, (tex) => {
        // the bake is the whole light solution: multiply it into the albedo,
        // stored sRGB so three decodes it to linear before the multiply
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.channel = 1;                     // UV1, the second UV set
        root.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          o.material.lightMap = tex;
          o.material.lightMapIntensity = 1;
          o.material.needsUpdate = true;
        });
        rec.lightmapMs = Math.round(performance.now() - t0);
        if (MERGE_SHELL) { rec.merge = mergeStaticShell(root); }
        if (NO_CURTAIN) {
          root.traverse((o) => {
            if (!o.isMesh || !o.material) return;
            const n = (o.material.name || '') + ' ' + (o.name || '');
            if (/sheer|curtain/i.test(n)) o.visible = false;
          });
        }
        resolve(rec);
      }, undefined, (e) => { console.error('lightmap', e); resolve(rec); });
    }, (xhr) => {
      if (!xhr.total) return;
      paintProgress('room', 'room', xhr.loaded, xhr.total, 'الشقة ' + mb(xhr.loaded) + ' من ' + mb(xhr.total) + ' م.ب');
    }, (e) => { console.error('room', e); showMsg('الشقة لم تُحمّل', 'تعذّر تحميل ملف الشقة.'); resolve(rec); });
  });
}


// ---------------------------------------------------------------- shell merge
// Merge the static shell (floor, walls, ceiling, joinery, curtains) into one
// primitive per material. Merging by material is not the atlas that flattened
// the colour: every material keeps its own texture and its own UVs.
const SHELL_RE = /^(floor_living|arch|ceiling|console|curtain)/i;

function mergeStaticShell(root) {
  root.updateWorldMatrix(true, true);
  const groups = new Map();
  const victims = [];
  root.traverse((o) => {
    if (!o.isMesh || !SHELL_RE.test(o.name)) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    if (!g.index) {
      const n = g.attributes.position.count;
      const idx = new Uint32Array(n);
      for (let i = 0; i < n; i++) idx[i] = i;
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'uv1'].includes(k)) g.deleteAttribute(k);
    const key = o.material.uuid;
    if (!groups.has(key)) groups.set(key, { mat: o.material, geos: [] });
    groups.get(key).geos.push(g);
    victims.push(o);
  });
  let made = 0, removed = 0;
  for (const { mat, geos } of groups.values()) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!merged) { console.warn('merge failed for', mat.name); continue; }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = 'shell_' + (mat.name || 'mat');
    root.add(mesh);
    made++;
  }
  for (const v of victims) { if (v.parent) { v.parent.remove(v); removed++; } }
  root.traverse((o) => { if (o.isMesh && !/^shell_/.test(o.name)) o.userData.prop = true; });
  return { made, removed };
}

// The export ships the glazing as an opaque metal (metalness 1, roughness 1),
// which renders as a grey panel over the view. Make it glass here and report it
// upstream; the fix belongs in the material, not the viewer.

// Blend-only by default: transmission costs a second scene pass (measured at
// +38 draw calls and +28k triangles at the window pose) and buys little on a
// 2 cm pane a metre and a half away. ?transmission=1 puts the real glazing back.
function setGlassPath(root) {
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!/^glass$/i.test(m.name || '')) return;
    if (!TRANSMISSION) {
      if (m.transmission !== undefined) m.transmission = 0;
      m.opacity = 0.10;   // 0.22 veiled the view; the pane is glass, not frosted
      m.needsUpdate = true;
      n++;
    }
  });
  return n;
}

function placeRoomOnPlate(rec, floorIndex) {
  const [px, pz] = rec.def.place;
  const c = new THREE.Vector3(rec.center.x, 0, rec.center.z).applyAxisAngle(UP, ROOM_YAW);
  rec.root.rotation.y = ROOM_YAW;
  rec.root.position.set(px - c.x, floorY(floorIndex) - rec.floorY, pz - c.z);
  rec.worldCenter = { x: px, z: pz };
  rec.root.updateWorldMatrix(true, true);
}

function ensureRoom(i) {
  if (activeRoom() && activeRoom().ready) { placeRoomOnPlate(activeRoom(), i); return; }
  loadRoom(ROOM_ID).then((rec) => {
    activeRoomId = rec.id;
    placeRoomOnPlate(rec, i);
    if (mode === DROP && move.active) setDropTarget(rec);
  });
}

function setDropTarget(rec) {
  if (!rec || !rec.root) { console.warn('setDropTarget: room not placed', rec && rec.id); return; }
  const cx = rec.worldCenter ? rec.worldCenter.x : rec.root.position.x + rec.center.x;
  const cz = rec.worldCenter ? rec.worldCenter.z : rec.root.position.z + rec.center.z;
  move.p2.set(cx, floorY(move.floor) + EYE, cz);
  move.look1.set(cx, floorY(move.floor) + 1.35, cz - 2.2);
}


// ---------------------------------------------------------------- portals
// A flat is a graph: rooms, and the doorways that connect them. A room is
// submitted only when it is the room you are in, or a doorway from that room
// is inside the view cone. Everything else is set invisible, which keeps it
// out of the render list entirely.
async function buildFlat() {
  const corridorRec = await loadRoom('corridor');
  corridorRec.root.position.set(0, 0, 0);
  corridorRec.root.visible = true;
  scene.add(corridorRec.root);
  const doors = [
    { x: -6, z: -1.5, nz: -1 }, { x: 2, z: -1.5, nz: -1 },
    { x: -2, z: 1.5, nz: 1 }, { x: 6, z: 1.5, nz: 1 },
    { x: 10, z: 0, nx: 1 },
  ];
  flat.rooms.push({ id: 'corridor', root: corridorRec.root, door: null });
  const src = await loadRoom(ROOM_ID);
  doors.forEach((d, i) => {
    const root = src.root.clone(true);
    root.visible = false;
    if (d.nx) root.position.set(d.x + 5.2, 0, 0);
    else root.position.set(d.x, 0, d.z + d.nz * 5.2);
    scene.add(root);
    flat.rooms.push({ id: 'room' + i, root, door: d });
  });
  flat.active = true;
  mode = INSIDE;
  site.root.visible = false;
  player.x = 8.5; player.z = 0; player.yaw = Math.PI / 2; player.pitch = 0;
  groundY = GROUND_Y; boxes = [];
  camera.position.set(player.x, EYE, player.z);
  camera.rotation.set(0, 0, 0);
  backBtn.classList.add('on');
  caption.classList.remove('on');
}

const flatFwd = new THREE.Vector3();
function updateVisibility() {
  if (!flat.active) return;
  flatFwd.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const halfH = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + 0.12;
  const cosLimit = Math.cos(halfH);
  let vis = 0;
  for (const r of flat.rooms) {
    if (!r.door) { r.root.visible = true; vis++; continue; }
    let on = !PORTALS;
    if (PORTALS) {
      const dx = r.door.x - player.x, dz = r.door.z - player.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 30 && (dx / dist) * flatFwd.x + (dz / dist) * flatFwd.z > cosLimit) on = true;
    }
    r.root.visible = on;
    if (on) vis++;
    if (on && r.door) {
      const dx2 = r.door.x - player.x, dz2 = r.door.z - player.z;
      const far = Math.hypot(dx2, dz2) > PROP_DIST;
      r.root.traverse((o) => { if (o.isMesh && o.userData.prop) o.visible = !far; });
    }
  }
  flat.visible = vis;
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function updateMove(now) {
  const t = (now - move.t0) / 1000;
  if (move.phase === 'up') {
    const k = Math.min(1, t / 1.8), e = ease(k);
    camera.position.lerpVectors(move.p0, move.p1, e);
    camera.position.y += Math.sin(Math.PI * k) * 0.3;
    camera.lookAt(new THREE.Vector3().lerpVectors(move.look0, move.lookMid, e));
    if (k >= 1) {
      if (plate.ready) enterAerial();
      else { move.phase = 'hold'; move.t0 = now; caption.textContent = 'الدور ' + (move.floor + 1) + ' · بفتح المخطط'; }
    }
  } else if (move.phase === 'hold') {
    camera.position.copy(move.p1);
    camera.position.y += Math.sin((now - move.t0) / 700) * 0.02;
    camera.lookAt(move.lookMid);
    if (plate.ready) enterAerial();
  } else if (move.phase === 'down') {
    const k = Math.min(1, t / 1.4), e = ease(k);
    camera.position.lerpVectors(move.p0, move.p2, e);
    camera.lookAt(new THREE.Vector3().lerpVectors(move.look0, move.look1, e));
    fadeEl.classList.toggle('on', k > 0.66 && k < 0.86);
    const rec = activeRoom();
    if (k > 0.72 && rec && !rec.root.visible) { rec.root.visible = true; plate.root.visible = false; }
    if (k >= 1) finishDrop();
  }
}

function finishDrop() {
  mode = INSIDE; move.active = false;
  fadeEl.classList.remove('on');
  caption.classList.remove('on');
  const rec = activeRoom();
  if (rec) { rec.root.visible = true; }
  plate.root.visible = false;
  if (rec) { setDropTarget(rec); }
  player.x = move.p2.x; player.z = move.p2.z; player.yaw = 0; player.pitch = 0;
  groundY = floorY(move.floor);
  boxes = [];
  camera.position.set(player.x, groundY + EYE, player.z);
  camera.rotation.set(0, 0, 0);
  backBtn.classList.add('on');
  hint.textContent = 'اسحب لتنظر · العصا للحركة';
  hint.classList.remove('gone');
  setTimeout(dismissHint, 5000);
  save();
}

function goOutside() {
  if (mode !== INSIDE && mode !== AERIAL) return;
  mode = OUTSIDE;
  move.active = false;
  rooms.forEach((r) => { if (r.root) r.root.visible = false; });
  if (plate.root) plate.root.visible = false;
  site.root.visible = true;
  scenery.forEach((s) => { s.visible = true; });
  enterBtn.classList.remove('on');
  caption.classList.remove('on');
  player.x = outsidePose.x; player.z = outsidePose.z;
  player.yaw = outsidePose.yaw; player.pitch = outsidePose.pitch;
  rebuildColliders(site.root);
  camera.position.set(player.x, groundY + EYE, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
  backBtn.classList.remove('on');
  hint.textContent = 'اختر دوراً من الواجهة · العصا للحركة';
  hint.classList.remove('gone');
  setTimeout(dismissHint, 5000);
  save();
}
backBtn.addEventListener('click', goOutside);
enterBtn.addEventListener('click', enterUnit);

// ---------------------------------------------------------------- stats
let fps = 0, ema = 16.7, last = performance.now(), acc = 0, frames = 0;
const deltas = [];
function toggleStats(force) { statsOn = force === undefined ? !statsOn : !!force; statsEl.classList.toggle('on', statsOn); }
let taps = 0, tapT = 0;
addEventListener('pointerdown', (e) => {
  if (e.clientX < 90 && e.clientY < 90) {
    const now = performance.now();
    taps = now - tapT < 700 ? taps + 1 : 1; tapT = now;
    if (taps >= 3) { taps = 0; toggleStats(); }
  }
});
function hud() {
  if (!statsOn) return;
  const r = renderer.info.render, m = renderer.info.memory;
  statsEl.innerHTML =
    `<b>${fps.toFixed(0)} fps</b>  ${ema.toFixed(1)} ms\n` +
    `${mode}${move.floor || move.floor === 0 ? ' f' + (move.floor + 1) : ''}  calls ${r.calls}  tris ${r.triangles}\n` +
    `tex ${m.textures}  geo ${m.geometries}  dpr ${renderer.getPixelRatio().toFixed(1)}  lite ${lite ? 'on' : 'off'}\n` +
    `x ${player.x.toFixed(1)} z ${player.z.toFixed(1)} yaw ${(player.yaw * 57.3).toFixed(0)}\n` +
    `gpu ${GPU.slice(0, 34)}`;
}

// ---------------------------------------------------------------- loop
function blockedAt(x, z) {
  if (flat.active) {
    const c = rooms.get('corridor');
    if (c && c.floorGrid) return !roomWalkable(c, x, z);
    return false;
  }
  const rec = activeRoom();
  if (mode === INSIDE && rec && rec.floorGrid) return !roomWalkable(rec, x, z);
  return collides(x, z);
}

function step(dt) {
  readKeys();
  const f = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const r = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const target = new THREE.Vector3().addScaledVector(f, stick.y).addScaledVector(r, stick.x);
  if (target.lengthSq() > 1) target.normalize();
  target.multiplyScalar(WALK);
  vel.lerp(target, 1 - Math.exp(-12 * dt));
  const nx = player.x + vel.x * dt;
  if (!blockedAt(nx, player.z)) player.x = nx; else vel.x = 0;
  const nz = player.z + vel.z * dt;
  if (!blockedAt(player.x, nz)) player.z = nz; else vel.z = 0;
  if (mode === AERIAL && aerialPose.on) {
    camera.up.set(0, 0, AERIAL_UP);
    camera.position.copy(aerialPose.pos);
    camera.lookAt(aerialPose.look);
    placePlanLabels();
    return;
  }
  if (labelLayer.style.display !== 'none') labelLayer.style.display = 'none';
  camera.up.set(0, 1, 0);
  camera.position.set(player.x, groundY + EYE, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
}

function frame(now) {
  requestAnimationFrame(frame);
  if (ENVSKY) { const want = mode === OUTSIDE ? SKY_TEX : hdriTex; if (want && scene.environment !== want) scene.environment = want; }
  if (mode === AERIAL && aerialPose.on) placePlanLabels();
  if (lost) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  deltas.push(dt * 1000);
  if (deltas.length > 240) deltas.shift();
  acc += dt; frames++;
  if (acc >= 0.25) { fps = frames / acc; ema = ema * 0.6 + (acc / frames) * 1000 * 0.4; acc = 0; frames = 0; hud(); maybeDownshift(); }
  if (move.active) updateMove(now); else if (mode === OUTSIDE || mode === INSIDE) step(dt);
  if (flat.active && now - (frame._v || 0) > 100) { frame._v = now; updateVisibility(); }
  renderer.render(scene, camera);
  saveSoon();
}

let downshifted = false;
function maybeDownshift() {
  if (lite || downshifted || deltas.length < 120) return;
  const avg = deltas.slice(-120).reduce((a, b) => a + b, 0) / 120;
  if (avg > 40) { downshifted = true; setLite(true); localStorage.setItem(KEY + ':lite', '1'); }
}
function setLite(v) {
  lite = !!v;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lite ? 1 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.far = lite ? 600 : 1500;
  camera.updateProjectionMatrix();
  hud();
}

// ---------------------------------------------------------------- persistence
let saveAt = 0;
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      mode, floor: move.floor, x: player.x, z: player.z, yaw: player.yaw, pitch: player.pitch,
      ox: outsidePose.x, oz: outsidePose.z, oyaw: outsidePose.yaw, t: Date.now(),
    }));
  } catch (e) {}
}
function saveSoon() { const n = performance.now(); if (n - saveAt < 500) return; saveAt = n; save(); }
addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

// ---------------------------------------------------------------- context loss
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault(); lost = true;
  localStorage.setItem(KEY + ':lite', '1'); save();
  showMsg('فقد المتصفح الذاكرة الرسومية', 'الشاشة توقفت لأن الجهاز ضغط على الذاكرة. اضغط الزر لتعود من حيث كنت، والجهاز سيشغّل الوضع الخفيف هذه المرة.', 'أكمل من حيث كنت');
});
canvas.addEventListener('webglcontextrestored', () => location.reload());

// ---------------------------------------------------------------- loaders
const loader = new GLTFLoader();
const draco = new DRACOLoader().setDecoderPath('./vendor/addons/libs/draco/');
const ktx2 = new KTX2Loader().setTranscoderPath('./vendor/addons/libs/basis/').detectSupport(renderer);
loader.setDRACOLoader(draco);
loader.setKTX2Loader(ktx2);

loadBackdrop(qs.get('bd') || 'assets/view.glb');
const t0 = performance.now();
loader.load(SITE_URL, (gltf) => {
  site.root = gltf.scene;   // already in world coordinates: no GROUND_Y offset
  scene.add(site.root);
  site.root.traverse((o) => {
    if (!o.isMesh) return;
    // the export carries the floor on the node; the roof and mullions carry 0
    let node = o, f = null;
    while (node && f === null) { if (node.userData && typeof node.userData.floor === 'number') f = node.userData.floor; node = node.parent; }
    if (f === null || f <= 0) return;
    o.material = o.material.clone();
    site.bands.push({ i: f, mesh: o, base: o.material.color.clone() });
  });
  // plot boundary and the neighbouring blocks: scenery, never pickable
  [PLOT_URL, NEIGHBOURS_URL].filter(Boolean).forEach((u) => loader.load(u, (g) => { g.scene.traverse((o) => { o.raycast = () => {}; }); scenery.push(g.scene); scene.add(g.scene); }));
  rebuildColliders(site.root);
  loadWrap.classList.add('done');
  loadWrap.setAttribute('aria-valuenow', '100');
  if (bootNum) bootNum.textContent = '100';
  if (bootFill) bootFill.style.width = '100%';
  bootDone();
  window.__walker.ready = true;
  window.__walker.siteMs = Math.round(performance.now() - t0);
  if (FLAT_MODE) buildFlat();
  restore();
  if (statsOn) toggleStats(true);
}, (xhr) => {
  if (!xhr.total) return;
  paintProgress('boot', 'site', xhr.loaded, xhr.total);
}, (err) => { console.error(err); showMsg('المجمع لم يُحمّل', 'تعذّر تحميل ملف الموقع.'); });

function restore() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
  if (!s) { camera.position.set(player.x, EYE, player.z); return; }
  if (Number.isFinite(s.ox)) { outsidePose.x = s.ox; outsidePose.z = s.oz; outsidePose.yaw = s.oyaw; }
  if (s.mode === INSIDE && Number.isFinite(s.floor)) {
    move.floor = s.floor;
    ensureRoom(s.floor);
    const wait = setInterval(() => {
      if (!activeRoom() || !activeRoom().ready) return;
      clearInterval(wait);
      mode = INSIDE;
      site.root.visible = false;
      const rec = activeRoom();
      placeRoomOnPlate(rec, s.floor);
      rec.root.visible = true;
      setDropTarget(rec);
      groundY = floorY(s.floor);
      boxes = [];
      player.x = Number.isFinite(s.x) ? s.x : move.p2.x;
      player.z = Number.isFinite(s.z) ? s.z : move.p2.z;
      player.yaw = Number.isFinite(s.yaw) ? s.yaw : 0;
      player.pitch = Number.isFinite(s.pitch) ? s.pitch : 0;
      camera.position.set(player.x, groundY + EYE, player.z);
      camera.rotation.set(player.pitch, player.yaw, 0);
      backBtn.classList.add('on');
      hint.textContent = 'رجعت لمكانك';
    }, 100);
    return;
  }
  player.x = Number.isFinite(s.x) ? s.x : player.x;
  player.z = Number.isFinite(s.z) ? s.z : player.z;
  player.yaw = Number.isFinite(s.yaw) ? s.yaw : 0;
  player.pitch = Number.isFinite(s.pitch) ? s.pitch : 0;
  camera.position.set(player.x, EYE, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
}

// ---------------------------------------------------------------- test hooks
window.__walker = {
  ready: false, siteMs: 0,
  mode: () => mode,
  stats() {
    const r = renderer.info.render, m = renderer.info.memory;
    const d = deltas.slice(-120);
    const avg = d.length ? d.reduce((a, b) => a + b, 0) / d.length : 0;
    const sorted = [...d].sort((a, b) => a - b);
    return {
      fps: +fps.toFixed(1), msAvg: +avg.toFixed(2), msP95: +(sorted[Math.floor(sorted.length * 0.95)] || 0).toFixed(2),
      calls: r.calls, tris: r.triangles, textures: m.textures, geometries: m.geometries,
      mode, phase: move.active ? move.phase : null, floor: move.floor,
      aerialOn: aerialPose.on, camY: +camera.position.y.toFixed(2), camZ: +camera.position.z.toFixed(2),
      dpr: renderer.getPixelRatio(), lite, gpu: GPU,
      pos: { x: +player.x.toFixed(2), z: +player.z.toFixed(2), yaw: +player.yaw.toFixed(2) },
      eye: +(groundY + EYE).toFixed(2), boxes: boxes.length,
      flat: flat.active, visibleRooms: flat.visible, portals: PORTALS, merge: MERGE_SHELL,
      backdrop: backdrop.ready, backdropMs: backdrop.ms, backdropMeshes: backdrop.meshes || 0,
      mergeInfo: (() => { const r = activeRoom(); return r && r.merge ? r.merge : null; })(),
      roomReady: !!(activeRoom() && activeRoom().ready),
      lit: (() => { const r = activeRoom(); if (!r || !r.root) return 0; let n = 0; r.root.traverse((o) => { if (o.isMesh && o.material && o.material.lightMap) n++; }); return n; })(),
      roomMeshes: (() => { const r = activeRoom(); if (!r || !r.root) return 0; let n = 0; r.root.traverse((o) => { if (o.isMesh) n++; }); return n; })(), plateReady: plate.ready, roomMs: activeRoom() ? activeRoom().ms : 0, lightmap: !NO_LIGHTMAP, groundY: +groundY.toFixed(2),
      roomBox: (() => { const r = activeRoom(); if (!r || !r.root) return null; const b = new THREE.Box3().setFromObject(r.root); return [+b.min.x.toFixed(2), +b.min.z.toFixed(2), +b.max.x.toFixed(2), +b.max.z.toFixed(2)]; })(),
      floorBox: (() => { const r = activeRoom(); if (!r || !r.floorGrid) return null; const g = r.floorGrid; return [+(r.root.position.x + g.minX).toFixed(2), +(r.root.position.z + g.minZ).toFixed(2), +(r.root.position.x + g.minX + g.w * g.cell).toFixed(2), +(r.root.position.z + g.minZ + g.h * g.cell).toFixed(2)]; })(),
      boxList: boxes.map((b) => [+b.x0.toFixed(2), +b.x1.toFixed(2), +b.z0.toFixed(2), +b.z1.toFixed(2), +b.y0.toFixed(2), +b.y1.toFixed(2)]),
    };
  },
  findMat(name) {
    const r = activeRoom(); if (!r || !r.root) return [];
    const out = [];
    r.root.traverse((o) => {
      if (!o.isMesh) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      if (!ms.some((m) => m && m.name === name)) return;
      const b = new THREE.Box3().setFromObject(o);
      out.push({ mesh: o.name, min: [+b.min.x.toFixed(2), +b.min.y.toFixed(2), +b.min.z.toFixed(2)], max: [+b.max.x.toFixed(2), +b.max.y.toFixed(2), +b.max.z.toFixed(2)] });
    });
    return out;
  },
  poseInside() {
    const r = activeRoom(); if (!r || !r.root || !r.floorGrid) return null;
    const g = r.floorGrid, ox = r.root.position.x, oz = r.root.position.z;
    let sx = 0, sz = 0, n = 0;
    for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) if (g.grid[j * g.w + i]) { sx += g.minX + i * g.cell; sz += g.minZ + j * g.cell; n++; }
    if (!n) return null;
    const cx = ox + sx / n, cz = oz + sz / n;
    let walls = null;
    r.root.traverse((o) => { if (o.isMesh && /wall/i.test(o.name) && !walls) walls = o; });
    const wb = new THREE.Box3().setFromObject(walls || r.root);
    const tx = (wb.min.x + wb.max.x) / 2, tz = (wb.min.z + wb.max.z) / 2;
    const yaw = Math.atan2(-(tx - cx), -(tz - cz));
    window.__walker.setPose(cx, cz, yaw, -0.02);
    return { cx: +cx.toFixed(2), cz: +cz.toFixed(2), tx: +tx.toFixed(2), tz: +tz.toFixed(2), yaw: +yaw.toFixed(2), walkableCells: n,
      wallsBox: [+wb.min.x.toFixed(2), +wb.min.z.toFixed(2), +wb.max.x.toFixed(2), +wb.max.z.toFixed(2)] };
  },
  inspectMaterials() {
    const r = activeRoom(); if (!r || !r.root) return null;
    const seen = new Map();
    r.root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const m = o.material;
      if (seen.has(m.uuid)) return;
      seen.set(m.uuid, {
        name: m.name, map: !!m.map,
        mapSpace: m.map ? m.map.colorSpace : null,
        mapChannel: m.map ? m.map.channel : null,
        mapSize: m.map && m.map.image ? [m.map.image.width, m.map.image.height] : null,
        lightMap: !!m.lightMap,
        lightChannel: m.lightMap ? m.lightMap.channel : null,
        lightSpace: m.lightMap ? m.lightMap.colorSpace : null,
        uvSets: Object.keys(o.geometry.attributes).filter((k) => /^uv/.test(k)),
      });
    });
    return [...seen.values()];
  },
  glassVsWall() {
    const r = activeRoom(); if (!r || !r.root) return null;
    let glass = null, walls = null;
    r.root.traverse((o) => {
      if (!o.isMesh) return;
      if (/glass/i.test(o.material && o.material.name || '') && !glass) glass = o;
      if (/wall/i.test(o.name) && !walls) walls = o;
    });
    if (!glass || !walls) return { glass: !!glass, walls: !!walls };
    const gb = new THREE.Box3().setFromObject(glass);
    const gp = new THREE.Vector3(); gb.getCenter(gp);
    const gn = new THREE.Vector3();
    const gpos = glass.geometry.attributes.position;
    const gnrm = glass.geometry.attributes.normal;
    for (let i = 0; i < Math.min(gnrm.count, 200); i++) gn.fromBufferAttribute(gnrm, i);
    gn.normalize();
    const wpos = walls.geometry.attributes.position;
    const v = new THREE.Vector3();
    let near = 0, coplanar = 0, minAbs = Infinity;
    const mw = walls.matrixWorld;
    for (let i = 0; i < wpos.count; i++) {
      v.fromBufferAttribute(wpos, i).applyMatrix4(mw);
      if (v.x < gb.min.x - 0.3 || v.x > gb.max.x + 0.3 || v.y < gb.min.y - 0.3 || v.y > gb.max.y + 0.3 || v.z < gb.min.z - 0.3 || v.z > gb.max.z + 0.3) continue;
      near++;
      const d = Math.abs(v.clone().sub(gp).dot(gn));
      minAbs = Math.min(minAbs, d);
      if (d < 0.002) coplanar++;
    }
    return { glassBox: [+gb.min.x.toFixed(2), +gb.min.y.toFixed(2), +gb.min.z.toFixed(2), +gb.max.x.toFixed(2), +gb.max.y.toFixed(2), +gb.max.z.toFixed(2)],
      wallVertsNearGlass: near, within2mm: coplanar, minDistance: +minAbs.toFixed(4) };
  },
  stressRooms(n) {
    const r = activeRoom(); if (!r || !r.root) return null;
    const made = [];
    for (let i = 1; i < n; i++) {
      const c = r.root.clone(true);
      c.position.x = r.root.position.x + i * 9;
      scene.add(c);
      made.push(c);
    }
    return made.length;
  },
  glassInfo() {
    const r = activeRoom(); if (!r || !r.root) return [];
    const out = [];
    r.root.traverse((o) => { if (o.isMesh && o.material && /glass/i.test(o.material.name)) out.push({ mesh: o.name, mat: o.material.name, transparent: o.material.transparent, opacity: o.material.opacity, depthWrite: o.material.depthWrite, color: o.material.color ? o.material.color.getHexString() : null, metalness: o.material.metalness, roughness: o.material.roughness, side: o.material.side }); });
    return out;
  },
  makeGlassSeeThrough() {
    const r = activeRoom(); if (!r || !r.root) return 0;
    let n = 0;
    r.root.traverse((o) => { if (o.isMesh && o.material && /^glass$/i.test(o.material.name)) { o.material.transparent = true; o.material.opacity = 0.16; o.material.depthWrite = false; o.material.needsUpdate = true; n++; } });
    return n;
  },
  glassBox() {
    const r = activeRoom(); if (!r || !r.root) return null;
    const boxes = [];
    r.root.traverse((o) => { if (o.isMesh && o.material && /glass/i.test(o.material.name)) { const b = new THREE.Box3().setFromObject(o); boxes.push({ mesh: o.name, mat: o.material.name, box: [+b.min.x.toFixed(2), +b.min.y.toFixed(2), +b.min.z.toFixed(2), +b.max.x.toFixed(2), +b.max.y.toFixed(2), +b.max.z.toFixed(2)] }); } });
    return boxes;
  },
  pickAt(cx, cy) {
    const r = activeRoom(); if (!r || !r.root) return null;
    const rect = canvas.getBoundingClientRect();
    const v = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(v, camera);
    const hits = rc.intersectObject(r.root, true).filter((h) => h.object.visible && h.object.material && h.object.material.visible);
    return hits.slice(0, 4).map((h) => ({ mesh: h.object.name, mat: h.object.material.name, dist: +h.distance.toFixed(2), p: [+h.point.x.toFixed(2), +h.point.y.toFixed(2), +h.point.z.toFixed(2)] }));
  },
  names() { const r = activeRoom(); if (!r || !r.root) return []; const n = []; r.root.traverse((o) => { if (o.isMesh) n.push(o.name); }); return n; },
  hideLike(pat, hide) { const r = activeRoom(); if (!r || !r.root) return 0; let n = 0; const re = new RegExp(pat, 'i'); r.root.traverse((o) => { if (o.isMesh && re.test(o.name)) { o.visible = hide === undefined ? !o.visible : !hide; n++; } }); return n; },
  hideByMaterial(matName, hide) {
    const r = activeRoom(); if (!r || !r.root) return 0;
    let n = 0;
    r.root.traverse((o) => { if (o.isMesh && o.material && o.material.name === matName) { o.visible = hide === undefined ? !o.visible : !hide; n++; } });
    return n;
  },
  hideNode(name, hide) { const r = activeRoom(); if (!r || !r.root) return 0; let n = 0; r.root.traverse((o) => { if (o.name === name) { o.visible = hide === undefined ? !o.visible : !hide; n++; } }); return n; },
  nodeInfo() { const r = activeRoom(); if (!r || !r.root) return []; const out = []; r.root.traverse((o) => { if (o.isMesh) { const b = new THREE.Box3().setFromObject(o); out.push([o.name, +(b.max.x - b.min.x).toFixed(1), +(b.max.y - b.min.y).toFixed(1), +(b.max.z - b.min.z).toFixed(1), o.visible]); } }); return out; },
  setStick(x, y) { stick.x = x; stick.y = y; },
  rayDebug() {
    const rc = new THREE.Raycaster();
    const hits = {}; const pts = [];
    for (let py = 0.15; py <= 0.60; py += 0.03) {
      for (let px = 0.03; px <= 0.45; px += 0.03) {
        rc.setFromCamera(new THREE.Vector2(px * 2 - 1, -(py * 2 - 1)), camera);
        const h = rc.intersectObjects(scene.children, true)[0];
        if (h) { if ((h.object.name||'').includes('pathlight')) pts.push([+px.toFixed(2), +py.toFixed(2), h.point.toArray().map((v)=>+v.toFixed(1)), Math.round(h.distance)]);
          const key = (h.object.name || '?') + '|' + (h.object.material && h.object.material.name) + '|d' + Math.round(h.distance);
          hits[key] = (hits[key] || 0) + 1;
        }
      }
    }
    return { hits, cam: camera.position.toArray().map((v)=>+v.toFixed(2)), dir: camera.getWorldDirection(new THREE.Vector3()).toArray().map((v)=>+v.toFixed(2)), pts };
  },
  planDebug() {
    if (!plate.root) return null;
    const b = new THREE.Box3().setFromObject(plate.root);
    return {
      rootMatrix: plate.root.matrixWorld.elements.map((v) => +v.toFixed(3)),
      childMatrix: plate.root.children[0] ? plate.root.children[0].matrixWorld.elements.map((v) => +v.toFixed(3)) : null,
      worldBox: [b.min.x, b.min.z, b.max.x, b.max.z].map((v) => +v.toFixed(2)),
      rooms: plate.rooms.length,
      sample: plate.rooms.slice(0, 3).map((r) => ({ k: r.key, c: r.centre_xz, rect: r.rect_xz })),
      camPos: camera.position.toArray().map((v) => +v.toFixed(2)),
      camUp: camera.up.toArray(),
    };
  },
  paneInfo() {
    const r = activeRoom(); if (!r || !r.root) return null;
    let out = null;
    r.root.traverse((o) => {
      if (out || !o.isMesh || !o.material) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!/^glass$/i.test(m.name || '')) return;
      out = { mesh: o.name, type: m.type, transmission: m.transmission ?? null, ior: m.ior ?? null,
        transparent: m.transparent, opacity: m.opacity, metalness: m.metalness ?? null,
        roughness: m.roughness ?? null, depthWrite: m.depthWrite, side: m.side, transmissionOn: TRANSMISSION };
    });
    return out;
  },
  probe(px, py) {
    const r = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, camera);
    const restore = [];
    scenery.forEach((root) => root.traverse((o) => { if (o.isMesh && o.raycast !== THREE.Mesh.prototype.raycast) { restore.push(o); o.raycast = THREE.Mesh.prototype.raycast; } }));
    const hits = rc.intersectObjects(scene.children, true);
    restore.forEach((o) => { o.raycast = () => {}; });
    if (!hits.length) return null;
    const h = hits[0]; const m = Array.isArray(h.object.material) ? h.object.material[0] : h.object.material;
    return { obj: h.object.name || '(unnamed)', mat: m && m.name, color: m && m.color ? '#' + m.color.getHexString() : null,
      map: m && m.map ? (m.map.name || 'map') : null, emissive: m && m.emissive ? '#' + m.emissive.getHexString() : null,
      point: [h.point.x, h.point.y, h.point.z].map((v) => +v.toFixed(2)), dist: +h.distance.toFixed(1) };
  },
  roomMatrix() {
    const r = activeRoom();
    if (!r || !r.root) return null;
    r.root.updateWorldMatrix(true, true);
    return { matrix: r.root.matrixWorld.elements.map((v) => +v.toFixed(4)),
      yaw: +r.root.rotation.y.toFixed(4), pos: r.root.position.toArray().map((v) => +v.toFixed(3)),
      cam: camera.position.toArray().map((v) => +v.toFixed(3)),
      floorY: +groundY.toFixed(3), fov: camera.fov };
  },
  setPose(x, z, yaw, pitch) { player.x = x; player.z = z; if (Number.isFinite(yaw)) player.yaw = yaw; if (Number.isFinite(pitch)) player.pitch = pitch; },
  pickFloor(i) { startLift(i); },
  enterUnit() { enterUnit(); },
  back() { goOutside(); },
  setLite, toggleStats,
  reset() { try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); },
};

addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
});

requestAnimationFrame(frame);
