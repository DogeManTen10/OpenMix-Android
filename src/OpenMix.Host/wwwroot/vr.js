// OpenMix VR — Focused PCVR Suite (Freestyle 3D Club DJ Booth + True 6DOF DropBeat Saber)
// Runs directly on OpenMix PC via WebXR (SteamVR / PSVR2 PC Adapter) with 100% live OpenMix audio,
// real 5-stem VU meters, 440 real cards, 1:1 6DOF PSVR2 hands/sabers, and controller haptics!
import * as THREE from '/vendor/three.module.min.js';

const SLOT_COLORS = [0xFFF100, 0xEB0C6D, 0x00E5FF, 0x2997FF, 0x50B048];
const SLOT_HEX = ['#FFF100', '#EB0C6D', '#00E5FF', '#2997FF', '#50B048'];
const TYPE_HEX = { Lead: '#FFF100', Loop: '#EB0C6D', Beat: '#00BFF3', Bass: '#50B048', Wild: '#FFFFFF', Fx: '#B8B8C8' };
const SLOT_ACCEPTS = [['Lead', 'Loop', 'Wild'], ['Loop', 'Wild'], ['Loop', 'Beat', 'Wild'], ['Beat', 'Wild'], ['Beat', 'Bass', 'Wild']];
const TYPE_DEFAULT_PAD = { Lead: 0, Loop: 1, Beat: 3, Bass: 4, Wild: 2, Fx: 2 };

// Camelot Wheel for VR Smart Harmonic Mix
const CAM_MAJ = { C:8, Cs:3, Db:3, D:10, Ds:5, Eb:5, E:12, F:7, Fs:2, Gb:2, G:9, Gs:4, Ab:4, A:11, As:6, Bb:6, B:1 };
const CAM_MIN = { A:8, As:3, Bb:3, B:10, C:5, Cs:12, Db:12, D:7, Ds:2, Eb:2, E:9, F:4, Fs:11, Gb:11, G:6, Gs:1, Ab:1 };
function camPos(k, isMin) {
  if (!k || k === 'None') return null;
  const n = (isMin ? CAM_MIN : CAM_MAJ)[k];
  return n ? { n, l: isMin ? 'A' : 'B' } : null;
}

// ---- App State ----
let vrMode = 'freestyle'; // 'freestyle' | 'saber'
let state = null;
let cards = [];
let smartOnly = false;
let cratePage = 0;
let vuLevels = [0, 0, 0, 0, 0];
let smoothVu = [0, 0, 0, 0, 0];
let beatNow = 0;
let xrSession = null;

// ---- Renderer, Scene, Camera (create WebGL2 with xrCompatible:true from frame 0 to prevent Chrome SteamVR hang!) ----
const canvasEl = document.createElement('canvas');
const glCtx = canvasEl.getContext('webgl2', { xrCompatible: true, antialias: true, alpha: false, powerPreference: 'high-performance' })
           || canvasEl.getContext('webgl', { xrCompatible: true, antialias: true, alpha: false, powerPreference: 'high-performance' });
const renderer = new THREE.WebGLRenderer({ canvas: canvasEl, context: glCtx || undefined, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04050c);
scene.fog = new THREE.FogExp2(0x04050c, 0.042);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 80);
camera.position.set(0, 1.56, 0.35);

// Lighting
scene.add(new THREE.HemisphereLight(0x88b8ff, 0x160922, 0.95));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.25);
keyLight.position.set(2, 6, 3);
scene.add(keyLight);
const clubLightL = new THREE.PointLight(0xFF1744, 3.2, 16);
clubLightL.position.set(-2.6, 3.2, -2.5);
scene.add(clubLightL);
const clubLightR = new THREE.PointLight(0x00D4FF, 3.2, 16);
clubLightR.position.set(2.6, 3.2, -2.5);
scene.add(clubLightR);

// ---- Texture Cache ----
const texLoader = new THREE.TextureLoader();
const artTexCache = new Map();
function getArtTex(imageName) {
  if (!imageName) return null;
  if (artTexCache.has(imageName)) return artTexCache.get(imageName);
  const t = texLoader.load('/art/' + encodeURIComponent(imageName));
  t.colorSpace = THREE.SRGBColorSpace;
  artTexCache.set(imageName, t);
  return t;
}

function makeLabelTex(text, sub, bg, border, accent = '#FFFFFF') {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = bg || '#0b0e1c';
  g.fillRect(0, 0, 512, 160);
  g.strokeStyle = border || '#00D4FF';
  g.lineWidth = 10;
  g.strokeRect(5, 5, 502, 150);
  g.fillStyle = accent;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 42px system-ui, sans-serif';
  g.fillText(text, 256, sub ? 66 : 82);
  if (sub) {
    g.fillStyle = '#aeb9d8';
    g.font = '700 24px system-ui, sans-serif';
    g.fillText(sub, 256, 118);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// =========================================================================
// SHARED FLOOR GRID & CLUB ATMOSPHERE
// =========================================================================
const floorGeo = new THREE.PlaneGeometry(40, 40);
const floorMat = new THREE.MeshStandardMaterial({ color: 0x070914, roughness: 0.42, metalness: 0.55 });
const floorMesh = new THREE.Mesh(floorGeo, floorMat);
floorMesh.rotation.x = -Math.PI / 2;
scene.add(floorMesh);

const gridHelper = new THREE.GridHelper(36, 36, 0x00D4FF, 0x181f38);
gridHelper.position.y = 0.004;
scene.add(gridHelper);

// =========================================================================
// MODE 1: FREESTYLE 3D CLUB DJ BOOTH
// =========================================================================
const freestyleGroup = new THREE.Group();
scene.add(freestyleGroup);

// Elevated DJ Booth Console Table
const deskBase = new THREE.Mesh(
  new THREE.BoxGeometry(1.75, 0.90, 0.58),
  new THREE.MeshStandardMaterial({ color: 0x0d1020, roughness: 0.3, metalness: 0.72 })
);
deskBase.position.set(0, 0.45, -0.58);
freestyleGroup.add(deskBase);

const deskTrim = new THREE.Mesh(
  new THREE.BoxGeometry(1.78, 0.03, 0.61),
  new THREE.MeshBasicMaterial({ color: 0x00D4FF })
);
deskTrim.position.set(0, 0.905, -0.58);
freestyleGroup.add(deskTrim);

// 5 Glowing DropMix Slots on the DJ Deck (snap cards 100% FLAT!)
const slotMeshes = [];
const slotArtMeshes = [];
const slotGlowRings = [];
const slotPos = [];
for (let i = 0; i < 5; i++) {
  const x = (i - 2) * 0.27;
  const y = 0.925;
  const z = -0.56;
  slotPos.push(new THREE.Vector3(x, y, z));

  const ring = new THREE.Mesh(
    new THREE.BoxGeometry(0.235, 0.016, 0.235),
    new THREE.MeshStandardMaterial({
      color: SLOT_COLORS[i],
      emissive: SLOT_COLORS[i],
      emissiveIntensity: 0.75,
      roughness: 0.25,
    })
  );
  ring.position.set(x, y, z);
  freestyleGroup.add(ring);
  slotGlowRings.push(ring);

  const well = new THREE.Mesh(
    new THREE.BoxGeometry(0.21, 0.018, 0.21),
    new THREE.MeshStandardMaterial({ color: 0x060812, roughness: 0.4, metalness: 0.4 })
  );
  well.position.set(x, y + 0.002, z);
  freestyleGroup.add(well);
  slotMeshes.push(well);

  // Flat card art plane resting cleanly on top of the slot (zero clipping / zero tilt!)
  const artCard = new THREE.Mesh(
    new THREE.BoxGeometry(0.205, 0.012, 0.205),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.1 })
  );
  artCard.position.set(x, y + 0.016, z);
  artCard.visible = false;
  freestyleGroup.add(artCard);
  slotArtMeshes.push(artCard);
}

// Physical Giant Glowing DropMix Button on the right edge of the DJ Deck!
const dmBtnGroup = new THREE.Group();
dmBtnGroup.position.set(0.78, 0.935, -0.54);
const dmBtnPad = new THREE.Mesh(
  new THREE.CylinderGeometry(0.085, 0.095, 0.04, 32),
  new THREE.MeshStandardMaterial({ color: 0xFF1744, emissive: 0xFF1744, emissiveIntensity: 0.9, roughness: 0.2 })
);
dmBtnGroup.add(dmBtnPad);
const dmRing = new THREE.Mesh(
  new THREE.TorusGeometry(0.098, 0.01, 12, 36),
  new THREE.MeshBasicMaterial({ color: 0x00E5FF })
);
dmRing.rotation.x = Math.PI / 2;
dmRing.position.y = -0.012;
dmBtnGroup.add(dmRing);
freestyleGroup.add(dmBtnGroup);

// 5 Giant Audio-Reactive Concert VU Monoliths behind the booth!
const vuTowers = [];
for (let i = 0; i < 5; i++) {
  const tower = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 1.0, 0.35),
    new THREE.MeshStandardMaterial({
      color: SLOT_COLORS[i],
      emissive: SLOT_COLORS[i],
      emissiveIntensity: 0.9,
      roughness: 0.2,
    })
  );
  tower.position.set((i - 2) * 1.05, 0.5, -5.2);
  freestyleGroup.add(tower);
  vuTowers.push(tower);
}

// Sweeping Concert Laser Beams
const lasers = [];
for (let i = 0; i < 6; i++) {
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.08, 12, 8, 1, true),
    new THREE.MeshBasicMaterial({
      color: SLOT_COLORS[i % 5],
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  beam.position.set((i - 2.5) * 1.4, 4.6, -4.6);
  freestyleGroup.add(beam);
  lasers.push(beam);
}

// Animated Never-Ending Neon Club Crowd (InstancedMesh = 90/120 fps silky smooth!)
const CROWD_COUNT = 220;
const crowdGeo = new THREE.CapsuleGeometry(0.18, 0.65, 4, 8);
const crowdMat = new THREE.MeshStandardMaterial({ color: 0x161b34, emissive: 0x080c1c, roughness: 0.65 });
const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, CROWD_COUNT);
const crowdMeta = [];
const dummy = new THREE.Object3D();
for (let i = 0; i < CROWD_COUNT; i++) {
  const row = Math.floor(i / 22);
  const col = (i % 22) - 10.5;
  const x = col * 0.72 + (Math.random() - 0.5) * 0.35;
  const z = -2.4 - row * 0.85 - Math.random() * 0.35;
  const h = 0.82 + Math.random() * 0.28;
  const ph = Math.random() * Math.PI * 2;
  crowdMeta.push({ x, z, h, ph });
  dummy.position.set(x, 0.5 * h, z);
  dummy.scale.set(1, h, 1);
  dummy.updateMatrix();
  crowdMesh.setMatrixAt(i, dummy.matrix);
}
freestyleGroup.add(crowdMesh);

// Curved Floating 3D Card Crate (8 visible cards at a time, grab & drop onto the 5 slots!)
const crateGroup = new THREE.Group();
crateGroup.position.set(0, 1.48, -0.92);
freestyleGroup.add(crateGroup);

const crateSlots = []; // { mesh, card, basePos, baseRot }
for (let i = 0; i < 8; i++) {
  const row = Math.floor(i / 4); // 0 top, 1 bottom
  const col = i % 4;
  const angle = (col - 1.5) * 0.22;
  const rx = Math.sin(angle) * 1.05;
  const rz = (1 - Math.cos(angle)) * 0.6;
  const ry = row === 0 ? 0.16 : -0.13;

  const cardGeo = new THREE.BoxGeometry(0.22, 0.22, 0.014);
  const cardMat = new THREE.MeshStandardMaterial({ color: 0x22263c, roughness: 0.28, metalness: 0.15 });
  const m = new THREE.Mesh(cardGeo, cardMat);
  m.position.set(rx, ry, rz);
  m.rotation.y = -angle;
  crateGroup.add(m);

  // Glowing colored border frame
  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(0.236, 0.236, 0.010),
    new THREE.MeshBasicMaterial({ color: 0x00D4FF })
  );
  rim.position.z = -0.004;
  m.add(rim);

  crateSlots.push({ mesh: m, rim, card: null, basePos: m.position.clone(), baseRot: m.rotation.clone() });
}

// Floating 3D Interactive Buttons (touch with hand or trigger!)
const vrButtons = []; // { mesh, onClick, worldPos, radius, mode }
function addVrButton(parent, label, sub, x, y, z, w, h, border, accent, mode, onClick) {
  const tex = makeLabelTex(label, sub, '#0b0e1c', border, accent);
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, 0.025),
    new THREE.MeshBasicMaterial({ map: tex })
  );
  m.position.set(x, y, z);
  parent.add(m);
  const btn = { mesh: m, onClick, radius: Math.max(w, h) * 0.62, mode, cool: 0 };
  vrButtons.push(btn);
  return btn;
}

addVrButton(freestyleGroup, '◀ PREV', '', -0.62, 1.15, -0.82, 0.24, 0.09, '#00D4FF', '#fff', 'freestyle', () => {
  cratePage = Math.max(0, cratePage - 1);
  refreshCrateMeshes();
});
addVrButton(freestyleGroup, 'NEXT ▶', '', -0.34, 1.15, -0.85, 0.24, 0.09, '#00D4FF', '#fff', 'freestyle', () => {
  cratePage++;
  refreshCrateMeshes();
});
const smartBtn = addVrButton(freestyleGroup, '✨ SMART', 'HARMONIC', -0.02, 1.15, -0.86, 0.28, 0.09, '#39FF9E', '#39FF9E', 'freestyle', () => {
  smartOnly = !smartOnly;
  cratePage = 0;
  smartBtn.mesh.material.map = makeLabelTex(smartOnly ? '✨ SMART ON' : '✨ SMART', 'HARMONIC', smartOnly ? '#0c291e' : '#0b0e1c', '#39FF9E', '#39FF9E');
  smartBtn.mesh.material.needsUpdate = true;
  refreshCrateMeshes();
});
addVrButton(freestyleGroup, '🎲 MIX', '5-CARD', 0.30, 1.15, -0.85, 0.24, 0.09, '#FFF100', '#FFF100', 'freestyle', () => dropSmartMix());
addVrButton(freestyleGroup, 'CLEAR', 'BOARD', 0.58, 1.15, -0.82, 0.24, 0.09, '#FF1744', '#FF6B88', 'freestyle', () => clearBoard());
addVrButton(freestyleGroup, '⚔️ DROPBEAT', 'BEAT SABER VR', 0.88, 1.44, -0.72, 0.38, 0.14, '#FF1744', '#FF5277', 'freestyle', () => setVrMode('saber'));

// =========================================================================
// MODE 2: TRUE 6DOF DROPBEAT SABER ARENA
// =========================================================================
const saberGroup = new THREE.Group();
saberGroup.visible = false;
scene.add(saberGroup);

// Neon Perspective Tunnel Arches
const tunnelArches = [];
for (let i = 0; i < 10; i++) {
  const col = i % 2 === 0 ? 0xFF1744 : 0x00D4FF;
  const arch = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(3.4, 2.7, 0.08)),
    new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.55 })
  );
  arch.position.set(0, 1.38, -2.0 - i * 2.2);
  saberGroup.add(arch);
  tunnelArches.push(arch);
}

// Runway Floor Track
const runway = new THREE.Mesh(
  new THREE.BoxGeometry(2.1, 0.02, 24),
  new THREE.MeshStandardMaterial({ color: 0x090c1a, roughness: 0.25, metalness: 0.8 })
);
runway.position.set(0, 0.01, -11);
saberGroup.add(runway);
for (const sx of [-1.06, 1.06]) {
  const rail = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.05, 24),
    new THREE.MeshBasicMaterial({ color: sx < 0 ? 0xFF1744 : 0x00D4FF })
  );
  rail.position.set(sx, 0.03, -11);
  saberGroup.add(rail);
}

// Floating 3D Scoreboard above the Beat Saber Tunnel
const sbCanvas = document.createElement('canvas');
sbCanvas.width = 768; sbCanvas.height = 192;
const sbCtx = sbCanvas.getContext('2d');
const sbTex = new THREE.CanvasTexture(sbCanvas);
sbTex.colorSpace = THREE.SRGBColorSpace;
const sbMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(2.1, 0.52),
  new THREE.MeshBasicMaterial({ map: sbTex, transparent: true })
);
sbMesh.position.set(0, 2.38, -3.4);
saberGroup.add(sbMesh);

// In-Arena Touchable Mode/Mix Buttons on the side so you never need to leave VR
addVrButton(saberGroup, '🎧 FREESTYLE', 'DJ BOOTH', -1.12, 1.38, -0.78, 0.36, 0.13, '#00D4FF', '#00D4FF', 'saber', () => setVrMode('freestyle'));
addVrButton(saberGroup, '🎲 NEW MIX', 'CHANGE SONG', 1.12, 1.38, -0.78, 0.36, 0.13, '#39FF9E', '#39FF9E', 'saber', () => dropSmartMix());

// Directional Arrow Canvas Textures for 3D Beat Saber Cubes (0=UP, 1=DOWN, 2=LEFT, 3=RIGHT, 4=ANY)
const DIR_VEC3 = [
  new THREE.Vector3(0, 1, 0),   // UP
  new THREE.Vector3(0, -1, 0),  // DOWN
  new THREE.Vector3(-1, 0, 0),  // LEFT
  new THREE.Vector3(1, 0, 0),   // RIGHT
  new THREE.Vector3(0, 0, 0),   // ANY
];
function makeBlockFaceTex(hex, dir) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = hex;
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 14;
  g.strokeRect(10, 10, 236, 236);
  g.fillStyle = '#ffffff';
  g.translate(128, 128);
  if (dir === 4) {
    g.beginPath(); g.arc(0, 0, 38, 0, Math.PI * 2); g.fill();
  } else {
    const rot = dir === 0 ? 0 : dir === 1 ? Math.PI : dir === 2 ? -Math.PI / 2 : Math.PI / 2;
    g.rotate(rot);
    g.beginPath();
    g.moveTo(0, -76);
    g.lineTo(66, 36);
    g.lineTo(0, 8);
    g.lineTo(-66, 36);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const blockMats = { left: [], right: [] };
for (let d = 0; d < 5; d++) {
  const redSide = new THREE.MeshStandardMaterial({ color: 0xFF1744, emissive: 0x990824, roughness: 0.22, metalness: 0.25 });
  const redFront = new THREE.MeshStandardMaterial({ map: makeBlockFaceTex('#FF1744', d), emissive: 0x550414, roughness: 0.2 });
  blockMats.left.push([redSide, redSide, redSide, redSide, redFront, redSide]);

  const bluSide = new THREE.MeshStandardMaterial({ color: 0x00D4FF, emissive: 0x005e82, roughness: 0.22, metalness: 0.25 });
  const bluFront = new THREE.MeshStandardMaterial({ map: makeBlockFaceTex('#00D4FF', d), emissive: 0x003a52, roughness: 0.2 });
  blockMats.right.push([bluSide, bluSide, bluSide, bluSide, bluFront, bluSide]);
}

const BS_COLS = [-0.54, -0.18, 0.18, 0.54];
const BS_ROWS = [0.95, 1.28, 1.60];
const bsBlocks = [];
const bsHalves = [];
const bsSparks = [];
const bsPopups = [];
let bsScore = 0, bsCombo = 0, bsCuts = 0, bsBad = 0, bsMiss = 0, bsBeatAcc = 0, bsStep = 0;
const prevVu = [0, 0, 0, 0, 0];

function redrawScoreboard() {
  const g = sbCtx;
  g.clearRect(0, 0, 768, 192);
  g.fillStyle = 'rgba(8,10,20,0.84)';
  g.fillRect(0, 0, 768, 192);
  g.strokeStyle = '#00D4FF';
  g.lineWidth = 6;
  g.strokeRect(4, 4, 760, 184);
  const tot = bsCuts + bsBad + bsMiss;
  const acc = tot ? Math.round((bsCuts / tot) * 100) : 100;
  const mult = Math.min(8, 1 + Math.floor(bsCombo / 8));
  g.textAlign = 'center';
  g.fillStyle = '#00D4FF';
  g.font = '900 30px system-ui, sans-serif';
  g.fillText('⚔️ DROPBEAT SABER VR', 384, 44);
  g.fillStyle = '#ffffff';
  g.font = '900 62px system-ui, sans-serif';
  g.fillText(bsScore.toLocaleString(), 220, 128);
  g.fillStyle = '#39FF9E';
  g.font = '900 44px system-ui, sans-serif';
  g.fillText(`${bsCombo} COMBO · ×${mult}`, 555, 114);
  g.fillStyle = '#aeb9d8';
  g.font = '700 24px system-ui, sans-serif';
  g.fillText(`ACC ${acc}% · ${Math.round(state?.mix?.tempo || 120)} BPM`, 555, 158);
  sbTex.needsUpdate = true;
}
redrawScoreboard();

function spawnVrBlock(side, col, row, dir) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), blockMats[side][dir]);
  m.position.set(BS_COLS[col], BS_ROWS[row], -17.5);
  saberGroup.add(m);
  bsBlocks.push({ mesh: m, side, col, row, dir, z: -17.5, sliced: false });
}

function spawnMixBlocks() {
  bsStep++;
  const lead = smoothVu[0], loop = smoothVu[1], mid = smoothVu[2], beat = smoothVu[3], bass = smoothVu[4];
  const lE = Math.max(lead, loop * 0.95);
  const rE = Math.max(beat, bass * 0.95, mid * 0.85);
  const lRise = lE - Math.max(prevVu[0], prevVu[1]);
  const rRise = rE - Math.max(prevVu[3], prevVu[4]);
  for (let i = 0; i < 5; i++) prevVu[i] = smoothVu[i];

  const isDown = bsStep % 4 === 1;
  const isBeat = bsStep % 2 === 1;
  const pickDir = (side, row) => {
    if (Math.random() < 0.22) return 4;
    if (row === 2) return Math.random() < 0.7 ? 0 : (side === 'left' ? 2 : 3);
    if (row === 0) return Math.random() < 0.7 ? 1 : (side === 'left' ? 2 : 3);
    return [0, 1, 2, 3][Math.floor(Math.random() * 4)];
  };

  if (isDown) {
    const rL = lead > 0.45 ? 2 : (Math.random() < 0.5 ? 1 : 0);
    const rR = bass > 0.45 ? 0 : (Math.random() < 0.5 ? 1 : 2);
    spawnVrBlock('left', Math.random() < 0.65 ? 0 : 1, rL, pickDir('left', rL));
    spawnVrBlock('right', Math.random() < 0.65 ? 3 : 2, rR, pickDir('right', rR));
    return;
  }
  if (isBeat || lRise > 0.12 || rRise > 0.12) {
    if (lE + lRise * 1.4 >= rE + rRise * 1.4) {
      const r = lead > 0.48 ? 2 : loop > 0.35 ? 1 : 0;
      spawnVrBlock('left', Math.random() < 0.65 ? 0 : 1, r, pickDir('left', r));
    } else {
      const r = beat > 0.48 ? 1 : bass > 0.35 ? 0 : 2;
      spawnVrBlock('right', Math.random() < 0.65 ? 3 : 2, r, pickDir('right', r));
    }
  }
}

function spawnSlicedCubeHalves(pos, side, swingDir) {
  const col = side === 'left' ? 0xFF1744 : 0x00D4FF;
  const normal = new THREE.Vector3(-swingDir.y, swingDir.x, 0.15).normalize();
  for (const sign of [-1, 1]) {
    const half = new THREE.Mesh(
      new THREE.BoxGeometry(0.27, 0.125, 0.27),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.2 })
    );
    half.position.copy(pos).addScaledVector(normal, sign * 0.08);
    saberGroup.add(half);
    bsHalves.push({
      mesh: half,
      vel: normal.clone().multiplyScalar(sign * (1.7 + Math.random() * 0.7)).add(new THREE.Vector3(0, 0.8, 1.4)),
      rot: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, sign * 7),
      life: 1.0,
    });
  }
  for (let i = 0; i < 14; i++) {
    const sp = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, 0.032, 0.032),
      new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0xffffff : col })
    );
    sp.position.copy(pos);
    saberGroup.add(sp);
    bsSparks.push({
      mesh: sp,
      vel: new THREE.Vector3((Math.random() - 0.5) * 4.5, (Math.random() - 0.5) * 4.5 + 1.2, (Math.random() - 0.5) * 4.5),
      life: 0.9,
    });
  }
}

function spawnPopup3D(pos, text, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = color;
  g.font = '900 58px system-ui, sans-serif';
  g.fillText(text, 128, 48);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true }));
  spr.position.copy(pos).add(new THREE.Vector3(0, 0.16, 0));
  spr.scale.set(0.45, 0.17, 1);
  saberGroup.add(spr);
  bsPopups.push({ mesh: spr, life: 0.85 });
}

// =========================================================================
// 1:1 6DOF PSVR2 CONTROLLERS (ARTICULATED HANDS IN FREESTYLE / LASER SABERS IN BEAT SABER!)
// =========================================================================
function buildHandVisual(side) {
  const g = new THREE.Group();
  const col = side === 'left' ? 0xFF1744 : 0x00D4FF;
  const palm = new THREE.Mesh(
    new THREE.BoxGeometry(0.075, 0.028, 0.088),
    new THREE.MeshStandardMaterial({ color: 0x181c2e, emissive: col, emissiveIntensity: 0.35, roughness: 0.28, metalness: 0.65 })
  );
  g.add(palm);
  const fingers = [];
  for (let f = 0; f < 4; f++) {
    const piv = new THREE.Group();
    piv.position.set((f - 1.5) * 0.019, 0.004, -0.044);
    const seg = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0075, 0.036, 4, 8),
      new THREE.MeshStandardMaterial({ color: 0x262d48, emissive: col, emissiveIntensity: 0.25, roughness: 0.35 })
    );
    seg.rotation.x = Math.PI / 2;
    seg.position.z = -0.022;
    piv.add(seg);
    g.add(piv);
    fingers.push(piv);
  }
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.042, 0.004, 8, 24),
    new THREE.MeshBasicMaterial({ color: col })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.018;
  g.add(ring);
  return { group: g, fingers };
}

function buildSaberVisual(side) {
  const g = new THREE.Group();
  const col = side === 'left' ? 0xFF1744 : 0x00D4FF;
  // Metallic Hilt (aligned straight forward along -Z of controller!)
  const hilt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.017, 0.019, 0.20, 16),
    new THREE.MeshStandardMaterial({ color: 0x1a1e2e, roughness: 0.25, metalness: 0.9 })
  );
  hilt.rotation.x = Math.PI / 2;
  hilt.position.z = 0.04;
  g.add(hilt);
  const emitter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.023, 0.020, 0.03, 16),
    new THREE.MeshBasicMaterial({ color: col })
  );
  emitter.rotation.x = Math.PI / 2;
  emitter.position.z = -0.065;
  g.add(emitter);
  // Hot White Plasma Core (1.02m long)
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.009, 0.011, 1.02, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  core.rotation.x = Math.PI / 2;
  core.position.z = -0.59;
  g.add(core);
  // Outer Neon Glow Aura
  const aura = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.025, 1.04, 12),
    new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.48, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  aura.rotation.x = Math.PI / 2;
  aura.position.z = -0.59;
  g.add(aura);

  // Dynamic 3D Ribbon Trail Mesh (10 segments!)
  const TRAIL_LEN = 10;
  const trailPos = new Float32Array(TRAIL_LEN * 2 * 3);
  const trailIdx = [];
  for (let i = 0; i < TRAIL_LEN - 1; i++) {
    const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
    trailIdx.push(a, b, c, b, d, c);
  }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setIndex(trailIdx);
  const trailMesh = new THREE.Mesh(
    trailGeo,
    new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.34, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  trailMesh.frustumCulled = false;
  saberGroup.add(trailMesh);

  return { group: g, trailMesh, trailGeo, trailHist: [], TRAIL_LEN };
}

const hands = [0, 1].map(idx => {
  const ctrl = renderer.xr.getController(idx);
  const grip = renderer.xr.getControllerGrip(idx);
  scene.add(ctrl);
  scene.add(grip);
  const defaultSide = idx === 0 ? 'left' : 'right';
  const handVis = buildHandVisual(defaultSide);
  const saberVis = buildSaberVisual(defaultSide);
  saberVis.group.visible = false;
  grip.add(handVis.group);
  ctrl.add(saberVis.group);

  const h = {
    idx, ctrl, grip,
    side: defaultSide,
    inputSource: null,
    handVis, saberVis,
    grabbedCard: null,
    grabMesh: null,
    prevTip: new THREE.Vector3(),
    tipVel: new THREE.Vector3(),
    prevTrigger: false,
    prevGrip: false,
    stickCd: 0,
    prevMenuBtn: false,
  };
  ctrl.addEventListener('connected', ev => {
    h.inputSource = ev.data;
    const hd = ev.data.handedness;
    if (hd === 'left' || hd === 'right') {
      h.side = hd;
      // Rebuild visuals with exact handedness color!
      grip.remove(h.handVis.group);
      ctrl.remove(h.saberVis.group);
      saberGroup.remove(h.saberVis.trailMesh);
      h.handVis = buildHandVisual(hd);
      h.saberVis = buildSaberVisual(hd);
      h.handVis.group.visible = vrMode === 'freestyle';
      h.saberVis.group.visible = vrMode === 'saber';
      grip.add(h.handVis.group);
      ctrl.add(h.saberVis.group);
    }
  });
  ctrl.addEventListener('disconnected', () => { h.inputSource = null; });
  return h;
});

function pulseHand(h, strength, ms) {
  try {
    const gp = h.inputSource && h.inputSource.gamepad;
    const act = gp && gp.hapticActuators && gp.hapticActuators[0];
    if (act && typeof act.pulse === 'function') act.pulse(Math.min(1, strength), ms);
  } catch {}
}

// =========================================================================
// OPENMIX BACKEND SYNC (CARDS, LIVE STATE, 60 FPS VU, SMART MIX)
// =========================================================================
async function postApi(url, body) {
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
}

function scoreSmart(c) {
  const mx = (state && state.mix) || {};
  const hasBoard = ((state && state.pads) || []).some(p => p && p.top);
  if (!hasBoard || !c || c.type === 'Fx') return 0;
  const mb = Number(mx.tempo) || 120, cb = Number(c.bpm) || 0;
  const bd = cb > 0 ? Math.min(Math.abs(cb - mb) / mb, Math.abs(cb * 2 - mb) / mb, Math.abs(cb * 0.5 - mb) / mb) : 99;
  if (c.type === 'Beat') return bd <= 0.08 ? 92 : bd <= 0.16 ? 78 : 0;
  const mc = camPos(mx.key, !!mx.minor), cc = camPos(c.key, String(c.mode || '').toLowerCase() === 'minor');
  if (mc && cc) {
    const d = Math.min(Math.abs(mc.n - cc.n), 12 - Math.abs(mc.n - cc.n));
    if (d === 0 && bd <= 0.16) return 100;
    if (d === 1 && mc.l === cc.l && bd <= 0.16) return 90;
    if (d === 0) return 82;
    if (d === 1 && mc.l === cc.l) return 72;
  }
  return bd <= 0.08 ? 68 : 0;
}

function refreshCrateMeshes() {
  if (!cards.length) return;
  let pool = cards.filter(c => c.type !== 'Fx');
  if (smartOnly) {
    pool = pool.map(c => ({ c, s: scoreSmart(c) })).sort((a, b) => b.s - a.s).map(x => x.c);
  }
  const maxPage = Math.max(0, Math.ceil(pool.length / 8) - 1);
  if (cratePage > maxPage) cratePage = 0;
  const slice = pool.slice(cratePage * 8, cratePage * 8 + 8);
  crateSlots.forEach((sl, i) => {
    const c = slice[i] || null;
    sl.card = c;
    sl.mesh.visible = !!c;
    if (!c) return;
    sl.mesh.material.map = getArtTex(c.image);
    sl.mesh.material.color.setHex(0xffffff);
    sl.mesh.material.needsUpdate = true;
    const sc = smartOnly ? scoreSmart(c) : 0;
    sl.rim.material.color.set(sc >= 90 ? '#39FF9E' : (TYPE_HEX[c.type] || '#FFFFFF'));
  });
}

function syncBoardVisuals() {
  const pads = (state && state.pads) || [];
  for (let i = 0; i < 5; i++) {
    const top = pads[i] && pads[i].top;
    const m = slotArtMeshes[i];
    if (top && top.image) {
      m.visible = true;
      if (m._cid !== top.cid) {
        m._cid = top.cid;
        m.material.map = getArtTex(top.image);
        m.material.needsUpdate = true;
      }
      slotGlowRings[i].material.emissiveIntensity = 1.05;
    } else {
      m.visible = false;
      m._cid = null;
      slotGlowRings[i].material.emissiveIntensity = 0.35;
    }
  }
  const mx = (state && state.mix) || {};
  const count = pads.filter(p => p && p.top).length;
  const statEl = document.getElementById('vr-stat');
  if (statEl) statEl.textContent = `${count}/5 STEMS · ${Math.round(mx.tempo || 120)} BPM · ${mx.key || 'C'} ${mx.minor ? 'MIN' : 'MAJ'}`;
}

async function dropSmartMix() {
  if (!cards.length) return;
  const types = [['Lead', 'Wild'], ['Loop', 'Wild'], ['Loop', 'Beat', 'Wild'], ['Beat', 'Wild'], ['Bass', 'Wild']];
  const used = new Set();
  const seeds = cards.filter(c => c.type !== 'Fx' && c.bpm && c.key && c.key !== 'None');
  const seed = seeds[Math.floor(Math.random() * seeds.length)] || cards[0];
  const sc = camPos(seed.key, String(seed.mode || '').toLowerCase() === 'minor');
  const sb = Number(seed.bpm) || 120;
  for (let pad = 0; pad < 5; pad++) {
    const pool = cards.filter(c => types[pad].includes(c.type) && !used.has(c.cid));
    if (!pool.length) continue;
    pool.sort((a, b) => {
      const score = x => {
        let v = Math.random() * 8;
        const xb = Number(x.bpm) || 0;
        if (xb > 0 && Math.abs(xb - sb) / sb <= 0.14) v += 40;
        const xc = camPos(x.key, String(x.mode || '').toLowerCase() === 'minor');
        if (sc && xc && Math.min(Math.abs(sc.n - xc.n), 12 - Math.abs(sc.n - xc.n)) <= 1) v += 50;
        return v;
      };
      return score(b) - score(a);
    });
    const pick = pool[Math.floor(Math.random() * Math.min(4, pool.length))];
    used.add(pick.cid);
    postApi('/api/digital/play', { cid: pick.cid, pad });
  }
}

function clearBoard() {
  for (let i = 0; i < 5; i++) postApi('/api/digital/clear', { pad: i });
}

function setVrMode(mode) {
  vrMode = mode;
  freestyleGroup.visible = mode === 'freestyle';
  saberGroup.visible = mode === 'saber';
  for (const h of hands) {
    h.handVis.group.visible = mode === 'freestyle';
    h.saberVis.group.visible = mode === 'saber';
    h.saberVis.trailMesh.visible = mode === 'saber';
  }
  document.getElementById('btn-free')?.classList.toggle('on', mode === 'freestyle');
  document.getElementById('btn-saber')?.classList.toggle('on', mode === 'saber');
  if (mode === 'saber') {
    const hasCards = ((state && state.pads) || []).some(p => p && p.top);
    if (!hasCards) dropSmartMix();
    redrawScoreboard();
  }
  postApi('/api/discord/activity', { label: mode === 'saber' ? 'OpenMix VR · DropBeat Saber' : 'OpenMix VR · Freestyle' }).catch(() => {});
}

// Live SSE State + 30/60Hz VU polling
fetch('/api/cards').then(r => r.json()).then(d => {
  cards = Array.isArray(d) ? d : [];
  refreshCrateMeshes();
}).catch(() => {});

const es = new EventSource('/api/watch');
es.addEventListener('state', ev => {
  try {
    state = JSON.parse(ev.data);
    syncBoardVisuals();
    if (smartOnly) refreshCrateMeshes();
  } catch {}
});
let vuPaused = false;
async function pollVuLoop() {
  while (true) {
    if (!vuPaused) {
      try {
        const d = await fetch('/api/wear/vu').then(r => r.json());
        if (d && Array.isArray(d.levels)) vuLevels = d.levels;
        if (d && typeof d.beat === 'number') beatNow = d.beat;
      } catch {}
    }
    await new Promise(r => setTimeout(r, 40));
  }
}
pollVuLoop();

// =========================================================================
// WEBXR LAUNCH & DESKTOP HUD BUTTONS
// =========================================================================
const enterBtn = document.getElementById('enter-vr');
const xrNote = document.getElementById('xr-note');
document.getElementById('btn-free').onclick = () => setVrMode('freestyle');
document.getElementById('btn-saber').onclick = () => setVrMode('saber');
document.getElementById('btn-mix').onclick = () => dropSmartMix();
document.getElementById('btn-dm').onclick = () => postApi('/api/button', {});

async function initXrButton() {
  if (!navigator.xr) {
    xrNote.textContent = 'WebXR not found — open in Chrome or Edge with SteamVR running!';
    enterBtn.disabled = true;
    return;
  }
  const ok = await navigator.xr.isSessionSupported('immersive-vr').catch(() => false);
  if (!ok) {
    xrNote.textContent = 'Start SteamVR with your PSVR2 PC Adapter, then refresh this tab!';
    enterBtn.textContent = '🥽 TRY ENTER VR (STEAMVR)';
  } else {
    xrNote.textContent = 'SteamVR / OpenXR Headset Ready! Put on your PSVR2 and click Enter VR.';
  }
  enterBtn.onclick = async () => {
    if (xrSession) {
      try { await xrSession.end(); } catch {}
      return;
    }
    enterBtn.disabled = true;
    vuPaused = true;
    renderer.setAnimationLoop(null);
    xrNote.textContent = 'Connecting to SteamVR / PSVR2… (keep headset awake)';
    try {
      let sess = null;
      try {
        renderer.xr.setReferenceSpaceType('local-floor');
        sess = await navigator.xr.requestSession('immersive-vr', {
          optionalFeatures: ['local-floor'],
        });
      } catch (e1) {
        renderer.xr.setReferenceSpaceType('local');
        sess = await navigator.xr.requestSession('immersive-vr');
      }
      xrSession = sess;
      sess.addEventListener('end', () => {
        xrSession = null;
        document.body.classList.remove('in-xr');
        enterBtn.disabled = false;
        enterBtn.textContent = '🥽 ENTER VR (STEAMVR / PSVR2)';
        xrNote.textContent = 'VR session ended — click Enter VR anytime to jump back in.';
        postApi('/api/discord/activity', { label: '' }).catch(() => {});
      });
      await renderer.xr.setSession(sess);
      renderer.setAnimationLoop(onFrame);
      vuPaused = false;
      document.body.classList.add('in-xr');
      enterBtn.disabled = false;
      enterBtn.textContent = '✕ EXIT VR SESSION';
      xrNote.textContent = '🥽 LIVE IN VR HEADSET! Put on your PSVR2 — streaming directly to headset.';
      postApi('/api/discord/activity', { label: vrMode === 'saber' ? 'OpenMix VR · DropBeat Saber' : 'OpenMix VR · Freestyle' }).catch(() => {});
    } catch (e) {
      vuPaused = false;
      renderer.setAnimationLoop(onFrame);
      enterBtn.disabled = false;
      xrNote.textContent = 'VR start failed: ' + (e && e.message ? e.message : String(e));
      console.error('WebXR start failed:', e);
    }
  };
}
initXrButton();

// =========================================================================
// MAIN 90/120 HZ VR RENDER & PHYSICS LOOP
// =========================================================================
let lastTime = performance.now();
let dmBtnCd = 0;
const tmpV1 = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpV3 = new THREE.Vector3();

function distPointToSeg(p, a, b) {
  const ab = tmpV3.subVectors(b, a);
  const lenSq = ab.lengthSq();
  if (lenSq < 1e-6) return p.distanceTo(a);
  const t = Math.max(0, Math.min(1, tmpV2.subVectors(p, a).dot(ab) / lenSq));
  return p.distanceTo(tmpV2.copy(a).addScaledVector(ab, t));
}

function onFrame(nowMs, xrFrame) {
  try {
  const safeNow = (typeof nowMs === 'number' && Number.isFinite(nowMs)) ? nowMs : performance.now();
  const rawDt = (safeNow - lastTime) * 0.001;
  const dt = (Number.isFinite(rawDt) && rawDt > 0 && rawDt < 0.25) ? Math.min(0.05, rawDt) : (1 / 90);
  lastTime = safeNow;
  const tSec = safeNow * 0.001;
  dmBtnCd = Math.max(0, dmBtnCd - dt);

  // Smooth real 5-stem VU meters
  let totalE = 0;
  for (let i = 0; i < 5; i++) {
    const tgt = Math.min(1.15, Math.pow(Math.max(0, Number(vuLevels[i]) || 0), 0.55) * 1.15);
    smoothVu[i] += (tgt - smoothVu[i]) * (1 - Math.exp(-dt * 18));
    totalE += smoothVu[i];
  }
  totalE = Math.min(1, totalE * 0.25);

  // Reactive club lighting
  clubLightL.intensity = 2.4 + smoothVu[0] * 4.0;
  clubLightR.intensity = 2.4 + smoothVu[3] * 4.0;

  // Cooldown VR buttons
  for (const b of vrButtons) b.cool = Math.max(0, b.cool - dt);

  // Update controllers (hands/sabers, grab, buttons, saber slicing!)
  for (const h of hands) {
    const gp = h.inputSource && h.inputSource.gamepad;
    const triggerVal = gp && gp.buttons[0] ? gp.buttons[0].value : 0;
    const gripVal = gp && gp.buttons[1] ? gp.buttons[1].value : 0;
    const trigDown = triggerVal > 0.55;
    const gripDown = gripVal > 0.55 || trigDown;
    const menuBtn = !!(gp && ((gp.buttons[4] && gp.buttons[4].pressed) || (gp.buttons[5] && gp.buttons[5].pressed)));

    // B/Y button flips quickly between Freestyle Booth and DropBeat Saber!
    if (menuBtn && !h.prevMenuBtn) {
      setVrMode(vrMode === 'freestyle' ? 'saber' : 'freestyle');
      pulseHand(h, 0.5, 65);
    }
    h.prevMenuBtn = menuBtn;

    // Articulated finger curl in Freestyle
    if (vrMode === 'freestyle') {
      const curl = Math.max(triggerVal, gripVal) * 1.15;
      for (const f of h.handVis.fingers) f.rotation.x = -curl;
    }

    const handWorld = h.grip.getWorldPosition(tmpV1);

    // Physical touch check on floating 3D VR buttons!
    for (const btn of vrButtons) {
      if (btn.mode !== vrMode || btn.cool > 0) continue;
      const bw = btn.mesh.getWorldPosition(tmpV2);
      if (handWorld.distanceTo(bw) < btn.radius + 0.06 && (trigDown || handWorld.distanceTo(bw) < btn.radius * 0.72)) {
        btn.cool = 0.45;
        btn.onClick();
        pulseHand(h, 0.45, 50);
      }
    }

    if (vrMode === 'freestyle') {
      // Thumbstick flips card crate pages
      h.stickCd = Math.max(0, h.stickCd - dt);
      const ax = gp && gp.axes.length >= 3 ? (gp.axes[2] || gp.axes[0] || 0) : 0;
      if (Math.abs(ax) > 0.65 && h.stickCd <= 0) {
        h.stickCd = 0.35;
        cratePage = Math.max(0, cratePage + (ax > 0 ? 1 : -1));
        refreshCrateMeshes();
        pulseHand(h, 0.25, 30);
      }

      // Physical smack on the giant glowing DropMix button!
      if (dmBtnCd <= 0 && handWorld.distanceTo(dmBtnGroup.position) < 0.13) {
        dmBtnCd = 0.65;
        dmBtnPad.position.y = -0.015;
        setTimeout(() => { dmBtnPad.position.y = 0; }, 140);
        postApi('/api/button', {});
        pulseHand(h, 0.85, 110);
      }

      // Grab card from floating crate OR clear an occupied slot!
      if (gripDown && !h.prevGrip && !h.grabbedCard) {
        let bestSl = null, bestD = 0.20;
        for (const sl of crateSlots) {
          if (!sl.card) continue;
          const p = sl.mesh.getWorldPosition(tmpV2);
          const d = handWorld.distanceTo(p);
          if (d < bestD) { bestD = d; bestSl = sl; }
        }
        if (bestSl) {
          h.grabbedCard = bestSl.card;
          const gm = new THREE.Mesh(
            new THREE.BoxGeometry(0.19, 0.012, 0.19),
            new THREE.MeshStandardMaterial({ map: getArtTex(bestSl.card.image), roughness: 0.25 })
          );
          gm.position.set(0, 0.02, -0.07);
          h.grip.add(gm);
          h.grabMesh = gm;
          pulseHand(h, 0.4, 45);
        } else {
          // Reach & grip an occupied slot on the board to remove/clear it!
          for (let k = 0; k < 5; k++) {
            if (state?.pads?.[k]?.top && handWorld.distanceTo(slotPos[k]) < 0.15) {
              postApi('/api/digital/clear', { pad: k });
              pulseHand(h, 0.55, 65);
              break;
            }
          }
        }
      } else if (!gripDown && h.grabbedCard) {
        // Released card! Snap FLAT onto closest slot (or auto-route legal slot!)
        let bestPad = -1, bestD = 0.34;
        for (let k = 0; k < 5; k++) {
          const d = handWorld.distanceTo(slotPos[k]);
          if (d < bestD) { bestD = d; bestPad = k; }
        }
        if (bestPad >= 0) {
          const ty = h.grabbedCard.type;
          if (ty && !SLOT_ACCEPTS[bestPad].includes(ty) && TYPE_DEFAULT_PAD[ty] != null)
            bestPad = TYPE_DEFAULT_PAD[ty];
          postApi('/api/digital/play', { cid: h.grabbedCard.cid, pad: bestPad });
          pulseHand(h, 0.75, 95);
        }
        if (h.grabMesh) { h.grip.remove(h.grabMesh); h.grabMesh.geometry.dispose(); h.grabMesh = null; }
        h.grabbedCard = null;
      }
    } else if (vrMode === 'saber') {
      // Compute 3D world-space blade hilt & tip + real 3D swing velocity!
      const hiltW = new THREE.Vector3(0, 0, -0.07).applyMatrix4(h.ctrl.matrixWorld);
      const tipW = new THREE.Vector3(0, 0, -1.10).applyMatrix4(h.ctrl.matrixWorld);
      h.tipVel.subVectors(tipW, h.prevTip).divideScalar(dt);
      h.prevTip.copy(tipW);

      // Update 3D Saber Ribbon Trail
      const sv = h.saberVis;
      sv.trailHist.unshift({ h: hiltW.clone(), t: tipW.clone() });
      if (sv.trailHist.length > sv.TRAIL_LEN) sv.trailHist.pop();
      const arr = sv.trailGeo.attributes.position.array;
      for (let i = 0; i < sv.TRAIL_LEN; i++) {
        const pt = sv.trailHist[Math.min(i, sv.trailHist.length - 1)] || { h: hiltW, t: tipW };
        arr[i * 6 + 0] = pt.h.x; arr[i * 6 + 1] = pt.h.y; arr[i * 6 + 2] = pt.h.z;
        arr[i * 6 + 3] = pt.t.x; arr[i * 6 + 4] = pt.t.y; arr[i * 6 + 5] = pt.t.z;
      }
      sv.trailGeo.attributes.position.needsUpdate = true;

      // Check 3D Blade-vs-Block Slice Collisions!
      const swingSpd = h.tipVel.length();
      for (const b of bsBlocks) {
        if (b.sliced || b.z < -1.8 || b.z > 0.65) continue;
        const dist = distPointToSeg(b.mesh.position, hiltW, tipW);
        if (dist < 0.24) {
          b.sliced = true;
          const colorOk = h.side === b.side;
          let dirOk = b.dir === 4 || swingSpd < 0.45;
          if (!dirOk) {
            const dot = h.tipVel.clone().normalize().dot(DIR_VEC3[b.dir]);
            dirOk = dot > 0.20;
          }
          saberGroup.remove(b.mesh);
          if (colorOk && dirOk) {
            bsCuts++; bsCombo++;
            const mult = Math.min(8, 1 + Math.floor(bsCombo / 8));
            const pts = Math.min(115, Math.round(75 + Math.min(1, swingSpd / 4.0) * 25 + Math.max(0, 1 - dist / 0.24) * 15));
            bsScore += pts * mult;
            spawnSlicedCubeHalves(b.mesh.position, b.side, swingSpd > 0.3 ? h.tipVel.clone().normalize() : new THREE.Vector3(0, -1, 0));
            spawnPopup3D(b.mesh.position, String(pts), pts >= 105 ? '#39FF9E' : '#FFFFFF');
            pulseHand(h, pts >= 105 ? 0.85 : 0.55, 85);
          } else {
            bsBad++; bsCombo = 0;
            spawnPopup3D(b.mesh.position, 'BAD CUT', '#FFAA00');
            pulseHand(h, 0.35, 55);
          }
          redrawScoreboard();
        }
      }
    }

    h.prevTrigger = trigDown;
    h.prevGrip = gripDown;
  }

  // ---- Animate Freestyle Club Scene ----
  if (vrMode === 'freestyle') {
    for (let i = 0; i < 5; i++) {
      const lv = smoothVu[i];
      // Giant VU monolith towers
      const th = 0.5 + lv * 3.8;
      vuTowers[i].scale.y = th;
      vuTowers[i].position.y = th * 0.5;
      vuTowers[i].material.emissiveIntensity = 0.45 + lv * 1.4;
      // Subtle flat card hop on the 5 slots (stays 100% horizontal!)
      if (slotArtMeshes[i].visible) {
        slotArtMeshes[i].position.y = 0.941 + lv * 0.025;
      }
    }
    for (let i = 0; i < lasers.length; i++) {
      lasers[i].rotation.z = Math.sin(tSec * (0.9 + i * 0.18) + i) * 0.55;
      lasers[i].rotation.x = Math.cos(tSec * 0.7 + i) * 0.35;
      lasers[i].material.opacity = 0.14 + totalE * 0.32;
    }
    // Bouncing concert crowd
    for (let i = 0; i < CROWD_COUNT; i++) {
      const cm = crowdMeta[i];
      const bounce = Math.abs(Math.sin(tSec * 5.2 + cm.ph)) * (0.04 + totalE * 0.16);
      dummy.position.set(cm.x, 0.5 * cm.h + bounce, cm.z);
      dummy.scale.set(1, cm.h, 1);
      dummy.updateMatrix();
      crowdMesh.setMatrixAt(i, dummy.matrix);
    }
    crowdMesh.instanceMatrix.needsUpdate = true;
  }

  // ---- Animate DropBeat Saber VR Arena ----
  if (vrMode === 'saber') {
    const bpm = Math.max(70, Math.min(180, Number(state?.mix?.tempo) || 120));
    const eighthSec = (60 / bpm) * 0.5;
    bsBeatAcc += dt;
    while (bsBeatAcc >= eighthSec) {
      bsBeatAcc -= eighthSec;
      spawnMixBlocks();
    }
    const speed = 7.5 + (bpm - 100) * 0.045; // meters/sec down the tunnel
    for (let i = bsBlocks.length - 1; i >= 0; i--) {
      const b = bsBlocks[i];
      if (b.sliced) { bsBlocks.splice(i, 1); continue; }
      b.z += speed * dt;
      b.mesh.position.z = b.z;
      if (b.z > 0.85) {
        saberGroup.remove(b.mesh);
        bsBlocks.splice(i, 1);
        bsMiss++; bsCombo = 0;
        redrawScoreboard();
      }
    }
    for (let i = tunnelArches.length - 1; i >= 0; i--) {
      const a = tunnelArches[i];
      a.position.z += speed * 0.45 * dt;
      if (a.position.z > 0.4) a.position.z -= 22.0;
      a.material.opacity = 0.32 + totalE * 0.55;
    }
    for (let i = bsHalves.length - 1; i >= 0; i--) {
      const hf = bsHalves[i];
      hf.life -= dt * 1.4;
      if (hf.life <= 0) { saberGroup.remove(hf.mesh); hf.mesh.geometry.dispose(); bsHalves.splice(i, 1); continue; }
      hf.mesh.position.addScaledVector(hf.vel, dt);
      hf.vel.y -= 5.8 * dt;
      hf.mesh.rotation.x += hf.rot.x * dt;
      hf.mesh.rotation.y += hf.rot.y * dt;
      hf.mesh.rotation.z += hf.rot.z * dt;
    }
    for (let i = bsSparks.length - 1; i >= 0; i--) {
      const sp = bsSparks[i];
      sp.life -= dt * 1.9;
      if (sp.life <= 0) { saberGroup.remove(sp.mesh); sp.mesh.geometry.dispose(); bsSparks.splice(i, 1); continue; }
      sp.mesh.position.addScaledVector(sp.vel, dt);
      sp.vel.y -= 6.5 * dt;
      sp.mesh.scale.setScalar(Math.max(0.01, sp.life));
    }
    for (let i = bsPopups.length - 1; i >= 0; i--) {
      const pp = bsPopups[i];
      pp.life -= dt * 1.4;
      if (pp.life <= 0) { saberGroup.remove(pp.mesh); pp.mesh.material.map?.dispose(); pp.mesh.material.dispose(); bsPopups.splice(i, 1); continue; }
      pp.mesh.position.y += 0.35 * dt;
      pp.mesh.material.opacity = Math.min(1, pp.life * 1.5);
    }
  }

  // Gentle idle camera sway on flat desktop preview (disabled inside VR headset!)
  if (!renderer.xr.isPresenting) {
    camera.position.x = Math.sin(tSec * 0.35) * 0.14;
    camera.lookAt(0, vrMode === 'saber' ? 1.32 : 1.12, -1.6);
  }

  renderer.render(scene, camera);
  } catch (err) {
    console.error('OpenMix VR frame error:', err);
  }
}
renderer.setAnimationLoop(onFrame);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
