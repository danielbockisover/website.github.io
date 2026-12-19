// daniel bock is over. — walkable 3D room portfolio
// The room comes from room.glb (exported from Blender). How objects are found:
//   links.json "objects"   Blender object name → link. Those objects become clickable.
//   link_<id>              also clickable; URL from links.json "links".<id>
//                          (or Blender custom properties url / label / sub on the object)
//   name ends in -col      visible AND solid (same rule as Godot). -colonly = solid but hidden.
//   collision...           invisible blockers. If nothing is solid, every mesh blocks.
//   spawn                  an Empty where the visitor starts, looking along its green Y arrow
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

// bump this on every update so browsers fetch fresh files instead of old cached copies
const VERSION = '2026-12-19-7';

// ---------- settings you might want to tweak ----------
const CFG = {
  model: 'room.glb?v=' + VERSION,
  modelMobile: 'room-mobile.glb?v=' + VERSION, // phones/tablets: same room, smaller textures (iPhones run out of graphics memory otherwise)
  links: 'links.json?v=' + VERSION,
  unit: 3,             // Blender units per real metre (this room is modelled at 3x)
  eyeHeight: 1.6,      // metres
  radius: 0.3,         // how close you can get to walls
  walkSpeed: 2.2,      // m/s
  runSpeed: 4.2,       // m/s with Shift
  stepHeight: 0.35,    // highest step you can walk up
  reach: 5,            // max distance to click an object
  lookSpeed: 0.0022,   // mouse
  touchLook: 0.006,    // finger drag
  fov: 70,
  // ---- mood ----
  exposure: 0.65,
  lightScale: 0.0022,  // Blender lamps export very bright (watts → candela); this tames them
  lampColor: 0xffc23d, // warm yellow for the ceiling lamps (null = keep Blender's colour)
  ambientSky: 0x5a48d8,    // cool purple-blue light filling the shadows…
  ambientGround: 0x1c1430, // …and its colour from below
  ambient: 0.7,
  reflections: 0.08,   // neutral reflections on shiny things
  shadows: true,       // lamps cast shadows (worked out once at load, so it stays fast)
  glow: /^Lamp\d/i,    // objects named like this light up in lampColor (the lamp fittings)
  accent: 'lift',      // hover glow: 'lift' = brighter in its own colours, or a colour like 0xffc23d
};
// retro look settings (window.SITE_LOOK in index.html, or ?look=… in the address)
const LOOKCFG = Object.assign({}, window.SITE_LOOK || {}, Object.fromEntries(new URLSearchParams(location.search)));
const LP = { get: k => (k in LOOKCFG ? String(LOOKCFG[k]) : null), has: k => k in LOOKCFG };
const LOOK = LP.get('look');

for (const k of ['eyeHeight', 'radius', 'walkSpeed', 'runSpeed', 'stepHeight', 'reach']) CFG[k] *= CFG.unit;

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const $ = id => document.getElementById(id);
const ui = {
  menu: $('menu'), start: $('start'), plain: $('plain'), enter: $('enter'), keys: $('keys'),
  showlinks: $('showlinks'), back: $('back'),
  hud: $('hud'), cross: $('cross'), tip: $('tip'), stick: $('stick'), pause: $('pause'), go: $('go'),
};
ui.tipB = ui.tip.querySelector('b');
ui.tipS = ui.tip.querySelector('small');
ui.knob = ui.stick.querySelector('i');

let touchUI = matchMedia('(pointer: coarse)').matches;
function setTouchUI(on) {
  touchUI = on;
  document.body.classList.toggle('touch', on);
  ui.keys.textContent = on
    ? 'Slide your thumb on the left side to walk, drag on the right to look. Whatever you look at lights up: tap it to open.'
    : 'WASD or arrow keys to walk, Shift to run, mouse to look, click to open. Esc to pause.';
}
setTouchUI(touchUI);

// the big ENTER... / CONTINUE... line shrinks just enough to fit on narrow screens
function fitEnter() {
  const el = ui.enter;
  el.style.fontSize = '';
  const avail = el.parentElement.clientWidth;
  const need = el.scrollWidth;
  if (need > avail) el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * avail / need * 0.98) + 'px';
}
function setEnter(text) { ui.enter.textContent = text; fitEnter(); }
addEventListener('resize', fitEnter);
document.fonts?.ready.then(fitEnter);

function showLinks(on) {
  ui.start.hidden = on;
  ui.plain.hidden = !on;
  (on ? ui.plain.querySelector('a') : ui.enter.disabled ? ui.showlinks : ui.enter).focus();
}
ui.showlinks.addEventListener('click', () => showLinks(true));
ui.back.addEventListener('click', () => showLinks(false));

function fail(msg) {
  // shown in the links view (the start view, where the controls hint lives, is hidden then)
  const p = document.createElement('p');
  p.className = 'keys';
  p.textContent = msg;
  ui.plain.querySelector('nav').after(p);
  ui.back.hidden = true;
  showLinks(true);
}

// ---------- renderer ----------
let renderer;
let gpuName = '';
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  fail('Your browser can’t show the 3D room, but here are all the links.');
}
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0e0f0c);
const camera = new THREE.PerspectiveCamera(CFG.fov, innerWidth / innerHeight, 0.05 * CFG.unit, 1500 * CFG.unit);
camera.rotation.order = 'YXZ';

if (renderer) {
  renderer.setPixelRatio(LOOK ? Math.min(devicePixelRatio, 3) : Math.min(devicePixelRatio, touchUI ? 1.5 : 2)); // without a look: phones get fewer pixels (adjusted live in the loop)
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps colours saturated, like Godot
  renderer.toneMappingExposure = CFG.exposure;
  renderer.domElement.tabIndex = 0;
  document.body.prepend(renderer.domElement);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = CFG.reflections;
  renderer.shadowMap.enabled = CFG.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap; // the soft variant costs a lot per pixel, especially in Firefox
  gpuName = (() => {
    try {
      const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
      return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    } catch (e) { return ''; }
  })();
  renderer.shadowMap.autoUpdate = false; // the room never moves: draw shadows once
  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
}

// ---------- room data ----------
let links = {};
let objectLinks = {}; // sanitized Blender object name → link
const walls = [];     // meshes you bump into
const ground = [];    // meshes you can stand on
const pickables = []; // visible meshes (so walls hide links behind them)
const linkList = [];
const GLOW = new THREE.Color(CFG.accent === 'lift' ? 0xffffff : CFG.accent);

function buildPlainList() {
  if (!ui.plainlist) return; // the links view is now fixed text in index.html
  const items = linkList.length ? linkList : Object.entries(links).map(([id, l]) => ({ id, ...l }));
  ui.plainlist.replaceChildren(...items.filter(l => l.url).map(l => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = l.url; a.target = '_blank'; a.rel = 'noopener';
    a.textContent = l.label || l.id;
    if (l.sub) { const s = document.createElement('span'); s.textContent = l.sub; a.append(s); }
    li.append(a);
    return li;
  }));
}

let solidMode = false; // true when the model marks its own solid objects
const linkName = /^link[_-](.+?)(?:[._]?\d{3})?$/i;
const solidName = /-col(only)?\d*$/i; // Godot-style: Wall-col, Wall-col.001 (the loader drops the dot)

function setupRoom(root) {
  scene.add(root);
  root.updateMatrixWorld(true);
  let hasCollision = false, hasLights = false, spawn = null;
  const linkRoots = [];

  root.traverse(o => {
    if (o.isLight) hasLights = true;
    const nm = o.name || '';
    const solid = nm.match(solidName);
    if (/^collision/i.test(nm) || (solid && solid[1])) { o.userData.isCollision = true; hasCollision = true; }
    else if (solid) { o.userData.isSolid = true; hasCollision = true; }
    if (/^spawn/i.test(nm) && !spawn) spawn = o;
    if (objectLinks[nm]) { linkRoots.push({ node: o, id: nm, data: objectLinks[nm] }); return; }
    const m = nm.match(linkName);
    if (m || o.userData.url) linkRoots.push({ node: o, id: (m ? m[1] : nm).toLowerCase() });
  });

  // collision: hide it, give it a double-sided material so rays hit from both sides
  const colMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  root.traverse(o => {
    if (o.userData.isCollision) o.traverse(c => { c.userData.isCollision = true; c.visible = false; if (c.isMesh) c.material = colMat; });
  });

  root.traverse(o => {
    if (o.isLight) {
      o.intensity *= CFG.lightScale;
      if (CFG.lampColor !== null && o.isPointLight) o.color.set(CFG.lampColor);
      if (CFG.shadows && (o.isPointLight || o.isSpotLight)) {
        o.castShadow = true;
        o.shadow.mapSize.set(1024, 1024);
        o.shadow.camera.near = 0.1 * CFG.unit;
        o.shadow.camera.far = 25 * CFG.unit;
        o.shadow.bias = -0.002;
        o.shadow.normalBias = 0.02 * CFG.unit;
      }
    }
    if (o.userData.isSolid) o.traverse(c => { c.userData.isSolid = true; });
  });
  root.traverse(o => {
    if (!o.isMesh) return;
    try { o.geometry.boundsTree || o.geometry.computeBoundsTree(); } catch (e) { /* plain raycast still works */ }
    o.userData.normalMatrix = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
    if (o.userData.isCollision) { walls.push(o); ground.push(o); return; }
    o.castShadow = o.receiveShadow = CFG.shadows;
    if (CFG.glow && CFG.glow.test(o.name) && o.material.emissive) {
      o.material = o.material.clone();
      o.material.emissive.set(CFG.lampColor ?? 0xffffff);
      o.material.emissiveIntensity = 1.2;
      o.castShadow = false; // don't block the lamp's own light
    }
    pickables.push(o); ground.push(o);
    if (!hasCollision || o.userData.isSolid) walls.push(o);
  });

  // is a texture mostly black? (sampled small)
  function isDark(tex) {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 16;
      const g = c.getContext('2d'); g.drawImage(tex.image, 0, 0, 16, 16);
      const d = g.getImageData(0, 0, 16, 16).data; let s = 0;
      for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      return s / (d.length / 4) < 50;
    } catch (e) { return false; }
  }
  // link objects (inner link_ wins over an outer one)
  const shared = new Map(); // objects listed together ("also") share one link and glow together
  for (const { node, id, data } of linkRoots) {
    const fromJson = data || links[id] || {};
    const ud = node.userData;
    const info = (data && shared.get(data)) || {
      id,
      url: fromJson.url || ud.url || '',
      label: 'label' in fromJson ? fromJson.label : ud.label || id, // "label": "" = glow only, no text
      sub: fromJson.sub || ud.sub || '',
      mats: [],
    };
    if (!info.url && info.label !== '') console.warn(`[room] ${node.name} has no URL in links.json`); // label "" = glow only, on purpose
    if (data) data.found = true;
    node.traverse(c => {
      if (!c.isMesh || c.userData.isCollision) return;
      c.userData.link = info;
      c.material = Array.isArray(c.material) ? c.material.map(m => m.clone()) : c.material.clone();
      for (const m of [].concat(c.material)) {
        if (!m.emissive) continue;
        m.userData.e0 = m.emissive.clone();
        // let the glow follow the object's own picture instead of a flat wash
        // (but a mostly black picture, like a vinyl, would barely glow: that one gets the flat wash)
        if (!m.emissiveMap && m.map && m.userData.e0.getHex() === 0 && !isDark(m.map)) m.emissiveMap = m.map;
        m.userData.i0 = m.emissiveIntensity;
        info.mats.push(m);
      }
    });
    if (!data || !shared.has(data)) linkList.push(info);
    if (data) shared.set(data, info);
  }
  for (const [k, v] of Object.entries(objectLinks)) if (!v.found) console.warn(`[room] links.json names "${k}", but the model has no object with that name`);
  buildPlainList();

  solidMode = hasCollision;
  mergeStatic(root);
  // lights: a soft fill always, plus a ceiling light if the model brought none
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  scene.add(new THREE.HemisphereLight(CFG.ambientSky, CFG.ambientGround, hasLights ? CFG.ambient : CFG.ambient * 2));
  renderer.shadowMap.needsUpdate = true;
  if (!hasLights) {
    const p = new THREE.PointLight(0xffd9a8, 34, 0, 2);
    p.position.set(center.x, box.max.y - 0.8, center.z);
    scene.add(p);
  }

  // spawn
  if (spawn) {
    spawn.getWorldPosition(player.pos);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(spawn.getWorldQuaternion(new THREE.Quaternion()));
    player.yaw = Math.atan2(-dir.x, -dir.z);
  } else {
    player.pos.set(center.x, box.min.y, center.z);
  }
  const g = groundAt(player.pos, 0.5);
  if (g !== null) player.pos.y = g;
  player.eyeY = player.pos.y + CFG.eyeHeight;
  placeCamera();
}

// ---------- fewer draw calls: merge everything that isn't a link ----------
// The room has hundreds of separate meshes; each one costs a draw call, which Firefox handles
// much worse than Chrome. Meshes sharing a material are merged into one for drawing. The
// originals stay (hidden) so walking, collisions and picking work exactly as before.
function toFloat(a) {
  const n = a.count, k = a.itemSize, out = new Float32Array(n * k);
  const get = ['getX', 'getY', 'getZ', 'getW'];
  for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) out[i * k + c] = a.getComponent ? a.getComponent(i, c) : a[get[c]](i);
  return new THREE.BufferAttribute(out, k);
}
function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const groups = new Map();
  root.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || Array.isArray(o.material)) return;
    if (o.userData.isCollision || o.userData.link || o.morphTargetInfluences) return;
    let shown = true;
    o.traverseAncestors(a => { if (!a.visible) shown = false; });
    if (!shown || !o.visible) return;
    // only merge meshes with the same material AND the same vertex data (uvs, colours…)
    const attrs = Object.keys(o.geometry.attributes).sort();
    const key = o.material.uuid + '|' + attrs.join(',');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  });
  let before = 0, after = 0;
  for (const meshes of groups.values()) {
    before += meshes.length;
    if (meshes.length < 2) { after++; continue; }
    const names = Object.keys(meshes[0].geometry.attributes);
    let merged = null;
    try {
      merged = mergeGeometries(meshes.map(m => {
        const g = new THREE.BufferGeometry();
        for (const n of names) g.setAttribute(n, toFloat(m.geometry.attributes[n]));
        g.setIndex(m.geometry.index ? Array.from(m.geometry.index.array) : [...Array(g.attributes.position.count).keys()]);
        g.applyMatrix4(m.matrixWorld);
        return g;
      }), false);
    } catch (e) { merged = null; }
    if (!merged) { after += meshes.length; continue; }
    const mesh = new THREE.Mesh(merged, meshes[0].material);
    mesh.castShadow = mesh.receiveShadow = CFG.shadows;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    for (const m of meshes) m.visible = false;
    after++;
  }
  console.info(`[room] merged ${before} meshes into ${after} draw groups`);
}

// ---------- player & collision ----------
const player = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, vy: 0, eyeY: CFG.eyeHeight };
const ray = new THREE.Raycaster();
ray.firstHitOnly = true;
const DOWN = new THREE.Vector3(0, -1, 0);
const DIRS = Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2;
  return new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
});
const O = new THREE.Vector3(), N = new THREE.Vector3();

function groundAt(p, from) {
  O.set(p.x, p.y + from, p.z);
  ray.set(O, DOWN);
  ray.far = from + 50;
  const hit = ray.intersectObjects(ground, false)[0];
  return hit ? hit.point.y : null;
}

function pushOutOfWalls(p) {
  const u = CFG.unit;
  const heights = solidMode ? [0.12 * u, 0.5 * u, 1.0 * u, CFG.eyeHeight - 0.05 * u] : [CFG.stepHeight + 0.05 * u, 0.9 * u, CFG.eyeHeight - 0.05 * u];
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const h of heights) {
      for (const d of DIRS) {
        O.set(p.x, p.y + h, p.z);
        ray.set(O, d);
        ray.far = CFG.radius;
        const hit = ray.intersectObjects(walls, false)[0];
        if (!hit || !hit.face) continue;
        N.copy(hit.face.normal).applyMatrix3(hit.object.userData.normalMatrix);
        N.y = 0;
        if (N.lengthSq() < 1e-4) continue;
        N.normalize();
        const facing = N.dot(d);
        if (facing > 0) N.negate();
        const pen = CFG.radius - hit.distance * Math.abs(facing);
        if (pen > 1e-4) { p.addScaledVector(N, pen); moved = true; }
      }
    }
    if (!moved) break;
  }
}

// Is there something solid inside the body at p, between step height and head height?
// Looks straight down from head height at the centre and around the edge, so thin flat things
// like a desk top (whose front edge is only a few cm tall) still block.
const RING = [new THREE.Vector3()].concat(Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2;
  return new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
}));
function bodyBlocked(p) {
  const top = CFG.eyeHeight - 0.05 * CFG.unit;
  ray.far = top - CFG.stepHeight;
  for (const d of RING) {
    O.set(p.x + d.x * CFG.radius * 0.9, p.y + top, p.z + d.z * CFG.radius * 0.9);
    ray.set(O, DOWN);
    if (ray.intersectObjects(walls, false).length) return true;
  }
  return false;
}
const P0 = new THREE.Vector3(), P1 = new THREE.Vector3();
function moveStep(p, m) {
  P0.copy(p);
  const wasFree = !bodyBlocked(P0); // already stuck (e.g. a spawn under something): never trap the visitor
  p.add(m); pushOutOfWalls(p);
  if (!wasFree || !bodyBlocked(p)) return;
  // blocked: slide along the edge, one direction at a time, else stay put
  P1.copy(p);
  p.set(P1.x, P0.y, P0.z); if (!bodyBlocked(p)) return;
  p.set(P0.x, P0.y, P1.z); if (!bodyBlocked(p)) return;
  p.copy(P0);
}

const keys = new Set();
const stick = { id: null, x: 0, y: 0, ox: 0, oy: 0 };
const F = new THREE.Vector3(), R = new THREE.Vector3(), M = new THREE.Vector3();

function update(dt) {
  let f = 0, s = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1;
  f -= stick.y; s += stick.x;
  const len = Math.hypot(f, s);
  if (len > 1) { f /= len; s /= len; }
  const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? CFG.runSpeed : CFG.walkSpeed;
  F.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  R.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  M.set(0, 0, 0).addScaledVector(F, f * speed * dt).addScaledVector(R, s * speed * dt);

  if (f || s) { // standing still: nothing to push out of
    const steps = Math.max(1, Math.ceil(M.length() / (CFG.radius * 0.5)));
    M.divideScalar(steps);
    for (let i = 0; i < steps; i++) moveStep(player.pos, M);
  }

  const g = groundAt(player.pos, CFG.stepHeight);
  if (g !== null) {
    if (g >= player.pos.y - 0.002) { player.pos.y = g; player.vy = 0; }
    else {
      player.vy -= 20 * CFG.unit * dt;
      player.pos.y = Math.max(g, player.pos.y + player.vy * dt);
      if (player.pos.y === g) player.vy = 0;
    }
  }
  // smooth the eye so steps don't jolt
  const target = player.pos.y + CFG.eyeHeight;
  player.eyeY += (target - player.eyeY) * Math.min(1, dt * 14);
  placeCamera();
}

function placeCamera() {
  camera.position.set(player.pos.x, player.eyeY, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
  camera.updateMatrixWorld();
}

function look(dx, dy, k) {
  player.yaw -= dx * k;
  player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch - dy * k));
}

// ---------- picking & hover ----------
const pickRay = new THREE.Raycaster();
const NDC = new THREE.Vector2();
let hover = null, armed = null;

function pickAt(x, y) {
  NDC.set(x, y);
  pickRay.setFromCamera(NDC, camera);
  pickRay.far = CFG.reach;
  const hits = pickRay.intersectObjects(pickables, false);
  if (!hits.length) return null;
  // small things lying on a link (a pin on a record) don't block it
  const near = hits[0].distance + 0.1 * CFG.unit;
  for (const h of hits) { if (h.distance > near) break; if (h.object.userData.link) return h.object.userData.link; }
  return null;
}
const toNDC = e => [(e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1];

function glow(info, amt) {
  for (const m of info.mats) {
    m.emissive.copy(m.userData.e0);
    if (amt > 0) { m.emissive.lerp(GLOW, amt); m.emissiveIntensity = Math.max(1, m.userData.i0); }
    else m.emissiveIntensity = m.userData.i0;
  }
}

let hoverHow = '';
function setHover(info, how = '') {
  if (info === hover && how === hoverHow) return;
  hoverHow = how;
  if (hover) glow(hover, 0);
  hover = info;
  ui.cross.classList.toggle('on', !!info);
  ui.tip.classList.toggle('on', !!(info && info.label));
  if (info) {
    ui.tipB.textContent = info.label;
    const action = !touchUI ? 'click to open' : how === 'center' ? 'tap to open' : 'tap again to open';
    ui.tipS.textContent = !info.url ? info.sub : info.sub ? `${info.sub} · ${action}` : action;
    ui.tipS.style.display = ui.tipS.textContent ? '' : 'none';
  }
  renderer.domElement.style.cursor = info && lookMode === 'drag' ? 'pointer' : '';
}

function openLink(info) {
  if (!info || !info.url) return;
  ui.go.href = info.url;
  ui.go.click();
}

// ---------- modes & input ----------
let playing = false;
let lookMode = 'lock'; // 'lock' (pointer lock), 'drag' (mouse drag fallback), 'touch'
let mouseNDC = null;
const canvas = () => renderer.domElement;

async function start() {
  playing = true;
  document.body.classList.add('playing');
  ui.menu.classList.add('gone');
  ui.hud.hidden = false;
  if (touchUI) { lookMode = 'touch'; return; }
  try {
    await canvas().requestPointerLock();
    lookMode = 'lock';
  } catch (e) {
    lookMode = 'drag'; // e.g. inside an iframe that blocks pointer lock
    canvas().focus();
  }
}

function pause() {
  playing = false;
  document.body.classList.remove('playing');
  keys.clear();
  stick.x = stick.y = 0; stick.id = null;
  setHover(null); armed = null;
  redraw = true; // draw the room once more without the hover glow
  setEnter('Continue.');
  showLinks(false);
  ui.menu.classList.remove('gone');
  ui.hud.hidden = true;
  // keep the focus there (Enter resumes), but don't paint it as highlighted until the person tabs
  ui.enter.classList.add('quiet');
  ui.enter.focus({ focusVisible: false });
}
// (the pointer comes back where it was, on the button, and phones keep a tap's hover: so also wait for a real mouse move)
addEventListener('keydown', e => { if (e.key === 'Tab') ui.enter.classList.remove('quiet'); });
let quietAt = null;
addEventListener('mousemove', e => {
  if (document.pointerLockElement || !ui.enter.classList.contains('quiet')) { quietAt = null; return; }
  if (quietAt && (e.clientX !== quietAt[0] || e.clientY !== quietAt[1])) ui.enter.classList.remove('quiet');
  quietAt = [e.clientX, e.clientY];
});
ui.enter.addEventListener('blur', () => ui.enter.classList.remove('quiet'));

ui.enter.addEventListener('click', start);
// a click anywhere on the landing (not on a link or button, not in the links view) enters too, once the room is loaded
ui.menu.addEventListener('click', e => {
  if (playing || ui.enter.disabled || ui.start.hidden) return;
  if (e.target.closest('a, button, #plain')) return;
  start();
});
ui.pause.addEventListener('click', pause);

document.addEventListener('pointerlockerror', () => {
  if (playing && lookMode === 'lock') { lookMode = 'drag'; canvas().focus(); }
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas()) lookMode = 'lock';
  else if (playing && lookMode === 'lock') pause();
});

addEventListener('keydown', e => {
  // Esc on the links view goes back to the start screen
  if (e.code === 'Escape' && !ui.plain.hidden && !ui.back.hidden) { showLinks(false); return; }
  if (!playing) return;
  if (e.code === 'Escape' && lookMode !== 'lock') { pause(); return; }
  keys.add(e.code);
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

document.addEventListener('mousemove', e => {
  if (playing && lookMode === 'lock') look(e.movementX, e.movementY, CFG.lookSpeed);
});

let drag = null;
function onDown(e) {
  if (e.pointerType === 'touch' && !touchUI) { setTouchUI(true); if (playing) lookMode = 'touch'; }
  if (!playing) return;
  if (lookMode === 'lock') { if (e.button === 0) openLink(hover); return; }
  if (lookMode === 'touch' && e.clientX < innerWidth * 0.4 && stick.id === null) {
    stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY;
    ui.stick.style.left = (e.clientX - 48) + 'px';
    ui.stick.style.top = (e.clientY - 48) + 'px';
    ui.stick.style.bottom = 'auto';
    return;
  }
  if (lookMode === 'drag' && e.pointerType === 'mouse' && window.top === window) {
    try { canvas().requestPointerLock()?.catch?.(() => {}); } catch (err) { /* stays on drag-look */ }
  }
  if (drag) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() };
  canvas().setPointerCapture?.(e.pointerId);
}
function onMove(e) {
  if (!playing) return;
  if (e.pointerId === stick.id) {
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
    const d = Math.hypot(dx, dy), max = 40;
    if (d > max) { dx *= max / d; dy *= max / d; }
    stick.x = dx / max; stick.y = dy / max;
    if (d > 6) armed = null; // walking clears a tapped selection
    ui.knob.style.transform = `translate(${dx}px,${dy}px)`;
    return;
  }
  if (lookMode === 'drag') mouseNDC = toNDC(e);
  if (drag && e.pointerId === drag.id) {
    look(e.clientX - drag.x, e.clientY - drag.y, lookMode === 'touch' ? CFG.touchLook : CFG.lookSpeed * 1.6);
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 8) armed = null; // looking around clears it too
    drag.x = e.clientX; drag.y = e.clientY;
  }
}
function onUp(e) {
  if (e.pointerId === stick.id) {
    stick.id = null; stick.x = stick.y = 0;
    ui.knob.style.transform = '';
    ui.stick.style.left = ui.stick.style.top = ui.stick.style.bottom = '';
    return;
  }
  if (!drag || e.pointerId !== drag.id) return;
  const tap = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 8 && performance.now() - drag.t < 400;
  drag = null;
  if (!tap || !playing) return;
  const info = pickAt(...toNDC(e));
  if (lookMode === 'touch') {
    // one tap opens what's already in focus (centre of the screen) or already selected;
    // anything else gets selected first, like before
    if (info && (info === armed || (info === hover && hoverHow === 'center'))) { openLink(info); armed = null; setHover(null); }
    else { armed = info; setHover(info, 'tap'); }
  } else openLink(info);
}

// ---------- loop ----------
const timer = new THREE.Timer();
timer.connect?.(document);
// ---------- quality levels ----------
// 2 = full (soft lamp shadows), 1 = light (hard, cheap shadows), 0 = no shadows.
// Built-in graphics (Intel, phones…) start on 1; anything that still struggles steps down on its own.
// For testing: add ?quality=0, 1 or 2 to the address.
const weakGPU = touchUI ||
  (/intel|iris|uhd|hd graphics|mali|adreno|powervr|apple gpu|swiftshader|llvmpipe|basic render|radeon\(tm\) graphics|vega \d+ graphics/i.test(gpuName)
   && !/rtx|gtx|quadro|radeon rx|arc a\d/i.test(gpuName));
const forced = new URLSearchParams(location.search).get('quality');
let quality = forced !== null ? Math.max(0, Math.min(2, +forced || 0)) : weakGPU ? 1 : 2;
function applyQuality() {
  const on = CFG.shadows && quality > 0;
  renderer.shadowMap.enabled = on;
  renderer.shadowMap.type = quality >= 2 ? THREE.PCFShadowMap : THREE.BasicShadowMap;
  scene.traverse(o => {
    if (o.isLight && o.shadow) {
      o.shadow.map?.dispose(); o.shadow.map = null;
      o.shadow.mapSize.set(quality >= 2 ? 1024 : 512, quality >= 2 ? 1024 : 512);
    }
    if (o.isMesh) for (const m of [].concat(o.material)) m.needsUpdate = true;
  });
  renderer.shadowMap.needsUpdate = true;
  console.info(`[room] graphics: ${gpuName || 'unknown'} → quality ${quality}`);
}

// keep the frame rate up: drop the resolution quickly when a device struggles, raise it slowly when there's room
// (with a retro look the canvas stays at the screen's resolution and the room's pixels get bigger instead: see lookStep)
const maxRatio = LOOK ? Math.min(devicePixelRatio, 3) : Math.min(devicePixelRatio, touchUI ? 1.5 : weakGPU ? 1 : 2); // built-in graphics never render above 1x
const minRatio = 0.4;  // lowest: 40% of normal resolution, a bit soft but smooth
let ratio = maxRatio, fpsFrames = 0, fpsTime = 0, goodChecks = 0, badChecks = 0;
function adaptResolution(raw) {
  fpsFrames++; fpsTime += raw;
  if (fpsTime < 0.5) return;            // check twice a second
  const fps = fpsFrames / fpsTime;
  fpsFrames = 0; fpsTime = 0;
  let atLowest;
  if (lookRT) {
    // retro look: bigger room pixels (whole screen pixels, so the grid stays even)
    if (fps < 50) { lookStep(fps < 30 ? 2 : 1); goodChecks = 0; }
    else if (fps > 58 && ++goodChecks >= 4) { lookStep(-1); goodChecks = 0; }
    atLowest = lookK >= lookKMax;
  } else {
    let next = ratio;
    if (fps < 50) { next = Math.max(minRatio, ratio * (fps < 30 ? 0.6 : 0.8)); goodChecks = 0; } // big drop when it's really bad
    else if (fps > 58 && ++goodChecks >= 4) { next = Math.min(maxRatio, ratio * 1.15); goodChecks = 0; } // 2 s of smooth before going back up
    if (Math.abs(next - ratio) > 0.01) { ratio = next; renderer.setPixelRatio(ratio); }
    atLowest = ratio <= 0.6;
  }
  // already at the lowest resolution and still slow for ~2 s: drop a quality level (one short hitch while it switches)
  if (fps < 40 && atLowest && quality > 0) {
    if (++badChecks >= 4) {
      quality--; badChecks = 0; applyQuality();
      if (lookRT) lookStep(-1); else { ratio = Math.min(maxRatio, 0.8); renderer.setPixelRatio(ratio); }
    }
  } else badChecks = 0;
}

let redraw = true; // only used while the menu is up
addEventListener('resize', () => { redraw = true; });
function loop() {
  timer.update();
  const raw = timer.getDelta();
  if (!playing) { if (redraw) { redraw = false; renderFrame(); } return; }
  const dt = Math.min(raw, 0.05);
  adaptResolution(raw);
  update(dt);
  if (lookMode === 'lock') setHover(pickAt(0, 0));
  else if (lookMode === 'touch') armed ? setHover(armed, 'tap') : setHover(pickAt(0, 0), 'center'); // invisible crosshair
  else if (lookMode === 'drag' && mouseNDC && !drag) setHover(pickAt(...mouseNDC));
  if (hover) glow(hover, 0.45 + 0.15 * Math.sin(timer.getElapsed() * 6));
  renderFrame();
}

// ---------- LOOKS: optional retro rendering ----------
// Turned on by window.SITE_LOOK in index.html, or for testing with ?look=dither&pal=6&two&keep=hover (or ?look=ps1).
// Press L to switch it off and on.
const PALETTES = [
  ['#111111', '#7b68f0', '#ffc23d'],   // 0 night: black, violet, lamp yellow
  ['#0e0b1a', '#6a55e0', '#ece6ff'],   // 1 violet mono
  ['#1a0f0a', '#9a4f2a', '#f4d9a6'],   // 2 sepia / tobacco
  ['#0d1410', '#3f6b45', '#c6ff00'],   // 3 handheld green (old lime)
  ['#111111', '#ff4fa3', '#f2f2f2'],   // 4 hot pink
  ['#111111', '#7a7a7a', '#f2f2f2'],   // 5 black, grey, white
  ['#111111', '#111111', '#f2f2f2'],   // 6 pure black & white (1-bit, uses two=1)
  ['#0f2219', '#0f2219', '#2fd3a6'],   // 7 teal CRT phosphor (1-bit, uses two=1)
  ['#0f2219', '#137a5c', '#3fe6bf'],   // 8 teal CRT, 3 tones
  ['#0f2219', '#17503e', '#228f6e', '#2fd3a6'],   // 9 teal CRT, 4 tones (same brightest teal as 7)
  ['#0f2219', '#1b6b52', '#2fd3a6', '#c4f7e6'],   // 10 teal CRT, 4 tones with a pale mint highlight
  ['#10162a', '#1f6f6a', '#2fd3a6', '#f2e3b8'],   // 11 night blue, teal, mint, warm cream
];
let lookRT = null, postScene, postCam, postMat;
// One room pixel = a whole number of real screen pixels (lookK), as close to the wanted size in points as possible.
// So every pixel is exactly the same size: no 2-3-2-3 pattern, no shimmer when turning.
// lookK0 is the normal size; on slow devices lookK grows (bigger pixels, fewer to draw), up to lookKMax.
let lookK = 2, lookK0 = 2, lookKMax = 4;
const lookPt = () => +LP.get('px') || (LOOK === 'ps1' ? 3 : 1.5); // wanted pixel size in points
const BUF = new THREE.Vector2();
function sizeLook() {
  const dpr = renderer.getPixelRatio();
  const k0 = Math.max(1, Math.round(lookPt() * dpr));
  if (k0 !== lookK0) { lookK += k0 - lookK0; lookK0 = k0; }
  lookKMax = Math.max(lookK0 + 1, Math.round(lookK0 * 2));
  lookK = Math.min(lookKMax, Math.max(lookK0, lookK));
  renderer.getDrawingBufferSize(BUF);
  const w = Math.ceil(BUF.x / lookK), h = Math.ceil(BUF.y / lookK);
  // the picture is a touch wider/taller than the screen (rounding up): centre it
  const off = new THREE.Vector2((w * lookK - BUF.x) / 2, (h * lookK - BUF.y) / 2);
  if (lookRT) { lookRT.setSize(w, h); postMat.uniforms.res.value.set(w, h); postMat.uniforms.k.value = lookK; postMat.uniforms.off.value.copy(off); }
  return { w, h, off };
}
function lookStep(d) {
  const k = Math.min(lookKMax, Math.max(lookK0, lookK + d));
  if (k === lookK) return;
  lookK = k; sizeLook();
}
function setupLook() {
  if (!LOOK) return;
  lookK = lookK0 = Math.max(1, Math.round(lookPt() * renderer.getPixelRatio()));
  const { w, h, off } = sizeLook();
  lookRT = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType, depthBuffer: true });
  // the shader writes these straight to the screen, so keep them in screen (sRGB) values, not linear
  const pal = (PALETTES[+LP.get('pal') || 0]).map(c => new THREE.Color(c).convertLinearToSRGB());
  postMat = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: lookRT.texture }, res: { value: new THREE.Vector2(w, h) }, k: { value: lookK }, off: { value: off },
      pc: { value: [0, 1, 2, 3].map(i => pal[Math.min(i, pal.length - 1)]) }, n: { value: pal.length },
      contrast: { value: +LP.get('c') || 1.25 }, two: { value: LP.has('two') ? 1 : 0 } },
    defines: { MODE: LOOK === 'ps1' ? 0 : LOOK === 'pixel' ? 2 : 1 },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform vec2 res; uniform float k; uniform vec2 off; uniform vec3 pc[4]; uniform int n; uniform float contrast; uniform int two;
      varying vec2 vUv;
      float bayer4(vec2 p){ ivec2 i = ivec2(mod(p, 4.)); int k = i.x + i.y * 4;
        float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.); return (m[k] + .5) / 16.; }
      void main(){
        // which room pixel this screen pixel belongs to: exactly k x k screen pixels each
        vec2 px = floor((gl_FragCoord.xy + off) / k);
        vec4 c = texelFetch(tDiffuse, ivec2(clamp(px, vec2(0.), res - 1.)), 0);
        gl_FragColor = c;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        vec3 col = gl_FragColor.rgb;
        float b = bayer4(px);
      #if MODE == 2
        // pixel: the low-res picture in full colour, no dither
        gl_FragColor = vec4(col, 1.);
      #elif MODE == 0
        // PS1: 15-bit colour (32 levels per channel) with the console's ordered dither
        col = floor(col * 31. + b) / 31.;
        gl_FragColor = vec4(col, 1.);
      #else
        float l = dot(col, vec3(.299, .587, .114));
        l = clamp((l - .5) * contrast + .5, 0., 1.);
        vec3 o;
        if (two == 1) { o = l > b ? pc[n - 1] : pc[0]; }    // 1-bit: darkest or brightest
        else {
          float v = l * float(n - 1);     // n colours = n-1 steps, dithered in between
          float base = floor(v);
          int lvl = int(min(base + step(b, v - base), float(n - 1)));
          o = lvl == 0 ? pc[0] : lvl == 1 ? pc[1] : lvl == 2 ? pc[2] : pc[3];
        }
        gl_FragColor = vec4(o, 1.);
      #endif
      }`,
  });
  postMat.toneMapped = true;
  postScene = new THREE.Scene();
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));
  postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  renderer.domElement.style.imageRendering = 'pixelated';
  addEventListener('resize', () => { sizeLook(); redraw = true; });
  // PS1 wobble: snap every vertex to a coarse screen grid
  if (LOOK === 'ps1') {
    const snap = (+LP.get('snap') || 1) * h / 2;
    scene.traverse(o => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        if (m.userData.snapped) continue; m.userData.snapped = true;
        m.onBeforeCompile = sh => {
          sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
            { vec2 g = vec2(${(snap * innerWidth / innerHeight).toFixed(1)}, ${snap.toFixed(1)});
              vec4 p = gl_Position; p.xy = floor(p.xy / p.w * g + .5) / g * p.w; gl_Position = p; }`);
        };
        m.customProgramCacheKey = () => 'ps1snap';
        m.needsUpdate = true;
      }
    });
  }
}
// keep=1: posters, records and screens stay in full colour and full resolution on top of the dithered room
const KEEP = LP.has('keep') ? (LP.get('keep') || 'all') : null; // 'all' = every link in colour, 'hover' = only the one you look at
let keepLists = null;
const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
function buildKeepLists() {
  const links = [], others = [];
  scene.traverse(o => {
    if (!o.isMesh || !o.visible) return;
    let shown = true; o.traverseAncestors(a => { if (!a.visible) shown = false; });
    if (!shown) return;
    (KEEP === 'all' && o.userData.link ? links : others).push(o);
  });
  keepLists = { others, mats: others.map(o => o.material) };
}
let lookOn = true;
addEventListener('keydown', e => { if (e.code === 'KeyL' && lookRT) { lookOn = !lookOn; redraw = true; renderer.domElement.style.imageRendering = lookOn ? 'pixelated' : ''; } });
function renderFrame() {
  if (!lookRT || !lookOn) { renderer.render(scene, camera); return; }
  renderer.setRenderTarget(lookRT); renderer.render(scene, camera);
  renderer.setRenderTarget(null); renderer.render(postScene, postCam);
  if (!KEEP) return;
  if (KEEP === 'hover' && !hover) return;                 // nothing in focus: the whole room stays dithered
  if (!keepLists) buildKeepLists();
  const { others, mats } = keepLists;
  for (const o of others) if (!(KEEP === 'hover' && o.userData.link === hover)) o.material = depthOnly; // the rest only blocks the view
  const bg = scene.background; scene.background = null;  // a colour background would wipe the dithered room
  renderer.autoClear = false; renderer.clearDepth();
  renderer.render(scene, camera);                         // links draw normally, in full colour
  renderer.autoClear = true; scene.background = bg;
  others.forEach((o, i) => { o.material = mats[i]; });
}

// ---------- warm-up: avoid hitches the first time things come into view ----------
async function warmUp() {
  setEnter('Preparing.');
  // upload every texture to the graphics card now, not on first sight
  const seen = new Set();
  scene.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material))
      for (const v of Object.values(m))
        if (v && v.isTexture && !seen.has(v)) { seen.add(v); renderer.initTexture(v); }
  });
  // build every shader now (lights, shadows, hover glow)
  try { await renderer.compileAsync(scene, camera); } catch (e) { renderer.compile(scene, camera); }
  // draw once; this also draws the lamp shadows
  renderer.render(scene, camera);
}

// ---------- diagnostics: add ?debug=1 to the address ----------
const DEBUG = new URLSearchParams(location.search).has('debug');
const dbgLog = [];
if (DEBUG) {
  for (const k of ['error', 'warn']) { const f = console[k].bind(console); console[k] = (...a) => { dbgLog.push(k + ': ' + a.join(' ').slice(0, 160)); f(...a); }; }
  addEventListener('error', e => dbgLog.push('error: ' + e.message));
}
function debugPanel() {
  if (!DEBUG) return;
  const gl = renderer.getContext();
  const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:99;background:rgba(0,0,0,.85);color:#fff;font:12px/1.4 monospace;padding:8px;max-height:60vh;overflow:auto';
  const info = document.createElement('pre'); info.style.cssText = 'margin:0;white-space:pre-wrap';
  const btns = document.createElement('div'); btns.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:6px';
  box.append(info, btns); document.body.append(box);
  const lights = []; scene.traverse(o => { if (o.isLight) lights.push(o); });
  const base = new Map(lights.map(l => [l, l.intensity]));
  let plain = null;
  const B = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.style.cssText = 'font:13px sans-serif;padding:8px 10px'; b.onclick = () => { fn(); redraw = true; render(); }; btns.append(b); };
  B('lamps x4', () => lights.forEach(l => { if (l.isPointLight) l.intensity *= 4; }));
  B('ambient x4', () => lights.forEach(l => { if (l.isHemisphereLight) l.intensity *= 4; }));
  B('lights reset', () => lights.forEach(l => { l.intensity = base.get(l); }));
  B('reflections x10', () => { scene.environmentIntensity *= 10; });
  B('exposure +', () => { renderer.toneMappingExposure *= 1.5; });
  B('plain grey materials', () => { scene.overrideMaterial = plain ? null : new THREE.MeshStandardMaterial({ color: 0xbbbbbb }); plain = !plain; });
  B('no tone mapping', () => { renderer.toneMapping = renderer.toneMapping ? THREE.NoToneMapping : THREE.NeutralToneMapping; scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); }); });
  B('hide', () => box.remove());
  function render() {
    info.textContent = [
      'gpu: ' + gpuName, 'quality: ' + quality + '  pixel ratio: ' + ratio.toFixed(2) + (lookRT ? '  room pixel: ' + lookK + ' screen px' : '') + '  shadows: ' + renderer.shadowMap.enabled,
      'highp float: ' + (hp && hp.precision) + '  tex units: ' + gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) + '  frag uniforms: ' + gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      'programs: ' + renderer.info.programs.length + '  calls: ' + renderer.info.render.calls,
      'exposure: ' + renderer.toneMappingExposure.toFixed(2) + '  tone: ' + renderer.toneMapping + '  env: ' + scene.environmentIntensity.toFixed(2),
      ...lights.map(l => `${l.type} ${l.name || ''} ${l.intensity.toFixed(1)}`),
      ...dbgLog.slice(-8),
    ].join('\n');
  }
  render(); setInterval(render, 1000);
}

// ---------- boot ----------
async function boot() {
  try {
    const r = await fetch(CFG.links);
    const j = await r.json();
    links = j.links || {};
    if (j.title) document.title = j.title;
    for (const [name, v] of Object.entries(j.objects || {})) {
      const d = objectLinks[THREE.PropertyBinding.sanitizeNodeName(name)] = { ...v };
      for (const extra of [].concat(v.also || [])) objectLinks[THREE.PropertyBinding.sanitizeNodeName(extra)] = d; // more objects that are part of the same link
    }
  } catch (e) { console.warn('[room] could not read links.json', e); }
  buildPlainList();
  if (!renderer) return;

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  try {
    const gltf = window.ROOM_DATA // preview builds embed the model instead of fetching room.glb
      ? await loader.parseAsync(Uint8Array.from(atob(window.ROOM_DATA), c => c.charCodeAt(0)).buffer, '')
      : await loader.loadAsync(touchUI ? CFG.modelMobile : CFG.model, ev => {
          // GitHub sends the file compressed, so "total" can be smaller than what arrives: cap at 99%
          setEnter(ev.total
            ? `Loading ${Math.min(99, Math.round((ev.loaded / ev.total) * 100))}%.`
            : `Loading ${(ev.loaded / 1048576).toFixed(1)} MB.`);
        });
    setupRoom(gltf.scene);
    applyQuality();
    renderer.setPixelRatio(ratio);
    setupLook();
    await warmUp();
  } catch (e) {
    console.error(e);
    fail('The room didn’t load, but here are all the links.');
    return;
  }
  ui.enter.disabled = false;
  setEnter('Enter.');
  ui.menu.classList.add('ready');
  debugPanel();
  const c = canvas();
  c.addEventListener('pointerdown', onDown);
  c.addEventListener('pointermove', onMove);
  c.addEventListener('pointerup', onUp);
  c.addEventListener('pointercancel', onUp);
  renderer.setAnimationLoop(loop);
  requestAnimationFrame(() => requestAnimationFrame(() => $('loadingbg')?.classList.add('gone'))); // real room is on screen: fade the still away
}
boot();

// small hook for testing in the browser console
window.__room = { player, CFG, links: linkList, keys, pickAt, update, start };
