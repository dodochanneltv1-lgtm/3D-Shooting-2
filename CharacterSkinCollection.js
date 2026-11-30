import * as THREE from 'three';
import { createWearableSleeves, UnifiedVerletShirt } from './WearableClothSystem.js';

// Permanent collection for clothing designs staged in Skin.js.

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

const _obbLoc = V3();
const _midTmp = V3();
const _midBefore = V3();
const _midDelta = V3();

// ============================================================================
// 1. รายการดีไซน์ชุดเสื้อด้านใน (ดีไซน์ที่ 2, 3, 5, 6)
// ============================================================================
export const INNERWEAR_SKINS = {
valkyrie_strappy: {
id: 'valkyrie_strappy',
index: 2,
name: 'Valkyrie Strappy Crop',
label: 'สปอร์ตบรายุทธวิธีสายไขว้',
sleeveL: 'none',
sleeveR: 'none',
cropTop: true
},
phantom_offshoulder: {
id: 'phantom_offshoulder',
index: 3,
name: 'Phantom Off-Shoulder + Gauntlets',
label: 'ปาดไหล่ + ปลอกแขน',
sleeveL: 'detached',
sleeveR: 'detached',
cropTop: false
},
recon_tank_rig: {
id: 'recon_tank_rig',
index: 5,
name: 'Recon Ribbed Tank + Sling',
label: 'เสื้อกล้าม + สายสะพายเฉียง',
sleeveL: 'none',
sleeveR: 'none',
cropTop: false
},
strider_bolero: {
id: 'strider_bolero',
index: 6,
name: 'Strider Cropped Bolero',
label: 'เสื้อคลุมสั้น 2 ชั้น + เกาะอกใน',
sleeveL: 'short',
sleeveR: 'short',
cropTop: true
}
};

export const INNERWEAR_SKIN_LIST = Object.values(INNERWEAR_SKINS);

/*

สร้างชุดสีประจำทีม (ใช้เป็นค่าสำรองหาก mats.pal ไม่ได้ถูกส่งเข้ามา)
*/
export function getTeamSkinPalette(team = 'specops') {
if (team === 'blue') {
return { base: 0x1e3a6e, dark: 0x111c33, trim: 0x60a5fa, accent: 0x38bdf8, metal: 0x94a3b8 };
}
if (team === 'red') {
return { base: 0x6e1b24, dark: 0x241015, trim: 0xf87171, accent: 0xfca5a5, metal: 0x94a3b8 };
}
return { base: 0x242e3d, dark: 0x121721, trim: 0x38bdf8, accent: 0x22d3ee, metal: 0x94a3b8 };
}

function createDefaultFabricBumpMap() {
const size = _skinBumpQuality === 'low' ? 64 : (_skinBumpQuality === 'mid' ? 128 : 256);
const data = new Uint8Array(size * size * 4);
for (let y = 0; y < size; y++) {
for (let x = 0; x < size; x++) {
const warp = Math.sin((x + (y % 2) * 0.5) * Math.PI / 2);
const weft = Math.cos(y * Math.PI / 2);
const height = Math.round(128 + warp * 8 + weft * 8);
const i = (y * size + x) * 4;
data[i] = data[i + 1] = data[i + 2] = height;
data[i + 3] = 255;
}
}
const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
tex.magFilter = THREE.LinearFilter;
tex.minFilter = THREE.LinearMipmapLinearFilter;
tex.repeat.set(3, 3);
tex.needsUpdate = true;
return tex;
}

let _sharedBumpMap = null;
let _skinBumpQuality = 'high';
export function setInnerwearTextureQuality(quality = 'high') {
  const next = ['low', 'mid', 'high'].includes(quality) ? quality : 'high';
  if (_skinBumpQuality === next && _sharedBumpMap) return;
  _skinBumpQuality = next;
  if (_sharedBumpMap) {
    _sharedBumpMap.dispose();
    _sharedBumpMap = null;
  }
}
export function createSkinClothMaterial(polygonOffsetFactor = -1, roughness = 0.84, wireframe = false) {
if (!_sharedBumpMap) _sharedBumpMap = createDefaultFabricBumpMap();
return new THREE.MeshStandardMaterial({
color: 0xffffff,
roughness,
metalness: 0.04,
bumpMap: _sharedBumpMap,
bumpScale: 0.030,
side: THREE.DoubleSide,
vertexColors: true,
wireframe,
polygonOffset: true,
polygonOffsetFactor,
polygonOffsetUnits: polygonOffsetFactor
});
}

function mkMesh(geo, mat, x = 0, y = 0, z = 0, castShadow = true) {
const m = new THREE.Mesh(geo, mat);
m.position.set(x, y, z);
m.castShadow = castShadow;
m.receiveShadow = true;
return m;
}

// ============================================================================
// 2. ระบบผ้าฟิสิกซ์ลำตัว & แขนเสื้อ (SkinVerletShirt)
// ============================================================================
export class SkinVerletShirt {
constructor({
joints,
prof,
mat,
root,
parentGroup,
sleeveL = 'none',
sleeveR = 'none',
cropTop = false,
design = 'valkyrie_strappy',
pal
}) {
this.joints = joints;
this.prof = prof;
this.root = root;
this.parentGroup = parentGroup;
this.skin = 0.014;
this.tetherScale = 1.0;
this._stepAccumulator = 0;
this.time = Math.random() * 10;
this.windScale = 0.035;
this.openFront = false;
this.hasSkirt = false;
this.init = false;
this._rootInverse = new THREE.Matrix4();
this._syncLocal = V3();
this.damping = 3.0;
this._tmpV = V3();
this._prevInv = {
chest: new THREE.Matrix4(),
shoulderR: new THREE.Matrix4(),
elbowR: new THREE.Matrix4(),
shoulderL: new THREE.Matrix4(),
elbowL: new THREE.Matrix4()
};
this._delta = {
chest: new THREE.Matrix4(),
shoulderR: new THREE.Matrix4(),
elbowR: new THREE.Matrix4(),
shoulderL: new THREE.Matrix4(),
elbowL: new THREE.Matrix4()
};
this._ready = false;

root.updateMatrixWorld(true);
for (const k of ['chest', 'hips', 'shoulderR', 'elbowR', 'shoulderL', 'elbowL']) {
  joints[k].updateWorldMatrix(true, false);
}

const invMat = {
  chest: new THREE.Matrix4().copy(joints.chest.matrixWorld).invert(),
  hips: new THREE.Matrix4().copy(joints.hips.matrixWorld).invert(),
  shoulderR: new THREE.Matrix4().copy(joints.shoulderR.matrixWorld).invert(),
  elbowR: new THREE.Matrix4().copy(joints.elbowR.matrixWorld).invert(),
  shoulderL: new THREE.Matrix4().copy(joints.shoulderL.matrixWorld).invert(),
  elbowL: new THREE.Matrix4().copy(joints.elbowL.matrixWorld).invert()
};

const TCOLS = 24;
const capR = prof.upperArmR * 1.16;
const shY = prof.chestH - 0.055;
const isOffShoulder = design === 'phantom_offshoulder';
const isCrop = cropTop || design === 'valkyrie_strappy' || design === 'strider_bolero';

const rowSpecs = [
  {
    tag: 'collar',
    y: isOffShoulder
      ? prof.chestH - 0.036
      : (prof.chestH + (design === 'valkyrie_strappy' ? 0.008 : 0.016))
  },
  { tag: 'shTop',  y: shY + capR * 0.90 },
  { tag: 'armUp',  y: shY + capR * 0.18 },
  { tag: 'armDn',  y: shY - capR * 0.44 },
  { tag: 'armpit', y: shY - capR * 0.98 }
];

if (isCrop) {
  rowSpecs.push(
    { tag: 'rib', y: prof.chestH * 0.42 },
    { tag: 'hem', y: prof.chestH * 0.27 }
  );
} else {
  rowSpecs.push(
    { tag: 'rib', y: prof.chestH * 0.34 },
    { tag: 'waist0', y: 0.05 },
    { tag: 'waist1', y: -0.04 },
    { tag: 'waist2', y: -0.13 },
    { tag: 'hip0', y: -0.21 },
    { tag: 'hem', y: -0.28 }
  );
}

const TROWS = rowSpecs.length;
const cBase = new THREE.Color(pal.base);
const cDark = new THREE.Color(pal.dark);
const cTrim = new THREE.Color(pal.trim);
const cAcc = new THREE.Color(pal.accent);

const superPt = (a, rx, rzF, rzB, p = 0.70) => {
  const sx = Math.sin(a);
  const cz = Math.cos(a);
  return [
    Math.sign(sx) * Math.pow(Math.abs(sx), p) * rx,
    Math.sign(cz) * Math.pow(Math.abs(cz), p) * (cz < 0 ? rzF : rzB)
  ];
};

const restA = [];
const restB = [];
const boneA = [];
const boneB = [];
const blendB = [];
const deltaBone = [];
const tetherK = [];
const colMask = [];
const isUpperRow = [];
const pinned = [];
const vertColor = [];

const addVert = (ptChest, bA, bB, blB, dBone, tK, mask, upper, isPin, col) => {
  const idx = restA.length;
  const wPos = ptChest.clone().applyMatrix4(joints.chest.matrixWorld);
  restA.push(wPos.clone().applyMatrix4(invMat[bA]));
  restB.push(blB > 0 && bB ? wPos.clone().applyMatrix4(invMat[bB]) : V3());
  boneA.push(bA);
  boneB.push(bB);
  blendB.push(blB);
  deltaBone.push(dBone);
  tetherK.push(tK);
  colMask.push(mask);
  isUpperRow.push(upper);
  pinned.push(isPin);
  vertColor.push(col);
  return idx;
};

const waistBaseR = prof.pelvisW * 0.47 + 0.018;
const grid = Array.from({ length: TROWS }, () => new Array(TCOLS).fill(null));
const hasSleeveL = sleeveL !== 'none' && sleeveL !== 'detached';
const hasSleeveR = sleeveR !== 'none' && sleeveR !== 'detached';

for (let r = 0; r < TROWS; r++) {
  const spec = rowSpecs[r];
  for (let c = 0; c < TCOLS; c++) {
    const a = (c / TCOLS) * Math.PI * 2;
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    let y = spec.y;
    let rx;
    let rzF;
    let rzB;
    let powP = 0.70;

    if (r === 0) {
      if (isOffShoulder) {
        rx = prof.chestW * 0.48 + 0.012;
        rzF = prof.chestD * 0.48 + 0.016;
        rzB = prof.chestD * 0.48 + 0.012;
        powP = 0.72;
      } else {
        rx = 0.092;
        rzF = rzB = 0.090;
        powP = 0.92;
      }
    } else if (r <= 5) {
      const k = clamp((prof.chestH - y) / (prof.chestH * 0.85), 0, 1);
      rx = prof.chestW * 0.50 + 0.014;
      rzB = prof.chestD * 0.50 + 0.014;
      const frontW = Math.pow(Math.max(0, -cosA), 2.2);
      const bustAdd = prof.hasBustPhysics ? Math.sin(k * Math.PI) * 0.118 * frontW : 0;
      rzF = (prof.chestD * 0.50 + 0.016) + bustAdd;
      powP = 0.68;

      if (r === 1) {
        const sideT = Math.pow(Math.abs(sinA), 1.4);
        const topBaseY = isOffShoulder ? prof.chestH - 0.036 : (prof.chestH + 0.004);
        y = topBaseY * (1 - sideT) + spec.y * sideT;
        rx = prof.chestW * 0.50 + 0.012;
        const dSide = Math.min(Math.abs(c - 6), Math.abs(c - 18));
        if (dSide <= 3) y -= Math.pow(dSide / 3, 1.6) * capR * 0.35;
        if ([4, 5, 6, 7, 8, 16, 17, 18, 19, 20].includes(c)) {
          const wCap = Math.cos((dSide / 3.5) * Math.PI * 0.5);
          const shoulderGoal = (design === 'valkyrie_strappy' || design === 'recon_tank_rig')
            ? prof.chestW * 0.36
            : isOffShoulder
            ? prof.chestW * 0.48
            : prof.shoulderX * 0.88;
          rx = rx * (1 - 0.5 * wCap) + shoulderGoal * (0.5 * wCap);
        }
      } else if (r === 4) {
        const dSide = Math.min(Math.abs(c - 6), Math.abs(c - 18));
        if (dSide <= 3) y += Math.pow(dSide / 3, 1.6) * capR * 0.20;
      }
    } else if (r <= 8) {
      const k = clamp((0.06 - y) / 0.20, 0, 1);
      rx = (prof.chestW * 0.51) * (1 - k) + waistBaseR * k;
      rzB = (prof.chestD * 0.51) * (1 - k) + waistBaseR * k;
      rzF = (prof.chestD * 0.53) * (1 - k) + waistBaseR * k;
      powP = 0.85;
    } else {
      const k = clamp((-0.13 - y) / 0.16, 0, 1);
      rx = waistBaseR * (1 - k) + (prof.pelvisW * 0.50 + 0.018) * k;
      rzF = rzB = waistBaseR * (1 - k) + (prof.pelvisD * 0.50 + 0.018) * k;
      powP = 0.60;
    }

    const [x, z] = superPt(a, rx, rzF, rzB, powP);
    const pt = V3(x, y, z);
    let bB = null;
    let blB = 0;
    if (!isCrop && y < 0.04) {
      bB = 'hips';
      blB = clamp((0.04 - y) / 0.26, 0, 1);
    }

    const isArmholeRim = (r >= 1 && r <= 4) && ((c >= 3 && c <= 9) || (c >= 15 && c <= 21));
    const tK = r === 0 ? 1.0 : isArmholeRim ? 0.60 : (0.56 - (r / (TROWS - 1)) * 0.22);

    // ลงสี Vertex Color ตามดีไซน์ที่ 2, 3, 5, 6
    const col = cBase.clone();
    if (design === 'valkyrie_strappy') {
      // ดีไซน์ 2: สปอร์ตบรายุทธวิธีสายไขว้ + แถบเอวสีทีม
      const isSideMesh = Math.abs(sinA) > 0.72;
      if (r === TROWS - 1) col.copy(cTrim);
      else if (r === 0) col.copy(cDark);
      else if (isSideMesh) col.copy(cDark);
    } else if (design === 'phantom_offshoulder') {
      // ดีไซน์ 3: ปาดไหล่แต่งขอบบน-ล่างสีทีม + เส้นข้างลำตัว
      const isSideStripe = (c === 6 || c === 18) && r >= 2 && r <= TROWS - 2;
      if (r === 0 || r === TROWS - 1) col.copy(cTrim);
      else if (isSideStripe) col.copy(cAcc);
      else if (Math.abs(sinA) > 0.75) col.copy(cDark);
    } else if (design === 'recon_tank_rig') {
      // ดีไซน์ 5: เสื้อกล้ามทอ Ribbed แนวตั้งสลับโทนเข้ม-อ่อน
      if (r === 0 || r === TROWS - 1) col.copy(cDark);
      else if (c % 2 === 0) col.lerp(cDark, 0.42);
      if (Math.abs(sinA) > 0.78 && r >= 4) col.copy(cDark);
    } else if (design === 'strider_bolero') {
      // ดีไซน์ 6: เกาะอกสีเข้มด้านใน + เสื้อคลุม Bolero สีทีมช่วงบน-หลัง
      const isInnerTube = cosA < 0.15 && r >= 2;
      if (isInnerTube) {
        col.copy(r === TROWS - 1 ? cTrim : cDark);
      } else {
        col.copy(r === 0 || r === 5 ? cTrim : cBase);
      }
    }

    grid[r][c] = addVert(pt, 'chest', bB, blB, 'chest', tK, 0, r <= 5, r === 0, col);
  }
}

const ringR0 = [
  grid[1][6], grid[1][5], grid[1][4], grid[1][3], grid[2][3], grid[3][3],
  grid[4][3], grid[4][4], grid[4][5], grid[4][6], grid[4][7], grid[4][8],
  grid[4][9], grid[3][9], grid[2][9], grid[1][9], grid[1][8], grid[1][7]
];
const ringL0 = [
  grid[1][18], grid[1][19], grid[1][20], grid[1][21], grid[2][21], grid[3][21],
  grid[4][21], grid[4][20], grid[4][19], grid[4][18], grid[4][17], grid[4][16],
  grid[4][15], grid[3][15], grid[2][15], grid[1][15], grid[1][16], grid[1][17]
];

const indices = [];
const edgeSet = new Set();
const edges = [];
const constraints = [];

const addEdge = (a, b, stretch, compress, elastic = true) => {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const key = lo * 4096 + hi;
  if (edgeSet.has(key)) return;
  edgeSet.add(key);
  const wa = restA[a].clone().applyMatrix4(joints[boneA[a]].matrixWorld);
  const wb = restA[b].clone().applyMatrix4(joints[boneA[b]].matrixWorld);
  const d = wa.distanceTo(wb);
  if (d < 1e-4) return;
  constraints.push({ a, b, d, stretch, compress, elastic });
  edges.push([a, b]);
};

const addQuad = (a, b, c0, d, stV = 0.90, cmV = 0.45, stH = 0.84, cmH = 0.25) => {
  indices.push(a, c0, b, b, c0, d);
  addEdge(a, c0, stV, cmV, true);
  addEdge(b, d, stV, cmV, true);
  addEdge(a, b, stH, cmH, true);
  addEdge(c0, d, stH, cmH, true);
  addEdge(a, d, 0.26, 0.04, false);
  addEdge(b, c0, 0.26, 0.04, false);
};

for (let r = 0; r < TROWS - 1; r++) {
  for (let c = 0; c < TCOLS; c++) {
    // เว้นช่องวงแขน
    if (r >= 1 && r <= 3 && ((c >= 3 && c <= 8) || (c >= 15 && c <= 20))) continue;
    // เว้าคอหน้า-หลังสำหรับดีไซน์ 2 (Valkyrie Strappy)
    if (design === 'valkyrie_strappy' && r === 0 && (c === 10 || c === 11 || c === 12 || c === 13 || c === 23 || c === 0)) continue;
    // เว้าคอหน้าลึกสำหรับดีไซน์ 5 (Recon Tank)
    if (design === 'recon_tank_rig' && r === 0 && (c >= 10 && c <= 13)) continue;

    const c1 = (c + 1) % TCOLS;
    addQuad(grid[r][c], grid[r][c1], grid[r + 1][c], grid[r + 1][c1], 0.90, 0.55, 0.84, 0.26);
  }
}

const SCOLS = 18;
const chestEdgeX = prof.chestW * 0.50 + 0.015;
const radCap = capR + 0.011;

const buildSleeve = (side, style, ring0) => {
  if (style === 'none' || style === 'detached') return;
  const isR = side === 'R';
  const sx = isR ? 1 : -1;
  const shBoneName = isR ? 'shoulderR' : 'shoulderL';
  const elBoneName = isR ? 'elbowR' : 'elbowL';
  const mask = isR ? 1 : 2;
  const rings = [ring0];
  const sr2Pts = [];

  for (let k = 0; k < SCOLS; k++) {
    const phi = (k / SCOLS) * Math.PI * 2;
    let wx = sx * (prof.shoulderX + Math.cos(phi) * radCap);
    if (Math.cos(phi) < 0 && Math.abs(wx) < chestEdgeX) wx = sx * chestEdgeX;
    sr2Pts.push(V3(wx, shY - 0.024 - (1 - Math.cos(phi)) * 0.5 * (capR * 0.95), Math.sin(phi) * radCap));
  }

  const srSpecs = style === 'short'
    ? [
        { y: -0.012, r: radCap, bB: shBoneName, bl: 0.45, dB: 'chest', tK: 0.46, isDome: true },
        { y: -0.024, r: radCap, bB: shBoneName, bl: 0.90, dB: shBoneName, tK: 0.42, isSr2: true },
        { y: -prof.armL1 * 0.36, r: prof.upperArmR * 0.98 + 0.014, bB: shBoneName, bl: 1.0, dB: shBoneName, tK: 0.34 },
        { y: -prof.armL1 * 0.62, r: prof.upperArmR * 0.94 + 0.014, bB: shBoneName, bl: 1.0, dB: shBoneName, tK: 0.24 }
      ]
    : [
        { y: -0.012, r: radCap, bB: shBoneName, bl: 0.45, dB: 'chest', tK: 0.48, isDome: true },
        { y: -0.024, r: radCap, bB: shBoneName, bl: 0.90, dB: shBoneName, tK: 0.46, isSr2: true },
        { y: -prof.armL1 * 0.50, r: prof.upperArmR * 0.97 + 0.014, bB: shBoneName, bl: 1.0, dB: shBoneName, tK: 0.44 },
        { y: -prof.armL1 * 0.80, r: prof.upperArmR * 0.93 + 0.014, bB: elBoneName, bl: 0.08, dB: shBoneName, tK: 0.42 },
        { y: -prof.armL1, r: prof.forearmR * 1.15 + 0.016, bB: elBoneName, bl: 0.50, dB: elBoneName, tK: 0.42 },
        { y: -prof.armL1 - prof.armL2 * 0.20, r: prof.forearmR * 1.05 + 0.015, bB: elBoneName, bl: 0.92, dB: elBoneName, tK: 0.40 },
        { y: -prof.armL1 - prof.armL2 * 0.50, r: prof.forearmR * 0.98 + 0.015, bB: elBoneName, bl: 1.0, dB: elBoneName, tK: 0.40 },
        { y: -prof.armL1 - prof.armL2 * 0.76, r: prof.forearmR * 0.93 + 0.015, bB: elBoneName, bl: 1.0, dB: elBoneName, tK: 0.38 },
        { y: -prof.armL1 - prof.armL2 + 0.026, r: prof.forearmR * 0.90 + 0.015, bB: elBoneName, bl: 1.0, dB: elBoneName, tK: 0.38 }
      ];

  for (let sIdx = 0; sIdx < srSpecs.length; sIdx++) {
    const sp = srSpecs[sIdx];
    const rowIds = [];
    const isCuff = sIdx === srSpecs.length - 1;
    for (let k = 0; k < SCOLS; k++) {
      const phi = (k / SCOLS) * Math.PI * 2;
      let pt;
      if (sp.isDome) {
        const holePt = restA[ring0[k]];
        pt = holePt.clone().multiplyScalar(0.48).addScaledVector(sr2Pts[k], 0.52);
        pt.x += sx * Math.max(0, Math.cos(phi)) * capR * 0.12;
        pt.y += (0.5 + 0.5 * Math.cos(phi)) * capR * 0.12;
        pt.z += Math.sin(phi) * capR * 0.06;
      } else if (sp.isSr2) {
        pt = sr2Pts[k].clone();
      } else {
        pt = V3(sx * (prof.shoulderX + Math.cos(phi) * sp.r), shY + sp.y, Math.sin(phi) * sp.r);
      }

      const bA = sp.bl >= 1.0 ? sp.bB : (sp.bB === elBoneName ? shBoneName : 'chest');
      const bB = sp.bl >= 1.0 ? null : sp.bB;
      const bl = sp.bl >= 1.0 ? 0 : sp.bl;
      const col = cBase.clone();
      if (isCuff) col.copy(cTrim);
      rowIds.push(addVert(pt, bA, bB, bl, sp.dB, sp.tK, mask, false, false, col));
    }
    rings.push(rowIds);
  }

  for (let sr = 0; sr < rings.length - 1; sr++) {
    for (let k = 0; k < SCOLS; k++) {
      const k1 = (k + 1) % SCOLS;
      const a = rings[sr][k];
      const b = rings[sr][k1];
      const c0 = rings[sr + 1][k];
      const d = rings[sr + 1][k1];
      if (isR) addQuad(b, a, d, c0, 0.90, 0.28, 0.84, 0.30);
      else addQuad(a, b, c0, d, 0.90, 0.28, 0.84, 0.30);
    }
  }
  for (let sr = 0; sr < rings.length - 2; sr++) {
    for (let k = 0; k < SCOLS; k++) {
      addEdge(rings[sr][k], rings[sr + 2][k], 0.05, 0.03, false);
    }
  }
};

if (hasSleeveR) buildSleeve('R', sleeveR, ringR0);
if (hasSleeveL) buildSleeve('L', sleeveL, ringL0);

for (let r = 0; r < TROWS - 2; r++) {
  for (let c = 0; c < TCOLS; c++) {
    addEdge(grid[r][c], grid[r + 2][c], 0.06, 0.03, false);
  }
}

this.restA = restA;
this.restB = restB;
this.boneA = boneA;
this.boneB = boneB;
this.blendB = blendB;
this.deltaBone = deltaBone;
this.tetherK = tetherK;
this.colMask = colMask;
this.isUpperRow = isUpperRow;
this.pinned = pinned;
this.edges = edges;
this.constraints = constraints;

const totalPts = restA.length;
this.pts = Array.from({ length: totalPts }, () => V3());
this.old = Array.from({ length: totalPts }, () => V3());
this.tgtW = Array.from({ length: totalPts }, () => V3());
this.posAttr = new THREE.BufferAttribute(new Float32Array(totalPts * 3), 3);
this.geo = new THREE.BufferGeometry();
this.geo.setAttribute('position', this.posAttr);

const colArr = new Float32Array(totalPts * 3);
for (let i = 0; i < totalPts; i++) {
  colArr[i * 3] = vertColor[i].r;
  colArr[i * 3 + 1] = vertColor[i].g;
  colArr[i * 3 + 2] = vertColor[i].b;
}
this.geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
this.geo.setIndex(indices);

this.mesh = new THREE.Mesh(this.geo, mat);
this.mesh.castShadow = true;
this.mesh.receiveShadow = true;
this.mesh.frustumCulled = false;
parentGroup.add(this.mesh);


}

addImpulse(ix, iy, iz) {
for (let i = 0; i < this.pts.length; i++) {
if (this.pinned[i]) continue;
this.old[i].x -= ix * 0.012;
this.old[i].y -= iy * 0.012;
this.old[i].z -= iz * 0.012;
}
}

_computeTargets() {
const j = this.joints;
for (const k of ['chest', 'hips', 'shoulderR', 'elbowR', 'shoulderL', 'elbowL']) {
j[k].updateWorldMatrix(true, false);
}
const mw = {
chest: j.chest.matrixWorld,
hips: j.hips.matrixWorld,
shoulderR: j.shoulderR.matrixWorld,
elbowR: j.elbowR.matrixWorld,
shoulderL: j.shoulderL.matrixWorld,
elbowL: j.elbowL.matrixWorld
};
const tmpV = this._tmpV;
for (let i = 0; i < this.pts.length; i++) {
this.tgtW[i].copy(this.restA[i]).applyMatrix4(mw[this.boneA[i]]);
const bl = this.blendB[i];
if (bl > 0 && this.boneB[i]) {
tmpV.copy(this.restB[i]).applyMatrix4(mw[this.boneB[i]]);
this.tgtW[i].lerp(tmpV, bl);
}
}
return mw;
}

snapToPose() {
this.root.updateMatrixWorld(true);
const mw = this._computeTargets();
for (let i = 0; i < this.pts.length; i++) {
this.pts[i].copy(this.tgtW[i]);
this.old[i].copy(this.tgtW[i]);
}
for (const k of Object.keys(this._prevInv)) {
this._prevInv[k].copy(mw[k]).invert();
}
this._ready = true;
this.init = true;
this.syncVisuals();
}

step(dt, spheres = [], floorY = 0, bodyOBBs = [], forceStep = false) {
return UnifiedVerletShirt.prototype.step.call(this, dt, spheres, floorY, bodyOBBs, forceStep);
}
syncVisuals() {
const invRoot = this._rootInverse.copy(this.root.matrixWorld).invert();
const loc = this._syncLocal;
const arr = this.posAttr.array;
for (let i = 0; i < this.pts.length; i++) {
loc.copy(this.pts[i]).applyMatrix4(invRoot);
arr[i * 3] = loc.x;
arr[i * 3 + 1] = loc.y;
arr[i * 3 + 2] = loc.z;
}
this.posAttr.needsUpdate = true;
this.geo.computeVertexNormals();
}

dispose() {
if (this.mesh && this.mesh.parent) this.mesh.parent.remove(this.mesh);
if (this.geo) this.geo.dispose();
}
}

// ============================================================================
// 3. Assemble collected innerwear designs
// ============================================================================
export function createInnerwearSkin({
skinId = 'valkyrie_strappy',
joints,
prof,
mats,
clothMat,
root,
parentGroup,
team = 'specops'
}) {
const spec = INNERWEAR_SKINS[skinId] || INNERWEAR_SKINS.valkyrie_strappy;
const pal = mats?.pal || getTeamSkinPalette(team);
const mat = clothMat || createSkinClothMaterial(-1, 0.84, false);

const darkGearMat = mats?.darkGear || new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.58, metalness: 0.28 });
const trimMat = mats?.trim || new THREE.MeshStandardMaterial({ color: pal.trim, roughness: 0.36, metalness: 0.38, emissive: pal.accent, emissiveIntensity: 0.14 });
const metalMat = mats?.metal || new THREE.MeshStandardMaterial({ color: pal.metal, roughness: 0.26, metalness: 0.86 });

const clothSheets = [];
const attachments = [];
const addAttachment = (parentBone, mesh) => {
parentBone.add(mesh);
attachments.push(mesh);
return mesh;
};

// สร้างตัวเสื้อหลัก
const shirt = new SkinVerletShirt({
joints,
prof,
mat,
root,
parentGroup,
sleeveL: spec.sleeveL,
sleeveR: spec.sleeveR,
cropTop: spec.cropTop,
design: spec.id,
pal
});
clothSheets.push(shirt);

// สร้างปลอกแขนแยกชิ้น (สำหรับดีไซน์ที่ 3: phantom_offshoulder)
if (spec.sleeveL === 'detached') {
clothSheets.push(...createWearableSleeves({
joints,
prof,
mat,
root,
parentGroup,
style: 'long',
baseHex: pal.base,
trimHex: pal.trim
}));
}

// รายละเอียดชิ้นส่วน 3D เสริมของแต่ละดีไซน์
if (spec.id === 'valkyrie_strappy') {
// ดีไซน์ 2: ห่วง O-Ring โลหะ + สายไขว้แผ่นหลัง
addAttachment(
joints.chest,
mkMesh(new THREE.BoxGeometry(0.036, 0.036, 0.016), metalMat, 0, prof.chestH * 0.68, prof.chestD * 0.50 + 0.022)
);
for (const sgn of [-1, 1]) {
const strap = mkMesh(
new THREE.BoxGeometry(0.020, 0.16, 0.012),
trimMat,
0,
prof.chestH * 0.68,
prof.chestD * 0.50 + 0.016
);
strap.rotation.z = sgn * 0.45;
addAttachment(joints.chest, strap);
}
} else if (spec.id === 'phantom_offshoulder') {
// ดีไซน์ 3: โช้คเกอร์รอบคอ + ตัวล็อกโลหะ
addAttachment(
joints.neck,
mkMesh(new THREE.CylinderGeometry(0.064, 0.066, 0.024, 14), darkGearMat, 0, 0.036, 0)
);
addAttachment(
joints.neck,
mkMesh(new THREE.BoxGeometry(0.028, 0.018, 0.016), metalMat, 0, 0.036, -0.066)
);
} else if (spec.id === 'recon_tank_rig') {
// ดีไซน์ 5: สายคาดสะพายเฉียงพาดอก + กระเป๋าใส่วิทยุเล็ก
const sling = mkMesh(
new THREE.BoxGeometry(0.034, prof.chestH * 1.15, 0.016),
darkGearMat,
0,
prof.chestH * 0.52,
-(prof.chestD * 0.50 + 0.024)
);
sling.rotation.z = -0.58;
addAttachment(joints.chest, sling);
addAttachment(
joints.chest,
mkMesh(new THREE.BoxGeometry(0.048, 0.072, 0.028), darkGearMat, prof.chestW * 0.24, prof.chestH * 0.38, -(prof.chestD * 0.50 + 0.032))
);
addAttachment(
joints.chest,
mkMesh(new THREE.BoxGeometry(0.034, 0.012, 0.030), trimMat, prof.chestW * 0.24, prof.chestH * 0.44, -(prof.chestD * 0.50 + 0.033))
);
} else if (spec.id === 'strider_bolero') {
// ดีไซน์ 6: ตัวล็อกหน้าอกของเสื้อคลุม Bolero
addAttachment(
joints.chest,
mkMesh(new THREE.BoxGeometry(0.068, 0.024, 0.018), trimMat, 0, prof.chestH * 0.82, -(prof.chestD * 0.50 + 0.024))
);
addAttachment(
joints.chest,
mkMesh(new THREE.BoxGeometry(0.026, 0.028, 0.022), metalMat, 0, prof.chestH * 0.82, -(prof.chestD * 0.50 + 0.027))
);
}

return {
id: spec.id,
meta: spec,
clothSheets,
attachments,
snapToPose() {
for (const sh of clothSheets) sh.snapToPose();
},
dispose() {
for (const sh of clothSheets) sh.dispose();
for (const m of attachments) {
if (m.parent) m.parent.remove(m);
if (m.geometry) m.geometry.dispose();
}
}
};
}