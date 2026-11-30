import * as THREE from 'three';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

const _obbLoc = V3();
const _midTmp = V3();
const _midBefore = V3();
const _midDelta = V3();
const _windTmp = V3();
const _toLowerMat = new THREE.Matrix4();
const _bustWorldTmp = V3();
const CLOTH_STEP_INTERVAL = 1 / 60;

export function beginClothStep(solver, dt, forceStep = false) {
  if (forceStep) {
    solver._stepAccumulator = 0;
    return dt;
  }
  if (solver.init) {
    solver._stepAccumulator += dt;
    if (solver._stepAccumulator < CLOTH_STEP_INTERVAL) return null;
    dt = solver._stepAccumulator;
    solver._stepAccumulator = 0;
  } else {
    solver._stepAccumulator = 0;
  }
  return dt;
}

const clothWind = {
  enabled: true,
  strength: 5.5,
  directionX: 0.24,
  directionZ: -0.97
};

const CLOTH_WIND_ROLE_SCALE = {
  coat: 0.9,
  skirt: 1.0,
  pants: 0.22,
  sleeve: 0.035,
  bodysuit: 0.035,
  other: 0.1
};

export function setClothWind(options = {}) {
  if (options.enabled !== undefined) {
    if (typeof options.enabled !== 'boolean') throw new TypeError('Cloth wind enabled must be a boolean.');
    clothWind.enabled = options.enabled;
  }
  if (options.strength !== undefined) {
    if (!Number.isFinite(options.strength) || options.strength < 0) throw new RangeError('Cloth wind strength must be a finite non-negative number.');
    clothWind.strength = options.strength;
  }
  if (options.directionX !== undefined || options.directionZ !== undefined) {
    const x = options.directionX === undefined ? clothWind.directionX : options.directionX;
    const z = options.directionZ === undefined ? clothWind.directionZ : options.directionZ;
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.hypot(x, z) < 1e-5) {
      throw new RangeError('Cloth wind direction must be a finite non-zero vector.');
    }
    const length = Math.hypot(x, z);
    clothWind.directionX = x / length;
    clothWind.directionZ = z / length;
  }
}

export function sampleClothWind(time, position, out) {
  if (!clothWind.enabled || clothWind.strength === 0) return out.set(0, 0, 0);
  const phase = time * 0.55 + position.x * 0.17 + position.z * 0.11;
  const gust = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(phase));
  const sway = Math.sin(time * 0.22 + position.y * 0.35) * 0.12;
  const strength = clothWind.strength * gust;
  return out.set(
    (clothWind.directionX + sway * clothWind.directionZ) * strength,
    strength * 0.08,
    (clothWind.directionZ - sway * clothWind.directionX) * strength
  );
}

export const BUST_SQUASH_CENTER = V3(0, -0.008, -0.050);

function mkMesh(geo, mat, x = 0, y = 0, z = 0, castShadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  return m;
}

export function createClothMaterial(polygonOffsetFactor = -1, roughness = 0.88, bumpMap = null) {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness,
    metalness: 0.02,
    bumpMap,
    bumpScale: bumpMap ? 0.026 : 0,
    side: THREE.DoubleSide,
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor,
    polygonOffsetUnits: polygonOffsetFactor
  });
}

// ============================================================================
// 1. VerletClothSheet (รองรับ 2 กระดูก + OBB Filtering + RenderOrder + snapToPose)
// ============================================================================
export class VerletClothSheet {
  constructor({
    anchorBone,
    lowerBone = null,
    lowerStart = 0.55,
    lowerEnd = 1.0,
    pinsLocal = null,
    restFn = null,
    cols,
    rows,
    rowHeight = 0.04,
    flareOut = 0.005,
    closedLoop = false,
    mat,
    root,
    parentGroup,
    castShadow = true,
    damping = 1.65,
    airDrag = null,
    flutter = 0.18,
    stretchV = 0.94,
    compressV = 0.65,
    stretchH = 0.78,
    compressH = 0.05,
    shearStretch = 0.20,
    shearCompress = 0.03,
    bendV = 0.06,
    bendH = 0.03,
    elasticity = 0.6,
    maxStretch = 1.28,
    skin = 0.012,
    maxMove = 0.08,
    maxSpeed = 3.5,
    collide = null,
    collideBoxes = false,
    tether = null,
    pleatDepth = 0,
    liftScale = 1,
    colorFn = null,
    clothRole = 'other',
    windScale = null,
    renderOrder = 0
  }) {
    this.anchorBone = anchorBone;
    this.lowerBone = lowerBone;
    this.pinsLocal = pinsLocal ? pinsLocal.map((p) => p.clone()) : [];
    this.cols = cols;
    this.rows = rows;
    this.rowHeight = rowHeight;
    this.flareOut = flareOut;
    this.closedLoop = closedLoop;
    this.root = root;
    this.clothRole = clothRole;
    this.windScale = windScale ?? CLOTH_WIND_ROLE_SCALE[clothRole] ?? CLOTH_WIND_ROLE_SCALE.other;
    this.baseSkin = skin;
    this.damping = airDrag != null ? clamp((1 - airDrag) * 24, 3.2, 7.0) : clamp(damping, 3.2, 7.0);
    this.flutter = flutter * 0.35;
    this.elasticity = clamp(elasticity, 0, 0.9);
    this.maxStretch = Math.max(1.05, maxStretch);
    this.skin = skin;
    this.maxMove = maxMove;
    this.maxSpeed = maxSpeed;
    this.collide = collide;
    this.collideBoxes = collideBoxes;
    this.liftScale = liftScale * 0.25;
    this.tetherScale = 1;

    this._fbuf = null;
    this._sp = null;
    this._prevC = null;
    this._pinW = Array.from({ length: cols }, () => V3());
    this._tmpLower = V3();
    this._prevAnchorInverse = new THREE.Matrix4();
    this._anchorDelta = new THREE.Matrix4();
    this._anchorFrameReady = false;
    this._stepAccumulator = 0;
    this._rootInverse = new THREE.Matrix4();
    this._syncLocal = V3();
    this.init = false;
    this.time = Math.random() * 10;

    const totalPts = cols * rows;
    this.pts = Array.from({ length: totalPts }, () => V3());
    this.old = Array.from({ length: totalPts }, () => V3());
    this.constraints = [];

    const rest = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (restFn) {
          const pt = restFn(r, c, rows, cols);
          rest.push(pt);
          if (r === 0 && !pinsLocal) this.pinsLocal.push(pt.clone());
        } else {
          const pin = this.pinsLocal[c];
          const radial = V3(pin.x, 0, pin.z);
          if (radial.lengthSq() > 1e-5) radial.normalize();
          else radial.set(0, 0, 1);
          const pl = pleatDepth > 0 ? (c % 2 === 0 ? 1 : -1) * pleatDepth * (r / Math.max(1, rows - 1)) : 0;
          rest.push(pin.clone().addScaledVector(radial, r * flareOut + pl).add(V3(0, -r * rowHeight, 0)));
        }
      }
    }
    this.restLocal = rest;

    this.restLowerLocal = null;
    this._lowerBlend = null;
    if (lowerBone) {
      root.updateMatrixWorld(true);
      anchorBone.updateWorldMatrix(true, false);
      lowerBone.updateWorldMatrix(true, false);
      _toLowerMat.copy(lowerBone.matrixWorld).invert().multiply(anchorBone.matrixWorld);
      this.restLowerLocal = rest.map((p) => p.clone().applyMatrix4(_toLowerMat));
      this._lowerBlend = new Float32Array(totalPts);
      const span = Math.max(0.01, lowerEnd - lowerStart);
      for (let r = 0; r < rows; r++) {
        const t = clamp((r / Math.max(1, rows - 1) - lowerStart) / span, 0, 1);
        for (let c = 0; c < cols; c++) this._lowerBlend[r * cols + c] = t;
      }
    }

    this._tgtW = rest.map(() => V3());
    this._tetherK = new Float32Array(totalPts);
    if (tether) {
      const curve = tether.curve ?? 2;
      for (let r = 0; r < rows; r++) {
        const t = r / Math.max(1, rows - 1);
        const k = tether.top * Math.pow(1 - t, curve) + tether.bottom * t;
        for (let c = 0; c < cols; c++) this._tetherK[r * cols + c] = k;
      }
    }
    this._hasTether = !!tether;

    const idx = (r, c) => r * cols + ((c % cols + cols) % cols);
    const addC = (a, b, stretch, compress, minRatio = 0.0, elastic = false) =>
      this.constraints.push({ a, b, d: rest[a].distanceTo(rest[b]), stretch, compress, minRatio, elastic });

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (r < rows - 1) addC(idx(r, c), idx(r + 1, c), stretchV, compressV, 0.0, true);
        if (r < rows - 2) addC(idx(r, c), idx(r + 2, c), bendV, bendV * 0.5);
        if (closedLoop || c < cols - 1) {
          addC(idx(r, c), idx(r, c + 1), stretchH, compressH, 0.50, true);
          if (r < rows - 1) {
            addC(idx(r, c), idx(r + 1, c + 1), shearStretch, shearCompress);
            addC(idx(r, c + 1), idx(r + 1, c), shearStretch, shearCompress);
          }
        }
        if (closedLoop || c < cols - 2) addC(idx(r, c), idx(r, c + 2), bendH, bendH * 0.4);
      }
    }

    const indices = [];
    for (let r = 0; r < rows - 1; r++) {
      const maxC = closedLoop ? cols : cols - 1;
      for (let c = 0; c < maxC; c++) {
        const a = idx(r, c), b = idx(r, c + 1), c0 = idx(r + 1, c), d = idx(r + 1, c + 1);
        indices.push(a, c0, b, b, c0, d);
      }
    }

    this.posAttr = new THREE.BufferAttribute(new Float32Array(totalPts * 3), 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', this.posAttr);
    if (colorFn) {
      const col = new Float32Array(totalPts * 3);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const k = colorFn(r, c, rows, cols), o = (r * cols + c) * 3;
          col[o] = k.r; col[o + 1] = k.g; col[o + 2] = k.b;
        }
      }
      this.geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    this.geo.setIndex(indices);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.castShadow = castShadow;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    parentGroup.add(this.mesh);
  }

  addImpulse(ix, iy, iz) {
    for (let i = this.cols; i < this.pts.length; i++) {
      const r = Math.floor(i / this.cols);
      const k = (r / Math.max(1, this.rows - 1)) * 0.016;
      this.old[i].x -= ix * k;
      this.old[i].y -= iy * k;
      this.old[i].z -= iz * k;
    }
  }

  _computeTargets(anchorWorld) {
    if (this.lowerBone) {
      this.lowerBone.updateWorldMatrix(true, false);
      const lmw = this.lowerBone.matrixWorld;
      for (let i = 0; i < this.pts.length; i++) {
        this._tgtW[i].copy(this.restLocal[i]).applyMatrix4(anchorWorld);
        const b = this._lowerBlend[i];
        if (b > 0) {
          this._tmpLower.copy(this.restLowerLocal[i]).applyMatrix4(lmw);
          this._tgtW[i].lerp(this._tmpLower, b);
        }
      }
    } else {
      for (let i = 0; i < this.pts.length; i++) {
        this._tgtW[i].copy(this.restLocal[i]).applyMatrix4(anchorWorld);
      }
    }
  }

  snapToPose() {
    this.anchorBone.updateWorldMatrix(true, false);
    const anchorWorld = this.anchorBone.matrixWorld;
    this._computeTargets(anchorWorld);
    for (let i = 0; i < this.pts.length; i++) {
      this.pts[i].copy(this._tgtW[i]);
      this.old[i].copy(this._tgtW[i]);
    }
    this._prevAnchorInverse.copy(anchorWorld).invert();
    this._anchorFrameReady = true;
    this.init = true;
    this.syncVisuals();
  }

  _syncSpheres(src, t) {
    const n = src.length;
    if (!this._sp || this._sp.length !== n) {
      this._sp = src.map((sp) => ({ c: sp.c.clone(), r: sp.r + this.skin }));
      this._prevC = src.map((sp) => sp.c.clone());
    }
    for (let k = 0; k < n; k++) {
      this._sp[k].c.lerpVectors(this._prevC[k], src[k].c, t);
      this._sp[k].r = src[k].r + this.skin;
    }
  }

  _rememberSpheres(src) {
    for (let k = 0; k < src.length; k++) this._prevC[k].copy(src[k].c);
  }

  _filterSpheres(src) {
    if (!this.collide) return src;
    if (!this._fbuf) this._fbuf = [];
    let n = 0;
    for (let k = 0; k < src.length; k++) {
      const s = this.collide[src[k].tag];
      if (!s) continue;
      const e = this._fbuf[n] || (this._fbuf[n] = { c: null, r: 0 });
      e.c = src[k].c;
      e.r = src[k].r * s;
      n++;
    }
    this._fbuf.length = n;
    return this._fbuf;
  }

  step(dt, collisionSpheres = [], floorY = 0, bodyOBBs = [], forceStep = false) {
    const accumulatedDt = beginClothStep(this, dt, forceStep);
    if (accumulatedDt === null) return false;
    dt = accumulatedDt;
    collisionSpheres = this._filterSpheres(collisionSpheres);
    this.anchorBone.updateWorldMatrix(true, false);
    const anchorWorld = this.anchorBone.matrixWorld;
    if (this.init && this._anchorFrameReady) {
      this._anchorDelta.multiplyMatrices(anchorWorld, this._prevAnchorInverse);
      for (let i = 0; i < this.pts.length; i++) {
        this.pts[i].applyMatrix4(this._anchorDelta);
        this.old[i].applyMatrix4(this._anchorDelta);
      }
    }
    this._prevAnchorInverse.copy(anchorWorld).invert();
    this._anchorFrameReady = true;

    const cols = this.cols;
    for (let c = 0; c < cols; c++) this._pinW[c].copy(this.pinsLocal[c]).applyMatrix4(anchorWorld);
    const pin0W = this._pinW[0];
    if (this._hasTether) this._computeTargets(anchorWorld);

    const floorAt = (x, z) => {
      const fy = typeof floorY === 'function' ? floorY(x, z) : floorY;
      return Number.isFinite(fy) ? fy : 0;
    };

    this._syncSpheres(collisionSpheres, 1);
    const cbSpec = this.collideBoxes;
    const boxCheckAll = cbSpec === true;

    const collidePoint = (p, fl) => {
      const sps = this._sp;
      for (let k = 0; k < sps.length; k++) {
        const sp = sps[k], c = sp.c, r = sp.r;
        const dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-5) { const k2 = r / d; p.set(c.x + dx * k2, c.y + dy * k2, c.z + dz * k2); }
        else p.set(c.x, c.y + r, c.z);
        if (p.y < fl) {
          const dyf = fl - c.y, rh2 = r * r - dyf * dyf, hl = Math.hypot(dx, dz);
          if (rh2 > 0 && hl > 1e-5) {
            const k3 = Math.sqrt(rh2) / hl;
            p.x = c.x + dx * k3;
            p.z = c.z + dz * k3;
          }
          p.y = fl;
        }
      }
      if (cbSpec && bodyOBBs.length) {
        const sk = this.skin;
        for (let bIdx = 0; bIdx < bodyOBBs.length; bIdx++) {
          const b = bodyOBBs[bIdx];
          const match = boxCheckAll || cbSpec[b.tag] || (b.isForearm && cbSpec.forearm);
          if (!match) continue;
          _obbLoc.copy(p).applyMatrix4(b.invMat);
          const c = b.center, h = b.half, hx = h.x + sk, hy = h.y + sk, hz = h.z + sk;
          const dx = _obbLoc.x - c.x, dy = _obbLoc.y - c.y, dz = _obbLoc.z - c.z;
          const px = hx - Math.abs(dx), py = hy - Math.abs(dy), pz = hz - Math.abs(dz);
          if (px > 0 && py > 0 && pz > 0) {
            const yBias = b.yBias !== undefined ? b.yBias : (Math.abs(dy) < h.y * 0.72 ? 0.09 : 0.0);
            if (px <= pz && px <= py + yBias) _obbLoc.x = c.x + (dx >= 0 ? hx : -hx);
            else if (pz <= py + yBias) _obbLoc.z = c.z + (dz >= 0 ? hz : -hz);
            else _obbLoc.y = c.y + (dy >= 0 ? hy : -hy);
            p.copy(_obbLoc).applyMatrix4(b.mat);
            if (p.y < fl) p.y = fl;
          }
        }
      }
    };

    const pushMid = (ia, ib, ic, id) => {
      const quad = ic >= 0, pa = this.pts[ia], pb = this.pts[ib];
      if (quad) {
        const pc = this.pts[ic], pd = this.pts[id];
        _midTmp.set((pa.x + pb.x + pc.x + pd.x) * 0.25, (pa.y + pb.y + pc.y + pd.y) * 0.25, (pa.z + pb.z + pc.z + pd.z) * 0.25);
      } else {
        _midTmp.set((pa.x + pb.x) * 0.5, (pa.y + pb.y) * 0.5, (pa.z + pb.z) * 0.5);
      }
      let free = (ia >= cols ? 1 : 0) + (ib >= cols ? 1 : 0);
      if (quad) free += (ic >= cols ? 1 : 0) + (id >= cols ? 1 : 0);
      if (free === 0) return;
      _midBefore.copy(_midTmp);
      collidePoint(_midTmp, -1e9);
      _midDelta.subVectors(_midTmp, _midBefore);
      if (_midDelta.lengthSq() < 1e-10) return;
      _midDelta.multiplyScalar(((quad ? 4 : 2) / free) * 0.78);
      if (ia >= cols) pa.add(_midDelta);
      if (ib >= cols) pb.add(_midDelta);
      if (quad) {
        if (ic >= cols) this.pts[ic].add(_midDelta);
        if (id >= cols) this.pts[id].add(_midDelta);
      }
    };

    const maxC = this.closedLoop ? cols : cols - 1;
    const pushOutCollisions = (includeMidpoints = true) => {
      const n = this.pts.length;
      for (let i = cols; i < n; i++) {
        const p = this.pts[i], fl = floorAt(p.x, p.z) + 0.018;
        collidePoint(p, fl);
        if (p.y < fl) {
          p.y = fl;
          this.old[i].y = p.y;
          this.old[i].x += (p.x - this.old[i].x) * 0.25;
          this.old[i].z += (p.z - this.old[i].z) * 0.25;
        }
      }
      if (!includeMidpoints) return;
      for (let r = 0; r < this.rows - 1; r++) for (let c = 0; c < cols; c++) pushMid(r * cols + c, (r + 1) * cols + c, -1, -1);
      for (let r = 1; r < this.rows; r++) for (let c = 0; c < maxC; c++) pushMid(r * cols + c, r * cols + ((c + 1) % cols), -1, -1);
      for (let r = 0; r < this.rows - 1; r++) {
        for (let c = 0; c < maxC; c++) {
          const c1 = (c + 1) % cols;
          pushMid(r * cols + c, r * cols + c1, (r + 1) * cols + c, (r + 1) * cols + c1);
        }
      }
      for (let i = cols; i < n; i++) collidePoint(this.pts[i], floorAt(this.pts[i].x, this.pts[i].z) + 0.018);
    };

    if (!this.init || pin0W.distanceTo(this.pts[0]) > 1.8) {
      this._computeTargets(anchorWorld);
      for (let i = 0; i < this.pts.length; i++) {
        const p = this._tgtW[i];
        const fl = floorAt(p.x, p.z) + 0.018;
        if (p.y < fl) p.y = fl;
        this.pts[i].copy(p);
        this.old[i].copy(p);
      }
      this._rememberSpheres(collisionSpheres);
      this._syncSpheres(collisionSpheres, 1);
      pushOutCollisions();
      for (let i = 0; i < this.pts.length; i++) this.old[i].copy(this.pts[i]);
      this.init = true;
      return true;
    }

    const sub = 3, iters = 6, h = dt / sub, gStep = -9.81 * h * h, drag = Math.exp(-this.damping * h);
    const invH = 1 / Math.max(1e-4, h), maxS = this.maxStretch, el = this.elasticity;
    const maxMove = this.maxMove, maxSpeed = this.maxSpeed;

    for (let s = 0; s < sub; s++) {
      this.time += h;
      this._syncSpheres(collisionSpheres, (s + 1) / sub);
      for (let c = 0; c < cols; c++) {
        this.pts[c].copy(this._pinW[c]);
        this.old[c].copy(this._pinW[c]);
      }
      for (let i = cols; i < this.pts.length; i++) {
        const p = this.pts[i], o = this.old[i];
        let vx = (p.x - o.x) * drag, vy = (p.y - o.y) * drag, vz = (p.z - o.z) * drag;
        const vl = Math.hypot(vx, vy, vz), speed = Math.min(vl * invH, maxSpeed), maxTravel = Math.min(maxMove, maxSpeed * h);
        if (vl > maxTravel) { const k = maxTravel / vl; vx *= k; vy *= k; vz *= k; }
        const moveFactor = clamp((speed - 0.22) * 0.14, 0, 0.45);
        const col = i % cols, row = Math.floor(i / cols), rowFactor = row / Math.max(1, this.rows - 1);
        const waveX = Math.sin(this.time * 8.5 + col * 0.75 + row * 0.55) * this.flutter * moveFactor * rowFactor * h * h;
        const waveZ = Math.cos(this.time * 7.2 + col * 0.65 + row * 0.45) * this.flutter * moveFactor * rowFactor * h * h;
        const airLift = moveFactor * rowFactor * 0.4 * this.liftScale * h * h;
        sampleClothWind(this.time, p, _windTmp);
        o.copy(p);
        const windFactor = this.windScale * rowFactor;
        p.x += vx + waveX + _windTmp.x * h * h * windFactor;
        p.y += vy + gStep + airLift + _windTmp.y * h * h * windFactor;
        p.z += vz + waveZ + _windTmp.z * h * h * windFactor;
      }
      if (this._hasTether && this.tetherScale > 0) {
        const tk = this._tetherK, ts = this.tetherScale;
        for (let i = cols; i < this.pts.length; i++) {
          const k = Math.min(0.85, tk[i] * ts);
          if (k <= 0) continue;
          const p = this.pts[i], o = this.old[i], g = this._tgtW[i];
          const dx = (g.x - p.x) * k, dy = (g.y - p.y) * k, dz = (g.z - p.z) * k;
          p.x += dx; p.y += dy; p.z += dz;
          o.x += dx * 0.85; o.y += dy * 0.85; o.z += dz * 0.85;
        }
      }
      for (let it = 0; it < iters; it++) {
        for (let c = 0; c < cols; c++) this.pts[c].copy(this._pinW[c]);
        for (const con of this.constraints) {
          if (con.b < cols) continue;
          const pa = this.pts[con.a], pb = this.pts[con.b];
          const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z, len = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (len < 1e-5) continue;
          const ratio = len / Math.max(1e-4, con.d);
          let target = con.d, stiff;
          if (len >= con.d) {
            if (ratio > maxS) { target = con.d * maxS; stiff = 1; }
            else {
              stiff = con.stretch;
              if (con.elastic) { const t = Math.min(1, (ratio - 1) / (maxS - 1)); stiff *= 1 - el * (1 - t * t); }
            }
          } else {
            stiff = con.compress;
            if (con.minRatio > 0 && ratio < con.minRatio) stiff = 0.45;
          }
          if (stiff <= 0) continue;
          const diff = ((len - target) / len) * stiff;
          if (con.a < cols) pb.set(pb.x - dx * diff, pb.y - dy * diff, pb.z - dz * diff);
          else {
            const hd = diff * 0.5;
            pa.set(pa.x + dx * hd, pa.y + dy * hd, pa.z + dz * hd);
            pb.set(pb.x - dx * hd, pb.y - dy * hd, pb.z - dz * hd);
          }
        }
        if (it & 1) pushOutCollisions(it === iters - 1);
      }
    }
    this._rememberSpheres(collisionSpheres);
    return true;
  }

  syncVisuals() {
    const invRoot = this._rootInverse.copy(this.root.matrixWorld).invert();
    const loc = this._syncLocal;
    const arr = this.posAttr.array;
    for (let i = 0; i < this.pts.length; i++) {
      loc.copy(this.pts[i]).applyMatrix4(invRoot);
      const offset = i * 3;
      arr[offset] = loc.x;
      arr[offset + 1] = loc.y;
      arr[offset + 2] = loc.z;
    }
    this.posAttr.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

// ============================================================================
// 2. UnifiedVerletShirt (ตัวเสื้อ/โค้ท + วงแขน + หัวไหล่ + แขนซ้าย/ขวาเป็นเนื้อเดียว)
// ============================================================================
export class UnifiedVerletShirt {
  constructor({
    joints,
    prof,
    mat,
    root,
    parentGroup,
    sleeveStyle = 'long',
    cropTop = false,
    openFront = false,
    isLongCoat = false,
    hasSkirt = false,
    hasArmor = false,
    baseHex = 0x2563eb,
    trimHex = 0x1e3a8a,
    loose = 0.0,
    castShadow = true,
    clothRole = 'bodysuit',
    windScale = null,
    renderOrder = 1
  }) {
    this.joints = joints;
    this.prof = prof;
    this.root = root;
    this.clothRole = clothRole;
    this.windScale = windScale ?? (openFront || clothRole === 'coat' ? 0.9 : 0.035);
    this.openFront = openFront;
    this.hasSkirt = hasSkirt;
    this.loose = loose;
    this.skin = openFront ? (0.022 + (hasArmor ? 0.020 : 0) + (hasSkirt ? 0.010 : 0)) : 0.015;
    this.tetherScale = 1.0;
    this.init = false;
    this.time = Math.random() * 10;
    this._stepAccumulator = 0;
    this._rootInverse = new THREE.Matrix4();
    this._syncLocal = V3();
    this.damping = openFront ? (isLongCoat ? 1.85 : 2.2) : 3.0;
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
    const capR = prof.upperArmR * 1.18;
    const shY = prof.chestH - 0.055;
    const extraArmor = openFront && hasArmor ? 0.028 : 0.0;
    const extraSkirt = openFront && hasSkirt ? 0.034 : 0.0;
    const pad = loose + extraArmor;

    const rowSpecs = [
      { tag: 'collar', y: prof.chestH + (openFront ? 0.032 : 0.018) },
      { tag: 'shTop',  y: shY + capR * 0.90 + pad * 0.35 },
      { tag: 'armUp',  y: shY + capR * 0.18 },
      { tag: 'armDn',  y: shY - capR * 0.44 },
      { tag: 'armpit', y: shY - capR * 0.98 - pad * 0.25 }
    ];
    if (cropTop) {
      rowSpecs.push({ tag: 'rib', y: prof.chestH * 0.46 }, { tag: 'hem', y: prof.chestH * 0.34 });
    } else if (openFront) {
      rowSpecs.push({ tag: 'rib', y: prof.chestH * 0.32 });
      const bottomY = isLongCoat ? -0.68 : -0.22;
      const nLow = isLongCoat ? 7 : 4;
      for (let i = 0; i < nLow; i++) {
        rowSpecs.push({ tag: i === nLow - 1 ? 'hem' : 'low', y: 0.05 + (bottomY - 0.05) * (i / (nLow - 1)), tLow: i / (nLow - 1) });
      }
    } else {
      rowSpecs.push(
        { tag: 'rib', y: prof.chestH * 0.34 },
        { tag: 'waist0', y: 0.05 }, { tag: 'waist1', y: -0.04 }, { tag: 'waist2', y: -0.13 },
        { tag: 'hip0', y: -0.21 }, { tag: 'hem', y: -0.28 }
      );
    }

    const TROWS = rowSpecs.length;
    const baseCol = new THREE.Color(baseHex), trimCol = new THREE.Color(trimHex);
    const superPt = (a, rx, rzF, rzB, p = 0.70) => {
      const sx = Math.sin(a), cz = Math.cos(a);
      return [Math.sign(sx) * Math.pow(Math.abs(sx), p) * rx, Math.sign(cz) * Math.pow(Math.abs(cz), p) * (cz < 0 ? rzF : rzB)];
    };

    const restA = [], restB = [], boneA = [], boneB = [], blendB = [], deltaBone = [], tetherK = [], colMask = [], isUpperRow = [], pinned = [], vertColor = [];
    const addVert = (ptChest, bA, bB, blB, dBone, tK, mask, upper, isPin, col) => {
      const idx = restA.length;
      const wPos = ptChest.clone().applyMatrix4(joints.chest.matrixWorld);
      restA.push(wPos.clone().applyMatrix4(invMat[bA]));
      restB.push(blB > 0 && bB ? wPos.clone().applyMatrix4(invMat[bB]) : V3());
      boneA.push(bA); boneB.push(bB); blendB.push(blB); deltaBone.push(dBone);
      tetherK.push(tK); colMask.push(mask); isUpperRow.push(upper); pinned.push(isPin); vertColor.push(col);
      return idx;
    };

    const waistBaseR = prof.pelvisW * 0.47 + 0.022 + pad;
    const grid = Array.from({ length: TROWS }, () => new Array(TCOLS).fill(null));
    const omitted = openFront ? new Set([11, 12, 13]) : new Set();

    for (let r = 0; r < TROWS; r++) {
      const spec = rowSpecs[r];
      for (let c = 0; c < TCOLS; c++) {
        if (omitted.has(c)) continue;
        let a = (c / TCOLS) * Math.PI * 2;
        if (openFront) { if (c === 10) a = 0.78 * Math.PI; else if (c === 14) a = 1.22 * Math.PI; }

        let y = spec.y, rx, rzF, rzB, powP = 0.70;
        if (r === 0) {
          rx = (openFront ? 0.114 : 0.092) + pad * 0.45;
          rzF = rzB = (openFront ? 0.108 : 0.088) + pad * 0.45;
          powP = 0.90;
        } else if (r <= 5) {
          const k = clamp((prof.chestH - y) / (prof.chestH * 0.85), 0, 1);
          rx = prof.chestW * 0.50 + 0.018 + pad;
          rzB = prof.chestD * 0.50 + 0.018 + pad;
          const frontW = Math.pow(Math.max(0, -Math.cos(a)), 2.2);
          const bustAdd = prof.hasBustPhysics ? Math.sin(k * Math.PI) * 0.118 * frontW : 0;
          rzF = (prof.chestD * 0.50 + 0.020 + pad) + bustAdd;
          powP = 0.68;
          if (r === 1) {
            const sideT = Math.pow(Math.abs(Math.sin(a)), 1.4);
            y = (prof.chestH + (openFront ? 0.016 : 0.002) + pad * 0.25) * (1 - sideT) + spec.y * sideT;
            rx = prof.chestW * 0.50 + 0.014 + pad;
            const dSide = Math.min(Math.abs(c - 6), Math.abs(c - 18));
            if (dSide <= 3) y -= Math.pow(dSide / 3, 1.6) * capR * 0.35;
            if ([4, 5, 6, 7, 8, 16, 17, 18, 19, 20].includes(c)) {
              const wCap = Math.cos((dSide / 3.5) * Math.PI * 0.5);
              rx = rx * (1 - 0.5 * wCap) + (prof.shoulderX * 0.90 + pad * 0.5) * (0.5 * wCap);
            }
          } else if (r === 4) {
            const dSide = Math.min(Math.abs(c - 6), Math.abs(c - 18));
            if (dSide <= 3) y += Math.pow(dSide / 3, 1.6) * capR * 0.20;
          }
        } else if (openFront) {
          const tLow = spec.tLow ?? 0, flare = (isLongCoat ? 0.145 : 0.070) + extraSkirt;
          rx = (prof.chestW * 0.56 + 0.026 + pad) + tLow * flare;
          rzF = (prof.chestD * (prof.hasBustPhysics ? 1.15 : 0.78) + 0.028 + pad) + tLow * (flare * 0.86);
          rzB = (prof.chestD * 0.64 + 0.032 + pad) + tLow * flare;
          powP = 0.72;
        } else if (r <= 8) {
          const k = clamp((0.06 - y) / 0.20, 0, 1);
          rx = (prof.chestW * 0.52) * (1 - k) + waistBaseR * k;
          rzB = (prof.chestD * 0.52) * (1 - k) + waistBaseR * k;
          rzF = (prof.chestD * 0.54) * (1 - k) + waistBaseR * k;
          powP = 0.85;
        } else {
          const k = clamp((-0.13 - y) / 0.16, 0, 1);
          rx = waistBaseR * (1 - k) + (prof.pelvisW * 0.50 + 0.024) * k;
          rzF = rzB = waistBaseR * (1 - k) + (prof.pelvisD * 0.50 + 0.024) * k;
          powP = 0.60;
        }

        const [x, z] = superPt(a, rx, rzF, rzB, powP);
        const pt = V3(x, y, z);
        let bB = null, blB = 0;
        if (!openFront && !cropTop && y < 0.04) {
          bB = 'hips';
          blB = clamp((0.04 - y) / 0.26, 0, 1);
        }
        const isArmholeRim = (r >= 1 && r <= 4) && ((c >= 3 && c <= 9) || (c >= 15 && c <= 21));
        let tK;
        if (r === 0) tK = 1.0;
        else if (isArmholeRim) tK = openFront ? 0.45 : 0.60;
        else if (openFront) tK = r <= 5 ? 0.34 : Math.max(0.0, 0.28 * Math.pow(1 - (spec.tLow ?? 0), 2.0));
        else if (cropTop) tK = 0.56 - (r / (TROWS - 1)) * 0.20;
        else tK = 0.56 - (r / (TROWS - 1)) * 0.24;

        const col = baseCol.clone();
        if (!openFront) {
          if (r === 0) col.lerp(trimCol, 0.85);
          else if (r >= TROWS - 1) col.lerp(trimCol, 0.55);
        } else {
          if (r === TROWS - 1 || c === 10 || c === 14) col.copy(trimCol);
        }
        grid[r][c] = addVert(pt, 'chest', bB, blB, 'chest', tK, 0, r <= 5, r === 0, col);
      }
    }

    const ringR0 = [
      grid[1][6], grid[1][5], grid[1][4], grid[1][3],
      grid[2][3], grid[3][3], grid[4][3],
      grid[4][4], grid[4][5], grid[4][6], grid[4][7], grid[4][8], grid[4][9],
      grid[3][9], grid[2][9], grid[1][9], grid[1][8], grid[1][7]
    ];
    const ringL0 = [
      grid[1][18], grid[1][19], grid[1][20], grid[1][21],
      grid[2][21], grid[3][21], grid[4][21],
      grid[4][20], grid[4][19], grid[4][18], grid[4][17], grid[4][16], grid[4][15],
      grid[3][15], grid[2][15], grid[1][15], grid[1][16], grid[1][17]
    ];

    const indices = [], edgeSet = new Set(), edges = [], constraints = [];
    const addEdge = (a, b, stretch, compress, elastic = true) => {
      const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * 4096 + hi;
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
      addEdge(a, c0, stV, cmV, true); addEdge(b, d, stV, cmV, true);
      addEdge(a, b, stH, cmH, true); addEdge(c0, d, stH, cmH, true);
      addEdge(a, d, 0.26, 0.04, false); addEdge(b, c0, 0.26, 0.04, false);
    };

    for (let r = 0; r < TROWS - 1; r++) {
      for (let c = 0; c < TCOLS; c++) {
        if (r >= 1 && r <= 3 && ((c >= 3 && c <= 8) || (c >= 15 && c <= 20))) continue;
        const c1 = (c + 1) % TCOLS;
        const a = grid[r][c], b = grid[r][c1], c0 = grid[r + 1][c], d = grid[r + 1][c1];
        if (a == null || b == null || c0 == null || d == null) continue;
        addQuad(a, b, c0, d, 0.90, openFront && r >= 5 ? 0.18 : 0.55, 0.84, 0.26);
      }
    }

    const isLongSleeve = sleeveStyle === 'long', isShortSleeve = sleeveStyle === 'short';
    const SROWS = isLongSleeve ? 9 : (isShortSleeve ? 4 : 0);
    const SCOLS = 18;

    if (SROWS > 0) {
      const chestEdgeX = prof.chestW * 0.50 + 0.015 + pad;
      const sleevePad = openFront ? 0.022 : 0.0;
      const radCap = capR + 0.013 + sleevePad;

      const buildSleeve = (side, ring0) => {
        const isR = side === 'R', sx = isR ? 1 : -1;
        const shBoneName = isR ? 'shoulderR' : 'shoulderL', elBoneName = isR ? 'elbowR' : 'elbowL';
        const mask = isR ? 1 : 2;
        const rings = [ring0];

        const sr2Pts = [];
        for (let k = 0; k < SCOLS; k++) {
          const phi = (k / SCOLS) * Math.PI * 2;
          let wx = sx * (prof.shoulderX + Math.cos(phi) * radCap);
          if (Math.cos(phi) < 0 && Math.abs(wx) < chestEdgeX) wx = sx * chestEdgeX;
          const wy = shY - 0.024 - (1 - Math.cos(phi)) * 0.5 * (capR * 0.95);
          const wz = Math.sin(phi) * radCap;
          sr2Pts.push(V3(wx, wy, wz));
        }

        const srSpecs = isShortSleeve ? [
          { y: -0.012, r: radCap, bB: shBoneName, bl: 0.45, dB: 'chest', tK: 0.46, isDome: true },
          { y: -0.024, r: radCap, bB: shBoneName, bl: 0.90, dB: shBoneName, tK: 0.42, isSr2: true },
          { y: -prof.armL1 * 0.38, r: prof.upperArmR * 0.98 + 0.014 + sleevePad, bB: shBoneName, bl: 1.0, dB: shBoneName, tK: 0.34 },
          { y: -prof.armL1 * 0.66, r: prof.upperArmR * 0.94 + 0.014 + sleevePad, bB: shBoneName, bl: 1.0, dB: shBoneName, tK: 0.24 }
        ] : [
          { y: -0.012, r: radCap, bB: shBoneName, bl: 0.45, dB: 'chest', tK: 0.48, isDome: true },
          { y: -0.024, r: radCap, bB: shBoneName, bl: 0.90, dB: shBoneName, tK: 0.46, isSr2: true },
          { y: -prof.armL1 * 0.50, r: prof.upperArmR * 0.97 + 0.014 + sleevePad, bB: shBoneName, bl: 1.0, dB: shBoneName, tK: openFront ? 0.36 : 0.44 },
          { y: -prof.armL1 * 0.80, r: prof.upperArmR * 0.93 + 0.014 + sleevePad, bB: elBoneName, bl: 0.08, dB: shBoneName, tK: openFront ? 0.34 : 0.42 },
          { y: -prof.armL1,        r: prof.forearmR * 1.15 + 0.016 + sleevePad, bB: elBoneName, bl: 0.50, dB: elBoneName, tK: openFront ? 0.32 : 0.42 },
          { y: -prof.armL1 - prof.armL2 * 0.20, r: prof.forearmR * 1.05 + 0.015 + sleevePad, bB: elBoneName, bl: 0.92, dB: elBoneName, tK: openFront ? 0.30 : 0.40 },
          { y: -prof.armL1 - prof.armL2 * 0.50, r: prof.forearmR * 0.98 + 0.015 + sleevePad, bB: elBoneName, bl: 1.0, dB: elBoneName, tK: openFront ? 0.28 : 0.40 },
          { y: -prof.armL1 - prof.armL2 * 0.76, r: prof.forearmR * 0.93 + 0.015 + sleevePad, bB: elBoneName, bl: 1.0, dB: elBoneName, tK: openFront ? 0.26 : 0.38 },
          { y: -prof.armL1 - prof.armL2 + 0.026, r: prof.forearmR * 0.90 + 0.015 + sleevePad, bB: elBoneName, bl: 1.0, dB: elBoneName, tK: openFront ? 0.24 : 0.38 }
        ];

        for (let sIdx = 0; sIdx < srSpecs.length; sIdx++) {
          const sp = srSpecs[sIdx], rowIds = [], isCuff = sIdx === srSpecs.length - 1;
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
            const col = baseCol.clone();
            if (isCuff) col.copy(trimCol);
            rowIds.push(addVert(pt, bA, bB, bl, sp.dB, sp.tK, mask, false, false, col));
          }
          rings.push(rowIds);
        }

        for (let sr = 0; sr < rings.length - 1; sr++) {
          for (let k = 0; k < SCOLS; k++) {
            const k1 = (k + 1) % SCOLS;
            const a = rings[sr][k], b = rings[sr][k1], c0 = rings[sr + 1][k], d = rings[sr + 1][k1];
            if (isR) addQuad(b, a, d, c0, 0.90, 0.28, 0.84, 0.30);
            else addQuad(a, b, c0, d, 0.90, 0.28, 0.84, 0.30);
          }
        }
        for (let sr = 0; sr < rings.length - 2; sr++) {
          for (let k = 0; k < SCOLS; k++) addEdge(rings[sr][k], rings[sr + 2][k], 0.05, 0.03, false);
        }
      };

      buildSleeve('R', ringR0);
      buildSleeve('L', ringL0);
    }

    for (let r = 0; r < TROWS - 2; r++) {
      for (let c = 0; c < TCOLS; c++) {
        const a = grid[r][c], b = grid[r + 2][c];
        if (a != null && b != null) addEdge(a, b, 0.06, 0.03, false);
      }
    }

    this.restA = restA; this.restB = restB; this.boneA = boneA; this.boneB = boneB; this.blendB = blendB;
    this.deltaBone = deltaBone; this.tetherK = tetherK; this.colMask = colMask; this.isUpperRow = isUpperRow; this.pinned = pinned;
    this.edges = edges; this.constraints = constraints;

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
    this.mesh.castShadow = castShadow;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    parentGroup.add(this.mesh);
  }

  addImpulse(ix, iy, iz) {
    for (let i = 0; i < this.pts.length; i++) {
      if (this.pinned[i]) continue;
      const k = this.openFront ? 0.014 : 0.010;
      this.old[i].x -= ix * k;
      this.old[i].y -= iy * k;
      this.old[i].z -= iz * k;
    }
  }

  _computeTargets() {
    const j = this.joints;
    for (const k of ['chest', 'hips', 'shoulderR', 'elbowR', 'shoulderL', 'elbowL']) j[k].updateWorldMatrix(true, false);
    const mw = {
      chest: j.chest.matrixWorld, hips: j.hips.matrixWorld,
      shoulderR: j.shoulderR.matrixWorld, elbowR: j.elbowR.matrixWorld,
      shoulderL: j.shoulderL.matrixWorld, elbowL: j.elbowL.matrixWorld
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
    for (const k of Object.keys(this._prevInv)) this._prevInv[k].copy(mw[k]).invert();
    this._ready = true;
    this.init = true;
    this.syncVisuals();
  }

  step(dt, spheres = [], floorY = 0, bodyOBBs = [], forceStep = false) {
    const accumulatedDt = beginClothStep(this, dt, forceStep);
    if (accumulatedDt === null) return false;
    dt = accumulatedDt;
    const mw = this._computeTargets();
    if (this.init && this._ready) {
      for (const k of Object.keys(this._delta)) this._delta[k].multiplyMatrices(mw[k], this._prevInv[k]);
      for (let i = 0; i < this.pts.length; i++) {
        if (this.pinned[i]) continue;
        const dMat = this._delta[this.deltaBone[i]];
        this.pts[i].applyMatrix4(dMat);
        this.old[i].applyMatrix4(dMat);
      }
    }
    for (const k of Object.keys(this._prevInv)) this._prevInv[k].copy(mw[k]).invert();
    this._ready = true;

    const floorAt = (x, z) => {
      const fy = typeof floorY === 'function' ? floorY(x, z) : floorY;
      return Number.isFinite(fy) ? fy : 0;
    };
    const sTorsoUpper = [], sTorsoLower = [], sArmR = [], sArmL = [];
    for (const sp of spheres) {
      if (sp.tag === 'bust') { sTorsoUpper.push(sp); if (this.openFront) sTorsoLower.push(sp); }
      else if (sp.tag === 'tightWaist' || sp.tag === 'tightPelvis' || sp.tag === 'legL' || sp.tag === 'legR') { if (!this.openFront) sTorsoLower.push(sp); }
      else if (this.openFront && (sp.tag === 'pelvis' || sp.tag === 'leg' || sp.tag === 'foot')) {
        const mult = sp.tag === 'pelvis' ? (this.hasSkirt ? 1.48 : 1.22) : sp.tag === 'leg' ? (this.hasSkirt ? 1.24 : 1.05) : 1.15;
        sTorsoLower.push({ c: sp.c, r: sp.r * mult });
      }
      else if (sp.tag === 'armR') sArmR.push(sp);
      else if (sp.tag === 'armL') sArmL.push(sp);
    }

    const chestOBB = bodyOBBs.find((b) => b.tag === 'chest');
    const hipsOBB = bodyOBBs.find((b) => b.tag === 'hips');
    const forearmOBBs = bodyOBBs.filter((b) => b.isForearm);
    const armROBBs = bodyOBBs.filter((b) => b.tag === 'armR');
    const armLOBBs = bodyOBBs.filter((b) => b.tag === 'armL');
    const sk = this.skin;

    const pushOutOBB = (p, b) => {
      _obbLoc.copy(p).applyMatrix4(b.invMat);
      const c = b.center, h = b.half, hx = h.x + sk, hy = h.y + sk, hz = h.z + sk;
      const dx = _obbLoc.x - c.x, dy = _obbLoc.y - c.y, dz = _obbLoc.z - c.z;
      const px = hx - Math.abs(dx), py = hy - Math.abs(dy), pz = hz - Math.abs(dz);
      if (px > 0 && py > 0 && pz > 0) {
        const yBias = b.yBias !== undefined ? b.yBias : (Math.abs(dy) < h.y * 0.72 ? 0.09 : 0.0);
        if (px <= pz && px <= py + yBias) _obbLoc.x = c.x + (dx >= 0 ? hx : -hx);
        else if (pz <= py + yBias) _obbLoc.z = c.z + (dz >= 0 ? hz : -hz);
        else _obbLoc.y = c.y + (dy >= 0 ? hy : -hy);
        p.copy(_obbLoc).applyMatrix4(b.mat);
      }
    };

    const collidePointMask = (p, mask, upper, fl) => {
      const list = mask === 1 ? sArmR : mask === 2 ? sArmL : (upper ? sTorsoUpper : sTorsoLower);
      for (let k = 0; k < list.length; k++) {
        const sp = list[k], c = sp.c, r = sp.r + (this.openFront && mask === 0 && !upper ? sk * 0.5 : sk);
        const dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-5) { const k2 = r / d; p.set(c.x + dx * k2, c.y + dy * k2, c.z + dz * k2); }
        else p.set(c.x, c.y + r, c.z);
      }
      if (mask === 0) {
        if (upper && chestOBB) pushOutOBB(p, chestOBB);
        if (!upper && hipsOBB) pushOutOBB(p, hipsOBB);
        for (let k = 0; k < forearmOBBs.length; k++) pushOutOBB(p, forearmOBBs[k]);
      } else if (mask === 1) {
        for (let k = 0; k < armROBBs.length; k++) pushOutOBB(p, armROBBs[k]);
      } else if (mask === 2) {
        for (let k = 0; k < armLOBBs.length; k++) pushOutOBB(p, armLOBBs[k]);
      }
      if (p.y < fl) p.y = fl;
    };

    const pushCollisions = (includeMidpoints = true) => {
      for (let i = 0; i < this.pts.length; i++) {
        if (this.pinned[i]) continue;
        const p = this.pts[i], flBase = floorAt(p.x, p.z) + 0.018;
        collidePointMask(p, this.colMask[i], this.isUpperRow[i], flBase);
        if (p.y <= flBase) {
          this.old[i].y = p.y;
          this.old[i].x += (p.x - this.old[i].x) * 0.25;
          this.old[i].z += (p.z - this.old[i].z) * 0.25;
        }
      }
      if (includeMidpoints) {
        for (const [ia, ib] of this.edges) {
          const fa = !this.pinned[ia] ? 1 : 0, fb = !this.pinned[ib] ? 1 : 0, free = fa + fb;
          if (!free) continue;
          const pa = this.pts[ia], pb = this.pts[ib];
          _midTmp.set((pa.x + pb.x) * 0.5, (pa.y + pb.y) * 0.5, (pa.z + pb.z) * 0.5);
          _midBefore.copy(_midTmp);
          collidePointMask(_midTmp, Math.max(this.colMask[ia], this.colMask[ib]), this.isUpperRow[ia] || this.isUpperRow[ib], -1e9);
          _midDelta.subVectors(_midTmp, _midBefore);
          if (_midDelta.lengthSq() > 1e-10) {
            _midDelta.multiplyScalar((2 / free) * 0.78);
            if (fa) pa.add(_midDelta);
            if (fb) pb.add(_midDelta);
          }
        }
      }
      for (let i = 0; i < this.pts.length; i++) {
        if (!this.pinned[i]) collidePointMask(this.pts[i], this.colMask[i], this.isUpperRow[i], floorAt(this.pts[i].x, this.pts[i].z) + 0.018);
      }
    };

    if (!this.init || this.tgtW[0].distanceTo(this.pts[0]) > 1.8) {
      for (let i = 0; i < this.pts.length; i++) {
        this.pts[i].copy(this.tgtW[i]);
        this.old[i].copy(this.tgtW[i]);
      }
      pushCollisions();
      for (let i = 0; i < this.pts.length; i++) this.old[i].copy(this.pts[i]);
      this.init = true;
      return true;
    }

    const sub = 3, iters = 6, h = dt / sub, gStep = -9.81 * h * h, drag = Math.exp(-this.damping * h);
    const maxS = this.openFront ? 1.32 : 1.45, el = 0.80;

    for (let s = 0; s < sub; s++) {
      this.time = (Number.isFinite(this.time) ? this.time : 0) + h;
      for (let i = 0; i < this.pts.length; i++) {
        if (this.pinned[i]) {
          this.pts[i].copy(this.tgtW[i]);
          this.old[i].copy(this.tgtW[i]);
          continue;
        }
        const p = this.pts[i], o = this.old[i];
        let vx = (p.x - o.x) * drag, vy = (p.y - o.y) * drag, vz = (p.z - o.z) * drag;
        const vl = Math.hypot(vx, vy, vz);
        if (vl > 0.08) { const k = 0.08 / vl; vx *= k; vy *= k; vz *= k; }
        sampleClothWind(this.time, p, _windTmp);
        o.copy(p);
        p.x += vx + _windTmp.x * h * h * this.windScale;
        p.y += vy + gStep + _windTmp.y * h * h * this.windScale;
        p.z += vz + _windTmp.z * h * h * this.windScale;
      }
      if (this.tetherScale > 0) {
        for (let i = 0; i < this.pts.length; i++) {
          if (this.pinned[i]) continue;
          const k = Math.min(0.85, this.tetherK[i] * this.tetherScale);
          if (k <= 0) continue;
          const p = this.pts[i], o = this.old[i], g = this.tgtW[i];
          const dx = (g.x - p.x) * k, dy = (g.y - p.y) * k, dz = (g.z - p.z) * k;
          p.x += dx; p.y += dy; p.z += dz;
          o.x += dx * 0.85; o.y += dy * 0.85; o.z += dz * 0.85;
        }
      }
      for (let it = 0; it < iters; it++) {
        for (let i = 0; i < this.pts.length; i++) if (this.pinned[i]) this.pts[i].copy(this.tgtW[i]);
        for (const con of this.constraints) {
          const paPin = this.pinned[con.a], pbPin = this.pinned[con.b];
          if (paPin && pbPin) continue;
          const pa = this.pts[con.a], pb = this.pts[con.b];
          const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z, len = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (len < 1e-5) continue;
          const ratio = len / Math.max(1e-4, con.d);
          let target = con.d, stiff;
          if (len >= con.d) {
            if (ratio > maxS) { target = con.d * maxS; stiff = 1; }
            else {
              stiff = con.stretch;
              if (con.elastic) { const t = Math.min(1, (ratio - 1) / (maxS - 1)); stiff *= 1 - el * (1 - t * t); }
            }
          } else stiff = con.compress;
          const diff = ((len - target) / len) * stiff;
          if (paPin) pb.set(pb.x - dx * diff, pb.y - dy * diff, pb.z - dz * diff);
          else if (pbPin) pa.set(pa.x + dx * diff, pa.y + dy * diff, pa.z + dz * diff);
          else {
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
      const offset = i * 3;
      arr[offset] = loc.x;
      arr[offset + 1] = loc.y;
      arr[offset + 2] = loc.z;
    }
    this.posAttr.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

// ============================================================================
// 3. UnifiedVerletPants (กางเกงชิ้นเดียวต่อเนื่อง: เอว + เป้า + ขาซ้าย/ขวา)
// ============================================================================
export class UnifiedVerletPants {
  constructor({
    joints,
    prof,
    mat,
    root,
    parentGroup,
    style = 'cargo',
    baseHex = null,
    trimHex = 0x0f172a,
    castShadow = true,
    renderOrder = 2
  }) {
    this.joints = joints;
    this.prof = prof;
    this.root = root;
    this.clothRole = 'pants';
    this.isShort = style === 'short';
    this.loose = (style === 'cargo' || style === 'reinforced') ? 0.015 : style === 'short' ? 0.009 : 0.0;
    this.skin = 0.016 + this.loose * 0.3;
    this.tetherScale = 1.0;
    this.init = false;
    this.windScale = this.isShort ? 0.07 : 0.22;
    this.time = Math.random() * 10;
    this._stepAccumulator = 0;
    this._rootInverse = new THREE.Matrix4();
    this._syncLocal = V3();
    this._prevHipsInv = new THREE.Matrix4();
    this._hipsDelta = new THREE.Matrix4();
    this._hipsReady = false;
    this._tmpV = V3();

    const WCOLS = 20, WROWS = 4, LCOLS = 16, LROWS = this.isShort ? 4 : 10, loose = this.loose;
    const restLocal = [], boneOwner = [], lowerBlend = [], tetherK = [], colMask = [], vertColor = [];
    const baseCol = new THREE.Color(baseHex ?? (style === 'cargo' ? 0x334155 : 0x1e293b));
    const trimCol = new THREE.Color(trimHex);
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
        const a = (c / WCOLS) * Math.PI * 2;
        const [x, z] = superPt(a, rx, rz, r === 0 ? 0.74 : 0.58);
        restLocal.push(V3(x, y, z));
        boneOwner.push('hips');
        lowerBlend.push(0);
        tetherK.push(r === 0 ? 1.0 : 0.45 - t * 0.10);
        colMask.push(0);
        const col = baseCol.clone().multiplyScalar(c % 2 === 0 ? 0.95 : 1.0);
        if (r === 0) col.copy(trimCol);
        vertColor.push(col);
      }
    }

    const crotchStart = restLocal.length;
    const crotchZs = [-0.082, -0.042, 0.0, 0.042, 0.082];
    const crotchYs = [-0.068, -0.072, -0.074, -0.072, -0.068];
    for (let i = 0; i < 5; i++) {
      restLocal.push(V3(0, crotchYs[i], crotchZs[i]));
      boneOwner.push('hips');
      lowerBlend.push(0);
      tetherK.push(0.55);
      colMask.push(0);
      vertColor.push(baseCol.clone().multiplyScalar(0.88));
    }

    const ringR0 = [
      vWaist(3, 0), vWaist(3, 1), vWaist(3, 2), vWaist(3, 3), vWaist(3, 4), vWaist(3, 5),
      vWaist(3, 6), vWaist(3, 7), vWaist(3, 8), vWaist(3, 9), vWaist(3, 10),
      crotchStart, crotchStart + 1, crotchStart + 2, crotchStart + 3, crotchStart + 4
    ];
    const ringL0 = [
      vWaist(3, 10), vWaist(3, 11), vWaist(3, 12), vWaist(3, 13), vWaist(3, 14), vWaist(3, 15),
      vWaist(3, 16), vWaist(3, 17), vWaist(3, 18), vWaist(3, 19), vWaist(3, 0),
      crotchStart + 4, crotchStart + 3, crotchStart + 2, crotchStart + 1, crotchStart
    ];

    const ringR = [ringR0], ringL = [ringL0], restLegLower = new Map();
    root.updateMatrixWorld(true);
    joints.hipR.updateWorldMatrix(true, false); joints.kneeR.updateWorldMatrix(true, false);
    joints.hipL.updateWorldMatrix(true, false); joints.kneeL.updateWorldMatrix(true, false);
    const toKneeR = new THREE.Matrix4().copy(joints.kneeR.matrixWorld).invert().multiply(joints.hipR.matrixWorld);
    const toKneeL = new THREE.Matrix4().copy(joints.kneeL.matrixWorld).invert().multiply(joints.hipL.matrixWorld);

    const buildLegRows = (side, rings) => {
      const isR = side === 'R', toKnee = isR ? toKneeR : toKneeL;
      for (let lr = 1; lr <= LROWS; lr++) {
        const rowIds = [];
        let y, rad;
        if (this.isShort) {
          const k = lr / LROWS;
          y = -0.055 - k * (prof.thighL * 0.48);
          rad = prof.thighR * (1 - 0.10 * k) + 0.015 + loose * (1 + 0.35 * k);
        } else if (lr <= 4) {
          const k = lr / 4;
          y = -0.055 - k * (prof.thighL - 0.068);
          rad = prof.thighR * (1 - 0.14 * k) + 0.014 + loose;
        } else if (lr === 5) {
          y = -prof.thighL;
          rad = prof.shinR * 1.18 + 0.017 + loose;
        } else {
          const k = (lr - 5) / (LROWS - 5);
          y = -prof.thighL - k * (prof.shinL - 0.032);
          rad = prof.shinR * (1.02 - 0.16 * k) + 0.014 + loose * (1 + 0.55 * k);
        }
        for (let k = 0; k < LCOLS; k++) {
          const ang = isR
            ? (k <= 10 ? (k / 10) * Math.PI : Math.PI + ((k - 10) / 6) * Math.PI)
            : (k <= 10 ? Math.PI + (k / 10) * Math.PI : ((k - 10) / 6) * Math.PI);
          const pt = V3(Math.sin(ang) * rad, y, Math.cos(ang) * rad), idx = restLocal.length;
          restLocal.push(pt);
          boneOwner.push(side);
          const lb = this.isShort ? 0 : clamp((lr - 4) / 3, 0, 1);
          lowerBlend.push(lb);
          if (lb > 0) restLegLower.set(idx, pt.clone().applyMatrix4(toKnee));
          const tFrac = lr / LROWS;
          tetherK.push(this.isShort ? 0.34 * (1 - tFrac) + 0.14 : (loose > 0 ? 0.36 - tFrac * 0.20 : 0.40 - tFrac * 0.06));
          colMask.push(isR ? 1 : 2);
          const col = baseCol.clone().multiplyScalar(k % 2 === 0 ? 0.94 : 1.0);
          if (lr === LROWS) col.copy(trimCol);
          vertColor.push(col);
          rowIds.push(idx);
        }
        rings.push(rowIds);
      }
    };
    buildLegRows('R', ringR);
    buildLegRows('L', ringL);

    this.restLocal = restLocal;
    this.boneOwner = boneOwner;
    this.lowerBlend = lowerBlend;
    this.restLegLower = restLegLower;
    this.tetherK = tetherK;
    this.colMask = colMask;
    this.pinnedCount = WCOLS;

    const totalPts = restLocal.length;
    this.pts = Array.from({ length: totalPts }, () => V3());
    this.old = Array.from({ length: totalPts }, () => V3());
    this.tgtW = Array.from({ length: totalPts }, () => V3());

    const indices = [], edgeSet = new Set(), edges = [], constraints = [];
    const addEdge = (a, b, stretch, compress, elastic = true) => {
      const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * 2048 + hi;
      if (edgeSet.has(key)) return;
      edgeSet.add(key);
      const d = this._restToWorldAtInit(a).distanceTo(this._restToWorldAtInit(b));
      if (d < 1e-4) return;
      constraints.push({ a, b, d, stretch, compress, elastic });
      edges.push([a, b]);
    };
    const addQuad = (a, b, c0, d, stV = 0.90, cmV = 0.24, stH = 0.80, cmH = 0.26) => {
      indices.push(a, c0, b, b, c0, d);
      addEdge(a, c0, stV, cmV, true); addEdge(b, d, stV, cmV, true);
      addEdge(a, b, stH, cmH, true); addEdge(c0, d, stH, cmH, true);
      addEdge(a, d, 0.26, 0.04, false); addEdge(b, c0, 0.26, 0.04, false);
    };
    for (let r = 0; r < WROWS - 1; r++) {
      for (let c = 0; c < WCOLS; c++) {
        const c1 = (c + 1) % WCOLS;
        addQuad(vWaist(r, c), vWaist(r, c1), vWaist(r + 1, c), vWaist(r + 1, c1), 0.90, 0.55, 0.82, 0.30);
      }
    }
    for (const rings of [ringR, ringL]) {
      for (let lr = 0; lr < rings.length - 1; lr++) {
        for (let k = 0; k < LCOLS; k++) {
          const k1 = (k + 1) % LCOLS;
          addQuad(rings[lr][k], rings[lr][k1], rings[lr + 1][k], rings[lr + 1][k1], 0.90, 0.22, 0.80, 0.26);
        }
      }
    }
    for (const rings of [ringR, ringL]) {
      for (let lr = 0; lr < rings.length - 2; lr++) {
        for (let k = 0; k < LCOLS; k++) addEdge(rings[lr][k], rings[lr + 2][k], 0.05, 0.03, false);
      }
    }

    this.edges = edges;
    this.constraints = constraints;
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
    this.mesh.castShadow = castShadow;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    parentGroup.add(this.mesh);
  }

  _restToWorldAtInit(i) {
    const own = this.boneOwner[i];
    const bone = own === 'hips' ? this.joints.hips : own === 'R' ? this.joints.hipR : this.joints.hipL;
    return this.restLocal[i].clone().applyMatrix4(bone.matrixWorld);
  }

  addImpulse(ix, iy, iz) {
    for (let i = this.pinnedCount; i < this.pts.length; i++) {
      this.old[i].x -= ix * 0.010;
      this.old[i].y -= iy * 0.010;
      this.old[i].z -= iz * 0.010;
    }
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
    const tmpV = this._tmpV;

    for (let i = 0; i < this.pts.length; i++) {
      const own = this.boneOwner[i];
      if (own === 'hips') {
        this.tgtW[i].copy(this.restLocal[i]).applyMatrix4(mwHips);
      } else {
        const mh = own === 'R' ? mwHR : mwHL, mk = own === 'R' ? mwKR : mwKL;
        this.tgtW[i].copy(this.restLocal[i]).applyMatrix4(mh);
        const lb = this.lowerBlend[i];
        if (lb > 0) {
          tmpV.copy(this.restLegLower.get(i)).applyMatrix4(mk);
          this.tgtW[i].lerp(tmpV, lb);
        }
      }
    }
    return mwHips;
  }

  snapToPose() {
    this.root.updateMatrixWorld(true);
    const mwHips = this._computeTargets();
    for (let i = 0; i < this.pts.length; i++) {
      this.pts[i].copy(this.tgtW[i]);
      this.old[i].copy(this.tgtW[i]);
    }
    this._prevHipsInv.copy(mwHips).invert();
    this._hipsReady = true;
    this.init = true;
    this.syncVisuals();
  }

  step(dt, spheres = [], floorY = 0, bodyOBBs = [], forceStep = false) {
    const accumulatedDt = beginClothStep(this, dt, forceStep);
    if (accumulatedDt === null) return false;
    dt = accumulatedDt;
    const mwHips = this._computeTargets();
    if (this.init && this._hipsReady) {
      this._hipsDelta.multiplyMatrices(mwHips, this._prevHipsInv);
      for (let i = 0; i < this.pts.length; i++) {
        this.pts[i].applyMatrix4(this._hipsDelta);
        this.old[i].applyMatrix4(this._hipsDelta);
      }
    }
    this._prevHipsInv.copy(mwHips).invert();
    this._hipsReady = true;

    const floorAt = (x, z) => {
      const fy = typeof floorY === 'function' ? floorY(x, z) : floorY;
      return Number.isFinite(fy) ? fy : 0;
    };

    const sWaist = [], sLegR = [], sLegL = [];
    const hipsOBB = bodyOBBs.find((b) => b.tag === 'hips');
    for (const sp of spheres) {
      if (sp.tag === 'tightPelvis' || sp.tag === 'tightWaist') sWaist.push(sp);
      else if (sp.tag === 'legR') sLegR.push(sp);
      else if (sp.tag === 'legL') sLegL.push(sp);
    }

    const sk = this.skin;
    const collidePointMask = (p, mask, fl) => {
      const list = mask === 0 ? sWaist : mask === 1 ? sLegR : sLegL;
      for (let k = 0; k < list.length; k++) {
        const sp = list[k], c = sp.c, r = sp.r + sk;
        const dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-5) { const k2 = r / d; p.set(c.x + dx * k2, c.y + dy * k2, c.z + dz * k2); }
        else p.set(c.x, c.y + r, c.z);
      }
      if (mask === 0 && hipsOBB) {
        _obbLoc.copy(p).applyMatrix4(hipsOBB.invMat);
        const c = hipsOBB.center, h = hipsOBB.half, hx = h.x + sk, hy = h.y + sk, hz = h.z + sk;
        const dx = _obbLoc.x - c.x, dy = _obbLoc.y - c.y, dz = _obbLoc.z - c.z;
        const px = hx - Math.abs(dx), py = hy - Math.abs(dy), pz = hz - Math.abs(dz);
        if (px > 0 && py > 0 && pz > 0) {
          if (px <= pz) _obbLoc.x = c.x + (dx >= 0 ? hx : -hx);
          else _obbLoc.z = c.z + (dz >= 0 ? hz : -hz);
          p.copy(_obbLoc).applyMatrix4(hipsOBB.mat);
        }
      }
      if (p.y < fl) p.y = fl;
    };

    const pushCollisions = (includeMidpoints = true) => {
      for (let i = this.pinnedCount; i < this.pts.length; i++) {
        const p = this.pts[i], flBase = floorAt(p.x, p.z) + 0.018;
        collidePointMask(p, this.colMask[i], flBase);
        if (p.y <= flBase) {
          this.old[i].y = p.y;
          this.old[i].x += (p.x - this.old[i].x) * 0.25;
          this.old[i].z += (p.z - this.old[i].z) * 0.25;
        }
      }
      if (includeMidpoints) {
        for (const [ia, ib] of this.edges) {
          const fa = ia >= this.pinnedCount ? 1 : 0, fb = ib >= this.pinnedCount ? 1 : 0, free = fa + fb;
          if (!free) continue;
          const pa = this.pts[ia], pb = this.pts[ib];
          _midTmp.set((pa.x + pb.x) * 0.5, (pa.y + pb.y) * 0.5, (pa.z + pb.z) * 0.5);
          _midBefore.copy(_midTmp);
          collidePointMask(_midTmp, Math.max(this.colMask[ia], this.colMask[ib]), -1e9);
          _midDelta.subVectors(_midTmp, _midBefore);
          if (_midDelta.lengthSq() > 1e-10) {
            _midDelta.multiplyScalar((2 / free) * 0.78);
            if (fa) pa.add(_midDelta);
            if (fb) pb.add(_midDelta);
          }
        }
      }
      for (let i = this.pinnedCount; i < this.pts.length; i++) {
        const p = this.pts[i];
        collidePointMask(p, this.colMask[i], floorAt(p.x, p.z) + 0.018);
      }
    };

    if (!this.init || this.tgtW[0].distanceTo(this.pts[0]) > 1.8) {
      for (let i = 0; i < this.pts.length; i++) {
        this.pts[i].copy(this.tgtW[i]);
        this.old[i].copy(this.tgtW[i]);
      }
      pushCollisions();
      for (let i = 0; i < this.pts.length; i++) this.old[i].copy(this.pts[i]);
      this.init = true;
      return true;
    }

    const sub = 3, iters = 6, h = dt / sub, gStep = -9.81 * h * h, drag = Math.exp(-2.8 * h), maxS = 1.55, el = 0.85;
    for (let s = 0; s < sub; s++) {
      this.time = (Number.isFinite(this.time) ? this.time : 0) + h;
      for (let c = 0; c < this.pinnedCount; c++) {
        this.pts[c].copy(this.tgtW[c]);
        this.old[c].copy(this.tgtW[c]);
      }
      for (let i = this.pinnedCount; i < this.pts.length; i++) {
        const p = this.pts[i], o = this.old[i];
        let vx = (p.x - o.x) * drag, vy = (p.y - o.y) * drag, vz = (p.z - o.z) * drag;
        const vl = Math.hypot(vx, vy, vz);
        if (vl > 0.08) { const k = 0.08 / vl; vx *= k; vy *= k; vz *= k; }
        sampleClothWind(this.time, p, _windTmp);
        o.copy(p);
        p.x += vx + _windTmp.x * h * h * this.windScale;
        p.y += vy + gStep + _windTmp.y * h * h * this.windScale;
        p.z += vz + _windTmp.z * h * h * this.windScale;
      }
      if (this.tetherScale > 0) {
        for (let i = this.pinnedCount; i < this.pts.length; i++) {
          const k = Math.min(0.85, this.tetherK[i] * this.tetherScale);
          if (k <= 0) continue;
          const p = this.pts[i], o = this.old[i], g = this.tgtW[i];
          const dx = (g.x - p.x) * k, dy = (g.y - p.y) * k, dz = (g.z - p.z) * k;
          p.x += dx; p.y += dy; p.z += dz;
          o.x += dx * 0.85; o.y += dy * 0.85; o.z += dz * 0.85;
        }
      }
      for (let it = 0; it < iters; it++) {
        for (let c = 0; c < this.pinnedCount; c++) this.pts[c].copy(this.tgtW[c]);
        for (const con of this.constraints) {
          if (con.b < this.pinnedCount) continue;
          const pa = this.pts[con.a], pb = this.pts[con.b];
          const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z;
          const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (len < 1e-5) continue;
          const ratio = len / Math.max(1e-4, con.d);
          let target = con.d, stiff;
          if (len >= con.d) {
            if (ratio > maxS) { target = con.d * maxS; stiff = 1; }
            else {
              stiff = con.stretch;
              if (con.elastic) { const t = Math.min(1, (ratio - 1) / (maxS - 1)); stiff *= 1 - el * (1 - t * t); }
            }
          } else {
            stiff = con.compress;
          }
          const diff = ((len - target) / len) * stiff;
          if (con.a < this.pinnedCount) pb.set(pb.x - dx * diff, pb.y - dy * diff, pb.z - dz * diff);
          else {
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
    const loc = this._syncLocal, arr = this.posAttr.array;
    for (let i = 0; i < this.pts.length; i++) {
      loc.copy(this.pts[i]).applyMatrix4(invRoot);
      const offset = i * 3;
      arr[offset] = loc.x;
      arr[offset + 1] = loc.y;
      arr[offset + 2] = loc.z;
    }
    this.posAttr.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

// ============================================================================
// 4. Body Collision Data: Spheres + Torso/Limb OBBs
// ============================================================================
export function buildBodyCollisionData(j, prof) {
  const rBot = prof.pelvisW * 0.47;
  const rTop = prof.waistW * 0.49;

  const spheres = [
    { c: j.head.localToWorld(V3(0, 0.13, 0.01)), r: 0.160, tag: 'head' },
    { c: j.chest.localToWorld(V3(0, prof.chestH * 0.78, 0.02)), r: 0.165, tag: 'torso' },
    { c: j.chest.localToWorld(V3(0, prof.chestH * 0.45, 0.02)), r: 0.162, tag: 'torso' },
    { c: j.chest.localToWorld(V3(0, prof.chestH * 0.15, 0.02)), r: 0.152, tag: 'torso' },
    { c: j.waist.localToWorld(V3(0, prof.waistH * 0.50, 0.01)), r: 0.148, tag: 'waist' },
    { c: j.hips.localToWorld(V3(0, 0.01, -0.02)), r: 0.168, tag: 'pelvis' },
    { c: j.hips.localToWorld(V3(0, 0.01, 0.04)), r: 0.175, tag: 'pelvis' },
    { c: j.hips.localToWorld(V3(-prof.pelvisW * 0.25, 0.01, 0.02)), r: prof.gender === 'female' ? 0.155 : 0.145, tag: 'pelvis' },
    { c: j.hips.localToWorld(V3(prof.pelvisW * 0.25, 0.01, 0.02)), r: prof.gender === 'female' ? 0.155 : 0.145, tag: 'pelvis' },
    { c: j.hipL.localToWorld(V3(0, -prof.thighL * 0.22, 0)), r: prof.thighR + 0.044, tag: 'leg' },
    { c: j.hipL.localToWorld(V3(0, -prof.thighL * 0.52, 0)), r: prof.thighR + 0.040, tag: 'leg' },
    { c: j.hipL.localToWorld(V3(0, -prof.thighL * 0.80, 0)), r: prof.thighR + 0.036, tag: 'leg' },
    { c: j.kneeL.localToWorld(V3(0, 0, -0.02)), r: prof.shinR * 1.35 + 0.042, tag: 'leg' },
    { c: j.kneeL.localToWorld(V3(0, -prof.shinL * 0.35, 0)), r: prof.shinR + 0.038, tag: 'leg' },
    { c: j.footL.localToWorld(V3(0, -0.04, -0.04)), r: 0.095, tag: 'foot' },
    { c: j.hipR.localToWorld(V3(0, -prof.thighL * 0.22, 0)), r: prof.thighR + 0.044, tag: 'leg' },
    { c: j.hipR.localToWorld(V3(0, -prof.thighL * 0.52, 0)), r: prof.thighR + 0.040, tag: 'leg' },
    { c: j.hipR.localToWorld(V3(0, -prof.thighL * 0.80, 0)), r: prof.thighR + 0.036, tag: 'leg' },
    { c: j.kneeR.localToWorld(V3(0, 0, -0.02)), r: prof.shinR * 1.35 + 0.042, tag: 'leg' },
    { c: j.kneeR.localToWorld(V3(0, -prof.shinL * 0.35, 0)), r: prof.shinR + 0.038, tag: 'leg' },
    { c: j.footR.localToWorld(V3(0, -0.04, -0.04)), r: 0.095, tag: 'foot' },
    { c: j.waist.localToWorld(V3(0, prof.waistH * 0.12, 0)), r: rBot * 0.94 + rTop * 0.06, tag: 'tightWaist' },
    { c: j.waist.localToWorld(V3(0, prof.waistH * 0.38, 0)), r: rBot * 0.65 + rTop * 0.35, tag: 'tightWaist' },
    { c: j.waist.localToWorld(V3(0, prof.waistH * 0.64, 0)), r: rBot * 0.35 + rTop * 0.65, tag: 'tightWaist' },
    { c: j.waist.localToWorld(V3(0, prof.waistH * 0.88, 0)), r: rBot * 0.12 + rTop * 0.88, tag: 'tightWaist' }
  ];

  // แขนแยกซ้าย/ขวาพอดีตัว (รองรับ ArmReach ที่ยืดความยาวแขน)
  for (const side of ['L', 'R']) {
    const tag = side === 'L' ? 'armL' : 'armR';
    const sh = j['shoulder' + side], el = j['elbow' + side], ha = j['hand' + side];
    const curArmL1 = Math.max(0.05, Math.abs(el.position.y));
    const curArmL2 = Math.max(0.05, Math.abs(ha.position.y));
    spheres.push(
      { c: sh.localToWorld(V3(0, 0, 0)), r: prof.upperArmR * 1.18, tag },
      { c: sh.localToWorld(V3(0, -curArmL1 * 0.28, 0)), r: prof.upperArmR, tag },
      { c: sh.localToWorld(V3(0, -curArmL1 * 0.56, 0)), r: prof.upperArmR * 0.94, tag },
      { c: sh.localToWorld(V3(0, -curArmL1 * 0.84, 0)), r: prof.upperArmR * 0.90, tag },
      { c: el.localToWorld(V3(0, 0, 0)), r: prof.forearmR * 1.12, tag },
      { c: el.localToWorld(V3(0, -curArmL2 * 0.28, 0)), r: prof.forearmR, tag },
      { c: el.localToWorld(V3(0, -curArmL2 * 0.56, 0)), r: prof.forearmR * 0.92, tag },
      { c: el.localToWorld(V3(0, -curArmL2 * 0.84, 0)), r: prof.forearmR * 0.86, tag }
    );
  }

  // ขาแยกซ้าย/ขวาพอดีตัว
  for (const side of ['L', 'R']) {
    const tag = side === 'L' ? 'legL' : 'legR';
    const hp = j['hip' + side], kn = j['knee' + side];
    spheres.push(
      { c: hp.localToWorld(V3(0, 0, 0)), r: prof.thighR * 0.98, tag },
      { c: hp.localToWorld(V3(0, -prof.thighL * 0.24, 0)), r: prof.thighR * 0.96, tag },
      { c: hp.localToWorld(V3(0, -prof.thighL * 0.50, 0)), r: prof.thighR * 0.92, tag },
      { c: hp.localToWorld(V3(0, -prof.thighL * 0.76, 0)), r: prof.thighR * 0.87, tag },
      { c: hp.localToWorld(V3(0, -prof.thighL * 0.93, 0)), r: prof.thighR * 0.84, tag },
      { c: kn.localToWorld(V3(0, 0, 0)), r: prof.shinR * 1.16, tag },
      { c: kn.localToWorld(V3(0, 0, -prof.shinR * 0.42)), r: prof.shinR * 0.95, tag },
      { c: kn.localToWorld(V3(0, -prof.shinL * 0.24, 0)), r: prof.shinR * 0.96, tag },
      { c: kn.localToWorld(V3(0, -prof.shinL * 0.50, 0)), r: prof.shinR * 0.90, tag },
      { c: kn.localToWorld(V3(0, -prof.shinL * 0.76, 0)), r: prof.shinR * 0.84, tag },
      { c: kn.localToWorld(V3(0, -prof.shinL * 0.94, 0)), r: prof.shinR * 0.80, tag }
    );
  }

  if (prof.gender === 'female') {
    spheres.push(
      { c: j.hips.localToWorld(V3(-0.095, 0, 0.02)), r: 0.116, tag: 'tightPelvis' },
      { c: j.hips.localToWorld(V3(0.095, 0, 0.02)), r: 0.116, tag: 'tightPelvis' }
    );
  }

  if (j.bustL && j.bustR) {
    const posL = j.bustL.userData?.squash
      ? j.bustL.userData.squash.getWorldPosition(V3())
      : j.bustL.localToWorld(BUST_SQUASH_CENTER.clone());
    const posR = j.bustR.userData?.squash
      ? j.bustR.userData.squash.getWorldPosition(_bustWorldTmp).clone()
      : j.bustR.localToWorld(BUST_SQUASH_CENTER.clone());
    spheres.push({ c: posL, r: 0.082, tag: 'bust' }, { c: posR, r: 0.082, tag: 'bust' });
  }

  const boxes = [
    {
      tag: 'chest',
      bone: j.chest,
      center: V3(0, prof.chestH * 0.5, 0),
      half: V3(prof.chestW * 0.5, prof.chestH * 0.5, prof.chestD * 0.5),
      mat: j.chest.matrixWorld,
      invMat: new THREE.Matrix4().copy(j.chest.matrixWorld).invert()
    },
    {
      tag: 'hips',
      bone: j.hips,
      center: V3(0, 0.02, 0),
      half: V3(prof.pelvisW * 0.5, prof.pelvisH * 0.5, prof.pelvisD * 0.5),
      yBias: 99,
      mat: j.hips.matrixWorld,
      invMat: new THREE.Matrix4().copy(j.hips.matrixWorld).invert()
    }
  ];

  // Arm & Hand OBBs
  for (const side of ['L', 'R']) {
    const tag = side === 'L' ? 'armL' : 'armR';
    const sh = j['shoulder' + side], el = j['elbow' + side], ha = j['hand' + side];
    const curArmL1 = Math.max(0.05, Math.abs(el.position.y));
    const curArmL2 = Math.max(0.05, Math.abs(ha.position.y));
    boxes.push(
      {
        tag, isForearm: false, bone: sh,
        center: V3(0, -curArmL1 * 0.5, 0),
        half: V3(prof.upperArmR * 0.98, curArmL1 * 0.5, prof.upperArmR * 0.98),
        yBias: 99,
        mat: sh.matrixWorld, invMat: new THREE.Matrix4().copy(sh.matrixWorld).invert()
      },
      {
        tag, isForearm: true, bone: el,
        center: V3(0, -curArmL2 * 0.5, 0),
        half: V3(prof.forearmR * 1.02, curArmL2 * 0.5, prof.forearmR * 1.02),
        yBias: 99,
        mat: el.matrixWorld, invMat: new THREE.Matrix4().copy(el.matrixWorld).invert()
      },
      {
        tag, isForearm: true, bone: ha,
        center: V3(0, -0.035, 0),
        half: V3(0.036, 0.044, 0.034),
        yBias: 0.0,
        mat: ha.matrixWorld, invMat: new THREE.Matrix4().copy(ha.matrixWorld).invert()
      }
    );
  }

  // Leg OBBs keep skirts / pants from piercing the thigh and shin while the animated leg moves.
  for (const side of ['L', 'R']) {
    const tag = side === 'L' ? 'legL' : 'legR';
    const hp = j['hip' + side], kn = j['knee' + side];
    boxes.push(
      {
        tag, isShin: false, bone: hp,
        center: V3(0, -prof.thighL * 0.50, 0),
        half: V3(prof.thighR * 1.02, prof.thighL * 0.50, prof.thighR * 1.02),
        yBias: 99,
        mat: hp.matrixWorld, invMat: new THREE.Matrix4().copy(hp.matrixWorld).invert()
      },
      {
        tag, isShin: true, bone: kn,
        center: V3(0, -prof.shinL * 0.50, 0),
        half: V3(prof.shinR * 1.02, prof.shinL * 0.50, prof.shinR * 1.02),
        yBias: 99,
        mat: kn.matrixWorld, invMat: new THREE.Matrix4().copy(kn.matrixWorld).invert()
      }
    );
  }

  // Foot OBBs cover the boot mesh and follow the animated foot bone.
  for (const side of ['L', 'R']) {
    const foot = j['foot' + side];
    if (!foot) continue;
    boxes.push({
      tag: 'foot' + side,
      isFoot: true,
      bone: foot,
      center: V3(0, -prof.footH * 0.56, -0.045),
      half: V3(0.125 * 0.5, prof.footH * 0.56, 0.25 * 0.5),
      mat: foot.matrixWorld,
      invMat: new THREE.Matrix4().copy(foot.matrixWorld).invert()
    });
  }

  return { spheres, boxes };
}

// ============================================================================
// 5. ตัวสร้างเลเยอร์ชุดผ้า & เกราะนอกโค้งตามสรีระ (Contoured Armor)
// ============================================================================
export function createWearableSleeves({
  joints,
  prof,
  mat,
  root,
  parentGroup,
  style = 'long',
  baseHex = 0x2563eb,
  trimHex = 0x1e3a8a,
  loose = 0.0,
  castShadow = true,
  renderOrder = 1
}) {
  const mk = (sideTag, shoulderBone, elbowBone) => {
    const isLong = style === 'long', rows = isLong ? 11 : 6, cols = 16, capR = prof.upperArmR * 1.18;
    const baseCol = new THREE.Color(baseHex), trimCol = new THREE.Color(trimHex);
    return new VerletClothSheet({
      anchorBone: shoulderBone,
      lowerBone: isLong ? elbowBone : null,
      lowerStart: 0.45,
      lowerEnd: 0.62,
      cols,
      rows,
      closedLoop: true,
      mat,
      root,
      parentGroup,
      castShadow,
      clothRole: 'sleeve',
      renderOrder,
      restFn: (r, c, rs, cs) => {
        const a = (c / cs) * Math.PI * 2;
        let y, rad;
        if (r === 0) { y = capR * 0.65; rad = capR * 0.72; }
        else if (r === 1) { y = capR * 0.25; rad = capR + 0.012 + loose; }
        else if (r === 2) { y = -0.015; rad = capR + 0.011 + loose; }
        else if (!isLong) {
          const k = (r - 2) / (rs - 3);
          y = -0.015 - k * (prof.armL1 * 0.66);
          rad = prof.upperArmR * (1 - 0.08 * k) + 0.014 + loose * (1 + k * 0.4);
        } else if (r <= 5) {
          const k = (r - 2) / 3;
          y = -0.015 - k * (prof.armL1 - 0.015);
          rad = prof.upperArmR * (1 - 0.06 * k) + 0.014 + loose;
        } else if (r === 6) {
          y = -prof.armL1 - 0.012;
          rad = prof.forearmR * 1.14 + 0.016 + loose;
        } else {
          const k = (r - 6) / (rs - 7);
          y = -prof.armL1 - k * (prof.armL2 - 0.030);
          rad = prof.forearmR * (1.06 - 0.14 * k) + 0.015 + loose * (1 + k * 0.35);
        }
        return V3(Math.sin(a) * rad, y, Math.cos(a) * rad);
      },
      damping: 2.9,
      flutter: loose > 0 ? 0.08 : 0.03,
      liftScale: 0.0,
      stretchV: 0.90,
      compressV: 0.28,
      stretchH: 0.84,
      compressH: 0.30,
      bendV: 0.05,
      bendH: 0.04,
      shearStretch: 0.25,
      elasticity: 0.82,
      maxStretch: 1.85,
      skin: 0.014 + loose * 0.6,
      collide: { [sideTag]: 1.0 },
      collideBoxes: { [sideTag]: true },
      tether: isLong ? { top: 0.48, bottom: loose > 0 ? 0.24 : 0.38, curve: 0.85 } : { top: 0.48, bottom: 0.16, curve: 1.4 },
      colorFn: (r, c, rs) => {
        const col = baseCol.clone();
        if (r === rs - 1) col.copy(trimCol);
        return col;
      }
    });
  };
  return [mk('armL', joints.shoulderL, joints.elbowL), mk('armR', joints.shoulderR, joints.elbowR)];
}

export function createWearableBodysuit({
  joints = null,
  chest,
  hips,
  prof,
  mat = null,
  root,
  parentGroup,
  sleeveStyle = 'long',
  baseHex = 0x2563eb,
  trimHex = 0x1e3a8a,
  cropTop = false,
  castShadow = true,
  renderOrder = 1
}) {
  const clothMat = mat || createClothMaterial(-1, 0.88);
  if (joints) {
    return new UnifiedVerletShirt({
      joints,
      prof,
      mat: clothMat,
      root,
      parentGroup,
      sleeveStyle,
      cropTop,
      openFront: false,
      baseHex,
      trimHex,
      castShadow,
      clothRole: 'bodysuit',
      renderOrder
    });
  }
  const baseCol = new THREE.Color(baseHex), trimCol = new THREE.Color(trimHex);
  const superPt = (a, rx, rzF, rzB, p = 0.65) => {
    const sx = Math.sin(a), cz = Math.cos(a);
    return [Math.sign(sx) * Math.pow(Math.abs(sx), p) * rx, Math.sign(cz) * Math.pow(Math.abs(cz), p) * (cz < 0 ? rzF : rzB)];
  };
  const yShoulder = prof.chestH + 0.016, waistBaseR = prof.pelvisW * 0.47 + 0.022;

  return new VerletClothSheet({
    anchorBone: chest,
    lowerBone: cropTop ? null : hips,
    lowerStart: 0.55,
    cols: 32,
    rows: cropTop ? 8 : 12,
    closedLoop: true,
    mat: clothMat,
    root,
    parentGroup,
    castShadow,
    clothRole: 'bodysuit',
    renderOrder,
    restFn: (r, c, rows, cols) => {
      const t = r / (rows - 1), a = (c / cols) * Math.PI * 2;
      let y, rx, rzF, rzB, p = 0.72;
      if (r === 0) { y = prof.chestH + 0.018; rx = 0.092; rzF = 0.088; rzB = 0.088; p = 0.92; }
      else if (r === 1) { y = yShoulder; rx = prof.chestW * 0.50 + 0.015; rzF = prof.chestD * 0.50 + 0.015; rzB = rzF; p = 0.76; }
      else if (cropTop) {
        const k = (r - 1) / (rows - 2);
        y = yShoulder - k * (prof.chestH * 0.58);
        rx = prof.chestW * 0.50 + 0.020; rzB = prof.chestD * 0.50 + 0.020;
        rzF = (prof.chestD * 0.50 + 0.022) + (prof.hasBustPhysics ? Math.sin(Math.min(1, k * 1.1) * Math.PI) * 0.110 : 0);
        p = 0.66;
      } else if (t < 0.48) {
        const k = (t - 1 / (rows - 1)) / (0.48 - 1 / (rows - 1));
        y = yShoulder - k * (prof.chestH * 0.82);
        rx = prof.chestW * 0.50 + 0.020; rzB = prof.chestD * 0.50 + 0.020;
        rzF = (prof.chestD * 0.50 + 0.022) + (prof.hasBustPhysics ? Math.sin(k * Math.PI) * 0.110 : 0);
        p = 0.66;
      } else if (t < 0.75) {
        const k = (t - 0.48) / 0.27;
        y = 0.04 - k * 0.18;
        rx = (prof.chestW * 0.52) * (1 - k) + waistBaseR * k;
        rzB = (prof.chestD * 0.52) * (1 - k) + waistBaseR * k;
        rzF = (prof.chestD * 0.54) * (1 - k) + waistBaseR * k;
        p = 0.88;
      } else {
        const k = (t - 0.75) / 0.25;
        y = -0.14 - k * 0.14;
        rx = waistBaseR * (1 - k) + (prof.pelvisW * 0.50 + 0.024) * k;
        rzB = waistBaseR * (1 - k) + (prof.pelvisD * 0.50 + 0.024) * k;
        rzF = rzB; p = 0.60;
      }
      const [x, z] = superPt(a, rx, rzF, rzB, p);
      return V3(x, y, z);
    },
    damping: 3.0,
    flutter: 0.03,
    liftScale: 0.0,
    stretchV: 0.90,
    compressV: 0.65,
    stretchH: 0.82,
    compressH: 0.30,
    bendV: 0.06,
    bendH: 0.04,
    shearStretch: 0.28,
    elasticity: 0.78,
    maxStretch: 1.24,
    skin: 0.015,
    collide: cropTop ? { bust: 1.0 } : { tightWaist: 1.0, tightPelvis: 1.0, bust: 1.0, legL: 1.0, legR: 1.0 },
    collideBoxes: cropTop ? { chest: true } : { chest: true, hips: true },
    tether: cropTop ? { top: 0.56, bottom: 0.34, curve: 1.0 } : { top: 0.56, bottom: 0.30, curve: 1.0 },
    colorFn: (r, c, rows) => {
      const col = baseCol.clone();
      if (r === 0) col.lerp(trimCol, 0.85);
      if (r >= rows - 1) col.lerp(trimCol, 0.55);
      return col;
    }
  });
}

export function createWearableSkirt({
  hips,
  prof,
  mat = null,
  root,
  parentGroup,
  baseHex = 0x8f2428,
  beltHex = 0x0f172a,
  trimHex = 0x5c181d,
  castShadow = true,
  renderOrder = 3
}) {
  const skirtMat = mat || createClothMaterial(-3, 0.95);
  const baseCol = new THREE.Color(baseHex), beltCol = new THREE.Color(beltHex), trimCol = new THREE.Color(trimHex);
  const COLS = 28, pins = [];
  for (let i = 0; i < COLS; i++) {
    const a = (i / COLS) * Math.PI * 2;
    const pleat = i % 2 === 0 ? 0.008 : -0.004;
    pins.push(V3(Math.sin(a) * (0.222 + pleat), 0.032, Math.cos(a) * (0.194 + pleat)));
  }

  return new VerletClothSheet({
    anchorBone: hips,
    pinsLocal: pins,
    cols: COLS,
    rows: 10,
    rowHeight: 0.0395,
    flareOut: 0.0085,
    pleatDepth: 0.014,
    closedLoop: true,
    mat: skirtMat,
    root,
    parentGroup,
    castShadow,
    clothRole: 'skirt',
    renderOrder,
    damping: 1.9,
    flutter: 0.12,
    liftScale: 0.25,
    stretchH: 0.55,
    compressH: 0.10,
    bendV: 0.05,
    bendH: 0.03,
    shearStretch: 0.20,
    elasticity: 0.7,
    maxStretch: 1.22,
    skin: 0.022,
    collide: { pelvis: 0.72, waist: 0.92, leg: 0.92, foot: 1.0 },
    collideBoxes: { hips: true, forearm: true },
    tether: { top: 0.34, bottom: 0.012, curve: 2.2 },
    colorFn: (r, c, rows) => {
      const k = baseCol.clone();
      k.multiplyScalar((c % 2 === 0 ? 0.84 : 1.0) * (0.80 + 0.20 * Math.min(1, r / 3)));
      if (r === 0) k.copy(beltCol);
      else if (r === 1) k.lerp(beltCol, 0.45);
      if (r === rows - 1) k.copy(trimCol);
      else if (r === rows - 2) k.lerp(trimCol, 0.4);
      return k;
    }
  });
}

export function createWearableCoat({
  joints = null,
  chest,
  prof,
  mat = null,
  root,
  parentGroup,
  style = 'long_coat',
  bottomY = null,
  hasSkirt = false,
  hasArmor = false,
  baseHex = 0x1e293b,
  trimHex = 0x0f172a,
  castShadow = true,
  renderOrder = 4
}) {
  const coatMat = mat || createClothMaterial(-4, 0.92);
  if (joints && (style === 'field_jacket' || style === 'long_coat')) {
    return new UnifiedVerletShirt({
      joints,
      prof,
      mat: coatMat,
      root,
      parentGroup,
      sleeveStyle: 'long',
      openFront: true,
      isLongCoat: style === 'long_coat',
      hasSkirt,
      hasArmor,
      baseHex,
      trimHex,
      loose: 0.016,
      castShadow,
      clothRole: 'coat',
      renderOrder
    });
  }
  const isShort = bottomY != null ? bottomY > -0.35 : style === 'field_jacket';
  const resolvedBottomY = bottomY ?? (style === 'field_jacket' ? -0.22 : style === 'ghillie_poncho' ? -0.46 : -0.68);
  const cBase = new THREE.Color(baseHex), cTrim = new THREE.Color(trimHex);
  const extraOverSkirt = hasSkirt ? 0.035 : 0.0;
  const extraOverArmor = hasArmor ? 0.030 : 0.0;
  const rows = isShort ? 7 : 13;
  const flare = isShort ? 0.075 : 0.145;

  return new VerletClothSheet({
    anchorBone: chest,
    cols: 26,
    rows,
    closedLoop: false,
    mat: coatMat,
    root,
    parentGroup,
    castShadow,
    clothRole: 'coat',
    renderOrder,
    restFn: (r, c, rs, cs) => {
      const t = r / (rs - 1);
      const y = (prof.chestH + 0.036) + (resolvedBottomY - (prof.chestH + 0.036)) * t;
      const a = -Math.PI * 0.72 + (c / (cs - 1)) * (Math.PI * 1.44);
      const cosA = Math.cos(a), sinA = Math.sin(a);
      const rx = (prof.chestW * 0.58 + 0.035 + extraOverArmor) + t * (flare + extraOverSkirt);
      const rzF = (prof.chestD * (prof.hasBustPhysics ? 1.25 : 0.82) + 0.035 + extraOverArmor) + t * (flare * 0.86 + extraOverSkirt);
      const rzB = (prof.chestD * 0.68 + 0.040 + extraOverArmor) + t * (flare + extraOverSkirt);
      return V3(sinA * rx, y, cosA * (cosA < 0 ? rzF : rzB));
    },
    damping: 1.75,
    flutter: isShort ? 0.12 : 0.22,
    stretchH: 0.88,
    compressH: 0.12,
    bendV: 0.06,
    bendH: 0.03,
    shearStretch: 0.20,
    skin: (hasSkirt ? 0.044 : 0.036) + extraOverArmor,
    collide: { tightWaist: 1.24, pelvis: hasSkirt ? 1.48 : 1.22, bust: 1.32, leg: hasSkirt ? 1.24 : 1.05, foot: 1.15 },
    collideBoxes: { chest: true, hips: true, forearm: true },
    tether: { top: 0.34, bottom: 0.0, curve: 2.2 },
    colorFn: (r, c, rs, cs) => {
      const col = cBase.clone();
      if (r === rs - 1 || c === 0 || c === cs - 1) col.copy(cTrim);
      return col;
    }
  });
}

export function createContouredArmor({ chest, hips, shoulderL, shoulderR, prof, mats, hasSleeves = true, heavy = false, castShadow = true }) {
  const yTop = prof.chestH * 0.88, yBot = prof.chestH * 0.22;
  const superPt = (a, rx, rzF, rzB, p = 0.66) => {
    const sx = Math.sin(a), cz = Math.cos(a);
    return [Math.sign(sx) * Math.pow(Math.abs(sx), p) * rx, Math.sign(cz) * Math.pow(Math.abs(cz), p) * (cz < 0 ? rzF : rzB)];
  };
  const frontEnvelope = (k, sinA = 0) => {
    const bustDome = prof.hasBustPhysics ? Math.sin(Math.pow(clamp(k, 0, 1), 0.82) * Math.PI) * 0.126 : 0.012 * Math.sin(k * Math.PI);
    const sternumDip = prof.hasBustPhysics ? 0.014 * Math.exp(-Math.pow(sinA / 0.18, 2)) * Math.sin(k * Math.PI) : 0;
    return prof.chestD * 0.50 + 0.046 + bustDome - sternumDip;
  };
  const buildShellGeo = (k0, k1, y0, y1, drx, drz, thickness = 0.014) => {
    const cols = 28, rows = 8, verts = [], indices = [];
    const addRing = (k, inset, yShift = 0) => {
      const yBase = y0 + (y1 - y0) * k + yShift;
      const taper = 1 - 0.04 * (1 - k);
      for (let c = 0; c < cols; c++) {
        const a = (c / cols) * Math.PI * 2, sinA = Math.sin(a), cosA = Math.cos(a);
        const sidePinch = Math.abs(sinA) > 0.72 ? (k > 0.25 && k < 0.75 ? -0.008 : 0) : 0;
        const rx = Math.max(0.06, (prof.chestW * 0.50 + drx) * taper + sidePinch + inset);
        const rzB = Math.max(0.06, prof.chestD * 0.50 + drz + inset);
        const rzF = Math.max(0.06, frontEnvelope(k0 + (k1 - k0) * k, sinA) + (drz - 0.046) + inset);
        const edgeBevel = (k === 0 || k === 1) && inset > -thickness * 0.5 ? -0.005 : 0;
        const [x, z] = superPt(a, rx + edgeBevel, rzF + edgeBevel, rzB + edgeBevel, 0.66);
        const yDip = cosA < 0 ? Math.max(0, -cosA) * 0.022 * (1 - k) : 0;
        verts.push(x, yBase - yDip, z);
      }
    };
    for (let r = 0; r < rows; r++) addRing(r / (rows - 1), 0);
    for (let r = 0; r < rows; r++) addRing(r / (rows - 1), -thickness);
    const outerOff = 0, innerOff = rows * cols;
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols; c++) {
        const c1 = (c + 1) % cols;
        const a = outerOff + r * cols + c, b = outerOff + r * cols + c1, d = outerOff + (r + 1) * cols + c, e = outerOff + (r + 1) * cols + c1;
        indices.push(a, d, b, b, d, e);
        const ia = innerOff + r * cols + c, ib = innerOff + r * cols + c1, id = innerOff + (r + 1) * cols + c, ie = innerOff + (r + 1) * cols + c1;
        indices.push(ia, ib, id, ib, ie, id);
      }
    }
    for (let c = 0; c < cols; c++) {
      const c1 = (c + 1) % cols;
      indices.push(outerOff + c, outerOff + c1, innerOff + c, outerOff + c1, innerOff + c1, innerOff + c);
      const bo = outerOff + (rows - 1) * cols, bi = innerOff + (rows - 1) * cols;
      indices.push(bo + c, bi + c, bo + c1, bo + c1, bi + c, bi + c1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  const armorShell = mkMesh(buildShellGeo(0, 1, yTop, yBot, 0.044, 0.046, 0.015), mats.armor, 0, 0, 0, castShadow);
  const cummerbund = mkMesh(buildShellGeo(0.75, 1.08, prof.chestH * 0.29, prof.chestH * 0.13, 0.048, 0.050, 0.012), mats.darkGear, 0, 0, 0, castShadow);
  chest.add(armorShell, cummerbund);

  for (const sx of [-prof.chestW * 0.34, prof.chestW * 0.34]) {
    const pts = [
      V3(sx, yTop - 0.015, -frontEnvelope(0.05, sx / (prof.chestW * 0.5)) * 0.82),
      V3(sx, prof.chestH + 0.032, -prof.chestD * 0.25),
      V3(sx, prof.chestH + 0.038, 0.0),
      V3(sx, prof.chestH + 0.032, prof.chestD * 0.25),
      V3(sx, yTop - 0.015, (prof.chestD * 0.5 + 0.040) * 0.85)
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const strapGeo = new THREE.TubeGeometry(curve, 12, 0.024, 6, false);
    strapGeo.scale(1.35, 0.52, 1.0);
    chest.add(mkMesh(strapGeo, mats.armor, 0, 0, 0, castShadow));
  }

  const badgeZ = -frontEnvelope(0.24, 0) - 0.008;
  chest.add(mkMesh(new THREE.BoxGeometry(prof.chestW * 0.42, 0.052, 0.024), mats.accent, 0, prof.chestH * 0.72, badgeZ, false));
  for (const px of [-prof.chestW * 0.24, 0, prof.chestW * 0.24]) {
    const xNorm = px / (prof.chestW * 0.50 + 0.044);
    const zLocal = -frontEnvelope(0.72, xNorm) * Math.pow(Math.sqrt(Math.max(0.2, 1 - xNorm * xNorm)), 0.66) - 0.008;
    const p = mkMesh(new THREE.BoxGeometry(0.054, 0.082, 0.034), mats.darkGear, px, prof.chestH * 0.35, zLocal, castShadow);
    p.rotation.y = -xNorm * 0.32;
    chest.add(p);
  }

  const bCols = 24, bVerts = [], bIdx = [];
  const bRx = prof.pelvisW * 0.50 + 0.052, bRz = prof.pelvisD * 0.50 + 0.052;
  for (let r = 0; r < 2; r++) {
    const y = r === 0 ? 0.095 : 0.036;
    for (let c = 0; c < bCols; c++) {
      const a = (c / bCols) * Math.PI * 2;
      const [x, z] = superPt(a, bRx, bRz, bRz, 0.60);
      bVerts.push(x, y, z);
    }
  }
  for (let c = 0; c < bCols; c++) {
    const c1 = (c + 1) % bCols;
    bIdx.push(c, bCols + c, c1, c1, bCols + c, bCols + c1);
  }
  const beltGeo = new THREE.BufferGeometry();
  beltGeo.setAttribute('position', new THREE.Float32BufferAttribute(bVerts, 3));
  beltGeo.setIndex(bIdx);
  beltGeo.computeVertexNormals();
  const beltMat = mats.darkGear.clone();
  beltMat.side = THREE.DoubleSide;
  hips.add(mkMesh(beltGeo, beltMat, 0, 0, 0, castShadow));
  hips.add(mkMesh(new THREE.BoxGeometry(0.092, 0.060, 0.030), mats.accent, 0, 0.066, -bRz - 0.008, false));

  if (hasSleeves || heavy) {
    const s = heavy ? 1.25 : 1.0, padR = prof.upperArmR * 1.18 + 0.028;
    const makeShoulderPad = (x) => {
      const pad = mkMesh(new THREE.SphereGeometry(padR, 14, 10), mats.armor, x, 0.015, 0, castShadow);
      pad.scale.set(1.0 * s, 0.58 * s, 1.12 * s);
      return pad;
    };
    shoulderL.add(makeShoulderPad(-0.015));
    shoulderR.add(makeShoulderPad(0.015));
  }
}

export function createExpandedArmor({
  chest, hips, shoulderL, shoulderR, prof,
  armorMat, darkGearMat, accentMat,
  hasSleeves = true, heavy = false, castShadow = true
}) {
  return createContouredArmor({
    chest,
    hips,
    shoulderL,
    shoulderR,
    prof,
    mats: { armor: armorMat, darkGear: darkGearMat, accent: accentMat },
    hasSleeves,
    heavy,
    castShadow
  });
}