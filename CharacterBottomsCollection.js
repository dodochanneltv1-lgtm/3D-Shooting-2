import * as THREE from 'three';
import { beginClothStep, sampleClothWind, UnifiedVerletShirt } from './WearableClothSystem.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

const _obbLoc = V3();
const _midTmp = V3();
const _midBefore = V3();
const _midDelta = V3();
const _windTmp = V3();

// ============================================================================
// 1. รายการดีไซน์กางเกงและกระโปรงทั้งหมด (7 แบบ: กระโปรง 4 แบบ + กางเกง 3 แบบ)
// ============================================================================
export const BOTTOMS_SKINS = {
  cyber_pleated_skirt: {
    id: 'cyber_pleated_skirt',
    index: 1,
    type: 'skirt',
    name: 'Cyber Pleated Skirt',
    label: 'กระโปรงจีบสั้นเทคแวร์ + เข็มขัดยุทธวิธีและกระเป๋าข้าง'
  },
  valkyrie_battle_skirt: {
    id: 'valkyrie_battle_skirt',
    index: 2,
    type: 'skirt',
    name: 'Valkyrie Battle Skirt',
    label: 'กระโปรงนักรบแฟนตาซีเปิดหน้า + ชายยาวพริ้วด้านข้าง-หลัง + เกราะสะโพกทอง'
  },
  celestial_slit_skirt: {
    id: 'celestial_slit_skirt',
    index: 3,
    type: 'skirt',
    name: 'Celestial Xianxia Slit Skirt',
    label: 'กระโปรงยาวจอมยุทธ์/เซียนผ่าข้างคู่สูง + ผ้าคาดเอวไหมและพู่หยก'
  },
  arcane_asym_skirt: {
    id: 'arcane_asym_skirt',
    index: 4,
    type: 'skirt',
    name: 'Arcane Asymmetrical Skirt',
    label: 'กระโปรงเฉียงอสมมาตรจอมเวท + สายคาดทองและอัญมณีข้างเอว'
  },
  shadow_cargo_pants: {
    id: 'shadow_cargo_pants',
    index: 5,
    type: 'pants',
    name: 'Shadow Tactical Cargo Pants',
    label: 'กางเกงคาร์โก้ยุทธวิธีขาจั๊มพ์ + สายรัดต้นขาและสนับเข่า'
  },
  ronin_hakama_pants: {
    id: 'ronin_hakama_pants',
    index: 6,
    type: 'pants',
    name: 'Neo-Ronin Hakama Pants',
    label: 'กางเกงฮากามะซามูไร/จอมยุทธ์ขาบานพริ้วไหวตามจังหวะก้าว'
  },
  stride_cyber_shorts: {
    id: 'stride_cyber_shorts',
    index: 7,
    type: 'pants',
    name: 'Stride Cyber Shorts',
    label: 'กางเกงขาสั้นสปอร์ตไซเบอร์ + แถบสีทีมและสนับเข่ายุทธวิธี'
  }
};

export const BOTTOMS_SKIN_LIST = Object.values(BOTTOMS_SKINS);

/**
 * สร้างชุดสีสำหรับกางเกงและกระโปรง (รองรับทั้งโทนทีมและโทนแฟนตาซี)
 */
export function getBottomsPalette(team = 'specops') {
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
  const fallback = getBottomsPalette(team);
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

// ---------------------------------------------------------------------------
// 5. Outerwear compatibility + collection
// ---------------------------------------------------------------------------
export const OUTERWEAR_SKINS = {
  abyss_hunter_coat: { id: 'abyss_hunter_coat', index: 1, name: 'Abyssal Hunter Trench', label: 'โค้ทยาวนักล่าเปิดอก + ปกตั้ง', category: 'stylish', hasSleeves: true, isLongCoat: true },
  astral_valkyrie_mantle: { id: 'astral_valkyrie_mantle', index: 2, name: 'Astral Valkyrie Mantle', label: 'ผ้าคลุมไหล่แฟนตาซี + ปีกชายผ้า', category: 'fantasy', hasSleeves: false, isLongCoat: true },
  cyber_ronin_haori: { id: 'cyber_ronin_haori', index: 3, name: 'Neo-Ronin Haori Coat', label: 'เสื้อคลุมฮาโอริซามูไรแขนกว้าง', category: 'stylish', hasSleeves: true, isLongCoat: false },
  arcane_spellblade_coat: { id: 'arcane_spellblade_coat', index: 4, name: 'Arcane Spellblade Coat', label: 'เสื้อคลุมจอมเวทชายแฉก', category: 'fantasy', hasSleeves: true, isLongCoat: true },
  drake_rider_jacket: { id: 'drake_rider_jacket', index: 5, name: 'Drake-Rider Cropped Jacket', label: 'แจ็คเก็ตสั้นไหล่เกราะปกสูง', category: 'stylish', hasSleeves: true, isLongCoat: false },
  seraph_asym_cloak: { id: 'seraph_asym_cloak', index: 6, name: 'Seraphim Asymmetrical Cloak', label: 'ผ้าคลุมเฉียงอัศวินรัตติกาล', category: 'fantasy', hasSleeves: false, isLongCoat: true },
  celestial_xianxia_robe: { id: 'celestial_xianxia_robe', index: 7, name: 'Celestial Xianxia Cultivator Robe', label: 'ชุดคลุมจอมยุทธ์เซียนกระบี่', category: 'fantasy', hasSleeves: true, isLongCoat: true, isFloorLength: true }
};

export const OUTERWEAR_SKIN_LIST = Object.values(OUTERWEAR_SKINS);

let _outerwearBumpQuality = 'high';
export function setOuterwearTextureQuality(quality = 'high') {
  _outerwearBumpQuality = ['low', 'mid', 'high'].includes(quality) ? quality : 'high';
}

export function createOuterwearClothMaterial(polygonOffsetFactor = -2, roughness = 0.78, wireframe = false) {
  const size = _outerwearBumpQuality === 'low' ? 64 : (_outerwearBumpQuality === 'mid' ? 128 : 256);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const weave = Math.sin(x * Math.PI / 8) * 7 + Math.cos(y * Math.PI / 8) * 7;
      const h = Math.round(128 + weave);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = h;
      data[i + 3] = 255;
    }
  }
  const bumpMap = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 3);
  bumpMap.needsUpdate = true;
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness,
    metalness: 0.06,
    bumpMap,
    bumpScale: 0.030,
    side: THREE.DoubleSide,
    vertexColors: true,
    wireframe,
    polygonOffset: true,
    polygonOffsetFactor,
    polygonOffsetUnits: polygonOffsetFactor
  });
}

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
    return { id: 'none', meta: null, coat: null, clothSheets: [], attachments: [], snapToPose() {}, dispose() {} };
  }
  const spec = OUTERWEAR_SKINS[outerwearId] || OUTERWEAR_SKINS.abyss_hunter_coat;
  const pal = mats?.pal || { base: team === 'blue' ? 0x1e3a6e : team === 'red' ? 0x6e1b24 : 0x1e293b, dark: 0x111827, trim: team === 'blue' ? 0x60a5fa : team === 'red' ? 0xf87171 : 0x38bdf8, accent: 0x22d3ee };
  const mat = clothMat || createOuterwearClothMaterial(-2, 0.78, false);
  const coat = new UnifiedVerletShirt({
    joints: { ...joints, chest: joints.chest, hips: joints.hips },
    prof,
    mat,
    root,
    parentGroup,
    sleeveStyle: spec.hasSleeves ? 'long' : 'none',
    openFront: true,
    isLongCoat: !!spec.isLongCoat,
    hasSkirt: false,
    hasArmor: false,
    baseHex: pal.base,
    trimHex: pal.trim,
    loose: 0.035,
    clothRole: 'coat',
    renderOrder: 4
  });
  coat.skin = spec.isFloorLength ? 0.040 : 0.032;
  const attachments = [];
  for (const sgn of [-1, 1]) {
    const pauldron = mkMesh(
      new THREE.BoxGeometry(0.075, 0.028, 0.105),
      mats?.darkGear || new THREE.MeshStandardMaterial({ color: pal.dark, roughness: 0.58, metalness: 0.24 }),
      sgn * (prof.shoulderX + 0.018),
      prof.chestH - 0.018,
      0
    );
    pauldron.rotation.z = -sgn * 0.20;
    joints.chest.add(pauldron);
    attachments.push(pauldron);
  }
  const clothSheets = [coat];
  return {
    id: spec.id,
    meta: spec,
    coat,
    clothSheets,
    attachments,
    snapToPose() { for (const sh of clothSheets) sh.snapToPose(); },
    dispose() {
      for (const sh of clothSheets) sh.dispose();
      for (const m of attachments) {
        if (m.parent) m.parent.remove(m);
        if (m.geometry) m.geometry.dispose();
      }
    }
  };
}

function createDefaultFabricBumpMap() {
  const size = _bottomsBumpQuality === 'low' ? 64 : (_bottomsBumpQuality === 'mid' ? 128 : 256);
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

let _bottomsBumpQuality = 'high';
let _sharedBottomsBumpMap = null;

export function setBottomsTextureQuality(quality = 'high') {
  const next = ['low', 'mid', 'high'].includes(quality) ? quality : 'high';
  if (_bottomsBumpQuality === next && _sharedBottomsBumpMap) return;
  _bottomsBumpQuality = next;
  if (_sharedBottomsBumpMap) {
    _sharedBottomsBumpMap.dispose();
    _sharedBottomsBumpMap = null;
  }
}

/**
 * สร้าง Material สำหรับผ้ากางเกงและกระโปรงฟิสิกซ์
 * ใช้ polygonOffsetFactor = -2 เพื่อซ้อนทับบนชายเสื้อด้านใน (factor = -1) ได้อย่างคมชัด
 */
export function createBottomsClothMaterial(polygonOffsetFactor = -2, roughness = 0.80, wireframe = false) {
  if (!_sharedBottomsBumpMap) _sharedBottomsBumpMap = createDefaultFabricBumpMap();
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness,
    metalness: 0.05,
    bumpMap: _sharedBottomsBumpMap,
    bumpScale: 0.028,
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
 * สร้างลูกบอลชนตลอดแนวสะโพก-ต้นขา-เข่า-หน้าแข้ง-เท้า
 * เพื่อป้องกันไม่ให้ชายกระโปรงและขากางเกงทะลุขาเวลาวิ่ง กระโดด หรือนั่งย่อ
 */
export function buildBottomsLegSpheres(joints, prof) {
  const spheres = [];
  for (const side of ['L', 'R']) {
    const tag = side === 'L' ? 'legL' : 'legR';
    const hp = joints['hip' + side];
    const kn = joints['knee' + side];
    const ft = joints['foot' + side];
    if (!hp || !kn) continue;

    spheres.push(
      { c: hp.localToWorld(V3(0, 0, 0)), r: prof.thighR * 1.02, tag },
      { c: hp.localToWorld(V3(0, -prof.thighL * 0.20, 0)), r: prof.thighR * 0.99, tag },
      { c: hp.localToWorld(V3(0, -prof.thighL * 0.40, 0)), r: prof.thighR * 0.96, tag },
      { c: hp.localToWorld(V3(0, -prof.thighL * 0.60, 0)), r: prof.thighR * 0.92, tag },
      { c: hp.localToWorld(V3(0, -prof.thighL * 0.80, 0)), r: prof.thighR * 0.88, tag },
      { c: kn.localToWorld(V3(0, 0, 0)), r: prof.shinR * 1.15, tag },
      { c: kn.localToWorld(V3(0, -prof.shinL * 0.25, 0)), r: prof.shinR * 1.02, tag },
      { c: kn.localToWorld(V3(0, -prof.shinL * 0.50, 0)), r: prof.shinR * 0.94, tag },
      { c: kn.localToWorld(V3(0, -prof.shinL * 0.75, 0)), r: prof.shinR * 0.88, tag }
    );
    if (ft) {
      spheres.push({ c: ft.localToWorld(V3(0, -0.02, -0.04)), r: prof.shinR * 0.95, tag });
    }
  }
  return spheres;
}

// ============================================================================
// 2. ระบบผ้าฟิสิกซ์กระโปรง 4 ดีไซน์ (VerletSkirt)
// ============================================================================
export class VerletSkirt {
  constructor({ joints, prof, mat, root, parentGroup, design = 'cyber_pleated_skirt', pal }) {
    this.joints = joints;
    this.prof = prof;
    this.root = root;
    this.parentGroup = parentGroup;
    this.design = design;
    this.skin = 0.020;
    this.windScale = 0.95;
    this.init = false;
    this.time = Math.random() * 10;
    this._stepAccumulator = 0;

    this._rootInverse = new THREE.Matrix4();
    this._syncLocal = V3();
    this._prevInvHips = new THREE.Matrix4();
    this._deltaHips = new THREE.Matrix4();
    this._tmpV = V3();

    const p = normalizePalette(pal);

    root.updateMatrixWorld(true);
    joints.hips.updateWorldMatrix(true, false);
    joints.waist.updateWorldMatrix(true, false);
    const invHips = new THREE.Matrix4().copy(joints.hips.matrixWorld).invert();
    const invWaist = new THREE.Matrix4().copy(joints.waist.matrixWorld).invert();

    const SCOLS = 32; // รอบเอว 32 จุด (c=0 หลัง, c=8 ขวา, c=16 หน้า, c=24 ซ้าย)
    const isPleated = design === 'cyber_pleated_skirt';
    const isBattle = design === 'valkyrie_battle_skirt';
    const isXianxia = design === 'celestial_slit_skirt';
    const isAsym = design === 'arcane_asym_skirt';

    const SROWS = isPleated ? 7 : isAsym ? 9 : isBattle ? 10 : 12;
    const maxLen = isPleated ? 0.36 : isAsym ? 0.62 : isBattle ? 0.66 : 0.88;

    const cBase = new THREE.Color(p.base);
    const cDark = new THREE.Color(p.dark);
    const cTrim = new THREE.Color(p.trim);
    const cAcc = new THREE.Color(p.accent);
    const cGold = new THREE.Color(p.gold);

    const restHips = [];
    const restWaist = [];
    const waistBlend = [];
    const tetherK = [];
    const pinned = [];
    const vertColor = [];

    const addVert = (ptHips, wBl, tK, isPin, col) => {
      const idx = restHips.length;
      const wPos = ptHips.clone().applyMatrix4(joints.hips.matrixWorld);
      restHips.push(wPos.clone().applyMatrix4(invHips));
      restWaist.push(wBl > 0 ? wPos.clone().applyMatrix4(invWaist) : V3());
      waistBlend.push(wBl);
      tetherK.push(tK);
      pinned.push(isPin);
      vertColor.push(col);
      return idx;
    };

    const waistRx = prof.pelvisW * 0.49 + 0.018;
    const waistRz = prof.pelvisD * 0.49 + 0.018;
    const grid = Array.from({ length: SROWS }, () => new Array(SCOLS).fill(null));

    for (let r = 0; r < SROWS; r++) {
      const u = r / (SROWS - 1); // 0 = ขอบเอว, 1 = ชายกระโปรง
      for (let c = 0; c < SCOLS; c++) {
        const a = (c / SCOLS) * Math.PI * 2;
        const sinA = Math.sin(a); // +1 = Right (+X), -1 = Left (-X)
        const cosA = Math.cos(a); // +1 = Back (+Z), -1 = Front (-Z)

        let drop = u * maxLen;
        if (isAsym) {
          // กระโปรงเฉียงอสมมาตร: ฝั่งขวาสั้น ฝั่งซ้ายและหลังยาวเฉียงลง
          const diag = clamp((-sinA * 0.5 + cosA * 0.3 + 0.5), 0, 1);
          drop = u * (0.28 + diag * 0.38);
        } else if (isBattle && r >= 2) {
          // กระโปรงนักรบแฟนตาซี: ด้านข้าง-หลังยาวเป็นปีกชายผ้า
          const sideBack = clamp(cosA * 0.45 + Math.abs(sinA) * 0.55, 0, 1);
          drop = u * (0.32 + sideBack * 0.36);
        }

        const y = 0.065 - drop;
        const flare = isPleated
          ? u * 0.11
          : isBattle
          ? u * 0.18
          : isXianxia
          ? u * 0.25
          : u * 0.16;

        // จีบกระโปรง (Accordion Pleats) สำหรับ Cyber Pleated Skirt
        const pleatOffset = isPleated
          ? Math.cos(c * Math.PI) * 0.013 * Math.sin(u * Math.PI * 0.85)
          : isXianxia
          ? Math.sin(a * 8) * 0.008 * u
          : 0;

        const rx = waistRx + flare * 1.12 + pleatOffset;
        const rzF = waistRz + flare * 0.96 + pleatOffset;
        const rzB = waistRz + flare * (isXianxia ? 1.32 : 1.18) + pleatOffset;

        const sx = Math.sin(a);
        const cz = Math.cos(a);
        const pow = 0.76;
        const x = Math.sign(sx) * Math.pow(Math.abs(sx), pow) * rx;
        const z = Math.sign(cz) * Math.pow(Math.abs(cz), pow) * (cz < 0 ? rzF : rzB);

        const wBl = r === 0 ? 0.55 : r === 1 ? 0.25 : 0;
        const tK = r === 0 ? 1.0 : r === 1 ? 0.58 : Math.max(0.035, 0.34 * Math.pow(1 - u, 1.35));

        // ลงสี Vertex Color
        const col = cBase.clone();
        const isHem = r === SROWS - 1 || r === SROWS - 2;
        if (isPleated) {
          if (r === 0) col.copy(cDark);
          else if (isHem) col.copy(cTrim);
          else if (c % 2 === 1) col.lerp(cDark, 0.52);
        } else if (isBattle) {
          if (r === 0 || isHem) col.copy(cGold);
          else if (Math.abs(sinA) > 0.75) col.copy(cTrim);
          else col.lerp(cDark, 0.35);
        } else if (isXianxia) {
          if (r === 0 || isHem) col.copy(cGold);
          else if (r === SROWS - 3) col.copy(cTrim);
          else if (c % 4 === 0 && r >= 3) col.lerp(cAcc, 0.40);
        } else if (isAsym) {
          if (r === 0) col.copy(cGold);
          else if (isHem) col.copy(cAcc);
          else if (sinA < 0) col.lerp(cDark, 0.45);
        }

        grid[r][c] = addVert(V3(x, y, z), wBl, tK, r === 0, col);
      }
    }

    const indices = [];
    const edges = [];
    const constraints = [];
    const edgeSet = new Set();

    const addEdge = (a, b, stretch, compress, elastic = true) => {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const key = lo * 4096 + hi;
      if (edgeSet.has(key)) return;
      edgeSet.add(key);
      const d = restHips[a].distanceTo(restHips[b]);
      if (d > 1e-4) {
        constraints.push({ a, b, d, stretch, compress, elastic });
        edges.push([a, b]);
      }
    };

    const addQuad = (a, b, c0, d) => {
      indices.push(a, c0, b, b, c0, d);
      addEdge(a, c0, 0.92, 0.55, true);
      addEdge(b, d, 0.92, 0.55, true);
      addEdge(a, b, 0.86, 0.30, true);
      addEdge(c0, d, 0.86, 0.30, true);
      addEdge(a, d, 0.28, 0.05, false);
      addEdge(b, c0, 0.28, 0.05, false);
    };

    for (let r = 0; r < SROWS - 1; r++) {
      for (let c = 0; c < SCOLS; c++) {
        // Keep the decorative slits open high on the leg, but close them near the hem to cover footwear.
        if (isBattle && r >= 1 && r < SROWS - 5 && (c === 15 || c === 16)) continue;
        if (isXianxia && r >= 3 && r < SROWS - 5 && (c === 8 || c === 24)) continue;

        const c1 = (c + 1) % SCOLS;
        addQuad(grid[r][c], grid[r][c1], grid[r + 1][c], grid[r + 1][c1]);
      }
    }

    // Vertical bending springs เพื่อคงทรงจีบและชายกระโปรงไม่ให้พับหัก
    for (let r = 0; r < SROWS - 2; r++) {
      for (let c = 0; c < SCOLS; c++) {
        addEdge(grid[r][c], grid[r + 2][c], 0.14, 0.07, false);
      }
    }

    this.restHips = restHips;
    this.restWaist = restWaist;
    this.waistBlend = waistBlend;
    this.tetherK = tetherK;
    this.pinned = pinned;
    this.edges = edges;
    this.constraints = constraints;
    this.pts = restHips.map(() => V3());
    this.old = restHips.map(() => V3());
    this.tgtW = restHips.map(() => V3());

    this.posAttr = new THREE.BufferAttribute(new Float32Array(restHips.length * 3), 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', this.posAttr);

    const colArr = new Float32Array(restHips.length * 3);
    for (let i = 0; i < vertColor.length; i++) {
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
      this.old[i].x -= ix * 0.022;
      this.old[i].y -= iy * 0.015;
      this.old[i].z -= iz * 0.025;
    }
  }

  _computeTargets() {
    this.joints.hips.updateWorldMatrix(true, false);
    this.joints.waist.updateWorldMatrix(true, false);
    const mH = this.joints.hips.matrixWorld;
    const mW = this.joints.waist.matrixWorld;
    for (let i = 0; i < this.pts.length; i++) {
      this.tgtW[i].copy(this.restHips[i]).applyMatrix4(mH);
      const bl = this.waistBlend[i];
      if (bl > 0) {
        this._tmpV.copy(this.restWaist[i]).applyMatrix4(mW);
        this.tgtW[i].lerp(this._tmpV, bl);
      }
    }
    return mH;
  }

  snapToPose() {
    this.root.updateMatrixWorld(true);
    const mH = this._computeTargets();
    for (let i = 0; i < this.pts.length; i++) {
      this.pts[i].copy(this.tgtW[i]);
      this.old[i].copy(this.tgtW[i]);
    }
    this._prevInvHips.copy(mH).invert();
    this.init = true;
    this.syncVisuals();
  }

  step(dt, spheres = [], floorY = 0, bodyOBBs = [], forceStep = false) {
    const accumulatedDt = beginClothStep(this, dt, forceStep);
    if (accumulatedDt === null) return false;
    dt = accumulatedDt;
    if (!Array.isArray(bodyOBBs)) bodyOBBs = [];
    const mH = this._computeTargets();
    if (!this.init) {
      this.snapToPose();
      return true;
    }

    this._deltaHips.multiplyMatrices(mH, this._prevInvHips);
    for (let i = 0; i < this.pts.length; i++) {
      if (this.pinned[i]) continue;
      this.pts[i].applyMatrix4(this._deltaHips);
      this.old[i].applyMatrix4(this._deltaHips);
    }
    this._prevInvHips.copy(mH).invert();

    // หาก spheres ยังไม่มีข้อมูลลูกบอลช่วงขา ให้สร้างอัตโนมัติเพื่อกันขาทะลุทันที
    let hasLegSpheres = false;
    for (let i = 0; i < spheres.length; i++) {
      if (spheres[i].tag === 'legL' || spheres[i].tag === 'legR') {
        hasLegSpheres = true;
        break;
      }
    }
    const activeSpheres = hasLegSpheres ? spheres : spheres.concat(buildBottomsLegSpheres(this.joints, this.prof));

    const legSpheres = activeSpheres.filter(s => s.tag === 'legL' || s.tag === 'legR' || s.tag === 'tightPelvis');
    const hipsOBB = bodyOBBs.find(b => b.tag === 'hips');
    const legROBBs = bodyOBBs.filter(b => b.tag === 'legR');
    const legLOBBs = bodyOBBs.filter(b => b.tag === 'legL');
    const footOBBs = bodyOBBs.filter(b => b.isFoot);
    const sk = this.skin;

    const collidePoint = (p) => {
      for (let k = 0; k < legSpheres.length; k++) {
        const sp = legSpheres[k];
        const c = sp.c;
        const r = sp.r + sk;
        const dx = p.x - c.x;
        const dy = p.y - c.y;
        const dz = p.z - c.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < r * r) {
          const d = Math.sqrt(d2);
          if (d > 1e-5) {
            const f = r / d;
            p.set(c.x + dx * f, c.y + dy * f, c.z + dz * f);
          } else {
            p.set(c.x, c.y, c.z - r);
          }
        }
      }
      if (hipsOBB) {
        _obbLoc.copy(p).applyMatrix4(hipsOBB.invMat);
        const c = hipsOBB.center;
        const h = hipsOBB.half;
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
          if (px <= pz) _obbLoc.x = c.x + (dx >= 0 ? hx : -hx);
          else _obbLoc.z = c.z + (dz >= 0 ? hz : -hz);
          p.copy(_obbLoc).applyMatrix4(hipsOBB.mat);
        }
      }
      for (const legOBB of legROBBs.concat(legLOBBs)) {
        _obbLoc.copy(p).applyMatrix4(legOBB.invMat);
        const c = legOBB.center, h = legOBB.half;
        const hx = h.x + sk, hy = h.y + sk, hz = h.z + sk;
        const dx = _obbLoc.x - c.x, dy = _obbLoc.y - c.y, dz = _obbLoc.z - c.z;
        const px = hx - Math.abs(dx), py = hy - Math.abs(dy), pz = hz - Math.abs(dz);
        if (px > 0 && py > 0 && pz > 0) {
          if (px <= pz) _obbLoc.x = c.x + (dx >= 0 ? hx : -hx);
          else _obbLoc.z = c.z + (dz >= 0 ? hz : -hz);
          p.copy(_obbLoc).applyMatrix4(legOBB.mat);
        }
      }
      for (const footOBB of footOBBs) {
        _obbLoc.copy(p).applyMatrix4(footOBB.invMat);
        const c = footOBB.center, h = footOBB.half;
        const hx = h.x + sk, hy = h.y + sk, hz = h.z + sk;
        const dx = _obbLoc.x - c.x, dy = _obbLoc.y - c.y, dz = _obbLoc.z - c.z;
        const px = hx - Math.abs(dx), py = hy - Math.abs(dy), pz = hz - Math.abs(dz);
        if (px > 0 && py > 0 && pz > 0) {
          if (px <= pz && px <= py) _obbLoc.x = c.x + (dx >= 0 ? hx : -hx);
          else if (pz <= py) _obbLoc.z = c.z + (dz >= 0 ? hz : -hz);
          else _obbLoc.y = c.y + (dy >= 0 ? hy : -hy);
          p.copy(_obbLoc).applyMatrix4(footOBB.mat);
        }
      }
      const fy = typeof floorY === 'function' ? floorY(p.x, p.z) : floorY;
      if (p.y < (Number.isFinite(fy) ? fy + 0.018 : 0.018)) p.y = Number.isFinite(fy) ? fy + 0.018 : 0.018;
    };

    const pushCollisions = (includeMid = true) => {
      for (let i = 0; i < this.pts.length; i++) {
        if (!this.pinned[i]) collidePoint(this.pts[i]);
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
          collidePoint(_midTmp);
          _midDelta.subVectors(_midTmp, _midBefore);
          if (_midDelta.lengthSq() > 1e-10) {
            _midDelta.multiplyScalar((2 / free) * 0.80);
            if (fa) pa.add(_midDelta);
            if (fb) pb.add(_midDelta);
          }
        }
      }
    };

    const sub = 3;
    const iters = 6;
    const h = dt / sub;
    const gStep = -9.81 * h * h;
    const drag = Math.exp(-2.6 * h);
    const maxS = 1.45;
    const el = 0.80;

    for (let s = 0; s < sub; s++) {
      this.time += h;
      for (let i = 0; i < this.pts.length; i++) {
        if (this.pinned[i]) {
          this.pts[i].copy(this.tgtW[i]);
          this.old[i].copy(this.tgtW[i]);
          continue;
        }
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
        o.copy(p);
        p.x += vx + _windTmp.x * h * h * this.windScale;
        p.y += vy + gStep + _windTmp.y * h * h * this.windScale;
        p.z += vz + _windTmp.z * h * h * this.windScale;

        const k = this.tetherK[i];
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
    const inv = this._rootInverse.copy(this.root.matrixWorld).invert();
    const loc = this._syncLocal;
    const arr = this.posAttr.array;
    for (let i = 0; i < this.pts.length; i++) {
      loc.copy(this.pts[i]).applyMatrix4(inv);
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
// 3. ระบบผ้าฟิสิกซ์กางเกง 3 ดีไซน์ ขยับตามเข่าและสะโพก (VerletPants)
// ============================================================================
export class VerletPants {
  constructor({ joints, prof, mat, root, parentGroup, design = 'shadow_cargo_pants', pal }) {
    this.joints = joints;
    this.prof = prof;
    this.root = root;
    this.parentGroup = parentGroup;
    this.design = design;

    const isHakama = design === 'ronin_hakama_pants';
    const isShorts = design === 'stride_cyber_shorts';
    this.skin = isHakama ? 0.020 : 0.015;
    this.windScale = isHakama ? 0.65 : isShorts ? 0.07 : 0.20;
    this.init = false;
    this.time = Math.random() * 10;
    this._stepAccumulator = 0;

    this._rootInverse = new THREE.Matrix4();
    this._syncLocal = V3();
    this._tmpV = V3();
    this._prevInv = {
      hips: new THREE.Matrix4(),
      hipL: new THREE.Matrix4(),
      kneeL: new THREE.Matrix4(),
      hipR: new THREE.Matrix4(),
      kneeR: new THREE.Matrix4()
    };
    this._delta = {
      hips: new THREE.Matrix4(),
      hipL: new THREE.Matrix4(),
      kneeL: new THREE.Matrix4(),
      hipR: new THREE.Matrix4(),
      kneeR: new THREE.Matrix4()
    };

    const p = normalizePalette(pal);

    root.updateMatrixWorld(true);
    for (const k of ['hips', 'hipL', 'kneeL', 'hipR', 'kneeR']) {
      joints[k].updateWorldMatrix(true, false);
    }

    const invMat = {
      hips: new THREE.Matrix4().copy(joints.hips.matrixWorld).invert(),
      hipL: new THREE.Matrix4().copy(joints.hipL.matrixWorld).invert(),
      kneeL: new THREE.Matrix4().copy(joints.kneeL.matrixWorld).invert(),
      hipR: new THREE.Matrix4().copy(joints.hipR.matrixWorld).invert(),
      kneeR: new THREE.Matrix4().copy(joints.kneeR.matrixWorld).invert()
    };

    const cBase = new THREE.Color(p.base);
    const cDark = new THREE.Color(p.dark);
    const cTrim = new THREE.Color(p.trim);
    const cGold = new THREE.Color(p.gold);

    const restA = [];
    const restB = [];
    const boneA = [];
    const boneB = [];
    const blendB = [];
    const deltaBone = [];
    const tetherK = [];
    const colMask = [];
    const pinned = [];
    const vertColor = [];

    const addVert = (ptHips, bA, bB, blB, dBone, tK, mask, isPin, col) => {
      const idx = restA.length;
      const wPos = ptHips.clone().applyMatrix4(joints.hips.matrixWorld);
      restA.push(wPos.clone().applyMatrix4(invMat[bA]));
      restB.push(blB > 0 && bB ? wPos.clone().applyMatrix4(invMat[bB]) : V3());
      boneA.push(bA);
      boneB.push(bB);
      blendB.push(blB);
      deltaBone.push(dBone);
      tetherK.push(tK);
      colMask.push(mask);
      pinned.push(isPin);
      vertColor.push(col);
      return idx;
    };

    const indices = [];
    const edgeSet = new Set();
    const surfaceEdgeSet = new Set();
    const surfaceEdges = [];
    const constraints = [];
    const addSurfaceEdge = (a, b) => {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      const key = lo * 4096 + hi;
      if (surfaceEdgeSet.has(key)) return;
      surfaceEdgeSet.add(key);
      surfaceEdges.push([a, b]);
    };

    const addEdge = (a, b, s) => {
      const key = Math.min(a, b) * 4096 + Math.max(a, b);
      if (edgeSet.has(key)) return;
      edgeSet.add(key);
      const wa = restA[a].clone().applyMatrix4(joints[boneA[a]].matrixWorld);
      const wb = restA[b].clone().applyMatrix4(joints[boneA[b]].matrixWorld);
      const d = wa.distanceTo(wb);
      if (d > 1e-4) constraints.push({ a, b, d, s });
    };

    const addQuad = (a, b, c0, d, sV = 0.90, sH = 0.85) => {
      indices.push(a, c0, b, b, c0, d);
      addSurfaceEdge(a, b);
      addSurfaceEdge(b, d);
      addSurfaceEdge(d, c0);
      addSurfaceEdge(c0, a);
      addEdge(a, c0, sV);
      addEdge(b, d, sV);
      addEdge(a, b, sH);
      addEdge(c0, d, sH);
      addEdge(a, d, 0.25);
      addEdge(b, c0, 0.25);
    };

    // 1) ส่วนสะโพก (Pelvis / Hip Yoke)
    const PCOLS = 24;
    const PROWS = 4;
    const pY = [0.068, 0.015, -0.042, -0.092];
    const pGrid = Array.from({ length: PROWS }, () => new Array(PCOLS).fill(null));

    for (let r = 0; r < PROWS; r++) {
      const u = r / (PROWS - 1);
      const rx = prof.pelvisW * 0.49 + 0.018 + (isHakama ? u * 0.032 : 0.004);
      const rz = prof.pelvisD * 0.49 + 0.018 + (isHakama ? u * 0.036 : 0.004);
      for (let c = 0; c < PCOLS; c++) {
        const a = (c / PCOLS) * Math.PI * 2;
        const sx = Math.sin(a);
        const cz = Math.cos(a);
        const pow = 0.68;
        const x = Math.sign(sx) * Math.pow(Math.abs(sx), pow) * rx;
        let z = Math.sign(cz) * Math.pow(Math.abs(cz), pow) * rz;

        // บีบช่วงเป้ากางเกง (c=0 หลังกลาง, c=12 หน้ากลาง) เข้าด้านในที่แถวล่างสุด
        if (r === PROWS - 1 && (c === 0 || c === 12)) {
          z *= 0.48;
        }

        const col = cBase.clone();
        if (r === 0) col.copy(isHakama ? cGold : cDark);
        else if (isShorts && (c === 6 || c === 18)) col.copy(cTrim);

        pGrid[r][c] = addVert(V3(x, pY[r], z), 'hips', null, 0, 'hips', r === 0 ? 1.0 : 0.62, 0, r === 0, col);
      }
    }

    for (let r = 0; r < PROWS - 1; r++) {
      for (let c = 0; c < PCOLS; c++) {
        const c1 = (c + 1) % PCOLS;
        addQuad(pGrid[r][c], pGrid[r][c1], pGrid[r + 1][c], pGrid[r + 1][c1]);
      }
    }

    // เชื่อมเป้ากางเกงหน้า-หลัง (Crotch Bridge)
    addQuad(pGrid[PROWS - 1][23], pGrid[PROWS - 1][1], pGrid[PROWS - 1][13], pGrid[PROWS - 1][11], 0.90, 0.90);

    // 2) สร้างขากางเกงซ้าย-ขวา (Trouser Legs) เชื่อมต่อจากวงเปิดสะโพก
    const ringR0 = [
      pGrid[3][6], pGrid[3][5], pGrid[3][4], pGrid[3][3], pGrid[3][2], pGrid[3][1],
      pGrid[3][11], pGrid[3][10], pGrid[3][9], pGrid[3][8], pGrid[3][7]
    ];
    const ringL0 = [
      pGrid[3][18], pGrid[3][19], pGrid[3][20], pGrid[3][21], pGrid[3][22], pGrid[3][23],
      pGrid[3][13], pGrid[3][14], pGrid[3][15], pGrid[3][16], pGrid[3][17]
    ];
    const LCOLS = ringR0.length; // 11

    const buildTrouserLeg = (side, topRing) => {
      const isR = side === 'R';
      const sx = isR ? 1 : -1;
      const hipBone = isR ? 'hipR' : 'hipL';
      const kneeBone = isR ? 'kneeR' : 'kneeL';
      const mask = isR ? 1 : 2;
      const hipX = sx * prof.hipX;
      const hipY0 = -0.03;

      let legSpecs;
      if (isShorts) {
        legSpecs = [
          { y: -prof.thighL * 0.14, r: prof.thighR * 1.12 + 0.016, bA: hipBone, bB: null, bl: 0, dB: hipBone, tK: 0.56 },
          { y: -prof.thighL * 0.34, r: prof.thighR * 1.06 + 0.015, bA: hipBone, bB: null, bl: 0, dB: hipBone, tK: 0.48 },
          { y: -prof.thighL * 0.52, r: prof.thighR * 1.02 + 0.015, bA: hipBone, bB: null, bl: 0, dB: hipBone, tK: 0.42 }
        ];
      } else if (isHakama) {
        // กางเกงฮากามะขาบานพริ้วไหวตามจังหวะก้าว
        legSpecs = [
          { y: -prof.thighL * 0.16, r: prof.thighR * 1.48, bA: hipBone, bB: null, bl: 0, dB: hipBone, tK: 0.48 },
          { y: -prof.thighL * 0.45, r: prof.thighR * 1.68, bA: hipBone, bB: null, bl: 0, dB: hipBone, tK: 0.36 },
          { y: -prof.thighL * 0.78, r: prof.thighR * 1.85, bA: hipBone, bB: kneeBone, bl: 0.25, dB: hipBone, tK: 0.28 },
          { y: -prof.thighL, r: prof.shinR * 2.25, bA: hipBone, bB: kneeBone, bl: 0.65, dB: kneeBone, tK: 0.22 },
          { y: -prof.thighL - prof.shinL * 0.32, r: prof.shinR * 2.40, bA: kneeBone, bB: null, bl: 0, dB: kneeBone, tK: 0.16 },
          { y: -prof.thighL - prof.shinL * 0.65, r: prof.shinR * 2.55, bA: kneeBone, bB: null, bl: 0, dB: kneeBone, tK: 0.11 },
          { y: -prof.thighL - prof.shinL + 0.025, r: prof.shinR * 2.68, bA: kneeBone, bB: null, bl: 0, dB: kneeBone, tK: 0.07 }
        ];
      } else {
        // กางเกงคาร์โก้ยุทธวิธีขาจั๊มพ์ (Shadow Tactical Cargo Pants)
        legSpecs = [
          { y: -prof.thighL * 0.18, r: prof.thighR * 1.24 + 0.018, bA: hipBone, bB: null, bl: 0, dB: hipBone, tK: 0.54 },
          { y: -prof.thighL * 0.50, r: prof.thighR * 1.26 + 0.020, bA: hipBone, bB: null, bl: 0, dB: hipBone, tK: 0.48 },
          { y: -prof.thighL * 0.82, r: prof.thighR * 1.14 + 0.018, bA: hipBone, bB: kneeBone, bl: 0.20, dB: hipBone, tK: 0.46 },
          { y: -prof.thighL, r: prof.shinR * 1.28 + 0.018, bA: hipBone, bB: kneeBone, bl: 0.55, dB: kneeBone, tK: 0.48 },
          { y: -prof.thighL - prof.shinL * 0.34, r: prof.shinR * 1.24 + 0.018, bA: kneeBone, bB: null, bl: 0, dB: kneeBone, tK: 0.46 },
          { y: -prof.thighL - prof.shinL * 0.68, r: prof.shinR * 1.14 + 0.016, bA: kneeBone, bB: null, bl: 0, dB: kneeBone, tK: 0.46 },
          { y: -prof.thighL - prof.shinL + 0.028, r: prof.shinR * 0.96 + 0.014, bA: kneeBone, bB: null, bl: 0, dB: kneeBone, tK: 0.52 }
        ];
      }

      const rings = [topRing];
      for (let sIdx = 0; sIdx < legSpecs.length; sIdx++) {
        const sp = legSpecs[sIdx];
        const rowIds = [];
        const isCuff = sIdx === legSpecs.length - 1;
        for (let k = 0; k < LCOLS; k++) {
          const phi = (k / LCOLS) * Math.PI * 2;
          const pleat = isHakama ? Math.cos(phi * 4) * 0.010 : 0;
          const rad = sp.r + pleat;
          const pt = V3(hipX + sx * Math.cos(phi) * rad, hipY0 + sp.y, Math.sin(phi) * rad);
          const col = cBase.clone();
          if (isCuff) col.copy(isHakama ? cGold : cTrim);
          else if (isShorts && k === 0) col.copy(cTrim);
          else if (design === 'shadow_cargo_pants' && (sIdx === 1 || sIdx === 2) && k <= 2) col.copy(cDark);
          rowIds.push(addVert(pt, sp.bA, sp.bB, sp.bl, sp.dB, sp.tK, mask, false, col));
        }
        rings.push(rowIds);
      }

      for (let r = 0; r < rings.length - 1; r++) {
        for (let k = 0; k < LCOLS; k++) {
          const k1 = (k + 1) % LCOLS;
          const a = rings[r][k];
          const b = rings[r][k1];
          const c0 = rings[r + 1][k];
          const d = rings[r + 1][k1];
          if (isR) addQuad(b, a, d, c0, 0.90, 0.85);
          else addQuad(a, b, c0, d, 0.90, 0.85);
        }
      }
      for (let r = 0; r < rings.length - 2; r++) {
        for (let k = 0; k < LCOLS; k++) {
          addEdge(rings[r][k], rings[r + 2][k], 0.12);
        }
      }
    };

    buildTrouserLeg('R', ringR0);
    buildTrouserLeg('L', ringL0);

    this.restA = restA;
    this.restB = restB;
    this.boneA = boneA;
    this.boneB = boneB;
    this.blendB = blendB;
    this.deltaBone = deltaBone;
    this.tetherK = tetherK;
    this.colMask = colMask;
    this.pinned = pinned;
    this.constraints = constraints;
    this.edges = surfaceEdges;
    this.pts = restA.map(() => V3());
    this.old = restA.map(() => V3());
    this.tgtW = restA.map(() => V3());

    this.posAttr = new THREE.BufferAttribute(new Float32Array(restA.length * 3), 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', this.posAttr);

    const colArr = new Float32Array(restA.length * 3);
    for (let i = 0; i < vertColor.length; i++) {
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
      this.old[i].x -= ix * 0.015;
      this.old[i].y -= iy * 0.012;
      this.old[i].z -= iz * 0.018;
    }
  }

  _computeTargets() {
    const j = this.joints;
    for (const k of ['hips', 'hipL', 'kneeL', 'hipR', 'kneeR']) {
      j[k].updateWorldMatrix(true, false);
    }
    const mw = {
      hips: j.hips.matrixWorld,
      hipL: j.hipL.matrixWorld,
      kneeL: j.kneeL.matrixWorld,
      hipR: j.hipR.matrixWorld,
      kneeR: j.kneeR.matrixWorld
    };
    for (let i = 0; i < this.pts.length; i++) {
      this.tgtW[i].copy(this.restA[i]).applyMatrix4(mw[this.boneA[i]]);
      const bl = this.blendB[i];
      if (bl > 0 && this.boneB[i]) {
        this._tmpV.copy(this.restB[i]).applyMatrix4(mw[this.boneB[i]]);
        this.tgtW[i].lerp(this._tmpV, bl);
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
    this.init = true;
    this.syncVisuals();
  }

  step(dt, spheres = [], floorY = 0, bodyOBBs = [], forceStep = false) {
    const accumulatedDt = beginClothStep(this, dt, forceStep);
    if (accumulatedDt === null) return false;
    dt = accumulatedDt;
    if (!Array.isArray(bodyOBBs)) bodyOBBs = [];
    const mw = this._computeTargets();
    if (!this.init) {
      this.snapToPose();
      return true;
    }

    for (const k of Object.keys(this._delta)) {
      this._delta[k].multiplyMatrices(mw[k], this._prevInv[k]);
    }
    for (let i = 0; i < this.pts.length; i++) {
      if (this.pinned[i]) continue;
      const dMat = this._delta[this.deltaBone[i]];
      this.pts[i].applyMatrix4(dMat);
      this.old[i].applyMatrix4(dMat);
    }
    for (const k of Object.keys(this._prevInv)) {
      this._prevInv[k].copy(mw[k]).invert();
    }

    let hasLegSpheres = false;
    for (let i = 0; i < spheres.length; i++) {
      if (spheres[i].tag === 'legL' || spheres[i].tag === 'legR') {
        hasLegSpheres = true;
        break;
      }
    }
    const activeSpheres = hasLegSpheres ? spheres : spheres.concat(buildBottomsLegSpheres(this.joints, this.prof));

    const sPelvis = activeSpheres.filter(s => s.tag === 'tightPelvis');
    const sLegR = activeSpheres.filter(s => s.tag === 'legR');
    const sLegL = activeSpheres.filter(s => s.tag === 'legL');
    const hipsOBB = bodyOBBs.find(b => b.tag === 'hips');
    const legROBBs = bodyOBBs.filter(b => b.tag === 'legR');
    const legLOBBs = bodyOBBs.filter(b => b.tag === 'legL');
    const sk = this.skin;

    const sub = 3;
    const iters = 6;
    const h = dt / sub;
    const gStep = -9.81 * h * h;
    const drag = Math.exp(-3.0 * h);
    const floorAt = (x, z) => {
      const fy = typeof floorY === 'function' ? floorY(x, z) : floorY;
      return Number.isFinite(fy) ? fy : 0;
    };
    const collidePoint = (p, mask) => {
      const list = mask === 1 ? sLegR : mask === 2 ? sLegL : sPelvis;
      for (let k = 0; k < list.length; k++) {
        const sp = list[k];
        const r = sp.r + sk;
        const dx = p.x - sp.c.x, dy = p.y - sp.c.y, dz = p.z - sp.c.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-5) p.set(sp.c.x + dx * r / d, sp.c.y + dy * r / d, sp.c.z + dz * r / d);
        else p.set(sp.c.x, sp.c.y + r, sp.c.z);
      }
      const legOBBs = mask === 1 ? legROBBs : mask === 2 ? legLOBBs : [];
      for (const legOBB of legOBBs) {
        _obbLoc.copy(p).applyMatrix4(legOBB.invMat);
        const c = legOBB.center, h = legOBB.half;
        const hx = h.x + sk, hy = h.y + sk, hz = h.z + sk;
        const dx = _obbLoc.x - c.x, dy = _obbLoc.y - c.y, dz = _obbLoc.z - c.z;
        const px = hx - Math.abs(dx), py = hy - Math.abs(dy), pz = hz - Math.abs(dz);
        if (px > 0 && py > 0 && pz > 0) {
          if (px <= pz && px <= py) _obbLoc.x = c.x + (dx >= 0 ? hx : -hx);
          else if (pz <= py) _obbLoc.z = c.z + (dz >= 0 ? hz : -hz);
          else _obbLoc.y = c.y + (dy >= 0 ? hy : -hy);
          p.copy(_obbLoc).applyMatrix4(legOBB.mat);
        }
      }
      if (mask === 0 && hipsOBB) {
        _obbLoc.copy(p).applyMatrix4(hipsOBB.invMat);
        const c = hipsOBB.center, h = hipsOBB.half;
        const hx = h.x + sk, hy = h.y + sk, hz = h.z + sk;
        const dx = _obbLoc.x - c.x, dy = _obbLoc.y - c.y, dz = _obbLoc.z - c.z;
        const px = hx - Math.abs(dx), py = hy - Math.abs(dy), pz = hz - Math.abs(dz);
        if (px > 0 && py > 0 && pz > 0) {
          if (px <= pz && px <= py) _obbLoc.x = c.x + (dx >= 0 ? hx : -hx);
          else if (pz <= py) _obbLoc.z = c.z + (dz >= 0 ? hz : -hz);
          else _obbLoc.y = c.y + (dy >= 0 ? hy : -hy);
          p.copy(_obbLoc).applyMatrix4(hipsOBB.mat);
        }
      }
      const fl = floorAt(p.x, p.z) + 0.018;
      if (p.y < fl) p.y = fl;
    };
    const pushCollisions = (includeMidpoints = true) => {
      for (let i = 0; i < this.pts.length; i++) {
        if (!this.pinned[i]) collidePoint(this.pts[i], this.colMask[i]);
      }
      if (!includeMidpoints) return;
      for (const [ia, ib] of this.edges) {
        const fa = this.pinned[ia] ? 0 : 1, fb = this.pinned[ib] ? 0 : 1;
        const free = fa + fb;
        if (!free) continue;
        const pa = this.pts[ia], pb = this.pts[ib];
        _midTmp.set((pa.x + pb.x) * 0.5, (pa.y + pb.y) * 0.5, (pa.z + pb.z) * 0.5);
        _midBefore.copy(_midTmp);
        collidePoint(_midTmp, Math.max(this.colMask[ia], this.colMask[ib]));
        _midDelta.subVectors(_midTmp, _midBefore);
        if (_midDelta.lengthSq() > 1e-10) {
          _midDelta.multiplyScalar((2 / free) * 0.78);
          if (fa) pa.add(_midDelta);
          if (fb) pb.add(_midDelta);
        }
      }
    };

    for (let s = 0; s < sub; s++) {
      this.time += h;
      for (let i = 0; i < this.pts.length; i++) {
        if (this.pinned[i]) {
          this.pts[i].copy(this.tgtW[i]);
          this.old[i].copy(this.tgtW[i]);
          continue;
        }
        const p = this.pts[i];
        const o = this.old[i];
        const vx = (p.x - o.x) * drag;
        const vy = (p.y - o.y) * drag;
        const vz = (p.z - o.z) * drag;
        sampleClothWind(this.time, p, _windTmp);
        o.copy(p);
        p.x += vx + _windTmp.x * h * h * this.windScale;
        p.y += vy + gStep + _windTmp.y * h * h * this.windScale;
        p.z += vz + _windTmp.z * h * h * this.windScale;

        const k = this.tetherK[i];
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

          const diff = ((len - con.d) / len) * con.s;
          if (paPin) {
            pb.x -= dx * diff;
            pb.y -= dy * diff;
            pb.z -= dz * diff;
          } else if (pbPin) {
            pa.x += dx * diff;
            pa.y += dy * diff;
            pa.z += dz * diff;
          } else {
            const hd = diff * 0.5;
            pa.x += dx * hd;
            pa.y += dy * hd;
            pa.z += dz * hd;
            pb.x -= dx * hd;
            pb.y -= dy * hd;
            pb.z -= dz * hd;
          }
        }

        if (it & 1) pushCollisions(it === iters - 1);
      }
    }
    return true;
  }

  syncVisuals() {
    const inv = this._rootInverse.copy(this.root.matrixWorld).invert();
    const loc = this._syncLocal;
    const arr = this.posAttr.array;
    for (let i = 0; i < this.pts.length; i++) {
      loc.copy(this.pts[i]).applyMatrix4(inv);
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
// 4. ฟังก์ชันหลักสำหรับประกอบกางเกงและกระโปรงทั้ง 7 แบบ
// ============================================================================
export function createBottoms({
  bottomId = 'cyber_pleated_skirt',
  joints,
  prof,
  mats,
  clothMat,
  root,
  parentGroup,
  team = 'specops',
  includeUnderShorts = true
}) {
  if (!bottomId || bottomId === 'none') {
    return {
      id: 'none',
      type: 'none',
      meta: null,
      garment: null,
      clothSheets: [],
      attachments: [],
      snapToPose() {},
      dispose() {}
    };
  }

  const spec = BOTTOMS_SKINS[bottomId] || BOTTOMS_SKINS.cyber_pleated_skirt;
  const pal = normalizePalette(mats?.pal, team);
  const mat = clothMat || createBottomsClothMaterial(-2, 0.80, false);

  const darkGearMat = mats?.darkGear || new THREE.MeshStandardMaterial({ color: 0x131720, roughness: 0.56, metalness: 0.30 });
  const underShortsMat = mats?.underShorts || mats?.pants || new THREE.MeshStandardMaterial({ color: 0x11151f, roughness: 0.88 });
  const trimMat = mats?.trim || new THREE.MeshStandardMaterial({ color: pal.trim, roughness: 0.34, metalness: 0.42, emissive: pal.accent, emissiveIntensity: 0.16 });
  const goldMat = mats?.gold || new THREE.MeshStandardMaterial({ color: pal.gold, roughness: 0.25, metalness: 0.88 });
  const metalMat = mats?.metal || new THREE.MeshStandardMaterial({ color: pal.metal, roughness: 0.26, metalness: 0.86 });

  const clothSheets = [];
  const attachments = [];
  const addAttachment = (parentBone, mesh) => {
    if (!parentBone) return mesh;
    parentBone.add(mesh);
    attachments.push(mesh);
    return mesh;
  };

  // กางเกงซับในสีเข้ม (Safety Shorts / Inner Briefs) กันโป๊เวลาสวมกระโปรงพริ้ว
  if (includeUnderShorts) {
    addAttachment(
      joints.hips,
      mkMesh(new THREE.BoxGeometry(prof.pelvisW + 0.004, prof.pelvisH * 0.72, prof.pelvisD + 0.004), underShortsMat, 0, -0.012, 0)
    );
    for (const hipBone of [joints.hipL, joints.hipR]) {
      addAttachment(
        hipBone,
        mkMesh(new THREE.CylinderGeometry(prof.thighR * 1.02, prof.thighR * 0.94, prof.thighL * 0.28, 10), underShortsMat, 0, -prof.thighL * 0.14, 0)
      );
    }
  }

  // สร้างชิ้นผ้าฟิสิกซ์หลัก (กางเกงหรือกระโปรง)
  const isPants = spec.type === 'pants';
  const garment = isPants
    ? new VerletPants({ joints, prof, mat, root, parentGroup, design: spec.id, pal })
    : new VerletSkirt({ joints, prof, mat, root, parentGroup, design: spec.id, pal });

  clothSheets.push(garment);

  // เครื่องประดับ & เกราะ 3D ประจำแต่ละแบบ
  const id = spec.id;
  if (id === 'cyber_pleated_skirt') {
    // 1. Cyber Pleated Skirt: เข็มขัดยุทธวิธี + หัวเข็มขัด + กระเป๋าข้างเอว
    addAttachment(
      joints.hips,
      mkMesh(new THREE.CylinderGeometry(prof.pelvisW * 0.52, prof.pelvisW * 0.53, 0.036, 18), darkGearMat, 0, 0.062, 0)
    );
    addAttachment(
      joints.hips,
      mkMesh(new THREE.BoxGeometry(0.052, 0.042, 0.022), trimMat, 0, 0.062, -(prof.pelvisD * 0.52 + 0.012))
    );
    addAttachment(
      joints.hips,
      mkMesh(new THREE.BoxGeometry(0.045, 0.075, 0.068), darkGearMat, prof.pelvisW * 0.52 + 0.015, 0.02, 0.01)
    );
  } else if (id === 'valkyrie_battle_skirt') {
    // 2. Valkyrie Battle Skirt: เกราะสะโพกสีทองคู่ (Tassets) + อัญมณีหัวเข็มขัด
    addAttachment(
      joints.hips,
      mkMesh(new THREE.CylinderGeometry(prof.pelvisW * 0.52, prof.pelvisW * 0.54, 0.038, 18), goldMat, 0, 0.062, 0)
    );
    addAttachment(
      joints.hips,
      mkMesh(new THREE.OctahedronGeometry(0.024, 0), trimMat, 0, 0.062, -(prof.pelvisD * 0.54 + 0.015))
    );
    for (const sgn of [-1, 1]) {
      const hipPlate = mkMesh(
        new THREE.BoxGeometry(0.024, 0.14, 0.12),
        goldMat,
        sgn * (prof.pelvisW * 0.54 + 0.012),
        -0.02,
        0
      );
      hipPlate.rotation.z = -sgn * 0.22;
      addAttachment(joints.hips, hipPlate);
    }
  } else if (id === 'celestial_slit_skirt') {
    // 3. Celestial Xianxia Slit Skirt: ผ้าคาดเอวไหมสีเข้ม + แถบทอง + ป้ายหยกเซียนห้อยเอว
    addAttachment(
      joints.hips,
      mkMesh(new THREE.CylinderGeometry(prof.pelvisW * 0.52, prof.pelvisW * 0.54, 0.056, 18), darkGearMat, 0, 0.060, 0)
    );
    addAttachment(
      joints.hips,
      mkMesh(new THREE.CylinderGeometry(prof.pelvisW * 0.53, prof.pelvisW * 0.55, 0.018, 18), goldMat, 0, 0.060, 0)
    );
    addAttachment(
      joints.hips,
      mkMesh(new THREE.BoxGeometry(0.036, 0.065, 0.014), trimMat, -prof.pelvisW * 0.53, -0.02, -0.055)
    );
    addAttachment(
      joints.hips,
      mkMesh(new THREE.CylinderGeometry(0.008, 0.014, 0.11, 8), goldMat, -prof.pelvisW * 0.53, -0.10, -0.055)
    );
  } else if (id === 'arcane_asym_skirt') {
    // 4. Arcane Asymmetrical Skirt: เข็มขัดเฉียงสีทอง + อัญมณีเวทข้างเอว
    const diagBelt = mkMesh(
      new THREE.CylinderGeometry(prof.pelvisW * 0.52, prof.pelvisW * 0.54, 0.034, 18),
      goldMat,
      0,
      0.055,
      0
    );
    diagBelt.rotation.z = 0.12;
    addAttachment(joints.hips, diagBelt);
    addAttachment(
      joints.hips,
      mkMesh(new THREE.OctahedronGeometry(0.026, 0), trimMat, -prof.pelvisW * 0.53, 0.035, -0.04)
    );
  } else if (id === 'shadow_cargo_pants') {
    // 5. Shadow Tactical Cargo Pants: เข็มขัดยุทธวิธี + กระเป๋าข้างต้นขา + สายรัดต้นขา + สนับเข่า
    addAttachment(
      joints.hips,
      mkMesh(new THREE.CylinderGeometry(prof.pelvisW * 0.52, prof.pelvisW * 0.53, 0.036, 18), darkGearMat, 0, 0.062, 0)
    );
    addAttachment(
      joints.hips,
      mkMesh(new THREE.BoxGeometry(0.054, 0.040, 0.020), metalMat, 0, 0.062, -(prof.pelvisD * 0.52 + 0.012))
    );
    for (const [sgn, hipBone, kneeBone] of [[-1, joints.hipL, joints.kneeL], [1, joints.hipR, joints.kneeR]]) {
      addAttachment(
        hipBone,
        mkMesh(new THREE.CylinderGeometry(prof.thighR * 1.32, prof.thighR * 1.30, 0.024, 14), darkGearMat, 0, -prof.thighL * 0.44, 0)
      );
      addAttachment(
        hipBone,
        mkMesh(new THREE.BoxGeometry(0.032, 0.11, 0.085), darkGearMat, sgn * (prof.thighR * 1.28 + 0.012), -prof.thighL * 0.48, 0)
      );
      addAttachment(
        hipBone,
        mkMesh(new THREE.BoxGeometry(0.034, 0.014, 0.075), trimMat, sgn * (prof.thighR * 1.28 + 0.014), -prof.thighL * 0.43, 0)
      );
      addAttachment(
        kneeBone,
        mkMesh(new THREE.BoxGeometry(prof.shinR * 1.9, 0.075, 0.026), darkGearMat, 0, -0.01, -(prof.shinR * 1.25 + 0.015))
      );
    }
  } else if (id === 'ronin_hakama_pants') {
    // 6. Neo-Ronin Hakama Pants: ผ้าคาดเอวโอบิซามูไร + แผ่นหลังแข็ง Koshi-ita
    addAttachment(
      joints.hips,
      mkMesh(new THREE.CylinderGeometry(prof.pelvisW * 0.53, prof.pelvisW * 0.55, 0.064, 18), darkGearMat, 0, 0.060, 0)
    );
    addAttachment(
      joints.hips,
      mkMesh(new THREE.BoxGeometry(0.14, 0.085, 0.020), goldMat, 0, 0.075, prof.pelvisD * 0.52 + 0.012)
    );
  } else if (id === 'stride_cyber_shorts') {
    // 7. Stride Cyber Shorts: เข็มขัดสปอร์ต + สนับเข่ายุทธวิธีคู่
    addAttachment(
      joints.hips,
      mkMesh(new THREE.CylinderGeometry(prof.pelvisW * 0.52, prof.pelvisW * 0.53, 0.032, 18), trimMat, 0, 0.064, 0)
    );
    for (const kneeBone of [joints.kneeL, joints.kneeR]) {
      addAttachment(
        kneeBone,
        mkMesh(new THREE.BoxGeometry(prof.shinR * 1.85, 0.072, 0.026), darkGearMat, 0, -0.01, -(prof.shinR + 0.014))
      );
      addAttachment(
        kneeBone,
        mkMesh(new THREE.BoxGeometry(prof.shinR * 1.40, 0.014, 0.028), trimMat, 0, 0.015, -(prof.shinR + 0.015))
      );
    }
  }

  return {
    id: spec.id,
    type: spec.type,
    meta: spec,
    garment,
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