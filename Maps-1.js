import * as THREE from 'three';

export const MAP_ID = 'maps_1';
export const MAP_NAME = 'Maps-1: Abandoned Metropolis (128 Chunks Destructible)';
export const MAP_HALF = 256; // 16 x 8 = 128 Chunks (512m x 512m: -256 .. +256)

// ---------------- Procedural PBR Textures ----------------
function makeTex(size, drawFn, rx = 1, ry = 1, srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  drawFn(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createMapMaterials() {
  const asphaltBump = makeTex(512, (ctx, s) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 6500; i++) {
      const g = 88 + Math.floor(Math.random() * 84);
      ctx.fillStyle = `rgb(${g},${g},${g})`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    ctx.strokeStyle = '#181818';
    ctx.lineWidth = 2.5;
    for (let k = 0; k < 10; k++) {
      ctx.beginPath();
      let x = Math.random() * s, y = Math.random() * s;
      ctx.moveTo(x, y);
      for (let g = 0; g < 6; g++) {
        x += (Math.random() - 0.5) * 90;
        y += (Math.random() - 0.5) * 90;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }, 6, 12, false);

  const asphaltTex = makeTex(512, (ctx, s) => {
    ctx.fillStyle = '#3e454d';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 7500; i++) {
      const v = 45 + Math.floor(Math.random() * 36);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = 'rgba(54,70,40,0.22)';
      ctx.beginPath();
      ctx.arc(Math.random() * s, Math.random() * s, 12 + Math.random() * 28, 0, Math.PI * 2);
      ctx.fill();
    }
  }, 6, 12);

  const mkBrick = (col, rx = 3, ry = 2) => new THREE.MeshStandardMaterial({
    map: makeTex(256, (ctx, s) => {
      ctx.fillStyle = '#71717a';
      ctx.fillRect(0, 0, s, s);
      const bh = s / 8, bw = s / 4;
      for (let r = 0; r < 8; r++) {
        for (let c = -1; c <= 4; c++) {
          ctx.fillStyle = col;
          ctx.globalAlpha = 0.74 + Math.random() * 0.26;
          ctx.fillRect(c * bw + (r % 2) * (bw / 2) + 2, r * bh + 2, bw - 4, bh - 4);
        }
      }
      ctx.globalAlpha = 1;
      for (let i = 0; i < 18; i++) {
        ctx.fillStyle = 'rgba(20,26,18,0.25)';
        ctx.fillRect(Math.random() * s, Math.random() * s, 12 + Math.random() * 20, 28 + Math.random() * 55);
      }
    }, rx, ry),
    bumpMap: makeTex(256, (ctx, s) => {
      ctx.fillStyle = '#404040';
      ctx.fillRect(0, 0, s, s);
      const bh = s / 8, bw = s / 4;
      for (let r = 0; r < 8; r++) {
        for (let c = -1; c <= 4; c++) {
          ctx.fillStyle = '#d4d4d4';
          ctx.fillRect(c * bw + (r % 2) * (bw / 2) + 2, r * bh + 2, bw - 4, bh - 4);
        }
      }
    }, rx, ry, false),
    bumpScale: 0.045,
    roughness: 0.88
  });

  const mkConc = (hex, rx = 2, ry = 2) => new THREE.MeshStandardMaterial({
    map: makeTex(256, (ctx, s) => {
      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 2400; i++) {
        ctx.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.05)';
        ctx.fillRect(Math.random() * s, Math.random() * s, 3, 3);
      }
      const g = ctx.createLinearGradient(0, s * 0.55, 0, s);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(18,24,16,0.46)');
      ctx.fillStyle = g;
      ctx.fillRect(0, s * 0.55, s, s * 0.45);
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, s, s / 2);
      ctx.strokeRect(0, s / 2, s, s / 2);
    }, rx, ry),
    roughness: 0.9
  });

  const mkMetal = (hex) => new THREE.MeshStandardMaterial({
    map: makeTex(128, (ctx, s) => {
      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x += 16) {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(x, 0, 6, s);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(x + 6, 0, 3, s);
      }
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = 'rgba(120,53,15,0.38)';
        ctx.beginPath();
        ctx.arc(Math.random() * s, Math.random() * s, 6 + Math.random() * 14, 0, Math.PI * 2);
        ctx.fill();
      }
    }, 2, 1),
    roughness: 0.55,
    metalness: 0.45
  });

  return {
    terrainChunkMat: new THREE.MeshStandardMaterial({
      map: asphaltTex,
      bumpMap: asphaltBump,
      bumpScale: 0.06,
      roughness: 0.9,
      vertexColors: true
    }),
    roadMat: new THREE.MeshStandardMaterial({ map: asphaltTex, bumpMap: asphaltBump, bumpScale: 0.07, roughness: 0.85 }),
    puddleMat: new THREE.MeshStandardMaterial({ color: 0x202830, roughness: 0.08, metalness: 0.55, transparent: true, opacity: 0.78 }),
    sidewalkMat: mkConc('#6f767e', 10, 10),
    terraceMat: mkConc('#5b6169', 6, 6),
    concDarkMat: mkConc('#424850', 2, 2),
    concLightMat: mkConc('#7d848d', 2, 2),
    concWarmMat: mkConc('#706960', 2, 2),
    brickRedMat: mkBrick('#7a3b32'),
    brickBrownMat: mkBrick('#6d5542'),
    brickGreyMat: mkBrick('#5a626b'),
    woodFloorMat: new THREE.MeshStandardMaterial({
      map: makeTex(256, (ctx, s) => {
        ctx.fillStyle = '#5c432d';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 32) {
          ctx.fillStyle = `rgba(0,0,0,${0.08 + Math.random() * 0.14})`;
          ctx.fillRect(0, y, s, 30);
          ctx.fillStyle = '#2d1e12';
          ctx.fillRect(0, y + 30, s, 2);
        }
      }, 4, 4),
      roughness: 0.82
    }),
    tileFloorMat: new THREE.MeshStandardMaterial({
      map: makeTex(256, (ctx, s) => {
        ctx.fillStyle = '#7b848f';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < 4; y++) {
          for (let x = 0; x < 4; x++) {
            ctx.fillStyle = (x + y) % 2 === 0 ? '#94a3b8' : '#64748b';
            ctx.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
          }
        }
      }, 4, 4),
      roughness: 0.65
    }),
    plankMat: new THREE.MeshStandardMaterial({ color: 0x6b4c30, roughness: 0.88 }),
    glassMat: new THREE.MeshPhysicalMaterial({ color: 0x9ec5d6, transparent: true, opacity: 0.32, roughness: 0.08, metalness: 0.2 }),
    contRedMat: mkMetal('#8c2824'),
    contBlueMat: mkMetal('#234678'),
    contGreenMat: mkMetal('#265436'),
    rustMat: mkMetal('#5c3a24'),
    steelMat: new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.5, metalness: 0.72 }),
    foliageMat: new THREE.MeshStandardMaterial({ color: 0x3b522a, roughness: 0.92 }),
    barkMat: new THREE.MeshStandardMaterial({ color: 0x3f3226, roughness: 0.95 }),
    sandbagMat: new THREE.MeshStandardMaterial({ color: 0x8a795d, roughness: 0.95 }),
    heliMat: new THREE.MeshStandardMaterial({ color: 0x364135, roughness: 0.65, metalness: 0.38 }),
    tankMat: new THREE.MeshStandardMaterial({ color: 0x454a3c, roughness: 0.72, metalness: 0.42 }),
    busMat: mkMetal('#a16207'),
    tireMat: new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.95 }),
    rubbleMats: [0x57534e, 0x78716c, 0x3f3f46, 0x6b5b4b].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.98 }))
  };
}

// ---------------- Main Map Builder (128 Solid Chunks + Destruction System) ----------------
export function buildMap1(scene, ctx = {}) {
  const colliders = ctx.colliders || [];
  const navNodes = ctx.navNodes || [];
  const flickeringLights = ctx.flickeringLights || [];
  const mapLights = ctx.mapLights || [];
  const stairRamps = ctx.stairRamps || [];
  const windowOpenings = ctx.windowOpenings || [];
  const spawnPoints = ctx.spawnPoints || { red: [], blue: [] };
  const supplyPoints = ctx.supplyPoints || [];
  const tankSpawnPoints = [];

  colliders.length = 0;
  navNodes.length = 0;
  flickeringLights.length = 0;
  mapLights.length = 0;
  stairRamps.length = 0;
  windowOpenings.length = 0;
  spawnPoints.red = [];
  spawnPoints.blue = [];
  supplyPoints.length = 0;

  const mats = createMapMaterials();
  let pointLightCount = 0;

  // ---- Destruction Tracking Registries ----
  const terrainChunks = [];   // 128 solid chunks (16 x 8)
  const craters = [];         // { x, z, r, depth }
  const destructibles = [];   // { group, center, hp, maxHp, boxes, ruinedMesh, type }
  const structures = [];
  const breakableTrees = [];  // { upper, pos, hp, broken }
  const fallingTrees = [];    // { mesh, axis, angle, speed }
  const localDebris = [];
  const debrisGeo = new THREE.DodecahedronGeometry(0.24, 0);
  let fxLoopRunning = false;
  let activeStructure = null;

  // ---- Geometry & Navigation Helpers ----
  function addNav(x, y, z, high = false) {
    const i = navNodes.length;
    navNodes.push({ pos: new THREE.Vector3(x, y, z), neighbors: [], isHigh: high });
    if (activeStructure) activeStructure.navNodes.push(i);
    return i;
  }

  function linkNav(a, b) {
    if (a < 0 || b < 0 || a === b) return;
    if (!navNodes[a].neighbors.includes(b)) navNodes[a].neighbors.push(b);
    if (!navNodes[b].neighbors.includes(a)) navNodes[b].neighbors.push(a);
  }

  // Note: staticPart = true -> mergeStaticMeshes จะรวมเข้าด้วยกัน / false -> เก็บแยกเพื่อทำลายได้!
  function addBox(x, y, z, w, h, d, mat, col = true, cs = true, parent = scene, staticPart = true, boxList = null) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z);
    m.castShadow = cs;
    m.receiveShadow = true;
    if (staticPart) m.userData.st = 1;
    if (activeStructure) m.userData.structureId = activeStructure.id;
    parent.add(m);
    if (col) {
      const box = { minX: x - w / 2, maxX: x + w / 2, minY: y, maxY: y + h, minZ: z - d / 2, maxZ: z + d / 2 };
      colliders.push(box);
      if (boxList) boxList.push(box);
      if (activeStructure) activeStructure.boxes.push(box);
    }
    return m;
  }

  function addRubblePieces(parent, x, y, z, width, depth, count, height = 2, impulseOrigin = null, impulse = 0, floorY = 0) {
    for (let i = 0; i < count && localDebris.length < 160; i++) {
      const angle = Math.random() * Math.PI * 2;
      const distance = Math.sqrt(Math.random());
      const sx = 1.4 + Math.random() * 2.1, sy = 1.5 + Math.random() * 2.2, sz = 1.4 + Math.random() * 2.1;
      const piece = new THREE.Mesh(debrisGeo, mats.rubbleMats[i % mats.rubbleMats.length]);
      piece.scale.set(sx, sy, sz);
      piece.position.set(x + Math.cos(angle) * distance * width * 0.5, y + Math.random() * height + sy * 0.24, z + Math.sin(angle) * distance * depth * 0.5);
      piece.rotation.set((Math.random() - 0.5) * 0.45, angle, (Math.random() - 0.5) * 0.45);
      piece.castShadow = true;
      piece.receiveShadow = true;
      parent.add(piece);
      const mass = Math.max(1, sx * sy * sz);
      const away = impulseOrigin ? piece.position.clone().sub(impulseOrigin) : new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      if (away.lengthSq() < 0.001) away.set(Math.cos(angle), 0, Math.sin(angle));
      away.normalize();
      const launch = Math.min(5, impulse / mass);
      localDebris.push({
        mesh: piece,
        vel: away.multiplyScalar(0.6 + Math.random() * 1.2 + launch).add(new THREE.Vector3(0, 0.7 + launch * 0.25, 0)),
        angular: new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3),
        support: sy * 0.24,
        floorY,
        bounce: Math.max(0.08, 0.34 - Math.log10(mass) * 0.06),
        life: height > 3 ? 16 : 8
      });
    }
    startFxLoop();
  }

  function addStairs(x, ys, zs, w, th, len, ax, dir, mat, parent = scene, staticPart = true) {
    const ramp = { x, z: zs, axis: ax, dir, width: w, length: len, baseY: ys, height: th };
    if (activeStructure) {
      ramp.structureId = activeStructure.id;
      activeStructure.stairRamps.push(ramp);
    }
    stairRamps.push(ramp);
    const st = Math.max(6, Math.ceil(th / 0.25));
    const sh = th / st, sd = len / st;
    for (let i = 0; i < st; i++) {
      const h = (i + 1) * sh, off = dir * (i + 0.5) * sd, ci = colliders.length;
      if (ax === 'z') addBox(x, ys, zs + off, w, h, sd + 0.05, mat, true, false, parent, staticPart);
      else addBox(x + off, ys, zs, sd + 0.05, h, w, mat, true, false, parent, staticPart);
      if (colliders[ci]) colliders[ci].stairRamp = ramp;
    }
    return ramp;
  }

  function addSlopeRamp(x, ys, zs, w, th, len, ax, dir, mat) {
    const ramp = { x, z: zs, axis: ax, dir, width: w, length: len, baseY: ys, height: th };
    stairRamps.push(ramp);
    const hyp = Math.hypot(len, th), ang = Math.atan2(th, len), thick = 0.36;
    const visual = new THREE.Mesh(new THREE.BoxGeometry(ax === 'x' ? hyp : w, thick, ax === 'z' ? hyp : w), mat);
    const cx = ax === 'x' ? x + dir * (len / 2) : x, cz = ax === 'z' ? zs + dir * (len / 2) : zs;
    visual.position.set(cx, ys + th / 2 - (thick / 2) * Math.cos(ang), cz);
    if (ax === 'z') visual.rotation.x = -dir * ang; else visual.rotation.z = dir * ang;
    visual.receiveShadow = true;
    visual.userData.st = 1;
    scene.add(visual);

    const st = Math.max(8, Math.ceil(th / 0.28)), sh = th / st, sd = len / st;
    for (let i = 0; i < st; i++) {
      const h = (i + 1) * sh, off = dir * (i + 0.5) * sd;
      const rx = ax === 'x' ? x + off : x, rz = ax === 'z' ? zs + off : zs;
      const rw = ax === 'z' ? w : sd + 0.06, rd = ax === 'z' ? sd + 0.06 : w;
      colliders.push({ minX: rx - rw / 2, maxX: rx + rw / 2, minY: ys, maxY: ys + h, minZ: rz - rd / 2, maxZ: rz + rd / 2, stairRamp: ramp });
    }
    return ramp;
  }

  // สร้างผนังแบบทำลายแยกชิ้น (คืนกลุ่ม Mesh + Collider Boxes + Ruined Variant)
  function addDestructibleWall(cx, y, cz, len, h, th, dir, tp, mat, gl = false, hp = 380) {
    const grp = new THREE.Group();
    scene.add(grp);
    const boxes = [];

    if (tp === 'solid') {
      if (dir === 'x') addBox(cx, y, cz, len, h, th, mat, true, true, grp, false, boxes);
      else addBox(cx, y, cz, th, h, len, mat, true, true, grp, false, boxes);
    } else if (tp === 'door') {
      const dw = 3.4, dh = 2.95, sd = (len - dw) / 2;
      if (dir === 'x') {
        if (sd > 0.1) { addBox(cx - dw / 2 - sd / 2, y, cz, sd, h, th, mat, true, true, grp, false, boxes); addBox(cx + dw / 2 + sd / 2, y, cz, sd, h, th, mat, true, true, grp, false, boxes); }
        if (h > dh) addBox(cx, y + dh, cz, dw, h - dh, th, mat, true, true, grp, false, boxes);
      } else {
        if (sd > 0.1) { addBox(cx, y, cz - dw / 2 - sd / 2, th, h, sd, mat, true, true, grp, false, boxes); addBox(cx, y, cz + dw / 2 + sd / 2, th, h, sd, mat, true, true, grp, false, boxes); }
        if (h > dh) addBox(cx, y + dh, cz, th, h - dh, dw, mat, true, true, grp, false, boxes);
      }
    } else if (tp === 'broken') {
      const seg = Math.max(1.8, len * 0.28);
      if (dir === 'x') {
        addBox(cx - len / 2 + seg / 2, y, cz, seg, h * 0.88, th, mat, true, true, grp, false, boxes);
        addBox(cx + len / 2 - seg / 2, y, cz, seg, h * 0.65, th, mat, true, true, grp, false, boxes);
        addBox(cx, y, cz, len - seg * 2, 0.85, th, mat, true, true, grp, false, boxes);
      } else {
        addBox(cx, y, cz - len / 2 + seg / 2, th, h * 0.88, seg, mat, true, true, grp, false, boxes);
        addBox(cx, y, cz + len / 2 - seg / 2, th, h * 0.65, seg, mat, true, true, grp, false, boxes);
        addBox(cx, y, cz, th, 0.85, len - seg * 2, mat, true, true, grp, false, boxes);
      }
    } else {
      const sh = 1.02, wh = 1.55, top = h - sh - wh;
      const ops = tp === 'double_window' ? [-len * 0.25, len * 0.25] : [0];
      const ww = Math.min(3.4, len * (tp === 'double_window' ? 0.26 : 0.48));
      for (const ox of ops) windowOpenings.push({ dir, plane: dir === 'x' ? cz : cx, center: (dir === 'x' ? cx : cz) + ox, width: ww, thickness: th, sillY: y + sh, topY: y + sh + wh, structureId: activeStructure?.id });
      if (dir === 'x') {
        addBox(cx, y, cz, len, sh, th, mat, true, true, grp, false, boxes);
        if (top > 0.1) addBox(cx, y + sh + wh, cz, len, top, th, mat, true, true, grp, false, boxes);
      } else {
        addBox(cx, y, cz, th, sh, len, mat, true, true, grp, false, boxes);
        if (top > 0.1) addBox(cx, y + sh + wh, cz, th, top, len, mat, true, true, grp, false, boxes);
      }
      const pts = [-len / 2];
      for (const ox of ops) pts.push(ox - ww / 2, ox + ww / 2);
      pts.push(len / 2);
      for (let i = 0; i < pts.length; i += 2) {
        const sg = pts[i + 1] - pts[i], mid = (pts[i] + pts[i + 1]) / 2;
        if (sg > 0.1) {
          if (dir === 'x') addBox(cx + mid, y + sh, cz, sg, wh, th, mat, true, true, grp, false, boxes);
          else addBox(cx, y + sh, cz + mid, th, wh, sg, mat, true, true, grp, false, boxes);
        }
      }
      if (gl) {
        for (const ox of ops) {
          if (dir === 'x') addBox(cx + ox - ww * 0.28, y + sh, cz, ww * 0.42, wh * 0.55, 0.04, mats.glassMat, false, false, grp, false);
          else addBox(cx, y + sh, cz + ox - ww * 0.28, 0.04, wh * 0.55, ww * 0.42, mats.glassMat, false, false, grp, false);
        }
      }
    }

    // สร้างซากผนังพัง (_Ruined) เก็บซ่อนไว้สลับเมื่อผนังโดนระเบิดทำลาย!
    const ruinedGrp = new THREE.Group();
    ruinedGrp.visible = false;
    scene.add(ruinedGrp);
    for (let k = -1; k <= 1; k++) {
      const rx = dir === 'x' ? cx + k * len * 0.28 : cx;
      const rz = dir === 'z' ? cz + k * len * 0.28 : cz;
      addBox(rx, y, rz, dir === 'x' ? len * 0.22 : th * 1.4, 0.45 + Math.abs(k) * 0.25, dir === 'z' ? len * 0.22 : th * 1.4, mat, false, false, ruinedGrp, false);
    }
    if (activeStructure) {
      grp.userData.structureId = activeStructure.id;
      ruinedGrp.userData.structureId = activeStructure.id;
    }
    destructibles.push({
      group: grp,
      ruinedMesh: ruinedGrp,
      center: new THREE.Vector3(cx, y + h * 0.5, cz),
      hp: hp * 5, maxHp: hp * 5,
      boxes,
      destroyed: false,
      structure: activeStructure,
      type: 'wall',
      rubbleSpec: { x: cx, y, z: cz, width: dir === 'x' ? len * 0.78 : Math.max(1.6, th * 2), depth: dir === 'z' ? len * 0.78 : Math.max(1.6, th * 2), count: 8 }
    });
  }

  function addInteriorLight(x, y, z, color = 0xffd2a1, intensity = 1.6, dist = 24) {
    if (pointLightCount >= 4) return;
    pointLightCount++;
    const pl = new THREE.PointLight(color, intensity, dist);
    pl.position.set(x, y, z);
    scene.add(pl);
    mapLights.push(pl);
    if (activeStructure) activeStructure.lights.push(pl);
    if (Math.random() < 0.45) flickeringLights.push({ light: pl, base: intensity, phase: Math.random() * 12 });
  }

  function buildBuilding({ cx, cz, baseY = 0, width, depth, floors, floorH = 3.9, extMat, intFloorMat, doorsOn1F, upperWin, rooftopAccess = true, streetNodeIdx = -1, stairSide = 'e', floorOverrides = null }) {
    const previousStructure = activeStructure;
    const structure = {
      id: `m1-building-${structures.length}`,
      center: new THREE.Vector3(cx, baseY + floors * floorH * 0.5, cz),
      baseY,
      width,
      depth,
      height: floors * floorH + (rooftopAccess ? 1.2 : 0),
      hp: 3200 + floors * 450,
      boxes: [],
      navNodes: [],
      stairRamps: [],
      lights: [],
      destroyed: false
    };
    structures.push(structure);
    activeStructure = structure;
    const T = 0.45, sw = 3.0, sl = Math.min(6.2, depth - T * 2 - 5.2);
    const sx = stairSide === 'w' ? cx - width / 2 + T + sw / 2 + 0.2 : cx + width / 2 - T - sw / 2 - 0.2;
    const ww = width - T * 2 - sw - 0.5;
    const wx = stairSide === 'w' ? cx + width / 2 - T - ww / 2 : cx - width / 2 + T + ww / 2;

    addBox(cx, baseY, cz, width, 0.18, depth, intFloorMat, true, false);
    let prevN = -1;
    const floorRoomNodes = [];

    for (let f = 0; f < floors; f++) {
      const y0 = baseY + f * floorH;
      const wc = { ...(f === 0 ? doorsOn1F : upperWin), ...(floorOverrides?.[f] || {}) };
      addDestructibleWall(cx, y0, cz - depth / 2 + T / 2, width, floorH, T, 'x', wc.n, extMat, f > 0, 380);
      addDestructibleWall(cx, y0, cz + depth / 2 - T / 2, width, floorH, T, 'x', wc.s, extMat, f > 0, 380);
      addDestructibleWall(cx - width / 2 + T / 2, y0, cz, depth - T * 2, floorH, T, 'z', wc.w, extMat, f > 0, 380);
      addDestructibleWall(cx + width / 2 - T / 2, y0, cz, depth - T * 2, floorH, T, 'z', wc.e, extMat, f > 0, 380);
      if (depth >= 16) addDestructibleWall(wx + (stairSide === 'w' ? 0.4 : -0.4), y0, cz, ww - 1.4, floorH, 0.35, 'x', 'door', mats.concLightMat, false, 300);

      const rN = addNav(wx, y0 + 0.2, cz - depth * 0.25, f > 0), rS = addNav(wx, y0 + 0.2, cz + depth * 0.25, f > 0);
      linkNav(rN, rS);
      floorRoomNodes.push({ rN, rS, y: y0 + 0.2 });

      if (f === 0) {
        if (wc.n === 'door') { const d = addNav(cx, baseY + 0.2, cz - depth / 2 - 3); linkNav(d, rN); if (streetNodeIdx >= 0) linkNav(streetNodeIdx, d); }
        if (wc.s === 'door') { const d = addNav(cx, baseY + 0.2, cz + depth / 2 + 3); linkNav(d, rS); if (streetNodeIdx >= 0) linkNav(streetNodeIdx, d); }
        if (wc.w === 'door' && stairSide !== 'w') { const d = addNav(cx - width / 2 - 3, baseY + 0.2, cz); linkNav(d, rS); linkNav(d, rN); if (streetNodeIdx >= 0) linkNav(streetNodeIdx, d); }
        if (wc.e === 'door' && stairSide !== 'e') { const d = addNav(cx + width / 2 + 3, baseY + 0.2, cz); linkNav(d, rS); linkNav(d, rN); if (streetNodeIdx >= 0) linkNav(streetNodeIdx, d); }
      }
      if (prevN >= 0) linkNav(prevN, rN);

      const up = (f < floors - 1) || rooftopAccess, sy = y0 + floorH - 0.3;
      if (up) {
        addBox(wx, sy, cz, ww, 0.3, depth - T * 2, intFloorMat);
        const zs = cz + depth / 2 - T - 2.6, zt = zs - sl, ni = cz - depth / 2 + T, nd = zt - ni;
        if (nd > 0.2) addBox(sx, sy, ni + nd / 2, sw + 0.5, 0.3, nd, intFloorMat);
        const lw = sw / 2, laneA = sx - lw / 2, laneB = sx + lw / 2;
        let sb, st;
        if (f % 2 === 0) {
          addStairs(laneA, y0 + 0.18, zs, lw, floorH - 0.18, sl, 'z', -1, mats.concDarkMat);
          sb = addNav(laneA, y0 + 0.2, zs + 1.1, f > 0); st = addNav(laneA, y0 + floorH + 0.05, zt - 1.1, true); linkNav(rS, sb);
        } else {
          addStairs(laneB, y0 + 0.18, zt, lw, floorH - 0.18, sl, 'z', 1, mats.concDarkMat);
          addBox(sx, sy, zs + 1.3, sw + 0.5, 0.3, 2.6, intFloorMat);
          sb = addNav(laneB, y0 + 0.2, zt - 1.1, true); st = addNav(laneB, y0 + floorH + 0.05, zs + 1.3, true); linkNav(rN, sb);
        }
        linkNav(sb, st); prevN = st;
      } else {
        addBox(cx, sy, cz, width + 0.6, 0.35, depth + 0.6, mats.concDarkMat);
      }

      if (f === 0 || (f === floors - 1 && Math.random() < 0.7)) addInteriorLight(wx, y0 + floorH - 0.7, cz, f === 0 ? 0xffd2a1 : 0xa5f3fc, 1.5, 22);
      addBox(wx + (stairSide === 'w' ? ww * 0.3 : -ww * 0.3), y0 + 0.18, cz - depth * 0.22, 1.6, 0.9, 1.1, mats.plankMat);
    }

    if (rooftopAccess) {
      const ry = baseY + floors * floorH;
      addDestructibleWall(cx, ry, cz - depth / 2 + 0.3, width, 1.15, 0.4, 'x', 'solid', mats.concDarkMat, false, 320);
      addDestructibleWall(cx, ry, cz + depth / 2 - 0.3, width, 1.15, 0.4, 'x', 'solid', mats.concDarkMat, false, 320);
      addDestructibleWall(cx - width / 2 + 0.3, ry, cz, depth - 0.8, 1.15, 0.4, 'z', 'solid', mats.concDarkMat, false, 320);
      addDestructibleWall(cx + width / 2 - 0.3, ry, cz, depth - 0.8, 1.15, 0.4, 'z', 'solid', mats.concDarkMat, false, 320);
      addBox(cx - width * 0.2, ry, cz - depth * 0.2, 2.8, 1.7, 2.4, mats.rustMat);
      const roofNode = addNav(wx, ry + 0.1, cz, true);
      if (prevN >= 0) linkNav(prevN, roofNode);
    }
    activeStructure = previousStructure;
    return { floorRoomNodes };
  }

  function buildRuinedBuilding({ cx, cz, baseY = 0, width, depth, floors = 3, floorH = 3.8, extMat, intFloorMat, streetNodeIdx = -1 }) {
    const T = 0.48, sw = 3.0, sl = Math.min(5.8, depth - T * 2 - 5.0);
    const sx = cx + width / 2 - T - sw / 2 - 0.2, ww = width - T * 2 - sw - 0.5, wx = cx - width / 2 + T + ww / 2;
    addBox(cx, baseY, cz, width, 0.18, depth, intFloorMat, true, false);
    let prevN = -1;
    for (let f = 0; f < floors; f++) {
      const y0 = baseY + f * floorH, topR = f === floors - 1;
      addDestructibleWall(cx, y0, cz - depth / 2 + T / 2, width, floorH, T, 'x', f === 0 ? 'door' : 'broken', extMat, false, 320);
      addDestructibleWall(cx, y0, cz + depth / 2 - T / 2, width, floorH, T, 'x', f === 0 ? 'door' : (topR ? 'broken' : 'double_window'), extMat, false, 320);
      addDestructibleWall(cx - width / 2 + T / 2, y0, cz, depth - T * 2, floorH, T, 'z', f === 0 ? 'broken' : 'window', extMat, false, 320);
      addDestructibleWall(cx + width / 2 - T / 2, y0, cz, depth - T * 2, floorH, T, 'z', topR ? 'broken' : 'solid', extMat, false, 320);
      addBox(wx - ww * 0.28, y0 + 0.18, cz, 0.55, floorH - 0.3, 0.55, mats.concDarkMat);

      const rN = addNav(wx, y0 + 0.2, cz - depth * 0.24, f > 0), rS = addNav(wx, y0 + 0.2, cz + depth * 0.24, f > 0);
      linkNav(rN, rS);
      if (f === 0) {
        const dN = addNav(cx, baseY + 0.2, cz - depth / 2 - 3), dS = addNav(cx, baseY + 0.2, cz + depth / 2 + 3);
        linkNav(dN, rN); linkNav(dS, rS);
        if (streetNodeIdx >= 0) { linkNav(streetNodeIdx, dN); linkNav(streetNodeIdx, dS); }
      }
      if (prevN >= 0) linkNav(prevN, rN);
      if (f < floors - 1) {
        const sy = y0 + floorH - 0.3;
        addBox(wx, sy, cz - depth * 0.2, ww, 0.3, depth * 0.48, intFloorMat);
        addBox(wx - ww * 0.22, sy, cz + depth * 0.24, ww * 0.54, 0.3, depth * 0.42, intFloorMat);
        const zs = cz + depth / 2 - T - 2.4, zt = zs - sl, ni = cz - depth / 2 + T;
        if (zt - ni > 0.2) addBox(sx, sy, ni + (zt - ni) / 2, sw + 0.5, 0.3, zt - ni, intFloorMat);
        const lw = sw / 2, laneA = sx - lw / 2;
        addStairs(laneA, y0 + 0.18, zs, lw, floorH - 0.18, sl, 'z', -1, mats.concDarkMat);
        const sb = addNav(laneA, y0 + 0.2, zs + 1.0, f > 0), st = addNav(laneA, y0 + floorH + 0.05, zt - 1.0, true);
        linkNav(rS, sb); linkNav(sb, st); prevN = st;
      }
    }
  }

  function buildWatchtower(cx, baseY, cz, height = 8.4, linkNode = -1) {
    const w = 5.4, hw = w / 2, p = 0.42;
    for (const sx of [-hw + p / 2, hw - p / 2]) for (const sz of [-hw + p / 2, hw - p / 2]) addBox(cx + sx, baseY, cz + sz, p, height, p, mats.steelMat);
    const midY = baseY + height / 2;
    addStairs(cx - 1.0, baseY, cz - 2.2, 1.8, height / 2, 4.4, 'z', 1, mats.plankMat);
    addBox(cx, midY - 0.25, cz + 2.2, w - 0.8, 0.25, 1.4, mats.plankMat);
    addStairs(cx + 1.0, midY, cz + 1.8, 1.8, height / 2, 4.0, 'z', -1, mats.plankMat);
    addBox(cx - 1.0, baseY + height - 0.28, cz, 2.6, 0.28, w - 0.6, mats.concDarkMat);
    addBox(cx + 1.1, baseY + height - 0.28, cz - 1.9, 1.8, 0.28, 1.6, mats.concDarkMat);
    addDestructibleWall(cx, baseY + height, cz - hw + 0.22, w, 1.05, 0.35, 'x', 'solid', mats.sandbagMat, false, 240);
    addDestructibleWall(cx, baseY + height, cz + hw - 0.22, w, 1.05, 0.35, 'x', 'solid', mats.sandbagMat, false, 240);
    addDestructibleWall(cx - hw + 0.22, baseY + height, cz, w - 0.7, 1.05, 0.35, 'z', 'solid', mats.sandbagMat, false, 240);
    addDestructibleWall(cx + hw - 0.22, baseY + height, cz, w - 0.7, 1.05, 0.35, 'z', 'solid', mats.sandbagMat, false, 240);
    addBox(cx, baseY + height + 2.7, cz, w + 0.4, 0.22, w + 0.4, mats.rustMat);
    const nBot = addNav(cx - 1.0, baseY + 0.2, cz - 3.3, false), nMid = addNav(cx, midY + 0.1, cz + 2.2, true), nTop = addNav(cx - 1.0, baseY + height + 0.1, cz, true);
    linkNav(nBot, nMid); linkNav(nMid, nTop); if (linkNode >= 0) linkNav(linkNode, nBot);
  }

  function buildDestructibleProp(x, y, z, w, h, d, mat, hp = 350, type = 'container') {
    const grp = new THREE.Group();
    scene.add(grp);
    const boxes = [];
    addBox(x, y, z, w, h, d, mat, true, true, grp, false, boxes);
    const ruined = new THREE.Group();
    ruined.visible = false;
    scene.add(ruined);
    addBox(x, y, z, w * 0.9, 0.35, d * 0.85, mats.rustMat, false, false, ruined, false);
    const durability = ['sandbag', 'barrier', 'rail'].includes(type) ? hp * 5 : hp;
    destructibles.push({ group: grp, ruinedMesh: ruined, center: new THREE.Vector3(x, y + h * 0.5, z), hp: durability, maxHp: durability, boxes, destroyed: false, type, rubbleSpec: { x, y, z, width: w * 0.82, depth: d * 0.82, count: 9 } });
  }

  function createVehicleRuin(x, y, z, width, depth) {
    const ruined = new THREE.Group();
    ruined.visible = false;
    scene.add(ruined);
    addBox(x, y, z, width * 0.82, 0.34, depth * 0.82, mats.rustMat, false, false, ruined, false);
    return ruined;
  }

  function buildVehicle(x, z, ry, mat, truck = false, baseY = 0) {
    const g = new THREE.Group(); g.position.set(x, baseY, z); g.rotation.y = ry; scene.add(g);
    const len = truck ? 7.4 : 4.6, wid = truck ? 2.5 : 2.0;
    const ap = (px, py, pz, pw, ph, pd, m) => { const k = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), m); k.position.set(px, py, pz); k.castShadow = true; k.receiveShadow = true; g.add(k); };
    ap(0, 0.65, 0, wid, 0.75, len, mat);
    if (truck) { ap(0, 1.55, -len * 0.25, wid - 0.1, 1.1, 2.2, mat); ap(0, 1.45, len * 0.18, wid, 0.9, 4.3, mats.rustMat); }
    else { ap(0, 1.32, 0.2, wid - 0.2, 0.65, 2.2, mat); ap(0, 1.32, 0.2, wid - 0.15, 0.52, 1.9, mats.glassMat); }
    for (const wx of [-wid / 2, wid / 2]) for (const wz of [-len * 0.32, len * 0.32]) ap(wx, 0.38, wz, 0.3, 0.75, 0.75, mats.tireMat);
    const h = Math.abs(Math.sin(ry)) > 0.5 ? [len / 2, wid / 2] : [wid / 2, len / 2];
    const box = { minX: x - h[0], maxX: x + h[0], minY: baseY, maxY: baseY + (truck ? 2.1 : 1.65), minZ: z - h[1], maxZ: z + h[1] };
    colliders.push(box);
    destructibles.push({ group: g, ruinedMesh: createVehicleRuin(x, baseY, z, h[0] * 2, h[1] * 2), center: new THREE.Vector3(x, baseY + 1.0, z), hp: 320, maxHp: 320, boxes: [box], destroyed: false, type: 'vehicle', rubbleSpec: { x, y: baseY, z, width: h[0] * 1.7, depth: h[1] * 1.7, count: 12 } });
  }

  function buildBus(x, z, ry, baseY = 0) {
    const g = new THREE.Group(); g.position.set(x, baseY, z); g.rotation.y = ry; scene.add(g);
    const len = 10.6, wid = 2.65;
    const ap = (px, py, pz, pw, ph, pd, m) => { const k = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), m); k.position.set(px, py, pz); k.castShadow = true; k.receiveShadow = true; g.add(k); };
    ap(0, 0.8, 0, wid, 1.0, len, mats.busMat); ap(0, 2.45, 0, wid - 0.12, 0.35, len - 0.2, mats.rustMat);
    for (let pz = -4.2; pz <= 4.2; pz += 2.1) { ap(-wid / 2 + 0.1, 1.8, pz, 0.2, 1.0, 0.3, mats.busMat); ap(wid / 2 - 0.1, 1.8, pz, 0.2, 1.0, 0.3, mats.busMat); }
    for (const wx of [-wid / 2, wid / 2]) for (const wz of [-3.4, 3.4]) ap(wx, 0.45, wz, 0.35, 0.9, 0.9, mats.tireMat);
    const h = Math.abs(Math.sin(ry)) > 0.5 ? [len / 2, wid / 2] : [wid / 2, len / 2];
    const box = { minX: x - h[0], maxX: x + h[0], minY: baseY, maxY: baseY + 2.65, minZ: z - h[1], maxZ: z + h[1] };
    colliders.push(box);
    destructibles.push({ group: g, ruinedMesh: createVehicleRuin(x, baseY, z, h[0] * 2, h[1] * 2), center: new THREE.Vector3(x, baseY + 1.3, z), hp: 420, maxHp: 420, boxes: [box], destroyed: false, type: 'vehicle', rubbleSpec: { x, y: baseY, z, width: h[0] * 1.7, depth: h[1] * 1.7, count: 12 } });
  }

  function buildTankWreck(x, z, ry, baseY = 0) {
    const g = new THREE.Group(); g.position.set(x, baseY, z); g.rotation.y = ry; scene.add(g);
    const ap = (px, py, pz, pw, ph, pd, m, rx = 0) => { const k = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), m); k.position.set(px, py, pz); k.rotation.x = rx; k.castShadow = true; k.receiveShadow = true; g.add(k); };
    ap(0, 0.72, 0, 3.6, 1.1, 6.4, mats.tankMat); ap(-1.7, 0.55, 0, 0.65, 0.9, 6.6, mats.tireMat); ap(1.7, 0.55, 0, 0.65, 0.9, 6.6, mats.tireMat);
    ap(0, 1.62, -0.3, 2.3, 0.8, 2.8, mats.rustMat); ap(0, 1.68, -3.4, 0.28, 0.28, 4.2, mats.steelMat, 0.08);
    const h = Math.abs(Math.sin(ry)) > 0.5 ? [3.3, 2.0] : [2.0, 3.3];
    colliders.push({ minX: x - h[0], maxX: x + h[0], minY: baseY, maxY: baseY + 2.05, minZ: z - h[1], maxZ: z + h[1] });
  }

  function buildHeliWreck(x, z, baseY = 0) {
    const g = new THREE.Group(); g.position.set(x, baseY, z); g.rotation.set(0.08, 0.55, -0.14); scene.add(g);
    const ap = (px, py, pz, pw, ph, pd, m) => { const k = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), m); k.position.set(px, py, pz); k.castShadow = true; k.receiveShadow = true; g.add(k); };
    ap(0, 1.05, 0, 2.5, 1.9, 6.6, mats.heliMat); ap(0, 1.35, -3.8, 1.9, 1.3, 1.8, mats.glassMat);
    ap(0, 1.3, 5.4, 0.65, 0.75, 5.2, mats.rustMat); ap(0, 2.1, 7.6, 0.3, 1.5, 1.1, mats.heliMat);
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.08, 0.38), mats.steelMat); b1.position.set(0, 2.2, 0); b1.rotation.set(0, 0.4, -0.15);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.08, 9.2), mats.steelMat); b2.position.set(0, 2.25, 0); b2.rotation.x = 0.14;
    g.add(b1, b2);
    colliders.push({ minX: x - 3.6, maxX: x + 3.6, minY: baseY, maxY: baseY + 2.1, minZ: z - 4.2, maxZ: z + 4.2 });
  }

  // ---------------- Sky, Environment, Sun & 128 SOLID GROUND CHUNKS (16x8) ----------------
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { topColor: { value: new THREE.Color(0x364a60) }, midColor: { value: new THREE.Color(0x83929f) }, horizonColor: { value: new THREE.Color(0xd7ae83) }, sunDir: { value: new THREE.Vector3(0.55, 0.36, 0.4).normalize() } },
    vertexShader: `varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.0);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `uniform vec3 topColor,midColor,horizonColor,sunDir;varying vec3 vW;void main(){vec3 d=normalize(vW);float h=clamp(d.y,0.0,1.0);vec3 c=mix(horizonColor,midColor,smoothstep(0.0,0.25,h));c=mix(c,topColor,smoothstep(0.25,0.85,h));float sd=max(dot(d,sunDir),0.0);c+=vec3(1.0,0.78,0.5)*pow(sd,24.0)*0.55+vec3(1.0,0.92,0.8)*smoothstep(0.996,0.9995,sd)*1.4;gl_FragColor=vec4(c,1.0);}`
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(680, 24, 16), skyMat));

  let envTex = null;
  if (ctx.renderer) {
    try {
      const pm = new THREE.PMREMGenerator(ctx.renderer), es = new THREE.Scene();
      es.add(new THREE.Mesh(new THREE.SphereGeometry(20, 16, 12), skyMat));
      envTex = pm.fromScene(es).texture; scene.environment = envTex; pm.dispose();
    } catch (_e) {}
  }

  scene.fog = new THREE.Fog(0xa09588, 40, 320);
  const hemiRef = new THREE.HemisphereLight(0xb8c8d8, 0x3a3228, 0.78); scene.add(hemiRef);
  const sunRef = new THREE.DirectionalLight(0xffdfb8, 1.7);
  sunRef.position.set(150, 130, 105); sunRef.castShadow = true; sunRef.shadow.mapSize.set(2048, 2048);
  sunRef.shadow.camera.left = -255; sunRef.shadow.camera.right = 255; sunRef.shadow.camera.top = 255; sunRef.shadow.camera.bottom = -255; sunRef.shadow.camera.far = 560; sunRef.shadow.bias = -0.0005;
  scene.add(sunRef);

  // สร้าง 128 Solid Terrain Chunks (16 x 8 = 128 Chunks, 512m x 512m) พื้นตัน 4 เมตร ยุบเป็นหลุมระเบิดได้จริง!
  const CH_X = 16, CH_Z = 8, CH_W = 32, CH_D = 64, SUB_X = 4, SUB_Z = 8;
  for (let cx = 0; cx < CH_X; cx++) {
    for (let cz = 0; cz < CH_Z; cz++) {
      const ccx = -256 + (cx + 0.5) * CH_W;
      const ccz = -256 + (cz + 0.5) * CH_D;
      const cols = SUB_X + 1, rows = SUB_Z + 1;
      const topVerts = cols * rows;
      const totalVerts = topVerts + 4; // ขอบฐานลึก -4m ทำให้พื้นไม่กลวง!
      const pos = new Float32Array(totalVerts * 3);
      const col = new Float32Array(totalVerts * 3);
      const uvs = new Float32Array(totalVerts * 2);
      const indices = [];

      for (let ix = 0; ix < cols; ix++) {
        const lx = -CH_W * 0.5 + ix * (CH_W / SUB_X);
        for (let iz = 0; iz < rows; iz++) {
          const lz = -CH_D * 0.5 + iz * (CH_D / SUB_Z);
          const idx = ix * rows + iz;
          pos[idx * 3] = lx; pos[idx * 3 + 1] = 0; pos[idx * 3 + 2] = lz;
          const roadShade = (Math.abs(ccx + lx) < 18 || Math.abs(ccz + lz) < 18) ? 0.98 : 0.88;
          col[idx * 3] = roadShade; col[idx * 3 + 1] = roadShade; col[idx * 3 + 2] = roadShade;
          uvs[idx * 2] = (ccx + lx) * 0.14; uvs[idx * 2 + 1] = (ccz + lz) * 0.14;
        }
      }
      // 4 จุดมุมฐานล่างลึก 4 เมตร
      const corners = [[-CH_W*0.5,-4,-CH_D*0.5], [CH_W*0.5,-4,-CH_D*0.5], [CH_W*0.5,-4,CH_D*0.5], [-CH_W*0.5,-4,CH_D*0.5]];
      for (let k = 0; k < 4; k++) {
        const vi = topVerts + k;
        pos[vi * 3] = corners[k][0]; pos[vi * 3 + 1] = corners[k][1]; pos[vi * 3 + 2] = corners[k][2];
        col[vi * 3] = 0.22; col[vi * 3 + 1] = 0.17; col[vi * 3 + 2] = 0.13;
      }
      for (let ix = 0; ix < SUB_X; ix++) {
        for (let iz = 0; iz < SUB_Z; iz++) {
          const a = ix * rows + iz, b = (ix + 1) * rows + iz, c = (ix + 1) * rows + (iz + 1), d = ix * rows + (iz + 1);
          indices.push(a, d, b, b, d, c);
        }
      }
      // ปิดขอบก้อนตันทั้ง 4 ด้าน + ด้านล่าง
      const b0 = topVerts, b1 = topVerts + 1, b2 = topVerts + 2, b3 = topVerts + 3;
      indices.push(0, (cols - 1) * rows, b0, (cols - 1) * rows, b1, b0);
      indices.push((cols - 1) * rows, topVerts - 1, b1, topVerts - 1, b2, b1);
      indices.push(topVerts - 1, rows - 1, b2, rows - 1, b3, b2);
      indices.push(rows - 1, 0, b3, 0, b0, b3);
      indices.push(b0, b1, b2, b0, b2, b3);

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, mats.terrainChunkMat);
      mesh.position.set(ccx, 0, ccz);
      mesh.receiveShadow = true;
      mesh.userData.cx = ccx; mesh.userData.cz = ccz;
      scene.add(mesh);
      terrainChunks.push(mesh);
    }
  }

  // แอ่งน้ำ + เส้นถนนสีเหลือง + กำแพงขอบเขต + Skyline รอบนอก
  for (const [px, pz, r] of [[-8,-42,4.8],[10,44,5.5],[-6,-135,5.2],[7,135,4.9],[-122,-62,4.5],[-126,68,5.0],[135,-75,4.6],[132,74,4.8],[-65,6,4.4],[64,-5,4.6]]) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(r, 16), mats.puddleMat);
    p.rotation.x = -Math.PI / 2; p.position.set(px, 0.02, pz); p.receiveShadow = true; scene.add(p);
  }
  const dashMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.45, 4.6), new THREE.MeshBasicMaterial({ color: 0xb5892e, transparent: true, opacity: 0.65 }), 180);
  const dummy = new THREE.Object3D(); let di = 0;
  for (let z = -230; z <= 230; z += 11) { if (Math.abs(z) < 34) continue; dummy.position.set(0, 0.03, z); dummy.rotation.set(-Math.PI / 2, 0, 0); dummy.updateMatrix(); if (di < 180) dashMesh.setMatrixAt(di++, dummy.matrix); }
  for (let x = -230; x <= 230; x += 11) { if (Math.abs(x) < 46) continue; dummy.position.set(x, 0.03, 0); dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 2); dummy.updateMatrix(); if (di < 180) dashMesh.setMatrixAt(di++, dummy.matrix); }
  for (let x = -220; x <= 220; x += 14) { if (Math.abs(x) < 18) continue; for (const rz of [-145, 145]) { dummy.position.set(x, 0.03, rz); dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 2); dummy.updateMatrix(); if (di < 180) dashMesh.setMatrixAt(di++, dummy.matrix); } }
  dashMesh.count = di; scene.add(dashMesh);

  addBox(0, 0, -MAP_HALF, MAP_HALF * 2 + 4, 10, 2.5, mats.concDarkMat); addBox(0, 0, MAP_HALF, MAP_HALF * 2 + 4, 10, 2.5, mats.concDarkMat);
  addBox(-MAP_HALF, 0, 0, 2.5, 10, MAP_HALF * 2 + 4, mats.concDarkMat); addBox(MAP_HALF, 0, 0, 2.5, 10, MAP_HALF * 2 + 4, mats.concDarkMat);
  for (let i = -7; i <= 7; i++) {
    if (i === 0) continue;
    const h1 = 26 + (Math.abs(i * 17) % 42), h2 = 24 + (Math.abs(i * 23) % 46);
    addBox(i * 34, 0, -MAP_HALF - 32, 22, h1, 22, mats.concDarkMat, false, false); addBox(i * 34, 0, MAP_HALF + 32, 22, h2, 22, mats.concDarkMat, false, false);
    addBox(-MAP_HALF - 32, 0, i * 34, 22, h2, 22, mats.concDarkMat, false, false); addBox(MAP_HALF + 32, 0, i * 34, 22, h1, 22, mats.concDarkMat, false, false);
  }
  for (const [sx, sz, sw, sd] of [[-125, -165, 200, 36], [125, -165, 200, 36], [-125, 165, 200, 36], [125, 165, 200, 36], [-194, 0, 74, 228]]) {
    addBox(sx, 0, sz, sw, 0.25, sd, mats.sidewalkMat, true, false);
  }

  // ---------------- Core Street Navigation Graph ----------------
  const nRedBase = addNav(0, 0.2, -205), nRedW = addNav(-60, 0.2, -200), nRedE = addNav(60, 0.2, -200);
  const nBlueBase = addNav(0, 0.2, 205), nBlueW = addNav(-60, 0.2, 200), nBlueE = addNav(60, 0.2, 200);
  const nAveN = addNav(0, 0.2, -145), nAveMN = addNav(0, 0.2, -52), nAveMS = addNav(0, 0.2, 52), nAveS = addNav(0, 0.2, 145);
  const nRingNW = addNav(-81, 0.2, -145), nRingNE = addNav(88, 0.2, -145), nRingSW = addNav(-81, 0.2, 145), nRingSE = addNav(88, 0.2, 145);
  const nFarNW = addNav(-180, 0.3, -145), nFarNE = addNav(180, 0.3, -145), nFarSW = addNav(-180, 0.3, 145), nFarSE = addNav(180, 0.3, 145);
  const nMidW = addNav(-48, 0.2, 0), nMidE = addNav(48, 0.2, 0), nHwyGroundN = addNav(-116, 0.2, -55), nHwyGroundS = addNav(-116, 0.2, 55), nYardN = addNav(-188, 0.3, -60), nYardS = addNav(-188, 0.3, 60);

  linkNav(nRedBase, nAveN); linkNav(nRedBase, nRedW); linkNav(nRedBase, nRedE); linkNav(nRedW, nRingNW); linkNav(nRedE, nRingNE);
  linkNav(nBlueBase, nAveS); linkNav(nBlueBase, nBlueW); linkNav(nBlueBase, nBlueE); linkNav(nBlueW, nRingSW); linkNav(nBlueE, nRingSE);
  linkNav(nAveN, nAveMN); linkNav(nAveS, nAveMS); linkNav(nAveN, nRingNW); linkNav(nAveN, nRingNE); linkNav(nAveS, nRingSW); linkNav(nAveS, nRingSE);
  linkNav(nRingNW, nFarNW); linkNav(nRingNE, nFarNE); linkNav(nRingSW, nFarSW); linkNav(nRingSE, nFarSE);
  linkNav(nRingNW, nHwyGroundN); linkNav(nRingSW, nHwyGroundS); linkNav(nHwyGroundN, nHwyGroundS);
  linkNav(nFarNW, nYardN); linkNav(nYardN, nYardS); linkNav(nYardS, nFarSW); linkNav(nHwyGroundN, nYardN); linkNav(nHwyGroundS, nYardS);

  // ---------------- Central Plaza + Twin Skyscrapers + 4F Skybridge ----------------
  addBox(0, 0, 0, 80, 1.2, 56, mats.concLightMat, true, false);
  addStairs(0, 0, -33, 12, 1.2, 5, 'z', 1, mats.concDarkMat); addStairs(0, 0, 33, 12, 1.2, 5, 'z', -1, mats.concDarkMat);
  addStairs(-45, 0, 0, 10, 1.2, 5, 'x', 1, mats.concDarkMat); addStairs(45, 0, 0, 10, 1.2, 5, 'x', -1, mats.concDarkMat);

  const nPlazaN = addNav(0, 1.35, -22, false), nPlazaS = addNav(0, 1.35, 22, false), nPlazaW = addNav(-11, 1.35, 0, false), nPlazaE = addNav(11, 1.35, 0, false);
  linkNav(nAveMN, nPlazaN); linkNav(nAveMS, nPlazaS); linkNav(nMidW, nPlazaW); linkNav(nMidE, nPlazaE);
  linkNav(nPlazaN, nPlazaW); linkNav(nPlazaN, nPlazaE); linkNav(nPlazaS, nPlazaW); linkNav(nPlazaS, nPlazaE);

  buildHeliWreck(0, 0, 1.2);
  buildDestructibleProp(-7.5, 1.2, -13, 5.2, 1.05, 1.1, mats.sandbagMat, 220, 'sandbag');
  buildDestructibleProp( 7.5, 1.2,  13, 5.2, 1.05, 1.1, mats.sandbagMat, 220, 'sandbag');

  const westTower = buildBuilding({ cx: -24, cz: 0, baseY: 1.2, width: 16, depth: 20, floors: 5, floorH: 3.9, extMat: mats.concLightMat, intFloorMat: mats.tileFloorMat, doorsOn1F: { n: 'door', s: 'door', e: 'door', w: 'window' }, upperWin: { n: 'double_window', s: 'double_window', e: 'double_window', w: 'double_window' }, rooftopAccess: true, streetNodeIdx: nPlazaW, stairSide: 'w', floorOverrides: { 3: { e: 'door' } } });
  const eastTower = buildBuilding({ cx:  24, cz: 0, baseY: 1.2, width: 16, depth: 20, floors: 5, floorH: 3.9, extMat: mats.concLightMat, intFloorMat: mats.tileFloorMat, doorsOn1F: { n: 'door', s: 'door', e: 'window', w: 'door' }, upperWin: { n: 'double_window', s: 'double_window', e: 'double_window', w: 'double_window' }, rooftopAccess: true, streetNodeIdx: nPlazaE, stairSide: 'e', floorOverrides: { 3: { w: 'door' } } });

  // 4F Skybridge (ทำลายผนังกระจกได้)
  addBox(0, 12.55, 0, 32, 0.35, 6.4, mats.concDarkMat);
  addDestructibleWall(0, 12.9, -3.0, 32, 3.6, 0.35, 'x', 'double_window', mats.concLightMat, true, 420);
  addDestructibleWall(0, 12.9,  3.0, 32, 3.6, 0.35, 'x', 'double_window', mats.concLightMat, true, 420);
  addBox(0, 16.5, 0, 32, 0.3, 6.6, mats.concDarkMat);
  const nSkybridge = addNav(0, 13.05, 0, true);
  if (westTower.floorRoomNodes[3]) linkNav(westTower.floorRoomNodes[3].rN, nSkybridge);
  if (eastTower.floorRoomNodes[3]) linkNav(eastTower.floorRoomNodes[3].rN, nSkybridge);

  // ---------------- West Terrace + Power Plant + Ruined Factory ----------------
  addBox(-81, 0, 0, 50, 2.6, 216, mats.terraceMat, true, false);
  addSlopeRamp(-81, 0, -122, 10, 2.6, 14, 'z', 1, mats.concDarkMat); addSlopeRamp(-81, 0, 122, 10, 2.6, 14, 'z', -1, mats.concDarkMat);
  addStairs(-50, 0, 0, 8, 2.6, 6, 'x', -1, mats.concDarkMat); addStairs(-112, 0, -42, 6, 2.6, 6, 'x', 1, mats.concDarkMat); addStairs(-112, 0, 42, 6, 2.6, 6, 'x', 1, mats.concDarkMat);

  const nWTerraceN = addNav(-81, 2.75, -96, true), nWTerraceMid = addNav(-64, 2.75, 0, true), nWTerraceS = addNav(-81, 2.75, 96, true), nWTerraceWN = addNav(-102, 2.75, -42, true), nWTerraceWS = addNav(-102, 2.75, 42, true);
  linkNav(nRingNW, nWTerraceN); linkNav(nRingSW, nWTerraceS); linkNav(nMidW, nWTerraceMid); linkNav(nHwyGroundN, nWTerraceWN); linkNav(nHwyGroundS, nWTerraceWS);
  linkNav(nWTerraceN, nWTerraceMid); linkNav(nWTerraceMid, nWTerraceS); linkNav(nWTerraceN, nWTerraceWN); linkNav(nWTerraceS, nWTerraceWS); linkNav(nWTerraceWN, nWTerraceWS);

  buildBuilding({ cx: -81, cz: -58, baseY: 2.6, width: 22, depth: 22, floors: 3, floorH: 4.1, extMat: mats.brickRedMat, intFloorMat: mats.concDarkMat, doorsOn1F: { n: 'door', s: 'door', e: 'door', w: 'window' }, upperWin: { n: 'double_window', s: 'double_window', e: 'double_window', w: 'window' }, rooftopAccess: true, streetNodeIdx: nWTerraceN, stairSide: 'e' });
  buildRuinedBuilding({ cx: -81, cz: 58, baseY: 2.6, width: 22, depth: 22, floors: 3, floorH: 4.0, extMat: mats.brickGreyMat, intFloorMat: mats.concDarkMat, streetNodeIdx: nWTerraceS });
  buildDestructibleProp(-70, 2.6, -18, 3.2, 3.0, 8.2, mats.contRedMat, 480); buildDestructibleProp(-72, 2.6, 18, 3.2, 3.0, 8.2, mats.contGreenMat, 480);

  // ---------------- West Viaduct & Broken Bridge ----------------
  addBox(-132, 5.2, -89.5, 14, 0.4, 151, mats.concDarkMat); addBox(-132, 5.2, 89.5, 14, 0.4, 151, mats.concDarkMat);
  addSlopeRamp(-132, 0, -195, 14, 5.6, 30, 'z', 1, mats.roadMat); addSlopeRamp(-132, 0, 195, 14, 5.6, 30, 'z', -1, mats.roadMat);
  addSlopeRamp(-132, 5.6, -14, 5.5, -1.0, 14, 'z', 1, mats.rustMat); addSlopeRamp(-132, 4.6, 0, 5.5, 1.0, 14, 'z', 1, mats.rustMat);
  addBox(-135.5, 0, -2, 6, 1.2, 9, mats.concDarkMat);
  for (const pz of [-152, -112, -72, -32, 32, 72, 112, 152]) { addBox(-136.5, 0, pz, 1.6, 5.2, 1.6, mats.concLightMat); addBox(-127.5, 0, pz, 1.6, 5.2, 1.6, mats.concLightMat); }
  for (const [rz, rl] of [[-142, 38], [-82, 44], [-34, 24], [34, 24], [82, 44], [142, 38]]) {
    buildDestructibleProp(-138.6, 5.6, rz, 0.55, 1.05, rl, mats.concLightMat, 450, 'rail');
    buildDestructibleProp(-125.4, 5.6, rz, 0.55, 1.05, rl, mats.concLightMat, 450, 'rail');
  }
  buildVehicle(-130, -118, 0.18, mats.contBlueMat, false, 5.6); buildVehicle(-134, -52, -0.35, mats.rustMat, true, 5.6);
  buildBus(-131, 68, 0.12, 5.6); buildVehicle(-134, 126, 2.85, mats.contRedMat, false, 5.6);
  const nHwyN = addNav(-132, 5.75, -162, true), nHwyMidN = addNav(-132, 5.75, -22, true), nHwyMidS = addNav(-132, 5.75, 22, true), nHwyS = addNav(-132, 5.75, 162, true);
  linkNav(nRingNW, nHwyN); linkNav(nHwyN, nHwyMidN); linkNav(nHwyMidN, nHwyMidS); linkNav(nHwyMidS, nHwyS); linkNav(nHwyS, nRingSW);

  // ---------------- Far-West Container Yard & 12m Sniper Tower ----------------
  for (const [cx, by, cz, w, h, d, m] of [
    [-174, 0.25, -72, 3.6, 3.2, 9.6, mats.contRedMat], [-174, 3.45, -72, 3.6, 3.2, 9.6, mats.contBlueMat],
    [-186, 0.25, -45, 9.6, 3.2, 3.6, mats.contGreenMat], [-208, 0.25, -80, 3.6, 3.2, 9.6, mats.rustMat],
    [-174, 0.25,  68, 3.6, 3.2, 9.6, mats.contBlueMat], [-174, 3.45,  68, 3.6, 3.2, 9.6, mats.contRedMat],
    [-206, 0.25,  76, 9.6, 3.2, 3.6, mats.contGreenMat], [-182, 0.25,  -8, 3.6, 3.2, 16, mats.contGreenMat]
  ]) buildDestructibleProp(cx, by, cz, w, h, d, m, 480);
  addSlopeRamp(-182, 0.25, -26, 3.6, 3.2, 10, 'z', 1, mats.plankMat); addSlopeRamp(-182, 0.25, 16, 3.6, 3.2, 10, 'z', -1, mats.plankMat);
  buildWatchtower(-204, 0.25, 0, 12.0, nYardN);

  // ---------------- East District, Hospital, Sniper Ridge & Cross Bridges ----------------
  addBox(100, 0, 0, 88, 2.6, 224, mats.terraceMat, true, false);
  addSlopeRamp(88, 0, -126, 10, 2.6, 14, 'z', 1, mats.concDarkMat); addSlopeRamp(88, 0, 126, 10, 2.6, 14, 'z', -1, mats.concDarkMat); addStairs(50, 0, 0, 8, 2.6, 6, 'x', 1, mats.concDarkMat);
  const nETerraceN = addNav(86, 2.75, -96, true), nETerraceMid = addNav(66, 2.75, 0, true), nETerraceS = addNav(86, 2.75, 96, true), nERidgeBaseN = addNav(136, 2.75, -48, true), nERidgeBaseS = addNav(136, 2.75, 48, true);
  linkNav(nRingNE, nETerraceN); linkNav(nRingSE, nETerraceS); linkNav(nMidE, nETerraceMid); linkNav(nETerraceN, nETerraceMid); linkNav(nETerraceMid, nETerraceS); linkNav(nETerraceN, nERidgeBaseN); linkNav(nETerraceS, nERidgeBaseS); linkNav(nERidgeBaseN, nERidgeBaseS);

  buildBuilding({ cx: 86, cz: -58, baseY: 2.6, width: 22, depth: 24, floors: 5, floorH: 3.9, extMat: mats.concWarmMat, intFloorMat: mats.tileFloorMat, doorsOn1F: { n: 'door', s: 'door', e: 'window', w: 'door' }, upperWin: { n: 'double_window', s: 'double_window', e: 'double_window', w: 'double_window' }, rooftopAccess: true, streetNodeIdx: nETerraceN, stairSide: 'e' });
  buildRuinedBuilding({ cx: 86, cz: 58, baseY: 2.6, width: 22, depth: 24, floors: 4, floorH: 3.8, extMat: mats.brickBrownMat, intFloorMat: mats.woodFloorMat, streetNodeIdx: nETerraceS });

  addBox(195, 0, 0, 78, 5.4, 184, mats.concWarmMat, true, false);
  addSlopeRamp(144, 2.6, -48, 8, 2.8, 12, 'x', 1, mats.concDarkMat); addSlopeRamp(144, 2.6, 48, 8, 2.8, 12, 'x', 1, mats.concDarkMat);
  addStairs(192, 0, -104, 8, 5.4, 12, 'z', 1, mats.concDarkMat); addStairs(192, 0, 104, 8, 5.4, 12, 'z', -1, mats.concDarkMat);
  const nRidgeN = addNav(172, 5.55, -48, true), nRidgeMid = addNav(176, 5.55, 0, true), nRidgeS = addNav(172, 5.55, 48, true);
  linkNav(nERidgeBaseN, nRidgeN); linkNav(nERidgeBaseS, nRidgeS); linkNav(nFarNE, nRidgeN); linkNav(nFarSE, nRidgeS); linkNav(nRidgeN, nRidgeMid); linkNav(nRidgeMid, nRidgeS);

  buildWatchtower(196, 5.4, 0, 8.6, nRidgeMid);
  buildBuilding({ cx: 196, cz: -56, baseY: 5.4, width: 16, depth: 18, floors: 2, floorH: 3.8, extMat: mats.brickRedMat, intFloorMat: mats.woodFloorMat, doorsOn1F: { n: 'door', s: 'door', e: 'window', w: 'door' }, upperWin: { n: 'double_window', s: 'double_window', e: 'window', w: 'double_window' }, rooftopAccess: true, streetNodeIdx: nRidgeN, stairSide: 'e' });
  buildRuinedBuilding({ cx: 196, cz: 56, baseY: 5.4, width: 16, depth: 18, floors: 2, floorH: 3.8, extMat: mats.brickGreyMat, intFloorMat: mats.concDarkMat, streetNodeIdx: nRidgeS });

  function buildTrussBridge(zCenter, nW, nE) {
    const bw = 7.6;
    addBox(0, 4.4, zCenter, 88, 0.4, bw, mats.concDarkMat);
    addSlopeRamp(-56, 2.6, zCenter, bw, 2.2, 12, 'x', 1, mats.steelMat); addSlopeRamp(56, 2.6, zCenter, bw, 2.2, 12, 'x', -1, mats.steelMat);
    addBox(0, 4.8, zCenter - bw / 2 + 0.22, 88, 1.05, 0.35, mats.steelMat); addBox(0, 4.8, zCenter + bw / 2 - 0.22, 88, 1.05, 0.35, mats.steelMat);
    for (const px of [-24, 24]) { addBox(px, 0, zCenter - bw / 2 + 0.6, 1.4, 4.4, 1.2, mats.concLightMat); addBox(px, 0, zCenter + bw / 2 - 0.6, 1.4, 4.4, 1.2, mats.concLightMat); }
    for (let px = -36; px <= 36; px += 12) { addBox(px, 4.8, zCenter - bw / 2 + 0.25, 0.42, 4.4, 0.42, mats.steelMat); addBox(px, 4.8, zCenter + bw / 2 - 0.25, 0.42, 4.4, 0.42, mats.steelMat); addBox(px, 9.0, zCenter, 0.42, 0.42, bw, mats.steelMat, false, false); }
    addBox(0, 9.1, zCenter - bw / 2 + 0.25, 76, 0.42, 0.42, mats.steelMat, false, false); addBox(0, 9.1, zCenter + bw / 2 - 0.25, 76, 0.42, 0.42, mats.steelMat, false, false);
    buildDestructibleProp(-12, 4.8, zCenter - 1.2, 2.4, 1.05, 1.0, mats.sandbagMat, 200, 'sandbag');
    buildDestructibleProp( 12, 4.8, zCenter + 1.2, 2.4, 1.05, 1.0, mats.sandbagMat, 200, 'sandbag');
    buildVehicle(0, zCenter, 0.35, mats.rustMat, false, 4.8);
    const nBW = addNav(-36, 4.95, zCenter, true), nBM = addNav(0, 4.95, zCenter, true), nBE = addNav(36, 4.95, zCenter, true);
    linkNav(nW, nBW); linkNav(nBW, nBM); linkNav(nBM, nBE); linkNav(nBE, nE);
  }
  buildTrussBridge(-92, nWTerraceN, nETerraceN); buildTrussBridge(92, nWTerraceS, nETerraceS);

  // ---------------- Outer Quadrant Buildings & Team Bases ----------------
  buildBuilding({ cx: -195, cz: -165, baseY: 0.25, width: 20, depth: 20, floors: 3, floorH: 3.8, extMat: mats.brickBrownMat, intFloorMat: mats.woodFloorMat, doorsOn1F: { n: 'window', s: 'door', e: 'door', w: 'window' }, upperWin: { n: 'double_window', s: 'double_window', e: 'window', w: 'window' }, rooftopAccess: true, streetNodeIdx: nFarNW, stairSide: 'w' });
  buildRuinedBuilding({ cx: -55, cz: -165, baseY: 0.25, width: 18, depth: 18, floors: 2, floorH: 3.8, extMat: mats.brickGreyMat, intFloorMat: mats.concDarkMat, streetNodeIdx: nRingNW });
  buildBuilding({ cx: 195, cz: -165, baseY: 0.25, width: 20, depth: 20, floors: 4, floorH: 3.8, extMat: mats.concLightMat, intFloorMat: mats.tileFloorMat, doorsOn1F: { n: 'window', s: 'door', e: 'window', w: 'door' }, upperWin: { n: 'double_window', s: 'double_window', e: 'window', w: 'double_window' }, rooftopAccess: true, streetNodeIdx: nFarNE, stairSide: 'e' });
  buildRuinedBuilding({ cx: 55, cz: -165, baseY: 0.25, width: 18, depth: 18, floors: 3, floorH: 3.8, extMat: mats.brickRedMat, intFloorMat: mats.woodFloorMat, streetNodeIdx: nRingNE });
  buildBuilding({ cx: -195, cz: 165, baseY: 0.25, width: 20, depth: 20, floors: 3, floorH: 3.8, extMat: mats.brickRedMat, intFloorMat: mats.woodFloorMat, doorsOn1F: { n: 'door', s: 'window', e: 'door', w: 'window' }, upperWin: { n: 'double_window', s: 'double_window', e: 'window', w: 'window' }, rooftopAccess: true, streetNodeIdx: nFarSW, stairSide: 'w' });
  buildRuinedBuilding({ cx: -55, cz: 165, baseY: 0.25, width: 18, depth: 18, floors: 2, floorH: 3.8, extMat: mats.brickBrownMat, intFloorMat: mats.concDarkMat, streetNodeIdx: nRingSW });
  buildBuilding({ cx: 195, cz: 165, baseY: 0.25, width: 20, depth: 20, floors: 4, floorH: 3.8, extMat: mats.concLightMat, intFloorMat: mats.tileFloorMat, doorsOn1F: { n: 'door', s: 'window', e: 'window', w: 'door' }, upperWin: { n: 'double_window', s: 'double_window', e: 'window', w: 'double_window' }, rooftopAccess: true, streetNodeIdx: nFarSE, stairSide: 'e' });
  buildRuinedBuilding({ cx: 55, cz: 165, baseY: 0.25, width: 18, depth: 18, floors: 3, floorH: 3.8, extMat: mats.brickGreyMat, intFloorMat: mats.woodFloorMat, streetNodeIdx: nRingSE });

  for (const side of ['red', 'blue']) {
    const zs = side === 'red' ? -1 : 1, bz = zs * 218, fz = zs * 192, cm = side === 'red' ? mats.contRedMat : mats.contBlueMat, bn = side === 'red' ? nRedBase : nBlueBase;
    addBox(-70, 0, fz, 38, 3.2, 1.4, mats.concDarkMat); addBox(70, 0, fz, 38, 3.2, 1.4, mats.concDarkMat);
    addBox(-24, 0, fz, 18, 2.4, 1.2, mats.concLightMat); addBox(24, 0, fz, 18, 2.4, 1.2, mats.concLightMat);
    addBox(0, 0, bz + zs * 14, 34, 0.22, 16, mats.concDarkMat, true, false);
    addDestructibleWall(0, 0.22, bz + zs * 6, 32, 3.4, 0.5, 'x', 'door', mats.concLightMat, false, 450);
    addBox(0, 3.6, bz + zs * 14, 35, 0.35, 17, mats.concDarkMat);
    buildDestructibleProp(-10, 0, fz - zs * 6, 6.5, 1.15, 1.2, mats.sandbagMat, 240, 'sandbag');
    buildDestructibleProp( 10, 0, fz - zs * 6, 6.5, 1.15, 1.2, mats.sandbagMat, 240, 'sandbag');
    buildDestructibleProp(-34, 0, bz - zs * 4, 3.6, 3.2, 9.6, cm, 480); buildDestructibleProp(34, 0, bz - zs * 4, 3.6, 3.2, 9.6, cm, 480);
    buildVehicle(-18, bz - zs * 8, side === 'red' ? 0.2 : 3.0, cm, true); buildVehicle(18, bz - zs * 8, side === 'red' ? -0.25 : 2.9, mats.rustMat, false);
    buildWatchtower(-46, 0, fz - zs * 6, 8.0, bn); buildWatchtower(46, 0, fz - zs * 6, 8.0, bn);
  }

  // ---------------- Vehicles, Barriers, Streetlamps & Breakable Trees ----------------
  buildTankWreck(-6, -122, 0.42); buildTankWreck(6, 122, -2.7);
  buildBus(7, -64, 0.18); buildBus(-7, 64, 3.02);
  buildVehicle(-8, -166, -0.3, mats.contRedMat, false); buildVehicle(9, 166, 2.8, mats.contBlueMat, false);
  buildVehicle(-156, -8, 1.42, mats.rustMat, true); buildVehicle(150, 7, -1.55, mats.contGreenMat, false);
  buildVehicle(-24, -144, 1.5, mats.contBlueMat, false); buildVehicle(26, 144, -1.6, mats.contRedMat, false);

  for (const [bx, bz, rot] of [[-10,-172,0],[10,172,0],[-11,-38,0],[11,38,0],[-152,24,1],[-152,-24,1],[150,-128,0],[-150,128,0],[-26,-148,0],[26,148,0]]) {
    buildDestructibleProp(bx, 0, bz, rot === 0 ? 8.5 : 1.15, 1.3, rot === 0 ? 1.15 : 8.5, mats.concDarkMat, 350, 'barrier');
  }
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x27272a, metalness: 0.7 }), bulbMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
  for (let p = -180; p <= 180; p += 45) {
    if (Math.abs(p) < 38) continue;
    addBox(14.5, 0, p, 0.35, 6.8, 0.35, poleMat, true, false); addBox(13.5, 6.7, p, 1.9, 0.25, 0.35, bulbMat, false, false);
    addBox(-14.5, 0, p, 0.35, 6.8, 0.35, poleMat, true, false); addBox(-13.5, 6.7, p, 1.9, 0.25, 0.35, bulbMat, false, false);
  }

  // ต้นไม้หักได้ 16 ต้น (โดนระเบิดจะหักล้มลง!)
  for (const [tx, tz] of [[-34,-124],[34,-124],[-34,124],[34,124],[-116,-112],[116,-112],[-116,112],[116,112],[-218,-40],[-218,40],[220,-116],[220,116],[-162,-195],[162,-195],[-162,195],[162,195]]) {
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 1.05, 8), mats.barkMat);
    stump.position.set(tx, 0.52, tz); stump.castShadow = true; stump.receiveShadow = true; stump.userData.st = 1; scene.add(stump);
    const pivot = new THREE.Group();
    pivot.position.set(tx, 1.02, tz); scene.add(pivot);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, 3.8, 8), mats.barkMat); trunk.position.y = 1.9; trunk.castShadow = true;
    const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(2.6, 0), mats.foliageMat); crown.position.y = 4.6; crown.castShadow = true;
    pivot.add(trunk, crown);
    const box = { minX: tx - 0.45, maxX: tx + 0.45, minY: 0, maxY: 5.5, minZ: tz - 0.45, maxZ: tz + 0.45 };
    colliders.push(box);
    breakableTrees.push({ upper: pivot, pos: new THREE.Vector3(tx, 0, tz), hp: 160, box, broken: false });
  }

  // ---------------- Spawns, Supplies & Dust ----------------
  spawnPoints.red.push(new THREE.Vector3(0,0,-214),new THREE.Vector3(-26,0,-212),new THREE.Vector3(26,0,-212),new THREE.Vector3(-62,0,-206),new THREE.Vector3(62,0,-206),new THREE.Vector3(-12,0,-202),new THREE.Vector3(12,0,-202));
  spawnPoints.blue.push(new THREE.Vector3(0,0,214),new THREE.Vector3(-26,0,212),new THREE.Vector3(26,0,212),new THREE.Vector3(-62,0,206),new THREE.Vector3(62,0,206),new THREE.Vector3(-12,0,202),new THREE.Vector3(12,0,202));
  for (const [team, z, yaw] of [['red', -197, 0], ['blue', 197, Math.PI]]) {
    for (const [index, x] of [-12, 12].entries()) {
      tankSpawnPoints.push({
        id: `${team}-${index + 1}`,
        team,
        x,
        y: heightAt(x, z),
        z,
        yaw
      });
    }
  }
  supplyPoints.push(
    { type: 'medkit', pos: new THREE.Vector3(-6, 1.35, -16) }, { type: 'armor', pos: new THREE.Vector3(6, 1.35, 16) },
    { type: 'ammo', pos: new THREE.Vector3(0, 13.05, 0) }, { type: 'medkit', pos: new THREE.Vector3(-81, 2.75, -58) },
    { type: 'ammo', pos: new THREE.Vector3(-81, 2.75, 58) }, { type: 'armor', pos: new THREE.Vector3(86, 2.75, -58) },
    { type: 'medkit', pos: new THREE.Vector3(86, 2.75, 58) }, { type: 'ammo', pos: new THREE.Vector3(-132, 5.75, -24) },
    { type: 'armor', pos: new THREE.Vector3(-132, 5.75, 24) }, { type: 'ammo', pos: new THREE.Vector3(0, 4.95, -92) },
    { type: 'armor', pos: new THREE.Vector3(0, 4.95, 92) }, { type: 'medkit', pos: new THREE.Vector3(196, 5.55, 0) },
    { type: 'ammo', pos: new THREE.Vector3(-204, 0.4, 0) }, { type: 'ammo', pos: new THREE.Vector3(0, 0.2, -204) },
    { type: 'armor', pos: new THREE.Vector3(8, 0.2, -204) }, { type: 'ammo', pos: new THREE.Vector3(0, 0.2, 204) }, { type: 'armor', pos: new THREE.Vector3(-8, 0.2, 204) }
  );

  const dg = new THREE.BufferGeometry(), dp = new Float32Array(1100 * 3);
  for (let i = 0; i < 1100; i++) { dp[i * 3] = (Math.random() - 0.5) * 460; dp[i * 3 + 1] = 0.5 + Math.random() * 24; dp[i * 3 + 2] = (Math.random() - 0.5) * 460; }
  dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  const dustMesh = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xfde68a, size: 0.16, transparent: true, opacity: 0.42 }));
  scene.add(dustMesh);

  // ---------------- Map Destruction & Crater Physics System ----------------
  function disableBoxes(boxes) {
    for (const b of boxes) { b.minX = 99999; b.maxX = -99999; b.minY = 99999; b.maxY = -99999; b.minZ = 99999; b.maxZ = -99999; }
  }

  function spawnFragments(origin, mat, count = 8, speed = 12) {
    for (let i = 0; i < count && localDebris.length < 160; i++) {
      const m = new THREE.Mesh(debrisGeo, mat);
      m.position.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.4 + Math.random(), (Math.random() - 0.5) * 1.4));
      m.scale.set(0.6 + Math.random(), 0.5 + Math.random() * 0.8, 0.6 + Math.random());
      m.castShadow = false;
      scene.add(m);
      localDebris.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random() - 0.5) * speed, 4 + Math.random() * speed * 0.6, (Math.random() - 0.5) * speed),
        life: 5.5
      });
    }
    startFxLoop();
  }

  let lastFxTime = performance.now();
  function startFxLoop() {
    if (fxLoopRunning) return;
    fxLoopRunning = true;
    const tick = () => {
      const now = performance.now(), dt = Math.min(0.05, (now - lastFxTime) / 1000); lastFxTime = now;
      if (!scene.parent && scene.children.length === 0) { fxLoopRunning = false; return; }

      for (let i = localDebris.length - 1; i >= 0; i--) {
        const d = localDebris[i]; d.life -= dt;
        d.vel.y -= 18 * dt; d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += (d.angular?.x || 6) * dt;
        d.mesh.rotation.y += (d.angular?.y || 0) * dt;
        d.mesh.rotation.z += (d.angular?.z || 5) * dt;
        const fl = heightAt(d.mesh.position.x, d.mesh.position.z);
        const restingY = Math.max(fl, d.floorY || 0) + (d.support || 0.14);
        if (d.mesh.position.y < restingY) {
          d.mesh.position.y = restingY;
          d.vel.y *= -(d.bounce || 0.3);
          if (Math.abs(d.vel.y) < 0.45) d.vel.y = 0;
          d.vel.x *= 0.72; d.vel.z *= 0.72;
        }
        if (d.life <= 0) { scene.remove(d.mesh); localDebris.splice(i, 1); }
      }
      for (let i = fallingTrees.length - 1; i >= 0; i--) {
        const ft = fallingTrees[i];
        const step = Math.min(Math.PI * 0.46 - ft.angle, ft.speed * dt);
        ft.speed += 3.4 * dt; ft.angle += step;
        ft.mesh.rotateOnWorldAxis(ft.axis, step);
        if (ft.angle >= Math.PI * 0.46) fallingTrees.splice(i, 1);
      }
      if (localDebris.length > 0 || fallingTrees.length > 0) requestAnimationFrame(tick);
      else fxLoopRunning = false;
    };
    requestAnimationFrame(tick);
  }

  function heightAt(x, z) {
    let h = 0;
    for (const c of craters) {
      const d = Math.hypot(x - c.x, z - c.z);
      if (d < c.r) {
        const t = 1 - d / c.r;
        h -= t * t * c.depth;
      }
    }
    return Math.max(-3.6, h);
  }

  function createRefinedTerrainGeometry(ch) {
    const cols = CH_W + 1, rows = CH_D + 1, topCount = cols * rows;
    const positions = [], colors = [], uvs = [], indices = [], perimeter = [];
    for (let ix = 0; ix < cols; ix++) {
      const lx = -CH_W * 0.5 + ix;
      for (let iz = 0; iz < rows; iz++) {
        const lz = -CH_D * 0.5 + iz, shade = (Math.abs(ch.userData.cx + lx) < 18 || Math.abs(ch.userData.cz + lz) < 18) ? 0.98 : 0.88;
        positions.push(lx, 0, lz);
        colors.push(shade, shade, shade);
        uvs.push((ch.userData.cx + lx) * 0.14, (ch.userData.cz + lz) * 0.14);
      }
    }
    for (let ix = 0; ix < CH_W; ix++) {
      for (let iz = 0; iz < CH_D; iz++) {
        const a = ix * rows + iz, b = (ix + 1) * rows + iz, c = b + 1, d = a + 1;
        indices.push(a, d, b, b, d, c);
      }
    }
    for (let ix = 0; ix <= CH_W; ix++) perimeter.push(ix * rows);
    for (let iz = 1; iz <= CH_D; iz++) perimeter.push(CH_W * rows + iz);
    for (let ix = CH_W - 1; ix >= 0; ix--) perimeter.push(ix * rows + CH_D);
    for (let iz = CH_D - 1; iz > 0; iz--) perimeter.push(iz);

    const bottomIndices = [];
    for (const topIndex of perimeter) {
      const iz = topIndex % rows;
      const vertex = bottomIndices.length;
      bottomIndices.push(topCount + vertex);
      positions.push(positions[topIndex * 3], -4, positions[topIndex * 3 + 2]);
      colors.push(0.22, 0.17, 0.13);
      uvs.push(uvs[topIndex * 2], uvs[topIndex * 2 + 1]);
    }
    const bottomCenter = positions.length / 3;
    positions.push(0, -4, 0);
    colors.push(0.22, 0.17, 0.13);
    uvs.push(0, 0);
    for (let i = 0; i < perimeter.length; i++) {
      const next = (i + 1) % perimeter.length;
      indices.push(perimeter[i], perimeter[next], bottomIndices[i], perimeter[next], bottomIndices[next], bottomIndices[i]);
      indices.push(bottomCenter, bottomIndices[next], bottomIndices[i]);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    ch.userData.terrainTopCount = topCount;
    return geometry;
  }

  function updateTerrainChunk(ch) {
    if (!ch.userData.refined) {
      const oldGeometry = ch.geometry;
      ch.geometry = createRefinedTerrainGeometry(ch);
      oldGeometry.dispose();
      ch.userData.refined = true;
    }
    const pos = ch.geometry.attributes.position, col = ch.geometry.attributes.color;
    for (let i = 0; i < ch.userData.terrainTopCount; i++) {
      const wx = pos.getX(i) + ch.userData.cx, wz = pos.getZ(i) + ch.userData.cz;
      const y = heightAt(wx, wz), shade = (Math.abs(wx) < 18 || Math.abs(wz) < 18) ? 0.98 : 0.88;
      const scorch = Math.min(1, Math.max(0, -y) / 0.65);
      pos.setY(i, y);
      col.setXYZ(i, shade * (1 - scorch) + 0.24 * scorch, shade * (1 - scorch) + 0.18 * scorch, shade * (1 - scorch) + 0.12 * scorch);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    ch.geometry.computeVertexNormals();
    ch.geometry.computeBoundingBox();
    ch.geometry.computeBoundingSphere();
  }

  function applyExplosion(center, radius = 10, maxDmg = 650) {
    // Refine only struck chunks so the crater shape matches its collision height.
    if (center.y < 1.0) {
      const cr = Math.min(10.5, radius * 0.82), depth = Math.min(2.2, maxDmg / 320);
      craters.push({ x: center.x, z: center.z, r: cr, depth });
      for (const ch of terrainChunks) {
        if (Math.abs(ch.userData.cx - center.x) > CH_W * 0.5 + cr || Math.abs(ch.userData.cz - center.z) > CH_D * 0.5 + cr) continue;
        updateTerrainChunk(ch);
      }
      spawnFragments(center, mats.rubbleMats[3], 6, 11);
    }

    for (const structure of structures) {
      if (structure.destroyed) continue;
      const dx = Math.max(0, Math.abs(structure.center.x - center.x) - structure.width * 0.5);
      const dz = Math.max(0, Math.abs(structure.center.z - center.z) - structure.depth * 0.5);
      const dy = center.y < structure.baseY ? structure.baseY - center.y
        : center.y > structure.baseY + structure.height ? center.y - structure.baseY - structure.height : 0;
      const distance = Math.hypot(dx, dy, dz);
      if (distance > radius + 5) continue;
      structure.hp -= maxDmg * Math.max(0.2, 1 - distance / (radius + 5));
      if (structure.hp > 0) continue;
      structure.destroyed = true;
      scene.traverse(object => {
        if (object.userData.structureId === structure.id) object.visible = false;
      });
      disableBoxes(structure.boxes);
      for (const nodeIndex of structure.navNodes) {
        const node = navNodes[nodeIndex];
        for (const neighborIndex of node.neighbors) {
          const neighbor = navNodes[neighborIndex];
          if (neighbor) neighbor.neighbors = neighbor.neighbors.filter(index => index !== nodeIndex);
        }
        node.neighbors.length = 0;
      }
      for (const ramp of structure.stairRamps) ramp.disabled = true;
      for (const opening of windowOpenings) if (opening.structureId === structure.id) opening.disabled = true;
      for (const light of structure.lights) light.visible = false;
      addRubblePieces(
        scene, structure.center.x, structure.baseY, structure.center.z,
        structure.width, structure.depth, Math.min(30, 12 + structure.height),
        structure.height, center, Math.min(18, maxDmg * 0.02),
        structure.baseY > 2.2 ? structure.baseY : 0
      );
      spawnFragments(
        new THREE.Vector3(structure.center.x, structure.baseY + structure.height * 0.35, structure.center.z),
        mats.rubbleMats[0], 16, 8
      );
    }

    // 2. ทำลายผนังอาคาร / สะพาน / คอนเทนเนอร์ / ซากรถ ตามสัดส่วนแรงระเบิด
    for (const d of destructibles) {
      if (d.destroyed || d.structure?.destroyed) continue;
      const dist = d.center.distanceTo(center);
      if (dist > radius + 5.0) continue;
      const dmg = maxDmg * Math.max(0.2, 1 - dist / (radius + 5.0));
      d.hp -= dmg;
      if (d.hp <= 0) {
        d.destroyed = true;
        d.group.visible = false;
        if (d.ruinedMesh) {
          d.ruinedMesh.visible = true;
          if (d.rubbleSpec && !d.ruinedMesh.userData.rubbleAdded) {
            const rubble = d.rubbleSpec;
            addRubblePieces(d.ruinedMesh, rubble.x, rubble.y, rubble.z, rubble.width, rubble.depth, rubble.count, 1.6, center, Math.min(8, maxDmg * 0.01), rubble.y);
            d.ruinedMesh.userData.rubbleAdded = true;
          }
        }
        disableBoxes(d.boxes);
        spawnFragments(d.center, d.type === 'wall' ? mats.rubbleMats[0] : mats.rubbleMats[1], 10, 14);
      }
    }

    // 3. ต้นไม้โดนระเบิด -> หักล้มตามทิศแรงระเบิด!
    for (const tr of breakableTrees) {
      if (tr.broken) continue;
      const dist = tr.pos.distanceTo(center);
      if (dist > radius + 3.0) continue;
      tr.hp -= maxDmg * (1 - dist / (radius + 3.0));
      if (tr.hp <= 0) {
        tr.broken = true;
        disableBoxes([tr.box]);
        const dir = tr.pos.clone().sub(center).setY(0).normalize();
        const axis = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
        fallingTrees.push({ mesh: tr.upper, axis, angle: 0, speed: 1.8 });
        spawnFragments(tr.pos, mats.barkMat, 5, 9);
        startFxLoop();
      }
    }
  }

  return {
    mapId: MAP_ID,
    mapName: MAP_NAME,
    mapHalf: MAP_HALF,
    dustMesh,
    skyMaterial: skyMat,
    sunRef,
    hemiRef,
    envTex,
    colliders,
    navNodes,
    flickeringLights,
    mapLights,
    stairRamps,
    windowOpenings,
    spawnPoints,
    supplyPoints,
    tankSpawnPoints,
    heightAt,
    applyExplosion
  };
}

export const buildAbandonedCityMap = buildMap1;