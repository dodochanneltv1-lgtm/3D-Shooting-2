import * as THREE from 'three';
import { beginClothStep, sampleClothWind } from './WearableClothSystem.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

const _obbLoc = V3();
const _midTmp = V3();
const _midBefore = V3();
const _midDelta = V3();
const _windTmp = V3();

// ============================================================================
// 1. รายการดีไซน์ชุดคลุมด้านนอกทั้งหมด (7 แบบ: เท่, แฟนตาซี & จอมยุทธ์จีน)
// ============================================================================
export const OUTERWEAR_SKINS = {
  abyss_hunter_coat: {
    id: 'abyss_hunter_coat',
    index: 1,
    name: 'Abyssal Hunter Trench',
    label: 'โค้ทยาวนักล่าเปิดอก + ปกตั้ง',
    category: 'stylish',
    hasSleeves: true,
    isLongCoat: true
  },
  astral_valkyrie_mantle: {
    id: 'astral_valkyrie_mantle',
    index: 2,
    name: 'Astral Valkyrie Mantle',
    label: 'ผ้าคลุมไหล่แฟนตาซี + ปีกชายผ้า',
    category: 'fantasy',
    hasSleeves: false,
    isLongCoat: true
  },
  cyber_ronin_haori: {
    id: 'cyber_ronin_haori',
    index: 3,
    name: 'Neo-Ronin Haori Coat',
    label: 'เสื้อคลุมฮาโอริซามูไรแขนกว้าง',
    category: 'stylish',
    hasSleeves: true,
    isLongCoat: false
  },
  arcane_spellblade_coat: {
    id: 'arcane_spellblade_coat',
    index: 4,
    name: 'Arcane Spellblade Coat',
    label: 'เสื้อคลุมจอมเวทชายแฉก (Swallowtail)',
    category: 'fantasy',
    hasSleeves: true,
    isLongCoat: true
  },
  drake_rider_jacket: {
    id: 'drake_rider_jacket',
    index: 5,
    name: 'Drake-Rider Cropped Jacket',
    label: 'แจ็คเก็ตสั้นไหล่เกราะปกสูง',
    category: 'stylish',
    hasSleeves: true,
    isLongCoat: false
  },
  seraph_asym_cloak: {
    id: 'seraph_asym_cloak',
    index: 6,
    name: 'Seraphim Asymmetrical Cloak',
    label: 'ผ้าคลุมเฉียงอัศวินรัตติกาล',
    category: 'fantasy',
    hasSleeves: false,
    isLongCoat: true
  },
  celestial_xianxia_robe: {
    id: 'celestial_xianxia_robe',
    index: 7,
    name: 'Celestial Xianxia Cultivator Robe',
    label: 'ชุดคลุมจอมยุทธ์เซียนกระบี่ (ยาวถึงพื้น)',
    category: 'fantasy',
    hasSleeves: true,
    isLongCoat: true,
    isFloorLength: true
  }
};

export const OUTERWEAR_SKIN_LIST = Object.values(OUTERWEAR_SKINS);

/**
 * สร้างชุดสีสำหรับชุดคลุมด้านนอก (รองรับทั้งโทนทีมและโทนแฟนตาซี)
 */
export function getOuterwearPalette(team = 'specops') {
  if (team === 'blue') {
    return { base: 0x1e3a6e, dark: 0x0f172a, trim: 0x60a5fa, accent: 0x38bdf8, gold: 0xe2e8f0, metal: 0xcbd5e1 };
  }
  if (team === 'red') {
    return { base: 0x6e1b24, dark: 0x1f0c11, trim: 0xf87171, accent: 0xfbbf24, gold: 0xf59e0b, metal: 0xe2e8f0 };
  }
  if (team === 'royal') {
    return { base: 0x3b1d6e, dark: 0x150d26, trim: 0xc084fc, accent: 0xf472b6, gold: 0xfbbf24, metal: 0xe2e8f0 };
  }
  return { base: 0x1e293b, dark: 0x0d121b, trim: 0x38bdf8, accent: 0x22d3ee, gold: 0xfbbf24, metal: 0x94a3b8 };
}

function normalizePalette(pal, team = 'specops') {
  const fallback = getOuterwearPalette(team);
  if (!pal) return fallback;
  return {
    base: pal.base ?? fallback.base,
    dark: pal.dark ?? fallback.dark,
    trim: pal.trim ?? fallback.trim,
    accent: pal.accent ?? fallback.accent,
    gold: pal.gold ?? fallback.gold,
    metal: pal.metal ?? fallback.metal
  };
}

function createDefaultFabricBumpMap() {
  const size = _outerBumpQuality === 'low' ? 64 : (_outerBumpQuality === 'mid' ? 128 : 256);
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

let _sharedOuterBumpMap = null;
let _outerBumpQuality = 'high';

export function setOuterwearTextureQuality(quality = 'high') {
  const next = ['low', 'mid', 'high'].includes(quality) ? quality : 'high';
  if (_outerBumpQuality === next && _sharedOuterBumpMap) return;
  _outerBumpQuality = next;
  if (_sharedOuterBumpMap) {
    _sharedOuterBumpMap.dispose();
    _sharedOuterBumpMap = null;
  }
}

/**
 * สร้าง Material สำหรับชุดคลุมด้านนอก
 * ใช้ polygonOffsetFactor = -2 เพื่อซ้อนทับบนเสื้อด้านใน (factor = -1) ได้อย่างคมชัดไม่กะพริบ
 */
export function createOuterwearClothMaterial(polygonOffsetFactor = -2, roughness = 0.78, wireframe = false) {
  if (!_sharedOuterBumpMap) _sharedOuterBumpMap = createDefaultFabricBumpMap();
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness,
    metalness: 0.06,
    bumpMap: _sharedOuterBumpMap,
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

/**
 * ตัวช่วยสร้างลูกบอลชนช่วงต้นขา-เข่า-หน้าแข้ง สำหรับให้ชายโค้ทยาวไม่ทะลุขาเวลาวิ่งหรือกระโดด
 * (สามารถนำไป concat ต่อท้าย spheres ใน buildBodyCollisionData ของ Characters.js ได้ทันที)
 */
export function buildOuterwearLegSpheres(joints, prof) {
  const spheres = [];
  for (const side of ['L', 'R']) {
    const tag = side === 'L' ? 'legL' : 'legR';
    const hp = joints['hip' + side];
    const kn = joints['knee' + side];
    if (!hp || !kn) continue;
    spheres.push(
      { c: hp.localToWorld(V3(0, 0, 0)), r: prof.thighR * 1.04, tag },
      { c: hp.localToWorld(V3(0, -prof.thighL * 0.25, 0)), r: prof.thighR * 1.00, tag },
      { c: hp.localToWorld(V3(0, -prof.thighL * 0.52, 0)), r: prof.thighR * 0.96, tag },
      { c: hp.localToWorld(V3(0, -prof.thighL * 0.78, 0)), r: prof.thighR * 0.92, tag },
      { c: kn.localToWorld(V3(0, 0, 0)), r: prof.shinR * 1.18, tag },
      { c: kn.localToWorld(V3(0, -prof.shinL * 0.30, 0)), r: prof.shinR * 1.05, tag },
      { c: kn.localToWorld(V3(0, -prof.shinL * 0.60, 0)), r: prof.shinR * 0.96, tag },
      { c: kn.localToWorld(V3(0, -prof.shinL * 0.90, 0)), r: prof.shinR * 0.92, tag }
    );
  }
  return spheres;
}

// ============================================================================
// 2. ระบบผ้าฟิสิกซ์ชุดคลุมด้านนอก (OuterwearVerletCoat)
// ============================================================================
export class OuterwearVerletCoat {
  constructor({
    joints,
    prof,
    mat,
    root,
    parentGroup,
    design = 'abyss_hunter_coat',
    pal
  }) {
    this.joints = joints;
    this.prof = prof;
    this.root = root;
    this.parentGroup = parentGroup;
    this.design = design;

    // ระยะห่างผิวผ้า 0.026m เพื่อสวมคลุมทับชุดด้านใน (0.014m) ได้อย่างสวยงาม
    this.skin = 0.026;
    this.tetherScale = 1.0;
    this.windScale = 0.9;
    this.init = false;
    this.time = Math.random() * 10;
    this._stepAccumulator = 0;
    this._rootInverse = new THREE.Matrix4();
    this._syncLocal = V3();
    this.damping = 2.4;
    this._tmpV = V3();
    this._prevInv = {
      chest: new THREE.Matrix4(),
      hips: new THREE.Matrix4(),
      shoulderR: new THREE.Matrix4(),
      elbowR: new THREE.Matrix4(),
      shoulderL: new THREE.Matrix4(),
      elbowL: new THREE.Matrix4()
    };
    this._delta = {
      chest: new THREE.Matrix4(),
      hips: new THREE.Matrix4(),
      shoulderR: new THREE.Matrix4(),
      elbowR: new THREE.Matrix4(),
      shoulderL: new THREE.Matrix4(),
      elbowL: new THREE.Matrix4()
    };
    this._ready = false;

    const p = normalizePalette(pal);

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

    const TCOLS = 28;
    const capR = prof.upperArmR * 1.24;
    const shY = prof.chestH - 0.055;

    const isCropped = design === 'drake_rider_jacket';
    const isMantle = design === 'astral_valkyrie_mantle';
    const isAsymCloak = design === 'seraph_asym_cloak';
    const isHaori = design === 'cyber_ronin_haori';
    const isSpellblade = design === 'arcane_spellblade_coat';
    const isTrench = design === 'abyss_hunter_coat';
    const isXianxia = design === 'celestial_xianxia_robe';

    const collarH = (isTrench || isCropped) ? 0.068
      : (isMantle || isSpellblade) ? 0.052
      : (isAsymCloak || isXianxia) ? 0.046
      : 0.032;

    const rowSpecs = [
      { tag: 'collar', y: prof.chestH + collarH },
      { tag: 'shTop',  y: shY + capR * 0.94 },
      { tag: 'armUp',  y: shY + capR * 0.20 },
      { tag: 'armDn',  y: shY - capR * 0.44 },
      { tag: 'armpit', y: shY - capR * 0.98 }
    ];

    if (isCropped) {
      rowSpecs.push(
        { tag: 'rib', y: prof.chestH * 0.42 },
        { tag: 'hem', y: prof.chestH * 0.22 }
      );
    } else if (isHaori) {
      rowSpecs.push(
        { tag: 'rib', y: prof.chestH * 0.34 },
        { tag: 'waist0', y: 0.04 },
        { tag: 'waist1', y: -0.06 },
        { tag: 'hip0', y: -0.16 },
        { tag: 'thigh0', y: -0.28 },
        { tag: 'hem', y: -0.40 }
      );
    } else if (isXianxia) {
      // ชุดคลุมจอมยุทธ์จีนแฟนตาซียาวจรดพื้น (Floor-length Xianxia Robe)
      rowSpecs.push(
        { tag: 'rib', y: prof.chestH * 0.34 },
        { tag: 'waist0', y: 0.04 },
        { tag: 'waist1', y: -0.08 },
        { tag: 'hip0', y: -0.22 },
        { tag: 'thigh0', y: -0.38 },
        { tag: 'knee0', y: -0.56 },
        { tag: 'shin0', y: -0.75 },
        { tag: 'ankle0', y: -0.94 },
        { tag: 'hem', y: -1.12 }
      );
    } else {
      rowSpecs.push(
        { tag: 'rib', y: prof.chestH * 0.34 },
        { tag: 'waist0', y: 0.04 },
        { tag: 'waist1', y: -0.06 },
        { tag: 'hip0', y: -0.16 },
        { tag: 'thigh0', y: -0.28 },
        { tag: 'thigh1', y: -0.41 },
        { tag: 'knee0', y: -0.54 },
        { tag: 'hem', y: -0.67 }
      );
    }

    const TROWS = rowSpecs.length;
    this.cols = TCOLS;
    this.rows = TROWS;
    this.mainGridPointCount = TCOLS * TROWS;
    const cBase = new THREE.Color(p.base);
    const cDark = new THREE.Color(p.dark);
    const cTrim = new THREE.Color(p.trim);
    const cAcc = new THREE.Color(p.accent);
    const cGold = new THREE.Color(p.gold);

    const superPt = (a, rx, rzF, rzB, pow = 0.72) => {
      const sx = Math.sin(a);
      const cz = Math.cos(a);
      return [
        Math.sign(sx) * Math.pow(Math.abs(sx), pow) * rx,
        Math.sign(cz) * Math.pow(Math.abs(cz), pow) * (cz < 0 ? rzF : rzB)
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

    const outerPad = 0.028;
    const waistBaseR = prof.pelvisW * 0.49 + outerPad;
    const grid = Array.from({ length: TROWS }, () => new Array(TCOLS).fill(null));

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
        let powP = 0.72;

        if (r === 0) {
          rx = isMantle ? 0.115 : 0.088;
          rzF = isMantle ? 0.110 : 0.086;
          rzB = isMantle ? 0.115 : 0.092;
          powP = 0.88;
        } else if (r <= 5) {
          const k = clamp((prof.chestH - y) / (prof.chestH * 0.85), 0, 1);
          rx = prof.chestW * 0.52 + outerPad;
          rzB = prof.chestD * 0.52 + outerPad;
          const frontW = Math.pow(Math.max(0, -cosA), 2.0);
          const bustAdd = prof.hasBustPhysics ? Math.sin(k * Math.PI) * 0.125 * frontW : 0;
          rzF = (prof.chestD * 0.52 + outerPad + 0.004) + bustAdd;
          powP = 0.70;

          if (r === 1) {
            const sideT = Math.pow(Math.abs(sinA), 1.35);
            y = (prof.chestH + 0.012) * (1 - sideT) + spec.y * sideT;
            if (isMantle || isAsymCloak) {
              rx = prof.shoulderX + prof.upperArmR * 0.85;
              rzB += 0.016;
            } else {
              rx = prof.shoulderX * 0.94;
            }
          }
        } else {
          const maxDrop = isXianxia ? 1.16 : 0.72;
          const dropRatio = clamp((0.04 - y) / maxDrop, 0, 1);
          const flare = isCropped
            ? 0.015
            : isHaori
            ? dropRatio * 0.14
            : isXianxia
            ? dropRatio * 0.34
            : dropRatio * 0.22;
          rx = waistBaseR + flare * 1.15;
          rzF = waistBaseR + flare * 0.95;
          rzB = waistBaseR + flare * (isXianxia ? 1.38 : 1.25);
          powP = 0.78;

          // ชายเสื้อแฉก 4 มุมสำหรับดีไซน์ที่ 4 (Arcane Spellblade Coat)
          if (isSpellblade && r >= TROWS - 3) {
            const tailWave = Math.cos(a * 4) * 0.055 * ((r - (TROWS - 4)) / 3);
            y += tailWave;
          }
          // ชายผ้าคลุมเฉียงอสมมาตรสำหรับดีไซน์ที่ 6 (Seraphim Asymmetrical Cloak)
          if (isAsymCloak && r >= 6) {
            const rightLift = Math.max(0, sinA) * 0.34 * dropRatio;
            y += rightLift;
          }
          // ชายผ้าคลุมจอมยุทธ์พลิ้วเป็นคลื่นนุ่มนวลเล็กน้อย (Xianxia Flowing Hem)
          if (isXianxia && r >= TROWS - 2) {
            y += Math.sin(a * 6) * 0.016;
          }
        }

        const [x, z] = superPt(a, rx, rzF, rzB, powP);
        const pt = V3(x, y, z);

        let bB = null;
        let blB = 0;
        if (y < 0.04) {
          bB = 'hips';
          blB = clamp((0.04 - y) / (isXianxia ? 0.32 : 0.25), 0, isXianxia ? 0.55 : 0.65);
        }

        let tK;
        if (r === 0) tK = 1.0;
        else if (r <= 4) tK = (isMantle || isAsymCloak) ? 0.34 : 0.52;
        else {
          const hemFactor = (r - 4) / Math.max(1, TROWS - 5);
          tK = isXianxia
            ? Math.max(0.035, 0.28 * (1 - hemFactor * 0.88))
            : Math.max(0.05, 0.32 * (1 - hemFactor * 0.85));
        }

        // ลงสี Vertex Color ของแต่ละดีไซน์
        const col = cBase.clone();
        const isHem = r === TROWS - 1 || r === TROWS - 2;
        const isFrontEdge = Math.abs(sinA) < 0.28 && cosA < 0;

        if (design === 'abyss_hunter_coat') {
          if (r === 0) col.copy(cTrim);
          else if (isFrontEdge) col.copy(r <= 4 ? cTrim : cDark);
          else if (isHem) col.lerp(cTrim, 0.65);
          else if (Math.abs(sinA) > 0.78 && r >= 5) col.copy(cDark);
        } else if (design === 'astral_valkyrie_mantle') {
          if (r === 0 || r === TROWS - 1) col.copy(cGold);
          else if (r === TROWS - 2) col.copy(cTrim);
          else if (Math.abs(sinA) > 0.65 && r >= 3) col.lerp(cAcc, 0.45);
        } else if (design === 'cyber_ronin_haori') {
          const isChecker = r >= TROWS - 3 && ((c + r) % 2 === 0);
          if (r === 0 || isFrontEdge) col.copy(cTrim);
          else if (isChecker) col.copy(cAcc);
          else if (r === 5) col.copy(cDark);
        } else if (design === 'arcane_spellblade_coat') {
          if (r === 0 || r === TROWS - 1) col.copy(cGold);
          else if (isFrontEdge) col.copy(cAcc);
          else if (c % 4 === 0 && r >= 5) col.lerp(cTrim, 0.55);
        } else if (design === 'drake_rider_jacket') {
          if (r === 0) col.copy(cGold);
          else if (r === TROWS - 1) col.copy(cTrim);
          else if (Math.abs(sinA) > 0.70) col.copy(cDark);
        } else if (design === 'seraph_asym_cloak') {
          if (r === 0) col.copy(cGold);
          else if (isHem) col.copy(cTrim);
          else col.lerp(cDark, 0.45);
        } else if (design === 'celestial_xianxia_robe') {
          // 7. จอมยุทธ์เซียนกระบี่: สาบคอปกปักทอง + ชายเสื้อไล่เฉดขอบทองและอักขระเซียน
          if (r === 0 || isFrontEdge) col.copy(cGold);
          else if (r === TROWS - 1) col.copy(cGold);
          else if (r === TROWS - 2 || r === TROWS - 3) col.lerp(cTrim, 0.72);
          else if (c % 7 === 0 && r >= 6) col.lerp(cAcc, 0.48);
        }

        grid[r][c] = addVert(pt, 'chest', bB, blB, 'chest', tK, 0, r <= 5, r === 0, col);
      }
    }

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

    const hasSleeves = design === 'abyss_hunter_coat'
      || design === 'cyber_ronin_haori'
      || design === 'arcane_spellblade_coat'
      || design === 'drake_rider_jacket'
      || design === 'celestial_xianxia_robe';

    for (let r = 0; r < TROWS - 1; r++) {
      for (let c = 0; c < TCOLS; c++) {
        // เจาะช่องวงแขน
        if (hasSleeves && r >= 1 && r <= 3 && ((c >= 4 && c <= 9) || (c >= 18 && c <= 23))) continue;
        // เปิดอกด้านหน้าเพื่อให้เห็นชุดด้านในและชายเสื้อแยกพริ้วซ้าย-ขวา
        if (c === 13 || c === 14) continue;
        if (isMantle && r >= 2 && (c === 12 || c === 15)) continue;
        // ผ่าชายด้านหลังสำหรับโค้ทยาว
        if ((isTrench || isSpellblade) && r >= TROWS - 4 && c === 0) continue;
        // ผ่าข้างสูงตั้งแต่ระดับสะโพกลงไปสำหรับชุดจอมยุทธ์จีน (Side Slits) เพื่อให้ก้าวกระโดดและสะบัดพริ้ว
        if (isXianxia && r >= 8 && (c === 7 || c === 21)) continue;
        // เปิดช่วงแขนขวาสำหรับผ้าคลุมเฉียงอสมมาตร
        if (isAsymCloak && r >= 2 && (c >= 6 && c <= 12)) continue;

        const c1 = (c + 1) % TCOLS;
        addQuad(grid[r][c], grid[r][c1], grid[r + 1][c], grid[r + 1][c1], 0.90, 0.50, 0.84, 0.24);
      }
    }

    if (hasSleeves) {
      const ringR0 = [
        grid[1][7], grid[1][6], grid[1][5], grid[1][4], grid[2][4], grid[3][4],
        grid[4][4], grid[4][5], grid[4][6], grid[4][7], grid[4][8], grid[4][9],
        grid[4][10], grid[3][10], grid[2][10], grid[1][10], grid[1][9], grid[1][8]
      ];
      const ringL0 = [
        grid[1][21], grid[1][22], grid[1][23], grid[1][24], grid[2][24], grid[3][24],
        grid[4][24], grid[4][23], grid[4][22], grid[4][21], grid[4][20], grid[4][19],
        grid[4][18], grid[3][18], grid[2][18], grid[1][18], grid[1][19], grid[1][20]
      ];
      const SCOLS = 18;
      const chestEdgeX = prof.chestW * 0.52 + outerPad;
      const radCap = capR + 0.014;

      const buildOuterSleeve = (side, ring0) => {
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

        const flareArm = isXianxia ? 2.25 : isHaori ? 1.85 : isSpellblade ? 1.48 : 1.15;
        const armLenRatio = isXianxia ? 1.06 : isHaori ? 0.78 : 0.96;

        const srSpecs = [
          { y: -0.012, r: radCap, bB: shBoneName, bl: 0.45, dB: 'chest', tK: 0.48, isDome: true },
          { y: -0.024, r: radCap, bB: shBoneName, bl: 0.90, dB: shBoneName, tK: 0.46, isSr2: true },
          { y: -prof.armL1 * 0.50, r: prof.upperArmR * 1.12 + 0.022, bB: shBoneName, bl: 1.0, dB: shBoneName, tK: 0.42 },
          { y: -prof.armL1 * 0.85, r: prof.upperArmR * 1.14 + 0.024, bB: elBoneName, bl: 0.12, dB: shBoneName, tK: 0.38 },
          { y: -prof.armL1, r: prof.forearmR * 1.24 + 0.026, bB: elBoneName, bl: 0.55, dB: elBoneName, tK: 0.36 },
          { y: -prof.armL1 - prof.armL2 * 0.35 * armLenRatio, r: prof.forearmR * (1.18 * flareArm * 0.75) + 0.024, bB: elBoneName, bl: 0.95, dB: elBoneName, tK: 0.30 },
          { y: -prof.armL1 - prof.armL2 * 0.70 * armLenRatio, r: prof.forearmR * (1.16 * flareArm * 0.90) + 0.024, bB: elBoneName, bl: 1.0, dB: elBoneName, tK: 0.24 },
          { y: -prof.armL1 - prof.armL2 * armLenRatio + 0.022, r: prof.forearmR * (1.15 * flareArm) + 0.024, bB: elBoneName, bl: 1.0, dB: elBoneName, tK: 0.20 }
        ];

        for (let sIdx = 0; sIdx < srSpecs.length; sIdx++) {
          const sp = srSpecs[sIdx];
          const rowIds = [];
          const isCuff = sIdx >= srSpecs.length - 2;
          for (let k = 0; k < SCOLS; k++) {
            const phi = (k / SCOLS) * Math.PI * 2;
            let pt;
            if (sp.isDome) {
              const holePt = restA[ring0[k]];
              pt = holePt.clone().multiplyScalar(0.48).addScaledVector(sr2Pts[k], 0.52);
              pt.x += sx * Math.max(0, Math.cos(phi)) * capR * 0.12;
              pt.y += (0.5 + 0.5 * Math.cos(phi)) * capR * 0.12;
            } else if (sp.isSr2) {
              pt = sr2Pts[k].clone();
            } else {
              const drapeY = ((isHaori || isXianxia) && sIdx >= 3)
                ? -Math.max(0, -Math.cos(phi)) * (isXianxia ? 0.125 : 0.065) * ((sIdx - 2) / 5)
                : 0;
              pt = V3(sx * (prof.shoulderX + Math.cos(phi) * sp.r), shY + sp.y + drapeY, Math.sin(phi) * sp.r);
            }

            const bA = sp.bl >= 1.0 ? sp.bB : (sp.bB === elBoneName ? shBoneName : 'chest');
            const bB = sp.bl >= 1.0 ? null : sp.bB;
            const bl = sp.bl >= 1.0 ? 0 : sp.bl;
            const col = cBase.clone();
            if (isCuff) col.copy((isSpellblade || isXianxia) ? cGold : cTrim);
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

      buildOuterSleeve('R', ringR0);
      buildOuterSleeve('L', ringL0);
    }

    // Bending springs แนวตั้งช่วยให้ชายโค้ทยาวพริ้วเป็นทรงไม่หักงอ
    for (let r = 0; r < TROWS - 2; r++) {
      for (let c = 0; c < TCOLS; c++) {
        addEdge(grid[r][c], grid[r + 2][c], 0.12, 0.06, false);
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
      const mult = this.isUpperRow[i] ? 0.008 : 0.022;
      this.old[i].x -= ix * mult;
      this.old[i].y -= iy * mult;
      this.old[i].z -= iz * mult;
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

  step(dt, spheres = [], floorY = 0, bodyOBBs = [], forceStep = false, motionVelocity = null) {
    const accumulatedDt = beginClothStep(this, dt, forceStep);
    if (accumulatedDt === null) return false;
    dt = accumulatedDt;
    if (!Array.isArray(bodyOBBs)) bodyOBBs = [];
    const mw = this._computeTargets();
    if (this.init && this._ready) {
      for (const k of Object.keys(this._delta)) {
        this._delta[k].multiplyMatrices(mw[k], this._prevInv[k]);
      }
      for (let i = 0; i < this.pts.length; i++) {
        if (this.pinned[i]) continue;
        const dMat = this._delta[this.deltaBone[i]];
        this.pts[i].applyMatrix4(dMat);
        this.old[i].applyMatrix4(dMat);
      }
    }
    for (const k of Object.keys(this._prevInv)) {
      this._prevInv[k].copy(mw[k]).invert();
    }
    this._ready = true;

    const sTorsoUpper = [];
    const sTorsoLower = [];
    const sArmR = [];
    const sArmL = [];
    for (const sp of spheres) {
      if (sp.tag === 'bust') sTorsoUpper.push(sp);
      else if (sp.tag === 'tightWaist' || sp.tag === 'tightPelvis' || sp.tag === 'legL' || sp.tag === 'legR') sTorsoLower.push(sp);
      else if (sp.tag === 'armR') sArmR.push(sp);
      else if (sp.tag === 'armL') sArmL.push(sp);
    }

    const chestOBB = bodyOBBs.find(b => b.tag === 'chest');
    const hipsOBB = bodyOBBs.find(b => b.tag === 'hips');
    const armROBBs = bodyOBBs.filter(b => b.tag === 'armR');
    const armLOBBs = bodyOBBs.filter(b => b.tag === 'armL');
    const legOBBs = bodyOBBs.filter(b => b.tag === 'legL' || b.tag === 'legR');
    const footOBBs = bodyOBBs.filter(b => b.isFoot);
    const sk = this.skin;
    const floorAt = (x, z) => {
      const fy = typeof floorY === 'function' ? floorY(x, z) : floorY;
      return Number.isFinite(fy) ? fy : 0;
    };

    const pushOutOBB = (p, b) => {
      _obbLoc.copy(p).applyMatrix4(b.invMat);
      const c = b.center;
      const h = b.half;
      const hx = h.x + sk;
      const hy = h.y + sk;
      const hz = h.z + sk;
      const dx = _obbLoc.x - c.x;
      const dy = _obbLoc.y - c.y;
      const dz = _obbLoc.z - c.z;
      const px = hx - Math.abs(dx);
      const py = hy - Math.abs(dy);
      const pz = hz - Math.abs(dz);
      if (px > 0 && py > 0 && pz > 0) {
        const yBias = b.yBias !== undefined ? b.yBias : (Math.abs(dy) < h.y * 0.72 ? 0.09 : 0.0);
        if (px <= pz && px <= py + yBias) _obbLoc.x = c.x + (dx >= 0 ? hx : -hx);
        else if (pz <= py + yBias) _obbLoc.z = c.z + (dz >= 0 ? hz : -hz);
        else _obbLoc.y = c.y + (dy >= 0 ? hy : -hy);
        p.copy(_obbLoc).applyMatrix4(b.mat);
      }
    };

    const collidePointMask = (p, mask, upper) => {
      const list = mask === 1 ? sArmR : mask === 2 ? sArmL : (upper ? sTorsoUpper : sTorsoLower);
      for (let k = 0; k < list.length; k++) {
        const sp = list[k];
        const c = sp.c;
        const r = sp.r + sk;
        const dx = p.x - c.x;
        const dy = p.y - c.y;
        const dz = p.z - c.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-5) {
          const k2 = r / d;
          p.set(c.x + dx * k2, c.y + dy * k2, c.z + dz * k2);
        } else {
          p.set(c.x, c.y + r, c.z);
        }
      }
      if (mask === 0) {
        if (upper && chestOBB) pushOutOBB(p, chestOBB);
        if (!upper) {
          if (hipsOBB) pushOutOBB(p, hipsOBB);
          for (const b of legOBBs) pushOutOBB(p, b);
          for (const b of footOBBs) pushOutOBB(p, b);
        }
      } else if (mask === 1) {
        for (const b of armROBBs) pushOutOBB(p, b);
      } else if (mask === 2) {
        for (const b of armLOBBs) pushOutOBB(p, b);
      }
    };

    const pushCollisions = (includeMid = true) => {
      for (let i = 0; i < this.pts.length; i++) {
        if (!this.pinned[i]) {
          collidePointMask(this.pts[i], this.colMask[i], this.isUpperRow[i]);
          const floor = floorAt(this.pts[i].x, this.pts[i].z) + 0.018;
          if (this.pts[i].y < floor) this.pts[i].y = floor;
        }
      }
      if (includeMid) {
        for (const [ia, ib] of this.edges) {
          const fa = !this.pinned[ia] ? 1 : 0;
          const fb = !this.pinned[ib] ? 1 : 0;
          const free = fa + fb;
          if (!free) continue;
          const pa = this.pts[ia];
          const pb = this.pts[ib];
          _midTmp.set((pa.x + pb.x) * 0.5, (pa.y + pb.y) * 0.5, (pa.z + pb.z) * 0.5);
          _midBefore.copy(_midTmp);
          collidePointMask(_midTmp, Math.max(this.colMask[ia], this.colMask[ib]), this.isUpperRow[ia] || this.isUpperRow[ib]);
          _midDelta.subVectors(_midTmp, _midBefore);
          if (_midDelta.lengthSq() > 1e-10) {
            _midDelta.multiplyScalar((2 / free) * 0.78);
            if (fa) pa.add(_midDelta);
            if (fb) pb.add(_midDelta);
          }
        }
      }
    };

    if (!this.init) {
      this.snapToPose();
      return true;
    }

    const sub = 3;
    const iters = 6;
    const h = dt / sub;
    const gStep = -9.81 * h * h;
    const maxS = 1.45;
    const el = 0.80;
    const drag = Math.exp(-this.damping * h);
    const moveX = Number.isFinite(motionVelocity?.x) ? motionVelocity.x : 0;
    const moveZ = Number.isFinite(motionVelocity?.z) ? motionVelocity.z : 0;
    const moveSpeed = Math.hypot(moveX, moveZ);
    const moveForce = clamp((moveSpeed - 0.15) * 0.8, 0, 4.5);
    const moveDirX = moveSpeed > 1e-4 ? -moveX / moveSpeed : 0;
    const moveDirZ = moveSpeed > 1e-4 ? -moveZ / moveSpeed : 0;

    for (let s = 0; s < sub; s++) {
      this.time += h;
      for (let i = 0; i < this.pts.length; i++) {
        if (this.pinned[i]) {
          this.pts[i].copy(this.tgtW[i]);
          this.old[i].copy(this.tgtW[i]);
          continue;
        }
        const row = i < this.mainGridPointCount ? Math.floor(i / this.cols) : this.rows - 1;
        const col = i % this.cols;
        const hemFactor = i < this.mainGridPointCount
          ? clamp((row - 2) / Math.max(1, this.rows - 3), 0, 1)
          : 0.18;
        const p = this.pts[i];
        const o = this.old[i];
        let vx = (p.x - o.x) * drag;
        let vy = (p.y - o.y) * drag;
        let vz = (p.z - o.z) * drag;
        const vl = Math.hypot(vx, vy, vz);
        if (vl > 0.09) {
          const k = 0.09 / vl;
          vx *= k;
          vy *= k;
          vz *= k;
        }
        sampleClothWind(this.time, p, _windTmp);
        const movementFlutter = Math.sin(this.time * 8.5 + col * 0.55 + row * 0.32)
          * moveForce * hemFactor * 0.28;
        _windTmp.x += moveDirX * moveForce - moveDirZ * movementFlutter;
        _windTmp.z += moveDirZ * moveForce + moveDirX * movementFlutter;
        _windTmp.y += movementFlutter * 0.22;
        o.copy(p);
        p.x += vx + _windTmp.x * h * h * this.windScale;
        p.y += vy + gStep + _windTmp.y * h * h * this.windScale;
        p.z += vz + _windTmp.z * h * h * this.windScale;
      }

      for (let i = 0; i < this.pts.length; i++) {
        if (this.pinned[i]) continue;
        const k = Math.min(0.85, this.tetherK[i] * this.tetherScale);
        if (k <= 0) continue;
        const p = this.pts[i];
        const o = this.old[i];
        const g = this.tgtW[i];
        const dx = (g.x - p.x) * k;
        const dy = (g.y - p.y) * k;
        const dz = (g.z - p.z) * k;
        p.x += dx;
        p.y += dy;
        p.z += dz;
        o.x += dx * 0.85;
        o.y += dy * 0.85;
        o.z += dz * 0.85;
      }

      for (let it = 0; it < iters; it++) {
        for (let i = 0; i < this.pts.length; i++) {
          if (this.pinned[i]) this.pts[i].copy(this.tgtW[i]);
        }
        for (const con of this.constraints) {
          const paPin = this.pinned[con.a];
          const pbPin = this.pinned[con.b];
          if (paPin && pbPin) continue;
          const pa = this.pts[con.a];
          const pb = this.pts[con.b];
          const dx = pb.x - pa.x;
          const dy = pb.y - pa.y;
          const dz = pb.z - pa.z;
          const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (len < 1e-5) continue;

          const ratio = len / Math.max(1e-4, con.d);
          let target = con.d;
          let stiff;
          if (len >= con.d) {
            if (ratio > maxS) {
              target = con.d * maxS;
              stiff = 1;
            } else {
              stiff = con.stretch;
              if (con.elastic) {
                const t = Math.min(1, (ratio - 1) / (maxS - 1));
                stiff *= 1 - el * (1 - t * t);
              }
            }
          } else {
            stiff = con.compress;
          }

          const diff = ((len - target) / len) * stiff;
          if (paPin) {
            pb.set(pb.x - dx * diff, pb.y - dy * diff, pb.z - dz * diff);
          } else if (pbPin) {
            pa.set(pa.x + dx * diff, pa.y + dy * diff, pa.z + dz * diff);
          } else {
            const hd = diff * 0.5;
            pa.set(pa.x + dx * hd, pa.y + dy * hd, pa.z + dz * hd);
            pb.set(pb.x - dx * hd, pb.y - dy * hd, pb.z - dz * hd);
          }
        }
        if (it & 1) pushCollisions(it === iters - 1);
      }
    }
    return true;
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
// 3. ฟังก์ชันหลักสำหรับประกอบชุดคลุมด้านนอกทั้ง 7 แบบ
// ============================================================================
export function createOuterwear({
  outerwearId = 'celestial_xianxia_robe',
  joints,
  prof,
  mats,
  clothMat,
  root,
  parentGroup,
  team = 'specops'
}) {
  if (!outerwearId || outerwearId === 'none') {
    return {
      id: 'none',
      meta: null,
      coat: null,
      clothSheets: [],
      attachments: [],
      snapToPose() {},
      dispose() {}
    };
  }

  const spec = OUTERWEAR_SKINS[outerwearId] || OUTERWEAR_SKINS.abyss_hunter_coat;
  const pal = normalizePalette(mats?.pal, team);
  const mat = clothMat || createOuterwearClothMaterial(-2, 0.78, false);

  const darkGearMat = mats?.darkGear || new THREE.MeshStandardMaterial({ color: 0x131720, roughness: 0.56, metalness: 0.30 });
  const trimMat = mats?.trim || new THREE.MeshStandardMaterial({ color: pal.trim, roughness: 0.34, metalness: 0.42, emissive: pal.accent, emissiveIntensity: 0.16 });
  const goldMat = mats?.gold || new THREE.MeshStandardMaterial({ color: pal.gold, roughness: 0.25, metalness: 0.88 });

  const clothSheets = [];
  const attachments = [];
  const addAttachment = (parentBone, mesh) => {
    if (!parentBone) return mesh;
    parentBone.add(mesh);
    attachments.push(mesh);
    return mesh;
  };

  // สร้างผ้าคลุมฟิสิกซ์หลัก
  const coat = new OuterwearVerletCoat({
    joints,
    prof,
    mat,
    root,
    parentGroup,
    design: spec.id,
    pal
  });
  clothSheets.push(coat);

  // ชิ้นส่วนเกราะ & เครื่องประดับ 3D สุดเท่และแฟนตาซีประจำแต่ละชุด
  const id = spec.id;
  if (id === 'abyss_hunter_coat') {
    // 1. Abyssal Hunter Trench: เกราะไหล่เล็ก + เข็มกลัดปกตั้ง + เข็มขัดคาดเอว
    for (const sgn of [-1, 1]) {
      const pauldron = mkMesh(
        new THREE.BoxGeometry(0.085, 0.024, 0.11),
        darkGearMat,
        sgn * (prof.shoulderX + 0.012),
        prof.chestH - 0.012,
        0
      );
      pauldron.rotation.z = -sgn * 0.30;
      addAttachment(joints.chest, pauldron);
      addAttachment(
        joints.chest,
        mkMesh(new THREE.BoxGeometry(0.024, 0.018, 0.022), goldMat, sgn * 0.068, prof.chestH + 0.024, -0.088)
      );
    }
    addAttachment(
      joints.hips,
      mkMesh(new THREE.BoxGeometry(prof.pelvisW + 0.065, 0.028, prof.pelvisD + 0.062), darkGearMat, 0, 0.03, 0)
    );
  } else if (id === 'astral_valkyrie_mantle') {
    // 2. Astral Valkyrie Mantle: เกราะไหล่ปีกสีทอง + ครีบปีกสีทีม + อัญมณีกลางอก
    for (const sgn of [-1, 1]) {
      const wingPauldron = mkMesh(
        new THREE.BoxGeometry(0.11, 0.026, 0.13),
        goldMat,
        sgn * (prof.shoulderX + 0.024),
        prof.chestH - 0.005,
        0
      );
      wingPauldron.rotation.z = -sgn * 0.22;
      const fin = mkMesh(
        new THREE.BoxGeometry(0.065, 0.055, 0.018),
        trimMat,
        sgn * (prof.shoulderX + 0.068),
        prof.chestH + 0.022,
        0.02
      );
      fin.rotation.z = -sgn * 0.45;
      addAttachment(joints.chest, wingPauldron);
      addAttachment(joints.chest, fin);
    }
    addAttachment(
      joints.chest,
      mkMesh(new THREE.OctahedronGeometry(0.022, 0), trimMat, 0, prof.chestH + 0.018, -0.105)
    );
  } else if (id === 'cyber_ronin_haori') {
    // 3. Neo-Ronin Haori Coat: เชือกถัก Haori Himo คาดอก + เกราะไหล่ซามูไร Sode
    addAttachment(
      joints.chest,
      mkMesh(new THREE.BoxGeometry(0.11, 0.014, 0.014), goldMat, 0, prof.chestH * 0.72, -(prof.chestD * 0.50 + 0.044))
    );
    addAttachment(
      joints.chest,
      mkMesh(new THREE.SphereGeometry(0.018, 10, 8), trimMat, -0.055, prof.chestH * 0.72, -(prof.chestD * 0.50 + 0.044))
    );
    addAttachment(
      joints.chest,
      mkMesh(new THREE.SphereGeometry(0.018, 10, 8), trimMat, 0.055, prof.chestH * 0.72, -(prof.chestD * 0.50 + 0.044))
    );
    for (const sgn of [-1, 1]) {
      const sode = mkMesh(
        new THREE.BoxGeometry(0.024, 0.12, 0.12),
        darkGearMat,
        sgn * (prof.shoulderX + 0.068),
        prof.chestH - 0.065,
        0
      );
      sode.rotation.z = -sgn * 0.16;
      addAttachment(joints.chest, sode);
    }
  } else if (id === 'arcane_spellblade_coat') {
    // 4. Arcane Spellblade Coat: อัญมณีเวทมนตร์บนบ่า + เข็มขัดจอมเวทพร้อมตราเวทสีทอง
    for (const sgn of [-1, 1]) {
      addAttachment(
        joints.chest,
        mkMesh(new THREE.OctahedronGeometry(0.024, 0), trimMat, sgn * (prof.chestW * 0.42), prof.chestH + 0.016, -0.06)
      );
    }
    addAttachment(
      joints.waist,
      mkMesh(new THREE.CylinderGeometry(prof.waistW * 0.56, prof.pelvisW * 0.54, 0.045, 16), darkGearMat, 0, 0.03, 0)
    );
    addAttachment(
      joints.waist,
      mkMesh(new THREE.BoxGeometry(0.058, 0.052, 0.022), goldMat, 0, 0.03, -(prof.waistD * 0.56 + 0.012))
    );
  } else if (id === 'drake_rider_jacket') {
    // 5. Drake-Rider Cropped Jacket: เกราะไหล่ทรงสปอร์ต + ปลอกรัดข้อมือสีทอง
    for (const [sgn, elbowBone] of [[-1, joints.elbowL], [1, joints.elbowR]]) {
      const shCap = mkMesh(
        new THREE.SphereGeometry(prof.upperArmR * 1.45, 12, 10),
        darkGearMat,
        sgn * prof.shoulderX,
        prof.chestH - 0.045,
        0
      );
      shCap.scale.set(1.1, 0.75, 1.15);
      addAttachment(joints.chest, shCap);
      addAttachment(
        elbowBone,
        mkMesh(new THREE.CylinderGeometry(prof.forearmR * 1.32, prof.forearmR * 1.28, 0.045, 12), goldMat, 0, -prof.armL2 + 0.04, 0)
      );
    }
  } else if (id === 'seraph_asym_cloak') {
    // 6. Seraphim Asymmetrical Cloak: เข็มกลัดตราอัศวินไหล่ซ้าย + เกราะแขนซ้าย
    addAttachment(
      joints.chest,
      mkMesh(new THREE.CylinderGeometry(0.034, 0.034, 0.016, 16), goldMat, -prof.chestW * 0.44, prof.chestH + 0.012, -0.085)
    );
    addAttachment(
      joints.chest,
      mkMesh(new THREE.OctahedronGeometry(0.022, 0), trimMat, -prof.chestW * 0.44, prof.chestH + 0.022, -0.092)
    );
    addAttachment(
      joints.elbowL,
      mkMesh(new THREE.BoxGeometry(prof.forearmR * 2.3, 0.14, 0.028), darkGearMat, 0, -prof.armL2 * 0.50, -prof.forearmR * 1.1)
    );
  } else if (id === 'celestial_xianxia_robe') {
    // 7. Celestial Xianxia Cultivator Robe: เกราะไหล่ลายเมฆเซียน + ผ้าคาดเอวไหม + ป้ายหยกห้อยเอว + ผ้าแพรเซียนด้านหลัง
    for (const sgn of [-1, 1]) {
      const cloudGuard = mkMesh(
        new THREE.BoxGeometry(0.115, 0.022, 0.135),
        goldMat,
        sgn * (prof.shoulderX + 0.020),
        prof.chestH - 0.008,
        0
      );
      cloudGuard.rotation.z = -sgn * 0.25;
      const cloudGem = mkMesh(
        new THREE.OctahedronGeometry(0.020, 0),
        trimMat,
        sgn * (prof.shoulderX + 0.048),
        prof.chestH + 0.008,
        -0.045
      );
      // ผ้าแพรเซียนโค้งพาดไหล่ด้านหลัง (Celestial Silk Ribbon)
      const silkRibbon = mkMesh(
        new THREE.BoxGeometry(0.026, 0.42, 0.010),
        trimMat,
        sgn * (prof.shoulderX + 0.032),
        prof.chestH - 0.18,
        prof.chestD * 0.50 + 0.048
      );
      silkRibbon.rotation.z = sgn * 0.18;
      silkRibbon.rotation.x = 0.16;
      addAttachment(joints.chest, cloudGuard);
      addAttachment(joints.chest, cloudGem);
      addAttachment(joints.chest, silkRibbon);
    }
    // ผ้าคาดเอวจอมยุทธ์ + หัวเข็มขัดหยกทอง
    addAttachment(
      joints.waist,
      mkMesh(new THREE.CylinderGeometry(prof.waistW * 0.57, prof.pelvisW * 0.55, 0.068, 16), darkGearMat, 0, 0.035, 0)
    );
    addAttachment(
      joints.waist,
      mkMesh(new THREE.CylinderGeometry(prof.waistW * 0.58, prof.pelvisW * 0.56, 0.022, 16), goldMat, 0, 0.035, 0)
    );
    // ป้ายหยกเซียนห้อยเอวด้านซ้าย (Jade Talisman & Tassel)
    addAttachment(
      joints.hips,
      mkMesh(new THREE.BoxGeometry(0.036, 0.062, 0.014), trimMat, -prof.pelvisW * 0.52, -0.04, -0.065)
    );
    addAttachment(
      joints.hips,
      mkMesh(new THREE.CylinderGeometry(0.008, 0.014, 0.11, 8), goldMat, -prof.pelvisW * 0.52, -0.12, -0.065)
    );
  }

  return {
    id: spec.id,
    meta: spec,
    coat,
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