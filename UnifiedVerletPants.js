import * as THREE from 'three';
import { beginClothStep, sampleClothWind } from './WearableClothSystem.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const _obbLoc = V3(), _midTmp = V3(), _midBefore = V3(), _midDelta = V3();
const _windTmp = V3();

export class UnifiedVerletPants {
  constructor({ joints, prof, mat, root, parentGroup, style = 'cargo', baseHex = null, trimHex = 0x0f172a, renderOrder = 2 }) {
    this.joints = joints; this.prof = prof; this.root = root; this.clothRole = 'pants';
    this.isUnderwear = style === 'underwear';
    this.isShort = style === 'short' || this.isUnderwear;
    this.loose = (style === 'cargo' || style === 'reinforced') ? 0.015 : style === 'short' ? 0.009 : 0.0;
    this.skin = this.isUnderwear ? 0.011 : 0.016 + this.loose * 0.3;
    this.tetherScale = 1.0; this.init = false;
    this.windScale = this.isShort ? 0.07 : 0.22;
    this.time = Math.random() * 10;
    this._stepAccumulator = 0;
    this._rootInverse = new THREE.Matrix4();
    this._syncLocal = V3();
    this._prevHipsInv = new THREE.Matrix4(); this._hipsDelta = new THREE.Matrix4(); this._hipsReady = false;
    

    const WCOLS = 20, WROWS = 4, LCOLS = 16, LROWS = this.isShort ? 4 : 10, loose = this.loose;
    const restLocal = [], boneOwner = [], lowerBlend = [], tetherK = [], colMask = [], vertColor = [];
    const baseCol = new THREE.Color(baseHex ?? (style === 'cargo' ? 0x334155 : 0x1e293b)), trimCol = new THREE.Color(trimHex);
    const superPt = (a, rx, rz, p = 0.60) => {
      const sx = Math.sin(a), cz = Math.cos(a);
      return [Math.sign(sx) * Math.pow(Math.abs(sx), p) * rx, Math.sign(cz) * Math.pow(Math.abs(cz), p) * rz];
    };

    const vWaist = (r, c) => r * WCOLS + ((c % WCOLS + WCOLS) % WCOLS);
    for (let r = 0; r < WROWS; r++) {
      const t = r / (WROWS - 1), y = 0.092 - t * 0.138;
      const rx = prof.pelvisW * 0.52 + 0.022 + loose * 0.5 + (prof.gender === 'female' ? Math.sin(t * Math.PI) * 0.022 : 0);
      const rz = prof.pelvisD * 0.52 + 0.022 + loose * 0.5;
      for (let c = 0; c < WCOLS; c++) {
        const a = (c / WCOLS) * Math.PI * 2, [x, z] = superPt(a, rx, rz, r === 0 ? 0.74 : 0.58);
        restLocal.push(V3(x, y, z)); boneOwner.push('hips'); lowerBlend.push(0);
        tetherK.push(r === 0 ? 1.0 : 0.45 - t * 0.10); colMask.push(0);
        const col = baseCol.clone().multiplyScalar(c % 2 === 0 ? 0.95 : 1.0); if (r === 0) col.copy(trimCol);
        vertColor.push(col);
      }
    }

    const crotchStart = restLocal.length;
    const crotchZs = [-0.082, -0.042, 0.0, 0.042, 0.082], crotchYs = [-0.068, -0.072, -0.074, -0.072, -0.068];
    for (let i = 0; i < 5; i++) {
      restLocal.push(V3(0, crotchYs[i], crotchZs[i])); boneOwner.push('hips'); lowerBlend.push(0);
      tetherK.push(0.55); colMask.push(0); vertColor.push(baseCol.clone().multiplyScalar(0.88));
    }

    const ringR0 = [vWaist(3, 0), vWaist(3, 1), vWaist(3, 2), vWaist(3, 3), vWaist(3, 4), vWaist(3, 5),
                    vWaist(3, 6), vWaist(3, 7), vWaist(3, 8), vWaist(3, 9), vWaist(3, 10),
                    crotchStart, crotchStart + 1, crotchStart + 2, crotchStart + 3, crotchStart + 4];
    const ringL0 = [vWaist(3, 10), vWaist(3, 11), vWaist(3, 12), vWaist(3, 13), vWaist(3, 14), vWaist(3, 15),
                    vWaist(3, 16), vWaist(3, 17), vWaist(3, 18), vWaist(3, 19), vWaist(3, 0),
                    crotchStart + 4, crotchStart + 3, crotchStart + 2, crotchStart + 1, crotchStart];

    const ringR = [ringR0], ringL = [ringL0], restLegLower = new Map();
    root.updateMatrixWorld(true);
    joints.hipR.updateWorldMatrix(true, false); joints.kneeR.updateWorldMatrix(true, false);
    joints.hipL.updateWorldMatrix(true, false); joints.kneeL.updateWorldMatrix(true, false);
    const toKneeR = new THREE.Matrix4().copy(joints.kneeR.matrixWorld).invert().multiply(joints.hipR.matrixWorld);
    const toKneeL = new THREE.Matrix4().copy(joints.kneeL.matrixWorld).invert().multiply(joints.hipL.matrixWorld);

    const buildLegRows = (side, rings) => {
      const isR = side === 'R', toKnee = isR ? toKneeR : toKneeL;
      for (let lr = 1; lr <= LROWS; lr++) {
        const rowIds = []; let y, rad;
        if (this.isShort) {
          const k = lr / LROWS;
          y = -0.055 - k * (prof.thighL * (this.isUnderwear ? 0.28 : 0.48));
          rad = prof.thighR * (1 - 0.10 * k) + (this.isUnderwear ? 0.008 : 0.015) + loose * (1 + 0.35 * k);
        }
        else if (lr <= 4) { const k = lr / 4; y = -0.055 - k * (prof.thighL - 0.068); rad = prof.thighR * (1 - 0.14 * k) + 0.014 + loose; }
        else if (lr === 5) { y = -prof.thighL; rad = prof.shinR * 1.18 + 0.017 + loose; }
        else { const k = (lr - 5) / (LROWS - 5); y = -prof.thighL - k * (prof.shinL - 0.032); rad = prof.shinR * (1.02 - 0.16 * k) + 0.014 + loose * (1 + 0.55 * k); }
        for (let k = 0; k < LCOLS; k++) {
          const ang = isR ? (k <= 10 ? (k / 10) * Math.PI : Math.PI + ((k - 10) / 6) * Math.PI) : (k <= 10 ? Math.PI + (k / 10) * Math.PI : ((k - 10) / 6) * Math.PI);
          const pt = V3(Math.sin(ang) * rad, y, Math.cos(ang) * rad), idx = restLocal.length;
          restLocal.push(pt); boneOwner.push(side);
          const lb = this.isShort ? 0 : clamp((lr - 4) / 3, 0, 1); lowerBlend.push(lb);
          if (lb > 0) restLegLower.set(idx, pt.clone().applyMatrix4(toKnee));
          const tFrac = lr / LROWS;
          tetherK.push(this.isShort ? 0.34 * (1 - tFrac) + 0.14 : (loose > 0 ? 0.36 - tFrac * 0.20 : 0.40 - tFrac * 0.06));
          colMask.push(isR ? 1 : 2);
          const col = baseCol.clone().multiplyScalar(k % 2 === 0 ? 0.94 : 1.0); if (lr === LROWS) col.copy(trimCol);
          vertColor.push(col); rowIds.push(idx);
        }
        rings.push(rowIds);
      }
    };
    buildLegRows('R', ringR); buildLegRows('L', ringL);

    this.restLocal = restLocal; this.boneOwner = boneOwner; this.lowerBlend = lowerBlend;
    this.restLegLower = restLegLower; this.tetherK = tetherK; this.colMask = colMask;
    this.pinnedCount = WCOLS;

    const totalPts = restLocal.length;
    this.pts = Array.from({ length: totalPts }, () => V3());
    this.old = Array.from({ length: totalPts }, () => V3());
    this.tgtW = Array.from({ length: totalPts }, () => V3());

    const indices = [], edgeSet = new Set(), edges = [], constraints = [];
    const addEdge = (a, b, stretch, compress, elastic = true) => {
      const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * 2048 + hi;
      if (edgeSet.has(key)) return; edgeSet.add(key);
      const d = this._restToWorldAtInit(a).distanceTo(this._restToWorldAtInit(b));
      if (d < 1e-4) return;
      constraints.push({ a, b, d, stretch, compress, elastic }); edges.push([a, b]);
    };
    const addQuad = (a, b, c0, d, stV = 0.90, cmV = 0.24, stH = 0.80, cmH = 0.26) => {
      indices.push(a, c0, b, b, c0, d);
      addEdge(a, c0, stV, cmV, true); addEdge(b, d, stV, cmV, true);
      addEdge(a, b, stH, cmH, true); addEdge(c0, d, stH, cmH, true);
      addEdge(a, d, 0.26, 0.04, false); addEdge(b, c0, 0.26, 0.04, false);
    };
    for (let r = 0; r < WROWS - 1; r++) for (let c = 0; c < WCOLS; c++) { const c1 = (c + 1) % WCOLS; addQuad(vWaist(r, c), vWaist(r, c1), vWaist(r + 1, c), vWaist(r + 1, c1), 0.90, 0.55, 0.82, 0.30); }
    for (const rings of [ringR, ringL]) for (let lr = 0; lr < rings.length - 1; lr++) for (let k = 0; k < LCOLS; k++) { const k1 = (k + 1) % LCOLS; addQuad(rings[lr][k], rings[lr][k1], rings[lr + 1][k], rings[lr + 1][k1], 0.90, 0.22, 0.80, 0.26); }
    for (const rings of [ringR, ringL]) for (let lr = 0; lr < rings.length - 2; lr++) for (let k = 0; k < LCOLS; k++) addEdge(rings[lr][k], rings[lr + 2][k], 0.05, 0.03, false);

    this.edges = edges; this.constraints = constraints;
    this.posAttr = new THREE.BufferAttribute(new Float32Array(totalPts * 3), 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', this.posAttr);
    const colArr = new Float32Array(totalPts * 3);
    for (let i = 0; i < totalPts; i++) { colArr[i * 3] = vertColor[i].r; colArr[i * 3 + 1] = vertColor[i].g; colArr[i * 3 + 2] = vertColor[i].b; }
    this.geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    this.geo.setIndex(indices);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder; parentGroup.add(this.mesh);
  }

  _restToWorldAtInit(i) {
    const own = this.boneOwner[i], bone = own === 'hips' ? this.joints.hips : own === 'R' ? this.joints.hipR : this.joints.hipL;
    return this.restLocal[i].clone().applyMatrix4(bone.matrixWorld);
  }

  _computeTargets() {
    const j = this.joints;
    j.hips.updateWorldMatrix(true, false);
    j.hipR.updateWorldMatrix(true, false);
    j.hipL.updateWorldMatrix(true, false);
    j.kneeR.updateWorldMatrix(true, false);
    j.kneeL.updateWorldMatrix(true, false);
    const mwHips = j.hips.matrixWorld, mwHR = j.hipR.matrixWorld, mwHL = j.hipL.matrixWorld;
    const mwKR = j.kneeR.matrixWorld, mwKL = j.kneeL.matrixWorld;
    const tmp = V3();

    for (let i = 0; i < this.pts.length; i++) {
      const owner = this.boneOwner[i];
      if (owner === 'hips') {
        this.tgtW[i].copy(this.restLocal[i]).applyMatrix4(mwHips);
      } else {
        const hipMatrix = owner === 'R' ? mwHR : mwHL;
        const kneeMatrix = owner === 'R' ? mwKR : mwKL;
        this.tgtW[i].copy(this.restLocal[i]).applyMatrix4(hipMatrix);
        const blend = this.lowerBlend[i];
        if (blend > 0) {
          tmp.copy(this.restLegLower.get(i)).applyMatrix4(kneeMatrix);
          this.tgtW[i].lerp(tmp, blend);
        }
      }
    }
    return mwHips;
  }

  snapToPose() {
    this.root.updateMatrixWorld(true);
    const hipsMatrix = this._computeTargets();
    for (let i = 0; i < this.pts.length; i++) {
      this.pts[i].copy(this.tgtW[i]);
      this.old[i].copy(this.tgtW[i]);
    }
    this._prevHipsInv.copy(hipsMatrix).invert();
    this._hipsReady = true;
    this.init = true;
    this.syncVisuals();
  }

  addImpulse(ix, iy, iz) { for (let i = this.pinnedCount; i < this.pts.length; i++) { this.old[i].x -= ix * 0.010; this.old[i].y -= iy * 0.010; this.old[i].z -= iz * 0.010; } }

  step(dt, spheres = [], floorY = 0, bodyOBBs = []) {
    const accumulatedDt = beginClothStep(this, dt);
    if (accumulatedDt === null) return false;
    dt = accumulatedDt;
    const j = this.joints;
    const floorAt = (x, z) => {
      const height = typeof floorY === 'function' ? floorY(x, z) : floorY;
      return Number.isFinite(height) ? height : 0;
    };
    j.hips.updateWorldMatrix(true, false); j.hipR.updateWorldMatrix(true, false); j.hipL.updateWorldMatrix(true, false);
    j.kneeR.updateWorldMatrix(true, false); j.kneeL.updateWorldMatrix(true, false);
    const mwHips = j.hips.matrixWorld, mwHR = j.hipR.matrixWorld, mwHL = j.hipL.matrixWorld, mwKR = j.kneeR.matrixWorld, mwKL = j.kneeL.matrixWorld;

    if (this.init && this._hipsReady) {
      this._hipsDelta.multiplyMatrices(mwHips, this._prevHipsInv);
      for (let i = 0; i < this.pts.length; i++) { this.pts[i].applyMatrix4(this._hipsDelta); this.old[i].applyMatrix4(this._hipsDelta); }
    }
    this._prevHipsInv.copy(mwHips).invert(); this._hipsReady = true;

    const tmpV = V3();
    for (let i = 0; i < this.pts.length; i++) {
      const own = this.boneOwner[i];
      if (own === 'hips') this.tgtW[i].copy(this.restLocal[i]).applyMatrix4(mwHips);
      else {
        const mh = own === 'R' ? mwHR : mwHL, mk = own === 'R' ? mwKR : mwKL;
        this.tgtW[i].copy(this.restLocal[i]).applyMatrix4(mh);
        const lb = this.lowerBlend[i];
        if (lb > 0) { tmpV.copy(this.restLegLower.get(i)).applyMatrix4(mk); this.tgtW[i].lerp(tmpV, lb); }
      }
    }

    const sWaist = [], sLegR = [], sLegL = [], hipsOBB = bodyOBBs.find((b) => b.tag === 'hips');
    for (const sp of spheres) {
      if (sp.tag === 'tightPelvis' || sp.tag === 'tightWaist') sWaist.push(sp);
      else if (sp.tag === 'legR') sLegR.push(sp);
      else if (sp.tag === 'legL') sLegL.push(sp);
    }
    const sk = this.skin;
    const collidePointMask = (p, mask, fl) => {
      const list = mask === 0 ? sWaist : mask === 1 ? sLegR : sLegL;
      for (let k = 0; k < list.length; k++) {
        const sp = list[k], c = sp.c, r = sp.r + sk, dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-5) { const k2 = r / d; p.set(c.x + dx * k2, c.y + dy * k2, c.z + dz * k2); } else p.set(c.x, c.y + r, c.z);
      }
      if (mask === 0 && hipsOBB) {
        _obbLoc.copy(p).applyMatrix4(hipsOBB.invMat);
        const c = hipsOBB.center, h = hipsOBB.half, hx = h.x + sk, hy = h.y + sk, hz = h.z + sk;
        const dx = _obbLoc.x - c.x, dy = _obbLoc.y - c.y, dz = _obbLoc.z - c.z;
        const px = hx - Math.abs(dx), py = hy - Math.abs(dy), pz = hz - Math.abs(dz);
        if (px > 0 && py > 0 && pz > 0) {
          if (px <= pz) _obbLoc.x = c.x + (dx >= 0 ? hx : -hx); else _obbLoc.z = c.z + (dz >= 0 ? hz : -hz);
          p.copy(_obbLoc).applyMatrix4(hipsOBB.mat);
        }
      }
      if (p.y < fl) p.y = fl;
    };

    const pushCollisions = (includeMidpoints = true) => {
      for (let i = this.pinnedCount; i < this.pts.length; i++) {
        const p = this.pts[i], fl = floorAt(p.x, p.z) + 0.018; collidePointMask(p, this.colMask[i], fl);
        if (p.y <= fl) { this.old[i].y = p.y; this.old[i].x += (p.x - this.old[i].x) * 0.25; this.old[i].z += (p.z - this.old[i].z) * 0.25; }
      }
      if (includeMidpoints) {
        for (const [ia, ib] of this.edges) {
          const fa = ia >= this.pinnedCount ? 1 : 0, fb = ib >= this.pinnedCount ? 1 : 0, free = fa + fb;
          if (!free) continue;
          const pa = this.pts[ia], pb = this.pts[ib];
          _midTmp.set((pa.x + pb.x) * 0.5, (pa.y + pb.y) * 0.5, (pa.z + pb.z) * 0.5); _midBefore.copy(_midTmp);
          collidePointMask(_midTmp, Math.max(this.colMask[ia], this.colMask[ib]), -1e9);
          _midDelta.subVectors(_midTmp, _midBefore);
          if (_midDelta.lengthSq() > 1e-10) { _midDelta.multiplyScalar((2 / free) * 0.78); if (fa) pa.add(_midDelta); if (fb) pb.add(_midDelta); }
        }
      }
      for (let i = this.pinnedCount; i < this.pts.length; i++) { const p = this.pts[i]; collidePointMask(p, this.colMask[i], floorAt(p.x, p.z) + 0.018); }
    };

    if (!this.init || this.tgtW[0].distanceTo(this.pts[0]) > 1.8) {
      for (let i = 0; i < this.pts.length; i++) { this.pts[i].copy(this.tgtW[i]); this.old[i].copy(this.tgtW[i]); }
      pushCollisions(); for (let i = 0; i < this.pts.length; i++) this.old[i].copy(this.pts[i]);
      this.init = true; return true;
    }

    const sub = 3, iters = 6, h = dt / sub, gStep = -9.81 * h * h, drag = Math.exp(-2.8 * h), maxS = 1.55, el = 0.85;
    for (let s = 0; s < sub; s++) {
      this.time += h;
      for (let c = 0; c < this.pinnedCount; c++) {
        this.pts[c].copy(this.tgtW[c]);
        const pinFl = floorAt(this.pts[c].x, this.pts[c].z) + 0.022;
        if (this.pts[c].y < pinFl) this.pts[c].y = pinFl;
        this.old[c].copy(this.pts[c]);
      }
      for (let i = this.pinnedCount; i < this.pts.length; i++) {
        const p = this.pts[i], o = this.old[i];
        let vx = (p.x - o.x) * drag, vy = (p.y - o.y) * drag, vz = (p.z - o.z) * drag;
        const vl = Math.hypot(vx, vy, vz); if (vl > 0.08) { const k = 0.08 / vl; vx *= k; vy *= k; vz *= k; }
        sampleClothWind(this.time, p, _windTmp);
        o.copy(p);
        p.x += vx + _windTmp.x * h * h * this.windScale;
        p.y += vy + gStep + _windTmp.y * h * h * this.windScale;
        p.z += vz + _windTmp.z * h * h * this.windScale;
      }
      if (this.tetherScale > 0) {
        for (let i = this.pinnedCount; i < this.pts.length; i++) {
          const k = Math.min(0.85, this.tetherK[i] * this.tetherScale); if (k <= 0) continue;
          const p = this.pts[i], o = this.old[i], g = this.tgtW[i];
          const dx = (g.x - p.x) * k, dy = (g.y - p.y) * k, dz = (g.z - p.z) * k;
          p.x += dx; p.y += dy; p.z += dz; o.x += dx * 0.85; o.y += dy * 0.85; o.z += dz * 0.85;
        }
      }
      for (let it = 0; it < iters; it++) {
        for (let c = 0; c < this.pinnedCount; c++) this.pts[c].copy(this.tgtW[c]);
        for (const con of this.constraints) {
          if (con.b < this.pinnedCount) continue;
          const pa = this.pts[con.a], pb = this.pts[con.b];
          const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z, len = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (len < 1e-5) continue;
          const ratio = len / Math.max(1e-4, con.d); let target = con.d, stiff;
          if (len >= con.d) { if (ratio > maxS) { target = con.d * maxS; stiff = 1; } else { stiff = con.stretch; if (con.elastic) { const t = Math.min(1, (ratio - 1) / (maxS - 1)); stiff *= 1 - el * (1 - t * t); } } }
          else stiff = con.compress;
          const diff = ((len - target) / len) * stiff;
          if (con.a < this.pinnedCount) pb.set(pb.x - dx * diff, pb.y - dy * diff, pb.z - dz * diff);
          else { const hd = diff * 0.5; pa.set(pa.x + dx * hd, pa.y + dy * hd, pa.z + dz * hd); pb.set(pb.x - dx * hd, pb.y - dy * hd, pb.z - dz * hd); }
        }
        if (it & 1) pushCollisions(it === iters - 1);
      }
    }
    return true;
  }
  syncVisuals() {
    const invRoot = this._rootInverse.copy(this.root.matrixWorld).invert();
    const loc = this._syncLocal, arr = this.posAttr.array;
    for (let i = 0; i < this.pts.length; i++) {
      loc.copy(this.pts[i]).applyMatrix4(invRoot);
      const offset = i * 3;
      arr[offset] = loc.x; arr[offset + 1] = loc.y; arr[offset + 2] = loc.z;
    }
    this.posAttr.needsUpdate = true; this.geo.computeVertexNormals();
  }
}

export function createWearablePants({ joints, prof, mat, root, parentGroup, style = 'cargo', baseHex = null, trimHex = 0x0f172a, renderOrder = 2, castShadow = true }) {
  const pantsMat = mat.clone();
  pantsMat.color.set(0xffffff);
  pantsMat.vertexColors = true;
  pantsMat.side = THREE.DoubleSide;
  pantsMat.polygonOffset = true;
  pantsMat.polygonOffsetFactor = -2;
  pantsMat.polygonOffsetUnits = -2;
  const pants = new UnifiedVerletPants({ joints, prof, mat: pantsMat, root, parentGroup, style, baseHex, trimHex, renderOrder });
  pants.mesh.castShadow = castShadow;
  return pants;
}
