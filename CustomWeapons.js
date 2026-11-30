import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ============================================================================
// SHARED BUILDER & ANIMATION HELPERS (ใช้ร่วมกันทุกอาวุธในไฟล์นี้)
// ============================================================================
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smoothstep = (u) => u * u * (3 - 2 * u);
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const addOffset = (base, dx = 0, dy = 0, dz = 0) => [base[0] + dx, base[1] + dy, base[2] + dz];
const RED_DOT_SIGHT_IDS = new Set(['red-dot', 'red-dot-holo', 'red-dot-microt2', 'red-dot-okp7', 'red-dot-reflex', 'red-dot-aug06']);
const isRedDotSight = (sightId) => RED_DOT_SIGHT_IDS.has(sightId);
const expandRedDotSightSupport = (sights) => sights?.flatMap((sightId) =>
  sightId === 'red-dot' ? [...RED_DOT_SIGHT_IDS].filter((id) => id !== 'red-dot') : [sightId]
);

function evalKeyframes(p, frames) {
  if (p <= frames[0][0]) return frames[0].slice(1);
  for (let i = 1; i < frames.length; i++) {
    if (p <= frames[i][0]) {
      const A = frames[i - 1], B = frames[i];
      const t = smoothstep((p - A[0]) / (B[0] - A[0]));
      return A.slice(1).map((v, j) => v + (B[j + 1] - v) * t);
    }
  }
  return frames[frames.length - 1].slice(1);
}

const SHARED_MATS = {
  darkMetal: new THREE.MeshStandardMaterial({ color: 0x181b21, roughness: 0.36, metalness: 0.78 }),
  gunmetal:  new THREE.MeshStandardMaterial({ color: 0x353b45, roughness: 0.32, metalness: 0.82 }),
  steel:     new THREE.MeshStandardMaterial({ color: 0x9aa4b2, roughness: 0.22, metalness: 0.90 }),
  chrome:    new THREE.MeshStandardMaterial({ color: 0xdbe3ec, roughness: 0.14, metalness: 0.94 }),
  polymer:   new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.76, metalness: 0.12 }),
  tan:       new THREE.MeshStandardMaterial({ color: 0x8b7355, roughness: 0.58, metalness: 0.24 }),
  brass:     new THREE.MeshStandardMaterial({ color: 0xd4a437, roughness: 0.25, metalness: 0.88 }),
  copperTip: new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.35, metalness: 0.65 }),
  redShell:  new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.52, metalness: 0.08 }),
  glove:     new THREE.MeshStandardMaterial({ color: 0x1b1f27, roughness: 0.85 }),
  sleeve:    new THREE.MeshStandardMaterial({ color: 0x3b4a33, roughness: 0.90 }),
  smokeGlass:new THREE.MeshStandardMaterial({ color: 0x0b1220, transparent: true, opacity: 0.42, roughness: 0.2, depthWrite: false }),
  flash:     new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.92, depthWrite: false }),
  redDot:    new THREE.MeshBasicMaterial({ color: 0xff2a2a, depthTest: false, transparent: true })
};

function box(w, h, d, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  return m;
}

function cyl(rt, rb, len, seg, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  return m;
}

// Build rigged hands + sleeves + index finger
function attachOperatorHands(group, rigCfg, isLite) {
  if (isLite) return null;
  const mkHand = (isRight) => {
    const h = new THREE.Group();
    h.add(
      box(0.070, 0.050, 0.095, SHARED_MATS.glove),
      box(0.068, 0.026, 0.050, SHARED_MATS.glove, 0, -0.034, -0.035),
      box(0.020, 0.024, 0.055, SHARED_MATS.glove, isRight ? -0.043 : 0.043, 0.008, -0.030),
      box(0.082, 0.064, 0.050, SHARED_MATS.sleeve, 0, 0.004, 0.070)
    );
    return h;
  };
  const hR = mkHand(true);
  const hL = mkHand(false);
  const aR = box(0.085, 0.075, 1, SHARED_MATS.sleeve);
  const aL = box(0.085, 0.075, 1, SHARED_MATS.sleeve);
  const indexFinger = new THREE.Group();
  indexFinger.position.set(-0.012, -0.012, -0.040);
  indexFinger.add(box(0.014, 0.014, 0.050, SHARED_MATS.glove, 0, 0, -0.020));
  hR.add(indexFinger);

  if (rigCfg.oneHanded) {
    hL.visible = false;
    aL.visible = false;
  }
  group.add(hR, hL, aR, aL);
  return { hR, hL, aR, aL, indexFinger, anchors: { R: [0.20, -0.40, 0.55], L: [-0.22, -0.40, 0.50] } };
}

const _limbA = V3(0, 0, 0), _limbD = V3(0, 0, 0), _Z = V3(0, 0, 1);
function placeHands(hands, rightPos, leftPos) {
  if (!hands) return;
  const linkLimb = (mesh, hand, shoulder) => {
    _limbA.set(hand[0], hand[1] + 0.01, hand[2] + 0.06);
    _limbD.set(shoulder[0], shoulder[1], shoulder[2]).sub(_limbA);
    const len = _limbD.length();
    mesh.position.copy(_limbA).addScaledVector(_limbD, 0.5);
    mesh.scale.z = len;
    mesh.quaternion.setFromUnitVectors(_Z, _limbD.normalize());
  };
  hands.hR.position.set(rightPos[0], rightPos[1], rightPos[2]);
  hands.hL.position.set(leftPos[0], leftPos[1], leftPos[2]);
  linkLimb(hands.aR, rightPos, hands.anchors.R);
  if (hands.hL.visible) linkLimb(hands.aL, leftPos, hands.anchors.L);
}

// Mount standard attachments (Sights, Muzzle, Flashlight, Laser) onto any custom gun
function applyStandardAttachments(group, muzzleVec, mods, sightY, sightZ, attachmentData) {
  const mType = mods.muzzle || 'none';
  if (mType !== 'none') {
    const ext = mType === 'suppressor' ? 0.24 : mType === 'compensator' ? 0.08 : 0.05;
    const rad = mType === 'suppressor' ? 0.026 : 0.021;
    group.add(cyl(rad, rad, ext, 12, SHARED_MATS.darkMetal, 0, muzzleVec.y, muzzleVec.z - ext / 2, Math.PI / 2));
    muzzleVec.z -= ext;
  }

  const sightId = mods.sight || 'iron';
  if (isRedDotSight(sightId)) {
    const lens = new THREE.Mesh(
      new THREE.PlaneGeometry(0.046, 0.05),
      new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false })
    );
    lens.position.set(0, sightY + 0.035, sightZ);
    const dot = cyl(0.0032, 0.0032, 0.002, 10, SHARED_MATS.redDot, 0, sightY + 0.035, sightZ, Math.PI / 2);
    dot.renderOrder = 10;
    group.add(
      box(0.050, 0.012, 0.070, SHARED_MATS.darkMetal, 0, sightY, sightZ),
      box(0.004, 0.055, 0.012, SHARED_MATS.darkMetal, -0.026, sightY + 0.035, sightZ),
      box(0.004, 0.055, 0.012, SHARED_MATS.darkMetal, 0.026, sightY + 0.035, sightZ),
      box(0.054, 0.004, 0.020, SHARED_MATS.darkMetal, 0, sightY + 0.064, sightZ),
      lens, dot
    );
    group.userData.adsY = -(sightY + 0.035);
  } else if (sightId !== 'iron') {
    group.add(
      cyl(0.024, 0.024, 0.24, 14, SHARED_MATS.darkMetal, 0, sightY + 0.035, sightZ, Math.PI / 2),
      cyl(0.030, 0.026, 0.04, 14, SHARED_MATS.steel, 0, sightY + 0.035, sightZ - 0.12, Math.PI / 2),
      cyl(0.028, 0.026, 0.04, 14, SHARED_MATS.steel, 0, sightY + 0.035, sightZ + 0.12, Math.PI / 2),
      box(0.036, 0.022, 0.12, SHARED_MATS.darkMetal, 0, sightY + 0.008, sightZ)
    );
    group.userData.adsY = -(sightY + 0.035);
  }

  if (mods.flashlight && mods.flashlight !== 'none' && attachmentData?.flashlights?.[mods.flashlight]) {
    const fl = attachmentData.flashlights[mods.flashlight];
    const light = new THREE.PointLight(fl.color, fl.intensity, fl.range, 2);
    light.position.set(0.055, muzzleVec.y - 0.04, muzzleVec.z + 0.22);
    group.add(box(0.032, 0.032, 0.11, SHARED_MATS.darkMetal, 0.055, muzzleVec.y - 0.04, muzzleVec.z + 0.26), light);
  }

  if (mods.laser && mods.laser !== 'none' && attachmentData?.lasers?.[mods.laser]) {
    const ls = attachmentData.lasers[mods.laser];
    const beam = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([V3(0, 0, 0), V3(0, 0, -14)]),
      new THREE.LineBasicMaterial({ color: ls.color, transparent: true, opacity: 0.62 })
    );
    beam.position.set(-0.048, muzzleVec.y - 0.03, muzzleVec.z + 0.15);
    group.add(box(0.022, 0.022, 0.045, new THREE.MeshBasicMaterial({ color: ls.color }), -0.048, muzzleVec.y - 0.03, muzzleVec.z + 0.19), beam);
  }
}

// Helper for stacked cartridges inside translucent magazines
function buildAmmoStack(magGroup, count, maxWidth, height, isPistol = false) {
  const col = new THREE.Group();
  const len = isPistol ? 0.020 : 0.032;
  const top = height * 0.42;
  const step = (height * 0.78) / Math.max(1, count - 1);
  const rounds = [];
  for (let i = 0; i < count; i++) {
    const r = new THREE.Group();
    r.add(
      cyl(0.007, 0.007, len, 8, SHARED_MATS.brass, 0, 0, 0, Math.PI / 2),
      cyl(0.005, 0.007, 0.014, 8, SHARED_MATS.copperTip, 0, 0, -len * 0.5 - 0.006, Math.PI / 2)
    );
    r.position.set((i % 2 ? 1 : -1) * Math.min(0.007, maxWidth * 0.18), top - i * step, 0);
    col.add(r);
    rounds.push(r);
  }
  const follower = box(maxWidth * 0.82, 0.008, 0.045, SHARED_MATS.steel);
  col.add(follower);
  magGroup.add(col);
  return { rounds, follower, top, step };
}


// ============================================================================
// WEAPON 1: HK416D Tactical (Gas-Piston AR + Dust Cover + Translucent Mag)
// ============================================================================
const WEAPON_HK416 = {
  id: 'hk416_tac',
  sounds: {
    fire: ['ak47.mp3', 'gun-shot-1-530788.mp3', 'gun-shot-2-530789.mp3', 'gun-shot-3-530790.mp3'],
    reload: 'm4a1-or-m16-reload-sound-84436.mp3',
    reloadEmpty: 'rifle-reload-sound-316890.mp3'
  },

  // ----- 1. ทำโมเดล -----
  buildModel(mods, isLite, attachmentData) {
    const g = new THREE.Group();
    const magGroup = new THREE.Group();
    const boltGroup = new THREE.Group();
    const chargingHandle = new THREE.Group();
    const dustCover = new THREE.Group();

    // Upper / Lower Receiver + Quad-Rail Handguard + Buffer Tube + Crane Stock
    g.add(
      box(0.068, 0.095, 0.34, SHARED_MATS.tan, 0, 0.01, 0.02),
      box(0.072, 0.048, 0.28, SHARED_MATS.darkMetal, 0, 0.038, -0.24), // Quad-rail shroud
      box(0.036, 0.016, 0.52, SHARED_MATS.darkMetal, 0, 0.068, -0.10), // Picatinny top rail
      cyl(0.014, 0.014, 0.42, 12, SHARED_MATS.steel, 0, 0.034, -0.44, Math.PI / 2), // Barrel
      box(0.042, 0.115, 0.052, SHARED_MATS.polymer, 0, -0.078, 0.11, 0.24), // Pistol grip
      cyl(0.022, 0.022, 0.22, 10, SHARED_MATS.darkMetal, 0, 0.025, 0.28, Math.PI / 2), // Buffer tube
      box(0.058, 0.125, 0.18, SHARED_MATS.tan, 0, -0.005, 0.34), // Crane stock
      box(0.034, 0.080, 0.036, SHARED_MATS.polymer, 0, -0.045, -0.22), // Vertical foregrip
      box(0.008, 0.028, 0.075, SHARED_MATS.polymer, 0.033, 0.028, -0.01) // Dark inner bolt recess
    );

    // Trigger
    const trigger = box(0.010, 0.030, 0.012, SHARED_MATS.steel, 0, -0.045, 0.06);
    g.add(trigger);

    // Bolt Carrier + Dust Cover Hinge + T-Charging Handle
    boltGroup.add(box(0.012, 0.024, 0.070, SHARED_MATS.chrome, 0.031, 0.028, -0.01));
    dustCover.position.set(0.037, 0.015, -0.01);
    dustCover.add(box(0.004, 0.028, 0.078, SHARED_MATS.darkMetal, 0, 0.014, 0));
    chargingHandle.position.set(0, 0.054, 0.16);
    chargingHandle.add(box(0.048, 0.014, 0.022, SHARED_MATS.darkMetal), box(0.016, 0.012, 0.12, SHARED_MATS.steel, 0, 0, -0.06));

    // Translucent Polymer Magazine with Visible Cartridges
    const magShell = box(0.044, 0.18, 0.074, isLite ? SHARED_MATS.polymer : SHARED_MATS.smokeGlass, 0, -0.11, -0.06, -0.12);
    magGroup.add(magShell);
    const ammoStack = isLite ? null : buildAmmoStack(magGroup, 10, 0.044, 0.16);
    if (ammoStack) magGroup.children[1].position.set(0, -0.11, -0.06);

    const muzzle = V3(0, 0.034, -0.65);
    applyStandardAttachments(g, muzzle, mods, 0.078, 0.02, attachmentData);

    const flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), SHARED_MATS.flash);
    flashMesh.position.set(muzzle.x, muzzle.y, muzzle.z - 0.05);
    flashMesh.visible = false;

    g.add(magGroup, boltGroup, dustCover, chargingHandle, flashMesh);
    g.userData = {
      ...g.userData,
      magGroup,
      boltGroup,
      muzzle,
      flashMesh,
      parts: { trigger, dustCover, chargingHandle, ammoStack, dustOpen: false }
    };
    return g;
  },

  // ----- 2. อนิเมชั่น -----
  rig: {
    rightGrip: [0, -0.08, 0.11],
    leftGrip: [0, -0.06, -0.22],
    magWell: [0, -0.10, -0.06],
    charging: [0, 0.05, 0.18],
    ejectPoint: [0.05, 0.035, -0.01],
    oneHanded: false
  },

  animate(ctx) {
    const { rig, parts, hands, fa, rl, rlE, ammo, max, dt, eject } = ctx;
    let Lp = rig.leftGrip.slice();
    const Rp = rig.rightGrip.slice();

    // Trigger pull & Bolt blowback
    const trigPull = fa < 0.08 ? 1 : 0;
    parts.trigger.position.z = 0.06 + trigPull * 0.010;
    if (fa < 0.06) parts.dustOpen = true;
    parts.dustCover.rotation.z += ((parts.dustOpen ? -1.85 : 0) - parts.dustCover.rotation.z) * clamp(dt * 24);

    let boltBack = fa < 0.065 ? Math.sin((Math.PI * fa) / 0.065) * 0.068 : 0;
    if (ammo <= 0 && rl < 0) boltBack = 0.068; // Bolt lock back on empty

    let magY = 0, magZ = 0, magVis = true, chBack = 0, shownAmmo = ammo;
    if (rl >= 0) {
      [magY, magZ] = evalKeyframes(rl, [[0, 0, 0], [0.16, 0, 0], [0.35, -0.24, -0.02], [0.46, -0.50, -0.08], [0.56, -0.50, -0.08], [0.68, -0.28, -0.02], [0.78, 0, 0], [1, 0, 0]]);
      magVis = !(rl > 0.36 && rl < 0.54);
      if (rl > 0.58) shownAmmo = max;
      const PO = [-0.28, -0.45, 0.12];
      Lp = evalKeyframes(rl, [
        [0, ...rig.leftGrip],
        [0.14, ...addOffset(rig.magWell, 0, -0.04)],
        [0.35, ...addOffset(rig.magWell, 0, -0.28)],
        [0.46, ...PO], [0.56, ...PO],
        [0.68, ...addOffset(rig.magWell, 0, -0.28)],
        [0.78, ...addOffset(rig.magWell, 0, -0.04)],
        ...(rlE ? [[0.84, ...rig.charging], [0.91, ...addOffset(rig.charging, 0, 0, 0.08)], [0.96, ...rig.charging]] : [[0.9, ...rig.leftGrip]]),
        [1, ...rig.leftGrip]
      ]);
      if (rlE && rl >= 0.84 && rl <= 0.96) {
        chBack = evalKeyframes(rl, [[0.84, 0], [0.91, 0.085], [0.96, 0]])[0];
        boltBack = Math.max(boltBack, chBack * 0.85);
      }
    }

    ctx.boltGroup.position.z = boltBack;
    parts.chargingHandle.position.z = 0.16 + chBack;
    ctx.magGroup.position.set(0, magY, magZ);
    ctx.magGroup.visible = magVis;

    if (parts.ammoStack) {
      const n = clamp(Math.ceil((shownAmmo / Math.max(1, max)) * 10), shownAmmo > 0 ? 1 : 0, 10);
      parts.ammoStack.rounds.forEach((r, idx) => { r.visible = idx < n; });
      parts.ammoStack.follower.position.y = parts.ammoStack.top - (Math.max(1, n) - 1) * parts.ammoStack.step - 0.012;
    }

    if (hands) {
      hands.indexFinger.rotation.x = -trigPull * 0.55;
      placeHands(hands, Rp, Lp);
    }
    if (ctx.justFired) eject();
  },

  // ----- 3. สเตตัสอาวุธ -----
  stats: {
    slot: 1,
    category: 'ไรเฟิลจู่โจมลูกสูบแก๊ส',
    name: 'HK416D Tactical',
    dmg: 35,
    rpm: 780,
    mag: 30,
    magsCount: 7,
    reloadTime: 2.1,
    spread: 0.010,
    recoil: 0.030,
    pellets: 1,
    auto: true,
    moveSpeed: 1.01,
    scope: false,
    color: 0x8b7355,
    desc: 'ลูกสูบแก๊สช่วงชักสั้น ยิงนิ่ง ฝาปิดคัดปลอกเด้งเปิดอัตโนมัติ'
  },
  ammo: { name: '5.56×45mm NATO', m: 0.0040, d: 0.00570, cd: 0.295, E: 2250, Lc: 0.30, twistOpt: 36 },
  gun:  { ammo: '556_hk', L: 0.368, twist: 7, rif: 'groove' },
  wclass: 'ar',
  attachmentSupport: {
    sights: ['iron', 'red-dot', '2x', '3x', '4x', 'v1-4', 'v2-6', 'smart-x4', 'thermal-x4'],
    mags: [30, 40, 50, 60, 100],
    barrels: ['standard', 'range', 'damage', 'precision'],
    grips: ['vertical', 'angled', 'rubber', 'handstop'],
    stocks: ['tactical', 'heavy', 'lightweight', 'precision'],
    muzzles: ['suppressor', 'compensator', 'flashHider'],
    triggers: ['standard', 'match', 'rapid'],
    flashlights: ['none', 'tactical', 'highPower'],
    lasers: ['none', 'red', 'green'],
    ammunition: ['standard', 'hollowPoint', 'armorPiercing']
  }
};


// ============================================================================
// WEAPON 2: M134D Vulcan Minigun (6-Barrel Rotary + Belt Feed + Heat Glow)
// ============================================================================
const WEAPON_MINIGUN = {
  id: 'm134_minigun',
  sounds: {
    fire: 'minigun-shot.mp3',
    reloadStart: 'gun-magazine-out.mp3',
    reloadInsert: 'mag-insert-1-395178.mp3',
    reloadAction: 'ammo-reload.mp3',
    reloadEmpty: 'rifle-reload-103528.mp3',
    overheat: 'minigun_overheat.mp3'
  },

  // ----- 1. ทำโมเดล -----
  buildModel(mods, isLite) {
    const g = new THREE.Group();
    const magGroup = new THREE.Group();
    const boltGroup = new THREE.Group();
    const barrelCluster = new THREE.Group();

    // Main Drive Motor Housing + Top Chainsaw Handle + Rear Spade Grips
    g.add(
      cyl(0.085, 0.085, 0.38, 14, SHARED_MATS.darkMetal, 0, -0.02, 0.05, Math.PI / 2),
      box(0.11, 0.03, 0.26, SHARED_MATS.steel, 0, 0.11, -0.04), // Top carry handle
      box(0.024, 0.09, 0.024, SHARED_MATS.darkMetal, 0, 0.06, -0.15),
      box(0.024, 0.09, 0.024, SHARED_MATS.darkMetal, 0, 0.06, 0.07),
      box(0.12, 0.08, 0.06, SHARED_MATS.polymer, 0, -0.02, 0.26) // Rear spade grip
    );

    // 6-Barrel Rotary Cluster
    barrelCluster.position.set(0, -0.02, -0.45);
    const hotBarrelsMat = SHARED_MATS.gunmetal.clone();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      barrelCluster.add(
        cyl(0.012, 0.012, 0.68, 8, hotBarrelsMat, Math.cos(a) * 0.044, Math.sin(a) * 0.044, 0, Math.PI / 2)
      );
    }
    // Barrel Clamp Discs
    for (const cz of [-0.26, 0.04, 0.24]) {
      barrelCluster.add(cyl(0.068, 0.068, 0.024, 14, SHARED_MATS.darkMetal, 0, 0, cz, Math.PI / 2));
    }
    g.add(barrelCluster);

    // Underslung Ammo Drum + Linked Belt Chute
    magGroup.add(cyl(0.11, 0.11, 0.22, 14, SHARED_MATS.tan, -0.12, -0.16, 0.02, 0, 0, Math.PI / 2));
    const beltGroup = new THREE.Group();
    const beltLinks = [];
    if (!isLite) {
      for (let i = 0; i < 8; i++) {
        const r = new THREE.Group();
        r.add(
          cyl(0.007, 0.007, 0.048, 8, SHARED_MATS.brass, 0, 0, 0, 0, Math.PI / 2),
          cyl(0.005, 0.007, 0.016, 8, SHARED_MATS.copperTip, 0.03, 0, 0, 0, 0, -Math.PI / 2),
          box(0.052, 0.006, 0.014, SHARED_MATS.steel, 0, -0.007, 0)
        );
        beltGroup.add(r);
        beltLinks.push(r);
      }
    }
    g.add(magGroup, boltGroup, beltGroup);

    const muzzle = V3(0, -0.02, -0.82);
    const flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), SHARED_MATS.flash);
    flashMesh.position.set(muzzle.x, muzzle.y, muzzle.z - 0.06);
    flashMesh.visible = false;
    g.add(flashMesh);

    g.userData = {
      magGroup,
      boltGroup,
      muzzle,
      flashMesh,
      adsY: -0.14,
      parts: { barrelCluster, hotBarrelsMat, beltLinks, spinVel: 0, heat: 0, beltAdv: 0, shots: 0, lastAmmo: -1 }
    };
    return g;
  },

  // ----- 2. อนิเมชั่น -----
  rig: {
    rightGrip: [0, -0.02, 0.25],
    leftGrip: [0, 0.12, -0.04],
    magWell: [-0.12, -0.16, 0.02],
    ejectPoint: [0.09, -0.02, 0.02],
    oneHanded: false
  },

  animate(ctx) {
    const { rig, parts, hands, fa, rl, ammo, max, dt, eject } = ctx;
    const isFiring = fa < 0.09 && ammo > 0 && rl < 0;

    // Rotary Barrel Acceleration & Inertia Spin-Down + Barrel Heat Glow
    const targetVel = isFiring ? 34 : 0;
    parts.spinVel += (targetVel - parts.spinVel) * clamp(dt * (isFiring ? 14 : 2.8));
    parts.barrelCluster.rotation.z += parts.spinVel * dt;

    parts.heat = clamp(parts.heat + (isFiring ? dt * 0.35 : -dt * 0.18), 0, 1);
    parts.hotBarrelsMat.emissive.setRGB(parts.heat * 0.85, parts.heat * 0.22, 0);

    // Belt Feed Scrolling
    if (parts.lastAmmo < 0) parts.lastAmmo = ammo;
    if (ammo < parts.lastAmmo && rl < 0) parts.shots += parts.lastAmmo - ammo;
    parts.lastAmmo = ammo;
    parts.beltAdv += (parts.shots - parts.beltAdv) * clamp(dt * 22);
    parts.beltLinks.forEach((link, i) => {
      const q = ((i - parts.beltAdv) % 8 + 8) % 8;
      link.visible = q < Math.min(5.5, ammo) && !(rl > 0.35 && rl < 0.65);
      link.position.set(-0.08 - q * 0.01, -0.03 - q * 0.024, 0.02);
    });

    let Lp = rig.leftGrip.slice();
    let magY = 0;
    let magVis = true;
    if (rl >= 0) {
      [magY] = evalKeyframes(rl, [[0, 0], [0.25, -0.25], [0.45, -0.55], [0.55, -0.55], [0.80, 0], [1, 0]]);
      magVis = !(rl > 0.38 && rl < 0.54);
      Lp = evalKeyframes(rl, [[0, ...rig.leftGrip], [0.28, ...rig.magWell], [0.48, -0.32, -0.45, 0.12], [0.78, ...rig.magWell], [1, ...rig.leftGrip]]);
    }

    ctx.magGroup.position.y = magY;
    ctx.magGroup.visible = magVis;
    placeHands(hands, rig.rightGrip, Lp);
    if (ctx.justFired) eject();
  },

  // ----- 3. สเตตัสอาวุธ -----
  stats: {
    slot: 1,
    category: 'ปืนกลหมุน 6 ลำกล้อง',
    name: 'M134D Vulcan',
    dmg: 26,
    rpm: 1500,
    mag: 200,
    magsCount: 2,
    reloadTime: 5.5,
    spread: 0.044,
    recoil: 0.026,
    pellets: 1,
    auto: true,
    moveSpeed: 0.72,
    scope: false,
    color: 0x1e293b,
    desc: '6 ลำกล้องหมุนยิงกดดัน 200 นัด สายกระสุนเลื่อนและลำกล้องร้อนแดง'
  },
  ammo: { name: '7.62×51mm Belt', m: 0.0095, d: 0.00782, cd: 0.30, E: 3500, Lc: 0.36, twistOpt: 28 },
  gun:  { ammo: '762_vulcan', L: 0.558, twist: 12, rif: 'groove' },
  wclass: 'lmg',
  attachmentSupport: {
    sights: ['iron'],
    mags: [200, 300],
    barrels: ['standard'],
    muzzles: ['none'],
    triggers: ['standard'],
    flashlights: ['none'],
    lasers: ['none', 'red', 'green'],
    ammunition: ['standard', 'armorPiercing']
  }
};


// ============================================================================
// WEAPON 3: Mossberg 590 Tactical (Pump-Action + Single Shell Feed)
// ============================================================================
const WEAPON_MOSSBERG = {
  id: 'm590_pump',
  sounds: {
    fire: 'shotgun.mp3',
    fireAction: 'shotgun-cocking-sound.mp3',
    fireActionDelay: 260,
    reload: 'ammo-reload.mp3',
    reloadAction: 'shotgun-cocking-sound.mp3'
  },

  // ----- 1. ทำโมเดล -----
  buildModel(mods, isLite, attachmentData) {
    const g = new THREE.Group();
    const magGroup = new THREE.Group();
    const boltGroup = new THREE.Group();
    const pumpForend = new THREE.Group();

    // Receiver + Stock + Barrel + Under-barrel Mag Tube
    g.add(
      box(0.070, 0.105, 0.30, SHARED_MATS.darkMetal, 0, 0.01, 0.04),
      box(0.056, 0.090, 0.30, SHARED_MATS.polymer, 0, -0.025, 0.32, 0.14), // Stock
      box(0.042, 0.100, 0.052, SHARED_MATS.polymer, 0, -0.075, 0.16, 0.25), // Grip
      cyl(0.017, 0.017, 0.52, 12, SHARED_MATS.steel, 0, 0.040, -0.36, Math.PI / 2), // Barrel
      cyl(0.015, 0.015, 0.48, 10, SHARED_MATS.darkMetal, 0, -0.005, -0.34, Math.PI / 2), // Mag tube
      box(0.008, 0.026, 0.072, SHARED_MATS.polymer, 0.034, 0.032, 0.01) // Port recess
    );

    // Chrome Bolt + Sliding Ribbed Forend Pump
    boltGroup.add(box(0.010, 0.024, 0.068, SHARED_MATS.chrome, 0.032, 0.032, 0.01));
    pumpForend.position.set(0, -0.005, -0.28);
    pumpForend.add(
      cyl(0.028, 0.028, 0.19, 12, SHARED_MATS.polymer, 0, 0, 0, Math.PI / 2),
      box(0.056, 0.020, 0.16, SHARED_MATS.darkMetal, 0, -0.012, 0)
    );

    // Single Red 12-Gauge Shell for Reload Animation
    const shell = new THREE.Group();
    shell.add(
      cyl(0.011, 0.011, 0.036, 10, SHARED_MATS.redShell, 0, 0, 0, Math.PI / 2),
      cyl(0.0115, 0.0115, 0.014, 10, SHARED_MATS.brass, 0, 0, 0.024, Math.PI / 2)
    );
    shell.visible = false;

    const trigger = box(0.010, 0.028, 0.012, SHARED_MATS.steel, 0, -0.045, 0.11);
    const muzzle = V3(0, 0.040, -0.63);
    applyStandardAttachments(g, muzzle, mods, 0.068, 0.02, attachmentData);

    const flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), SHARED_MATS.flash);
    flashMesh.position.set(muzzle.x, muzzle.y, muzzle.z - 0.06);
    flashMesh.visible = false;

    g.add(magGroup, boltGroup, pumpForend, shell, trigger, flashMesh);
    g.userData = {
      ...g.userData,
      magGroup,
      boltGroup,
      muzzle,
      flashMesh,
      parts: { pumpForend, shell, trigger, ejectedThisShot: false }
    };
    return g;
  },

  // ----- 2. อนิเมชั่น -----
  rig: {
    rightGrip: [0, -0.075, 0.16],
    leftGrip: [0, -0.020, -0.28],
    loadGate: [0, -0.065, 0.04],
    ejectPoint: [0.05, 0.032, 0.01],
    oneHanded: false
  },

  animate(ctx) {
    const { rig, parts, hands, fa, rl, rlN = 1, rlMs = 480, dur, eject } = ctx;
    const trigPull = fa < 0.08 ? 1 : 0;
    parts.trigger.position.z = 0.11 + trigPull * 0.010;

    let Lp = rig.leftGrip.slice();
    let pumpZ = 0;
    let shellPos = null;

    if (rl >= 0) {
      const elapsed = rl * dur;
      if (elapsed < rlN * rlMs) {
        const idx = Math.floor(elapsed / rlMs);
        const u = (elapsed - idx * rlMs) / rlMs;
        const PO = [-0.26, -0.42, 0.10];
        Lp = evalKeyframes(u, [
          [0, ...addOffset(rig.loadGate, 0, -0.06)],
          [0.28, ...PO], [0.38, ...PO],
          [0.72, ...addOffset(rig.loadGate, 0, -0.08)],
          [0.85, ...rig.loadGate],
          [1, ...addOffset(rig.loadGate, 0, -0.06)]
        ]);
        if (idx === 0) Lp = lerp3(rig.leftGrip, Lp, smoothstep(clamp(u / 0.25)));
        if (u > 0.28 && u < 0.86) {
          shellPos = u < 0.72 ? addOffset(Lp, 0, 0.015, -0.02) : lerp3(addOffset(Lp, 0, 0.015, -0.02), rig.loadGate, (u - 0.72) / 0.14);
        }
      } else {
        // Final rack-pump cycle after inserting shells
        const q = clamp((elapsed - rlN * rlMs) / 450);
        pumpZ = evalKeyframes(q, [[0, 0], [0.45, 0.13], [0.60, 0.13], [1, 0]])[0];
        Lp = lerp3(addOffset(rig.loadGate, 0, -0.06), addOffset(rig.leftGrip, 0, 0, pumpZ), smoothstep(clamp(q / 0.2)));
      }
    } else {
      // Manual pump cycle right after firing
      const q = (fa - 0.14) / 0.48;
      if (q >= 0 && q < 1) {
        pumpZ = evalKeyframes(q, [[0, 0], [0.45, 0.13], [0.58, 0.13], [1, 0]])[0];
        Lp = addOffset(rig.leftGrip, 0, 0, pumpZ);
        if (q > 0.45 && !parts.ejectedThisShot) {
          parts.ejectedThisShot = true;
          eject();
        }
      }
      if (fa < 0.1) parts.ejectedThisShot = false;
    }

    parts.pumpForend.position.z = -0.28 + pumpZ;
    ctx.boltGroup.position.z = pumpZ * 0.65;
    parts.shell.visible = !!shellPos;
    if (shellPos) parts.shell.position.set(shellPos[0], shellPos[1], shellPos[2]);

    if (hands) {
      hands.indexFinger.rotation.x = -trigPull * 0.55;
      placeHands(hands, rig.rightGrip, Lp);
    }
  },

  // ----- 3. สเตตัสอาวุธ -----
  stats: {
    slot: 1,
    category: 'ลูกซองปั๊มแอคชั่น',
    name: 'Mossberg 590 Tactical',
    dmg: 22,
    rpm: 72,
    mag: 8,
    reserveShells: 48,
    reloadPerShell: 0.46,
    shellByShell: true,
    spread: 0.064,
    recoil: 0.36,
    pellets: 8,
    auto: false,
    moveSpeed: 0.98,
    scope: false,
    color: 0x262930,
    desc: 'ปั๊มแอคชั่น 8 นัด ป้อนกระสุนทีละนัด หยุดรีโหลดยิงสวนได้ทันที'
  },
  ammo: { name: '12ga 00 Buckshot', m: 0.00351, d: 0.00840, cd: 0.46, E: 395, Lc: 0.25, twistOpt: 0 },
  gun:  { ammo: '12g_590', L: 0.508, twist: 0, rif: 'smooth' },
  wclass: 'sg',
  attachmentSupport: {
    sights: ['iron', 'red-dot', '2x'],
    mags: [8, 10, 12],
    barrels: ['standard', 'range'],
    muzzles: ['none', 'compensator'],
    triggers: ['standard', 'match'],
    flashlights: ['none', 'tactical', 'highPower'],
    lasers: ['none', 'red', 'green'],
    ammunition: ['standard', 'hollowPoint']
  }
};


// ============================================================================
// WEAPON 4: CheyTac M200 Pro (4-Stage Bolt-Action + Fluted Barrel + Bipod)
// ============================================================================
const WEAPON_M200 = {
  id: 'cheytac_m200_pro',
  sounds: {
    fire: ['sniper-rifle-firing-2-39885.mp3', 'shot-rifle-39-mm-37542.mp3'],
    fireAction: 'sniper-reload.mp3',
    fireActionDelay: 280,
    reloadStart: 'gun-magazine-out.mp3',
    reloadInsert: 'mag-insert-1-395178.mp3',
    reloadAction: 'sniper-reload.mp3'
  },

  // ----- 1. ทำโมเดล -----
  buildModel(mods, isLite, attachmentData) {
    const g = new THREE.Group();
    const magGroup = new THREE.Group();
    const boltGroup = new THREE.Group();

    // Chassis + Collapsible Stock + Carry Handle + Fluted Barrel + Muzzle Brake
    g.add(
      box(0.068, 0.098, 0.56, SHARED_MATS.tan, 0, -0.01, 0.06),
      box(0.054, 0.072, 0.28, SHARED_MATS.darkMetal, 0, 0.005, 0.46), // Adjustable stock
      box(0.048, 0.036, 0.14, SHARED_MATS.polymer, 0, 0.056, 0.44), // Cheek rest
      cyl(0.018, 0.022, 0.80, 12, SHARED_MATS.darkMetal, 0, 0.042, -0.58, Math.PI / 2), // Heavy fluted barrel
      box(0.054, 0.044, 0.095, SHARED_MATS.steel, 0, 0.042, -1.00), // Tank-style muzzle brake
      box(0.044, 0.115, 0.056, SHARED_MATS.polymer, 0, -0.082, 0.24, 0.20), // Grip
      // Folded Bipod Legs
      cyl(0.008, 0.008, 0.28, 8, SHARED_MATS.steel, -0.045, -0.045, -0.44, Math.PI / 2),
      cyl(0.008, 0.008, 0.28, 8, SHARED_MATS.steel, 0.045, -0.045, -0.44, Math.PI / 2)
    );

    // 4-Stage Rotating Bolt Assembly
    boltGroup.position.set(0, 0.042, 0.05);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), SHARED_MATS.darkMetal);
    knob.position.set(0.086, 0, 0);
    boltGroup.add(
      cyl(0.012, 0.012, 0.20, 10, SHARED_MATS.chrome, 0, 0, 0, Math.PI / 2),
      cyl(0.006, 0.006, 0.078, 8, SHARED_MATS.steel, 0.042, 0, 0, 0, 0, Math.PI / 2),
      knob
    );

    // Detachable Box Magazine (.408 CheyTac visible rounds)
    magGroup.add(box(0.048, 0.13, 0.105, isLite ? SHARED_MATS.darkMetal : SHARED_MATS.smokeGlass, 0, -0.10, -0.04));
    const ammoStack = isLite ? null : buildAmmoStack(magGroup, 7, 0.048, 0.11);
    if (ammoStack) magGroup.children[1].position.set(0, -0.10, -0.04);

    const trigger = box(0.010, 0.030, 0.012, SHARED_MATS.steel, 0, -0.050, 0.18);
    const muzzle = V3(0, 0.042, -1.04);
    applyStandardAttachments(g, muzzle, mods, 0.072, -0.04, attachmentData);

    const flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), SHARED_MATS.flash);
    flashMesh.position.set(muzzle.x, muzzle.y, muzzle.z - 0.07);
    flashMesh.visible = false;

    g.add(magGroup, boltGroup, trigger, flashMesh);
    g.userData = {
      ...g.userData,
      magGroup,
      boltGroup,
      muzzle,
      flashMesh,
      parts: { trigger, ammoStack, ejectedThisShot: false }
    };
    return g;
  },

  // ----- 2. อนิเมชั่น -----
  rig: {
    rightGrip: [0, -0.075, 0.24],
    leftGrip: [0, -0.055, -0.20],
    magWell: [0, -0.10, -0.04],
    ejectPoint: [0.05, 0.048, 0.04],
    manualBolt: true,
    oneHanded: false
  },

  animate(ctx) {
    const { rig, parts, hands, fa, rl, ammo, max, scoped, eject } = ctx;
    const trigPull = fa < 0.08 ? 1 : 0;
    parts.trigger.position.z = 0.18 + trigPull * 0.010;

    let Rp = rig.rightGrip.slice();
    let Lp = rig.leftGrip.slice();
    let magY = 0, magZ = 0, magVis = true, boltLift = 0, boltPull = 0, shownAmmo = ammo;

    // 4-Stage Bolt Action Cycle (on fire or end of reload)
    let bPhase = -1;
    if (rl >= 0.78) bPhase = (rl - 0.78) / 0.22;
    else if (rl < 0 && fa > 0.18 && fa < 1.05 && !scoped) bPhase = (fa - 0.18) / 0.87;

    if (bPhase >= 0 && bPhase < 1) {
      boltLift = evalKeyframes(bPhase, [[0, 0], [0.22, 1], [0.78, 1], [0.92, 0], [1, 0]])[0];
      boltPull = evalKeyframes(bPhase, [[0, 0], [0.22, 0], [0.50, 0.12], [0.58, 0.12], [0.80, 0], [1, 0]])[0];
      const handToBolt = evalKeyframes(bPhase, [[0, 0], [0.12, 1], [0.92, 1], [1, 0]])[0];
      Rp = lerp3(Rp, [Math.cos(boltLift * 1.1) * 0.086, 0.032 + Math.sin(boltLift * 1.1) * 0.086, 0.05 + boltPull], handToBolt);
      if (bPhase > 0.50 && !parts.ejectedThisShot && rl < 0) {
        parts.ejectedThisShot = true;
        eject();
      }
    }
    if (fa < 0.12) parts.ejectedThisShot = false;

    if (rl >= 0) {
      [magY, magZ] = evalKeyframes(rl, [[0, 0, 0], [0.16, 0, 0], [0.34, -0.22, -0.02], [0.46, -0.48, -0.08], [0.56, -0.48, -0.08], [0.70, 0, 0], [1, 0, 0]]);
      magVis = !(rl > 0.36 && rl < 0.54);
      if (rl > 0.58) shownAmmo = max;
      const PO = [-0.28, -0.44, 0.10];
      Lp = evalKeyframes(rl, [[0, ...rig.leftGrip], [0.28, ...rig.magWell], [0.46, ...PO], [0.56, ...PO], [0.72, ...rig.magWell], [0.82, ...rig.leftGrip], [1, ...rig.leftGrip]]);
    }

    ctx.boltGroup.position.z = 0.05 + boltPull;
    ctx.boltGroup.rotation.z = boltLift * 1.1;
    ctx.magGroup.position.set(0, magY, magZ);
    ctx.magGroup.visible = magVis;

    if (parts.ammoStack) {
      const n = clamp(Math.ceil((shownAmmo / Math.max(1, max)) * 7), shownAmmo > 0 ? 1 : 0, 7);
      parts.ammoStack.rounds.forEach((r, i) => { r.visible = i < n; });
      parts.ammoStack.follower.position.y = parts.ammoStack.top - (Math.max(1, n) - 1) * parts.ammoStack.step - 0.012;
    }

    if (hands) {
      hands.indexFinger.rotation.x = -trigPull * 0.55;
      placeHands(hands, Rp, Lp);
    }
  },

  // ----- 3. สเตตัสอาวุธ -----
  stats: {
    slot: 1,
    category: 'สไนเปอร์ลูกเลื่อน 4 จังหวะ',
    name: 'CheyTac M200 Pro',
    dmg: 128,
    rpm: 42,
    mag: 7,
    magsCount: 6,
    reloadTime: 2.8,
    boltCycle: 1.05,
    spread: 0.0005,
    hipSpread: 0.085,
    recoil: 1.25,
    pellets: 1,
    auto: false,
    moveSpeed: 0.80,
    scope: true,
    color: 0x8b7355,
    desc: 'ลูกเลื่อน 4 จังหวะสมจริง กระสุน .408 CheyTac ยิงไกลแม่นยำสูงสุด'
  },
  ammo: { name: '.408 CheyTac', m: 0.0272, d: 0.01040, cd: 0.275, E: 14500, Lc: 0.45, twistOpt: 32 },
  gun:  { ammo: '408ct_pro', L: 0.762, twist: 13, rif: 'groove' },
  wclass: 'sr',
  attachmentSupport: {
    sights: ['iron', '4x', '8x', '12x', 'v4-12', 'v8-32', 'rangefinder', 'smart-x6', 'smart-x8-32', 'thermal-x4'],
    mags: [7, 10, 14],
    barrels: ['standard', 'range', 'damage', 'precision'],
    grips: ['vertical', 'angled', 'handstop'],
    stocks: ['tactical', 'heavy', 'precision'],
    muzzles: ['suppressor', 'compensator', 'flashHider'],
    triggers: ['standard', 'match'],
    flashlights: ['none', 'tactical'],
    lasers: ['none', 'red', 'green'],
    ammunition: ['standard', 'armorPiercing']
  }
};


// ============================================================================
// WEAPON 5: Colt Python .357 (Indexing 6-Shot Cylinder + Swing-Out Reload)
// ============================================================================
const WEAPON_PYTHON = {
  id: 'python_357',
  sounds: {
    fire: ['single-pistol-gunshot.mp3', '9mm-pistol-shot.mp3'],
    reload: 'gunreload_9-92134.mp3',
    reloadEmpty: '9mm-pistol-load-and-chamber.mp3',
    reloadAction: 'pistol-cock-6014.mp3'
  },

  // ----- 1. ทำโมเดล -----
  buildModel(mods, isLite, attachmentData) {
    const g = new THREE.Group();
    const magGroup = new THREE.Group(); // Acts as swing-out crane pivot!
    const boltGroup = new THREE.Group();
    const cylinderGroup = new THREE.Group();

    // Frame + Grip + Ventilated Rib Barrel + Underlug
    g.add(
      box(0.034, 0.056, 0.14, SHARED_MATS.chrome, 0, 0.012, 0.02),
      box(0.036, 0.115, 0.058, SHARED_MATS.tan, 0, -0.055, 0.075, 0.28), // Walnut grip
      cyl(0.011, 0.011, 0.19, 10, SHARED_MATS.chrome, 0, 0.042, -0.14, Math.PI / 2), // Barrel
      box(0.022, 0.028, 0.19, SHARED_MATS.chrome, 0, 0.024, -0.14), // Full underlug
      box(0.014, 0.012, 0.19, SHARED_MATS.chrome, 0, 0.056, -0.14) // Vent rib
    );

    // Swing-Out Crane Hinge (Left side at x = -0.022)
    magGroup.position.set(-0.022, 0.026, -0.01);
    cylinderGroup.position.set(0.022, 0, 0);
    cylinderGroup.add(cyl(0.025, 0.025, 0.056, 12, SHARED_MATS.chrome, 0, 0, 0, Math.PI / 2));

    // 6 Visible Cartridges in Chambers!
    const rounds = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const r = cyl(0.0055, 0.0055, 0.058, 8, SHARED_MATS.brass, Math.cos(a) * 0.015, Math.sin(a) * 0.015, 0, Math.PI / 2);
      cylinderGroup.add(r);
      rounds.push(r);
    }
    magGroup.add(cylinderGroup);

    // Hammer & Trigger
    const hammer = new THREE.Group();
    hammer.position.set(0, 0.038, 0.068);
    hammer.add(box(0.008, 0.024, 0.016, SHARED_MATS.steel, 0, 0.01, -0.005));
    const trigger = box(0.008, 0.026, 0.010, SHARED_MATS.steel, 0, -0.025, 0.022);

    const muzzle = V3(0, 0.042, -0.24);
    applyStandardAttachments(g, muzzle, mods, 0.064, -0.02, attachmentData);

    const flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), SHARED_MATS.flash);
    flashMesh.position.set(muzzle.x, muzzle.y, muzzle.z - 0.05);
    flashMesh.visible = false;

    g.add(magGroup, boltGroup, hammer, trigger, flashMesh);
    g.userData = {
      ...g.userData,
      magGroup,
      boltGroup,
      muzzle,
      flashMesh,
      parts: { cylinderGroup, rounds, hammer, trigger, cylAngle: 0, shotsSeen: 0, lastAmmo: -1 }
    };
    return g;
  },

  // ----- 2. อนิเมชั่น -----
  rig: {
    rightGrip: [0, -0.062, 0.07],
    leftGrip: [-0.015, -0.082, 0.06],
    oneHanded: false
  },

  animate(ctx) {
    const { rig, parts, hands, fa, rl, ammo, dt } = ctx;
    const trigPull = fa < 0.09 ? 1 : 0;
    parts.trigger.position.z = 0.022 + trigPull * 0.008;
    parts.hammer.rotation.x = fa < 0.08 ? -0.95 * (1 - fa / 0.08) : 0;

    // Rotate 6-Shot Cylinder 60° (PI/3) on Every Shot
    if (parts.lastAmmo < 0) parts.lastAmmo = ammo;
    if (ammo < parts.lastAmmo && rl < 0) parts.shotsSeen += (parts.lastAmmo - ammo);
    parts.lastAmmo = ammo;
    const targetRot = parts.shotsSeen * (Math.PI / 3);
    parts.cylAngle += (targetRot - parts.cylAngle) * clamp(dt * 26);
    parts.cylinderGroup.rotation.z = parts.cylAngle;

    let swing = 0, cylDropZ = 0, shown = ammo;
    let Lp = rig.leftGrip.slice();
    if (rl >= 0) {
      swing = evalKeyframes(rl, [[0, 0], [0.18, 1.35], [0.80, 1.35], [0.92, 0], [1, 0]])[0];
      cylDropZ = evalKeyframes(rl, [[0, 0], [0.22, 0], [0.35, 0.035], [0.50, 0], [1, 0]])[0];
      if (rl > 0.56) shown = 6;
      const PO = [-0.24, -0.38, 0.06];
      Lp = evalKeyframes(rl, [[0, ...rig.leftGrip], [0.22, -0.07, 0.02, -0.01], [0.46, ...PO], [0.64, -0.07, 0.02, -0.01], [0.92, ...rig.leftGrip], [1, ...rig.leftGrip]]);
    }

    ctx.magGroup.rotation.z = swing;
    parts.cylinderGroup.position.z = cylDropZ;
    parts.rounds.forEach((r, idx) => { r.visible = rl < 0 ? true : (rl > 0.42 && rl < 0.56 ? false : idx < shown); });

    if (hands) {
      hands.indexFinger.rotation.x = -trigPull * 0.55;
      placeHands(hands, rig.rightGrip, Lp);
    }
  },

  // ----- 3. สเตตัสอาวุธ -----
  stats: {
    slot: 2,
    category: 'ปืนลูกโม่ .357 Magnum',
    name: 'Colt Python .357',
    dmg: 62,
    rpm: 135,
    mag: 6,
    magsCount: 8,
    reloadTime: 2.7,
    spread: 0.012,
    recoil: 0.058,
    pellets: 1,
    auto: false,
    moveSpeed: 1.05,
    scope: false,
    color: 0xdbe3ec,
    desc: 'ลูกโม่ 6 นัด หมุนโม่ทุกนัดที่ยิง และเหวี่ยงโม่คายปลอกเวลาเปลี่ยนกระสุน'
  },
  ammo: { name: '.357 Magnum', m: 0.0102, d: 0.00907, cd: 0.36, E: 1150, Lc: 0.14, twistOpt: 34 },
  gun:  { ammo: '357_mag', L: 0.152, twist: 14, rif: 'groove' },
  wclass: 'pistol',
  attachmentSupport: {
    sights: ['iron', 'red-dot', '2x'],
    mags: [6],
    barrels: ['standard', 'damage'],
    muzzles: ['none'],
    triggers: ['standard', 'match'],
    flashlights: ['none', 'tactical'],
    lasers: ['none', 'red', 'green'],
    ammunition: ['standard', 'hollowPoint', 'armorPiercing']
  }
};


// ============================================================================
// WEAPON 6: HK UMP-45 Tactical (Blowback SMG + Signature "HK Slap" Reload!)
// ============================================================================
const WEAPON_UMP45 = {
  id: 'ump45_tac',
  sounds: {
    fire: 'gunshot-352466.mp3',
    reload: 'gun-reload-2-511308.mp3',
    reloadEmpty: 'rifle-reload-103528.mp3',
    reloadAction: 'pistol-cock-6014.mp3'
  },

  // ----- 1. ทำโมเดล -----
  buildModel(mods, isLite, attachmentData) {
    const g = new THREE.Group();
    const magGroup = new THREE.Group();
    const boltGroup = new THREE.Group();
    const chargingHandle = new THREE.Group();

    // Polymer Receiver + Folding Skeleton Stock + Foregrip
    g.add(
      box(0.066, 0.11, 0.38, SHARED_MATS.polymer, 0, 0.005, 0.02),
      box(0.056, 0.04, 0.24, SHARED_MATS.darkMetal, 0, 0.02, 0.30), // Folding stock top bar
      box(0.044, 0.10, 0.042, SHARED_MATS.polymer, 0, -0.02, 0.40), // Buttpad
      cyl(0.014, 0.014, 0.24, 10, SHARED_MATS.steel, 0, 0.028, -0.26, Math.PI / 2),
      box(0.042, 0.11, 0.050, SHARED_MATS.polymer, 0, -0.085, 0.12, 0.22),
      box(0.032, 0.075, 0.032, SHARED_MATS.polymer, 0, -0.065, -0.18) // Vertical grip
    );

    boltGroup.add(box(0.014, 0.024, 0.065, SHARED_MATS.steel, 0.029, 0.028, -0.03));

    // Left-Front HK Charging Handle Slot (for HK Slap!)
    chargingHandle.position.set(-0.038, 0.038, -0.18);
    chargingHandle.add(cyl(0.007, 0.007, 0.034, 8, SHARED_MATS.steel, -0.014, 0, 0, 0, 0, Math.PI / 2));

    // Straight .45 ACP Magazine with Visible Rounds
    magGroup.add(box(0.040, 0.22, 0.056, isLite ? SHARED_MATS.polymer : SHARED_MATS.smokeGlass, 0, -0.14, -0.05));
    const ammoStack = isLite ? null : buildAmmoStack(magGroup, 10, 0.040, 0.19, true);
    if (ammoStack) magGroup.children[1].position.set(0, -0.14, -0.05);

    const trigger = box(0.010, 0.028, 0.012, SHARED_MATS.steel, 0, -0.048, 0.07);
    const muzzle = V3(0, 0.028, -0.38);
    applyStandardAttachments(g, muzzle, mods, 0.070, 0.0, attachmentData);

    const flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), SHARED_MATS.flash);
    flashMesh.position.set(muzzle.x, muzzle.y, muzzle.z - 0.05);
    flashMesh.visible = false;

    g.add(magGroup, boltGroup, chargingHandle, trigger, flashMesh);
    g.userData = {
      ...g.userData,
      magGroup,
      boltGroup,
      muzzle,
      flashMesh,
      parts: { trigger, chargingHandle, ammoStack }
    };
    return g;
  },

  // ----- 2. อนิเมชั่น -----
  rig: {
    rightGrip: [0, -0.085, 0.12],
    leftGrip: [0, -0.065, -0.18],
    magWell: [0, -0.12, -0.05],
    hkHandle: [-0.055, 0.038, -0.18],
    ejectPoint: [0.048, 0.032, -0.03],
    oneHanded: false
  },

  animate(ctx) {
    const { rig, parts, hands, fa, rl, rlE, ammo, max, eject } = ctx;
    const trigPull = fa < 0.07 ? 1 : 0;
    parts.trigger.position.z = 0.07 + trigPull * 0.010;

    let boltBack = fa < 0.06 ? Math.sin((Math.PI * fa) / 0.06) * 0.055 : 0;
    let magY = 0, magVis = true, chZ = -0.18, chRot = 0, shown = ammo;
    let Lp = rig.leftGrip.slice();

    if (rl >= 0) {
      [magY] = evalKeyframes(rl, [[0, 0], [0.22, 0], [0.36, -0.25], [0.46, -0.52], [0.56, -0.52], [0.72, 0], [1, 0]]);
      magVis = !(rl > 0.36 && rl < 0.54);
      if (rl > 0.56) shown = max;
      const PO = [-0.26, -0.44, 0.10];

      // HK Slap Reload Sequence! (Lock handle up first on empty -> swap mag -> SLAP handle down!)
      if (rlE) {
        Lp = evalKeyframes(rl, [
          [0, ...rig.leftGrip],
          [0.08, ...rig.hkHandle],
          [0.16, ...addOffset(rig.hkHandle, 0, 0.02, 0.06)], // pull & lock up
          [0.24, ...rig.magWell],
          [0.44, ...PO], [0.54, ...PO],
          [0.70, ...rig.magWell],
          [0.82, ...addOffset(rig.hkHandle, -0.04, 0.08, 0.04)], // wind up hand
          [0.89, ...addOffset(rig.hkHandle, 0, -0.02, 0.04)], // SLAP DOWN!
          [1, ...rig.leftGrip]
        ]);
        chZ = evalKeyframes(rl, [[0, -0.18], [0.08, -0.18], [0.16, -0.12], [0.87, -0.12], [0.91, -0.18], [1, -0.18]])[0];
        chRot = evalKeyframes(rl, [[0, 0], [0.14, 0], [0.18, 0.55], [0.87, 0.55], [0.91, 0], [1, 0]])[0];
        if (rl > 0.16 && rl < 0.90) boltBack = 0.058;
      } else {
        Lp = evalKeyframes(rl, [[0, ...rig.leftGrip], [0.22, ...rig.magWell], [0.46, ...PO], [0.56, ...PO], [0.74, ...rig.magWell], [1, ...rig.leftGrip]]);
      }
    }

    ctx.boltGroup.position.z = boltBack;
    parts.chargingHandle.position.z = chZ;
    parts.chargingHandle.rotation.z = chRot;
    ctx.magGroup.position.y = magY;
    ctx.magGroup.visible = magVis;

    if (parts.ammoStack) {
      const n = clamp(Math.ceil((shown / Math.max(1, max)) * 10), shown > 0 ? 1 : 0, 10);
      parts.ammoStack.rounds.forEach((r, idx) => { r.visible = idx < n; });
      parts.ammoStack.follower.position.y = parts.ammoStack.top - (Math.max(1, n) - 1) * parts.ammoStack.step - 0.012;
    }

    if (hands) {
      hands.indexFinger.rotation.x = -trigPull * 0.55;
      placeHands(hands, rig.rightGrip, Lp);
    }
    if (ctx.justFired) eject();
  },

  // ----- 3. สเตตัสอาวุธ -----
  stats: {
    slot: 1,
    category: 'ปืนกลมือ .45 ACP (HK Slap)',
    name: 'HK UMP-45 Tactical',
    dmg: 31,
    rpm: 620,
    mag: 25,
    magsCount: 8,
    reloadTime: 2.2,
    spread: 0.019,
    recoil: 0.024,
    pellets: 1,
    auto: true,
    moveSpeed: 1.09,
    scope: false,
    color: 0x181b21,
    desc: 'กระสุน .45 ACP แรงหยุดยั้งสูง รีโหลดตบคันรั้ง HK Slap'
  },
  ammo: { name: '.45 ACP', m: 0.0149, d: 0.01143, cd: 0.37, E: 840, Lc: 0.14, twistOpt: 35 },
  gun:  { ammo: '45acp_ump', L: 0.200, twist: 16, rif: 'groove' },
  wclass: 'smg',
  attachmentSupport: {
    sights: ['iron', 'red-dot', '2x', '3x'],
    mags: [25, 35, 50],
    barrels: ['standard', 'range', 'damage'],
    grips: ['vertical', 'angled', 'handstop'],
    stocks: ['tactical', 'lightweight'],
    muzzles: ['suppressor', 'compensator', 'flashHider'],
    triggers: ['standard', 'match', 'rapid'],
    flashlights: ['none', 'tactical', 'highPower'],
    lasers: ['none', 'red', 'green'],
    ammunition: ['standard', 'hollowPoint', 'armorPiercing']
  }
};


// ============================================================================
// WEAPON 7: Tactical Katana (อาวุธประชิดละเอียด)
// ============================================================================
const WEAPON_KATANA = {
  id: 'katana_edge',
  sounds: { melee: 'melee-swish' },

  // ----- 1. ทำโมเดล -----
  buildModel() {
    const g = new THREE.Group();
    const magGroup = new THREE.Group();
    const boltGroup = new THREE.Group();

    // Wrapped Tsuka Hilt + Brass Tsuba Guard + Curved Steel Blade
    g.add(
      box(0.026, 0.032, 0.22, SHARED_MATS.polymer, 0, -0.02, 0.08), // Tsuka handle
      cyl(0.036, 0.036, 0.010, 12, SHARED_MATS.brass, 0, -0.02, -0.03, Math.PI / 2), // Tsuba guard
      box(0.008, 0.030, 0.46, SHARED_MATS.chrome, 0, -0.014, -0.26, -0.035), // Blade body
      box(0.005, 0.018, 0.12, SHARED_MATS.steel, 0, -0.002, -0.52, -0.14) // Kissaki tip
    );

    const flashMesh = new THREE.Mesh(new THREE.BoxGeometry(0.001, 0.001, 0.001), SHARED_MATS.flash);
    flashMesh.visible = false;
    g.add(magGroup, boltGroup, flashMesh);

    g.userData = {
      magGroup,
      boltGroup,
      muzzle: V3(0, 0, -0.50),
      flashMesh,
      parts: {}
    };
    return g;
  },

  // ----- 2. อนิเมชั่น -----
  rig: {
    rightGrip: [0, -0.02, 0.08],
    leftGrip: [0, -0.02, 0.08],
    oneHanded: true
  },

  animate(ctx) {
    placeHands(ctx.hands, ctx.rig.rightGrip, ctx.rig.leftGrip);
  },

  // ----- 3. สเตตัสอาวุธ -----
  stats: {
    slot: 3,
    category: 'ดาบยุทธวิธี (ระยะกว้าง)',
    name: 'Tactical Katana',
    dmg: 75,
    heavyDmg: 130,
    range: 4.1,
    rpm: 95,
    moveSpeed: 1.20,
    color: 0xdbe3ec,
    desc: 'ดาบโค้งระยะฟันไกลที่สุด ฟันหนัก 130 ดาเมจ'
  },
  ammo: null,
  gun: null,
  wclass: null,
  attachmentSupport: null
};


// ============================================================================
// WEAPON PACK REGISTRY & ENGINE INTEGRATION BRIDGE
// ============================================================================
export const CUSTOM_WEAPON_LIST = [
  WEAPON_HK416,
  WEAPON_MINIGUN,
  WEAPON_MOSSBERG,
  WEAPON_M200,
  WEAPON_PYTHON,
  WEAPON_UMP45,
  WEAPON_KATANA
];

export const CUSTOM_WEAPONS_BY_ID = Object.fromEntries(CUSTOM_WEAPON_LIST.map((w) => [w.id, w]));

// Register all weapons into the host game's WEAPONS, AMMO, GUN, WCLASS & ATTACHMENT_SUPPORT
export function registerCustomWeapons({
  WEAPONS,
  AMMO,
  GUN,
  WCLASS,
  ATTACHMENT_SUPPORT,
  buildBallistics
}) {
  for (const def of CUSTOM_WEAPON_LIST) {
    if (def.ammo && AMMO) AMMO[def.gun.ammo] = { ...def.ammo };
    if (def.gun && GUN) GUN[def.id] = { ...def.gun };
    if (def.wclass && WCLASS) WCLASS[def.id] = def.wclass;
    if (def.attachmentSupport && ATTACHMENT_SUPPORT) {
      const support = { ...def.attachmentSupport };
      if (support.sights?.includes('red-dot')) support.sights = expandRedDotSightSupport(support.sights);
      ATTACHMENT_SUPPORT[def.id] = support;
    }

    if (WEAPONS) {
      const entry = { id: def.id, ...def.stats };
      if (buildBallistics && def.wclass && def.gun) {
        entry.ball = buildBallistics(def.id);
        entry.speed = entry.ball.v0;
        entry.spread = (entry.spread || 0) * entry.ball.accMul;
      }
      WEAPONS[def.id] = entry;
    }
  }
  return CUSTOM_WEAPONS_BY_ID;
}

// Build a custom weapon 3D model + attach operator hands
export function createCustomWeaponModel(weaponId, mods = {}, isLite = false, attachmentData = window.NEW_ATTACHMENT_DATA) {
  const def = CUSTOM_WEAPONS_BY_ID[weaponId];
  if (!def) return null;
  const group = def.buildModel(mods, isLite, attachmentData);
  const hands = attachOperatorHands(group, def.rig, isLite);
  group.userData.customWeaponId = weaponId;
  group.userData.customHands = hands;
  group.userData.gripRight = def.rig.rightGrip;
  group.userData.gripLeft = def.rig.leftGrip;
  group.userData.magWell = def.rig.magWell;
  group.userData.weaponSlot = def.stats.slot;
  return group;
}

// Run per-frame mechanical + hand animations for a custom weapon
export function animateCustomWeapon(viewmodelMesh, state, onEjectCasing) {
  if (!viewmodelMesh) return false;
  const wid = viewmodelMesh.userData?.customWeaponId;
  const def = CUSTOM_WEAPONS_BY_ID[wid];
  if (!def) return false;

  const justFired = state.fa < 0.045 && !state.wasFiringFrame;
  state.wasFiringFrame = state.fa < 0.045;

  def.animate({
    rig: def.rig,
    parts: viewmodelMesh.userData.parts,
    hands: viewmodelMesh.userData.customHands,
    magGroup: viewmodelMesh.userData.magGroup,
    boltGroup: viewmodelMesh.userData.boltGroup,
    fa: state.fa,
    rl: state.rl,
    rlE: state.rlE,
    rlN: state.rlN,
    rlMs: state.rlMs,
    dur: state.dur,
    ammo: state.ammo,
    max: state.max,
    scoped: state.scoped,
    dt: state.dt,
    justFired,
    eject: () => {
      const ep = def.rig.ejectPoint || [0.06, 0.04, 0];
      const worldPt = viewmodelMesh.localToWorld(V3(ep[0], ep[1], ep[2]));
      onEjectCasing?.(wid, worldPt);
    }
  });
  return true;
}

// The legacy game weapon inventory uses this same runtime so its models and animations live here.
export function createWeaponRuntime(config) {
  const { WEAPONS, ATTACHMENT_SUPPORT, attachmentFor, getWeaponStats, getGameplay, canInspectWeapon, onInspectWeaponToggle } = config;
  let augAssetPromise = null;
  let augBulletAsset = null;
  const augMagazineModels = {
    30: ['Magazine-for-Aug-30-rounds.gltf', 'AUG_Magazine_Root'],
    40: ['Magazine-for-Aug-40-rounds.glb', 'AUG_Mag_40rd'],
    50: ['Magazine-for-Aug-50-rounds.glb', 'AUG_Mag_50rd'],
    60: ['Magazine-for-Aug-60-rounds.glb', 'AUG_Mag_60rd'],
    75: ['Magazine-for-Aug-75-rounds.glb', 'AUG_Mag_75rd'],
    100: ['Magazine-for-Aug-100-rounds.glb', 'AUG_Mag_100rd']
  };
  const augMagazineAssetPromises = new Map();
  const deagleModels = {
    core: ['Desert-Body.glb', 'DEagle_Core_Root'],
    magazines: {
      7: ['Desert-MAG-7.glb', 'DEagle_Mag_007rd'],
      10: ['Desert-MAG-10.glb', 'DEagle_Mag_010rd'],
      14: ['Desert-MAG-14.glb', 'DEagle_Mag_014rd']
    },
    barrels: {
      damage: ['DEagle-Barrel-10-Long.glb', null, 'DE_LongBrl_Socket_Muzzle', [0.01, 0, 0.14]]
    },
    muzzles: {
      suppressor: ['Desert-Muzzles-Suppressor.glb', 'DEagle_Muzzle_01_Suppressor_Mesh'],
      compensator: ['Desert-Muzzles-Compensator.glb', 'DEagle_Muzzle_02_Compensator', 'DE_Cmp_Socket_MuzzleFlash'],
      flashHider: ['Desert-Muzzles-Flash-hider.glb', 'DEagle_Muzzle_03_FlashHider', 'DE_FH_Socket_MuzzleFlash']
    }
  };
  const glockModels = {
    core: ['G18-Body.glb', 'G18_Core_Root'],
    magazines: {
      12: ['G18-Mag-lv1.glb', 'G18_Mag_017rd', 17],
      18: ['G18-Mag-lv1.glb', 'G18_Mag_017rd', 17],
      25: ['G18-Mag-lv2.glb', 'G18_Mag_033rd', 33],
      30: ['G18-Mag-lv2.glb', 'G18_Mag_033rd', 33],
      36: ['G18-Mag-lv3.glb', 'G18_Mag_050rd', 50]
    },
    barrels: {
      range: ['G18-Barrel-10-Long.glb', 'G18_Barrel_01_Long_Tube', 0.152],
      precision: ['G18-Barrel-Match.glb', 'G18_Barrel_02_Precision_Tube', 0.122]
    },
    muzzles: {
      suppressor: ['G18-Muzzles-Suppressor.glb', 'G18_Muzzle_01_Suppressor', 'G18_Sup_Socket_MuzzleFlash'],
      compensator: ['G18-Muzzles-Compensator.glb', 'G18_Muzzle_02_Compensator', 'G18_Cmp_Socket_MuzzleFlash'],
      flashHider: ['G18-Muzzles-Flash-Hider.glb', 'G18_Muzzle_03_FlashHider', 'G18_FH_Socket_MuzzleFlash']
    },
    triggers: {
      match: ['G18-Trigger-1.glb', 'G18_Trigger_01_Precision'],
      rapid: ['G18-Trigger-2.glb', 'G18_Trigger_02_Rapid']
    }
  };
  const uspModels = {
    core: ['USP-Body.glb', 'USP_Core_Root'],
    magazines: {
      12: ['USP-MAG-12.glb', 'USP_Mag_012rd', 12, 'USPM12'],
      18: ['USP-MAG-16.glb', 'USP_Mag_016rd', 16, 'USPM16'],
      25: ['USP-MAG-24.glb', 'USP_Mag_024rd', 24, 'USPM24']
    },
    barrels: {
      range: ['USP-Barrel-Long.glb', 'USP_Barrel_01_Long', 'USP_LongBrl_Socket_Muzzle', [-0.01, 0.034, 0]],
      precision: ['USP-Barrel-Match.glb', 'USP_Barrel_02_Precision', 'USP_PrecBrl_Socket_Muzzle', [-0.01, 0.034, 0]]
    },
    muzzles: {
      suppressor: ['USP-Muzzle-Suppressor.glb', 'USP_Muzzle_01_Suppressor', 'USP_Sup_Socket_MuzzleFlash'],
      compensator: ['USP-Muzzle-MatchComp.glb', 'USP_Muzzle_02_Compensator', 'USP_Cmp_Socket_MuzzleFlash'],
      flashHider: ['USP-Muzzle-FlashHider.glb', 'USP_Muzzle_03_FlashHider', 'USP_FH_Socket_MuzzleFlash']
    },
    triggers: {
      match: ['USP-Trigger-Precision.glb', 'USP_Trigger_01_Precision', 'USP_Trigger_01_Precision_StopScrew'],
      rapid: ['USP-Trigger-Rapid.glb', 'USP_Trigger_02_Rapid', 'USP_Trigger_02_Rapid_StopScrew']
    }
  };
  const spasModels = {
    core: ['Spas-12-no-bullet.glb', 'SPAS12_Core_Root'],
    magazines: {
      12: ['magazine-12.glb', 'SPAS_Mag_12rd'],
      16: ['magazine-16.glb', 'SPAS_Mag_16rd'],
      20: ['magazine-20.glb', 'SPAS_Mag_20rd'],
      25: ['magazine-25.glb', 'SPAS_Mag_25rd']
    },
    ammunition: {
      standard: ['Spas-bullet-normal.glb', 'SPAS_Shell_01_Standard'],
      hollowPoint: ['Spas-bullet-lv2.glb', 'SPAS_Shell_02_HollowPoint'],
      armorPiercing: ['Spas-bullet-Armor-piercing.glb', 'SPAS_Shell_03_ArmorPiercing']
    },
    muzzles: {
      suppressor: ['Suppressor.glb', 'SPAS_Muzzle_01_Suppressor', 'Sup12_Socket_MuzzleFlash'],
      compensator: ['Compensator.glb', 'SPAS_Muzzle_02_Compensator', 'Cmp12_Socket_MuzzleFlash'],
      flashHider: ['Flash Hider.glb', 'SPAS_Muzzle_03_FlashHider', 'FH12_Socket_MuzzleFlash']
    },
    barrels: {
      range: ['Long-barrel.glb', 'SPAS_Barrel_LongExt']
    },
    triggers: {
      match: ['Precision trigger assembly.glb', 'SPAS_Trigger_01_Precision'],
      rapid: ['Responsive trigger assembly.glb', 'SPAS_Trigger_02_Rapid']
    }
  };
  const l115Models = {
    core: ['L115A1.glb', 'L115A1_Core_Root'],
    magazines: {
      5: ['Mag-5-rd.glb', 'L115_Mag_05rd'],
      8: ['Mag-8-rd.glb', 'L115_Mag_08rd'],
      10: ['Mag-10-rd.glb', 'L115_Mag_10rd'],
      12: ['Mag-12-rd.glb', 'L115_Mag_12rd'],
      20: ['Mag-20-rd.glb', 'L115_Mag_20rd']
    },
    barrels: {
      range: ['Long-Barrel.glb', 'L115_Barrel_01_Long', 'L115_Barrel_01_Long_Socket_Muzzle'],
      damage: ['+P-High-Power-Barrel.glb', 'L115_Barrel_02_PlusP', 'L115_Barrel_02_PlusP_Socket_Muzzle'],
      precision: ['Precision-bull-Barrel.glb', 'L115_Barrel_03_Precision', 'L115_Barrel_03_Precision_Socket_Muzzle']
    },
    muzzles: {
      suppressor: ['Muzzle-Devices-Suppressor.glb', 'L115_Muzzle_01_Suppressor', 'L115_Sup_Socket_MuzzleFlash'],
      compensator: ['Muzzle-Devices-Tank-Compensator.glb', 'L115_Muzzle_02_Compensator', 'L115_Cmp_Socket_MuzzleFlash'],
      flashHider: ['Muzzle-Devices-Flash-Hider.glb', 'L115_Muzzle_03_FlashHider', 'L115_FH_Socket_MuzzleFlash']
    },
    ammunition: {
      standard: ['Bullet-Lv1-STD-338.glb', 'L115_Ammo_01_Standard', 'L115_Ammo_01_Standard_Casing', 'L115_Ammo_01_Standard_Projectile'],
      hollowPoint: ['Bullet-Lv2-Hollow-Point.glb', 'L115_Ammo_02_HollowPoint', 'L115_Ammo_02_HollowPoint_Casing', 'L115_Ammo_02_HollowPoint_Projectile_HP'],
      armorPiercing: ['Bullet-Lv3-AP-Tungsten.glb', 'L115_Ammo_03_ArmorPiercing', 'L115_Ammo_03_ArmorPiercing_Casing', 'L115_Ammo_03_ArmorPiercing_Projectile_AP']
    }
  };
  const vectorModels = {
    core: ['KRISS-Vector.glb', 'Vector_Core_Root'],
    magazines: {
      25: ['Mag-25-rd.glb', 'Vector_Mag_25rd'],
      30: ['Mag-30-rd.glb', 'Vector_Mag_30rd'],
      35: ['Mag-35-rd.glb', 'Vector_Mag_35rd'],
      40: ['Mag-40-rd.glb', 'Vector_Mag_40rd'],
      50: ['Mag-50-rd.glb', 'Vector_Mag_50rd'],
      60: ['Mag-60-rd.glb', 'Vector_Mag_60rd']
    },
    barrels: {
      range: ['Barrel-Long-Carbine.glb', 'Vector_Barrel_01_Long', 'VecBrlLong_Socket_Muzzle'],
      damage: ['Barrel-+P-High-Power.glb', 'Vector_Barrel_02_PlusP', 'VecBrlPlusP_Socket_Muzzle']
    },
    muzzles: {
      suppressor: ['Muzzle-Devices-Osprey-Supp.glb', 'Vector_Muzzle_01_Suppressor', 'VecSup_Socket_MuzzleFlash'],
      compensator: ['Muzzle-Devices-Compensator.glb', 'Vector_Muzzle_02_Compensator', 'VecCmp_Socket_MuzzleFlash'],
      flashHider: ['Muzzle-Devices-Flash-Hider.glb', 'Vector_Muzzle_03_FlashHider', 'VecFH_Socket_MuzzleFlash']
    },
    ammunition: {
      standard: ['bullet-lv1-STD-45.glb', 'Vector_Ammo_01_Standard', 'Vector_Ammo_01_Standard_Casing', 'Vector_Ammo_01_Standard_Projectile'],
      hollowPoint: ['bullet-lv2-Hollow-point.glb', 'Vector_Ammo_02_HollowPoint', 'Vector_Ammo_02_HollowPoint_Casing', 'Vector_Ammo_02_HollowPoint_Projectile_HP'],
      armorPiercing: ['bullet-lv3-AP-Core.glb', 'Vector_Ammo_03_ArmorPiercing', 'Vector_Ammo_03_ArmorPiercing_Casing', 'Vector_Ammo_03_ArmorPiercing_Projectile_AP']
    }
  };
  const thompsonModels = {
    core: ['Thompson-Body.glb', 'Thompson_Core_Root'],
    magazines: {
      25: ['Thompson-MAG-25.glb', 'Thompson_Mag_025rd'],
      30: ['Thompson-MAG-30.glb', 'Thompson_Mag_030rd'],
      35: ['Thompson-MAG-35.glb', 'Thompson_Mag_035rd'],
      40: ['Thompson-MAG-40.glb', 'Thompson_Mag_040rd'],
      50: ['Thompson-MAG-50.glb', 'Thompson_Mag_050rd'],
      60: ['Thompson-MAG-60.glb', 'Thompson_Mag_060rd']
    },
    barrels: {
      range: ['Thompson-Barrels-Long.glb', 'Thompson_Barrel_01_Long', 'Thompson_Barrel_01_Long_Socket_Muzzle'],
      damage: ['Thompson-Barrels-High-Power.glb', 'Thompson_Barrel_02_PlusP', 'Thompson_Barrel_02_PlusP_Socket_Muzzle'],
      precision: ['Thompson-Barrels-Precision.glb', 'Thompson_Barrel_03_Precision', 'Thompson_Barrel_03_Precision_Socket_Muzzle']
    },
    muzzles: {
      suppressor: ['Thompson-Devices-Supperssor.glb', 'Thompson_Muzzle_01_Suppressor', 'Thm_Sup_Socket_MuzzleFlash'],
      compensator: ['Thompson-Devices-Cutts-Comp.glb', 'Thompson_Muzzle_02_Compensator', 'Thm_Cmp_Socket_MuzzleFlash'],
      flashHider: ['Thompson-Devices-Flash-hider.glb', 'Thompson_Muzzle_03_FlashHider', 'Thm_FH_Socket_MuzzleFlash']
    },
    stocks: {
      tactical: ['Thompson-Buttstocks-Tactical.glb', 'Thompson_Stock_01_Tactical'],
      heavy: ['Thompson-Buttstocks-Heavy.glb', 'Thompson_Stock_02_Heavy'],
      lightweight: ['Thompson-Buttstocks-Light.glb', 'Thompson_Stock_03_Light'],
      precision: ['Thompson-Buttstocks-Precision.glb', 'Thompson_Stock_04_Precision']
    },
    ammunition: {
      standard: ['Thompson-bullet-1.glb', 'Thompson_Ammo_01_Standard', 'Thompson_Ammo_01_Standard_Casing', 'Thompson_Ammo_01_Standard_Projectile'],
      hollowPoint: ['Thompson-bullet-2.glb', 'Thompson_Ammo_02_HollowPoint', 'Thompson_Ammo_02_HollowPoint_Casing', 'Thompson_Ammo_02_HollowPoint_Projectile_HP'],
      armorPiercing: ['Thompson-bullet-3.glb', 'Thompson_Ammo_03_ArmorPiercing', 'Thompson_Ammo_03_ArmorPiercing_Casing', 'Thompson_Ammo_03_ArmorPiercing_Projectile_AP'],
      highVelocity: ['Thompson-bullet-4.glb', 'Thompson_Ammo_04_HighVelocity', 'Thompson_Ammo_04_HighVelocity_Casing', 'Thompson_Ammo_04_HighVelocity_Projectile_HV']
    }
  };
  const mk48Models = {
    core: ['MK48-Mod0.glb', 'Mk48_Core_Root'],
    magazines: {
      60: ['Max-60.glb', 'Mk48_Mag_060rd'],
      100: ['Max-100.glb', 'Mk48_Mag_100rd'],
      150: ['Max-150.glb', 'Mk48_Mag_150rd'],
      200: ['Max-200.glb', 'Mk48_Mag_200rd']
    },
    barrels: {
      range: ['Barrels-Long-Barrel.glb', 'Mk48_Barrel_01_Long', 'Mk48_Barrel_01_Long_Socket_Muzzle'],
      damage: ['Barrels-+P-High-Power.glb', 'Mk48_Barrel_02_PlusP', 'Mk48_Barrel_02_PlusP_Socket_Muzzle'],
      precision: ['Barrels-Precision-Bull.glb', 'Mk48_Barrel_03_Precision', 'Mk48_Barrel_03_Precision_Socket_Muzzle']
    },
    muzzles: {
      suppressor: ['Muzzle-Devices-Suppressor.glb', 'Mk48_Muzzle_01_Suppressor', 'Mk48_Sup_Socket_MuzzleFlash'],
      compensator: ['Muzzle-Devices-Compensator.glb', 'Mk48_Muzzle_02_Compensator', 'Mk48_Cmp_Socket_MuzzleFlash'],
      flashHider: ['Muzzle-Devices-Flash-Hider.glb', 'Mk48_Muzzle_03_FlashHider', 'Mk48_FH_Socket_MuzzleFlash']
    },
    ammunition: {
      standard: ['Bullet-Lv1-STD-7-62.glb', 'Mk48_Ammo_01_Standard', 'Mk48_Ammo_01_Standard_Casing', 'Mk48_Ammo_01_Standard_Projectile'],
      hollowPoint: ['Bullet-Lv2-Hollow-Point.glb', 'Mk48_Ammo_02_HollowPoint', 'Mk48_Ammo_02_HollowPoint_Casing', 'Mk48_Ammo_02_HollowPoint_Projectile_HP'],
      armorPiercing: ['Bullet-Lv3-AP-Tungsten.glb', 'Mk48_Ammo_03_ArmorPiercing', 'Mk48_Ammo_03_ArmorPiercing_Casing', 'Mk48_Ammo_03_ArmorPiercing_Projectile_AP']
    }
  };
  const ak47Models = {
    core: ['AK-47.glb', 'AK47_Core_Root'],
    magazines: {
      30: ['Mag-30.glb', 'AK47_Mag_030rd'],
      40: ['Mag-40.glb', 'AK47_Mag_040rd'],
      50: ['Mag-50.glb', 'AK47_Mag_050rd'],
      60: ['Mag-60.glb', 'AK47_Mag_060rd'],
      75: ['Mag-75.glb', 'AK47_Mag_075rd'],
      100: ['Mag-100.glb', 'AK47_Mag_100rd']
    },
    barrels: {
      range: ['AK-Barrels-Long-Barrel.glb', 'AK47_Barrel_01_Long', 'AK47_Barrel_01_Long_Socket_Muzzle'],
      damage: ['AK-Barrels-+P-High-Power.glb', 'AK47_Barrel_02_PlusP', 'AK47_Barrel_02_PlusP_Socket_Muzzle'],
      precision: ['AK-Barrels-Precision-Bull.glb', 'AK47_Barrel_03_Precision', 'AK47_Barrel_03_Precision_Socket_Muzzle']
    },
    muzzles: {
      suppressor: ['Muzzle-Devices-PBS-I-Suppressor.glb', 'AK47_Muzzle_01_Suppressor', 'AK_Sup_Socket_MuzzleFlash'],
      compensator: ['Muzzle-Devices-DTK-Compensator.glb', 'AK47_Muzzle_02_Compensator', 'AK_Cmp_Socket_MuzzleFlash'],
      flashHider: ['Muzzle-Devices-Flash-Hider.glb', 'AK47_Muzzle_03_FlashHider', 'AK_FH_Socket_MuzzleFlash']
    },
    stocks: {
      tactical: ['Buttstocks-Tactical.glb', 'AK47_Stock_01_Tactical'],
      heavy: ['Buttstocks-Heavy-RPK.glb', 'AK47_Stock_02_Heavy'],
      lightweight: ['Buttstocks-Light-Fold.glb', 'AK47_Stock_03_Light'],
      precision: ['Buttstocks-Precision.glb', 'AK47_Stock_04_Precision']
    },
    ammunition: {
      standard: ['Bullet-Lv1-STD-7-62.glb', 'AK47_Ammo_01_Standard', 'AK47_Ammo_01_Standard_Casing', 'AK47_Ammo_01_Standard_Projectile'],
      hollowPoint: ['Bullet-Lv2-Hollow-Point.glb', 'AK47_Ammo_02_HollowPoint', 'AK47_Ammo_02_HollowPoint_Casing', 'AK47_Ammo_02_HollowPoint_Projectile_HP'],
      armorPiercing: ['Bullet-Lv3-AP-Tungsten.glb', 'AK47_Ammo_03_ArmorPiercing', 'AK47_Ammo_03_ArmorPiercing_Casing', 'AK47_Ammo_03_ArmorPiercing_Projectile_AP']
    }
  };
  const m4a1Models = {
    core: ['M4A1-Body.glb', 'M4A1_Core_Root'],
    magazines: {
      30: ['MAG-30.glb', 'M4A1_Mag_030rd'],
      40: ['MAG-40.glb', 'M4A1_Mag_040rd'],
      60: ['MAG-60.glb', 'M4A1_Mag_060rd'],
      100: ['MAG-100.glb', 'M4A1_Mag_100rd']
    },
    barrels: {
      range: ['Long-16-Barrel.glb', 'M4A1_Barrel_01_Long16', 'M4A1_Barrel_01_Long16_Socket_Muzzle'],
      precision: ['Precision-Barrel.glb', 'M4A1_Barrel_02_Precision', 'M4A1_Barrel_02_Precision_Socket_Muzzle']
    },
    muzzles: {
      suppressor: ['Muzzle-Devices-Suppressor-120c.glb', 'M4A1_Muzzle_01_Suppressor', 'M4_Sup_Socket_MuzzleFlash'],
      compensator: ['Muzzle-Devices-Compensator-90C.glb', 'M4A1_Muzzle_02_Compensator', 'M4_Cmp_Socket_MuzzleFlash'],
      flashHider: ['Muzzle-Devices-Flash-Hider-80C.glb', 'M4A1_Muzzle_03_FlashHider', 'M4_FH_Socket_MuzzleFlash']
    },
    stocks: {
      tactical: ['Stocks-Tactical-100C.glb', 'M4A1_Stock_01_Tactical'],
      heavy: ['Stocks-Heavy-120C.glb', 'M4A1_Stock_02_Heavy'],
      lightweight: ['Stocks-Lightweight-90C.glb', 'M4A1_Stock_03_Light'],
      precision: ['Stocks-Precision-130C.glb', 'M4A1_Stock_04_Precision']
    },
    ammunition: {
      standard: ['Bullet-Lv1-STD-5-56.glb', 'M4A1_Ammo_01_Standard', 'M4A1_Ammo_01_Standard_Casing', 'M4A1_Ammo_01_Standard_Projectile'],
      hollowPoint: ['Bullet-Lv2-Hollow-Point.glb', 'M4A1_Ammo_02_HollowPoint', 'M4A1_Ammo_02_HollowPoint_Casing', 'M4A1_Ammo_02_HollowPoint_Projectile_HP'],
      armorPiercing: ['Bullet-Lv3-AP-Tungsten.glb', 'M4A1_Ammo_03_ArmorPiercing', 'M4A1_Ammo_03_ArmorPiercing_Casing', 'M4A1_Ammo_03_ArmorPiercing_Projectile_AP'],
      highVelocity: ['Bullet-Lv4-High-Velocity.glb', 'M4A1_Ammo_04_HighVelocity', 'M4A1_Ammo_04_HighVelocity_Casing', 'M4A1_Ammo_04_HighVelocity_Projectile_HV']
    }
  };
  const ak47AssetPromises = new Map();
  const ak47LoadedAssets = new Map();
  const m4a1AssetPromises = new Map();
  const m4a1LoadedAssets = new Map();
  const loadM4A1Asset = (file) => {
    if (!m4a1AssetPromises.has(file)) {
      const url = new URL(`./GLB/M4A1/${file}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => {
          const valid = validateAugAsset(asset, `M4A1 asset ${file}`);
          m4a1LoadedAssets.set(file, valid);
          return valid;
        })
        .catch((error) => {
          m4a1AssetPromises.delete(file);
          throw error;
        });
      m4a1AssetPromises.set(file, promise);
    }
    return m4a1AssetPromises.get(file);
  };
  function cloneM4A1Asset(asset, rootName, isLite) {
    const source = asset.scene.getObjectByName(rootName);
    if (!source) throw new Error(`M4A1 asset is missing root "${rootName}".`);
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.userData.isWeaponOwnMesh = true;
      node.castShadow = !isLite;
      node.receiveShadow = true;
    });
    return model;
  }
  function updateM4A1Magazine(group, ammoCount) {
    const state = group?.userData?.m4a1MagazineState;
    if (!state) return;
    const ammo = Math.max(0, Math.min(state.capacity, Math.floor(Number(ammoCount) || 0)));
    const ratio = ammo / Math.max(1, state.capacity);
    if (state.capacity === 30 || state.capacity === 40) {
      const length = state.capacity === 30 ? 0.138 : 0.195;
      const curve = state.capacity === 30 ? 0.012 : 0.022;
      const springLength = 0.040 - (-length + 0.004);
      const y = ammo <= 0 ? 0.040 : 0.037 - (1 - ratio) * (0.037 - (-length + 0.020));
      const x = y >= -0.015 ? 0 : curve * Math.pow((-0.015 - y) / (length - 0.015), 1.5);
      if (state.follower) state.follower.position.set(x, y, 0);
      if (state.spring) state.spring.scale.y = Math.max(0.08, (y - (-length + 0.004) - 0.004) / springLength);
    } else if (state.capacity === 60) {
      if (state.follower) state.follower.position.y = ammo <= 0 ? 0.040 : 0.037 - (1 - ratio) * 0.192;
    } else if (state.capacity === 100) {
      const progress = Math.min(1, Math.max(0, (100 - Math.max(12, ammo)) / 88));
      if (state.rotorLeft) state.rotorLeft.rotation.x = THREE.MathUtils.degToRad(progress * 280);
      if (state.rotorRight) state.rotorRight.rotation.x = -THREE.MathUtils.degToRad(progress * 280);
      if (state.follower) state.follower.position.y = ammo >= 12 ? -0.036 : ammo <= 0 ? 0.040 : 0.037 - ((ammo - 1) / 11) * 0.073;
    }
    state.visibleRounds.forEach((round, index) => {
      if (round) round.visible = ammo > index;
    });
  }
  const loadAk47Asset = (file) => {
    if (!ak47AssetPromises.has(file)) {
      const url = new URL(`./GLB/AK-47/${file}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => {
          const valid = validateAugAsset(asset, `AK-47 asset ${file}`);
          ak47LoadedAssets.set(file, valid);
          return valid;
        })
        .catch((error) => {
          ak47AssetPromises.delete(file);
          throw error;
        });
      ak47AssetPromises.set(file, promise);
    }
    return ak47AssetPromises.get(file);
  };
  function cloneAk47Asset(asset, rootName, isLite) {
    const source = asset.scene.getObjectByName(rootName);
    if (!source) throw new Error(`AK-47 asset is missing root "${rootName}".`);
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.userData.isWeaponOwnMesh = true;
      node.castShadow = !isLite;
      node.receiveShadow = true;
    });
    return model;
  }
  function getMagazineAnimationRange(animations, node, property) {
    if (!node) return null;
    const suffix = `${node.name}.${property}`;
    const track = animations.flatMap((clip) => clip.tracks).find((candidate) => candidate.name.endsWith(suffix));
    if (!track?.times.length) return null;
    const valueSize = track.values.length / track.times.length;
    if (valueSize !== 3) return null;
    return {
      start: new THREE.Vector3().fromArray(track.values, 0),
      end: new THREE.Vector3().fromArray(track.values, track.values.length - valueSize)
    };
  }
  function updateAk47Magazine(group, ammoCount) {
    const state = group?.userData?.ak47MagazineState;
    if (!state) return;
    const cap = state.capacity;
    const ammo = Math.max(0, Math.min(cap, Math.floor(Number(ammoCount) || 0)));
    const ratio = ammo / Math.max(1, cap);
    if (cap <= 50) {
      const progress = 1 - ratio;
      state.follower.position.lerpVectors(state.followerRange.start, state.followerRange.end, progress);
      state.spring.scale.lerpVectors(state.springRange.start, state.springRange.end, progress);
    } else if (cap === 60) {
      if (state.followerRange) state.follower.position.lerpVectors(state.followerRange.start, state.followerRange.end, 1 - ratio);
    } else if (cap === 75 || cap === 100) {
      const progress = 1 - ratio;
      const rotation = THREE.MathUtils.degToRad(progress * 300);
      if (state.rotor) state.rotor.rotation.x = rotation;
      if (state.winder) state.winder.rotation.x = rotation;
      if (state.follower) state.follower.position.y = progress < 0.85 ? -0.036 : -0.036 + ((progress - 0.85) / 0.15) * 0.078;
    }
  }
  const AK47_FIRE_ACTIONS = [
    'Anim_BCGAction.002', 'Anim_FiringPinAction.005', 'Anim_EjectCoverAction.001',
    'Anim_HammerAction.003', 'Anim_RecoilSpringAction.002', 'Anim_TriggerAction.005'
  ];
  const M4A1_FIRE_ACTIONS = [
    'Anim_BoltCarrier', 'Anim_BoltHead_Lock', 'Anim_EjectionPortCover',
    'Anim_Hammer', 'Anim_Trigger'
  ];
  function playM4A1Actions(group, duration = 0, names = M4A1_FIRE_ACTIONS) {
    const actions = group?.userData?.m4a1Actions;
    if (!actions) return;
    for (const name of names) {
      const action = actions[name];
      if (!action) continue;
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = name === 'Anim_EjectionPortCover';
      if (duration > 0) action.timeScale = action.getClip().duration / duration;
      action.play();
    }
  }
  function playAk47Actions(group, duration = 0) {
    const actions = group?.userData?.ak47Actions;
    if (!actions) return;
    for (const name of AK47_FIRE_ACTIONS) {
      const action = actions[name];
      if (!action) continue;
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      if (duration > 0) action.timeScale = action.getClip().duration / duration;
      action.play();
    }
  }
  function createAk47BulletVisual(weaponId, ammunitionId = null) {
    const ammo = ammunitionId || attachmentFor(weaponId).ammunition || 'standard';
    const info = ak47Models.ammunition[ammo] || ak47Models.ammunition.standard;
    const asset = ak47LoadedAssets.get(info[0]);
    if (!asset) return null;
    const ammoRoot = cloneAk47Asset(asset, info[1], true);
    const projectile = ammoRoot.getObjectByName(info[3]);
    if (!projectile) throw new Error(`AK-47 ammunition "${ammo}" is missing its projectile model.`);
    const visual = projectile.clone(true);
    visual.position.set(0, 0, 0);
    visual.rotation.set(0, 0, 0);
    visual.scale.set(1, 1, 1);
    visual.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.userData.isWeaponOwnMesh = true;
      node.castShadow = false;
      node.receiveShadow = false;
    });
    visual.userData.ak47AmmoPart = 'projectile';
    visual.userData.ak47AmmoId = ammo;
    return visual;
  }
  function createM4A1BulletVisual(weaponId, ammunitionId = null) {
    const ammo = ammunitionId || attachmentFor(weaponId).ammunition || 'standard';
    const info = m4a1Models.ammunition[ammo] || m4a1Models.ammunition.standard;
    const asset = m4a1LoadedAssets.get(info[0]);
    if (!asset) return null;
    const ammoRoot = cloneM4A1Asset(asset, info[1], true);
    const projectile = ammoRoot.getObjectByName(info[3]);
    if (!projectile) throw new Error(`M4A1 ammunition "${ammo}" is missing its projectile model.`);
    const visual = projectile.clone(true);
    visual.position.set(0, 0, 0);
    visual.rotation.set(0, 0, 0);
    visual.scale.set(1, 1, 1);
    visual.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.userData.isWeaponOwnMesh = true;
      node.castShadow = false;
      node.receiveShadow = false;
    });
    visual.userData.m4a1AmmoPart = 'projectile';
    visual.userData.m4a1AmmoId = ammo;
    return visual;
  }
  const mk48AssetPromises = new Map();
  const loadMk48Asset = (file) => {
    if (!mk48AssetPromises.has(file)) {
      const url = new URL(`./GLB/MK48 Mod0/${file}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => validateAugAsset(asset, `MK48 asset ${file}`))
        .catch((error) => {
          mk48AssetPromises.delete(file);
          throw error;
        });
      mk48AssetPromises.set(file, promise);
    }
    return mk48AssetPromises.get(file);
  };
  function cloneMk48Asset(asset, rootName, isLite) {
    const source = asset.scene.getObjectByName(rootName);
    if (!source) throw new Error(`MK48 asset is missing its model root "${rootName}".`);
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.castShadow = !isLite;
      node.receiveShadow = true;
    });
    return model;
  }
  function playMk48Actions(group, duration = 0) {
    const actions = group?.userData?.mk48Actions;
    if (!actions) return;
    for (const name of ['Anim_BCGAction', 'Anim_FiringPinAction.003', 'Anim_FeedPawlAction', 'Anim_RecoilSpringAction', 'Anim_TriggerAction.003']) {
      const action = actions[name];
      if (!action) continue;
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      if (duration > 0) action.timeScale = action.getClip().duration / duration;
      action.play();
    }
  }
  function playMk48MagazineActions(group, duration = 0) {
    const actions = group?.userData?.mk48MagazineActions;
    if (!actions) return;
    for (const action of Object.values(actions)) {
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      if (duration > 0) action.timeScale = action.getClip().duration / duration;
      action.play();
    }
  }
  const l115AssetPromises = new Map();
  const l115LoadedAssets = new Map();
  const loadL115Asset = (file) => {
    if (!l115AssetPromises.has(file)) {
      const url = new URL(`./GLB/L115A1/${file}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => {
          const validAsset = validateAugAsset(asset, `L115A1 asset ${file}`);
          l115LoadedAssets.set(file, validAsset);
          return validAsset;
        })
        .catch((error) => {
          l115AssetPromises.delete(file);
          throw error;
        });
      l115AssetPromises.set(file, promise);
    }
    return l115AssetPromises.get(file);
  };
  function cloneL115Asset(asset, rootName, isLite) {
    const source = asset.scene.getObjectByName(rootName);
    if (!source) throw new Error(`L115A1 asset is missing its model root "${rootName}".`);
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.castShadow = !isLite;
      node.receiveShadow = true;
    });
    return model;
  }
  function updateL115Magazine(group, ammoCount) {
    const state = group?.userData?.l115MagazineState;
    if (!state) return;
    const ammo = Math.max(0, Math.min(state.capacity, Math.floor(Number(ammoCount) || 0)));
    const progress = 1 - ammo / state.capacity;
    if (state.follower) state.follower.position.y = state.followerY - progress * state.travel;
    if (state.spring) state.spring.scale.y = Math.max(0.06, state.springScale * (1 + progress * 1.8));
    state.rounds?.forEach((round, index) => { round.visible = index < ammo; });
  }
  function populateL115MagazineRounds(group) {
    const state = group.userData.l115MagazineState;
    const info = group.userData.l115AmmoInfo;
    const magazine = group.userData.l115Magazine;
    const asset = info && l115LoadedAssets.get(info[0]);
    if (!state || !magazine || !asset || state.rounds.length) return;

    const template = cloneL115Asset(asset, info[1], true);
    template.updateWorldMatrix(true, true);
    const roundBounds = new THREE.Box3().setFromObject(template);
    const radius = (roundBounds.max.y - roundBounds.min.y) * 0.5;
    const shellBounds = new THREE.Box3().setFromObject(state.shell);
    const topY = shellBounds.max.y - radius;
    const bottomY = state.followerY + radius;
    const pitch = state.capacity > 1 ? (topY - bottomY) / (state.capacity - 1) : 0;
    const centerX = shellBounds.getCenter(new THREE.Vector3()).x;

    for (let index = 0; index < state.capacity; index++) {
      const round = index === 0 ? template : template.clone(true);
      round.position.set(centerX, topY - index * pitch, (index % 2 ? 1 : -1) * 0.0015);
      magazine.add(round);
      state.rounds.push(round);
    }
    updateL115Magazine(group, group.userData.lastAmmo ?? state.capacity);
  }
  function playL115Actions(group, names, duration = 0) {
    const actions = group?.userData?.l115Actions;
    if (!actions) return;
    for (const name of names) {
      const action = actions[name];
      if (!action) continue;
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      if (duration > 0) action.timeScale = action.getClip().duration / duration;
      action.play();
    }
  }
  const vectorAssetPromises = new Map();
  const vectorLoadedAssets = new Map();
  const loadVectorAsset = (file) => {
    if (!vectorAssetPromises.has(file)) {
      const url = new URL(`./GLB/KRISS Vector/${file}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => {
          const validAsset = validateAugAsset(asset, `KRISS Vector asset ${file}`);
          vectorLoadedAssets.set(file, validAsset);
          return validAsset;
        })
        .catch((error) => {
          vectorAssetPromises.delete(file);
          throw error;
        });
      vectorAssetPromises.set(file, promise);
    }
    return vectorAssetPromises.get(file);
  };
  const thompsonAssetPromises = new Map();
  const thompsonLoadedAssets = new Map();
  const loadThompsonAsset = (file) => {
    if (!thompsonAssetPromises.has(file)) {
      const url = new URL(`./GLB/Thompson/${file}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => {
          const validAsset = validateAugAsset(asset, `Thompson asset ${file}`);
          thompsonLoadedAssets.set(file, validAsset);
          return validAsset;
        })
        .catch((error) => {
          thompsonAssetPromises.delete(file);
          throw error;
        });
      thompsonAssetPromises.set(file, promise);
    }
    return thompsonAssetPromises.get(file);
  };
  function cloneThompsonAsset(asset, rootName, isLite) {
    const source = asset.scene.getObjectByName(rootName);
    if (!source) throw new Error(`Thompson asset is missing its model root "${rootName}".`);
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.castShadow = !isLite;
      node.receiveShadow = true;
    });
    return model;
  }
  function updateThompsonMagazine(group, ammoCount) {
    const state = group?.userData?.thmMagazineState;
    if (!state) return;
    const ammo = Math.max(0, Math.min(state.capacity, Math.floor(Number(ammoCount) || 0)));
    const progress = state.capacity > 0 ? 1 - ammo / state.capacity : 1;
    if (state.follower) state.follower.position.y = state.followerY - progress * state.travel;
    if (state.spring) state.spring.scale.y = Math.max(0.06, state.springScale * (1 + progress * 1.8));
    if (state.rotor) state.rotor.rotation.x = THREE.MathUtils.degToRad(progress * 300);
    if (state.winder) state.winder.rotation.x = THREE.MathUtils.degToRad(progress * 300);
    const visibleRoundCount = Math.ceil((ammo / Math.max(1, state.capacity)) * state.rounds.length);
    state.rounds.forEach((round, index) => {
      if (round) round.visible = index < visibleRoundCount;
    });
  }
  function playThompsonActions(group, duration = 0) {
    const actions = group?.userData?.thmActions;
    if (!actions) return;
    for (const action of Object.values(actions)) {
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      if (duration > 0) action.timeScale = action.getClip().duration / duration;
      action.play();
    }
  }
  function cloneVectorAsset(asset, rootName, isLite) {
    const source = asset.scene.getObjectByName(rootName);
    if (!source) throw new Error(`KRISS Vector asset is missing its model root "${rootName}".`);
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.castShadow = !isLite;
      node.receiveShadow = true;
    });
    return model;
  }
  function updateVectorMagazine(group, ammoCount) {
    const state = group?.userData?.vectorMagazineState;
    if (!state) return;
    const ammo = Math.max(0, Math.min(state.capacity, Math.floor(Number(ammoCount) || 0)));
    const progress = state.capacity > 0 ? 1 - ammo / state.capacity : 1;
    if (state.follower) state.follower.position.y = state.followerY - progress * state.travel;
    if (state.spring) state.spring.scale.y = Math.max(0.06, state.springScale * (1 + progress * 1.8));
    if (state.rotor) state.rotor.rotation.x = THREE.MathUtils.degToRad(progress * (state.capacity >= 60 ? 300 : 280));
  }
  function playVectorActions(group, names, duration = 0) {
    const actions = group?.userData?.vectorActions;
    if (!actions) return;
    for (const name of names) {
      const action = actions[name];
      if (!action) continue;
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      if (duration > 0) action.timeScale = action.getClip().duration / duration;
      action.play();
    }
  }
  function createVectorBulletVisual(weaponId, ammunitionId = null) {
    const ammo = ammunitionId || attachmentFor(weaponId).ammunition || 'standard';
    const info = vectorModels.ammunition[ammo] || vectorModels.ammunition.standard;
    const asset = vectorLoadedAssets.get(info[0]);
    if (!asset) return null;
    const ammoRoot = cloneVectorAsset(asset, info[1], true);
    const projectile = ammoRoot.getObjectByName(info[3]);
    if (!projectile) throw new Error(`KRISS Vector ammunition "${ammo}" is missing its projectile model.`);
    const visual = projectile.clone(true);
    visual.position.set(0, 0, 0);
    visual.rotation.set(0, 0, 0);
    visual.scale.set(1, 1, 1);
    visual.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
    });
    visual.userData.vectorAmmoPart = 'projectile';
    visual.userData.vectorAmmoId = ammo;
    return visual;
  }
  function createL115BulletVisual(weaponId, ammunitionId = null) {
    const ammo = ammunitionId || attachmentFor(weaponId).ammunition || 'standard';
    const info = l115Models.ammunition[ammo] || l115Models.ammunition.standard;
    const asset = l115LoadedAssets.get(info[0]);
    if (!asset) return null;
    const ammoRoot = cloneL115Asset(asset, info[1], true);
    const projectile = ammoRoot.getObjectByName(info[3]);
    if (!projectile) throw new Error(`L115A1 ammunition "${ammo}" is missing its projectile model.`);
    const visual = projectile.clone(true);
    visual.position.set(0, 0, 0);
    visual.rotation.set(0, 0, 0);
    visual.scale.set(1, 1, 1);
    visual.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.castShadow = false;
      node.receiveShadow = false;
    });
    visual.userData.l115AmmoPart = 'projectile';
    visual.userData.l115AmmoId = ammo;
    return visual;
  }
  const deagleAssetPromises = new Map();
  const loadDeagleAsset = (file) => {
    if (!deagleAssetPromises.has(file)) {
      const url = new URL(`./GLB/Desert Eagle/${file}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => validateAugAsset(asset, `Desert Eagle asset ${file}`))
        .catch((error) => {
          deagleAssetPromises.delete(file);
          throw error;
        });
      deagleAssetPromises.set(file, promise);
    }
    return deagleAssetPromises.get(file);
  };
  function cloneDeagleAsset(asset, rootName, isLite) {
    const source = rootName ? asset.scene.getObjectByName(rootName) : asset.scene;
    if (!source) throw new Error(`Desert Eagle asset is missing its model root "${rootName}".`);
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.castShadow = !isLite;
      node.receiveShadow = true;
    });
    return model;
  }
  const glockAssetPromises = new Map();
  const loadGlockAsset = (file) => {
    if (!glockAssetPromises.has(file)) {
      const url = new URL(`./GLB/Glock-18/${file}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => validateAugAsset(asset, `Glock-18 asset ${file}`))
        .catch((error) => {
          glockAssetPromises.delete(file);
          throw error;
        });
      glockAssetPromises.set(file, promise);
    }
    return glockAssetPromises.get(file);
  };
  function cloneGlockAsset(asset, rootName, isLite) {
    const source = asset.scene.getObjectByName(rootName);
    if (!source) throw new Error(`Glock-18 asset is missing its model root "${rootName}".`);
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.castShadow = !isLite;
      node.receiveShadow = true;
    });
    return model;
  }
  const uspAssetPromises = new Map();
  const loadUspAsset = (file) => {
    if (!uspAssetPromises.has(file)) {
      const url = new URL(`./GLB/USP-Tactical/${file}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => validateAugAsset(asset, `USP Tactical asset ${file}`))
        .catch((error) => {
          uspAssetPromises.delete(file);
          throw error;
        });
      uspAssetPromises.set(file, promise);
    }
    return uspAssetPromises.get(file);
  };
  function cloneUspAsset(asset, rootName, isLite) {
    const source = asset.scene.getObjectByName(rootName);
    if (!source) throw new Error(`USP Tactical asset is missing its model root "${rootName}".`);
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.castShadow = !isLite;
      node.receiveShadow = true;
    });
    return model;
  }
  const DEAGLE_FIRE_ACTIONS = [
    'Anim_Slide', 'Anim_BoltHead', 'Anim_RecoilSprings',
    'Anim_Hammer', 'Anim_Trigger', 'Anim_FiringPin'
  ];
  function playDeagleActions(group, names, duration = 0) {
    const actions = group?.userData?.deagleActions;
    if (!actions) return;
    for (const name of names) {
      const action = actions[name];
      if (!action) continue;
      action.reset();
      action.setEffectiveTimeScale(duration > 0 ? action.getClip().duration / duration : 1);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      action.play();
    }
  }
  const GLOCK_FIRE_ACTIONS = ['Anim_Slide', 'Anim_RecoilSpring', 'Anim_Barrel', 'Anim_Trigger'];
  function playGlockActions(group, names, duration = 0) {
    const actions = group?.userData?.glockActions;
    if (!actions) return;
    for (const name of names) {
      const action = actions[name];
      if (!action) continue;
      action.reset();
      action.setEffectiveTimeScale(duration > 0 ? action.getClip().duration / duration : 1);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      action.play();
    }
  }
  const USP_FIRE_ACTIONS = ['Anim_Slide', 'Anim_RecoilSpring', 'Anim_Barrel', 'Anim_Trigger', 'Anim_Hammer'];
  function playUspActions(group, names, duration = 0) {
    const actions = group?.userData?.uspActions;
    if (!actions) return;
    for (const name of names) {
      const action = actions[name];
      if (!action) continue;
      action.reset();
      action.setEffectiveTimeScale(duration > 0 ? action.getClip().duration / duration : 1);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      action.play();
    }
  }
  const spasAssetPromises = new Map();
  const loadSpasAsset = (file) => {
    if (!spasAssetPromises.has(file)) {
      const url = new URL(`./GLB/Spas-12/${file}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => validateAugAsset(asset, `SPAS-12 asset ${file}`))
        .catch((error) => {
          spasAssetPromises.delete(file);
          throw error;
        });
      spasAssetPromises.set(file, promise);
    }
    return spasAssetPromises.get(file);
  };
  function cloneSpasAsset(asset, rootName, isLite) {
    const source = asset.scene.getObjectByName(rootName);
    if (!source) throw new Error(`SPAS-12 asset is missing its model root "${rootName}".`);
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.castShadow = !isLite;
      node.receiveShadow = true;
    });
    return model;
  }
  const augStockModels = {
    original: ['AUG_Stock_00_Default.glb', 'AUG_Stock_00_Default'],
    tactical: ['AUG_Stock_01_Tactical.glb', 'AUG_Stock_01_Tactical'],
    heavy: ['AUG_Stock_02_Heavy.glb', 'AUG_Stock_02_Heavy'],
    lightweight: ['AUG_Stock_03_Light.glb', 'AUG_Stock_03_Light'],
    precision: ['AUG_Stock_04_Precision.glb', 'AUG_Stock_04_Precision']
  };
  const augStockAssetPromises = new Map();
  const augMuzzleModels = {
    suppressor: ['AUG_Muzzle_01_Suppressor.glb', 'AUG_Muzzle_01_Suppressor'],
    compensator: ['AUG_Muzzle_02_Compensator.glb', 'AUG_Muzzle_02_Compensator'],
    flashHider: ['AUG_Muzzle_03_FlashHider.glb', 'AUG_Muzzle_03_FlashHider']
  };
  const augRedDotModels = {
    'red-dot-holo': ['RedDot_Holo.glb', 'AUG_RedDot_Holo'],
    'red-dot-microt2': ['RedDot_MicroT2.glb', 'AUG_RedDot_MicroT2'],
    'red-dot-okp7': ['RedDot_OKP7.glb', 'AUG_RedDot_OKP7'],
    'red-dot-reflex': ['RedDot_Reflex.glb', 'AUG_RedDot_Reflex'],
    'red-dot-aug06': ['AUG_06_RedDot.glb', 'AUG_RedDot_Root']
  };
  const defaultRedDotSight = 'red-dot-microt2';
  const augScopeModels = {
    '2x': ['x2.glb', 'AUG_Scope_x02'],
    '3x': ['x3.glb', 'AUG_Scope_x03'],
    '4x': ['x4.glb', 'AUG_Scope_x04'],
    '5x': ['x5.glb', 'AUG_Scope_x05'],
    '6x': ['x6.glb', 'AUG_Scope_x06'],
    '7x': ['x7.glb', 'AUG_Scope_x07'],
    '8x': ['x8.glb', 'AUG_Scope_x08'],
    '10x': ['x10.glb', 'AUG_Scope_x10'],
    '12x': ['x12.glb', 'AUG_Scope_x12'],
    '16x': ['x16.glb', 'AUG_Scope_x16'],
    '20x': ['x20.glb', 'AUG_Scope_x20'],
    '24x': ['x24.glb', 'AUG_Scope_x24'],
    '32x': ['x32.glb', 'AUG_Scope_x32']
  };
  const augScopeModelAliases = {
    rangefinder: ['rangefinder.glb', 'AUG_Scope_Rangefinder'],
    'v1-4': ['v1_4.glb', 'AUG_Scope_v1_4'],
    'v2-6': ['v2_6.glb', 'AUG_Scope_v2_6'],
    'v3-9': ['v3_9.glb', 'AUG_Scope_v3_9'],
    'v4-12': ['v4_12.glb', 'AUG_Scope_v4_12'],
    'v6-24': ['v6_24.glb', 'AUG_Scope_v6_24'],
    'v8-32': ['v8_32.glb', 'AUG_Scope_v8_32'],
    'smart-x4': ['smart_x4.glb', 'AUG_Scope_Smart_x04'],
    'smart-x6': ['smart_x4.glb', 'AUG_Scope_Smart_x04'],
    'smart-x8': ['smart_x4.glb', 'AUG_Scope_Smart_x04'],
    'smart-x2-6': ['smart_x4.glb', 'AUG_Scope_Smart_x04'],
    'smart-x4-12': ['smart_x4.glb', 'AUG_Scope_Smart_x04'],
    'smart-x3-9': ['smart_x4.glb', 'AUG_Scope_Smart_x04'],
    'smart-x6-24': ['smart_x4.glb', 'AUG_Scope_Smart_x04'],
    'smart-x8-32': ['smart_x4.glb', 'AUG_Scope_Smart_x04'],
    'thermal-x4': ['thermal_x4.glb', 'AUG_Scope_Thermal_x04']
  };
  Object.assign(augScopeModels, augScopeModelAliases);
  const otherAttachmentModels = {
    grips: {
      vertical: ['Grip_01_Vertical.glb', 'AUG_Grip_01_Vertical'],
      angled: ['Grip_02_Angled.glb', 'AUG_Grip_02_Angled'],
      rubber: ['Grip_03_Rubber.glb', 'AUG_Grip_03_Rubber'],
      handstop: ['Grip_04_HandStop.glb', 'AUG_Grip_04_HandStop']
    },
    lasers: {
      red: ['Laser_01_Red.glb', 'AUG_Laser_01_Red'],
      green: ['Laser_02_Green.glb', 'AUG_Laser_02_Green']
    },
    flashlights: {
      tactical: ['Light_01_Tactical.glb', 'AUG_Light_01_Tactical'],
      highPower: ['Light_02_HighPower.glb', 'AUG_Light_02_HighPower']
    }
  };
  const augAccessoryAssetPromises = new Map();
  function findNamedSuffix(root, suffix) {
    let result = null;
    root?.traverse((node) => {
      if (!result && node.name?.endsWith(suffix)) result = node;
    });
    return result;
  }
  function cloneAttachmentMaterials(mesh) {
    if (!mesh?.material) return [];
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const clones = materials.map((material) => material.clone());
    mesh.material = Array.isArray(mesh.material) ? clones : clones[0];
    mesh.userData.ownsMaterials = clones;
    return clones;
  }
  function validateAugAsset(asset, label) {
    let meshCount = 0;
    asset.scene.traverse((node) => { if (node.isMesh) meshCount++; });
    if (!meshCount) throw new Error(`${label} glTF contains no mesh geometry.`);
    return asset;
  }
  function cloneAugAttachment(asset, rootName, isLite) {
    const source = asset.scene.getObjectByName(rootName);
    if (!source) throw new Error(`AUG attachment is missing its root model "${rootName}".`);
    const model = source.clone(true);
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.castShadow = !isLite;
      node.receiveShadow = true;
    });
    return model;
  }
  function mountOtherAttachment(parent, host, category, id, stats, isLite, position, rotationY = 0, fallback = null) {
    const info = otherAttachmentModels[category]?.[id];
    if (!info || !parent) return;
    loadAugAccessoryAsset(info[0], 'Other').then((asset) => {
      if (host.userData.disposed) return;
      const model = cloneAugAttachment(asset, info[1], isLite);
      model.position.set(position[0], position[1], position[2]);
      model.rotation.y = rotationY;
      parent.add(model);
      if (category === 'flashlights') {
        const socket = findNamedSuffix(model, 'Socket_SpotLight');
        if (socket) {
          const lightStats = stats?.flashlight || {};
          const spot = new THREE.SpotLight(lightStats.color || 0xfff1c2, lightStats.intensity || 1.5, lightStats.range || 18, 0.4, 0.45);
          const target = new THREE.Object3D();
          target.position.x = 18;
          socket.add(spot, target);
          spot.target = target;
          host.userData.weaponSpotlight = spot;
        }
      }
      if (category === 'lasers') {
        const beam = findNamedSuffix(model, 'Socket_Origin');
        if (beam) host.userData.weaponLaserOrigin = beam;
      }
      if (fallback) fallback.visible = false;
    }).catch((error) => {
      if (!host.userData.disposed) console.error(`Failed to load ${category} model "${info[0]}":`, error);
    });
  }
  function mountScopeModel(parent, host, sightId, stats, isLite, position, rotationY = 0, fallback = null) {
    const info = augScopeModels[sightId];
    if (!info || !parent) return;
    loadAugAccessoryAsset(info[0], 'Scope').then((asset) => {
      if (host.userData.disposed) return;
      const scope = cloneAugAttachment(asset, info[1], isLite);
      scope.position.set(position[0], position[1], position[2]);
      scope.rotation.y = rotationY;
      parent.add(scope);
      const adsSocket = findNamedSuffix(scope, 'Socket_ADS_Camera');
      if (adsSocket) {
        host.updateWorldMatrix(true, true);
        host.userData.adsPosition = host.worldToLocal(adsSocket.getWorldPosition(new THREE.Vector3()));
        host.userData.adsY = -host.userData.adsPosition.y;
      }
      const lens = findNamedSuffix(scope, 'Lens_Oc') || findNamedSuffix(scope, 'Lens_Obj');
      if (lens?.isMesh) {
        const materials = cloneAttachmentMaterials(lens);
        const screenMaterials = materials.map((material) => new THREE.MeshBasicMaterial({
          map: material.map,
          side: material.side,
          transparent: true,
          opacity: 1,
          depthWrite: false,
          toneMapped: false
        }));
        lens.userData.ownsMaterials.push(...screenMaterials);
        host.userData.scopeLens = lens;
        host.userData.scopeLensBaseMaterials = materials;
        host.userData.scopeLensScreenMaterials = screenMaterials;
      }
      const reticle = findNamedSuffix(scope, 'Reticle');
      if (reticle?.isMesh) {
        const materials = cloneAttachmentMaterials(reticle);
        host.userData.scopeReticle = reticle;
        host.userData.scopeReticleMaterialState = materials.map((material) => ({
          depthTest: material.depthTest,
          depthWrite: material.depthWrite
        }));
      }
      const zoomClip = asset.animations.find((clip) => clip.name === 'Anim_Zoom');
      if (zoomClip) {
        const mixer = new THREE.AnimationMixer(scope);
        const action = mixer.clipAction(zoomClip);
        action.play();
        action.paused = true;
        host.userData.scopeZoomMixer = mixer;
        host.userData.scopeZoomAction = action;
      }
      host.userData.scopeModel = scope;
      host.userData.scopeStats = scope.userData;
      if (fallback) fallback.visible = false;
    }).catch((error) => {
      if (!host.userData.disposed) console.error(`Failed to load scope model "${info[0]}":`, error);
    });
  }
  function mountRedDotModel(parent, host, isLite, position, rotationY = 0, fallback = null, sightId = null) {
    const selectedSight = sightId || (host.userData.weaponId ? attachmentFor(host.userData.weaponId).sight : defaultRedDotSight);
    const [file, rootName] = augRedDotModels[selectedSight] ? augRedDotModels[selectedSight] : augRedDotModels[defaultRedDotSight];
    loadAugAccessoryAsset(file, 'Scope').then((asset) => {
      if (host.userData.disposed) return;
      const optic = cloneAugAttachment(asset, rootName, isLite);
      optic.position.set(position[0], position[1], position[2]);
      optic.rotation.y = rotationY;
      const reticle = findNamedSuffix(optic, 'RedDot_Reticle');
      if (reticle?.isMesh) {
        cloneAttachmentMaterials(reticle);
        const materials = Array.isArray(reticle.material) ? reticle.material : [reticle.material];
        for (const material of materials) if (material.emissive) material.emissiveIntensity = 20;
      }
      parent.add(optic);
      const adsSocket = findNamedSuffix(optic, 'Socket_Reticle_Center') || findNamedSuffix(optic, 'Socket_ADS_Camera');
      if (adsSocket) {
        host.updateWorldMatrix(true, true);
        host.userData.adsPosition = host.worldToLocal(adsSocket.getWorldPosition(new THREE.Vector3()));
        host.userData.adsY = -host.userData.adsPosition.y;
      }
      host.userData.scopeModel = optic;
      host.userData.scopeStats = optic.userData;
      if (fallback) fallback.visible = false;
    }).catch((error) => {
      if (!host.userData.disposed) console.error(`Failed to load red-dot model "${file}":`, error);
    });
  }
  const loadAugAccessoryAsset = (file, folder = 'AUG') => {
    const key = `${folder}/${file}`;
    if (!augAccessoryAssetPromises.has(key)) {
      const url = new URL(`./GLB/${folder}/${file}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => validateAugAsset(asset, `AUG accessory ${file}`))
        .catch((error) => {
          augAccessoryAssetPromises.delete(key);
          throw error;
        });
      augAccessoryAssetPromises.set(key, promise);
    }
    return augAccessoryAssetPromises.get(key);
  };
  const loadAugAsset = () => {
    if (!augAssetPromise) {
      const loader = new GLTFLoader();
      const glbUrl = new URL('./GLB/AUG/AUG-No-Magazine.glb', import.meta.url);
      const gltfUrl = new URL('./GLB/AUG/AUG-No-Magazine.gltf', import.meta.url);
      const loadGltfFallback = (error) => {
        console.warn('Unable to use AUG-No-Magazine.glb; attempting the glTF source instead.', error);
        return loader.loadAsync(gltfUrl.href).then((asset) => validateAugAsset(asset, 'AUG glTF'));
      };
      augAssetPromise = loader.loadAsync(glbUrl.href).then(
        (asset) => {
          try {
            return validateAugAsset(asset, 'AUG GLB');
          } catch (error) {
            return loadGltfFallback(error);
          }
        },
        loadGltfFallback
      ).catch((error) => {
        augAssetPromise = null;
        throw error;
      });
    }
    return augAssetPromise;
  };
  const loadAugStockAsset = (stockId) => {
    const stockInfo = augStockModels[stockId];
    if (!stockInfo) return Promise.reject(new Error(`Unknown AUG stock model: ${stockId}`));
    if (!augStockAssetPromises.has(stockId)) {
      const url = new URL(`./GLB/AUG/${stockInfo[0]}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => validateAugAsset(asset, `AUG stock ${stockId}`))
        .catch((error) => {
          augStockAssetPromises.delete(stockId);
          throw error;
        });
      augStockAssetPromises.set(stockId, promise);
    }
    return augStockAssetPromises.get(stockId);
  };
  const loadAugMagazineAsset = (capacity) => {
    const modelInfo = augMagazineModels[capacity];
    if (!modelInfo) return Promise.reject(new Error(`Unsupported AUG magazine capacity: ${capacity}`));
    if (!augMagazineAssetPromises.has(capacity)) {
      const url = new URL(`./GLB/AUG/${modelInfo[0]}`, import.meta.url);
      const promise = new GLTFLoader().loadAsync(url.href)
        .then((asset) => validateAugAsset(asset, `AUG ${capacity}-round magazine`))
        .catch((error) => {
          augMagazineAssetPromises.delete(capacity);
          throw error;
        });
      augMagazineAssetPromises.set(capacity, promise);
    }
    return augMagazineAssetPromises.get(capacity);
  };
  let augBulletAssetPromise = null;
  const loadAugBulletAsset = () => {
    if (!augBulletAssetPromise) {
      const url = new URL('./GLB/AUG/AUG-Bullet.gltf', import.meta.url);
      augBulletAssetPromise = new GLTFLoader().loadAsync(url.href).then((asset) => {
        augBulletAsset = validateAugAsset(asset, 'AUG bullet');
        return augBulletAsset;
      }).catch((error) => {
        augBulletAssetPromise = null;
        throw error;
      });
    }
    return augBulletAssetPromise;
  };
  function createAugBulletVisual(name) {
    const source = augBulletAsset?.scene.getObjectByName(name);
    if (!source) return null;
    const visual = source.clone(true);
    if (name === 'AUG_Ammo_556_Root') {
      visual.position.set(0, 0, 0);
      visual.quaternion.identity();
      visual.scale.set(1, 1, 1);
    }
    visual.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.sharedAssetResource = true;
      node.castShadow = false;
      node.receiveShadow = false;
    });
    visual.userData.augAmmoPart = name;
    return visual;
  }
  function createAugMagazineState(magazine, capacity) {
    const part = (name) => {
      const node = magazine.getObjectByName(name);
      if (!node) throw new Error(`AUG ${capacity}-round magazine is missing "${name}".`);
      return node;
    };
    const state = { capacity, follower: null, spring: null, springs: [], rotors: [], winder: null, shell: null, ammoSlots: [] };
    if (capacity === 30) {
      state.follower = part('Anim_MagFollower');
      state.spring = part('Anim_MagSpring');
      state.shell = part('Mag_Body_Solid');
      state.ammoSlots = Array.from({ length: 30 }, (_, index) => magazine.getObjectByName(`Socket_Ammo_${String(index + 1).padStart(2, '0')}`));
    } else {
      const prefix = `M${capacity}_`;
      state.follower = part(`${prefix}Anim_MagFollower`);
      if (capacity === 40 || capacity === 50) state.spring = part(`${prefix}Anim_MagSpring`);
      else if (capacity === 60) state.springs = [part(`${prefix}Anim_MagSpring_L`), part(`${prefix}Anim_MagSpring_R`)];
      else if (capacity === 75) {
        state.rotors = [part('M75_Anim_MagRotor')];
        state.winder = part('M75_Anim_DrumWinder');
      } else if (capacity === 100) {
        state.rotors = [part('M100_Anim_MagRotor_L'), part('M100_Anim_MagRotor_R')];
      }
    }
    return state;
  }
  function updateAugMagazine(group, ammoCount, capacity = 30) {
    const magazine = group?.userData?.magazineState;
    if (!magazine) return;
    const cap = magazine.capacity || capacity;
    const ammo = Math.max(0, Math.min(cap, Math.floor(Number(ammoCount) || 0)));
    if (cap === 30) {
      const zFol = ammo <= 0 ? 0.046 : 0.043 - ((ammo - 1) * 0.0059);
      if (magazine.follower) {
        const x = zFol >= -0.028 ? 0 : 0.013 * Math.pow((-0.028 - zFol) / 0.125, 1.55);
        magazine.follower.position.set(x, zFol, 0);
      }
      if (magazine.spring) magazine.spring.scale.y = Math.max(0.08, (zFol + 0.150 - 0.004) / 0.192);
      magazine.ammoSlots.forEach((slot, index) => { if (slot) slot.visible = index < ammo; });
      return;
    }
    if (cap === 40 || cap === 50) {
      const maxDrop = cap === 40 ? 0.229 : 0.287;
      const anchor = cap === 40 ? -0.210 : -0.270;
      const fullLength = cap === 40 ? 0.252 : 0.312;
      const followerY = ammo <= 0 ? 0.046 : 0.043 - ((ammo - 1) / (cap - 1)) * maxDrop;
      magazine.follower.position.y = followerY;
      magazine.spring.scale.y = Math.max(0.068, (followerY - anchor - 0.004) / fullLength);
    } else if (cap === 60) {
      const followerY = ammo <= 0 ? 0.046 : 0.043 - ((ammo - 1) / 59) * 0.218;
      magazine.follower.position.y = followerY;
      const springTop = Math.min(-0.050, followerY - 0.004);
      const scale = Math.max(0.11, (springTop + 0.197) / 0.145);
      for (const spring of magazine.springs) spring.scale.y = scale;
    } else if (cap === 75 || cap === 100) {
      const drumCapacity = cap - 12;
      const progress = Math.min(1, Math.max(0, (cap - Math.max(12, ammo)) / drumCapacity));
      const rotation = THREE.MathUtils.degToRad(progress * (cap === 75 ? 300 : 280));
      if (cap === 75) {
        magazine.rotors[0].rotation.x = rotation;
        magazine.winder.rotation.x = rotation;
      } else {
        magazine.rotors[0].rotation.x = rotation;
        magazine.rotors[1].rotation.x = -rotation;
      }
      magazine.follower.position.y = ammo >= 12 ? -0.045 : ammo <= 0 ? 0.046 : 0.043 - ((ammo - 1) / 11) * 0.088;
    }
  }
  function updateMagazineInspection(group, ga, active, dt, state = group.userData.magazineState) {
    if (!ga.mag) return false;
    if (active && !ga.magInspectionParent) {
      const parent = ga.mag.parent;
      if (!parent) return false;
      group.updateWorldMatrix(true, true);
      ga.magInspectionTransform = {
        parent,
        position: ga.mag.position.clone(),
        quaternion: ga.mag.quaternion.clone(),
        scale: ga.mag.scale.clone()
      };
      group.attach(ga.mag);
      ga.mag.visible = true;
      ga.magInspectionBasePosition = ga.mag.position.clone();
      ga.magInspectionBaseQuaternion = ga.mag.quaternion.clone();
      ga.magInspectionTargetPosition = group.userData.l115Weapon
        ? new THREE.Vector3(-0.18, 0.10, -0.08)
        : new THREE.Vector3(-0.18, 0.10, -0.10);
      ga.magInspectionTargetQuaternion = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(-0.38, -0.72, 0.42)
      );
      ga.magInspectionProgress = 0;
      ga.magInspectionParent = parent;
    }
    if (!ga.magInspectionParent) return false;
    ga.magInspectionProgress = THREE.MathUtils.damp(ga.magInspectionProgress, active ? 1 : 0, 9, dt);
    const progress = ga.magInspectionProgress;
    const eased = progress * progress * (3 - 2 * progress);
    ga.mag.position.lerpVectors(ga.magInspectionBasePosition, ga.magInspectionTargetPosition, eased);
    ga.mag.quaternion.copy(ga.magInspectionBaseQuaternion).slerp(ga.magInspectionTargetQuaternion, eased);
    if (!active && progress < 0.005) {
      const saved = ga.magInspectionTransform;
      saved.parent.attach(ga.mag);
      ga.mag.position.copy(saved.position);
      ga.mag.quaternion.copy(saved.quaternion);
      ga.mag.scale.copy(saved.scale);
      ga.magInspectionParent = null;
      ga.magInspectionTransform = null;
      return false;
    }
    return true;
  }
    const AUG_FIRE_CLIPS = new Set([
      'Anim_BCGAction', 'Anim_BoltHeadAction', 'Anim_FiringPinAction', 'Anim_HammerAction',
      'Anim_RecoilSpring_LAction', 'Anim_RecoilSpring_RAction', 'Anim_TransferBar_LAction',
      'Anim_TransferBar_RAction', 'Anim_TriggerAction', 'Mech_BCG_GroupAction',
      'Mech_FiringPin_GroupAction', 'Mech_Hammer_PivotAction', 'Mech_TransferBar_LAction',
      'Mech_TransferBar_RAction', 'Mech_TriggerAction'
    ]);
    function triggerAugFire(model) {
      const actions = model?.userData?.augFireActions;
      if (!actions?.length) return false;
      const rpm = model.userData.augRpm || 650;
      const cycle = 60 / rpm;
      for (const action of actions) {
        action.reset();
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = false;
        action.timeScale = action.getClip().duration / cycle;
        action.play();
      }
      return true;
    }
    function triggerAugChargingHandle(model) {
      const action = model?.userData?.augChargingAction;
      if (!action) return false;
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      action.play();
      return true;
    }
    function createAugWeaponModel(weaponId, weapon, isLite) {
      const group = new THREE.Group();
      const magGroup = new THREE.Group();
      const boltGroup = new THREE.Group();
      const muzzle = new THREE.Vector3(0, 0.035, -0.65);
      const flashMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.09, 0),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 })
      );
      flashMesh.position.copy(muzzle).add(new THREE.Vector3(0, 0, -0.06));
      flashMesh.visible = false;
      group.add(magGroup, boltGroup, flashMesh);
      group.userData = {
        weaponId, weaponSlot: weapon.slot, augGLB: true, magGroup, boltGroup,
        muzzle, flashMesh, augRpm: weapon.rpm || 650
      };
      const stats = ATTACHMENT_SUPPORT[weaponId] ? getWeaponStats(weaponId) : null;
      const mods = attachmentFor(weaponId);
      const magazineCapacity = Math.floor(Number(stats?.mag) || Number(weapon.mag) || 30);
      group.userData.adsY = isRedDotSight(stats?.sightId) ? -0.1375 : -0.2;
      group.userData.flashMul = stats?.flashMul || 1;
      GA.rig(group, weaponId, weapon, 'ar_aug', isLite);
      const bulletAssetPromise = magazineCapacity === 30 ? loadAugBulletAsset() : Promise.resolve(null);
      Promise.all([loadAugMagazineAsset(magazineCapacity), bulletAssetPromise]).then(([asset]) => {
        if (group.userData.disposed) return;
        const magazineInfo = augMagazineModels[magazineCapacity];
        const magazine = cloneAugAttachment(asset, magazineInfo[1], isLite);
        magazine.userData.capacity = magazineCapacity;
        if (magazineCapacity === 30) {
          for (let i = 1; i <= 30; i++) {
            const slot = magazine.getObjectByName(`Socket_Ammo_${String(i).padStart(2, '0')}`);
            if (!slot || slot.getObjectByName('AUG_Ammo_556_Root')) continue;
            const bullet = createAugBulletVisual('AUG_Ammo_556_Root');
            if (!bullet) throw new Error('AUG bullet root is missing from its glTF.');
            slot.add(bullet);
          }
        }
        group.userData.magazineState = createAugMagazineState(magazine, magazineCapacity);
        magGroup.add(magazine);
        const magazineSocket = group.userData.augCore?.getObjectByName('Socket_Magazine');
        if (magazineSocket && magGroup.parent !== magazineSocket) {
          group.remove(magGroup);
          magazineSocket.add(magGroup);
        }
        updateAugMagazine(group, group.userData.lastAmmo ?? stats?.mag ?? weapon.mag, magazineCapacity);
      }).catch((error) => {
        if (!group.userData.disposed) console.error(`AUG ${magazineCapacity}-round magazine failed to load:`, error);
      });
      loadAugAsset().then((asset) => {
        if (group.userData.disposed) return;
        const core = asset.scene.clone(true);
        group.userData.augCore = core;
        core.rotation.y = Math.PI / 2;
        core.traverse((node) => {
          if (!node.isMesh) return;
          node.userData.sharedAssetResource = true;
          node.castShadow = !isLite;
          node.receiveShadow = true;
        });
        group.add(core);
        group.userData.augCore = core;
        const ensureSocket = (name, position) => {
          let socket = core.getObjectByName(name);
          if (!socket) {
            socket = new THREE.Group();
            socket.name = name;
            socket.position.set(position[0], position[1], position[2]);
            core.add(socket);
          }
          return socket;
        };
        const mount = (name, object) => {
          const socket = core.getObjectByName(name);
          if (!socket) return false;
          socket.add(object);
          return true;
        };
        ensureSocket('Socket_Muzzle', [0.46, 0, 0]);
        ensureSocket('Socket_Rail_Top', [0.0125, 0.052, 0]);
        ensureSocket('Socket_Rail_Left', [0.115, 0.022, -0.0265]);
        ensureSocket('Socket_Rail_Right', [0.115, 0.022, 0.0265]);
        ensureSocket('Socket_Rail_Bottom', [0.09, -0.07, 0]);
        const magazineSocket = ensureSocket('Socket_Magazine', [-0.17, -0.124, 0]);
        ensureSocket('Socket_Chamber', [-0.07, 0, 0]);
        if (mods.sight === 'iron') {
          const rearSight = new THREE.Group();
          rearSight.name = 'Socket_ADS_IronSight';
          rearSight.position.set(0.0125, 0.08, 0);
          const aperture = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0025, 6, 24), SHARED_MATS.steel.clone());
          aperture.rotation.y = Math.PI / 2;
          rearSight.add(aperture);
          const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.03, 0.006), SHARED_MATS.steel.clone());
          frontPost.position.set(0.3, 0.065, 0);
          const frontDot = new THREE.Mesh(new THREE.SphereGeometry(0.003, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
          frontDot.position.set(0.3, 0.08, 0);
          core.add(rearSight, frontPost, frontDot);
          core.updateWorldMatrix(true, true);
          group.updateWorldMatrix(true, true);
          group.userData.adsPosition = group.worldToLocal(rearSight.getWorldPosition(new THREE.Vector3()));
          group.userData.adsY = -group.userData.adsPosition.y;
        }
        ensureSocket('Socket_EjectPort', [-0.17, 0.006, 0.025]);
        const stockSocket = ensureSocket('Socket_Stock', [-0.34, -0.03, 0]);
        if (otherAttachmentModels.grips[mods.grip]) {
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Bottom'), group, 'grips', mods.grip, stats, isLite, [0, 0, 0]);
        }
        const stockId = augStockModels[mods.stock] ? mods.stock : 'original';
        loadAugStockAsset(stockId).then((stockAsset) => {
          if (group.userData.disposed) return;
          const stockModel = cloneAugAttachment(stockAsset, augStockModels[stockId][1], isLite);
          core.traverse((node) => {
            if (node !== stockSocket && node.name?.startsWith('Stock_')) node.visible = false;
          });
          stockSocket.clear();
          stockSocket.add(stockModel);
          group.userData.augStock = stockModel;
          group.userData.augStockStats = stockModel.userData;
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`Failed to load AUG stock model "${stockId}":`, error);
        });
        if (stats?.sightId && stats.sightId !== 'iron' && !isRedDotSight(stats.sightId) && !augScopeModels[mods.sight]) {
          const optic = new THREE.Group();
          optic.name = 'ProceduralOptic';
          optic.add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 0.07), new THREE.MeshStandardMaterial({ color: 0x20242a, metalness: 0.75, roughness: 0.35 })));
          const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 12), new THREE.MeshStandardMaterial({ color: 0x171a20, metalness: 0.72, roughness: 0.3 }));
          tube.rotation.z = Math.PI / 2;
          optic.add(tube);
          mount('Socket_Rail_Top', optic);
        }
        if (stats?.flashlight) {
          const fallback = new THREE.Group();
          fallback.add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.1), new THREE.MeshStandardMaterial({ color: 0x181b21, metalness: 0.7, roughness: 0.4 })));
          fallback.add(new THREE.PointLight(stats.flashlight.color || 0xfff1c2, stats.flashlight.intensity || 1.5, stats.flashlight.range || 12, 2));
          mount('Socket_Rail_Left', fallback);
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Left'), group, 'flashlights', mods.flashlight, stats, isLite, [0, 0, 0], 0, fallback);
        }
        if (stats?.laser) {
          const color = stats.laser.color || 0xff3333;
          const fallback = new THREE.Group();
          fallback.add(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.025, 0.06), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4 })));
          fallback.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(14, 0, 0)]), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.62 })));
          mount('Socket_Rail_Right', fallback);
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Right'), group, 'lasers', mods.laser, stats, isLite, [0, 0, 0], 0, fallback);
        }
        const updateAugMuzzlePoint = () => {
          const endpoint = group.userData.muzzleFlashSocket || core.getObjectByName('Socket_MuzzleExit') || core.getObjectByName('Socket_Muzzle');
          if (!endpoint) return;
          core.updateWorldMatrix(true, true);
          group.updateWorldMatrix(true, false);
          group.userData.shotOrigin = endpoint;
          group.userData.shotChamber = core.getObjectByName('Socket_Chamber');
          endpoint.getWorldPosition(muzzle);
          group.worldToLocal(muzzle);
          flashMesh.position.copy(muzzle);
          if (!group.userData.muzzleFlashSocket) flashMesh.position.z -= 0.06;
        };
        const muzzleInfo = augMuzzleModels[mods.muzzle];
        if (muzzleInfo) {
          loadAugAccessoryAsset(muzzleInfo[0]).then((muzzleAsset) => {
            if (group.userData.disposed) return;
            const muzzleModel = cloneAugAttachment(muzzleAsset, muzzleInfo[1], isLite);
            const flashSocket = muzzleModel.getObjectByName(`${muzzleModel.name}_Socket_MuzzleFlash`);
            if (!flashSocket) throw new Error(`AUG muzzle "${muzzleInfo[1]}" is missing its muzzle-flash socket.`);
            const socket = core.getObjectByName('Socket_Muzzle');
            if (!socket) throw new Error('AUG core is missing Socket_Muzzle.');
            socket.clear();
            socket.add(muzzleModel);
            group.userData.augMuzzle = muzzleModel;
            group.userData.augMuzzleStats = muzzleModel.userData;
            group.userData.muzzleFlashSocket = flashSocket;
            updateAugMuzzlePoint();
          }).catch((error) => {
            if (!group.userData.disposed) console.error(`Failed to load AUG muzzle model "${mods.muzzle}":`, error);
          });
        }
        if (isRedDotSight(mods.sight)) {
          const socket = core.getObjectByName('Socket_Rail_Top');
          if (!socket) throw new Error('AUG core is missing Socket_Rail_Top.');
          socket.clear();
          mountRedDotModel(socket, group, isLite, [0, 0, 0], 0, null, mods.sight);
        }
        const scopeInfo = augScopeModels[mods.sight];
        if (scopeInfo) {
          const socket = core.getObjectByName('Socket_Rail_Top');
          if (!socket) throw new Error('AUG core is missing Socket_Rail_Top.');
          socket.clear();
          mountScopeModel(socket, group, mods.sight, stats, isLite, [0, 0, 0]);
        }
        group.remove(magGroup);
        magazineSocket.add(magGroup);
        updateAugMagazine(group, group.userData.lastAmmo ?? stats?.mag ?? weapon.mag, magazineCapacity);
        updateAugMuzzlePoint();
        const mixer = new THREE.AnimationMixer(core);
        group.userData.weaponMixer = mixer;
        group.userData.augFireActions = asset.animations
          .filter((clip) => AUG_FIRE_CLIPS.has(clip.name.replace(/\.\d+$/, '')))
          .map((clip) => mixer.clipAction(clip));
        const chargingClip = asset.animations.find((clip) => clip.name.replace(/\.\d+$/, '') === 'Mech_Charging_HandleAction');
        if (chargingClip) group.userData.augChargingAction = mixer.clipAction(chargingClip);
      }).catch((error) => {
        if (!group.userData.disposed) console.error('AUG glTF failed to load:', error);
      });
      return group;
    }
    const bm = (w,h,d,mat,x=0,y=0,z=0) => { const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat); m.position.set(x,y,z); m.castShadow=true; return m; };
    const cm = (rt,rb,l,seg,mat,x=0,y=0,z=0,rx=0,rz=0) => { const m=new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,l,seg),mat); m.position.set(x,y,z); m.rotation.set(rx,0,rz); m.castShadow=true; return m; };
    function updateSpasMagazine(group, ammoCount, capacity = 8) {
      const state = group?.userData?.spasState;
      if (!state) return;
      const cap = state.capacity || capacity;
      const ammo = Math.max(0, Math.min(cap, Math.floor(Number(ammoCount) || 0)));
      const visibleShells = cap >= 20 ? 0 : Math.ceil((ammo / cap) * state.shellSlots.length);
      state.shellSlots.forEach((slot, index) => {
        if (slot) slot.visible = index < visibleShells;
      });
      if (cap < 20) {
        const ratio = ammo / cap;
        if (state.tubeFollower) state.tubeFollower.position.x = 0.095 + ratio * 0.407;
        if (state.tubeSpring) state.tubeSpring.scale.x = Math.max(0.08, 1 - ratio * 0.9);
      } else if (state.magazineModel) {
        const rotor = state.magazineModel.getObjectByName(`M${cap}_Anim_MagRotor`);
        if (rotor) rotor.rotation.x = (1 - ammo / cap) * Math.PI * 1.6;
      }
    }
    function playSpasActions(group, names) {
      const actions = group?.userData?.spasActions;
      if (!actions) return;
      for (const name of names) {
        const action = actions[name];
        if (!action) continue;
        action.reset();
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = false;
        action.play();
      }
    }
    const SPAS_FIRE_ACTIONS = [
      'Anim_BoltAction', 'Anim_FiringPinAction', 'Anim_HammerAction',
      'Anim_PumpForendAction', 'Anim_ShellLifterAction', 'Anim_TriggerAction'
    ];

    // ================= GUN ANIMATION SYSTEM: มือตัวละคร / กลไกปืน / ไก / คัดปลอก / ชักลูกเลื่อน / เปลี่ยนแมก / ป้อนกระสุนทีละนัด / สายกระสุน =================
    const GA=(()=>{
      const V=(a,b,c)=>new THREE.Vector3(a,b,c),M=new WeakMap(),M2=new WeakMap(),sm=u=>u*u*(3-2*u),cl=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
      const env=(u,s=.14)=>sm(cl(Math.min(u/s,(1-u)/s)));const K=(p,a)=>{if(p<=a[0][0])return a[0].slice(1);for(let i=1;i<a.length;i++)if(p<=a[i][0]){const A=a[i-1],B=a[i],s=sm((p-A[0])/(B[0]-A[0]));return A.slice(1).map((v,j)=>v+(B[j+1]-v)*s);}return a[a.length-1].slice(1);};
      const O=(b,x=0,y=0,z=0)=>[b[0]+x,b[1]+y,b[2]+z],L3=(a,b,w)=>[a[0]+(b[0]-a[0])*w,a[1]+(b[1]-a[1])*w,a[2]+(b[2]-a[2])*w];
      const mt=(c,m=.4,r=.5)=>new THREE.MeshStandardMaterial({color:c,metalness:m,roughness:r});
      const glove=mt(0x1b1f27,0,.85),sleeve=mt(0x3b4a33,0,.9),brass=mt(0xd4a437,.85,.25),tipM=mt(0xb45309,.6,.35),steel=mt(0x9aa4b2,.9,.25),blk=mt(0x0a0c10,.3,.6),redSh=mt(0xb91c1c,0,.5),dk2=mt(0x1a1d24,.7,.4);
      const glass=new THREE.MeshStandardMaterial({color:0x0b1220,transparent:true,opacity:.4,roughness:.2,depthWrite:false});
      // จุดยึดของแต่ละปืน (พิกัดโมเดล): rg=มือขวา lg=มือซ้าย tr=ไก mw=ช่องแมก ej=ช่องคัดปลอก ch=คันรั้ง H=ระยะถอยลูกเลื่อน
      const CT={
        ar_aug:{c:'ar',rg:[0,-.09,-.08],lg:[0,-.075,-.28],tr:[0,-.055,-.12],mw:[0,-.04,.17],ej:[.05,.04,0],ch:[.05,.03,-.08],H:.07},
        ar_ak:{c:'ar',rg:[0,-.085,.08],lg:[0,-.045,-.215],tr:[0,-.05,.022],mw:[0,-.08,-.054],ej:[.022,.01,-.035],ch:[.045,.015,-.036],H:.095},
        m4a1:{c:'ar',rg:[0,-.09,.08],lg:[0,-.055,-.25],tr:[0,-.05,.04],mw:[0,-.08,.015],ej:[.04,.025,.02],ch:[.04,.025,-.04],H:.07},
        smg_kriss:{c:'smg',rg:[0,-.08,.08],lg:[0,-.06,-.2],tr:[0,-.05,.03],mw:[0,-.06,-.14],ej:[.045,.03,-.04],ch:[.045,.03,-.06],H:.06},
        smg_thm:{c:'smg',rg:[0,-.085,.09],lg:[0,-.075,-.185],tr:[0,-.048,.032],mw:[0,-.08,-.054],ej:[.024,.008,-.032],ch:[0,.032,-.005],H:.075},
        lmg_mk46:{c:'lmg',rg:[0,-.09,.1],lg:[0,-.06,-.36],tr:[0,-.065,.07],mw:[-.04,-.04,-.08],ej:[.056,.03,0],ch:[.062,.045,0],H:.08,latch:[0,.09,-.08],tray:[-.03,.06,-.08]},
        sr_l115:{c:'sr',rg:[0,-.075,.28],lg:[0,-.06,-.18],tr:[0,-.05,.22],mw:[0,-.06,-.03],ej:[.04,.05,.05],ch:[.075,.04,.05],H:0},
        sg_spas:{c:'sg',rg:[0,-.09,.22],lg:[0,-.02,-.3],tr:[0,-.06,.17],mw:[0,-.08,.05],ej:[.045,.03,.05],ch:[0,-.02,-.3],H:0},
        pi:{c:'pi',rg:[0,-.075,.04],lg:[-.02,-.115,.045],tr:[0,-.035,0],mw:[0,-.1,.04],ej:[.026,.06,0],ch:[.03,.05,.075],H:.08},
        me:{c:'me',rg:[0,-.03,.06],lg:[0,-.03,.06],tr:[0,0,0],mw:[0,0,0],ej:[0,0,0],ch:[0,0,0],H:0}
      };
      const PO=[-.3,-.46,.1],AR_=[.2,-.4,.55],AL_=[-.22,-.4,.5];
      let handsOn=true; // true = ใช้มือ/แขนกล่องของ GA (ไม่มีตัวละคร) / false = ให้แขนตัวละครยื่นมาจับแทน
      const leftKeys=(t,E)=>{const mw=(dy,dz=0)=>O(t.mw,0,dy,dz);
        if(t.c==='lmg')return [[0,...t.lg],[.08,...t.latch],[.14,...t.latch],[.22,...O(t.latch,.06,.08)],[.3,...mw(-.08)],[.42,...mw(-.38)],[.5,...PO],[.58,...PO],[.7,...mw(-.38)],[.76,...mw(-.08)],[.82,...t.tray],[.86,...t.tray],[.9,...t.latch],[.93,...t.ch],[.97,...O(t.ch,0,0,.1)],[1,...t.lg]];
        return [[0,...t.lg],[.1,...mw(-.06)],[.14,...mw(-.09)],[.34,...mw(-.34,-.04)],[.46,...PO],[.54,...PO],[.64,...mw(-.42,-.02)],[.76,...mw(-.09)],[.8,...mw(-.11)],[.85,...mw(-.09)],...(E&&t.H?[[.88,...t.ch],[.93,...O(t.ch,0,0,.09)],[.97,...t.ch]]:[[.9,...t.lg]]),[1,...t.lg]];};
      function rig(g,w0,w,wid,lite){
        const t=CT[w.slot===2?'pi':w.slot>=3?'me':wid];
        if(t){
          g.userData.gripRight=t.rg.slice();
          g.userData.gripLeft=t.lg.slice();g.userData.gripT=t;
          g.userData.magWell=t.mw;
        }
        if(lite)return;const mag=g.userData.magGroup,bolt=g.userData.boltGroup;if(!t||!mag||!bolt)return;
        const ga={t,mag,bolt,b0:bolt.position.clone(),w0,trig:0,adv:0,shots:0,last:-1,shown:-1,ej:0,rpm:w.rpm||600,man:(t.c==='sr'&&w.boltCycle>=.9)||t.c==='sg',cd:Math.max(.5,(w.boltCycle||1)*.8)};
        const hand=r=>{const h=new THREE.Group();h.add(bm(.07,.05,.095,glove),bm(.068,.026,.05,glove,0,-.034,-.035),bm(.02,.024,.055,glove,r?-.043:.043,.008,-.03),bm(.082,.064,.05,sleeve,0,.004,.07));return h;};
        ga.hR=hand(1);ga.hL=hand(0);ga.aR=bm(.085,.075,1,sleeve);ga.aL=bm(.085,.075,1,sleeve);
        ga.ix=new THREE.Group();ga.ix.position.set(-.012,-.012,-.04);ga.ix.add(bm(.014,.014,.05,glove,0,0,-.02));ga.hR.add(ga.ix);g.add(ga.hR,ga.hL,ga.aR,ga.aL);
        if(g.userData.deagleWeapon){
          ga.deagleGLB=true;ga.lastAmmo=-1;ga.lastReloadProgress=-1;
          ga.MK=[[0,0,0],[.14,0,0],[.34,-.25,-.04],[.46,-.52,-.1],[.54,-.52,-.1],[.64,-.34,-.02],[.76,0,0],[1,0,0]];
          ga.LK=E=>leftKeys(t,!!E);
          M.set(g,ga);return;
        }
        if(g.userData.glockWeapon){
          ga.glockGLB=true;ga.lastAmmo=-1;ga.lastReloadProgress=-1;
          ga.MK=[[0,0,0],[.14,0,0],[.34,-.25,-.04],[.46,-.52,-.1],[.54,-.52,-.1],[.64,-.34,-.02],[.76,0,0],[1,0,0]];
          ga.LK=E=>leftKeys(t,!!E);
          M.set(g,ga);return;
        }
        if(g.userData.uspWeapon){
          ga.uspGLB=true;ga.lastAmmo=-1;ga.lastReloadProgress=-1;
          ga.MK=[[0,0,0],[.14,0,0],[.34,-.25,-.04],[.46,-.52,-.1],[.54,-.52,-.1],[.64,-.34,-.02],[.76,0,0],[1,0,0]];
          ga.LK=E=>leftKeys(t,!!E);
          M.set(g,ga);return;
        }
        if(g.userData.thompsonWeapon){
          ga.thmGLB=true;ga.lastAmmo=-1;ga.dustOpened=false;
          ga.MK=[[0,0,0],[.14,0,0],[.34,-.25,-.04],[.46,-.52,-.1],[.54,-.52,-.1],[.64,-.34,-.02],[.76,0,0],[1,0,0]];
          ga.LK=E=>leftKeys(t,!!E);
          M.set(g,ga);return;
        }
        if(g.userData.augGLB){ga.augGLB=true;ga.lastReload=-1;ga.MK=[[0,0,0],[.14,0,0],[.34,-.25,-.04],[.46,-.52,-.1],[.54,-.52,-.1],[.64,-.34,-.02],[.76,0,0],[.8,-.018,0],[.85,0,0],[1,0,0]];ga.LK=E=>leftKeys(t,!!E);M.set(g,ga);return;}
        if(g.userData.spasGLB){ga.spasGLB=true;ga.lastAmmo=-1;ga.lastReload=-1;M.set(g,ga);return;}
        if(g.userData.l115Weapon){ga.l115GLB=true;ga.lastAmmo=-1;ga.boltActionActive=false;ga.MK=[[0,0,0],[.14,0,0],[.34,-.25,-.04],[.46,-.52,-.1],[.54,-.52,-.1],[.64,-.34,-.02],[.76,0,0],[.8,-.018,0],[.85,0,0],[1,0,0]];ga.LK=E=>leftKeys(t,!!E);M.set(g,ga);return;}
        if(g.userData.vectorWeapon){ga.vectorGLB=true;ga.lastAmmo=-1;ga.lastReload=-1;ga.MK=[[0,0,0],[.14,0,0],[.34,-.25,-.04],[.46,-.52,-.1],[.54,-.52,-.1],[.64,-.34,-.02],[.76,0,0],[.8,-.018,0],[.85,0,0],[1,0,0]];ga.LK=E=>leftKeys(t,!!E);M.set(g,ga);return;}
        if(g.userData.mk48Weapon){
          ga.mk48GLB=true;ga.lastAmmo=-1;
          ga.MK=[[0,0,0],[.3,0,0],[.42,-.3,0],[.5,-.6,0],[.58,-.6,0],[.7,-.3,0],[.76,0,0],[.79,-.02,0],[.82,0,0],[1,0,0]];
          ga.LK=()=>[[0,...t.lg],[.08,...t.latch],[.14,...t.latch],[.22,...O(t.latch,.06,.08)],[.3,...O(t.mw,0,-.08)],[.42,...O(t.mw,0,-.38)],[.5,...PO],[.58,...PO],[.7,...O(t.mw,0,-.38)],[.76,...O(t.mw,0,-.08)],[.82,...t.tray],[.86,...t.tray],[.9,...t.latch],[.93,...t.ch],[.97,...O(t.ch,0,0,.1)],[1,...t.lg]];
          M.set(g,ga);return;
        }
        if(g.userData.ak47Weapon){
          ga.ak47GLB=true;ga.lastAmmo=-1;ga.lastReload=-1;
          ga.MK=[[0,0,0],[.14,0,0],[.34,-.25,-.04],[.46,-.52,-.1],[.54,-.52,-.1],[.64,-.34,-.02],[.76,0,0],[.8,-.018,0],[.85,0,0],[1,0,0]];
          ga.LK=E=>leftKeys(t,!!E);
          M.set(g,ga);return;
        }
        if(g.userData.m4a1Weapon){
          ga.m4a1GLB=true;ga.lastAmmo=-1;ga.lastReload=-1;
          ga.m4a1MagazineSeatOffsetY=-0.048;
          ga.MK=[[0,0,0],[.14,0,0],[.34,-.25,-.04],[.46,-.52,-.1],[.54,-.52,-.1],[.64,-.34,-.02],[.76,0,0],[.8,-.018,0],[.85,0,0],[1,0,0]];
          ga.LK=E=>leftKeys(t,!!E);
          M.set(g,ga);return;
        }
        if(g.userData.integratedWeapon){
          ga.integratedGLB=true;ga.lastAmmo=-1;ga.lastReload=-1;
          ga.man=!!g.userData.integratedManualBolt;
          ga.MK=[[0,0,0],[.14,0,0],[.34,-.25,-.04],[.46,-.52,-.1],[.54,-.52,-.1],[.64,-.34,-.02],[.76,0,0],[.8,-.018,0],[.85,0,0],[1,0,0]];
          ga.LK=E=>leftKeys(t,!!E);
          M.set(g,ga);return;
        }
        if(t.c==='me'){ga.noL=1;ga.hL.visible=ga.aL.visible=false;M.set(g,ga);return;}
        ga.trg=bm(.012,.034,.012,steel,...t.tr);g.add(ga.trg);const e=t.ej;
        if(t.c==='pi'){ga.ham=new THREE.Group();ga.ham.position.set(0,.066,.09);ga.ham.add(bm(.008,.022,.014,steel,0,.008,.004));g.add(ga.ham);}
        if(t.c==='ar'||t.c==='smg'||t.c==='lmg'){g.add(bm(.005,.028,.085,blk,e[0]-.001,e[1],e[2]));bolt.add(bm(.008,.022,.07,steel,e[0]-.004,e[1],e[2]));}
        if(t.c==='sr'){bolt.clear();bolt.position.set(0,.04,.05);ga.b0.copy(bolt.position);const kn=new THREE.Mesh(new THREE.SphereGeometry(.015,10,8),dk2);kn.position.set(.085,0,0);bolt.add(cm(.012,.012,.2,10,steel,0,0,0,Math.PI/2),cm(.006,.006,.075,8,steel,.04,0,0,0,Math.PI/2),kn);}
        const m0=mag.children[0];
        if(t.c!=='lmg'&&m0&&m0.geometry.parameters){ // กระสุนมองเห็นในแมกกาซีน + สปริงดันขึ้น
          const gp=m0.geometry.parameters,N=10,col=new THREE.Group(),pi=t.c==='pi',len=pi?.019:.03;m0.material=glass;col.position.copy(m0.position);ga.top=gp.height/2-.014;ga.step=(gp.height-.03)/(N-1);ga.N=N;ga.rd=[];
          for(let i=0;i<N;i++){const r=new THREE.Group();r.add(cm(.0072,.0072,len,8,brass,0,0,0,Math.PI/2),cm(.0055,.0072,.014,8,tipM,0,0,-len/2-.006,Math.PI/2));r.position.set((i%2?1:-1)*Math.min(.007,gp.width*.18),ga.top-i*ga.step,0);col.add(r);ga.rd.push(r);}
          ga.fol=bm(gp.width*.8,.006,gp.depth*.8,steel);col.add(ga.fol);mag.add(col);
        }
        if(t.c==='lmg'){ // สายกระสุน 8 ข้อต่อวนลูป + ฝาครอบถาดป้อน
          ga.belt=new THREE.Group();ga.bl=[];for(let i=0;i<8;i++){const r=new THREE.Group();r.add(cm(.0072,.0072,.046,8,brass,0,0,0,0,Math.PI/2),cm(.0055,.0072,.016,8,tipM,.03,0,0,0,-Math.PI/2),bm(.05,.006,.014,steel,0,-.007,0));ga.belt.add(r);ga.bl.push(r);}g.add(ga.belt);
          ga.cov=new THREE.Group();ga.cov.position.set(.052,.08,-.08);ga.cov.add(bm(.1,.012,.17,dk2,-.05,0,0));g.add(ga.cov);
        }
        if(t.c==='sg'){ga.sh=new THREE.Group();ga.sh.add(cm(.011,.011,.034,10,redSh,0,0,0,Math.PI/2),cm(.0115,.0115,.012,10,brass,0,0,.022,Math.PI/2));ga.sh.visible=false;g.add(ga.sh);}
        const mw=(dy,dz=0)=>O(t.mw,0,dy,dz);
        ga.MK=[[0,0,0],[.14,0,0],[.34,-.25,-.04],[.46,-.52,-.1],[.54,-.52,-.1],[.64,-.34,-.02],[.76,0,0],[.8,-.018,0],[.85,0,0],[1,0,0]];
        ga.LK=E=>[[0,...t.lg],[.1,...mw(-.06)],[.14,...mw(-.09)],[.34,...mw(-.34,-.04)],[.46,...PO],[.54,...PO],[.64,...mw(-.42,-.02)],[.76,...mw(-.09)],[.8,...mw(-.11)],[.85,...mw(-.09)],...(E&&t.H?[[.88,...t.ch],[.93,...O(t.ch,0,0,.09)],[.97,...t.ch]]:[[.9,...t.lg]]),[1,...t.lg]];
        if(t.c==='lmg'){ga.MK=[[0,0,0],[.3,0,0],[.42,-.3,0],[.5,-.6,0],[.58,-.6,0],[.7,-.3,0],[.76,0,0],[.79,-.02,0],[.82,0,0],[1,0,0]];
          ga.LK=()=>[[0,...t.lg],[.08,...t.latch],[.14,...t.latch],[.22,...O(t.latch,.06,.08)],[.3,...mw(-.08)],[.42,...mw(-.38)],[.5,...PO],[.58,...PO],[.7,...mw(-.38)],[.76,...mw(-.08)],[.82,...t.tray],[.86,...t.tray],[.9,...t.latch],[.93,...t.ch],[.97,...O(t.ch,0,0,.1)],[1,...t.lg]];}
        M.set(g,ga);
      }
      const _d=V(0,0,0),_a=V(0,0,0),Z=V(0,0,1);
      function limb(m,h,a){_a.set(h[0],h[1]+.01,h[2]+.06);_d.set(a[0],a[1],a[2]).sub(_a);const l=_d.length();m.position.copy(_a).addScaledVector(_d,.5);m.scale.z=l;m.quaternion.setFromUnitVectors(Z,_d.normalize());}
      function place(ga,R,L){ga.hR.position.set(R[0],R[1],R[2]);ga.hL.position.set(L[0],L[1],L[2]);ga.hR.visible=ga.aR.visible=handsOn;ga.hL.visible=ga.aL.visible=handsOn&&!ga.noL;limb(ga.aR,R,ga.anR||AR_);if(!ga.noL)limb(ga.aL,L,AL_);}
      const magazinePoseOffset=V(0,0,0),magazineRootRotation=new THREE.Quaternion(),magazineParentRotation=new THREE.Quaternion();
      function setMagazineReloadPose(root,magazine,pose,seatOffsetY=0){
        const parent=magazine.parent;
        if(!parent)return;
        root.updateWorldMatrix(true,false);parent.updateWorldMatrix(true,false);
        root.getWorldQuaternion(magazineRootRotation);
        parent.getWorldQuaternion(magazineParentRotation).invert();
        magazinePoseOffset.set(0,pose[0],pose[1]).applyQuaternion(magazineRootRotation).applyQuaternion(magazineParentRotation);
        magazinePoseOffset.y+=seatOffsetY;
        magazine.position.copy(magazinePoseOffset);
      }
      function updateWeaponAnimations(root,dt){
        if(!root)return;
        const advance=node=>{
          const mixers=[node.userData?.weaponMixer,node.userData?.weaponMagazineMixer].filter(Boolean);
          if(mixers.length){for(const mixer of mixers)mixer.update(dt);return;}
          for(const child of node.children||[])advance(child);
        };
        const holder=root.userData?.weaponHolder;
        if(holder)for(const model of holder.children)advance(model);
        else advance(root);
      }
      function playIntegratedActions(model,names,duration=0){
        const actions=model?.userData?.integratedActions;
        if(!actions)return;
        for(const name of names||[]){
          const action=actions[name];
          if(!action)continue;
          action.reset();
          action.setLoop(THREE.LoopOnce,1);
          action.clampWhenFinished=false;
          if(duration>0)action.timeScale=action.getClip().duration/duration;
          action.play();
        }
      }
      function triggerWeaponAnimation(root,gi=0){
        if(!root)return false;
        const holder=root.userData?.weaponHolder;
        const model=holder?(holder.children[gi]||holder.children[0]):(root.userData?.augGLB||root.userData?.spasGLB||root.userData?.l115Weapon||root.userData?.mk48Weapon||root.userData?.ak47Weapon||root.userData?.m4a1Weapon||root.userData?.thompsonWeapon||root.userData?.deagleWeapon||root.userData?.glockWeapon||root.userData?.uspWeapon||root.userData?.integratedWeapon)?root:(root.children[gi]||root.children[0]||root);
        if(model.userData?.integratedWeapon){
          const rpm=Math.max(1,Number(model.userData.integratedRpm)||600);
          playIntegratedActions(model,model.userData.integratedFireAnimations,60/rpm);
          return true;
        }
        if(model.userData?.spasActions){
          const state=model.userData.spasState;
          const ammo=Math.max(0,(Number.isFinite(model.userData.spasAmmo)?model.userData.spasAmmo:state.capacity)-1);
          model.userData.spasAmmo=ammo;
          updateSpasMagazine(model,ammo,state.capacity);
          playSpasActions(model,SPAS_FIRE_ACTIONS);
          return true;
        }
        if(model.userData?.thmActions){
          playThompsonActions(model,60/Math.max(1,Number(model.userData.thmRpm)||680));
          return true;
        }
        if(model.userData?.deagleActions){
          playDeagleActions(model,DEAGLE_FIRE_ACTIONS,0.12);
          return true;
        }
        if(model.userData?.glockActions){
          playGlockActions(model,GLOCK_FIRE_ACTIONS,60/Math.max(1,Number(model.userData.glockRpm)||600));
          return true;
        }
        if(model.userData?.uspActions){
          playUspActions(model,USP_FIRE_ACTIONS,60/Math.max(1,Number(model.userData.uspRpm)||600));
          return true;
        }
        if(model.userData?.l115Actions){
          playL115Actions(model, ['Anim_FiringPinAction.001', 'Anim_TriggerAction.001'], 0.12);
          return true;
        }
        if(model.userData?.mk48Actions){
          const cycle=60/Math.max(1,Number(model.userData.mk48FireRate)||560);
          playMk48Actions(model,cycle);
          playMk48MagazineActions(model,cycle);
          return true;
        }
        if(model.userData?.ak47Actions){
          playAk47Actions(model,60/Math.max(1,Number(model.userData.ak47Rpm)||600));
          return true;
        }
        if(model.userData?.m4a1Actions){
          playM4A1Actions(model,60/Math.max(1,Number(model.userData.m4a1Rpm)||750));
          return true;
        }
        return triggerAugFire(model);
      }
      function eject(w0,gi){
        const{viewmodelMesh:vm,player,playerAvatar,muzzleGun,spawnCasing}=getGameplay();if(!vm)return;
        if(player.cameraView==='third'&&playerAvatar){
          const worldGun=muzzleGun(gi);
          if(worldGun){
            worldGun.updateWorldMatrix(true,false);
            const port=(worldGun.userData.augCore||worldGun.userData.spasCore||worldGun.userData.l115Core||worldGun.userData.vectorCore||worldGun.userData.mk48Core||worldGun.userData.ak47Core||worldGun.userData.m4a1Core||worldGun.userData.thmCore||worldGun.userData.deagleCore||worldGun.userData.glockCore||worldGun.userData.uspCore)?.getObjectByName('Socket_EjectPort');
            const origin=port?port.getWorldPosition(V(0,0,0)):worldGun.localToWorld((worldGun.userData.muzzle||V(0,0,-.3)).clone().add(V(.08,.02,0)));
            spawnCasing(w0,origin,player.yaw,worldGun.userData.l115CasingTemplate||worldGun.userData.vectorCasingTemplate||worldGun.userData.spasCasingTemplate||worldGun.userData.mk48CasingTemplate||worldGun.userData.ak47CasingTemplate||worldGun.userData.m4a1CasingTemplate||worldGun.userData.thmCasingTemplate);return;
          }
        }
        const D=M2.get(vm);let g=vm;
        if(D){D.n++;g=(gi===0||gi===1)?(gi?D.b:D.a):(D.n%2?D.a:D.b);D.t.set(g,performance.now());const f=g.userData.flashMesh;if(f){f.visible=true;f.rotation.z=Math.random()*3;setTimeout(()=>{f.visible=false;},45);}}
        const ga=M.get(g),port=(g.userData.augCore||g.userData.spasCore||g.userData.l115Core||g.userData.vectorCore||g.userData.mk48Core||g.userData.ak47Core||g.userData.m4a1Core||g.userData.thmCore||g.userData.deagleCore||g.userData.glockCore||g.userData.uspCore)?.getObjectByName('Socket_EjectPort');
        if(port){g.updateWorldMatrix(true,false);spawnCasing(w0,port.getWorldPosition(V(0,0,0)),player.yaw,g.userData.l115CasingTemplate||g.userData.vectorCasingTemplate||g.userData.spasCasingTemplate||g.userData.mk48CasingTemplate||g.userData.ak47CasingTemplate||g.userData.m4a1CasingTemplate||g.userData.thmCasingTemplate);return;}
        const ej=ga?ga.t.ej:[.14,.06,-.12];spawnCasing(w0,g.localToWorld(V(ej[0],ej[1],ej[2])),player.yaw,g.userData.l115CasingTemplate||g.userData.vectorCasingTemplate||g.userData.spasCasingTemplate||g.userData.mk48CasingTemplate||g.userData.ak47CasingTemplate||g.userData.m4a1CasingTemplate||g.userData.thmCasingTemplate);
      }
      function dual(g,side){const ga=M.get(g);if(!ga)return;ga.dual=1;ga.noL=1;ga.rpm/=2;ga.hL.visible=ga.aL.visible=false;ga.anR=side?[-.2,-.4,.55]:[.2,-.4,.55];}
      function setDual(g,a,b){M2.set(g,{a,b,n:0,t:new Map()});}
      // อัปเดตอนิเมชันปืนมุมมองบุคคลที่ 1 — คืน true ถ้าปืนนี้มีระบบอนิเมชัน
      function update(vm,c){
        const D=M2.get(vm);if(D){const P=c.pair||{};[D.a,D.b].forEach((g,i)=>update(g,{...c,ammo:P.ammo?P.ammo[i]:Math.ceil(c.ammo/2),max:P.max||Math.max(1,Math.ceil(c.max/2)),fa:(c.now-(D.t.get(g)||0))/1000,rl:P.rl?P.rl[i]:c.rl,rlE:P.rlE?P.rlE[i]:c.rlE,dur:P.dur?P.dur[i]:c.dur}));return true;}
        const ga=M.get(vm);if(!ga)return false;const t=ga.t,p=c.rl,fa=c.fa,dt=c.dt,wall=THREE.MathUtils.clamp(Number(c.wall)||0,0,1),usingL115Model=ga.l115GLB&&!!vm.userData.l115Core;let Lp=t.lg.slice(),Rp=t.rg.slice(),dz=0,hu=0,mo=[0,0],mv=true,cv=0,sh=null,ammo=c.ammo,fo=0;if(p>=0)fo=env(p);
        if(ga.thmGLB){
          const core=vm.userData.thmCore;
          const bcg=core?.getObjectByName('Anim_BoltCarrier');
          const spring=core?.getObjectByName('Anim_RecoilSpring');
          const dustDoor=core?.getObjectByName('Anim_EjectionPortCover');
          const trigger=core?.getObjectByName('Anim_Trigger');
          const hammer=core?.getObjectByName('Anim_Hammer');
          const firingPin=core?.getObjectByName('Anim_FiringPin');
          const feedRound=vm.userData.thmFeedRound;
          updateThompsonMagazine(vm,ammo);
          ga.trig+=((fa<0.08?1:0)-ga.trig)*cl(dt*40);
          if(ga.lastAmmo>=0&&ammo<ga.lastAmmo&&p<0){
            ga.dustOpened=true;
            eject(ga.w0);
          }
          ga.lastAmmo=ammo;
          vm.userData.lastAmmo=ammo;

          let boltOffset=ammo>0?-0.075:0.0,hammerRot=0,pinPush=0,feedProgress=-1;
          if(p>=0){
            Lp=K(p,ga.LK(c.rlE));
            mo=K(p,ga.MK);
            mv=!(p>0.36&&p<0.50);
            if(c.rlE&&p>=0.85){
              const q=(p-0.85)/0.15;
              boltOffset=-0.075*smoothstep(cl(q*1.4));
              ga.dustOpened=true;
            }
          }else{
            const cycle=cl(0.85*60/ga.rpm,0.04,0.10);
            if(fa<cycle){
              const q=fa/cycle;
              hammerRot=q<0.25?36*Math.sin((q/0.25)*Math.PI):0;
              if(q<0.30){
                boltOffset=THREE.MathUtils.lerp(-0.075,0.0,q/0.30);
                feedProgress=q/0.30;
              }else if(q<0.72){
                boltOffset=THREE.MathUtils.lerp(0.0,-0.082,(q-0.30)/0.42);
                pinPush=q<0.38?0.008:0;
              }else{
                boltOffset=THREE.MathUtils.lerp(-0.082,ammo>0?-0.075:0.0,(q-0.72)/0.28);
              }
            }
          }

          if(bcg?.userData._restPos)bcg.position.x=bcg.userData._restPos.x+boltOffset;
          if(spring?.userData._restScale)spring.scale.x=spring.userData._restScale.x*THREE.MathUtils.clamp((0.105+boltOffset)/0.105,0.22,1);
          if(trigger?.userData._restRot)trigger.rotation.z=trigger.userData._restRot.z-THREE.MathUtils.degToRad(14*ga.trig);
          if(hammer?.userData._restRot)hammer.rotation.z=hammer.userData._restRot.z-THREE.MathUtils.degToRad(hammerRot);
          if(firingPin?.userData._restPos)firingPin.position.x=firingPin.userData._restPos.x+pinPush;
          if(dustDoor?.userData._restRot){
            const target=dustDoor.userData._restRot.x+(ga.dustOpened?THREE.MathUtils.degToRad(105):0);
            dustDoor.rotation.x=THREE.MathUtils.lerp(dustDoor.rotation.x,target,cl(dt*24));
          }
          if(feedRound){
            feedRound.visible=feedProgress>=0&&feedProgress<0.95&&ammo>0;
            if(feedRound.visible){
              feedRound.position.set(THREE.MathUtils.lerp(-0.041,0,feedProgress),THREE.MathUtils.lerp(-0.038,0,feedProgress),0);
            }
          }
          const inspecting=updateMagazineInspection(vm,ga,!!c.inspectMag,dt,vm.userData.thmMagazineState);
          if(inspecting){ga.mag.visible=true;Lp=L3(t.lg,[-0.22,0.10,-0.08],ga.magInspectionProgress);}
          else{ga.mag.position.set(0,mo[0],mo[1]);ga.mag.visible=mv;}
          Rp=L3(Rp,[Rp[0],Rp[1]+0.035*wall,Rp[2]+0.06*wall],wall);
          Lp=L3(Lp,[Lp[0]-0.08*wall,Lp[1]+0.10*wall,Lp[2]+0.10*wall],wall);
          ga.ix.rotation.x=-ga.trig*0.55;
          place(ga,Rp,Lp);
          return true;
        }
        if(ga.deagleGLB){
          const magazine=vm.userData.deagleMagazine;
          if(p>=0)Lp=K(p,ga.LK(c.rlE));
          if(ga.lastAmmo>=0&&ammo<ga.lastAmmo){
            playDeagleActions(vm,DEAGLE_FIRE_ACTIONS,0.12);
            if(p<0)eject(ga.w0);
          }
          if(p>=0&&ga.lastReloadProgress<0)playDeagleActions(vm,['Anim_MagRelease'],0.2);
          if(c.rlE&&p>=0.88&&ga.lastReloadProgress<0.88){
            playDeagleActions(vm,['Anim_Slide','Anim_SlideStop','Anim_BoltHead'],0.25);
          }
          if(magazine){
            magazine.visible=!(p>0.24&&p<0.54);
            const base=magazine.userData.deagleBasePosition;
            if(base){
              magazine.position.copy(base);
              if(p>=0.24&&p<0.54)magazine.position.y-=0.055;
            }
          }
          ga.lastAmmo=ammo;
          ga.lastReloadProgress=p;
          ga.trig+=((fa<0.09?1:0)-ga.trig)*cl(dt*40);
          ga.ix.rotation.x=-ga.trig*0.55;
          place(ga,Rp,Lp);
          updateWeaponAnimations(vm,dt);
          return true;
        }
        if(ga.glockGLB){
          const magazine=vm.userData.glockMagazine;
          if(p>=0)Lp=K(p,ga.LK(c.rlE));
          if(ga.lastAmmo>=0&&ammo<ga.lastAmmo){
            playGlockActions(vm,GLOCK_FIRE_ACTIONS,60/Math.max(1,Number(vm.userData.glockRpm)||600));
            if(p<0)eject(ga.w0);
          }
          if(p>=0&&ga.lastReloadProgress<0)playGlockActions(vm,['Anim_MagRelease'],0.2);
          if(c.rlE&&p>=0.88&&ga.lastReloadProgress<0.88){
            playGlockActions(vm,['Anim_Slide','Anim_SlideStop'],0.25);
          }
          updateGlockMagazine(vm,ammo,vm.userData.glockMagazineCapacity);
          if(magazine){
            magazine.visible=!(p>0.24&&p<0.54);
            const base=magazine.userData.glockBasePosition;
            if(base){
              magazine.position.copy(base);
              if(p>=0.24&&p<0.54)magazine.position.y-=0.055;
            }
          }
          ga.lastAmmo=ammo;
          ga.lastReloadProgress=p;
          ga.trig+=((fa<0.09?1:0)-ga.trig)*cl(dt*40);
          ga.ix.rotation.x=-ga.trig*0.55;
          place(ga,Rp,Lp);
          updateWeaponAnimations(vm,dt);
          return true;
        }
        if(ga.uspGLB){
          const magazine=vm.userData.uspMagazine;
          if(p>=0)Lp=K(p,ga.LK(c.rlE));
          if(ga.lastAmmo>=0&&ammo<ga.lastAmmo){
            playUspActions(vm,USP_FIRE_ACTIONS,60/Math.max(1,Number(vm.userData.uspRpm)||300));
            if(p<0)eject(ga.w0);
          }
          if(p>=0&&ga.lastReloadProgress<0)playUspActions(vm,['Anim_MagRelease'],0.2);
          if(c.rlE&&p>=0.88&&ga.lastReloadProgress<0.88){
            playUspActions(vm,['Anim_Slide','Anim_SlideStop','Anim_Hammer'],0.25);
          }
          updateUspMagazine(vm,ammo,vm.userData.uspMagazineCapacity);
          if(magazine){
            magazine.visible=!(p>0.24&&p<0.54);
            const base=magazine.userData.uspBasePosition;
            if(base){
              magazine.position.copy(base);
              if(p>=0.24&&p<0.54)magazine.position.y-=0.055;
            }
          }
          ga.lastAmmo=ammo;
          ga.lastReloadProgress=p;
          ga.trig+=((fa<0.09?1:0)-ga.trig)*cl(dt*40);
          ga.ix.rotation.x=-ga.trig*0.55;
          place(ga,Rp,Lp);
          updateWeaponAnimations(vm,dt);
          return true;
        }
        if(ga.spasGLB){
          const state=vm.userData.spasState;
          updateSpasMagazine(vm,ammo,c.max);
          const pulledCount=Math.max(0,Math.min(state.capacity,Number(c.inspectShellCount)||0));
          ga.spasPulledShells=ga.spasPulledShells||[];
          if(ga.spasInspectionShell)ga.spasInspectionShell.visible=pulledCount===0;
          while(ga.spasPulledShells.length<pulledCount){
            const template=state.shellSlots?.[ga.spasPulledShells.length]?.children?.[0];
            if(!template)break;
            const shell=template.clone(true);
            shell.position.set(-0.02,0.12,-0.02);
            shell.rotation.set(-0.25,-0.85,0.55);
            shell.scale.setScalar(1.55);
            vm.add(shell);
            ga.spasPulledShells.push({ shell, progress: 0 });
          }
          ga.spasPulledShells.forEach((entry,index)=>{
            const target=new THREE.Vector3(-0.20-(index*0.045),0.12,-0.08);
            const source=new THREE.Vector3(-0.02,0.12,-0.02);
            if(c.inspectMag){
              entry.progress=THREE.MathUtils.damp(entry.progress||0,1,10,dt);
              const eased=entry.progress*entry.progress*(3-2*entry.progress);
              const mid=new THREE.Vector3(-0.12,0.22,-0.04);
              if(eased<0.48){
                const segment=eased/0.48;
                entry.shell.position.lerpVectors(source,mid,segment*segment*(3-2*segment));
              }else{
                const segment=(eased-0.48)/0.52;
                entry.shell.position.lerpVectors(mid,target,segment*segment*(3-2*segment));
              }
              entry.shell.rotation.z=0.55*Math.sin(eased*Math.PI);
              Lp=L3(t.lg,[-0.22,0.10,-0.08],eased);
            }else{
              entry.progress=THREE.MathUtils.damp(entry.progress||1,0,12,dt);
              const eased=entry.progress*entry.progress*(3-2*entry.progress);
              entry.shell.position.lerpVectors(source,target,1-eased);
              Lp=L3(t.lg,[-0.22,0.10,-0.08],1-eased);
              entry.shell.visible=entry.progress>0.035;
              if(entry.progress<0.035)vm.remove(entry.shell);
            }
          });
          if(!c.inspectMag)ga.spasPulledShells=ga.spasPulledShells.filter(entry=>entry.shell.parent===vm);
          if(state?.capacity>=20){
            const inspectingDrum=updateMagazineInspection(vm,ga,!!c.inspectMag,dt);
            if(inspectingDrum)ga.mag.visible=true;
            if(inspectingDrum)Lp=L3(t.lg,[-0.22,0.10,-0.08],ga.magInspectionProgress);
          }
            else if(c.inspectMag){
              Lp=L3(t.lg,[-0.22,0.10,-0.08],1);
              if(!ga.spasInspectionShell){
                const shellTemplate=state.shellSlots?.[0]?.children?.[0];
                if(shellTemplate){
                  const shell=shellTemplate.clone(true);
                  shell.position.set(-0.02,0.12,-0.02);
                  shell.rotation.set(-0.25,-0.85,0.55);
                  shell.scale.setScalar(2.0);
                  vm.add(shell);ga.spasInspectionShell=shell;ga.spasInspectionProgress=0;
                }
              }
              ga.spasInspectionProgress=THREE.MathUtils.damp(ga.spasInspectionProgress||0,1,9,dt);
              const q=ga.spasInspectionProgress*ga.spasInspectionProgress*(3-2*ga.spasInspectionProgress);
              if(ga.spasInspectionShell)ga.spasInspectionShell.position.lerpVectors(new THREE.Vector3(-0.02,0.12,-0.02),new THREE.Vector3(-0.20,0.10,-0.08),q);
            }else if(ga.spasInspectionShell){
              ga.spasInspectionProgress=THREE.MathUtils.damp(ga.spasInspectionProgress||0,0,9,dt);
              const q=ga.spasInspectionProgress*ga.spasInspectionProgress*(3-2*ga.spasInspectionProgress);
              ga.spasInspectionShell.position.lerpVectors(new THREE.Vector3(-0.02,0.12,-0.02),new THREE.Vector3(-0.20,0.10,-0.08),q);
              if(ga.spasInspectionProgress<0.005){vm.remove(ga.spasInspectionShell);ga.spasInspectionShell=null;}
            }
          if(c.inspectMag&&state?.shellSlots){
            const visibleShellCount=Math.max(0,ammo-pulledCount);
            state.shellSlots.forEach((slot,index)=>{slot.visible=index<visibleShellCount;});
            vm.userData.spasChamberInspect=true;
          }else vm.userData.spasChamberInspect=false;
          if(ga.lastAmmo>=0&&ammo<ga.lastAmmo)playSpasActions(vm,SPAS_FIRE_ACTIONS);
          if(ga.lastAmmo>=0&&ammo>ga.lastAmmo&&p>=0&&state.capacity<20)playSpasActions(vm,['Anim_ShellLifterAction']);
          if(p>=.88&&ga.lastReload<.88)playSpasActions(vm,['Anim_BoltAction','Anim_PumpForendAction']);
          ga.lastReload=p;
          if(state.capacity>=20)ga.mag.position.y=p>=0?-Math.sin(p*Math.PI)*.25:0;
          if(p>=0&&state.capacity<20){
            const elapsed=p*c.dur,n=c.rlN||1,pm=c.rlMs||500,feed=O(t.mw,0,0,0);
            if(elapsed<n*pm){
              const i=Math.floor(elapsed/pm),u=(elapsed-i*pm)/pm;
              let hand=K(u,[[0,...O(feed,0,-.07)],[.28,...PO],[.38,...PO],[.7,...O(feed,0,-.09)],[.82,...feed],[1,...O(feed,0,-.07)]]);
              if(i===0)hand=L3(t.lg,hand,sm(cl(u/.25)));
              Lp=hand;
            }else{
              const q=(elapsed-n*pm)/450;
              Lp=L3(O(feed,0,-.07),O(t.lg,0,0,K(q,[[0,0],[.4,.13],[.6,.13],[1,0]])[0]),sm(cl(q/.2)));
            }
          }else if(p<0&&fa>=.1&&fa<.6){
            const q=(fa-.1)/.5;
            if(!c.scoped)fo=Math.max(fo,env(q));
            const dzPump=K(q,[[0,0],[.45,.13],[.55,.13],[1,0]])[0];
            Lp=O(t.lg,0,0,dzPump);
            if(q>.46&&!ga.ej){ga.ej=1;eject(ga.w0);}
          }
          if(fa<.1)ga.ej=0;
          ga.lastAmmo=ammo;
          vm.userData.spasAmmo=ammo;
          ga.trig+=((fa<.09?1:0)-ga.trig)*cl(dt*40);
          ga.ix.rotation.x=-ga.trig*.55;
          place(ga,Rp,Lp);
          updateWeaponAnimations(vm,dt);
          return true;
        }
        if(ga.augGLB){
          vm.userData.lastAmmo=ammo;
          updateAugMagazine(vm,ammo,c.max);
          ga.trig+=((fa<.09?1:0)-ga.trig)*cl(dt*40);
          if(ga.lastAmmo>=0&&ammo<ga.lastAmmo)triggerAugFire(vm);
          if(p>=.88&&ga.lastReload<.88)triggerAugChargingHandle(vm);
          ga.lastReload=p;
          ga.lastAmmo=ammo;
          if(p>=0){Lp=K(p,ga.LK(c.rlE));mo=K(p,ga.MK);mv=!(p>.36&&p<.5);}
          const inspectingMagazine=updateMagazineInspection(vm,ga,!!c.inspectMag,dt);
          if(inspectingMagazine){ga.mag.visible=true;Lp=L3(t.lg,[-0.22,0.10,-0.08],ga.magInspectionProgress);}
          else{ga.mag.position.set(0,mo[0],mo[1]);ga.mag.visible=mv;}
          ga.ix.rotation.x=-ga.trig*.55;place(ga,Rp,Lp);updateWeaponAnimations(vm,dt);
          return true;
        }
        if(ga.vectorGLB){
          vm.userData.lastAmmo=ammo;
          updateVectorMagazine(vm,ammo);
          ga.trig+=((fa<.09?1:0)-ga.trig)*cl(dt*40);
          const vectorFireCycle=cl(.8*60/ga.rpm,.035,.12);
          dz=(fa<vectorFireCycle)?Math.sin(Math.PI*fa/vectorFireCycle)*0.022:0;
          if(ga.lastAmmo>=0&&ammo<ga.lastAmmo){
            playVectorActions(vm, ['Anim_BoltAction.001', 'Anim_FiringPinAction.002', 'Anim_HammerAction.001', 'Anim_SuperV_LinkAction', 'Anim_SuperV_SpringAction', 'Anim_SuperV_WeightAction', 'Anim_TriggerAction.002'], 0.05);
          }
          ga.lastAmmo=ammo;
          if(p>=0){Lp=K(p,ga.LK(c.rlE));mo=K(p,ga.MK);mv=!(p>.36&&p<.5);}
          Rp=L3(Rp,[Rp[0],Rp[1]+0.035*wall,Rp[2]+0.06*wall],wall);
          Lp=L3(Lp,[Lp[0]-0.08*wall,Lp[1]+0.10*wall,Lp[2]+0.10*wall],wall);
          Rp[1]+=dz*0.45;
          const inspectingMagazine=updateMagazineInspection(vm,ga,!!c.inspectMag,dt,vm.userData.vectorMagazineState);
          if(inspectingMagazine){ga.mag.visible=true;Lp=L3(t.lg,[-0.22,0.10,-0.08],ga.magInspectionProgress);}
          else{ga.mag.position.set(0,mo[0],mo[1]);ga.mag.visible=mv;}
          ga.ix.rotation.x=-ga.trig*.55;
          place(ga,Rp,Lp);
          updateWeaponAnimations(vm,dt);
          return true;
        }
        if(ga.ak47GLB){
          const core=vm.userData.ak47Core,magCatch=core?.getObjectByName('Anim_MagCatch');
          const chamberRound=vm.userData.ak47ChamberRound,chamberProjectile=vm.userData.ak47ChamberProj,feedRound=vm.userData.ak47FeedRound;
          vm.userData.lastAmmo=ammo;
          updateAk47Magazine(vm,ammo);
          ga.trig+=((fa<.09?1:0)-ga.trig)*cl(dt*40);
          if(ga.lastAmmo>=0&&ammo<ga.lastAmmo&&p<0)playAk47Actions(vm,cl(.85*60/ga.rpm,.045,.12));
          if(p>=.86&&p<=.99&&c.rlE&&ga.lastReload<.86)playAk47Actions(vm,.13);
          ga.lastReload=p;
          ga.lastAmmo=ammo;
          let feedProgress=-1;
          if(p>=0){
            Lp=K(p,ga.LK(c.rlE));mo=K(p,ga.MK);mv=!(p>.36&&p<.50);
            if(magCatch?.userData._restPos){
              magCatch.position.x=magCatch.userData._restPos.x-(p<.25?Math.sin((p/.25)*Math.PI)*.005:0);
            }
            if(c.rlE&&p>=.86&&p<=.99){
              const q=(p-.86)/.13;
              if(q>.45)feedProgress=(q-.45)/.55;
            }
          }else{
            const cycle=cl(.85*60/ga.rpm,.045,.12);
            if(fa<cycle){
              const q=fa/cycle;
              if(q>.48&&ammo>0)feedProgress=(q-.48)/.52;
            }
          }
          const inspecting=updateMagazineInspection(vm,ga,!!c.inspectMag,dt,vm.userData.ak47MagazineState);
          if(inspecting){ga.mag.visible=true;Lp=L3(t.lg,[-.22,.10,-.08],ga.magInspectionProgress);}
          else{setMagazineReloadPose(vm,ga.mag,mo);ga.mag.visible=mv;}
          if(chamberRound)chamberRound.visible=ammo>0||(p>=0&&!c.rlE);
          if(chamberProjectile)chamberProjectile.visible=!(p<0&&fa<.045);
          if(feedRound){
            feedRound.visible=feedProgress>=0&&ammo>0;
            if(feedRound.visible){
              feedRound.position.set(THREE.MathUtils.lerp(-.036,0,feedProgress),THREE.MathUtils.lerp(-.048,0,feedProgress),0);
              feedRound.rotation.z=THREE.MathUtils.degToRad(THREE.MathUtils.lerp(8,0,feedProgress));
            }
          }
          ga.ix.rotation.x=-ga.trig*.55;
          place(ga,Rp,Lp);
          updateWeaponAnimations(vm,dt);
          return true;
        }
        if(ga.m4a1GLB){
          vm.userData.lastAmmo=ammo;
          updateM4A1Magazine(vm,ammo);
          ga.trig+=((fa<.09?1:0)-ga.trig)*cl(dt*40);
          const cycle=cl(.85*60/ga.rpm,.045,.12);
          if(ga.lastAmmo>=0&&ammo<ga.lastAmmo&&p<0){
            const actions=ammo===0?[...M4A1_FIRE_ACTIONS,'Anim_BoltCatch']:M4A1_FIRE_ACTIONS;
            playM4A1Actions(vm,cycle,actions);
          }
          if(c.rlE&&p>=.9&&ga.lastReload<.9){
            playM4A1Actions(vm,.14,['Anim_BoltCarrier','Anim_BoltHead_Lock','Anim_BoltCatch']);
          }
          ga.lastReload=p;
          ga.lastAmmo=ammo;
          let feedProgress=-1;
          if(p>=0){
            Lp=K(p,ga.LK(c.rlE));
            mo=K(p,ga.MK);
            mv=!(p>.36&&p<.50);
            if(c.rlE&&p>=.86&&p<=.99){
              const progress=(p-.86)/.13;
              if(progress>.45)feedProgress=(progress-.45)/.55;
            }
          }else if(fa<cycle){
            const progress=fa/cycle;
            if(progress>.48&&ammo>0)feedProgress=(progress-.48)/.52;
          }
          const inspecting=updateMagazineInspection(vm,ga,!!c.inspectMag,dt,vm.userData.m4a1MagazineState);
          if(inspecting){ga.mag.visible=true;Lp=L3(t.lg,[-.22,.10,-.08],ga.magInspectionProgress);}
          else{setMagazineReloadPose(vm,ga.mag,mo,ga.m4a1MagazineSeatOffsetY);ga.mag.visible=mv;}
          const feedRound=vm.userData.m4a1FeedRound;
          if(feedRound){
            feedRound.visible=feedProgress>=0&&ammo>0;
            if(feedRound.visible){
              feedRound.position.set(THREE.MathUtils.lerp(-.036,0,feedProgress),THREE.MathUtils.lerp(-.048,0,feedProgress),0);
              feedRound.rotation.z=THREE.MathUtils.degToRad(THREE.MathUtils.lerp(8,0,feedProgress));
            }
          }
          ga.ix.rotation.x=-ga.trig*.55;
          updateWeaponAnimations(vm,dt);
          place(ga,Rp,Lp);
          return true;
        }
        if(t.c==='me'){place(ga,Rp,Lp);return true;}
        ga.trig+=((fa<.09?1:0)-ga.trig)*cl(dt*40);
        const cyc=cl(.8*60/ga.rpm,.035,.12),fk=fa<cyc?Math.sin(Math.PI*fa/cyc):0,lm=t.c==='lmg';
        if(ga.integratedGLB){
          if(p>=0&&ga.lastReload<0)playIntegratedActions(vm,vm.userData.integratedReloadAnimations);
          ga.lastReload=p;
          if(ga.lastAmmo<0)ga.lastAmmo=ammo;
          vm.userData.lastAmmo=ammo;
          updateIntegratedMagazine(vm,ammo);
        }
        if(ga.mk48GLB&&ga.lastAmmo>=0&&ammo<ga.lastAmmo){
          const cycle=60/Math.max(1,ga.rpm);
          playMk48Actions(vm,cycle);
          playMk48MagazineActions(vm,cycle);
        }
        if(ga.mk48GLB)ga.lastAmmo=ammo;
        const inspectingGenericMagazine=!ga.augGLB&&!ga.spasGLB&&!ga.l115GLB&&!ga.integratedGLB&&ga.mag
          ? updateMagazineInspection(vm,ga,!!c.inspectMag,dt)
          : false;
        if(t.c!=='sg'){
          if(t.H&&!ga.man){dz=t.H*fk*.9;if(ammo<=0&&!(p>.9))dz=Math.max(dz,t.H);}  // ลูกเลื่อนถอยทุกนัด / ค้างเมื่อกระสุนหมด
          if(p>=0){
            Lp=K(p,ga.LK(c.rlE));mo=K(p,ga.MK);mv=!(p>(lm?.44:.36)&&p<(lm?.56:.5));if(p>(lm?.58:.46))ammo=c.max;
            if(lm){cv=K(p,[[0,0],[.1,0],[.2,1],[.85,1],[.89,0],[1,0]])[0];dz=K(p,[[0,0],[.9,0],[.94,.1],[.97,0],[1,0]])[0];}
            else if(c.rlE&&t.H)dz=K(p,[[0,t.H],[.86,t.H],[.93,t.H+.02],[.97,0],[1,0]])[0];
          }
        }
        if(t.c==='sr'&&ga.man){ // ลูกเลื่อนมือ: ยกด้าม → ดึงถอย(คัดปลอก) → ดันเข้า → กดล็อก
          let q=-1;if(p>=.78)q=(p-.78)/.2;else if(p<0&&fa>.18)q=(fa-.18)/ga.cd;
          if(ga.l115GLB){
            const active=q>=0&&q<1;
            if(usingL115Model&&active&&!ga.boltActionActive)playL115Actions(vm, ['Anim_BoltGroupAction', 'Anim_BoltHandleAction'], ga.cd);
            ga.boltActionActive=usingL115Model&&active;
          }
          if(ga.integratedGLB){
            const active=q>=0&&q<1;
            if(active&&!ga.boltActionActive)playIntegratedActions(vm,vm.userData.integratedBoltAnimations,ga.cd);
            ga.boltActionActive=active;
          }
          if(q>=0&&q<1){if(p<0&&!c.scoped)fo=Math.max(fo,env(q));hu=K(q,[[0,0],[.2,1],[.78,1],[.92,0],[1,0]])[0];dz=K(q,[[0,0],[.2,0],[.5,.11],[.56,.11],[.8,0],[1,0]])[0];
            Rp=L3(Rp,[ga.b0.x+Math.cos(hu*1.1)*.085,ga.b0.y+Math.sin(hu*1.1)*.085-.01,ga.b0.z+dz],K(q,[[0,0],[.1,1],[.95,1],[1,0]])[0]);
            if(q>.5&&!ga.ej&&p<0){ga.ej=1;eject(ga.w0);}}
          if(fa<.1)ga.ej=0;
        }
        if(t.c==='sg'){ // ปั๊มลูกซอง + ใส่กระสุนทีละนัด
          if(p>=0){const el=p*c.dur,n=c.rlN||1,pm=c.rlMs||500,PT=O(t.mw,0,0,0);
            if(el<n*pm){const i=Math.floor(el/pm),uu=(el-i*pm)/pm;let h=K(uu,[[0,...O(PT,0,-.07)],[.28,...PO],[.38,...PO],[.7,...O(PT,0,-.09)],[.82,...PT],[1,...O(PT,0,-.07)]]);if(i===0)h=L3(t.lg,h,sm(cl(uu/.25)));Lp=h;
              if(uu>.26&&uu<.84)sh=uu<.7?O(h,0,.01,-.02):L3(O(h,0,.01,-.02),O(PT,0,.01,0),(uu-.7)/.14);}
            else{const q=(el-n*pm)/450;dz=K(q,[[0,0],[.4,.13],[.6,.13],[1,0]])[0];Lp=L3(O(PT,0,-.07),O(t.lg,0,0,dz),sm(cl(q/.2)));}
          }else{const q=(fa-.1)/.5;if(q>=0&&q<1){if(!c.scoped)fo=Math.max(fo,env(q));dz=K(q,[[0,0],[.45,.13],[.55,.13],[1,0]])[0];Lp=O(t.lg,0,0,dz);if(q>.45&&!ga.ej){ga.ej=1;eject(ga.w0);}}if(fa<.1)ga.ej=0;}
        }
        if(ga.rd){const n=cl(Math.ceil(ammo/c.max*ga.N),ammo>0?1:0,ga.N);if(n!==ga.shown){ga.shown=n;ga.rd.forEach((r,i)=>r.visible=i<n);ga.fol.position.y=ga.top-(Math.max(n,1)-1)*ga.step-.012;}}
        if(ga.bl){ // สายกระสุน: เลื่อนทีละข้อต่อทุกนัดที่ยิง
          if(ga.last<0)ga.last=ammo;if(ammo<ga.last&&p<0)ga.shots+=ga.last-ammo;ga.last=ammo;ga.adv+=(ga.shots-ga.adv)*cl(dt*20);
          ga.bl.forEach((r,i)=>{const q=((i-ga.adv)%8+8)%8;r.visible=q<Math.min(5.3,ammo)&&!(p>.44&&p<.7);if(q<1)r.position.set(.012-.052*q,.045-.015*q,-.08);else r.position.set(-.04,.03-(q-1)*.02,-.08);});
          ga.cov.rotation.z=-cv*1.4;
        }
        if(ga.trg)ga.trg.position.z=t.tr[2]+ga.trig*.012;ga.ix.rotation.x=-ga.trig*.55;if(ga.ham)ga.ham.rotation.x=-.9*cl(dz/(t.H||.08));
        if(!usingL115Model){ga.bolt.position.set(ga.b0.x,ga.b0.y,ga.b0.z+dz);ga.bolt.rotation.z=hu*1.1;}
        const inspectingMagazine=ga.l115GLB&&updateMagazineInspection(vm,ga,!!c.inspectMag,dt,vm.userData.l115MagazineState);
        if(inspectingMagazine){ga.mag.visible=true;Lp=L3(t.lg,[-0.22,0.10,-0.08],ga.magInspectionProgress);}
        else if(inspectingGenericMagazine){ga.mag.visible=true;Lp=L3(t.lg,[-0.22,0.10,-0.08],ga.magInspectionProgress);}
        else if(ga.integratedGLB){ga.mag.visible=mv;}
        else{ga.mag.position.set(0,mo[0],mo[1]);ga.mag.visible=mv;}
        if(ga.integratedGLB)ga.lastAmmo=ammo;
        if(ga.sh){ga.sh.visible=!!sh;if(sh)ga.sh.position.set(sh[0],sh[1],sh[2]);}if(ga.dual&&p>=0)Rp=Lp;ga.fo=fo;
        if(ga.l115GLB){updateL115Magazine(vm,ammo);if(usingL115Model)updateWeaponAnimations(vm,dt);}
        if(ga.mk48GLB)updateWeaponAnimations(vm,dt);
        place(ga,Rp,Lp);return true;
      }
      // ท่าทางตัวละครบุคคลที่ 3 (บอท/ผู้เล่นออนไลน์): ยิงสะท้อน, ก้มมือซ้ายเปลี่ยนแมก, ป้อนกระสุนทีละนัด
      function pose(r,now,fa,rl,ads=0,shell=false,add=false,draw=null,grenade=0){
        const u=r.userData,wh=u.weaponHolder,wm=wh&&wh.children[0];if(!u.armL||!wm)return;
        const gl=wh.children.length>1?[wh.children[0],wh.children[1]]:[wm],pr=gl.length>1,k=Math.max(0,1-fa*8),wl=u.wl||0,dr=draw===null?Math.max(0,((u.weaponDrawUntil||0)-now)/450):cl(draw);let dip=0,tilt=0,fo=0;
        gl.forEach((g,gi)=>{ // ปืนคู่: รีโหลดกระบอกแรกจนเสร็จ แล้วค่อยกระบอกที่สอง
          let q=rl;if(pr&&rl>=0)q=rl<.5?(gi===0?rl*2:-1):(gi===1?(rl-.5)*2:-1);
          const mg=g.userData.magGroup,bl=g.userData.boltGroup;let mo=0,mv=true;
          if(q>=0){fo=Math.max(fo,env(q));if(shell)dip=Math.max(dip,.45*(.5-.5*Math.cos(q*Math.PI*10)));else{dip=Math.max(dip,K(q,[[0,0],[.1,0],[.22,.5],[.45,.85],[.55,.85],[.7,.5],[.86,.5],[.93,0],[1,0]])[0]);mo=K(q,[[0,0],[.14,0],[.34,-.2],[.46,-.45],[.54,-.45],[.64,-.3],[.76,0],[1,0]])[0];mv=!(q>.36&&q<.5);}tilt=Math.max(tilt,Math.sin(q*Math.PI)*.62);}
          if(mg){
            const anim=M.get(g);
            if(mg.parent!==g)setMagazineReloadPose(g,mg,[mo,0],anim?.m4a1MagazineSeatOffsetY||0);
            else mg.position.y=mo;
            mg.visible=mv;
          }
          if(bl)bl.position.z=fa<.07?Math.sin(Math.PI*fa/.07)*.05:0;
          if(g.userData?.spasGLB&&q>=.98){const cap=g.userData.spasState.capacity;g.userData.spasAmmo=cap;updateSpasMagazine(g,cap,cap);}
        });
        u.armL.rotation.x=.85+ads*.5-dip+dr*.72-k*.18;u.armR.rotation.x=1.05+ads*.45+k*.28-wl*.5+dr*.58;
        wh.rotation.set(k*.28-fo*.42+wl*1.0+dr*.8,fo*.5,tilt-wl*.2-dr*.12); // ยกปืนขึ้นมาหมุนข้างให้เห็นกลไก / ชิดกำแพงให้ยกปากกระบอกหนี
        const no=[-fo*.06,fo*.17-wl*.05-dr*.15,fo*.08+wl*.1+dr*.04];
        if(add){wh.position.x+=no[0];wh.position.y+=no[1];wh.position.z+=no[2];}else wh.position.set(.26-ads*.2+no[0],.43+ads*.08+no[1],-.38+k*.07+no[2]);
        const gp=cl(grenade),arc=Math.sin(gp*Math.PI);
        if(gp>0){u.armR.rotation.x-=arc*.72;u.armL.rotation.x-=arc*.38;wh.rotation.x+=(gp<.55?0.12:-0.9)*arc;wh.rotation.z+=arc*.62;wh.position.x+=arc*.11;wh.position.y+=arc*.06;}
        for(const gun of gl)if(gun.userData.grenadePin)gun.userData.grenadePin.visible=gp<0.64;
      }
      // โหมดดูปืน (กด V): ขยายปืนให้เห็นกลไกชัด หมุนช้า ๆ — ยิง/รีโหลดได้ตามปกติ
      const RELOAD_TILT_Z=.14,RELOAD_TILT_Y=.09; // ปรับความเอียงตอนรีโหลดตรงนี้ (0 = ไม่เอียงเลย)
      let ins=false;
      addEventListener('keydown',e=>{
        if(e.code==='KeyV'&&(!canInspectWeapon||canInspectWeapon())) {
          ins=!ins;
          onInspectWeaponToggle?.(ins);
        }
      });
      function focus(vm){const D=M2.get(vm);if(D){const a=M.get(D.a),b=M.get(D.b);return[a?a.fo||0:0,b?b.fo||0:0];}const g=M.get(vm);return g?(g.fo||0):0;}
      // ดึงปืนมาตรงกลางจอให้เห็นกลไกเองอัตโนมัติ ตอนรีโหลด/ชักลูกเลื่อน/ปั๊มลูกซอง/ป้อนกระสุน (ไม่ต้องกด V) — ชิดกำแพง (wl) จะลดการดึงมา
      function inspect(vm,now,wl){
        const D=M2.get(vm),k=1-(wl||0),sw=Math.sin(now*.0004);
        if(D){
          if(ins){vm.position.set(0,-.06,-.6);vm.rotation.set(.1,-.5+sw*.25,0);vm.scale.setScalar(1.3);D.a.position.set(.23,0,0);D.b.position.set(-.23,0,0);D.a.rotation.set(0,0,0);D.b.rotation.set(0,0,0);D.a.scale.setScalar(1);D.b.scale.setScalar(1);return;}
          if(vm.scale.x!==1)vm.scale.setScalar(1);const fo=[0,0]; // ไม่ดึงปืนมากลางจออัตโนมัติอีกต่อไป (ใช้เฉพาะตอนกด V)
          [D.a,D.b].forEach((g,i)=>{const s=i?-1:1,f=fo[i]*k,o=fo[1-i]*k,bx=s*.23+s*.1*o,by=-.14*o,bz=.05*o,tx=.02-vm.position.x,ty=-.03-vm.position.y,tz=-.62-vm.position.z;
            g.position.set(bx+(tx-bx)*f,by+(ty-by)*f,bz+(tz-bz)*f);g.rotation.set(.12*f,(-.95+sw*.3)*f,0);g.scale.setScalar(1+.45*f);});
          return;
        }
        const f=ins?1:0,tf=ins?0:focus(vm)*k; // f = โหมดกด V เท่านั้น / tf = เอียงปืนเล็กน้อยตอนชักลูกเลื่อน-เปลี่ยนแมก ให้เห็นกลไกโดยปืนไม่ยื่นออกมา
        if(tf>.001){vm.rotation.z-=RELOAD_TILT_Z*tf;vm.rotation.y+=RELOAD_TILT_Y*tf;}
        if(f>.001){const P=vm.position,R=vm.rotation;P.set(P.x+(.02-P.x)*f,P.y+(-.03-P.y)*f,P.z+(-.62-P.z)*f);R.set(R.x+(.12-R.x)*f,R.y+((-.95+sw*.3)-R.y)*f,R.z*(1-f));vm.scale.setScalar(1+.45*f);}
        else if(vm.scale.x!==1)vm.scale.setScalar(1);
      }
      return{rig,update,pose,eject,inspect,dual,setDual,focus,setHands:v=>{handsOn=!!v;},createAugBulletVisual,createL115BulletVisual,createVectorBulletVisual,createAk47BulletVisual,createM4A1BulletVisual,leftAt:(t,p,E)=>t.c==='sg'?L3(t.lg,O(t.mw,0,-.07,0),sm(.5-.5*Math.cos(cl(p)*Math.PI*8))):K(cl(p),leftKeys(t,!!E)),hands:vm=>{const D=M2.get(vm);if(D){const a=M.get(D.a),b=M.get(D.b);return(a&&b)?{R:{gun:D.a,pos:a.hR.position},L:{gun:D.b,pos:b.hL.position}}:null;}const g=M.get(vm);return g?{R:{gun:vm,pos:g.hR.position},L:g.noL?null:{gun:vm,pos:g.hL.position}}:null;},pairOf:vm=>M2.get(vm)||null,has:vm=>M2.has(vm)||M.has(vm),manual:()=>{const g=M.get(getGameplay().viewmodelMesh);return !!(g&&g.man);},updateWeaponAnimations,triggerWeaponAnimation};
    })();


    const flashlightGlowGeo=new THREE.SphereGeometry(0.018,6,6),flashlightGlowMaterials=new Map();
    function createDeagleWeaponModel(weaponId, weapon, isLite) {
      const group = new THREE.Group();
      const magazineGroup = new THREE.Group();
      const boltGroup = new THREE.Group();
      const fallback = new THREE.Group();
      const magazineFallback = new THREE.Group();
      const dark = new THREE.MeshStandardMaterial({ color: 0x17191d, metalness: 0.72, roughness: 0.38 });
      const steel = new THREE.MeshStandardMaterial({ color: 0x454a52, metalness: 0.86, roughness: 0.28 });
      const mods = attachmentFor(weaponId);
      const stats = getWeaponStats(weaponId);
      const capacity = Math.floor(Number(stats.mag) || weapon.mag || 7);
      const magazineInfo = deagleModels.magazines[capacity] || deagleModels.magazines[14];
      const barrelInfo = deagleModels.barrels[mods.barrel] || null;
      const muzzleInfo = deagleModels.muzzles[mods.muzzle] || null;

      group.userData.weaponId = weaponId;
      group.userData.weaponSlot = weapon.slot;
      group.userData.deagleWeapon = true;
      group.userData.deagleMagazine = magazineGroup;
      group.userData.boltGroup = boltGroup;
      group.userData.magGroup = magazineGroup;
      group.userData.muzzle = new THREE.Vector3(0, 0.02, -0.3);
      group.userData.adsY = isRedDotSight(stats.sightId) ? -0.1375 : -0.2;
      group.userData.flashMul = stats.flashMul || 1;
      group.userData.lastAmmo = capacity;
      group.add(magazineGroup, boltGroup, fallback);
      fallback.add(
        bm(0.11, 0.11, 0.3, steel, 0, 0.015, -0.07),
        bm(0.105, 0.04, 0.25, dark, 0, 0.09, -0.07),
        bm(0.09, 0.15, 0.075, dark, 0, -0.08, 0.035)
      );
      magazineFallback.add(bm(0.07, 0.12, 0.055, steel, 0, -0.055, 0));
      magazineGroup.add(magazineFallback);
      GA.rig(group, weaponId, weapon, 'pi', isLite);

      Promise.all([
        loadDeagleAsset(deagleModels.core[0]),
        loadDeagleAsset(magazineInfo[0]),
        barrelInfo ? loadDeagleAsset(barrelInfo[0]) : Promise.resolve(null),
        muzzleInfo ? loadDeagleAsset(muzzleInfo[0]) : Promise.resolve(null)
      ]).then(([coreAsset, magazineAsset, barrelAsset, muzzleAsset]) => {
        if (group.userData.disposed) return;
        const core = cloneDeagleAsset(coreAsset, deagleModels.core[1], isLite);
        core.rotation.y = Math.PI / 2;
        group.add(core);
        group.userData.deagleCore = core;
        group.userData.deagleGLB = true;

        const magazineSocket = core.getObjectByName('Socket_Magazine');
        if (!magazineSocket) throw new Error('Desert Eagle core is missing Socket_Magazine.');
        magazineSocket.add(magazineGroup);
        const magazineModel = cloneDeagleAsset(magazineAsset, magazineInfo[1], isLite);
        magazineModel.userData.capacity = capacity;
        magazineGroup.add(magazineModel);
        magazineFallback.visible = false;
        magazineGroup.userData.deagleBasePosition = magazineGroup.position.clone();

        let barrelModel = null;
        if (barrelAsset) {
          barrelModel = cloneDeagleAsset(barrelAsset, barrelInfo[1], isLite);
          barrelModel.position.set(...barrelInfo[3]);
          core.add(barrelModel);
          for (const name of [
            'DEagle_Barrel_00_Default_Body',
            'DEagle_Barrel_00_Default_Bore',
            'DEagle_Barrel_00_Default_FrontSight'
          ]) {
            const defaultPart = core.getObjectByName(name);
            if (defaultPart) defaultPart.visible = false;
          }
        }
        const barrelExit = barrelModel?.getObjectByName(barrelInfo[2])
          || core.getObjectByName('DE_DefBrl_Socket_Muzzle')
          || core.getObjectByName('Socket_Barrel');
        let muzzleModel = null;
        if (muzzleAsset && barrelExit) {
          muzzleModel = cloneDeagleAsset(muzzleAsset, muzzleInfo[1], isLite);
          barrelExit.add(muzzleModel);
        }

        const sightId = stats.sightId || mods.sight || 'iron';
        const topRail = core.getObjectByName('Socket_Rail_Top');
        if (topRail && isRedDotSight(sightId)) mountRedDotModel(topRail, group, isLite, [0, 0, 0], 0, null, sightId);
        else if (topRail && sightId !== 'iron') mountScopeModel(topRail, group, sightId, stats, isLite, [0, 0, 0]);
        else {
          const ironSight = core.getObjectByName('Socket_ADS_IronSight');
          if (ironSight) {
            group.updateWorldMatrix(true, true);
            group.userData.adsPosition = group.worldToLocal(ironSight.getWorldPosition(new THREE.Vector3()));
            group.userData.adsY = -group.userData.adsPosition.y;
          }
        }

        group.updateWorldMatrix(true, true);
        const muzzleFlashSocket = muzzleInfo?.[2] ? muzzleModel?.getObjectByName(muzzleInfo[2]) : null;
        const muzzleMesh = mods.muzzle === 'suppressor'
          ? muzzleModel?.getObjectByName('DEagle_Muzzle_01_Suppressor_Mesh')
          : null;
        let muzzleWorld = muzzleFlashSocket?.getWorldPosition(new THREE.Vector3());
        if (!muzzleWorld && muzzleMesh?.isMesh) {
          muzzleMesh.geometry.computeBoundingBox();
          const bounds = muzzleMesh.geometry.boundingBox;
          muzzleWorld = muzzleMesh.localToWorld(new THREE.Vector3(
            bounds.max.x,
            (bounds.min.y + bounds.max.y) * 0.5,
            (bounds.min.z + bounds.max.z) * 0.5
          ));
        }
        if (!muzzleWorld) muzzleWorld = (muzzleModel || barrelExit)?.getWorldPosition(new THREE.Vector3());
        if (muzzleWorld) group.userData.muzzle.copy(group.worldToLocal(muzzleWorld));
        fallback.visible = false;

        const mixer = new THREE.AnimationMixer(core);
        group.userData.weaponMixer = mixer;
        group.userData.deagleActions = Object.fromEntries(
          (coreAsset.animations || [])
            .filter((clip) => [
              'Anim_Slide', 'Anim_BoltHead', 'Anim_RecoilSprings',
              'Anim_Hammer', 'Anim_Trigger', 'Anim_FiringPin',
              'Anim_SlideStop', 'Anim_MagRelease'
            ].includes(clip.name.replace(/\.\d+$/, '')))
            .map((clip) => [clip.name.replace(/\.\d+$/, ''), mixer.clipAction(clip)])
        );
      }).catch((error) => {
        if (!group.userData.disposed) console.error('Desert Eagle glTF failed to load:', error);
      });
      return group;
    }

    function updateGlockMagazine(group, ammoCount, capacity) {
      const magazine = group?.userData?.glockMagazineModel;
      if (!magazine) return;
      const ammo = Math.max(0, Math.min(capacity, Math.floor(Number(ammoCount) || 0)));
      const prefix = magazine.userData.roundPrefix;
      for (let i = 1; i <= magazine.userData.roundCapacity; i++) {
        const round = magazine.getObjectByName(`${prefix}_VisRound_${String(i).padStart(2, '0')}`);
        if (round) round.visible = i <= ammo;
      }
    }

    function createGlockWeaponModel(weaponId, weapon, isLite) {
      const group = new THREE.Group();
      const magazineGroup = new THREE.Group();
      const boltGroup = new THREE.Group();
      const fallback = new THREE.Group();
      const magazineFallback = new THREE.Group();
      const dark = new THREE.MeshStandardMaterial({ color: 0x17191d, metalness: 0.62, roughness: 0.46 });
      const steel = new THREE.MeshStandardMaterial({ color: 0x353a42, metalness: 0.72, roughness: 0.34 });
      const mods = attachmentFor(weaponId);
      const stats = getWeaponStats(weaponId);
      const requestedCapacity = Math.floor(Number(stats.mag) || weapon.mag || 18);
      const capacity = weapon.dual ? Math.ceil(requestedCapacity / 2) : requestedCapacity;
      const magazineInfo = glockModels.magazines[capacity] || glockModels.magazines[18];
      const barrelInfo = glockModels.barrels[mods.barrel] || null;
      const muzzleInfo = glockModels.muzzles[mods.muzzle] || null;
      const triggerInfo = glockModels.triggers[mods.trigger] || null;

      group.userData.weaponId = weaponId;
      group.userData.weaponSlot = weapon.slot;
      group.userData.glockWeapon = true;
      group.userData.glockMagazine = magazineGroup;
      group.userData.boltGroup = boltGroup;
      group.userData.magGroup = magazineGroup;
      group.userData.glockMagazineCapacity = capacity;
      group.userData.glockRpm = stats.rpm || weapon.rpm || 600;
      group.userData.muzzle = new THREE.Vector3(0, 0.03, -0.16);
      group.userData.adsY = isRedDotSight(stats.sightId) ? -0.08 : -0.2;
      group.userData.flashMul = stats.flashMul || 1;
      group.userData.lastAmmo = capacity;
      group.add(magazineGroup, boltGroup, fallback);
      fallback.add(
        bm(0.046, 0.045, 0.25, steel, 0, 0.035, -0.05),
        bm(0.044, 0.035, 0.23, dark, 0, 0.01, -0.05),
        bm(0.04, 0.115, 0.066, dark, 0, -0.06, 0.04)
      );
      magazineFallback.add(bm(0.032, 0.11, 0.05, steel, 0, -0.065, 0.04));
      magazineGroup.add(magazineFallback);
      GA.rig(group, weaponId, weapon, 'pi', isLite);

      Promise.all([
        loadGlockAsset(glockModels.core[0]),
        loadGlockAsset(magazineInfo[0]),
        barrelInfo ? loadGlockAsset(barrelInfo[0]) : Promise.resolve(null),
        muzzleInfo ? loadGlockAsset(muzzleInfo[0]) : Promise.resolve(null),
        triggerInfo ? loadGlockAsset(triggerInfo[0]) : Promise.resolve(null)
      ]).then(([coreAsset, magazineAsset, barrelAsset, muzzleAsset, triggerAsset]) => {
        if (group.userData.disposed) return;
        const core = cloneGlockAsset(coreAsset, glockModels.core[1], isLite);
        core.rotation.y = Math.PI / 2;
        group.add(core);
        group.userData.glockCore = core;

        const magazineSocket = core.getObjectByName('Socket_Magazine');
        if (!magazineSocket) throw new Error('Glock-18 core is missing Socket_Magazine.');
        magazineSocket.add(magazineGroup);
        const magazineModel = cloneGlockAsset(magazineAsset, magazineInfo[1], isLite);
        magazineModel.scale.y *= capacity / magazineInfo[2];
        magazineModel.userData.roundCapacity = magazineInfo[2];
        magazineModel.userData.roundPrefix = magazineInfo[2] === 17 ? 'G18M17' : magazineInfo[2] === 33 ? 'G18M33' : 'G18M50';
        magazineGroup.add(magazineModel);
        magazineFallback.visible = false;
        magazineGroup.userData.glockBasePosition = magazineGroup.position.clone();
        group.userData.glockMagazineModel = magazineModel;
        updateGlockMagazine(group, group.userData.lastAmmo, capacity);

        let barrelModel = null;
        let barrelExit = core.getObjectByName('G18_DefBrl_Socket_Muzzle');
        if (barrelAsset) {
          barrelModel = cloneGlockAsset(barrelAsset, barrelInfo[1], isLite);
          barrelModel.position.set(-0.01, 0.03, 0);
          core.add(barrelModel);
          const defaultTube = core.getObjectByName('G18_Barrel_00_Default_Tube');
          if (defaultTube) defaultTube.visible = false;
          barrelExit = new THREE.Group();
          barrelExit.name = 'Socket_ActiveMuzzle';
          barrelExit.position.set(barrelInfo[2], 0, 0);
          barrelModel.add(barrelExit);
        }
        if (!barrelExit) throw new Error('Glock-18 core is missing its muzzle socket.');

        let muzzleModel = null;
        if (muzzleAsset) {
          muzzleModel = cloneGlockAsset(muzzleAsset, muzzleInfo[1], isLite);
          barrelExit.add(muzzleModel);
        }

        if (triggerAsset) {
          const triggerModel = cloneGlockAsset(triggerAsset, triggerInfo[1], isLite);
          const trigger = core.getObjectByName('Anim_Trigger');
          if (!trigger?.isMesh || !triggerModel.isMesh) {
            throw new Error(`Glock-18 trigger asset "${triggerInfo[0]}" is missing a trigger mesh.`);
          }
          trigger.geometry = triggerModel.geometry;
          trigger.material = triggerModel.material;
          trigger.userData.sharedAssetResource = true;
        }

        const sightId = stats.sightId || 'iron';
        const topRail = core.getObjectByName('Socket_Rail_Top');
        if (topRail && isRedDotSight(sightId)) mountRedDotModel(topRail, group, isLite, [0, 0, 0], 0, null, sightId);
        else if (topRail && sightId !== 'iron') mountScopeModel(topRail, group, sightId, stats, isLite, [0, 0, 0]);
        else {
          const ironSight = core.getObjectByName('Socket_ADS_IronSight');
          if (ironSight) {
            group.updateWorldMatrix(true, true);
            group.userData.adsPosition = group.worldToLocal(ironSight.getWorldPosition(new THREE.Vector3()));
            group.userData.adsY = -group.userData.adsPosition.y;
          }
        }

        const leftRail = core.getObjectByName('Socket_Rail_Left');
        if (stats.laser && leftRail) {
          mountOtherAttachment(leftRail, group, 'lasers', mods.laser, stats, isLite, [0, 0, 0]);
        }
        const rightRail = core.getObjectByName('Socket_Rail_Right');
        if (stats.flashlight && rightRail) {
          mountOtherAttachment(rightRail, group, 'flashlights', mods.flashlight, stats, isLite, [0, 0, 0]);
        }

        group.updateWorldMatrix(true, true);
        const muzzleFlashSocket = muzzleInfo?.[2] ? muzzleModel?.getObjectByName(muzzleInfo[2]) : null;
        const activeMuzzleExit = muzzleFlashSocket || barrelExit;
        const muzzleWorld = activeMuzzleExit.getWorldPosition(new THREE.Vector3());
        group.userData.muzzle.copy(group.worldToLocal(muzzleWorld));
        group.userData.shotOrigin = activeMuzzleExit;
        group.userData.shotChamber = core.getObjectByName('Socket_Chamber');
        fallback.visible = false;

        const mixer = new THREE.AnimationMixer(core);
        group.userData.weaponMixer = mixer;
        group.userData.glockActions = Object.fromEntries(
          (coreAsset.animations || []).map((clip) => [
            clip.name.replace(/\.\d+$/, ''),
            mixer.clipAction(clip)
          ])
        );
      }).catch((error) => {
        if (!group.userData.disposed) console.error('Glock-18 glTF failed to load:', error);
      });
      return group;
    }

    function updateUspMagazine(group, ammoCount, capacity) {
      const magazine = group?.userData?.uspMagazineModel;
      if (!magazine) return;
      const ammo = Math.max(0, Math.min(capacity, Math.floor(Number(ammoCount) || 0)));
      const prefix = magazine.userData.roundPrefix;
      for (let i = 1; i <= magazine.userData.roundCapacity; i++) {
        const round = magazine.getObjectByName(`${prefix}_VisRound_${String(i).padStart(2, '0')}`);
        if (round) round.visible = i <= ammo;
      }
    }

    function createUspWeaponModel(weaponId, weapon, isLite) {
      const group = new THREE.Group();
      const magazineGroup = new THREE.Group();
      const boltGroup = new THREE.Group();
      const fallback = new THREE.Group();
      const magazineFallback = new THREE.Group();
      const dark = new THREE.MeshStandardMaterial({ color: 0x17191d, metalness: 0.62, roughness: 0.46 });
      const steel = new THREE.MeshStandardMaterial({ color: 0x353a42, metalness: 0.72, roughness: 0.34 });
      const mods = attachmentFor(weaponId);
      const stats = getWeaponStats(weaponId);
      const capacity = Math.floor(Number(stats.mag) || weapon.mag || 12);
      const magazineInfo = uspModels.magazines[capacity] || uspModels.magazines[12];
      const barrelInfo = uspModels.barrels[mods.barrel] || null;
      const muzzleInfo = uspModels.muzzles[mods.muzzle] || null;
      const triggerInfo = uspModels.triggers[mods.trigger] || null;

      group.userData.weaponId = weaponId;
      group.userData.weaponSlot = weapon.slot;
      group.userData.uspWeapon = true;
      group.userData.uspMagazine = magazineGroup;
      group.userData.boltGroup = boltGroup;
      group.userData.magGroup = magazineGroup;
      group.userData.uspMagazineCapacity = capacity;
      group.userData.uspRpm = stats.rpm || weapon.rpm || 300;
      group.userData.muzzle = new THREE.Vector3(0, 0.035, -0.18);
      group.userData.adsY = isRedDotSight(stats.sightId) ? -0.08 : -0.2;
      group.userData.flashMul = stats.flashMul || 1;
      group.userData.lastAmmo = capacity;
      group.add(magazineGroup, boltGroup, fallback);
      fallback.add(
        bm(0.046, 0.04, 0.24, steel, 0, 0.035, -0.05),
        bm(0.044, 0.032, 0.22, dark, 0, 0.01, -0.05),
        bm(0.04, 0.115, 0.066, dark, 0, -0.06, 0.04)
      );
      magazineFallback.add(bm(0.032, 0.11, 0.05, steel, 0, -0.065, 0.04));
      magazineGroup.add(magazineFallback);
      GA.rig(group, weaponId, weapon, 'pi', isLite);

      Promise.all([
        loadUspAsset(uspModels.core[0]),
        loadUspAsset(magazineInfo[0]),
        barrelInfo ? loadUspAsset(barrelInfo[0]) : Promise.resolve(null),
        muzzleInfo ? loadUspAsset(muzzleInfo[0]) : Promise.resolve(null),
        triggerInfo ? loadUspAsset(triggerInfo[0]) : Promise.resolve(null)
      ]).then(([coreAsset, magazineAsset, barrelAsset, muzzleAsset, triggerAsset]) => {
        if (group.userData.disposed) return;
        const core = cloneUspAsset(coreAsset, uspModels.core[1], isLite);
        core.rotation.y = Math.PI / 2;
        group.add(core);
        group.userData.uspCore = core;

        const magazineSocket = core.getObjectByName('Socket_Magazine');
        if (!magazineSocket) throw new Error('USP Tactical core is missing Socket_Magazine.');
        magazineSocket.add(magazineGroup);
        const magazineModel = cloneUspAsset(magazineAsset, magazineInfo[1], isLite);
        magazineModel.scale.y *= capacity / magazineInfo[2];
        magazineModel.userData.roundCapacity = magazineInfo[2];
        magazineModel.userData.roundPrefix = magazineInfo[3];
        magazineGroup.add(magazineModel);
        magazineFallback.visible = false;
        magazineGroup.userData.uspBasePosition = magazineGroup.position.clone();
        group.userData.uspMagazineModel = magazineModel;
        updateUspMagazine(group, group.userData.lastAmmo, capacity);

        let barrelModel = null;
        let barrelExit = core.getObjectByName('USP_DefBrl_Socket_Muzzle');
        if (barrelAsset) {
          barrelModel = cloneUspAsset(barrelAsset, barrelInfo[1], isLite);
          barrelModel.position.set(...barrelInfo[3]);
          core.add(barrelModel);
          const defaultBarrel = core.getObjectByName('USP_Barrel_00_Default');
          if (defaultBarrel) defaultBarrel.visible = false;
          barrelExit = barrelModel.getObjectByName(barrelInfo[2]);
        }
        if (!barrelExit) throw new Error('USP Tactical core is missing its muzzle socket.');

        let muzzleModel = null;
        if (muzzleAsset) {
          muzzleModel = cloneUspAsset(muzzleAsset, muzzleInfo[1], isLite);
          barrelExit.add(muzzleModel);
        }

        if (triggerAsset) {
          const triggerModel = cloneUspAsset(triggerAsset, triggerInfo[1], isLite);
          const trigger = core.getObjectByName('Anim_Trigger');
          if (!trigger?.isMesh || !triggerModel.isMesh) {
            throw new Error(`USP Tactical trigger asset "${triggerInfo[0]}" is missing a trigger mesh.`);
          }
          trigger.geometry = triggerModel.geometry;
          trigger.material = triggerModel.material;
          trigger.userData.sharedAssetResource = true;
          const defaultScrew = core.getObjectByName('Anim_Trigger_StopScrew');
          if (defaultScrew) defaultScrew.visible = false;
          const customScrew = triggerModel.getObjectByName(triggerInfo[2]);
          if (customScrew) trigger.add(customScrew.clone(true));
        }

        const sightId = stats.sightId || 'iron';
        const topRail = core.getObjectByName('Socket_Rail_Top');
        if (topRail && isRedDotSight(sightId)) mountRedDotModel(topRail, group, isLite, [0, 0, 0], 0, null, sightId);
        else if (topRail && sightId !== 'iron') mountScopeModel(topRail, group, sightId, stats, isLite, [0, 0, 0]);
        else {
          const ironSight = core.getObjectByName('Socket_ADS_IronSight');
          if (ironSight) {
            group.updateWorldMatrix(true, true);
            group.userData.adsPosition = group.worldToLocal(ironSight.getWorldPosition(new THREE.Vector3()));
            group.userData.adsY = -group.userData.adsPosition.y;
          }
        }

        const leftRail = core.getObjectByName('Socket_Rail_Left');
        if (stats.laser && leftRail) {
          mountOtherAttachment(leftRail, group, 'lasers', mods.laser, stats, isLite, [0, 0, 0]);
        }
        const rightRail = core.getObjectByName('Socket_Rail_Right');
        if (stats.flashlight && rightRail) {
          mountOtherAttachment(rightRail, group, 'flashlights', mods.flashlight, stats, isLite, [0, 0, 0]);
        }

        group.updateWorldMatrix(true, true);
        const muzzleFlashSocket = muzzleInfo?.[2] ? muzzleModel?.getObjectByName(muzzleInfo[2]) : null;
        const activeMuzzleExit = muzzleFlashSocket || barrelExit;
        const muzzleWorld = activeMuzzleExit.getWorldPosition(new THREE.Vector3());
        group.userData.muzzle.copy(group.worldToLocal(muzzleWorld));
        group.userData.shotOrigin = activeMuzzleExit;
        group.userData.shotChamber = core.getObjectByName('Socket_Chamber');
        fallback.visible = false;

        const mixer = new THREE.AnimationMixer(core);
        group.userData.weaponMixer = mixer;
        group.userData.uspActions = Object.fromEntries(
          (coreAsset.animations || [])
            .filter((clip) => [
              'Anim_Slide', 'Anim_RecoilSpring', 'Anim_Barrel', 'Anim_Trigger',
              'Anim_Hammer', 'Anim_SlideStop', 'Anim_MagRelease'
            ].includes(clip.name.replace(/\.\d+$/, '')))
            .map((clip) => [clip.name.replace(/\.\d+$/, ''), mixer.clipAction(clip)])
        );
      }).catch((error) => {
        if (!group.userData.disposed) console.error('USP Tactical glTF failed to load:', error);
      });
      return group;
    }

    function createSpasWeaponModel(weaponId, weapon, isLite) {
      const group = new THREE.Group();
      const magazineGroup = new THREE.Group();
      const boltGroup = new THREE.Group();
      const mods = attachmentFor(weaponId);
      const stats = getWeaponStats(weaponId);
      const capacity = Math.floor(Number(stats.mag) || weapon.mag || 8);
      const magazineInfo = spasModels.magazines[capacity] || null;
      const ammunitionInfo = spasModels.ammunition[mods.ammunition] || spasModels.ammunition.standard;
      const barrelInfo = spasModels.barrels[mods.barrel] || null;
      const muzzleInfo = spasModels.muzzles[mods.muzzle] || null;
      const triggerInfo = spasModels.triggers[mods.trigger] || null;

      group.userData.weaponId = weaponId;
      group.userData.weaponSlot = weapon.slot;
      group.userData.magGroup = magazineGroup;
      group.userData.boltGroup = boltGroup;
      group.userData.muzzle = new THREE.Vector3(0, 0.045, -0.5);
      group.userData.adsY = isRedDotSight(stats.sightId) ? -0.1375 : -0.2;
      group.userData.flashMul = stats.flashMul || 1;
      group.add(magazineGroup, boltGroup);

      const optionalAsset = (info) => info ? loadSpasAsset(info[0]) : Promise.resolve(null);
      Promise.all([
        loadSpasAsset(spasModels.core[0]),
        loadSpasAsset(ammunitionInfo[0]),
        optionalAsset(magazineInfo),
        optionalAsset(barrelInfo),
        optionalAsset(muzzleInfo),
        optionalAsset(triggerInfo)
      ]).then(([coreAsset, ammunitionAsset, magazineAsset, barrelAsset, muzzleAsset, triggerAsset]) => {
        if (group.userData.disposed) return;
        const core = cloneSpasAsset(coreAsset, spasModels.core[1], isLite);
        core.rotation.y = Math.PI / 2;
        group.add(core);
        group.userData.spasCore = core;
        group.userData.spasGLB = true;

        const magazineSocket = core.getObjectByName(capacity >= 20 ? 'Socket_BoxMag' : 'Socket_MagCap');
        if (!magazineSocket) throw new Error('SPAS-12 core is missing its magazine socket.');
        magazineSocket.add(magazineGroup);
        const magazineModel = magazineAsset ? cloneSpasAsset(magazineAsset, magazineInfo[1], isLite) : null;
        if (magazineModel) {
          magazineModel.userData.capacity = capacity;
          magazineGroup.add(magazineModel);
        }
        const tubeCap = core.getObjectByName('Anim_MagTubeCap');
        if (tubeCap) tubeCap.visible = capacity === 8 || capacity >= 20;

        const shellSlots = Array.from({ length: 8 }, (_, index) => {
          const slot = core.getObjectByName(`Socket_Shell_${String(index + 1).padStart(2, '0')}`);
          if (!slot) throw new Error(`SPAS-12 core is missing shell socket ${index + 1}.`);
          const shell = cloneSpasAsset(ammunitionAsset, ammunitionInfo[1], isLite);
          slot.add(shell);
          return slot;
        });
        const casingTemplate = cloneSpasAsset(ammunitionAsset, ammunitionInfo[1], isLite);
        const casingHull = findNamedSuffix(casingTemplate, '_Hull');
        if (!casingHull) throw new Error(`SPAS-12 ammunition "${ammunitionInfo[0]}" is missing its shell hull.`);
        casingTemplate.clear();
        casingTemplate.add(casingHull);
        casingTemplate.updateWorldMatrix(true, true);
        const casingBounds = new THREE.Box3().setFromObject(casingHull);
        casingHull.position.sub(casingBounds.getCenter(new THREE.Vector3()));
        group.userData.spasCasingTemplate = casingTemplate;

        let barrelModel = null;
        const muzzleMount = core.getObjectByName('Socket_Muzzle');
        if (!muzzleMount) throw new Error('SPAS-12 core is missing Socket_Muzzle.');
        if (barrelAsset) {
          barrelModel = cloneSpasAsset(barrelAsset, barrelInfo[1], isLite);
          muzzleMount.add(barrelModel);
        }
        let activeMuzzleExit = barrelModel?.getObjectByName('LongBrl_Socket_Muzzle') || core.getObjectByName('Socket_MuzzleExit');
        if (muzzleAsset) {
          const muzzle = cloneSpasAsset(muzzleAsset, muzzleInfo[1], isLite);
          const socket = barrelModel?.getObjectByName('LongBrl_Socket_Muzzle') || muzzleMount;
          socket.add(muzzle);
          activeMuzzleExit = muzzle.getObjectByName(muzzleInfo[2]) || muzzle;
        }
        if (triggerAsset) {
          const triggerMount = core.getObjectByName('Socket_TriggerGroup');
          if (!triggerMount) throw new Error('SPAS-12 core is missing Socket_TriggerGroup.');
          const defaultTrigger = core.getObjectByName('Anim_Trigger');
          if (defaultTrigger) defaultTrigger.visible = false;
          triggerMount.add(cloneSpasAsset(triggerAsset, triggerInfo[1], isLite));
        }

        const sightId = stats.sightId || 'iron';
        const topRail = core.getObjectByName('Socket_Rail_Top');
        let adsSocket = null;
        if (sightId !== 'iron' && topRail) {
          const optic = new THREE.Group();
          const opticMetal = new THREE.MeshStandardMaterial({ color: 0x171b22, metalness: 0.72, roughness: 0.38 });
          const opticGlass = new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false });
          if (isRedDotSight(sightId)) {
            optic.add(
              bm(0.055, 0.012, 0.065, opticMetal, 0, 0.006, 0),
              bm(0.005, 0.045, 0.008, opticMetal, -0.025, 0.03, 0),
              bm(0.005, 0.045, 0.008, opticMetal, 0.025, 0.03, 0)
            );
            const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.045, 0.04), opticGlass);
            lens.position.y = 0.031;
            lens.renderOrder = 5;
            const reticle = new THREE.Mesh(new THREE.CircleGeometry(0.003, 10), new THREE.MeshBasicMaterial({ color: 0xff2a2a, depthTest: false }));
            reticle.position.set(0, 0.031, 0.002);
            reticle.renderOrder = 10;
            optic.add(lens, reticle);
          } else {
            optic.add(
              cm(0.03, 0.03, 0.14, 12, opticMetal, 0, 0.035, 0, 0, Math.PI / 2),
              cm(0.036, 0.036, 0.025, 12, opticMetal, 0, 0.035, -0.075, 0, Math.PI / 2),
              cm(0.036, 0.036, 0.025, 12, opticMetal, 0, 0.035, 0.075, 0, Math.PI / 2)
            );
          }
          topRail.add(optic);
          if (isRedDotSight(sightId)) {
            adsSocket = new THREE.Group();
            adsSocket.name = 'Socket_ADS_Camera';
            adsSocket.position.set(0, 0.035, 0);
            optic.add(adsSocket);
            mountRedDotModel(topRail, group, isLite, [0, 0, 0], 0, optic, sightId);
          } else {
            mountScopeModel(topRail, group, sightId, stats, isLite, [0, 0, 0], 0, optic);
          }
        }

        const leftRail = core.getObjectByName('Socket_Rail_Left');
        if (stats.laser && leftRail) {
          const laserMaterial = new THREE.MeshBasicMaterial({ color: stats.laser.color });
          const fallback = new THREE.Group();
          fallback.add(
            bm(0.03, 0.03, 0.06, laserMaterial),
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0.03, 0, 0), new THREE.Vector3(12, 0, 0)]),
              new THREE.LineBasicMaterial({ color: stats.laser.color, transparent: true, opacity: 0.55 })
            )
          );
          leftRail.add(fallback);
          mountOtherAttachment(leftRail, group, 'lasers', mods.laser, stats, isLite, [0, 0, 0], 0, fallback);
        }
        const rightRail = core.getObjectByName('Socket_Rail_Right');
        if (stats.flashlight && rightRail) {
          const flashlight = new THREE.Group();
          flashlight.add(bm(0.035, 0.035, 0.075, new THREE.MeshStandardMaterial({ color: 0x222831, metalness: 0.65, roughness: 0.35 })));
          const glow = new THREE.Mesh(flashlightGlowGeo, flashlightGlowMaterials.get(stats.flashlight.color) || new THREE.MeshBasicMaterial({ color: stats.flashlight.color }));
          glow.position.x = 0.04;
          flashlight.add(glow);
          rightRail.add(flashlight);
          mountOtherAttachment(rightRail, group, 'flashlights', mods.flashlight, stats, isLite, [0, 0, 0], 0, flashlight);
        }
        if (otherAttachmentModels.grips[mods.grip]) {
          const gripRail = new THREE.Group();
          gripRail.position.set(0.2, -0.045, 0);
          core.add(gripRail);
          mountOtherAttachment(gripRail, group, 'grips', mods.grip, stats, isLite, [0, 0, 0]);
        }

        group.updateWorldMatrix(true, true);
        const muzzlePosition = activeMuzzleExit?.getWorldPosition(new THREE.Vector3());
        if (muzzlePosition) {
          group.userData.muzzle.copy(group.worldToLocal(muzzlePosition));
          group.userData.shotOrigin = activeMuzzleExit;
          group.userData.shotChamber = core.getObjectByName('Socket_Chamber');
        }
        if (adsSocket) {
          const adsPosition = adsSocket.getWorldPosition(new THREE.Vector3());
          group.userData.adsPosition = group.worldToLocal(adsPosition);
          group.userData.adsY = -group.userData.adsPosition.y;
        } else if (sightId === 'iron') {
          const ironSight = core.getObjectByName('Sight_Rear_GhostRing');
          if (ironSight) {
            const adsPosition = ironSight.getWorldPosition(new THREE.Vector3());
            group.userData.adsPosition = group.worldToLocal(adsPosition);
            group.userData.adsY = -group.userData.adsPosition.y;
          }
        }
        const flash = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 }));
        flash.position.copy(group.userData.muzzle);
        flash.visible = false;
        group.add(flash);
        group.userData.flashMesh = flash;

        const mixer = new THREE.AnimationMixer(core);
        core.userData.weaponMixer = mixer;
        const actions = Object.create(null);
        for (const clip of coreAsset.animations) actions[clip.name] = mixer.clipAction(clip);
        group.userData.spasActions = actions;
        group.userData.spasState = {
          capacity,
          magazineGroup,
          magazineModel,
          tubeFollower: core.getObjectByName('Anim_TubeFollower'),
          tubeSpring: core.getObjectByName('Anim_TubeSpring'),
          shellSlots
        };
        group.userData.spasAmmo = capacity;
        updateSpasMagazine(group, stats.mag, capacity);
        GA.rig(group, weaponId, weapon, 'sg_spas', isLite);
      }).catch((error) => {
        if (!group.userData.disposed) console.error('SPAS-12 GLB integration failed:', error);
      });
      return group;
    }

    function createL115WeaponModel(weaponId, weapon, isLite) {
      const fallback = createProceduralWeaponModel(weaponId, true);
      const magGroup = fallback.userData.magGroup;
      const boltGroup = fallback.userData.boltGroup;
      const flashMesh = fallback.userData.flashMesh;
      const muzzle = fallback.userData.muzzle.clone();
      fallback.remove(magGroup, boltGroup, flashMesh);

      const group = new THREE.Group();
      group.add(fallback, magGroup, boltGroup, flashMesh);
      const stats = getWeaponStats(weaponId);
      const mods = attachmentFor(weaponId);
      const magazineCapacity = Math.floor(Number(stats.mag) || Number(weapon.mag) || 5);
      group.userData = {
        weaponId,
        weaponSlot: weapon.slot,
        l115Weapon: true,
        magGroup,
        boltGroup,
        muzzle,
        flashMesh,
        adsY: isRedDotSight(stats.sightId) ? -0.1375 : -0.2,
        flashMul: stats.flashMul || 1,
        l115AmmoCapacity: magazineCapacity
      };
      GA.rig(group, weaponId, weapon, 'sr_l115', isLite);

      loadL115Asset(l115Models.core[0]).then((asset) => {
        if (group.userData.disposed) return;
        const core = cloneL115Asset(asset, l115Models.core[1], isLite);
        const requiredNodes = [
          'Anim_BoltGroup', 'Anim_Trigger', 'Anim_FiringPin', 'Socket_Barrel',
          'Socket_EjectPort', 'Socket_Magazine', 'Socket_Rail_Top',
          'Socket_Rail_Left', 'Socket_Rail_Right', 'Socket_Rail_Bottom'
        ];
        const missingNode = requiredNodes.find((name) => !core.getObjectByName(name));
        if (missingNode) throw new Error(`L115A1 core is missing "${missingNode}".`);
        core.rotation.y = Math.PI / 2;
        group.add(core);
        group.userData.l115Core = core;
        group.userData.l115Bolt = core.getObjectByName('Anim_BoltGroup');
        const mixer = new THREE.AnimationMixer(core);
        group.userData.weaponMixer = mixer;
        group.userData.l115Actions = Object.fromEntries(asset.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
        fallback.visible = false;
        fallback.userData.disposed = true;
        boltGroup.clear();
        boltGroup.visible = false;

        const magazineSocket = core.getObjectByName('Socket_Magazine');
        magGroup.clear();
        magGroup.position.set(0, 0, 0);
        magGroup.rotation.set(0, 0, 0);
        magazineSocket.add(magGroup);
        const magazineInfo = l115Models.magazines[magazineCapacity];
        if (!magazineInfo) throw new Error(`Unsupported L115A1 magazine capacity: ${magazineCapacity}.`);
        loadL115Asset(magazineInfo[0]).then((magazineAsset) => {
          if (group.userData.disposed) return;
          const magazine = cloneL115Asset(magazineAsset, magazineInfo[1], isLite);
          const prefix = `LM${magazineCapacity}_`;
          const follower = magazine.getObjectByName(`${prefix}Anim_MagFollower`);
          const spring = magazine.getObjectByName(`${prefix}Anim_MagSpring`);
          const shell = magazine.getObjectByName(`${prefix}Shell`);
          if (!follower || !spring || !shell) throw new Error(`L115A1 ${magazineCapacity}-round magazine is missing its follower, spring, or shell.`);
          magazine.updateWorldMatrix(true, true);
          const bounds = new THREE.Box3().setFromObject(shell);
          magGroup.add(magazine);
          group.userData.l115Magazine = magazine;
          group.userData.l115MagazineState = {
            capacity: magazineCapacity,
            follower,
            followerY: follower.position.y,
            spring,
            springScale: spring.scale.y,
            travel: (bounds.max.y - bounds.min.y) * 0.34,
            shell,
            rounds: []
          };
          populateL115MagazineRounds(group);
          updateL115Magazine(group, group.userData.lastAmmo ?? magazineCapacity);
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`L115A1 ${magazineCapacity}-round magazine failed to load:`, error);
        });

        const ammunitionId = stats.ammunitionId || mods.ammunition || 'standard';
        const ammunitionInfo = l115Models.ammunition[ammunitionId] || l115Models.ammunition.standard;
        group.userData.l115AmmoInfo = ammunitionInfo;
        loadL115Asset(ammunitionInfo[0]).then((ammunitionAsset) => {
          if (group.userData.disposed) return;
          const ammunition = cloneL115Asset(ammunitionAsset, ammunitionInfo[1], true);
          const casing = ammunition.getObjectByName(ammunitionInfo[2]);
          if (!casing || !ammunition.getObjectByName(ammunitionInfo[3])) {
            throw new Error(`L115A1 ammunition "${ammunitionId}" is missing its casing or projectile.`);
          }
          const casingTemplate = new THREE.Group();
          casing.parent.remove(casing);
          casingTemplate.add(casing);
          casingTemplate.updateWorldMatrix(true, true);
          const casingBounds = new THREE.Box3().setFromObject(casing);
          casing.position.sub(casingBounds.getCenter(new THREE.Vector3()));
          group.userData.l115CasingTemplate = casingTemplate;
          populateL115MagazineRounds(group);
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`L115A1 ammunition "${ammunitionId}" failed to load:`, error);
        });

        const mountBarrelAndMuzzle = async () => {
          let barrel = core.getObjectByName('L115_Barrel_00_Default');
          if (!barrel) throw new Error('L115A1 core is missing its default barrel.');
          const barrelInfo = l115Models.barrels[mods.barrel];
          let muzzleSocketName = 'DefBrl_Socket_Muzzle';
          if (barrelInfo) {
            const barrelAsset = await loadL115Asset(barrelInfo[0]);
            if (group.userData.disposed) return;
            const barrelModel = cloneL115Asset(barrelAsset, barrelInfo[1], isLite);
            const barrelSocket = core.getObjectByName('Socket_Barrel');
            if (!barrelSocket) throw new Error('L115A1 core is missing Socket_Barrel.');
            barrel.visible = false;
            barrelSocket.add(barrelModel);
            barrel = barrelModel;
            muzzleSocketName = barrelInfo[2];
          }
          const muzzleSocket = barrel.getObjectByName(muzzleSocketName);
          if (!muzzleSocket) throw new Error(`L115A1 barrel is missing "${muzzleSocketName}".`);
          let flashSocket = muzzleSocket;
          const muzzleInfo = l115Models.muzzles[mods.muzzle];
          if (muzzleInfo) {
            const muzzleAsset = await loadL115Asset(muzzleInfo[0]);
            if (group.userData.disposed) return;
            const muzzleModel = cloneL115Asset(muzzleAsset, muzzleInfo[1], isLite);
            muzzleSocket.add(muzzleModel);
            flashSocket = muzzleModel.getObjectByName(muzzleInfo[2]);
            if (!flashSocket) throw new Error(`L115A1 muzzle device is missing "${muzzleInfo[2]}".`);
            group.userData.l115Muzzle = muzzleModel;
          }
          group.userData.muzzleFlashSocket = flashSocket;
          group.updateWorldMatrix(true, true);
          const muzzlePosition = flashSocket.getWorldPosition(new THREE.Vector3());
          group.userData.muzzle.copy(group.worldToLocal(muzzlePosition));
          flashMesh.position.copy(group.userData.muzzle);
          group.userData.l115MuzzleSocket = flashSocket;
          group.userData.shotOrigin = flashSocket;
          group.userData.shotChamber = core.getObjectByName('Socket_Chamber');
        };
        mountBarrelAndMuzzle().catch((error) => {
          if (!group.userData.disposed) console.error('L115A1 barrel or muzzle integration failed:', error);
        });

        const topRail = core.getObjectByName('Socket_Rail_Top');
        if (isRedDotSight(mods.sight)) {
          mountRedDotModel(topRail, group, isLite, [0, 0, 0], 0, null, mods.sight);
        } else if (mods.sight !== 'iron') {
          mountScopeModel(topRail, group, mods.sight, stats, isLite, [0, 0, 0]);
        }
        if (otherAttachmentModels.grips[mods.grip]) {
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Bottom'), group, 'grips', mods.grip, stats, isLite, [0, 0, 0]);
        }
        if (stats.laser) {
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Left'), group, 'lasers', mods.laser, stats, isLite, [0, 0, 0]);
        }
        if (stats.flashlight) {
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Right'), group, 'flashlights', mods.flashlight, stats, isLite, [0, 0, 0]);
        }
      }).catch((error) => {
        if (!group.userData.disposed) console.error('L115A1 GLB integration failed:', error);
      });
      return group;
    }

    function createThompsonWeaponModel(weaponId, weapon, isLite) {
      const fallback = createProceduralWeaponModel(weaponId, true);
      const magGroup = fallback.userData.magGroup;
      const boltGroup = fallback.userData.boltGroup;
      const flashMesh = fallback.userData.flashMesh;
      const muzzle = fallback.userData.muzzle.clone();
      fallback.remove(magGroup, boltGroup, flashMesh);

      const group = new THREE.Group();
      group.add(fallback, magGroup, boltGroup, flashMesh);
      const stats = getWeaponStats(weaponId);
      const mods = attachmentFor(weaponId);
      const magazineCapacity = Math.floor(Number(stats.mag) || Number(weapon.mag) || 30);
      group.userData = {
        weaponId,
        weaponSlot: weapon.slot,
        thompsonWeapon: true,
        magGroup,
        boltGroup,
        flashMesh,
        muzzle,
        adsY: isRedDotSight(stats.sightId) ? -0.1375 : -0.2,
        flashMul: stats.flashMul || 1,
        thmMagazineCapacity: magazineCapacity,
        thmRpm: Number(stats.rpm) || Number(weapon.rpm) || 680,
        lastAmmo: magazineCapacity
      };
      GA.rig(group, weaponId, weapon, 'smg_thm', isLite);

      loadThompsonAsset(thompsonModels.core[0]).then((asset) => {
        if (group.userData.disposed) return;
        const core = cloneThompsonAsset(asset, thompsonModels.core[1], isLite);
        const requiredNodes = [
          'Anim_BoltCarrier', 'Anim_RecoilSpring', 'Anim_EjectionPortCover',
          'Anim_Trigger', 'Anim_Hammer', 'Anim_FiringPin', 'Socket_Barrel',
          'Socket_Chamber', 'Socket_EjectPort', 'Socket_Magazine',
          'Socket_Rail_Top', 'Socket_Rail_Left', 'Socket_Rail_Right',
          'Socket_Rail_Bottom', 'Socket_Stock'
        ];
        const missingNode = requiredNodes.find((name) => !core.getObjectByName(name));
        if (missingNode) throw new Error(`Thompson core is missing "${missingNode}".`);
        core.rotation.y = Math.PI / 2;
        group.add(core);
        group.userData.thmCore = core;
        for (const name of ['Anim_BoltCarrier', 'Anim_RecoilSpring', 'Anim_EjectionPortCover', 'Anim_Trigger', 'Anim_Hammer', 'Anim_FiringPin']) {
          const node = core.getObjectByName(name);
          node.userData._restPos = node.position.clone();
          node.userData._restRot = node.rotation.clone();
          node.userData._restScale = node.scale.clone();
        }
        const mixer = new THREE.AnimationMixer(core);
        group.userData.weaponMixer = mixer;
        group.userData.thmActions = Object.fromEntries(asset.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
        fallback.visible = false;
        fallback.userData.disposed = true;
        boltGroup.clear();
        boltGroup.visible = false;

        const magazineSocket = core.getObjectByName('Socket_Magazine');
        magGroup.clear();
        magGroup.position.set(0, 0, 0);
        magGroup.rotation.set(0, 0, 0);
        group.remove(magGroup);
        magazineSocket.add(magGroup);
        const magazineInfo = thompsonModels.magazines[magazineCapacity];
        if (!magazineInfo) throw new Error(`Unsupported Thompson magazine capacity: ${magazineCapacity}.`);
        loadThompsonAsset(magazineInfo[0]).then((magazineAsset) => {
          if (group.userData.disposed) return;
          const magazine = cloneThompsonAsset(magazineAsset, magazineInfo[1], isLite);
          const prefix = `ThmM${magazineCapacity}_`;
          const follower = magazine.getObjectByName(`${prefix}Anim_MagFollower`);
          const spring = magazine.getObjectByName(`${prefix}Anim_MagSpring`);
          const rotor = magazine.getObjectByName(`${prefix}Anim_MagRotor`);
          const winder = magazine.getObjectByName(`${prefix}Anim_DrumWinder`);
          if (!follower) throw new Error(`Thompson ${magazineCapacity}-round magazine is missing its follower.`);
          const rounds = Array.from({ length: 5 }, (_, index) =>
            magazine.getObjectByName(`${prefix}VisRound_${String(index + 1).padStart(2, '0')}`)
          ).filter(Boolean);
          magazine.updateWorldMatrix(true, true);
          const bounds = new THREE.Box3().setFromObject(magazine);
          magGroup.add(magazine);
          group.userData.thmMagazine = magazine;
          group.userData.thmMagazineState = {
            capacity: magazineCapacity,
            follower,
            followerY: follower.position.y,
            spring,
            springScale: spring?.scale.y || 1,
            rotor,
            winder,
            travel: Math.max(0.035, (bounds.max.y - bounds.min.y) * 0.34),
            rounds
          };
          updateThompsonMagazine(group, group.userData.lastAmmo ?? magazineCapacity);
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`Thompson ${magazineCapacity}-round magazine failed to load:`, error);
        });

        const ammunitionId = stats.ammunitionId || mods.ammunition || 'standard';
        const ammunitionInfo = thompsonModels.ammunition[ammunitionId] || thompsonModels.ammunition.standard;
        loadThompsonAsset(ammunitionInfo[0]).then((ammunitionAsset) => {
          if (group.userData.disposed) return;
          const ammunition = cloneThompsonAsset(ammunitionAsset, ammunitionInfo[1], true);
          const casing = ammunition.getObjectByName(ammunitionInfo[2]);
          const projectile = ammunition.getObjectByName(ammunitionInfo[3]);
          if (!casing || !projectile) throw new Error(`Thompson ammunition "${ammunitionId}" is missing its casing or projectile.`);
          const casingTemplate = new THREE.Group();
          casing.parent.remove(casing);
          casingTemplate.add(casing);
          casingTemplate.updateWorldMatrix(true, true);
          casing.position.sub(new THREE.Box3().setFromObject(casing).getCenter(new THREE.Vector3()));
          group.userData.thmCasingTemplate = casingTemplate;
          const feedRound = projectile.clone(true);
          feedRound.position.set(-0.041, -0.038, 0);
          feedRound.visible = false;
          feedRound.traverse((node) => {
            if (node.isMesh) node.userData.sharedAssetResource = true;
          });
          core.add(feedRound);
          group.userData.thmFeedRound = feedRound;
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`Thompson ammunition "${ammunitionId}" failed to load:`, error);
        });

        const muzzleSocketFor = (barrel, name) => barrel.getObjectByName(name);
        const mountBarrelAndMuzzle = async () => {
          let barrel = core.getObjectByName('Thompson_Barrel_00_Default');
          if (!barrel) throw new Error('Thompson core is missing its default barrel.');
          const barrelInfo = thompsonModels.barrels[mods.barrel];
          let muzzleSocketName = 'ThmDefBrl_Socket_Muzzle';
          if (barrelInfo) {
            const barrelAsset = await loadThompsonAsset(barrelInfo[0]);
            if (group.userData.disposed) return;
            const barrelModel = cloneThompsonAsset(barrelAsset, barrelInfo[1], isLite);
            barrel.visible = false;
            core.getObjectByName('Socket_Barrel').add(barrelModel);
            barrel = barrelModel;
            muzzleSocketName = barrelInfo[2];
          }
          const muzzleSocket = muzzleSocketFor(barrel, muzzleSocketName);
          if (!muzzleSocket) throw new Error(`Thompson barrel is missing "${muzzleSocketName}".`);
          let flashSocket = muzzleSocket;
          const muzzleInfo = thompsonModels.muzzles[mods.muzzle];
          if (muzzleInfo) {
            const muzzleAsset = await loadThompsonAsset(muzzleInfo[0]);
            if (group.userData.disposed) return;
            const muzzleModel = cloneThompsonAsset(muzzleAsset, muzzleInfo[1], isLite);
            muzzleSocket.add(muzzleModel);
            flashSocket = muzzleModel.getObjectByName(muzzleInfo[2]);
            if (!flashSocket) throw new Error(`Thompson muzzle device is missing "${muzzleInfo[2]}".`);
            group.userData.thmMuzzle = muzzleModel;
          }
          group.updateWorldMatrix(true, true);
          group.userData.thmMuzzleSocket = flashSocket;
          group.userData.shotOrigin = flashSocket;
          flashSocket.getWorldPosition(muzzle);
          group.worldToLocal(muzzle);
          group.userData.muzzle.copy(muzzle);
          flashMesh.position.copy(muzzle);
          group.userData.shotChamber = core.getObjectByName('Socket_Chamber');
        };
        mountBarrelAndMuzzle().catch((error) => {
          if (!group.userData.disposed) console.error('Thompson barrel or muzzle integration failed:', error);
        });

        const stockInfo = thompsonModels.stocks[mods.stock];
        if (stockInfo) {
          loadThompsonAsset(stockInfo[0]).then((stockAsset) => {
            if (group.userData.disposed) return;
            const stock = cloneThompsonAsset(stockAsset, stockInfo[1], isLite);
            const defaultStock = core.getObjectByName('Thompson_Stock_00_Default');
            if (!defaultStock) throw new Error('Thompson core is missing its default stock.');
            defaultStock.visible = false;
            core.getObjectByName('Socket_Stock').add(stock);
            group.userData.thmStock = stock;
          }).catch((error) => {
            if (!group.userData.disposed) console.error(`Thompson stock "${mods.stock}" failed to load:`, error);
          });
        }

        const topRail = core.getObjectByName('Socket_Rail_Top');
        if (isRedDotSight(mods.sight)) mountRedDotModel(topRail, group, isLite, [0, 0, 0], 0, null, mods.sight);
        else if (mods.sight !== 'iron') mountScopeModel(topRail, group, mods.sight, stats, isLite, [0, 0, 0]);
        if (otherAttachmentModels.grips[mods.grip]) {
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Bottom'), group, 'grips', mods.grip, stats, isLite, [0, 0, 0]);
        }
        if (stats.laser) {
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Left'), group, 'lasers', mods.laser, stats, isLite, [0, 0, 0]);
        }
        if (stats.flashlight) {
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Right'), group, 'flashlights', mods.flashlight, stats, isLite, [0, 0, 0]);
        }
      }).catch((error) => {
        if (!group.userData.disposed) console.error('Thompson GLB integration failed:', error);
      });
      return group;
    }

    function createVectorWeaponModel(weaponId, weapon, isLite) {
      const fallback = createProceduralWeaponModel(weaponId, true);
      const magGroup = fallback.userData.magGroup;
      const boltGroup = fallback.userData.boltGroup;
      const flashMesh = fallback.userData.flashMesh;
      fallback.remove(magGroup, boltGroup, flashMesh);

      const group = new THREE.Group();
      group.add(fallback, magGroup, boltGroup, flashMesh);
      const stats = getWeaponStats(weaponId);
      const mods = attachmentFor(weaponId);
      const magazineCapacity = Math.floor(Number(stats.mag) || Number(weapon.mag) || 25);
      group.userData = {
        weaponId,
        weaponSlot: weapon.slot,
        vectorWeapon: true,
        magGroup,
        boltGroup,
        flashMesh,
        muzzle: new THREE.Vector3(0, 0.04, -0.5),
        adsY: isRedDotSight(stats.sightId) ? -0.1375 : -0.2,
        flashMul: stats.flashMul || 1,
        vectorMagazineCapacity: magazineCapacity
      };
      GA.rig(group, weaponId, weapon, 'smg_kriss', isLite);

      loadVectorAsset(vectorModels.core[0]).then((asset) => {
        if (group.userData.disposed) return;
        const core = cloneVectorAsset(asset, vectorModels.core[1], isLite);
        const requiredNodes = ['Anim_Bolt', 'Anim_Trigger', 'Anim_Hammer', 'Socket_Barrel', 'Socket_Magazine', 'Socket_EjectPort', 'Socket_Rail_Top', 'Socket_Rail_Left', 'Socket_Rail_Right', 'Socket_Rail_Bottom'];
        const missingNode = requiredNodes.find((name) => !core.getObjectByName(name));
        if (missingNode) throw new Error(`KRISS Vector core is missing "${missingNode}".`);
        core.rotation.y = Math.PI / 2;
        group.add(core);
        group.userData.vectorCore = core;
        const mixer = new THREE.AnimationMixer(core);
        group.userData.weaponMixer = mixer;
        group.userData.vectorActions = Object.fromEntries(asset.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
        fallback.visible = false;
        fallback.userData.disposed = true;
        boltGroup.clear();
        boltGroup.visible = false;

        magGroup.clear();
        magGroup.position.set(0, 0, 0);
        magGroup.rotation.set(0, 0, 0);
        core.getObjectByName('Socket_Magazine')?.add(magGroup);

        const magazineInfo = vectorModels.magazines[magazineCapacity];
        if (!magazineInfo) throw new Error(`Unsupported KRISS Vector magazine capacity: ${magazineCapacity}.`);
        loadVectorAsset(magazineInfo[0]).then((magazineAsset) => {
          if (group.userData.disposed) return;
          const magazine = cloneVectorAsset(magazineAsset, magazineInfo[1], isLite);
          const prefix = `VM${magazineCapacity}_`;
          const follower = magazine.getObjectByName(`${prefix}Anim_MagFollower`);
          const spring = magazine.getObjectByName(`${prefix}Anim_MagSpring`);
          const rotor = magazine.getObjectByName(`${prefix}Anim_MagRotor`);
          if (!follower) throw new Error(`KRISS Vector ${magazineCapacity}-round magazine is missing its follower.`);
          magGroup.add(magazine);
          const followerY = follower.position.y;
          const springScale = spring?.scale.y || 1;
          group.userData.vectorMagazine = magazine;
          group.userData.vectorMagazineState = {
            capacity: magazineCapacity,
            follower,
            followerY,
            spring,
            springScale,
            rotor,
            travel: magazineCapacity >= 50 ? 0.075 : 0.18
          };
          updateVectorMagazine(group, group.userData.lastAmmo ?? magazineCapacity);
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`KRISS Vector ${magazineCapacity}-round magazine failed to load:`, error);
        });

        const ammunitionId = stats.ammunitionId || mods.ammunition || 'standard';
        const ammunitionInfo = vectorModels.ammunition[ammunitionId] || vectorModels.ammunition.standard;
        loadVectorAsset(ammunitionInfo[0]).then((ammunitionAsset) => {
          if (group.userData.disposed) return;
          const ammunition = cloneVectorAsset(ammunitionAsset, ammunitionInfo[1], true);
          const casing = ammunition.getObjectByName(ammunitionInfo[2]);
          if (!casing) throw new Error(`KRISS Vector ammunition "${ammunitionId}" is missing its casing.`);
          const casingTemplate = new THREE.Group();
          casing.parent.remove(casing);
          casingTemplate.add(casing);
          const casingBounds = new THREE.Box3().setFromObject(casing);
          casing.position.sub(casingBounds.getCenter(new THREE.Vector3()));
          group.userData.vectorCasingTemplate = casingTemplate;
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`KRISS Vector ammunition "${ammunitionId}" failed to load:`, error);
        });

        const mountBarrelAndMuzzle = async () => {
          let barrel = core.getObjectByName('Vector_Barrel_00_Default');
          let muzzleSocketName = 'VecDefBrl_Socket_Muzzle';
          const barrelInfo = vectorModels.barrels[mods.barrel];
          if (barrelInfo) {
            const barrelAsset = await loadVectorAsset(barrelInfo[0]);
            if (group.userData.disposed) return;
            const barrelModel = cloneVectorAsset(barrelAsset, barrelInfo[1], isLite);
            barrel.visible = false;
            core.getObjectByName('Socket_Barrel')?.add(barrelModel);
            barrel = barrelModel;
            muzzleSocketName = barrelInfo[2];
          }
          const muzzleSocket = barrel.getObjectByName(muzzleSocketName);
          if (!muzzleSocket) throw new Error(`KRISS Vector barrel is missing "${muzzleSocketName}".`);
          let flashSocket = muzzleSocket;
          const muzzleInfo = vectorModels.muzzles[mods.muzzle];
          if (muzzleInfo) {
            const muzzleAsset = await loadVectorAsset(muzzleInfo[0]);
            if (group.userData.disposed) return;
            const muzzleModel = cloneVectorAsset(muzzleAsset, muzzleInfo[1], isLite);
            muzzleSocket.add(muzzleModel);
            flashSocket = muzzleModel.getObjectByName(muzzleInfo[2]);
            if (!flashSocket) throw new Error(`KRISS Vector muzzle is missing "${muzzleInfo[2]}".`);
          }
          group.updateWorldMatrix(true, true);
          const worldPosition = flashSocket.getWorldPosition(new THREE.Vector3());
          group.userData.muzzle.copy(group.worldToLocal(worldPosition));
          flashMesh.position.copy(group.userData.muzzle);
          group.userData.vectorShotOrigin = flashSocket;
          group.userData.vectorShotChamber = core.getObjectByName('Socket_Chamber');
          group.userData.shotOrigin = flashSocket;
          group.userData.shotChamber = group.userData.vectorShotChamber;
        };
        mountBarrelAndMuzzle().catch((error) => {
          if (!group.userData.disposed) console.error('KRISS Vector barrel or muzzle integration failed:', error);
        });

        const topRail = core.getObjectByName('Socket_Rail_Top');
        if (isRedDotSight(mods.sight)) mountRedDotModel(topRail, group, isLite, [0, 0, 0], 0, null, mods.sight);
        else if (mods.sight !== 'iron') mountScopeModel(topRail, group, mods.sight, stats, isLite, [0, 0, 0]);
        if (otherAttachmentModels.grips[mods.grip]) mountOtherAttachment(core.getObjectByName('Socket_Rail_Bottom'), group, 'grips', mods.grip, stats, isLite, [0, 0, 0]);
        if (stats.laser) mountOtherAttachment(core.getObjectByName('Socket_Rail_Left'), group, 'lasers', mods.laser, stats, isLite, [0, 0, 0]);
        if (stats.flashlight) mountOtherAttachment(core.getObjectByName('Socket_Rail_Right'), group, 'flashlights', mods.flashlight, stats, isLite, [0, 0, 0]);
      }).catch((error) => {
        if (!group.userData.disposed) console.error('KRISS Vector GLB integration failed:', error);
      });
      return group;
    }

    function createMk48WeaponModel(weaponId, weapon, isLite) {
      const fallback = createProceduralWeaponModel(weaponId, true);
      const magGroup = fallback.userData.magGroup;
      const boltGroup = fallback.userData.boltGroup;
      const flashMesh = fallback.userData.flashMesh;
      const muzzle = fallback.userData.muzzle.clone();
      fallback.remove(magGroup, boltGroup, flashMesh);

      const group = new THREE.Group();
      group.add(fallback, magGroup, boltGroup, flashMesh);
      const stats = getWeaponStats(weaponId);
      const mods = attachmentFor(weaponId);
      const sightId = stats.sightId || 'iron';
      const magazineCapacity = Math.floor(Number(stats.mag) || Number(weapon.mag) || 100);
      group.userData = {
        weaponId,
        weaponSlot: weapon.slot,
        mk48Weapon: true,
        mk48FireRate: weapon.rpm || 560,
        sightId,
        magGroup,
        boltGroup,
        flashMesh,
        muzzle,
        adsY: isRedDotSight(sightId) ? -0.1375 : -0.2,
        flashMul: stats.flashMul || 1,
        mk48MagazineCapacity: magazineCapacity
      };
      GA.rig(group, weaponId, weapon, 'lmg_mk46', isLite);

      loadMk48Asset(mk48Models.core[0]).then((asset) => {
        if (group.userData.disposed) return;
        const core = cloneMk48Asset(asset, mk48Models.core[1], isLite);
        const requiredNodes = [
          'Anim_BCG', 'Anim_FiringPin', 'Anim_FeedPawl', 'Anim_RecoilSpring', 'Anim_Trigger',
          'Socket_Barrel', 'Socket_Magazine', 'Socket_EjectPort', 'Socket_Chamber',
          'Socket_Rail_Top', 'Socket_Rail_Left', 'Socket_Rail_Right', 'Socket_Rail_Bottom'
        ];
        const missingNode = requiredNodes.find((name) => !core.getObjectByName(name));
        if (missingNode) throw new Error(`MK48 core is missing "${missingNode}".`);
        core.rotation.y = Math.PI / 2;
        group.add(core);
        group.userData.mk48Core = core;
        const mixer = new THREE.AnimationMixer(core);
        group.userData.weaponMixer = mixer;
        group.userData.mk48Actions = Object.fromEntries(asset.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
        fallback.visible = false;
        fallback.userData.disposed = true;
        boltGroup.clear();
        boltGroup.visible = false;

        const magazineSocket = core.getObjectByName('Socket_Magazine');
        const magazineInfo = mk48Models.magazines[magazineCapacity];
        magGroup.position.set(0, 0, 0);
        magGroup.rotation.set(0, 0, 0);
        if (magazineInfo) {
          magGroup.clear();
          magGroup.scale.set(1, 1, 1);
          loadMk48Asset(magazineInfo[0]).then((magazineAsset) => {
            if (group.userData.disposed) return;
            const magazine = cloneMk48Asset(magazineAsset, magazineInfo[1], isLite);
            magGroup.add(magazine);
            group.userData.mk48Magazine = magazine;
            if (magazineAsset.animations.length) {
              const magazineMixer = new THREE.AnimationMixer(magazine);
              group.userData.weaponMagazineMixer = magazineMixer;
              group.userData.mk48MagazineActions = Object.fromEntries(
                magazineAsset.animations.map((clip) => [clip.name, magazineMixer.clipAction(clip)])
              );
            }
          }).catch((error) => {
            if (!group.userData.disposed) console.error(`MK48 ${magazineCapacity}-round magazine failed to load:`, error);
          });
        }
        magazineSocket.add(magGroup);

        const ammunitionId = stats.ammunitionId || mods.ammunition || 'standard';
        const ammunitionInfo = mk48Models.ammunition[ammunitionId] || mk48Models.ammunition.standard;
        loadMk48Asset(ammunitionInfo[0]).then((ammunitionAsset) => {
          if (group.userData.disposed) return;
          const ammunition = cloneMk48Asset(ammunitionAsset, ammunitionInfo[1], true);
          const casing = ammunition.getObjectByName(ammunitionInfo[2]);
          if (!casing || !ammunition.getObjectByName(ammunitionInfo[3])) {
            throw new Error(`MK48 ammunition "${ammunitionId}" is missing its casing or projectile.`);
          }
          const casingTemplate = new THREE.Group();
          casing.parent.remove(casing);
          casingTemplate.add(casing);
          casingTemplate.updateWorldMatrix(true, true);
          const casingBounds = new THREE.Box3().setFromObject(casing);
          casing.position.sub(casingBounds.getCenter(new THREE.Vector3()));
          group.userData.mk48CasingTemplate = casingTemplate;
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`MK48 ammunition "${ammunitionId}" failed to load:`, error);
        });

        const mountBarrelAndMuzzle = async () => {
          let barrel = core.getObjectByName('Mk48_Barrel_00_Default');
          if (!barrel) throw new Error('MK48 core is missing its default barrel.');
          const barrelInfo = mk48Models.barrels[mods.barrel];
          let muzzleSocketName = 'Mk48DefBrl_Socket_Muzzle';
          if (barrelInfo) {
            const barrelAsset = await loadMk48Asset(barrelInfo[0]);
            if (group.userData.disposed) return;
            const barrelModel = cloneMk48Asset(barrelAsset, barrelInfo[1], isLite);
            const barrelSocket = core.getObjectByName('Socket_Barrel');
            if (!barrelSocket) throw new Error('MK48 core is missing Socket_Barrel.');
            barrel.visible = false;
            barrelSocket.add(barrelModel);
            barrel = barrelModel;
            muzzleSocketName = barrelInfo[2];
          }
          const muzzleSocket = barrel.getObjectByName(muzzleSocketName);
          if (!muzzleSocket) throw new Error(`MK48 barrel is missing "${muzzleSocketName}".`);
          let flashSocket = muzzleSocket;
          const muzzleInfo = mk48Models.muzzles[mods.muzzle];
          if (muzzleInfo) {
            const muzzleAsset = await loadMk48Asset(muzzleInfo[0]);
            if (group.userData.disposed) return;
            const muzzleModel = cloneMk48Asset(muzzleAsset, muzzleInfo[1], isLite);
            muzzleSocket.add(muzzleModel);
            flashSocket = muzzleModel.getObjectByName(muzzleInfo[2]);
            if (!flashSocket) throw new Error(`MK48 muzzle device is missing "${muzzleInfo[2]}".`);
          }
          group.updateWorldMatrix(true, true);
          const muzzlePosition = flashSocket.getWorldPosition(new THREE.Vector3());
          group.userData.muzzle.copy(group.worldToLocal(muzzlePosition));
          flashMesh.position.copy(group.userData.muzzle);
          group.userData.mk48MuzzleSocket = flashSocket;
          group.userData.shotOrigin = flashSocket;
          group.userData.shotChamber = core.getObjectByName('Socket_Chamber');
        };
        mountBarrelAndMuzzle().catch((error) => {
          if (!group.userData.disposed) console.error('MK48 barrel or muzzle integration failed:', error);
        });

        const topRail = core.getObjectByName('Socket_Rail_Top');
        if (isRedDotSight(sightId)) mountRedDotModel(topRail, group, isLite, [0, 0, 0], 0, null, sightId);
        else if (sightId !== 'iron') mountScopeModel(topRail, group, sightId, stats, isLite, [0, 0, 0]);
        if (otherAttachmentModels.grips[mods.grip]) mountOtherAttachment(core.getObjectByName('Socket_Rail_Bottom'), group, 'grips', mods.grip, stats, isLite, [0, 0, 0]);
        if (stats.laser) mountOtherAttachment(core.getObjectByName('Socket_Rail_Left'), group, 'lasers', mods.laser, stats, isLite, [0, 0, 0]);
        if (stats.flashlight) mountOtherAttachment(core.getObjectByName('Socket_Rail_Right'), group, 'flashlights', mods.flashlight, stats, isLite, [0, 0, 0]);
      }).catch((error) => {
        if (!group.userData.disposed) console.error('MK48 GLB integration failed:', error);
      });
      return group;
    }

    function createM4A1WeaponModel(weaponId, weapon, isLite) {
      const group = new THREE.Group();
      const magGroup = new THREE.Group(), boltGroup = new THREE.Group();
      const muzzle = new THREE.Vector3(0, 0.035, -0.47);
      const flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), SHARED_MATS.flash);
      flashMesh.position.copy(muzzle).add(new THREE.Vector3(0, 0, -0.05));
      flashMesh.visible = false;
      group.add(magGroup, boltGroup, flashMesh);
      const stats = getWeaponStats(weaponId);
      const mods = attachmentFor(weaponId);
      const sightId = stats.sightId || mods.sight || 'iron';
      const magazineCapacity = Math.floor(Number(stats.mag) || Number(weapon.mag) || 30);
      group.userData = {
        weaponId,
        weaponSlot: weapon.slot,
        m4a1Weapon: true,
        m4a1Rpm: stats.rpm || weapon.rpm || 750,
        m4a1MagazineCapacity: magazineCapacity,
        magGroup,
        boltGroup,
        flashMesh,
        muzzle,
        adsY: -0.068,
        flashMul: stats.flashMul || 1
      };
      GA.rig(group, weaponId, weapon, 'm4a1', isLite);

      loadM4A1Asset(m4a1Models.core[0]).then((asset) => {
        if (group.userData.disposed) return;
        const core = cloneM4A1Asset(asset, m4a1Models.core[1], isLite);
        const requiredNodes = [
          'Anim_BCG', 'Anim_BoltHead', 'Anim_BoltCatch', 'Anim_EjectionPortCover',
          'Anim_Hammer', 'Anim_Trigger', 'Socket_ADS_IronSight', 'Socket_EjectPort',
          'Socket_Magazine', 'Socket_Barrel', 'Socket_Stock', 'Socket_Chamber',
          'Socket_Rail_Top', 'Socket_Rail_Left', 'Socket_Rail_Right', 'Socket_Rail_Bottom',
          'M4A1_Barrel_00_Default', 'M4A1_Stock_00_Default', 'M4DefBrl_Socket_Muzzle'
        ];
        const missing = requiredNodes.find((name) => !core.getObjectByName(name));
        if (missing) throw new Error(`M4A1 body is missing "${missing}".`);
        const missingClip = [...M4A1_FIRE_ACTIONS, 'Anim_BoltCatch']
          .find((name) => !asset.animations.some((clip) => clip.name === name));
        if (missingClip) throw new Error(`M4A1 body is missing animation "${missingClip}".`);

        core.rotation.y = Math.PI / 2;
        group.add(core);
        group.userData.m4a1Core = core;
        core.traverse((node) => {
          if (!node.name.startsWith('Anim_')) return;
          node.userData._restPos = node.position.clone();
          node.userData._restRot = node.rotation.clone();
          node.userData._restScale = node.scale.clone();
        });

        const mixer = new THREE.AnimationMixer(core);
        group.userData.weaponMixer = mixer;
        group.userData.m4a1Actions = Object.fromEntries(
          asset.animations.map((clip) => [clip.name, mixer.clipAction(clip)])
        );

        const magazineSocket = core.getObjectByName('Socket_Magazine');
        magGroup.clear();
        magGroup.position.set(0, -0.048, 0);
        magGroup.rotation.set(0, 0, 0);
        magazineSocket.add(magGroup);
        magazineSocket.position.x += 0.05;
        const magazineInfo = m4a1Models.magazines[magazineCapacity];
        if (!magazineInfo) throw new Error(`Unsupported M4A1 magazine capacity: ${magazineCapacity}.`);
        loadM4A1Asset(magazineInfo[0]).then((magazineAsset) => {
          if (group.userData.disposed) return;
          const magazine = cloneM4A1Asset(magazineAsset, magazineInfo[1], isLite);
          const prefix = `M4M${magazineCapacity}_`;
          magGroup.add(magazine);
          group.userData.m4a1Magazine = magazine;
          group.userData.m4a1MagazineState = {
            capacity: magazineCapacity,
            follower: magazine.getObjectByName(`${prefix}Anim_MagFollower`),
            spring: magazine.getObjectByName(`${prefix}Anim_MagSpring`),
            rotorLeft: magazine.getObjectByName(`${prefix}Anim_MagRotor_L`),
            rotorRight: magazine.getObjectByName(`${prefix}Anim_MagRotor_R`),
            visibleRounds: Array.from({ length: 6 }, (_, index) =>
              magazine.getObjectByName(`${prefix}VisRound_${String(index + 1).padStart(2, '0')}`)
            )
          };
          updateM4A1Magazine(group, group.userData.lastAmmo ?? magazineCapacity);
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`M4A1 ${magazineCapacity}-round magazine failed to load:`, error);
        });

        const ammunitionId = stats.ammunitionId || mods.ammunition || 'standard';
        const ammunitionInfo = m4a1Models.ammunition[ammunitionId] || m4a1Models.ammunition.standard;
        loadM4A1Asset(ammunitionInfo[0]).then((ammunitionAsset) => {
          if (group.userData.disposed) return;
          const ammunition = cloneM4A1Asset(ammunitionAsset, ammunitionInfo[1], true);
          const casing = ammunition.getObjectByName(ammunitionInfo[2]);
          if (!casing || !ammunition.getObjectByName(ammunitionInfo[3])) {
            throw new Error(`M4A1 ammunition "${ammunitionId}" is missing its casing or projectile.`);
          }
          const casingTemplate = new THREE.Group();
          const casingClone = casing.clone(true);
          casingClone.position.sub(new THREE.Box3().setFromObject(casingClone).getCenter(new THREE.Vector3()));
          casingTemplate.add(casingClone);
          group.userData.m4a1CasingTemplate = casingTemplate;

          const feedRound = cloneM4A1Asset(ammunitionAsset, ammunitionInfo[1], true);
          feedRound.visible = false;
          core.getObjectByName('Socket_Chamber').add(feedRound);
          group.userData.m4a1FeedRound = feedRound;
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`M4A1 ammunition "${ammunitionId}" failed to load:`, error);
        });

        const mountBarrelAndMuzzle = async () => {
          let barrel = core.getObjectByName('M4A1_Barrel_00_Default');
          let muzzleSocketName = 'M4DefBrl_Socket_Muzzle';
          const barrelInfo = m4a1Models.barrels[mods.barrel];
          if (barrelInfo) {
            const barrelAsset = await loadM4A1Asset(barrelInfo[0]);
            if (group.userData.disposed) return;
            const barrelModel = cloneM4A1Asset(barrelAsset, barrelInfo[1], isLite);
            barrel.visible = false;
            core.getObjectByName('Socket_Barrel').add(barrelModel);
            barrel = barrelModel;
            muzzleSocketName = barrelInfo[2];
          }
          const barrelMuzzleSocket = barrel.getObjectByName(muzzleSocketName);
          if (!barrelMuzzleSocket) throw new Error(`M4A1 barrel is missing "${muzzleSocketName}".`);
          let flashSocket = barrelMuzzleSocket;
          const muzzleInfo = m4a1Models.muzzles[mods.muzzle];
          if (muzzleInfo) {
            const muzzleAsset = await loadM4A1Asset(muzzleInfo[0]);
            if (group.userData.disposed) return;
            const muzzleModel = cloneM4A1Asset(muzzleAsset, muzzleInfo[1], isLite);
            barrelMuzzleSocket.add(muzzleModel);
            flashSocket = muzzleModel.getObjectByName(muzzleInfo[2]);
            if (!flashSocket) throw new Error(`M4A1 muzzle device is missing "${muzzleInfo[2]}".`);
          }
          group.updateWorldMatrix(true, true);
          group.userData.m4a1ShotOrigin = flashSocket;
          group.userData.shotOrigin = flashSocket;
          group.userData.shotChamber = core.getObjectByName('Socket_Chamber');
          group.userData.muzzle.copy(group.worldToLocal(flashSocket.getWorldPosition(new THREE.Vector3())));
          group.userData.flashMesh.position.copy(group.userData.muzzle).add(new THREE.Vector3(0, 0, -0.05));
        };
        mountBarrelAndMuzzle().catch((error) => {
          if (!group.userData.disposed) console.error('M4A1 barrel or muzzle integration failed:', error);
        });

        const stockInfo = m4a1Models.stocks[mods.stock];
        if (stockInfo) {
          loadM4A1Asset(stockInfo[0]).then((stockAsset) => {
            if (group.userData.disposed) return;
            const defaultStock = core.getObjectByName('M4A1_Stock_00_Default');
            if (defaultStock) defaultStock.visible = false;
            core.getObjectByName('Socket_Stock').add(cloneM4A1Asset(stockAsset, stockInfo[1], isLite));
          }).catch((error) => {
            if (!group.userData.disposed) console.error(`M4A1 stock "${mods.stock}" failed to load:`, error);
          });
        }

        if (sightId !== 'iron') {
          const frontSight = core.getObjectByName('Anim_IronSight_Front');
          const rearSight = core.getObjectByName('Anim_IronSight_Rear');
          if (frontSight) frontSight.rotation.z = THREE.MathUtils.degToRad(-88);
          if (rearSight) rearSight.rotation.z = THREE.MathUtils.degToRad(88);
        }
        const topRail = core.getObjectByName('Socket_Rail_Top');
        if (isRedDotSight(sightId)) mountRedDotModel(topRail, group, isLite, [0, 0, 0], 0, null, sightId);
        else if (sightId !== 'iron') mountScopeModel(topRail, group, sightId, stats, isLite, [0, 0, 0]);
        else {
          const ironSight = core.getObjectByName('Socket_ADS_IronSight');
          group.updateWorldMatrix(true, true);
          group.userData.adsPosition = group.worldToLocal(ironSight.getWorldPosition(new THREE.Vector3()));
          group.userData.adsY = -group.userData.adsPosition.y;
        }
        if (otherAttachmentModels.grips[mods.grip]) {
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Bottom'), group, 'grips', mods.grip, stats, isLite, [0, 0, 0]);
        }
        if (stats.laser) mountOtherAttachment(core.getObjectByName('Socket_Rail_Left'), group, 'lasers', mods.laser, stats, isLite, [0, 0, 0]);
        if (stats.flashlight) mountOtherAttachment(core.getObjectByName('Socket_Rail_Right'), group, 'flashlights', stats.flashlightId || mods.flashlight, stats, isLite, [0, 0, 0]);
      }).catch((error) => {
        if (!group.userData.disposed) {
          group.userData.loadError = error;
          console.error('M4A1 GLB integration failed:', error);
        }
      });
      return group;
    }

    function createAk47WeaponModel(weaponId, weapon, isLite) {
      const fallback = new THREE.Group();
      const magGroup = new THREE.Group(), boltGroup = new THREE.Group();
      const muzzle = new THREE.Vector3(0, 0.035, -0.65);
      const flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), SHARED_MATS.flash);
      flashMesh.position.copy(muzzle).add(new THREE.Vector3(0, 0, -0.05));
      flashMesh.visible = false;
      fallback.add(
        box(0.075, 0.095, 0.34, SHARED_MATS.darkMetal, 0, 0.015, 0.015),
        box(0.048, 0.055, 0.22, SHARED_MATS.tan, 0, 0.015, -0.22),
        cyl(0.014, 0.014, 0.42, 12, SHARED_MATS.steel, 0, 0.035, -0.43, Math.PI / 2),
        box(0.05, 0.16, 0.07, SHARED_MATS.polymer, 0, -0.11, -0.08, -0.14),
        box(0.05, 0.12, 0.05, SHARED_MATS.tan, 0, -0.015, 0.31),
        magGroup, boltGroup, flashMesh
      );
      magGroup.add(box(0.044, 0.20, 0.072, SHARED_MATS.polymer, 0, -0.11, -0.04, -0.14));
      fallback.userData = { magGroup, boltGroup, flashMesh, muzzle };

      const group = new THREE.Group();
      group.add(fallback, magGroup, boltGroup, flashMesh);
      const stats = getWeaponStats(weaponId);
      const mods = attachmentFor(weaponId);
      const sightId = stats.sightId || 'iron';
      const magazineCapacity = Math.floor(Number(stats.mag) || Number(weapon.mag) || 30);
      group.userData = {
        weaponId,
        weaponSlot: weapon.slot,
        ak47Weapon: true,
        ak47Rpm: weapon.rpm || 600,
        sightId,
        magGroup,
        boltGroup,
        flashMesh,
        muzzle,
        adsY: isRedDotSight(sightId) ? -0.1375 : -0.2,
        flashMul: stats.flashMul || 1,
        ak47MagazineCapacity: magazineCapacity
      };
      GA.rig(group, weaponId, weapon, 'ar_ak', isLite);

      loadAk47Asset(ak47Models.core[0]).then((asset) => {
        if (group.userData.disposed) return;
        const core = cloneAk47Asset(asset, ak47Models.core[1], isLite);
        const requiredNodes = [
          'Anim_BCG', 'Anim_EjectCover', 'Anim_FiringPin', 'Anim_Hammer', 'Anim_Trigger', 'Anim_RecoilSpring',
          'Anim_MagCatch', 'Socket_Barrel', 'Socket_Stock', 'Socket_Magazine', 'Socket_Chamber', 'Socket_EjectPort',
          'Socket_Rail_Top', 'Socket_Rail_Left', 'Socket_Rail_Right', 'Socket_Rail_Bottom', 'Socket_ADS_IronSight'
        ];
        const missing = requiredNodes.find((name) => !core.getObjectByName(name));
        if (missing) throw new Error(`AK-47 core is missing "${missing}".`);
        core.rotation.y = Math.PI / 2;
        group.add(core);
        group.userData.ak47Core = core;
        core.traverse((node) => {
          if (!node.name.startsWith('Anim_')) return;
          node.userData._restPos = node.position.clone();
          node.userData._restRot = node.rotation.clone();
          node.userData._restScale = node.scale.clone();
        });
        group.userData.ak47ShotChamber = core.getObjectByName('Socket_Chamber');
        group.userData.shotChamber = group.userData.ak47ShotChamber;
        const mixer = new THREE.AnimationMixer(core);
        group.userData.weaponMixer = mixer;
        group.userData.ak47Actions = Object.fromEntries(asset.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
        fallback.visible = false;
        fallback.userData.disposed = true;
        boltGroup.clear();
        boltGroup.visible = false;

        const magazineSocket = core.getObjectByName('Socket_Magazine');
        magGroup.clear();
        magGroup.position.set(0, 0, 0);
        magGroup.rotation.set(0, 0, 0);
        magazineSocket.add(magGroup);
        const magazineInfo = ak47Models.magazines[magazineCapacity];
        if (!magazineInfo) throw new Error(`Unsupported AK-47 magazine capacity: ${magazineCapacity}.`);
        loadAk47Asset(magazineInfo[0]).then((magazineAsset) => {
          if (group.userData.disposed) return;
          const magazine = cloneAk47Asset(magazineAsset, magazineInfo[1], isLite);
          magGroup.add(magazine);
          group.userData.ak47Magazine = magazine;
          const prefix = `AKM${magazineCapacity}_`;
          const follower = magazine.getObjectByName(`${prefix}Anim_MagFollower`);
          const spring = magazine.getObjectByName(`${prefix}Anim_MagSpring`);
          const followerRange = getMagazineAnimationRange(magazineAsset.animations, follower, 'position');
          const springRange = getMagazineAnimationRange(magazineAsset.animations, spring, 'scale');
          if (magazineCapacity <= 50 && (!follower || !spring || !followerRange || !springRange)) {
            throw new Error(`AK-47 ${magazineCapacity}-round magazine is missing its follower or spring animation.`);
          }
          group.userData.ak47MagazineState = {
            capacity: magazineCapacity,
            follower,
            followerRange,
            spring,
            springRange,
            rotor: magazine.getObjectByName(`${prefix}Anim_MagRotor`),
            winder: magazine.getObjectByName(`${prefix}Anim_DrumWinder`)
          };
          updateAk47Magazine(group, group.userData.lastAmmo ?? magazineCapacity);
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`AK-47 ${magazineCapacity}-round magazine failed to load:`, error);
        });

        const ammunitionId = stats.ammunitionId || mods.ammunition || 'standard';
        const ammunitionInfo = ak47Models.ammunition[ammunitionId] || ak47Models.ammunition.standard;
        loadAk47Asset(ammunitionInfo[0]).then((ammunitionAsset) => {
          if (group.userData.disposed) return;
          const ammunition = cloneAk47Asset(ammunitionAsset, ammunitionInfo[1], true);
          const casing = ammunition.getObjectByName(ammunitionInfo[2]);
          if (!casing || !ammunition.getObjectByName(ammunitionInfo[3])) {
            throw new Error(`AK-47 ammunition "${ammunitionId}" is missing its casing or projectile.`);
          }
          const casingTemplate = new THREE.Group();
          const casingClone = casing.clone(true);
          const casingBounds = new THREE.Box3().setFromObject(casingClone);
          casingClone.position.sub(casingBounds.getCenter(new THREE.Vector3()));
          casingTemplate.add(casingClone);
          group.userData.ak47CasingTemplate = casingTemplate;

          const chamberSocket = core.getObjectByName('Socket_Chamber');
          const chamberRound = cloneAk47Asset(ammunitionAsset, ammunitionInfo[1], true);
          const feedRound = cloneAk47Asset(ammunitionAsset, ammunitionInfo[1], true);
          feedRound.visible = false;
          chamberSocket.add(chamberRound, feedRound);
          group.userData.ak47ChamberRound = chamberRound;
          group.userData.ak47ChamberProj = chamberRound.getObjectByName(ammunitionInfo[3]);
          group.userData.ak47FeedRound = feedRound;
        }).catch((error) => {
          if (!group.userData.disposed) console.error(`AK-47 ammunition "${ammunitionId}" failed to load:`, error);
        });

        const mountBarrelAndMuzzle = async () => {
          let barrel = core.getObjectByName('AK47_Barrel_00_Default');
          if (!barrel) throw new Error('AK-47 core is missing its default barrel.');
          let muzzleSocketName = 'AKDefBrl_Socket_Muzzle';
          const barrelInfo = ak47Models.barrels[mods.barrel];
          if (barrelInfo) {
            const barrelAsset = await loadAk47Asset(barrelInfo[0]);
            if (group.userData.disposed) return;
            const barrelModel = cloneAk47Asset(barrelAsset, barrelInfo[1], isLite);
            barrel.visible = false;
            core.getObjectByName('Socket_Barrel').add(barrelModel);
            barrel = barrelModel;
            muzzleSocketName = barrelInfo[2];
          }
          const muzzleSocket = barrel.getObjectByName(muzzleSocketName);
          if (!muzzleSocket) throw new Error(`AK-47 barrel is missing "${muzzleSocketName}".`);
          let flashSocket = muzzleSocket;
          const muzzleInfo = ak47Models.muzzles[mods.muzzle];
          if (muzzleInfo) {
            const muzzleAsset = await loadAk47Asset(muzzleInfo[0]);
            if (group.userData.disposed) return;
            const muzzleModel = cloneAk47Asset(muzzleAsset, muzzleInfo[1], isLite);
            muzzleSocket.add(muzzleModel);
            flashSocket = muzzleModel.getObjectByName(muzzleInfo[2]);
            if (!flashSocket) throw new Error(`AK-47 muzzle is missing "${muzzleInfo[2]}".`);
          }
          group.updateWorldMatrix(true, true);
          const worldPosition = flashSocket.getWorldPosition(new THREE.Vector3());
          group.userData.muzzle.copy(group.worldToLocal(worldPosition));
          flashMesh.position.copy(group.userData.muzzle);
          group.userData.ak47ShotOrigin = flashSocket;
          group.userData.shotOrigin = flashSocket;
        };
        mountBarrelAndMuzzle().catch((error) => {
          if (!group.userData.disposed) console.error('AK-47 barrel or muzzle integration failed:', error);
        });

        const stockInfo = ak47Models.stocks[mods.stock];
        if (stockInfo) {
          loadAk47Asset(stockInfo[0]).then((stockAsset) => {
            if (group.userData.disposed) return;
            const defaultStock = core.getObjectByName('AK47_Stock_00_Default');
            if (defaultStock) defaultStock.visible = false;
            const stockModel = cloneAk47Asset(stockAsset, stockInfo[1], isLite);
            core.getObjectByName('Socket_Stock').add(stockModel);
            group.userData.ak47Stock = stockModel;
          }).catch((error) => {
            if (!group.userData.disposed) console.error(`AK-47 stock "${mods.stock}" failed to load:`, error);
          });
        }

        const topRail = core.getObjectByName('Socket_Rail_Top');
        if (isRedDotSight(sightId)) mountRedDotModel(topRail, group, isLite, [0, 0, 0], 0, null, sightId);
        else if (sightId !== 'iron') mountScopeModel(topRail, group, sightId, stats, isLite, [0, 0, 0]);
        else {
          const ironSight = core.getObjectByName('Socket_ADS_IronSight');
          group.updateWorldMatrix(true, true);
          group.userData.adsPosition = group.worldToLocal(ironSight.getWorldPosition(new THREE.Vector3()));
          group.userData.adsY = -group.userData.adsPosition.y;
        }
        if (otherAttachmentModels.grips[mods.grip]) {
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Bottom'), group, 'grips', mods.grip, stats, isLite, [0, 0, 0]);
        }
        if (stats.laser) mountOtherAttachment(core.getObjectByName('Socket_Rail_Left'), group, 'lasers', mods.laser, stats, isLite, [0, 0, 0]);
        if (stats.flashlight) mountOtherAttachment(core.getObjectByName('Socket_Rail_Right'), group, 'flashlights', mods.flashlight, stats, isLite, [0, 0, 0]);
      }).catch((error) => {
        if (!group.userData.disposed) console.error('AK-47 GLB integration failed:', error);
      });
      return group;
    }

    function createProceduralWeaponModel(wid0,lite=false,forceGeneric=false) {
      const w=WEAPONS[wid0], wid=forceGeneric?wid0:(w.model||wid0), g=new THREE.Group();
      g.userData.weaponId=wid0;g.userData.weaponSlot=w.slot;
      if(!forceGeneric&&wid==='ar_aug')return createAugWeaponModel(wid0,w,lite);
      if(!forceGeneric&&wid==='sg_spas')return createSpasWeaponModel(wid0,w,lite);
      const dk=new THREE.MeshStandardMaterial({color:0x1a1d24,roughness:0.38,metalness:0.72}), bd=new THREE.MeshStandardMaterial({color:w.color,roughness:0.4,metalness:0.48});
      const st=new THREE.MeshStandardMaterial({color:0x94a3b8,roughness:0.22,metalness:0.88}), ln=new THREE.MeshBasicMaterial({color:0xef4444}), br=new THREE.MeshStandardMaterial({color:0xd97706,roughness:0.3,metalness:0.85});
      const mag=new THREE.Group(), bolt=new THREE.Group(); g.add(mag,bolt); g.userData.magGroup=mag; g.userData.boltGroup=bolt;
      if(w.slot===1){
        if(wid==='ar_aug'){g.add(bm(0.082,0.135,0.56,bd,0,0,0.04),bm(0.088,0.05,0.28,dk,0,0.04,0.2),cm(0.015,0.015,0.45,10,st,0,0.035,-0.44,Math.PI/2),cm(0.022,0.02,0.07,8,dk,0,0.035,-0.68,Math.PI/2),bm(0.042,0.025,0.24,dk,0,0.08,-0.05),cm(0.022,0.022,0.16,12,dk,0,0.115,-0.05,Math.PI/2),bm(0.012,0.012,0.01,ln,0,0.115,0.028),bm(0.044,0.11,0.058,dk,0,-0.095,-0.08),bm(0.036,0.09,0.045,dk,0,-0.085,-0.27));mag.add(bm(0.05,0.16,0.085,dk,0,-0.1,0.17));bolt.add(bm(0.03,0.02,0.06,st,0.045,0.03,-0.08));}
        else if(wid==='sg_spas'){g.add(bm(0.082,0.125,0.52,bd,0,0,0.05),cm(0.018,0.018,0.58,10,st,0,0.045,-0.42,Math.PI/2),bm(0.055,0.02,0.44,dk,0,0.068,-0.34),cm(0.015,0.015,0.5,10,dk,0,-0.01,-0.38,Math.PI/2),bm(0.048,0.12,0.068,dk,0,-0.09,0.22),bm(0.055,0.03,0.34,st,0,0.075,0.1));bolt.add(bm(0.064,0.06,0.22,dk,0,-0.01,-0.3));}
        else if(wid==='sr_l115'){g.add(bm(0.076,0.11,0.68,bd,0,-0.01,0.09),bm(0.068,0.09,0.28,bd,0,-0.01,0.48),bm(0.06,0.035,0.14,dk,0,0.055,0.48),cm(0.016,0.02,0.76,12,dk,0,0.04,-0.56,Math.PI/2),bm(0.052,0.046,0.09,st,0,0.04,-0.95),cm(0.026,0.022,0.34,14,dk,0,0.115,-0.08,Math.PI/2),cm(0.033,0.028,0.09,14,dk,0,0.115,-0.25,Math.PI/2),bm(0.048,0.045,0.03,st,0,0.08,-0.14),bm(0.048,0.045,0.03,st,0,0.08,0.02));mag.add(bm(0.048,0.12,0.085,dk,0,-0.1,-0.03));bolt.add(cm(0.008,0.008,0.08,8,st,0.05,0.04,0.05,0,Math.PI/2));}
        else if(wid==='smg_kriss'){g.add(bm(0.074,0.145,0.44,bd,0,-0.01,0.02),bm(0.065,0.05,0.24,dk,0,0.02,0.3),cm(0.014,0.014,0.24,10,dk,0,0.035,-0.28,Math.PI/2),bm(0.036,0.036,0.06,dk,0,-0.03,-0.23),bm(0.045,0.055,0.09,dk,0,0.095,-0.05),bm(0.02,0.02,0.01,ln,0,0.095,-0.05));mag.add(bm(0.038,0.24,0.055,dk,0,-0.13,-0.14));bolt.add(bm(0.02,0.02,0.05,st,0.042,0.03,-0.06));}
        else if(wid==='lmg_mk46'){g.add(bm(0.11,0.14,0.62,dk,0,0,0.02),cm(0.022,0.022,0.56,10,st,0,0.04,-0.5,Math.PI/2),bm(0.095,0.075,0.32,dk,0,0.02,-0.35),bm(0.05,0.1,0.24,dk,0,0.01,0.38),bm(0.04,0.045,0.08,dk,0,0.1,0.02));mag.add(bm(0.17,0.135,0.15,new THREE.MeshStandardMaterial({color:0x3f6212}),-0.04,-0.1,-0.08),bm(0.08,0.02,0.04,br,-0.04,-0.01,-0.08));bolt.add(bm(0.03,0.025,0.07,st,0.06,0.04,0));}
        else {
          const sniper=['kar98','m200','barrett','m24'].includes(wid), bodyLength=sniper?0.48:0.34;
          g.add(
            bm(0.078,0.12,bodyLength,bd,0,0,0.02),
            bm(0.052,0.075,sniper?0.3:0.2,bd,0,-0.005,sniper?0.34:0.27),
            cm(0.015,0.015,sniper?0.58:0.36,10,st,0,0.035,sniper?-0.43:-0.31,Math.PI/2),
            bm(0.048,0.12,0.065,dk,0,-0.09,0.12),
            bm(0.048,0.11,0.055,bd,0,-0.005,sniper?0.55:0.43)
          );
          mag.add(bm(0.045,sniper?0.13:0.18,0.07,dk,0,-0.105,0.02));
          bolt.add(bm(0.025,0.025,0.07,st,0.05,0.035,-0.04));
        }
      } else if(w.slot===2){
        const sm=wid==='p_deagle'?st:bd; g.add(bm(0.044,0.038,0.24,dk,0,0,-0.05),bm(0.04,0.115,0.066,dk,0,-0.06,0.04)); bolt.add(bm(0.046,0.048,0.27,sm,0,0.038,-0.05),bm(0.012,0.012,0.012,ln,0,0.065,0.06)); mag.add(bm(0.032,0.11,0.05,st,0,-0.065,0.04));
      } else if(w.slot===3){
        g.add(bm(0.032,0.038,0.15,dk,0,-0.03,0.05),bm(0.052,0.018,0.022,st,0,-0.01,-0.03));
        if(wid==='m_kukri'){const b=bm(0.01,0.075,0.3,st,0,0.02,-0.16);b.rotation.x=-0.22;g.add(b);} else if(wid==='m_fang') g.add(bm(0.01,0.055,0.33,br,0,0,-0.18)); else g.add(bm(0.01,0.045,0.27,st,0,0,-0.15));
      } else if(w.slot===4){
        g.add(new THREE.Mesh(new THREE.SphereGeometry(0.075,14,14),bd),bm(0.035,0.045,0.035,st,0,0.075,0),bm(0.018,0.08,0.025,dk,0.035,0.04,0));
        const pin=new THREE.Group(),ring=new THREE.Mesh(new THREE.TorusGeometry(0.025,0.004,6,12),st);
        ring.rotation.x=Math.PI/2;pin.add(ring,bm(0.008,0.055,0.008,st,0.025,0.07,0.02));pin.position.set(-0.035,0.11,0.015);g.add(pin);g.userData.grenadePin=pin;
      }
      const mzv=(()=>{const bb=new THREE.Box3().setFromObject(g),by={ar_aug:.035,sg_spas:.045,sr_l115:.04,smg_kriss:.035,lmg_mk46:.04}[wid];return new THREE.Vector3(0,by??(w.slot===2?.038:.03),isFinite(bb.min.z)&&bb.min.z<0?bb.min.z:-.3);})();
      const muzzleType=attachmentFor(wid0).muzzle,muzzleExtension=muzzleType==='suppressor'?0.24:muzzleType==='compensator'?0.07:muzzleType==='flashHider'?0.05:0;
      if(muzzleExtension){g.add(cm(muzzleType==='suppressor'?.028:.024,muzzleType==='suppressor'?.028:.024,muzzleExtension,12,dk,0,mzv.y,mzv.z-muzzleExtension/2,Math.PI/2));mzv.z-=muzzleExtension;}
      const fm=new THREE.Mesh(new THREE.OctahedronGeometry(0.09,0),new THREE.MeshBasicMaterial({color:0xfef08a,transparent:true,opacity:0.9}));
      fm.position.set(mzv.x,mzv.y,mzv.z-0.06); fm.visible=false; g.userData.muzzle=mzv; g.add(fm); g.userData.flashMesh=fm;
      g.children.forEach(c=>{if(c!==mag&&c!==bolt&&c.position.y>0.07)c.userData.hideADS=true;});
      const attachmentStats=ATTACHMENT_SUPPORT[wid0]?getWeaponStats(wid0):null,sight=attachmentStats?.sightId||'iron';
      if(isRedDotSight(sight)){
        const fallback=new THREE.Group();
        const glass=new THREE.MeshBasicMaterial({color:0x9fd8ff,transparent:true,opacity:0.07,side:THREE.DoubleSide,depthWrite:false});
        const lens=new THREE.Mesh(new THREE.PlaneGeometry(0.046,0.05),glass);lens.position.set(0,0.1375,0.02);lens.renderOrder=5;
        const dotM=new THREE.MeshBasicMaterial({color:0xff2a2a,depthTest:false,transparent:true});
        const dot=cm(0.0035,0.0035,0.002,10,dotM,0,0.1375,0.02,Math.PI/2);dot.renderOrder=10;
        const fr=[bm(0.05,0.012,0.07,dk,0,0.1,0.02),bm(0.004,0.055,0.01,dk,-0.026,0.1375,0.02),bm(0.004,0.055,0.01,dk,0.026,0.1375,0.02),bm(0.054,0.004,0.02,dk,0,0.166,0.014)];fallback.add(...fr,lens,dot);g.add(fallback);
        mountRedDotModel(g,g,lite,[0,0.1,0.02],Math.PI/2,fallback,sight);
      } else if(sight!=='iron'){
        const fallback = new THREE.Group();
        fallback.add(cm(0.055,0.055,0.24,16,dk,0,0.035,0,Math.PI/2),cm(0.046,0.046,0.035,16,st,0,0.035,-0.095,Math.PI/2),cm(0.046,0.046,0.035,16,st,0,0.035,0.155,Math.PI/2));
        fallback.add(bm(0.075,0.018,0.12,dk,0,-0.02,0));
        g.add(fallback);
        mountScopeModel(g, g, sight, attachmentStats, lite, [0, 0.12, 0.03], Math.PI / 2, fallback);
      }
      const attachmentMods=attachmentFor(wid0);
      if(attachmentStats?.grip&&otherAttachmentModels.grips[attachmentMods.grip]){
        const gripMount=new THREE.Group();gripMount.position.set(0,-0.085,-0.18);g.add(gripMount);
        mountOtherAttachment(gripMount,g,'grips',attachmentMods.grip,attachmentStats,lite,[0,0,0]);
      }
      if(attachmentStats?.flashlight){
        const flashlight=attachmentStats.flashlight,color=flashlight.color||0xfff1c2;
        if(!flashlightGlowMaterials.has(color))flashlightGlowMaterials.set(color,new THREE.MeshBasicMaterial({color}));
        const glow=new THREE.Mesh(flashlightGlowGeo,flashlightGlowMaterials.get(color));
        glow.position.set(0.085,-0.055,-0.29);
        const fallback=new THREE.Group();
        fallback.add(bm(0.055,0.055,0.13,dk,0.085,-0.055,-0.24),glow);
        g.add(fallback);
        mountOtherAttachment(g,g,'flashlights',attachmentMods.flashlight,attachmentStats,lite,[0.085,-0.055,-0.24],Math.PI/2,fallback);
      }
      if(attachmentStats?.laser){
        const laser=attachmentStats.laser,beam=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,0,0),new THREE.Vector3(0,0,-14)]),new THREE.LineBasicMaterial({color:laser.color,transparent:true,opacity:0.62}));
        const fallback=new THREE.Group();
        beam.position.set(-0.07,-0.055,mzv.z-0.1);
        fallback.add(bm(0.025,0.025,0.045,new THREE.MeshBasicMaterial({color:laser.color}),-0.07,-0.055,mzv.z-0.04),beam);
        g.add(fallback);
        mountOtherAttachment(g,g,'lasers',attachmentMods.laser,attachmentStats,lite,[-0.07,-0.055,mzv.z-0.04],Math.PI/2,fallback);
      }
      GA.rig(g,wid0,w,wid,lite);
      g.userData.adsY=isRedDotSight(sight)?-0.1375:-0.2;g.userData.flashMul=attachmentStats?.flashMul||1;
      const cap=ATTACHMENT_SUPPORT[wid0]?.mags;
      const magazine=Number(attachmentFor(wid0).mag);
      if(cap&&cap.includes(magazine)&&mag.children.length)mag.scale.y=Math.max(0.72,Math.min(1.45,magazine/(wid0==='vector_dual'?w.mag/2:w.mag)));
      return g;
    }

    const integratedWeaponModels = {
      revolver: {
        folder: 'Magnum-Revolver', body: 'Rev-Body.glb', root: 'Rev_Core_Root',
        muzzle: 'Rev_DefBrl_Socket_Muzzle', rig: 'p_deagle', defaultMag: 6,
        fire: ['Anim_Cylinder', 'Anim_Hammer', 'Anim_Trigger'],
        reload: ['Anim_CylinderLatch', 'Anim_Crane', 'Anim_EjectorRod'],
        magazines: {
          6: ['Rev-MAG-06.glb', 'Rev_Mag_006rd'],
          8: ['Rev-MAG-08.glb', 'Rev_Mag_008rd']
        }
      },
      mp40: {
        folder: 'MP40', body: 'MP40-Body.glb', root: 'MP40_Core_Root',
        muzzle: 'MP40_DefBrl_Socket_Muzzle', rig: 'smg_kriss', defaultMag: 32,
        fire: ['Anim_BoltCarrier', 'Anim_RecoilSpring', 'Anim_Trigger'],
        reload: ['Anim_MagRelease'],
        magazines: {
          32: ['MP40-MAG-32.glb', 'MP40_Mag_032rd'],
          40: ['MP40-MAG-40.glb', 'MP40_Mag_040rd'],
          64: ['MP40-MAG-64-Twin.glb', 'MP40_Mag_064rd']
        }
      },
      kar98: {
        folder: 'Kar98k', body: 'Kar98-Body.glb', root: 'Kar98_Core_Root',
        muzzle: 'Kar98_DefBrl_Socket_Muzzle', rig: 'sr_l115', defaultMag: 5,
        fire: ['Anim_FiringPin', 'Anim_Trigger'],
        bolt: ['Anim_BoltGroup'], reload: [],
        magazines: {
          5: ['Kar98-MAG-05.glb', 'Kar98_Mag_005rd'],
          10: ['Kar98-MAG-10.glb', 'Kar98_Mag_010rd'],
          15: ['Kar98-MAG-15.glb', 'Kar98_Mag_015rd']
        }
      },
      m200: {
        folder: 'M200', body: 'M200-Body.glb', root: 'M200_Core_Root',
        muzzle: 'M200_DefBrl_Socket_Muzzle', rig: 'sr_l115', defaultMag: 7,
        fire: ['Anim_FiringPin', 'Anim_Trigger'],
        bolt: ['Anim_BoltGroup'], reload: [],
        magazines: {
          7: ['M200-MAG-07.glb', 'M200_Mag_007rd'],
          10: ['M200-MAG-10.glb', 'M200_Mag_010rd'],
          14: ['M200-MAG-14.glb', 'M200_Mag_014rd']
        }
      },
      barrett: {
        folder: 'BarrettM82', body: 'M82-Body.glb', root: 'M82_Core_Root',
        muzzle: 'M82_DefBrl_Socket_Muzzle', rig: 'sr_l115', defaultMag: 10,
        fire: ['Anim_BoltCarrier', 'Anim_RecoilSprings', 'Anim_Barrel', 'Anim_Trigger'],
        reload: [],
        magazines: {
          10: ['M82-MAG-10.glb', 'M82_Mag_010rd'],
          12: ['M82-MAG-12.glb', 'M82_Mag_012rd'],
          15: ['M82-MAG-15.glb', 'M82_Mag_015rd']
        }
      },
      scar_h: {
        folder: 'SCARH', body: 'SCAR-Body.glb', root: 'SCAR_Core_Root',
        muzzle: 'SCAR_DefBrl_Socket_Muzzle', rig: 'ar_aug', defaultMag: 20,
        fire: ['Anim_BoltCarrier', 'Anim_Trigger'],
        reload: ['Anim_MagRelease'],
        magazines: {
          20: ['SCAR-MAG-20.glb', 'SCAR_Mag_020rd'],
          25: ['SCAR-MAG-25.glb', 'SCAR_Mag_025rd'],
          30: ['SCAR-MAG-30.glb', 'SCAR_Mag_030rd'],
          50: ['SCAR-MAG-50-Drum.glb', 'SCAR_Mag_050rd']
        }
      },
      famas: {
        folder: 'FAMAS', body: 'FAMAS-Body.glb', root: 'FAMAS_Core_Root',
        muzzle: 'FAMAS_DefBrl_Socket_Muzzle', rig: 'ar_aug', defaultMag: 25,
        fire: ['Anim_BoltCarrier', 'Anim_Trigger'],
        reload: ['Anim_MagRelease'],
        magazines: {
          25: ['FAMAS-MAG-25.glb', 'FAMAS_Mag_025rd'],
          30: ['FAMAS-MAG-30.glb', 'FAMAS_Mag_030rd'],
          40: ['FAMAS-MAG-40.glb', 'FAMAS_Mag_040rd'],
          60: ['FAMAS-MAG-60.glb', 'FAMAS_Mag_060rd'],
          100: ['FAMAS-MAG-100-Drum.glb', 'FAMAS_Mag_100rd']
        }
      },
      p90: {
        folder: 'P90', body: 'P90-Body.glb', root: 'P90_Core_Root',
        muzzle: 'P90_DefBrl_Socket_Muzzle', rig: 'smg_kriss', defaultMag: 50,
        fire: ['Anim_BoltCarrier', 'Anim_FiringPin', 'Anim_Hammer', 'Anim_RecoilSpring_L', 'Anim_RecoilSpring_R', 'Anim_Trigger'],
        reload: ['Anim_MagRelease'],
        magazines: {
          25: ['P90-MAG-25.glb', 'P90_Mag_025rd'],
          30: ['P90-MAG-30.glb', 'P90_Mag_030rd'],
          35: ['P90-MAG-35.glb', 'P90_Mag_035rd'],
          40: ['P90-MAG-40.glb', 'P90_Mag_040rd'],
          50: ['P90-MAG-50.glb', 'P90_Mag_050rd'],
          60: ['P90-MAG-60.glb', 'P90_Mag_060rd'],
          90: ['P90-MAG-90.glb', 'P90_Mag_090rd'],
          100: ['P90-MAG-100-Drum.glb', 'P90_Mag_100rd']
        }
      },
      m24: {
        folder: 'M24', body: 'M24-Body.glb', root: 'M24_Core_Root',
        muzzle: 'M24_DefBrl_Socket_Muzzle', rig: 'sr_l115', defaultMag: 5,
        fire: ['Anim_FiringPinAction.001', 'Anim_TriggerAction.001'],
        bolt: ['Anim_BoltGroupAction', 'Anim_BoltHandleAction', 'Anim_Extractor'],
        reload: ['Anim_MagRelease'],
        magazines: {
          5: ['M24-MAG-5.glb', 'M24_Mag_05rd'],
          8: ['M24-MAG-8.glb', 'M24_Mag_08rd'],
          10: ['M24-MAG-10.glb', 'M24_Mag_10rd'],
          12: ['M24-MAG-12.glb', 'M24_Mag_12rd'],
          20: ['M24-MAG-20.glb', 'M24_Mag_20rd']
        }
      }
    };
    function createIntegratedPartMap(prefix, folder, barrels, options = {}) {
      const stocks = options.stocks === false ? {} : {
        tactical: [`${prefix}-Stock-Tactical.glb`, `${prefix}_Stock_01_Tactical`],
        heavy: [`${prefix}-Stock-Heavy.glb`, `${prefix}_Stock_02_Heavy`],
        lightweight: [`${prefix}-Stock-Light.glb`, `${prefix}_Stock_03_Light`],
        precision: [options.precisionStockFile || `${prefix}-Stock-Precision.glb`, `${prefix}_Stock_04_Precision`]
      };
      return {
        folder,
        defaultBarrel: `${prefix}_Barrel_00_Default`,
        defaultStock: options.stocks === false ? null : `${prefix}_Stock_00_Default`,
        barrels: Object.fromEntries(Object.entries(barrels).map(([id, [file, variant, socket]]) =>
          [id, [file, `${prefix}_Barrel_${variant}`, `${prefix}_${socket}_Socket_Muzzle`]]
        )),
        muzzles: {
          suppressor: [`${prefix}-Muzzle-Suppressor.glb`, `${prefix}_Muzzle_01_Suppressor`],
          compensator: [options.compensatorFile || `${prefix}-Muzzle-Compensator.glb`, `${prefix}_Muzzle_02_Compensator`],
          flashHider: [`${prefix}-Muzzle-FlashHider.glb`, `${prefix}_Muzzle_03_FlashHider`]
        },
        stocks,
        triggers: {
          match: [`${prefix}-Trigger-Precision.glb`, `${prefix}_Trigger_01_Precision`],
          rapid: [`${prefix}-Trigger-Rapid.glb`, `${prefix}_Trigger_02_Rapid`]
        }
      };
    }
    const integratedWeaponParts = {
      revolver: createIntegratedPartMap('Rev', 'Magnum-Revolver', {
        damage: ['Rev-Barrel-Ported.glb', '02_Precision', 'PrecBrl']
      }, { stocks: false }),
      mp40: createIntegratedPartMap('MP40', 'MP40', {
        range: ['MP40-Barrel-Long.glb', '01_Long', 'LongBrl'],
        damage: ['MP40-Barrel-IntegralSD.glb', '02_Precision', 'PrecBrl']
      }),
      kar98: createIntegratedPartMap('Kar98', 'Kar98k', {
        range: ['Kar98-Barrel-Long.glb', '01_Long', 'LongBrl'],
        damage: ['Kar98-Barrel-PlusP.glb', '02_PlusP', 'PlusPBrl'],
        precision: ['Kar98-Barrel-Precision.glb', '03_Precision', 'PrecBrl']
      }),
      m200: createIntegratedPartMap('M200', 'M200', {
        range: ['M200-Barrel-Long.glb', '01_Long', 'LongBrl'],
        damage: ['M200-Barrel-PlusP.glb', '02_PlusP', 'PlusPBrl'],
        precision: ['M200-Barrel-Precision.glb', '03_Precision', 'PrecBrl']
      }),
      barrett: createIntegratedPartMap('M82', 'BarrettM82', {
        range: ['M82-Barrel-Long.glb', '01_Long', 'LongBrl'],
        damage: ['M82-Barrel-PlusP.glb', '02_PlusP', 'PlusPBrl'],
        precision: ['M82-Barrel-CQB20.glb', '03_Precision', 'PrecBrl']
      }, { compensatorFile: 'M82-Muzzle-ArrowheadBrake.glb' }),
      scar_h: createIntegratedPartMap('SCAR', 'SCARH', {
        range: ['SCAR-Barrel-Long-20.glb', '01_Long', 'LongBrl'],
        damage: ['SCAR-Barrel-HeavyMatch.glb', '02_PlusP', 'PlusPBrl'],
        precision: ['SCAR-Barrel-CQC-13.glb', '03_Precision', 'PrecBrl']
      }, { compensatorFile: 'SCAR-Muzzle-PWSBrake.glb', precisionStockFile: 'SCAR-Stock-Mk20SSR.glb' }),
      famas: createIntegratedPartMap('FAMAS', 'FAMAS', {
        range: ['FAMAS-Barrel-Long.glb', '01_Long', 'LongBrl'],
        damage: ['FAMAS-Barrel-PlusP.glb', '02_PlusP', 'PlusPBrl'],
        precision: ['FAMAS-Barrel-CQC.glb', '03_Precision', 'PrecBrl']
      }),
      p90: createIntegratedPartMap('P90', 'P90', {
        range: ['P90-Barrel-Long.glb', '01_Long', 'LongBrl'],
        damage: ['P90-Barrel-PlusP.glb', '02_PlusP', 'PlusPBrl']
      }),
      m24: createIntegratedPartMap('M24', 'M24', {
        range: ['M24-Barrel-Long.glb', '01_Long', 'LongBrl'],
        damage: ['M24-Barrel-PlusP.glb', '02_PlusP', 'PlusPBrl'],
        precision: ['M24-Barrel-Precision.glb', '03_Precision', 'PrecBrl']
      })
    };
    const integratedAssetPromises = new Map();
    function updateIntegratedMagazine(group, ammoCount) {
      const state = group?.userData?.integratedMagazineState;
      if (!state) return;
      const ammo = Math.max(0, Math.min(state.capacity, Math.floor(Number(ammoCount) || 0)));
      state.rounds.forEach((round, index) => { round.visible = index < ammo; });
    }
    function loadIntegratedWeaponAsset(folder, file) {
      const key = `${folder}/${file}`;
      if (!integratedAssetPromises.has(key)) {
        const url = new URL(`./GLB/${key}`, import.meta.url);
        const promise = new GLTFLoader().loadAsync(url.href)
          .then((asset) => validateAugAsset(asset, `Weapon asset ${key}`))
          .catch((error) => {
            integratedAssetPromises.delete(key);
            throw error;
          });
        integratedAssetPromises.set(key, promise);
      }
      return integratedAssetPromises.get(key);
    }
    function cloneIntegratedWeaponAsset(asset, rootName, label, isLite) {
      const source = asset.scene.getObjectByName(rootName);
      if (!source) throw new Error(`${label} is missing model root "${rootName}".`);
      const model = source.clone(true);
      model.position.set(0, 0, 0);
      model.rotation.set(0, 0, 0);
      model.traverse((node) => {
        if (!node.isMesh) return;
        node.userData.sharedAssetResource = true;
        node.castShadow = !isLite;
        node.receiveShadow = true;
      });
      return model;
    }
    function createIntegratedWeaponModel(weaponId, weapon, isLite) {
      const spec = integratedWeaponModels[weaponId];
      const parts = integratedWeaponParts[weaponId];
      const fallback = createProceduralWeaponModel(weaponId, true, true);
      const magGroup = fallback.userData.magGroup;
      const boltGroup = fallback.userData.boltGroup;
      const flashMesh = fallback.userData.flashMesh;
      fallback.remove(magGroup, boltGroup, flashMesh);

      const group = new THREE.Group();
      group.add(fallback, magGroup, boltGroup, flashMesh);
      const stats = getWeaponStats(weaponId);
      const mods = attachmentFor(weaponId);
      const capacity = Math.floor(Number(stats.mag) || Number(weapon.mag) || spec.defaultMag);
      group.userData = {
        weaponId,
        weaponSlot: weapon.slot,
        integratedWeapon: true,
        integratedRpm: weapon.rpm || 600,
        integratedManualBolt: !!spec.bolt?.length,
        integratedFireAnimations: spec.fire,
        integratedBoltAnimations: spec.bolt || [],
        integratedReloadAnimations: spec.reload || [],
        magGroup,
        boltGroup,
        flashMesh,
        muzzle: new THREE.Vector3(0, 0.035, -0.65),
        adsY: isRedDotSight(stats.sightId) ? -0.1375 : -0.2,
        flashMul: stats.flashMul || 1
      };
      GA.rig(group, weaponId, weapon, spec.rig, isLite);

      let core = null;
      loadIntegratedWeaponAsset(spec.folder, spec.body).then(async (asset) => {
        if (group.userData.disposed) return;
        core = cloneIntegratedWeaponAsset(asset, spec.root, weaponId, isLite);
        core.rotation.y = Math.PI / 2;
        core.visible = false;
        group.add(core);
        group.userData.integratedCore = core;

        const support = ATTACHMENT_SUPPORT[weaponId];
        const barrelInfo = support.barrels.includes(mods.barrel) ? parts.barrels[mods.barrel] : null;
        const muzzleInfo = support.muzzles?.includes(mods.muzzle) ? parts.muzzles[mods.muzzle] : null;
        const stockInfo = support.stocks?.includes(mods.stock) ? parts.stocks[mods.stock] : null;
        const triggerInfo = support.triggers?.includes(mods.trigger) ? parts.triggers[mods.trigger] : null;
        const magazineInfo = spec.magazines?.[capacity];
        if (!magazineInfo) throw new Error(`${weaponId} has no magazine model for ${capacity} rounds.`);
        const loadPart = (info) => info ? loadIntegratedWeaponAsset(parts.folder, info[0]) : Promise.resolve(null);
        const [barrelAsset, muzzleAsset, stockAsset, triggerAsset, magazineAsset] = await Promise.all([
          loadPart(barrelInfo), loadPart(muzzleInfo), loadPart(stockInfo), loadPart(triggerInfo),
          loadIntegratedWeaponAsset(spec.folder, magazineInfo[0])
        ]);
        if (group.userData.disposed) return;

        const barrelSocket = core.getObjectByName('Socket_Barrel');
        const defaultBarrel = core.getObjectByName(parts.defaultBarrel);
        if (!barrelSocket || !defaultBarrel) throw new Error(`${weaponId} model is missing its barrel socket or default barrel.`);
        let muzzleSocket;
        if (barrelInfo) {
          defaultBarrel.visible = false;
          const barrel = cloneIntegratedWeaponAsset(barrelAsset, barrelInfo[1], `${weaponId} barrel`, isLite);
          barrelSocket.add(barrel);
          muzzleSocket = barrel.getObjectByName(barrelInfo[2]);
          if (!muzzleSocket) throw new Error(`${weaponId} barrel is missing muzzle socket "${barrelInfo[2]}".`);
        } else {
          muzzleSocket = core.getObjectByName(spec.muzzle);
        }
        if (!muzzleSocket) throw new Error(`${weaponId} model is missing muzzle socket.`);
        if (muzzleInfo) {
          const muzzle = cloneIntegratedWeaponAsset(muzzleAsset, muzzleInfo[1], `${weaponId} muzzle`, isLite);
          muzzleSocket.add(muzzle);
        }

        if (stockInfo) {
          const stockSocket = core.getObjectByName('Socket_Stock');
          const defaultStock = parts.defaultStock && core.getObjectByName(parts.defaultStock);
          if (!stockSocket || !defaultStock) throw new Error(`${weaponId} model is missing its stock socket or default stock.`);
          defaultStock.visible = false;
          stockSocket.add(cloneIntegratedWeaponAsset(stockAsset, stockInfo[1], `${weaponId} stock`, isLite));
        }
        if (triggerInfo) {
          const triggerSocket = core.getObjectByName('Socket_TriggerGroup');
          if (!triggerSocket) throw new Error(`${weaponId} model is missing Socket_TriggerGroup.`);
          triggerSocket.add(cloneIntegratedWeaponAsset(triggerAsset, triggerInfo[1], `${weaponId} trigger`, isLite));
        }

        const magazineSocket = core.getObjectByName('Socket_Magazine');
        if (!magazineSocket) throw new Error(`${weaponId} model is missing Socket_Magazine.`);
        const magazine = cloneIntegratedWeaponAsset(magazineAsset, magazineInfo[1], `${weaponId} magazine`, isLite);
        if (magGroup.parent) magGroup.parent.remove(magGroup);
        magGroup.clear();
        magGroup.position.set(0, 0, 0);
        magGroup.rotation.set(0, 0, 0);
        magGroup.scale.set(1, 1, 1);
        magGroup.add(magazine);
        magazineSocket.add(magGroup);
        group.userData.integratedMagazine = magazine;
        const rounds = [];
        magazine.traverse((node) => {
          const match = node.name?.match(/VisRound_(\d+)$/);
          if (match) rounds.push({ node, index: Number(match[1]) });
        });
        rounds.sort((a, b) => a.index - b.index);
        group.userData.integratedMagazineState = {
          capacity,
          rounds: rounds.map((round) => round.node)
        };
        updateIntegratedMagazine(group, group.userData.lastAmmo ?? capacity);

        const mixer = new THREE.AnimationMixer(core);
        group.userData.weaponMixer = mixer;
        const clips = new Map(asset.animations.map((clip) => [clip.name, clip]));
        const requiredClips = [...spec.fire, ...(spec.bolt || []), ...(spec.reload || [])];
        const missingClip = requiredClips.find((name) => !clips.has(name));
        if (missingClip) throw new Error(`${weaponId} model is missing animation "${missingClip}".`);
        group.userData.integratedActions = Object.fromEntries(
          requiredClips.map((name) => [name, mixer.clipAction(clips.get(name))])
        );

        const sightId = support.sights.includes(mods.sight) ? mods.sight : 'iron';
        const topRail = core.getObjectByName('Socket_Rail_Top');
        if (isRedDotSight(sightId)) mountRedDotModel(topRail, group, isLite, [0, 0, 0], 0, null, sightId);
        else if (sightId !== 'iron') mountScopeModel(topRail, group, sightId, stats, isLite, [0, 0, 0]);
        else {
          const ironSight = core.getObjectByName('Socket_ADS_IronSight');
          if (ironSight) {
            group.updateWorldMatrix(true, true);
            group.userData.adsPosition = group.worldToLocal(ironSight.getWorldPosition(new THREE.Vector3()));
            group.userData.adsY = -group.userData.adsPosition.y;
          }
        }
        if (support.grips?.includes(mods.grip) && otherAttachmentModels.grips[mods.grip]) {
          mountOtherAttachment(core.getObjectByName('Socket_Rail_Bottom'), group, 'grips', mods.grip, stats, isLite, [0, 0, 0]);
        }
        if (stats.laser) mountOtherAttachment(core.getObjectByName('Socket_Rail_Left'), group, 'lasers', mods.laserId || mods.laser, stats, isLite, [0, 0, 0]);
        if (stats.flashlight) mountOtherAttachment(core.getObjectByName('Socket_Rail_Right'), group, 'flashlights', stats.flashlightId || mods.flashlight, stats, isLite, [0, 0, 0]);

        group.userData.shotOrigin = muzzleSocket;
        group.userData.shotChamber = core.getObjectByName('Socket_Chamber');
        core.updateWorldMatrix(true, true);
        group.updateWorldMatrix(true, false);
        muzzleSocket.getWorldPosition(group.userData.muzzle);
        group.worldToLocal(group.userData.muzzle);
        flashMesh.position.copy(group.userData.muzzle).add(new THREE.Vector3(0, 0, -0.06));
        boltGroup.clear();
        boltGroup.visible = false;
        core.visible = true;
        fallback.visible = false;
        fallback.userData.disposed = true;
      }).catch((error) => {
        if (!group.userData.disposed) {
          group.userData.loadError = error;
          if (core) core.visible = false;
          console.error(`${weaponId} GLB integration failed:`, error);
        }
      });
      return group;
    }

    function createWeaponModel(wid0, lite = false) {
      const weapon = WEAPONS[wid0];
      if (integratedWeaponModels[wid0]) return createIntegratedWeaponModel(wid0, weapon, lite);
      if (wid0 === 'p_deagle') return createDeagleWeaponModel(wid0, weapon, lite);
      if (wid0 === 'p_glock' || wid0 === 'dual_glock' || weapon?.model === 'p_glock') return createGlockWeaponModel(wid0, weapon, lite);
      if (wid0 === 'p_usp' || weapon?.model === 'p_usp') return createUspWeaponModel(wid0, weapon, lite);
      if (wid0 === 'sr_l115') return createL115WeaponModel(wid0, weapon, lite);
      if (wid0 === 'thompson' || weapon?.model === 'smg_thm') return createThompsonWeaponModel(wid0, weapon, lite);
      if (wid0 === 'smg_kriss' || wid0 === 'vector' || wid0 === 'vector_dual') return createVectorWeaponModel(wid0, weapon, lite);
      if (wid0 === 'lmg_mk46') return createMk48WeaponModel(wid0, weapon, lite);
      if (wid0 === 'ak47' || weapon?.model === 'ar_ak') return createAk47WeaponModel(wid0, weapon, lite);
      if (wid0 === 'm4a1') return createM4A1WeaponModel(wid0, weapon, lite);
      return createProceduralWeaponModel(wid0, lite);
    }

  return { GA, createWeaponModel, createAk47BulletVisual, updateWeaponAnimations:GA.updateWeaponAnimations, triggerWeaponAnimation:GA.triggerWeaponAnimation };
}
