import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const TANK_MAX_HP = 2160;
const TANK_LENGTH = 8.4;
const TANK_WIDTH = 4.2;
const TANK_COLLISION_LENGTH = 7.4;
const TANK_COLLISION_WIDTH = 3.4;
const TANK_MAX_PITCH = 0.82;
const TANK_MAX_ROLL = 0.38;
const TANK_RESPAWN_MS = 180000;
const SHELL_SPEED = 115;
const SHELL_GRAVITY = 9.81;
const FIRE_INTERVAL = 3.2;
const MACHINE_GUN_INTERVAL = 0.11;
const SHELL_BLAST_RADIUS = 12;
const SHELL_TANK_DAMAGE = 500;
const SHELL_ACTOR_DAMAGE = 140;
const SHELL_STRUCTURE_DAMAGE = 500;
const DRIVER_OFFSET = new THREE.Vector3(0.45, 1.12, 1.55);
const CAMERA_SEAT_OFFSETS = {
  driver: new THREE.Vector3(0, 1.35, 0),
  gunner: new THREE.Vector3(0, 0.85, -0.75),
  machineGunner: new THREE.Vector3(0, 0.75, -0.75)
};
const TANK_DEBRIS_PART = /^(?:Driver_Hatch_Mesh_Mesh(?:_1)?|Engine_Hatch_Mesh_Mesh(?:_1)?|Exhaust_[LR]|Fender_[LR]|Fuel_Drum_[LR]_Mesh(?:_1)?|Hull_(?:Deck|Glacis|Tub)|Hull_Rear_Mesh(?:_1)?|Gun_Barrel|Gun_Breech_Mesh(?:_1)?|Gun_(?:Evacuator|Muzzle_Brake)_Mesh(?:_1)?|Turret_(?:Body|Bustle|Ring|Top)|Cupola_Hatch_Mesh_Mesh(?:_1)?|Mesh_Idler(?:_1)?|Mesh_Sprocket(?:_[12])?)$/;

function normalizeAngle(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function segmentBoxHit(start, end, bounds) {
  if (bounds.minX > bounds.maxX || bounds.minY > bounds.maxY || bounds.minZ > bounds.maxZ) return null;
  const delta = end.clone().sub(start);
  let near = 0;
  let far = 1;
  for (const [origin, direction, min, max] of [
    [start.x, delta.x, bounds.minX, bounds.maxX],
    [start.y, delta.y, bounds.minY, bounds.maxY],
    [start.z, delta.z, bounds.minZ, bounds.maxZ]
  ]) {
    if (Math.abs(direction) < 1e-8) {
      if (origin < min || origin > max) return null;
      continue;
    }
    let a = (min - origin) / direction;
    let b = (max - origin) / direction;
    if (a > b) [a, b] = [b, a];
    near = Math.max(near, a);
    far = Math.min(far, b);
    if (near > far) return null;
  }
  return near >= 0 && near <= 1 ? near : null;
}

export async function createTankSystem(scene, spawnPoints, colliders, options = {}) {
  const gltf = await new GLTFLoader().loadAsync('./GLB/Cars/Tank/Tank_Full.glb?v=2');
  const tanks = [];
  const shells = [];
  const effects = [];
  const tracers = [];
  const debrisPieces = [];
  const stairRamps = options.stairRamps || Array.from(new Set(colliders.map((box) => box.stairRamp).filter(Boolean)));
  const shellGeometry = new THREE.CylinderGeometry(0.055, 0.055, 0.62, 8);
  const shellMaterial = new THREE.MeshStandardMaterial({
    color: 0xffc857,
    emissive: 0xf97316,
    emissiveIntensity: 1.8,
    metalness: 0.55,
    roughness: 0.35
  });
  const fxGeometry = new THREE.SphereGeometry(0.2, 7, 5);
  let localActorId = null;
  let attachedCameraTank = null;
  let disposed = false;
  let lastInstrumentUpdate = 0;
  let lastScreenFeedUpdate = 0;
  let scopeZoomWheelAccumulator = 0;
  let cameraHologram = null;
  let cameraHologramCanvas = null;
  let cameraHologramContext = null;
  let cameraHologramTexture = null;
  let driverFeedTarget = null;
  let scopeFeedTarget = null;
  let driverFeedCamera = null;
  let scopeFeedCamera = null;

  function createScreenDisplays(findNode) {
    const configs = [
      ['Screen_Driver_Main', 'driver-main', 512, 256],
      ['Screen_Driver_Left', 'driver-left', 256, 128],
      ['Screen_Driver_Right', 'driver-right', 256, 128],
      ['Screen_Gunner_Sight', 'gunner-sight', 512, 256],
      ['Screen_Gunner_Status', 'gunner-status', 256, 128],
      ['Screen_Commander_Map', 'commander-map', 512, 256]
    ];
    const displays = [];
    for (const [name, role, width, height] of configs) {
      const mesh = findNode(name);
      if (!mesh?.isMesh) {
        console.warn(`Tank display node missing or not a mesh: ${name}`);
        continue;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error(`Could not create tank display canvas context: ${name}`);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      const material = role === 'gunner-sight'
        ? new THREE.ShaderMaterial({
          uniforms: { feedMap: { value: texture } },
          vertexShader: `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            uniform sampler2D feedMap;
            varying vec2 vUv;
            void main() {
              vec4 color = texture2D(feedMap, vec2(vUv.x, 1.0 - vUv.y));
              vec2 point = (vUv - 0.5) * vec2(2.0, 1.0);
              float radius = length(point);
              float ring = 1.0 - smoothstep(0.006, 0.014, abs(radius - 0.28));
              float crossH = (1.0 - smoothstep(0.002, 0.009, abs(point.y)))
                * (1.0 - smoothstep(0.46, 0.5, abs(point.x)));
              float crossV = (1.0 - smoothstep(0.002, 0.009, abs(point.x)))
                * (1.0 - smoothstep(0.36, 0.42, abs(point.y)));
              float center = 1.0 - smoothstep(0.006, 0.014, radius);
              float vignette = smoothstep(0.55, 0.88, radius);
              color.rgb = pow(max(color.rgb, vec3(0.0)), vec3(0.82)) * 1.12;
              color.rgb *= 1.0 - vignette * 0.45;
              color.rgb = mix(color.rgb, vec3(0.35, 1.0, 0.68), max(max(ring, crossH), max(crossV, center)));
              gl_FragColor = vec4(color.rgb, 1.0);
            }
          `,
          toneMapped: false
        })
        : new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(() => material) : material;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      displays.push({ name, role, canvas, context, texture, material, mesh });
    }
    return displays;
  }

  function makeTank(spawn) {
    const root = gltf.scene.clone(true);
    root.position.set(spawn.x, spawn.y, spawn.z);
    root.rotation.y = spawn.yaw;
    root.traverse((object) => {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    scene.add(root);

    const mixer = new THREE.AnimationMixer(root);
    const findNode = (name) => root.getObjectByName(name);
    const interiorGroups = ['Interior_Hull', 'Interior_Turret'].map(findNode).filter(Boolean);
    for (const group of interiorGroups) {
      group.visible = false;
    }
    const screenDisplays = createScreenDisplays(findNode);
    const actions = Object.fromEntries(gltf.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
    const idle = actions.Idle;
    const drive = actions.Drive;
    const engine = actions.Engine_Run;
    if (idle) idle.play();
    if (drive) {
      drive.play();
      drive.paused = true;
      drive.setEffectiveWeight(0);
    }
    if (engine) {
      engine.play();
      engine.paused = true;
      engine.setEffectiveWeight(0);
    }

    const markerMaterial = new THREE.MeshStandardMaterial({
      color: spawn.team === 'red' ? 0xef4444 : 0x3b82f6,
      emissive: spawn.team === 'red' ? 0x7f1d1d : 0x1e3a8a,
      emissiveIntensity: 0.45,
      roughness: 0.5
    });
    const marker = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 0.32), markerMaterial);
    marker.position.set(0, 2.27, -0.35);
    root.add(marker);

    return {
      id: spawn.id,
      team: spawn.team,
      spawn: { ...spawn },
      pos: root.position,
      yaw: spawn.yaw,
      speed: 0,
      scopeZoom: 1,
      pitch: 0,
      roll: 0,
      verticalVelocity: 0,
      pitchVelocity: 0,
      rollVelocity: 0,
      hp: TANK_MAX_HP,
      maxHp: TANK_MAX_HP,
      destroyed: false,
      driverId: null,
      gunnerId: null,
      machineGunnerId: null,
      driverTeam: null,
      turretYaw: 0,
      gunPitch: 0,
      fireSeq: 0,
      fireCooldown: 0,
      machineGunCooldown: 0,
      machineGunSeq: 0,
      machineGunOrigin: null,
      machineGunEnd: null,
      respawnAt: 0,
      lastHitByUid: null,
      lastHitByName: null,
      lastHitByTeam: null,
      lastAudioTurretYaw: 0,
      turretAudioChangedAt: 0,
      smokeTimer: 0,
      root,
      mixer,
      actions,
      cameraNodes: {
        driver: findNode('Cam_Driver'),
        gunner: findNode('Cam_Gunner'),
        commander: findNode('Cam_Commander')
      },
      cameraSeat: 'driver',
      interiorGroups,
      localViewActive: false,
      screenDisplays,
      turret: findNode('Turret'),
      gunPivot: findNode('Gun_Pivot'),
      muzzle: findNode('Muzzle_Point'),
      muzzleFlash: findNode('Muzzle_Flash'),
      marker,
      markerMaterial
    };
  }

  function setTankLocalView(tank, enabled) {
    if (tank.localViewActive === enabled) return;
    tank.localViewActive = enabled;
    for (const group of tank.interiorGroups) group.visible = enabled;
  }

  function getCameraNode(tank, seat) {
    return tank.cameraNodes[seat === 'machineGunner' ? 'commander' : seat];
  }

  function setCameraSeat(actorId, seat) {
    const info = findActorTank(actorId);
    if (!info || !['driver', 'gunner', 'machineGunner'].includes(seat)) return false;
    const { tank } = info;
    const node = getCameraNode(tank, seat);
    if (!node) {
      console.warn(`Tank camera node missing for seat: ${seat}`);
      return false;
    }
    if (!setActorSeat(actorId, seat)) return false;
    if (attachedCameraTank && attachedCameraTank !== tank) setTankLocalView(attachedCameraTank, false);
    tank.cameraSeat = seat;
    setTankLocalView(tank, true);
    if (options.camera) {
      node.add(options.camera);
      options.camera.position.set(0, 0, 0);
      options.camera.rotation.set(0, 0, 0);
      attachCameraHologram();
    }
    attachedCameraTank = tank;
    return true;
  }

  function isCameraAttached(tank) {
    return Boolean(options.camera && attachedCameraTank === tank
      && options.camera.parent === getCameraNode(tank, tank.cameraSeat));
  }

  function detachCamera() {
    if (!attachedCameraTank) return false;
    const tank = attachedCameraTank;
    cameraHologram?.removeFromParent();
    if (options.camera) {
      const camera = options.camera;
      tank.root.updateMatrixWorld(true);
      camera.updateWorldMatrix(true, false);
      const worldPosition = camera.getWorldPosition(new THREE.Vector3());
      const worldQuaternion = camera.getWorldQuaternion(new THREE.Quaternion());
      scene.add(camera);
      camera.position.copy(worldPosition);
      camera.quaternion.copy(worldQuaternion);
    }
    attachedCameraTank = null;
    setTankLocalView(tank, false);
    return true;
  }

  function drawHolographicMap(ctx, tank, bounds, factor = 1) {
    const { x, y, width, height } = bounds;
    const centerX = x + width * 0.5;
    const originY = y + height * 0.9;
    const scale = Math.min(width * 0.44, height * 0.78) / 90;
    const contacts = (options.getRadarContacts?.(tank) || [])
      .filter((contact) => contact.team !== tank.team
        && [contact.x, contact.z].every(Number.isFinite))
      .map((contact) => ({
        ...contact,
        dx: contact.x - tank.pos.x,
        dz: contact.z - tank.pos.z
      }))
      .filter((contact) => Math.hypot(contact.dx, contact.dz) <= 180)
      .sort((a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz));
    const target = contacts[0] || null;
    const destination = target || { dx: Math.sin(tank.yaw) * 90, dz: Math.cos(tank.yaw) * 90 };
    const right = destination.dx * Math.cos(tank.yaw) - destination.dz * Math.sin(tank.yaw);
    const forward = destination.dx * Math.sin(tank.yaw) + destination.dz * Math.cos(tank.yaw);
    const pointX = THREE.MathUtils.clamp(centerX + right * scale, x + 5 * factor, x + width - 5 * factor);
    const pointY = THREE.MathUtils.clamp(originY - forward * scale * 0.55, y + 10 * factor, originY - 4 * factor);

    ctx.save();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.28)';
    ctx.lineWidth = factor;
    for (const distance of [25, 50, 75]) {
      ctx.beginPath();
      ctx.ellipse(centerX, originY, distance * scale, distance * scale * 0.52, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([3 * factor, 4 * factor]);
    ctx.beginPath();
    ctx.moveTo(centerX, originY);
    ctx.lineTo(centerX, y + 8 * factor);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = target ? '#fb7185' : '#5eead4';
    ctx.fillStyle = target ? '#fb7185' : '#5eead4';
    ctx.lineWidth = 2 * factor;
    ctx.beginPath();
    ctx.moveTo(centerX, originY);
    ctx.lineTo(pointX, pointY);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pointX, pointY, 3.5 * factor, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d1fae5';
    ctx.beginPath();
    ctx.moveTo(centerX, originY - 7 * factor);
    ctx.lineTo(centerX - 4 * factor, originY + factor);
    ctx.lineTo(centerX + 4 * factor, originY + factor);
    ctx.closePath();
    ctx.fill();
    ctx.font = `${8 * factor}px monospace`;
    ctx.fillStyle = target ? '#fda4af' : '#99f6e4';
    ctx.fillText(
      target ? `TARGET ${Math.round(Math.hypot(target.dx, target.dz))}m` : 'FORWARD ROUTE',
      x + 4 * factor,
      y + 8 * factor
    );
    ctx.restore();
  }

  function attachCameraHologram() {
    if (!options.camera) return;
    if (!cameraHologram) {
      cameraHologramCanvas = document.createElement('canvas');
      cameraHologramCanvas.width = 1024;
      cameraHologramCanvas.height = 320;
      cameraHologramContext = cameraHologramCanvas.getContext('2d');
      if (!cameraHologramContext) throw new Error('Could not create tank hologram canvas context.');
      cameraHologramTexture = new THREE.CanvasTexture(cameraHologramCanvas);
      cameraHologramTexture.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.MeshBasicMaterial({
        map: cameraHologramTexture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide
      });
      cameraHologram = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 0.45), material);
      cameraHologram.position.set(0, -0.39, -1.15);
      cameraHologram.renderOrder = 10000;
      cameraHologram.frustumCulled = false;
    }
    options.camera.add(cameraHologram);
  }

  function drawCameraHologram(tank, aim) {
    if (!cameraHologramContext) return;
    cameraHologram.visible = tank.cameraSeat === 'machineGunner';
    if (!cameraHologram.visible) return;
    const ctx = cameraHologramContext;
    const width = cameraHologramCanvas.width;
    const height = cameraHologramCanvas.height;
    const heading = compassHeading(tank.yaw);
    const speed = Math.abs(tank.speed) * 3.6;
    const hull = Math.max(0, tank.hp / tank.maxHp * 100);
    const seat = tank.cameraSeat === 'machineGunner' ? 'MACHINE GUNNER'
      : tank.cameraSeat === 'gunner' ? 'ARTILLERY GUNNER' : 'DRIVER';
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(2, 18, 24, 0.54)';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.72)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, width - 4, height - 4);
    ctx.fillStyle = '#99f6e4';
    ctx.font = 'bold 22px monospace';
    ctx.fillText(`HOLOGRAPHIC DISPLAY  /  ${seat}`, 22, 32);
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.32)';
    ctx.beginPath();
    ctx.moveTo(20, 42);
    ctx.lineTo(width - 20, 42);
    ctx.stroke();

    const gauges = [
      ['SPD', speed, 120, `${Math.round(speed)}`],
      ['RPM', speed * 480, 7000, `${Math.round(speed * 48)}`],
      ['HDG', heading, 360, `${heading}°`],
      ['HULL', hull, 100, `${Math.round(hull)}%`]
    ];
    for (let index = 0; index < gauges.length; index++) {
      const [label, value, max, display] = gauges[index];
      const x = 85 + index * 132;
      const y = 172;
      const radius = 43;
      const angle = -Math.PI * 0.78 + Math.PI * 1.56 * THREE.MathUtils.clamp(value / max, 0, 1);
      ctx.strokeStyle = 'rgba(94, 234, 212, 0.46)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, radius, Math.PI * 0.22, Math.PI * 0.78);
      ctx.stroke();
      ctx.strokeStyle = '#5eead4';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle) * radius * 0.76, y + Math.sin(angle) * radius * 0.76);
      ctx.stroke();
      ctx.fillStyle = '#ccfbf1';
      ctx.font = 'bold 17px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(label, x, y - 11);
      ctx.fillStyle = '#f0fdfa';
      ctx.font = 'bold 18px monospace';
      ctx.fillText(display, x, y + 29);
    }
    ctx.textAlign = 'start';
    ctx.fillStyle = '#ccfbf1';
    ctx.font = '16px monospace';
    ctx.fillText(`GPS ${tank.pos.x.toFixed(1)} / ${tank.pos.z.toFixed(1)}`, 28, 284);
    ctx.fillText(`RANGE ${Number.isFinite(aim?.distance) ? `${Math.round(aim.distance)} m` : '--'}`, 355, 284);
    ctx.fillStyle = aim?.target ? '#fda4af' : '#99f6e4';
    ctx.fillText(aim?.target?.name || (aim?.target ? 'TARGET LOCK' : 'FORWARD ROUTE'), 600, 284);
    drawHolographicMap(ctx, tank, { x: 660, y: 48, width: 340, height: 218 });
    cameraHologramTexture.needsUpdate = true;
  }

  function renderScreenFeeds(tank) {
    const renderer = options.renderer;
    if (!renderer) return;
    const now = performance.now();
    if (now - lastScreenFeedUpdate < 50) return;
    lastScreenFeedUpdate = now;
    if (!driverFeedTarget) {
      driverFeedTarget = new THREE.WebGLRenderTarget(512, 256);
      scopeFeedTarget = new THREE.WebGLRenderTarget(512, 256);
      driverFeedTarget.texture.colorSpace = THREE.SRGBColorSpace;
      scopeFeedTarget.texture.colorSpace = THREE.SRGBColorSpace;
      driverFeedTarget.texture.wrapT = THREE.RepeatWrapping;
      driverFeedTarget.texture.repeat.y = -1;
      driverFeedTarget.texture.offset.y = 1;
      driverFeedTarget.texture.updateMatrix();
      driverFeedCamera = new THREE.PerspectiveCamera(60, 2, 0.05, 800);
      scopeFeedCamera = new THREE.PerspectiveCamera(14, 2, 0.05, 800);
    }

    const driverDisplay = tank.screenDisplays.find((display) => display.role === 'driver-main');
    const scopeDisplay = tank.screenDisplays.find((display) => display.role === 'gunner-sight');
    if (driverDisplay?.material.map !== driverFeedTarget.texture) {
      driverDisplay.material.map = driverFeedTarget.texture;
      driverDisplay.material.needsUpdate = true;
    }
    if (scopeDisplay?.material.uniforms) {
      scopeDisplay.material.uniforms.feedMap.value = scopeFeedTarget.texture;
    }

    tank.root.updateMatrixWorld(true);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(tank.root.quaternion).normalize();
    const driverPosition = new THREE.Vector3(0, 1.65, TANK_LENGTH * 0.5 + 0.35)
      .applyMatrix4(tank.root.matrixWorld);
    driverFeedCamera.position.copy(driverPosition);
    driverFeedCamera.up.set(0, 1, 0);
    driverFeedCamera.lookAt(driverPosition.clone().addScaledVector(forward, 100).add(new THREE.Vector3(0, 1.2, 0)));
    driverFeedCamera.updateProjectionMatrix();

    const scopePosition = tank.muzzle
      ? tank.muzzle.getWorldPosition(new THREE.Vector3())
      : driverPosition.clone();
    const scopeDirection = getGunDirection(tank);
    scopeFeedCamera.position.copy(scopePosition).addScaledVector(scopeDirection, 0.5);
    scopeFeedCamera.up.set(0, 1, 0);
    scopeFeedCamera.lookAt(scopePosition.clone().addScaledVector(scopeDirection, 300));
    scopeFeedCamera.fov = 14 / tank.scopeZoom;
    scopeFeedCamera.updateProjectionMatrix();

    const showDriverFeed = tank.cameraSeat === 'driver';
    const showScopeFeed = tank.cameraSeat === 'gunner';
    const previousTarget = renderer.getRenderTarget();
    const previousViewport = renderer.getViewport(new THREE.Vector4());
    const previousScissor = renderer.getScissor(new THREE.Vector4());
    const previousScissorTest = renderer.getScissorTest();
    const tankVisible = tank.root.visible;
    const hiddenObjects = (options.getScreenFeedHiddenObjects?.() || [])
      .filter((object) => object?.visible)
      .map((object) => [object, object.visible]);
    tank.root.visible = false;
    for (const [object] of hiddenObjects) object.visible = false;
    try {
      if (showDriverFeed) {
        renderer.setRenderTarget(driverFeedTarget);
        renderer.clear();
        renderer.render(scene, driverFeedCamera);
      }
      if (showScopeFeed) {
        renderer.setRenderTarget(scopeFeedTarget);
        renderer.clear();
        renderer.render(scene, scopeFeedCamera);
      }
    } finally {
      tank.root.visible = tankVisible;
      for (const [object, visible] of hiddenObjects) object.visible = visible;
      renderer.setRenderTarget(previousTarget);
      renderer.setViewport(previousViewport);
      renderer.setScissor(previousScissor);
      renderer.setScissorTest(previousScissorTest);
    }
  }

  function drawTankScreens(tank, aim) {
    const position = tank.pos;
    const heading = compassHeading(tank.yaw);
    const speed = tank.speed * 3.6;
    const hullPercent = Math.max(0, tank.hp / tank.maxHp * 100);
    const scale = (context, canvas, title) => {
      const factor = canvas.width / 256;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#061119';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.strokeStyle = '#1c5d5b';
      context.lineWidth = Math.max(1, factor);
      context.strokeRect(factor, factor, canvas.width - factor * 2, canvas.height - factor * 2);
      context.fillStyle = '#8ee8ce';
      context.font = `bold ${11 * factor}px monospace`;
      context.fillText(title, 8 * factor, 16 * factor);
      context.strokeStyle = 'rgba(86, 167, 153, 0.2)';
      context.beginPath();
      context.moveTo(6 * factor, 22 * factor);
      context.lineTo(canvas.width - 6 * factor, 22 * factor);
      context.stroke();
      return factor;
    };

    for (const display of tank.screenDisplays) {
      const { context: ctx, canvas, role, texture } = display;
      const factor = scale(ctx, canvas, role.replace(/-/g, ' ').toUpperCase());
      const text = (value, x, y, size = 10, color = '#b7d5d0') => {
        ctx.fillStyle = color;
        ctx.font = `${size * factor}px monospace`;
        ctx.fillText(String(value), x * factor, y * factor);
      };
      const drawGauge = (cx, cy, label, value, max, display) => {
        const x = cx * factor;
        const y = cy * factor;
        const radius = 15 * factor;
        const angle = -Math.PI * 0.78 + Math.PI * 1.56 * THREE.MathUtils.clamp(value / max, 0, 1);
        ctx.strokeStyle = '#327c70';
        ctx.lineWidth = factor;
        ctx.beginPath();
        ctx.arc(x, y, radius, Math.PI * 0.22, Math.PI * 0.78);
        ctx.stroke();
        ctx.strokeStyle = '#8ee8ce';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(angle) * radius * 0.78, y + Math.sin(angle) * radius * 0.78);
        ctx.stroke();
        ctx.fillStyle = '#b7d5d0';
        ctx.font = `${6 * factor}px monospace`;
        ctx.textAlign = 'center';
        ctx.fillText(label, x, y - 5 * factor);
        ctx.fillStyle = '#e1fff6';
        ctx.font = `bold ${6 * factor}px monospace`;
        ctx.fillText(display, x, y + 10 * factor);
        ctx.textAlign = 'start';
      };

      if (role === 'driver-main') {
        drawGauge(31, 48, 'SPD', Math.abs(speed), 120, `${Math.abs(speed).toFixed(0)}`);
        drawGauge(79, 48, 'RPM', Math.abs(speed) * 480, 7000, `${Math.round(Math.abs(speed) * 48)}`);
        drawGauge(31, 94, 'HDG', heading, 360, `${heading.toFixed(0)}°`);
        drawGauge(79, 94, 'HULL', hullPercent, 100, `${hullPercent.toFixed(0)}%`);
        drawHolographicMap(ctx, tank, { x: 126 * factor, y: 25 * factor, width: 124 * factor, height: 97 * factor }, factor);
        text(`GPS ${position.x.toFixed(1)} / ${position.z.toFixed(1)}`, 130, 123, 7, '#8ee8ce');
      } else if (role === 'driver-left') {
        text(`HEADING ${heading.toFixed(0)}°`, 10, 43);
        text(`ROLL ${(tank.roll * 180 / Math.PI).toFixed(1)}°`, 10, 62);
        text(`PITCH ${(tank.pitch * 180 / Math.PI).toFixed(1)}°`, 10, 81);
        text(speed < -0.5 ? 'REVERSE' : speed > 0.5 ? 'FORWARD' : 'STOPPED', 10, 105, 11, '#8ee8ce');
      } else if (role === 'driver-right') {
        text('ENGINE', 10, 44, 10, '#8ee8ce');
        text(`${Math.abs(speed).toFixed(0)} km/h`, 10, 63, 14, '#e1fff6');
        text(`HULL ${hullPercent.toFixed(0)}%`, 10, 84, 11, hullPercent < 30 ? '#ff7a66' : '#9df2bb');
        text(`TURRET ${compassHeading(tank.yaw + tank.turretYaw)}°`, 10, 105);
      } else if (role === 'gunner-sight') {
        const distance = aim?.distance;
        text(`RANGE ${Number.isFinite(distance) ? `${distance.toFixed(0)} m` : '---'}`, 12, 42, 12, '#8ee8ce');
        text(`AIM ${aim?.target?.name || (aim?.target ? 'CONTACT' : 'NO CONTACT')}`, 12, 61);
        const centerX = canvas.width * 0.5;
        const centerY = canvas.height * 0.62;
        const radius = 30 * factor;
        ctx.strokeStyle = '#7ce7cf';
        ctx.lineWidth = 1.5 * factor;
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.moveTo(centerX - radius * 1.7, centerY);
        ctx.lineTo(centerX + radius * 1.7, centerY);
        ctx.moveTo(centerX, centerY - radius * 1.7);
        ctx.lineTo(centerX, centerY + radius * 1.7);
        ctx.stroke();
        ctx.fillStyle = '#d7fff5';
        ctx.fillRect(centerX - factor, centerY - factor, factor * 2, factor * 2);
      } else if (role === 'gunner-status') {
        text(`TURRET ${compassHeading(tank.yaw + tank.turretYaw)}°`, 10, 40);
        text(`GUN ${(tank.gunPitch * 180 / Math.PI).toFixed(1)}°`, 10, 57);
        text(`RANGE ${Number.isFinite(aim?.distance) ? `${aim.distance.toFixed(0)} m` : '---'}`, 10, 74);
        text(`HULL ${hullPercent.toFixed(0)}%`, 10, 91, 10, hullPercent < 30 ? '#ff7a66' : '#9df2bb');
        text(`ZOOM x${tank.scopeZoom.toFixed(1)}`, 10, 108, 10, '#8ee8ce');
      } else if (role === 'commander-map') {
        const centerX = 64 * factor;
        const centerY = 76 * factor;
        const radius = 47 * factor;
        ctx.strokeStyle = '#2c7770';
        ctx.lineWidth = factor;
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.moveTo(centerX - radius, centerY);
        ctx.lineTo(centerX + radius, centerY);
        ctx.moveTo(centerX, centerY - radius);
        ctx.lineTo(centerX, centerY + radius);
        ctx.stroke();
        ctx.fillStyle = '#f4cf67';
        ctx.beginPath();
        ctx.moveTo(centerX, centerY - 5 * factor);
        ctx.lineTo(centerX - 4 * factor, centerY + 4 * factor);
        ctx.lineTo(centerX + 4 * factor, centerY + 4 * factor);
        ctx.fill();
        for (const contact of options.getRadarContacts?.(tank) || []) {
          const dx = contact.x - position.x;
          const dz = contact.z - position.z;
          const relativeX = dx * Math.cos(tank.yaw) - dz * Math.sin(tank.yaw);
          const relativeZ = dx * Math.sin(tank.yaw) + dz * Math.cos(tank.yaw);
          const distance = Math.hypot(relativeX, relativeZ);
          if (distance > 180) continue;
          const x = centerX + relativeX / 180 * radius;
          const y = centerY - relativeZ / 180 * radius;
          ctx.fillStyle = contact.team === tank.team ? '#5cb9ff' : '#ff6b5d';
          ctx.beginPath();
          ctx.arc(x, y, 2.5 * factor, 0, Math.PI * 2);
          ctx.fill();
        }
        text(`GPS ${position.x.toFixed(1)} / ${position.z.toFixed(1)}`, 126, 48, 9, '#8ee8ce');
        text(`HDG ${heading.toFixed(0)}°`, 126, 66);
        text(`SPD ${Math.abs(speed).toFixed(0)} km/h`, 126, 84);
        text(`RANGE 180 m`, 126, 102, 9);
      }
      texture.needsUpdate = true;
    }
  }

  function drawHolographicRoute(tank) {
    const canvas = hud.querySelector('.tank-route-map');
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(2, 17, 22, 0.82)';
    ctx.fillRect(0, 0, width, height);
    drawHolographicMap(ctx, tank, { x: 0, y: 0, width, height });
  }

  for (const spawn of spawnPoints) tanks.push(makeTank(spawn));

  function scatterTankParts(tank) {
    if (attachedCameraTank === tank) detachCamera();
    setTankLocalView(tank, false);
    tank.root.updateMatrixWorld(true);
    for (const debris of debrisPieces) {
      if (debris.ownerTankId === tank.id) debris.life = Math.min(debris.life, 0.4);
    }
    tank.root.traverse((object) => {
      if (!object.isMesh || !TANK_DEBRIS_PART.test(object.name)) return;
      const piece = object.clone(false);
      object.matrixWorld.decompose(piece.position, piece.quaternion, piece.scale);
      piece.matrixAutoUpdate = true;
      piece.castShadow = true;
      piece.receiveShadow = true;
      const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
      const materials = sourceMaterials.map((material) => {
        const clone = material.clone();
        clone.transparent = true;
        clone.depthWrite = false;
        clone.needsUpdate = true;
        return clone;
      });
      piece.material = Array.isArray(object.material) ? materials : materials[0];
      scene.add(piece);
      const direction = piece.position.clone().sub(tank.pos);
      if (direction.lengthSq() < 0.01) direction.set(Math.random() - 0.5, 0.4, Math.random() - 0.5);
      direction.normalize();
      direction.multiplyScalar(2 + Math.random() * 8);
      direction.y += 4 + Math.random() * 8;
      debrisPieces.push({
        mesh: piece,
        materials,
        velocity: direction,
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9
        ),
        ownerTankId: tank.id,
        life: 9 + Math.random() * 7
      });
    });
    tank.root.visible = false;
  }

  function respawnTank(tank) {
    if (attachedCameraTank === tank) detachCamera();
    setTankLocalView(tank, false);
    const terrainHeight = options.groundHeightAt?.(tank.spawn.x, tank.spawn.z);
    tank.pos.set(tank.spawn.x, Number.isFinite(terrainHeight) ? terrainHeight : tank.spawn.y, tank.spawn.z);
    tank.yaw = tank.spawn.yaw;
    tank.speed = 0;
    tank.pitch = 0;
    tank.roll = 0;
    tank.verticalVelocity = 0;
    tank.pitchVelocity = 0;
    tank.rollVelocity = 0;
    tank.hp = tank.maxHp;
    tank.destroyed = false;
    tank.driverId = null;
    tank.gunnerId = null;
    tank.machineGunnerId = null;
    tank.driverTeam = null;
    tank.fireCooldown = 0;
    tank.machineGunCooldown = 0;
    tank.machineGunSeq = 0;
    tank.machineGunOrigin = null;
    tank.machineGunEnd = null;
    tank.turretYaw = 0;
    tank.gunPitch = 0;
    tank.lastAudioTurretYaw = 0;
    tank.turretAudioChangedAt = 0;
    tank.respawnAt = 0;
    tank.lastHitByUid = null;
    tank.lastHitByName = null;
    tank.lastHitByTeam = null;
    tank.lastAudioTurretYaw = 0;
    tank.root.visible = true;
    tank.root.position.copy(tank.pos);
    tank.root.rotation.set(0, tank.yaw, 0, 'YXZ');
    if (tank.turret) tank.turret.rotation.y = 0;
    if (tank.gunPivot) tank.gunPivot.rotation.x = 0;
    if (tank.muzzleFlash) tank.muzzleFlash.visible = false;
    tank.mixer.stopAllAction();
    if (tank.actions.Idle) tank.actions.Idle.reset().play();
    if (tank.actions.Drive) {
      tank.actions.Drive.reset().play();
      tank.actions.Drive.paused = true;
      tank.actions.Drive.setEffectiveWeight(0);
    }
    if (tank.actions.Engine_Run) {
      tank.actions.Engine_Run.reset().play();
      tank.actions.Engine_Run.paused = true;
      tank.actions.Engine_Run.setEffectiveWeight(0);
    }
  }

  function updateTransientEffects(step) {
    for (let i = tracers.length - 1; i >= 0; i--) {
      const tracer = tracers[i];
      tracer.life -= step;
      tracer.material.opacity = Math.max(0, tracer.life / 0.12);
      if (tracer.life <= 0) {
        scene.remove(tracer.mesh);
        tracer.geometry.dispose();
        tracer.material.dispose();
        tracers.splice(i, 1);
      }
    }
    for (let i = debrisPieces.length - 1; i >= 0; i--) {
      const debris = debrisPieces[i];
      debris.life -= step;
      if (debris.life <= 0) {
        scene.remove(debris.mesh);
        for (const material of debris.materials) material.dispose();
        debrisPieces.splice(i, 1);
        continue;
      }
      debris.velocity.y -= 11 * step;
      debris.mesh.position.addScaledVector(debris.velocity, step);
      const groundY = sampleGroundHeight(debris.mesh.position.x, debris.mesh.position.z, debris.mesh.position.y);
      if (debris.mesh.position.y < groundY + 0.12) {
        debris.mesh.position.y = groundY + 0.12;
        debris.velocity.y = Math.abs(debris.velocity.y) * 0.24;
        debris.velocity.x *= 0.72;
        debris.velocity.z *= 0.72;
      }
      debris.mesh.rotation.x += debris.spin.x * step;
      debris.mesh.rotation.y += debris.spin.y * step;
      debris.mesh.rotation.z += debris.spin.z * step;
      const opacity = Math.min(1, debris.life / 2.5);
      for (const material of debris.materials) material.opacity = opacity;
    }
    for (let i = effects.length - 1; i >= 0; i--) {
      const effect = effects[i];
      effect.life -= step;
      if (effect.life <= 0) {
        scene.remove(effect.mesh);
        effect.material.dispose();
        effects.splice(i, 1);
        continue;
      }
      effect.velocity.y -= 2.2 * step;
      effect.mesh.position.addScaledVector(effect.velocity, step);
      effect.mesh.scale.addScalar(0.5 * step);
      effect.material.opacity = Math.max(0, effect.life / effect.maxLife * 0.8);
    }
  }

  function getTankSupportPoints(tank, x, z) {
    const forwardX = Math.sin(tank.yaw), forwardZ = Math.cos(tank.yaw);
    const rightX = Math.cos(tank.yaw), rightZ = -Math.sin(tank.yaw);
    const frontBack = TANK_COLLISION_LENGTH * 0.5, side = TANK_COLLISION_WIDTH * 0.5;
    const points = [{ x, z }];
    for (const forward of [-frontBack, frontBack]) {
      points.push({
        x: x + forwardX * forward,
        z: z + forwardZ * forward
      });
      for (const lateral of [-side, side]) {
        points.push({
          x: x + forwardX * forward + rightX * lateral,
          z: z + forwardZ * forward + rightZ * lateral
        });
      }
    }
    return points;
  }

  function rampHeightAt(ramp, x, z) {
    if (ramp.disabled) return null;
    const along = ramp.axis === 'x' ? x : z;
    const across = ramp.axis === 'x' ? z - ramp.z : x - ramp.x;
    if (Math.abs(across) > ramp.width * 0.5) return null;
    const center = ramp.axis === 'x' ? ramp.x : ramp.z;
    const progress = ((along - center) * ramp.dir) / ramp.length;
    if (progress < 0 || progress > 1) return null;
    return ramp.baseY + progress * ramp.height;
  }

  function rampSupportsTank(ramp, supportPoints) {
    return supportPoints.some((point) => rampHeightAt(ramp, point.x, point.z) !== null);
  }

  function isRampLandingBox(ramp, box, x, z) {
    const along = ramp.axis === 'x' ? x : z;
    const across = ramp.axis === 'x' ? z - ramp.z : x - ramp.x;
    if (Math.abs(across) > ramp.width * 0.5 + TANK_COLLISION_WIDTH * 0.5) return false;
    const start = ramp.axis === 'x' ? ramp.x : ramp.z;
    const end = start + ramp.dir * ramp.length;
    const nearEndpoint = TANK_COLLISION_LENGTH * 0.5 + 0.5;
    const boxCovers = (endpoint) => ramp.axis === 'x'
      ? box.minX <= endpoint + 0.5 && box.maxX >= endpoint - 0.5
        && box.minZ <= ramp.z + ramp.width * 0.5 && box.maxZ >= ramp.z - ramp.width * 0.5
      : box.minZ <= endpoint + 0.5 && box.maxZ >= endpoint - 0.5
        && box.minX <= ramp.x + ramp.width * 0.5 && box.maxX >= ramp.x - ramp.width * 0.5;
    const atStart = Math.abs(along - start) <= nearEndpoint
      && Math.abs(box.maxY - ramp.baseY) <= 0.2 && boxCovers(start);
    const atEnd = Math.abs(along - end) <= nearEndpoint
      && Math.abs(box.maxY - (ramp.baseY + ramp.height)) <= 0.2 && boxCovers(end);
    return (atStart || atEnd) && box.minY < box.maxY;
  }

  function terrainHeightAt(x, z) {
    const terrainHeight = options.groundHeightAt?.(x, z);
    let bestY = Number.isFinite(terrainHeight) ? terrainHeight : 1.2;
    for (const ramp of stairRamps) {
      const height = rampHeightAt(ramp, x, z);
      if (height !== null) bestY = Math.max(bestY, height);
    }
    return bestY;
  }

  function surfaceHeightAt(x, z, currentY) {
    let bestY = terrainHeightAt(x, z);
    for (const box of colliders) {
      if (box.stairRamp) continue;
      if (x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ
        && box.maxY <= currentY + 1.25 && box.maxY > bestY) bestY = box.maxY;
    }
    return bestY;
  }

  function sampleGroundHeight(x, z, currentY) {
    return surfaceHeightAt(x, z, currentY);
  }

  function isTankSupportSurface(box) {
    const footprint = Math.min(box.maxX - box.minX, box.maxZ - box.minZ);
    const thickness = box.maxY - box.minY;
    return thickness <= 0.75 && thickness <= footprint * 0.45;
  }

  function getSuspensionTarget(tank, x, z) {
    const forwardX = Math.sin(tank.yaw), forwardZ = Math.cos(tank.yaw);
    const rightX = Math.cos(tank.yaw), rightZ = -Math.sin(tank.yaw);
    const halfLength = TANK_LENGTH * 0.38, halfWidth = TANK_WIDTH * 0.34;
    const points = [
      { forward: halfLength, side: -halfWidth },
      { forward: halfLength, side: halfWidth },
      { forward: -halfLength, side: -halfWidth },
      { forward: -halfLength, side: halfWidth }
    ].map(({ forward, side }) => ({
      x: x + forwardX * forward + rightX * side,
      z: z + forwardZ * forward + rightZ * side
    }));
    const heights = points.map((point) => terrainHeightAt(point.x, point.z));
    for (const box of colliders) {
      if (box.stairRamp || !isTankSupportSurface(box) || box.maxY > tank.pos.y + 1.25) continue;
      for (let i = 0; i < points.length; i++) {
        const point = points[i];
        if (point.x >= box.minX && point.x <= box.maxX && point.z >= box.minZ && point.z <= box.maxZ
          && box.maxY > heights[i]) heights[i] = box.maxY;
      }
    }
    const [frontLeft, frontRight, rearLeft, rearRight] = heights;
    const front = (frontLeft + frontRight) * 0.5;
    const rear = (rearLeft + rearRight) * 0.5;
    const left = (frontLeft + rearLeft) * 0.5;
    const right = (frontRight + rearRight) * 0.5;
    return {
      y: (front + rear) * 0.5,
      pitch: THREE.MathUtils.clamp(Math.atan2(rear - front, halfLength * 2), -TANK_MAX_PITCH, TANK_MAX_PITCH),
      roll: THREE.MathUtils.clamp(Math.atan2(right - left, halfWidth * 2), -TANK_MAX_ROLL, TANK_MAX_ROLL)
    };
  }

  function springTo(value, velocity, target, dt, frequency, angular = false) {
    const delta = angular ? normalizeAngle(value - target) : value - target;
    const c = velocity + frequency * delta;
    const decay = Math.exp(-frequency * dt);
    return {
      value: target + (delta + c * dt) * decay,
      velocity: (velocity - frequency * c * dt) * decay
    };
  }

  function updateSuspension(tank, target, dt) {
    const y = springTo(tank.pos.y, tank.verticalVelocity, target.y, dt, 18);
    const pitch = springTo(tank.pitch, tank.pitchVelocity, target.pitch, dt, 15, true);
    const roll = springTo(tank.roll, tank.rollVelocity, target.roll, dt, 14, true);
    tank.pos.y = y.value;
    tank.verticalVelocity = y.velocity;
    tank.pitch = THREE.MathUtils.clamp(pitch.value, -TANK_MAX_PITCH, TANK_MAX_PITCH);
    tank.pitchVelocity = pitch.velocity;
    tank.roll = THREE.MathUtils.clamp(roll.value, -TANK_MAX_ROLL, TANK_MAX_ROLL);
    tank.rollVelocity = roll.velocity;
  }

  function updateTankTransform(tank) {
    tank.root.position.copy(tank.pos);
    tank.root.rotation.set(tank.pitch, tank.yaw, tank.roll, 'YXZ');
  }

  function getGunDirection(tank) {
    return new THREE.Vector3(0, 0, 1)
      .applyAxisAngle(new THREE.Vector3(1, 0, 0), -tank.gunPitch)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), tank.turretYaw)
      .applyQuaternion(tank.root.quaternion)
      .normalize();
  }

  function setTankAim(tank, worldYaw, worldPitch) {
    const horizontal = Math.cos(worldPitch);
    const localDirection = new THREE.Vector3(
      Math.sin(worldYaw) * horizontal,
      Math.sin(worldPitch),
      Math.cos(worldYaw) * horizontal
    ).applyQuaternion(tank.root.quaternion.clone().invert()).normalize();
    tank.turretYaw = normalizeAngle(Math.atan2(localDirection.x, localDirection.z));
    tank.gunPitch = THREE.MathUtils.clamp(
      Math.asin(THREE.MathUtils.clamp(localDirection.y, -1, 1)),
      -0.2,
      0.62
    );
  }

  function hasWorldCollision(tank, x, z, y) {
    const cos = Math.cos(tank.yaw), sin = Math.sin(tank.yaw);
    const halfTankX = TANK_COLLISION_WIDTH * 0.5, halfTankZ = TANK_COLLISION_LENGTH * 0.5;
    const supportPoints = getTankSupportPoints(tank, x, z);
    const supportedRamp = stairRamps.find((ramp) => rampSupportsTank(ramp, supportPoints));
    return colliders.some((box) => {
      if (box.stairRamp && rampSupportsTank(box.stairRamp, supportPoints)) return false;
      if (supportedRamp && !box.stairRamp && isRampLandingBox(supportedRamp, box, x, z)) return false;
      if (box.maxY <= y + 0.15 || box.minY >= y + 2.7) return false;
      const halfBoxX = (box.maxX - box.minX) * 0.5;
      const halfBoxZ = (box.maxZ - box.minZ) * 0.5;
      const dx = x - (box.minX + box.maxX) * 0.5;
      const dz = z - (box.minZ + box.maxZ) * 0.5;
      return Math.abs(dx) < halfBoxX + halfTankX * Math.abs(cos) + halfTankZ * Math.abs(sin)
        && Math.abs(dz) < halfBoxZ + halfTankX * Math.abs(sin) + halfTankZ * Math.abs(cos)
        && Math.abs(dx * cos - dz * sin) < halfTankX + halfBoxX * Math.abs(cos) + halfBoxZ * Math.abs(sin)
        && Math.abs(dx * sin + dz * cos) < halfTankZ + halfBoxX * Math.abs(sin) + halfBoxZ * Math.abs(cos);
    });
  }

  function spawnEffect(position, color, velocity, life, scale) {
    if (effects.length >= 100) return;
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false });
    const mesh = new THREE.Mesh(fxGeometry, material);
    mesh.position.copy(position);
    mesh.scale.setScalar(scale);
    scene.add(mesh);
    effects.push({ mesh, material, velocity, life, maxLife: life });
  }

  function spawnTracer(start, end) {
    const geometry = new THREE.BufferGeometry().setFromPoints([start, end]);
    const material = new THREE.LineBasicMaterial({
      color: 0x75fff0,
      transparent: true,
      opacity: 0.9,
      depthWrite: false
    });
    const mesh = new THREE.Line(geometry, material);
    scene.add(mesh);
    tracers.push({ mesh, geometry, material, life: 0.12 });
  }

  function spawnExplosion(position, radius, source) {
    for (let i = 0; i < 32; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 3 + Math.random() * 15;
      spawnEffect(
        position.clone().add(new THREE.Vector3(0, 0.7, 0)),
        i % 3 === 0 ? 0x292524 : i % 2 === 0 ? 0xffd166 : 0xf97316,
        new THREE.Vector3(Math.cos(angle) * speed, 3 + Math.random() * 11, Math.sin(angle) * speed),
        0.45 + Math.random() * 0.65,
        1.1 + Math.random() * 1.8
      );
    }
    options.onExplosion?.({
      pos: position.clone(),
      radius,
      maxDamage: source.maxDamage,
      sourceUid: source.uid,
      sourceName: source.name,
      sourceTeam: source.team,
      sourceTankId: source.tankId
    });
  }

  function explodeTank(tank) {
    if (!tank.destroyed) return;
    const sourceUid = tank.lastHitByUid || tank.driverId;
    const sourceName = tank.lastHitByName || 'รถถัง';
    const sourceTeam = tank.lastHitByTeam || tank.driverTeam || tank.team;
    tank.speed = 0;
    tank.respawnAt = Date.now() + TANK_RESPAWN_MS;
    scatterTankParts(tank);
    spawnExplosion(tank.pos, 13, {
      maxDamage: 260,
      uid: sourceUid,
      name: sourceName,
      team: sourceTeam,
      tankId: tank.id
    });
    tank.driverId = null;
    tank.gunnerId = null;
    tank.machineGunnerId = null;
    tank.driverTeam = null;
  }

  function applyDamage(tank, damage, source = {}) {
    if (tank.destroyed || !Number.isFinite(damage) || damage <= 0) return false;
    tank.lastHitByUid = source.uid || tank.lastHitByUid;
    tank.lastHitByName = source.name || tank.lastHitByName;
    tank.lastHitByTeam = source.team || tank.lastHitByTeam;
    tank.hp = Math.max(0, tank.hp - damage);
    if (tank.hp === 0) {
      tank.destroyed = true;
      explodeTank(tank);
      return true;
    }
    return false;
  }

  function fire(tank, input) {
    if (tank.destroyed || tank.fireCooldown > 0 || !tank.gunnerId) return false;
    tank.fireCooldown = FIRE_INTERVAL;
    const worldYaw = Number.isFinite(input.aimYaw) ? input.aimYaw : tank.yaw + tank.turretYaw;
    const worldPitch = Number.isFinite(input.aimPitch) ? input.aimPitch : 0;
    setTankAim(tank, worldYaw, worldPitch);
    if (tank.turret) tank.turret.rotation.y = tank.turretYaw;
    if (tank.gunPivot) tank.gunPivot.rotation.x = -tank.gunPitch;
    tank.root.updateMatrixWorld(true);
    const muzzle = tank.muzzle ? tank.muzzle.getWorldPosition(new THREE.Vector3()) : tank.pos.clone().add(new THREE.Vector3(0, 2, 5));
    const direction = getGunDirection(tank);
    const velocity = direction.clone().multiplyScalar(SHELL_SPEED);
    const mesh = new THREE.Mesh(shellGeometry, shellMaterial);
    mesh.position.copy(muzzle);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    scene.add(mesh);
    shells.push({
      mesh,
      pos: muzzle.clone(),
      velocity,
      ownerTankId: tank.id,
      ownerId: tank.gunnerId,
      ownerName: input.sourceName || 'พลรถถัง',
      ownerTeam: input.sourceTeam || tank.driverTeam || tank.team,
      life: 8
    });
    tank.fireSeq++;
    playFireAnimation(tank);
    options.onTankSound?.('shot', tank);
    options.onFire?.(tank, muzzle.clone(), direction.clone());
    return true;
  }

  function fireMachineGun(tank, input) {
    if (tank.destroyed || tank.machineGunCooldown > 0 || !tank.machineGunnerId) return false;
    tank.machineGunCooldown = MACHINE_GUN_INTERVAL;
    const worldYaw = Number.isFinite(input.aimYaw) ? input.aimYaw : tank.yaw + tank.turretYaw;
    const worldPitch = Number.isFinite(input.aimPitch) ? input.aimPitch : 0;
    const originNode = tank.cameraNodes.commander;
    tank.root.updateMatrixWorld(true);
    const origin = originNode
      ? originNode.getWorldPosition(new THREE.Vector3()).add(
        CAMERA_SEAT_OFFSETS.machineGunner.clone()
          .applyQuaternion(originNode.getWorldQuaternion(new THREE.Quaternion()))
      )
      : tank.pos.clone().add(new THREE.Vector3(0, 2, 0));
    const direction = new THREE.Vector3(
      Math.sin(worldYaw) * Math.cos(worldPitch),
      Math.sin(worldPitch),
      Math.cos(worldYaw) * Math.cos(worldPitch)
    ).normalize();
    const end = origin.clone().addScaledVector(direction, 500);
    let obstructionDistance = Infinity;
    for (const box of colliders) {
      const hit = segmentBoxHit(origin, end, box);
      if (hit !== null && hit > 0.01) obstructionDistance = Math.min(obstructionDistance, hit * 500);
    }

    let target = null;
    let targetDistance = Infinity;
    for (const contact of options.getRadarContacts?.(tank) || []) {
      if (![contact.x, contact.y, contact.z].every(Number.isFinite)) continue;
      if (!options.allowFriendlyFire?.() && contact.team === tank.team) continue;
      const offset = new THREE.Vector3(contact.x - origin.x, contact.y - origin.y, contact.z - origin.z);
      const distance = offset.length();
      if (distance < 3 || distance >= targetDistance || distance > obstructionDistance + 1) continue;
      if (offset.normalize().dot(direction) < 0.999) continue;
      target = contact;
      targetDistance = distance;
    }
    if (target) end.copy(origin).addScaledVector(direction, targetDistance);
    else if (Number.isFinite(obstructionDistance)) end.copy(origin).addScaledVector(direction, obstructionDistance);
    const tracerEnd = target || Number.isFinite(obstructionDistance)
      ? end
      : origin.clone().addScaledVector(direction, 70);
    spawnTracer(origin, tracerEnd);
    spawnEffect(origin, 0xffd166, direction.clone().multiplyScalar(5), 0.08, 0.12);
    tank.machineGunSeq++;
    tank.machineGunOrigin = origin.toArray();
    tank.machineGunEnd = tracerEnd.toArray();
    options.onMachineGunFire?.({
      tank,
      actorId: tank.machineGunnerId,
      origin,
      direction,
      end,
      target
    });
    return true;
  }

  function playFireAnimation(tank) {
    const fireAction = tank.actions.Fire;
    if (fireAction) {
      fireAction.reset();
      fireAction.setLoop(THREE.LoopOnce, 1);
      fireAction.clampWhenFinished = false;
      fireAction.play();
    }
    if (tank.muzzleFlash) {
      tank.muzzleFlash.visible = true;
      tank.muzzleFlash.userData.hideAt = performance.now() + 100;
    }
  }

  function raycast(p0, p1, excludedTankId = null) {
    let best = null;
    for (const tank of tanks) {
      if (tank.destroyed || tank.id === excludedTankId || tank.pos.distanceTo(p0) > p0.distanceTo(p1) + 10) continue;
      tank.root.updateMatrixWorld(true);
      const inverse = new THREE.Matrix4().copy(tank.root.matrixWorld).invert();
      const localStart = p0.clone().applyMatrix4(inverse);
      const localEnd = p1.clone().applyMatrix4(inverse);
      const t = segmentBoxHit(localStart, localEnd, {
        minX: -TANK_WIDTH / 2,
        maxX: TANK_WIDTH / 2,
        minY: -0.15,
        maxY: 2.8,
        minZ: -TANK_LENGTH / 2,
        maxZ: TANK_LENGTH / 2
      });
      if (t !== null && (!best || t < best.t)) {
        best = { tank, t, hitPoint: p0.clone().lerp(p1, t) };
      }
    }
    return best;
  }

  function applyBulletHit(hit, damage, source = {}) {
    if (!hit || hit.tank.destroyed) return null;
    const destroyed = applyDamage(hit.tank, damage, source);
    return { friendly: false, destroyed };
  }

  function applyExplosion(center, radius, maxDamage, source = {}) {
    if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(maxDamage) || maxDamage <= 0) return;
    for (const tank of tanks) {
      if (tank.destroyed || tank.id === source.sourceTankId) continue;
      const distance = tank.pos.distanceTo(center);
      if (distance >= radius) continue;
      const amount = maxDamage * (1 - distance / radius);
      applyDamage(tank, amount, source);
      const away = tank.pos.clone().sub(center).setY(0);
      if (away.lengthSq() > 1e-6) {
        away.normalize();
        tank.speed += Math.min(5, amount / 60) * (away.x * Math.sin(tank.yaw) + away.z * Math.cos(tank.yaw));
      }
    }
  }

  function updateShells(dt) {
    for (let i = shells.length - 1; i >= 0; i--) {
      const shell = shells[i];
      shell.life -= dt;
      shell.velocity.y -= SHELL_GRAVITY * dt;
      const next = shell.pos.clone().addScaledVector(shell.velocity, dt);
      let hitT = null;
      for (const box of colliders) {
        const t = segmentBoxHit(shell.pos, next, box);
        if (t !== null && (hitT === null || t < hitT)) hitT = t;
      }
      const tankHit = raycast(shell.pos, next, shell.ownerTankId);
      if (tankHit && tankHit.t < (hitT ?? Infinity) && tankHit.t > 0.025) hitT = tankHit.t;
      const groundY = sampleGroundHeight(next.x, next.z, shell.pos.y);
      if (shell.pos.y > groundY && next.y <= groundY) {
        const t = (shell.pos.y - groundY) / (shell.pos.y - next.y);
        if (hitT === null || t < hitT) hitT = t;
      }

      if (hitT !== null || shell.life <= 0 || next.y < -10) {
        const impact = hitT === null ? next : shell.pos.clone().lerp(next, hitT);
        applyExplosion(impact, SHELL_BLAST_RADIUS, SHELL_TANK_DAMAGE, {
          uid: shell.ownerId,
          name: shell.ownerName,
          team: shell.ownerTeam,
          sourceTankId: shell.ownerTankId
        });
        if (hitT !== null) options.onWorldImpact?.(impact.clone(), SHELL_BLAST_RADIUS, SHELL_STRUCTURE_DAMAGE);
        spawnExplosion(impact, SHELL_BLAST_RADIUS, {
          maxDamage: SHELL_ACTOR_DAMAGE,
          uid: shell.ownerId,
          name: shell.ownerName,
          team: shell.ownerTeam,
          tankId: shell.ownerTankId
        });
        scene.remove(shell.mesh);
        shells.splice(i, 1);
        continue;
      }
      shell.pos.copy(next);
      shell.mesh.position.copy(next);
      shell.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), shell.velocity.clone().normalize());
    }
  }

  function update(dt, now, inputs = {}, actorId = null) {
    if (disposed) return;
    localActorId = actorId;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 1 / 60;
    for (const tank of tanks) {
      if (tank.destroyed) {
        if (tank.respawnAt && Date.now() >= tank.respawnAt) respawnTank(tank);
        else continue;
      }
      const input = inputs[tank.id] || {};
      tank.fireCooldown = Math.max(0, tank.fireCooldown - step);
      tank.machineGunCooldown = Math.max(0, tank.machineGunCooldown - step);
      const hasDriver = !!tank.driverId && !tank.destroyed;
      const throttle = hasDriver ? Math.max(-1, Math.min(1, input.throttle || 0)) : 0;
      const steer = hasDriver ? Math.max(-1, Math.min(1, input.steer || 0)) : 0;
      if (throttle) {
        const acceleration = throttle * (throttle * tank.speed < 0 ? 7.5 : 5.2);
        tank.speed = Math.max(-5, Math.min(14, tank.speed + acceleration * step));
      } else {
        tank.speed *= Math.exp(-(input.brake ? 5.5 : 1.7) * step);
        if (Math.abs(tank.speed) < 0.04) tank.speed = 0;
      }
      const turnScale = 0.26 + Math.min(1, Math.abs(tank.speed) / 8) * 0.44;
      tank.yaw -= steer * turnScale * (tank.speed < -0.1 ? -1 : 1) * step;
      const moveX = Math.sin(tank.yaw) * tank.speed * step;
      const moveZ = Math.cos(tank.yaw) * tank.speed * step;
      const canMoveTo = (x, z) => {
        if (Math.abs(x) >= 490 || Math.abs(z) >= 490) return null;
        const target = getSuspensionTarget(tank, x, z);
        return hasWorldCollision(tank, x, z, target.y) ? null : target;
      };
      let nextX = tank.pos.x + moveX;
      let nextZ = tank.pos.z + moveZ;
      let suspensionTarget = !tank.destroyed ? canMoveTo(nextX, nextZ) : null;
      if (suspensionTarget) {
        tank.pos.x = nextX;
        tank.pos.z = nextZ;
        updateSuspension(tank, suspensionTarget, step);
      } else {
        const xTarget = !tank.destroyed ? canMoveTo(nextX, tank.pos.z) : null;
        const zTarget = !tank.destroyed ? canMoveTo(tank.pos.x, nextZ) : null;
        if (xTarget || zTarget) {
          if (xTarget && zTarget) {
            if (Math.abs(moveX) >= Math.abs(moveZ)) {
              tank.pos.x = nextX;
              suspensionTarget = xTarget;
            } else {
              tank.pos.z = nextZ;
              suspensionTarget = zTarget;
            }
          } else if (xTarget) {
            tank.pos.x = nextX;
            suspensionTarget = xTarget;
          } else {
            tank.pos.z = nextZ;
            suspensionTarget = zTarget;
          }
          tank.speed *= 0.98;
          updateSuspension(tank, suspensionTarget, step);
        } else {
          tank.speed *= Math.exp(-5 * step);
          updateSuspension(tank, getSuspensionTarget(tank, tank.pos.x, tank.pos.z), step);
        }
      }
      updateTankTransform(tank);
      setTankLocalView(tank, Boolean(localActorId
        && [tank.driverId, tank.gunnerId, tank.machineGunnerId].includes(localActorId)));
      tank.root.visible = true;

      if (tank.gunnerId && Number.isFinite(input.gunnerAimYaw)) {
        setTankAim(tank, input.gunnerAimYaw, Number.isFinite(input.gunnerAimPitch) ? input.gunnerAimPitch : 0);
      }
      if (tank.turret) tank.turret.rotation.y = tank.turretYaw;
      if (tank.gunPivot) tank.gunPivot.rotation.x = -tank.gunPitch;
      if (tank.actions.Drive) {
        tank.actions.Drive.paused = Math.abs(tank.speed) < 0.15;
        tank.actions.Drive.setEffectiveWeight(Math.abs(tank.speed) < 0.15 ? 0 : 1);
        tank.actions.Drive.timeScale = tank.speed / 0.4129;
      }
      if (tank.actions.Idle) tank.actions.Idle.setEffectiveWeight(Math.abs(tank.speed) < 0.15 ? 1 : 0);
      if (tank.actions.Engine_Run) {
        const crewed = !!(tank.driverId || tank.gunnerId || tank.machineGunnerId);
        tank.actions.Engine_Run.paused = !crewed;
        tank.actions.Engine_Run.setEffectiveWeight(crewed ? 0.75 : 0);
      }
      if (tank.mixer) tank.mixer.update(step);
      if (tank.muzzleFlash?.visible && now >= tank.muzzleFlash.userData.hideAt) tank.muzzleFlash.visible = false;
      if (input.fire) {
        fire(tank, {
          ...input,
          sourceName: input.sourceName || tank.driverId,
          sourceTeam: input.sourceTeam || tank.driverTeam || tank.team
        });
      }
      if (input.machineGunFire) fireMachineGun(tank, input);
      if (!tank.destroyed && tank.hp / tank.maxHp < 0.42) {
        tank.smokeTimer -= step;
        if (tank.smokeTimer <= 0) {
          tank.smokeTimer = 0.16;
          const smoke = tank.pos.clone().add(new THREE.Vector3(0, 2.5, 0));
          spawnEffect(smoke, tank.hp / tank.maxHp < 0.18 ? 0x292524 : 0x57534e, new THREE.Vector3((Math.random() - 0.5) * 0.8, 1.2, (Math.random() - 0.5) * 0.8), 0.9, 1.2);
        }
      }
    }

    updateShells(step);
    updateTransientEffects(step);
    updateTankAudio();
    updateHud();
  }

  function updateTankAudio() {
    const now = performance.now();
    for (const tank of tanks) {
      const yawDelta = Math.abs(normalizeAngle(tank.turretYaw - tank.lastAudioTurretYaw));
      if (yawDelta > 0.0005) tank.turretAudioChangedAt = now;
      const isLocal = Boolean(localActorId
        && [tank.driverId, tank.gunnerId, tank.machineGunnerId].includes(localActorId));
      const turretTurning = !tank.destroyed
        && (isLocal ? yawDelta > 0.0005 : now - tank.turretAudioChangedAt < 160);
      tank.lastAudioTurretYaw = tank.turretYaw;
      options.setTankAudio?.(tank, isLocal);
      options.setTankTurretAudio?.(tank, turretTurning, isLocal);
    }
  }

  function applyNetworkState(states, actorId = null, dt = 1 / 60) {
    if (disposed) return;
    localActorId = actorId;
    const tankStates = states?.tanks || states;
    for (const tank of tanks) {
      const state = tankStates?.[tank.id];
      if (!state || ![state.x, state.y, state.z, state.yaw, state.speed, state.hp].every(Number.isFinite)) continue;
      const wasDestroyed = tank.destroyed;
      const destroyed = !!state.destroyed;
      if (wasDestroyed && !destroyed) respawnTank(tank);
      tank.pos.set(state.x, state.y, state.z);
      tank.yaw = state.yaw;
      tank.speed = state.speed;
      tank.pitch = Number.isFinite(state.pitch) ? state.pitch : 0;
      tank.roll = Number.isFinite(state.roll) ? state.roll : 0;
      tank.hp = Math.max(0, Math.min(tank.maxHp, state.hp));
      tank.destroyed = destroyed;
      tank.respawnAt = Number.isFinite(state.respawnAt) && state.respawnAt > 0
        ? state.respawnAt
        : destroyed ? tank.respawnAt || Date.now() + TANK_RESPAWN_MS : 0;
      tank.driverId = !destroyed && typeof state.driverId === 'string' && state.driverId ? state.driverId : null;
      tank.gunnerId = !destroyed && typeof state.gunnerId === 'string' && state.gunnerId ? state.gunnerId : null;
      tank.machineGunnerId = !destroyed && typeof state.machineGunnerId === 'string' && state.machineGunnerId
        ? state.machineGunnerId
        : null;
      tank.driverTeam = typeof state.driverTeam === 'string' ? state.driverTeam : tank.team;
      tank.turretYaw = Number.isFinite(state.turretYaw) ? state.turretYaw : 0;
      tank.gunPitch = Number.isFinite(state.gunPitch) ? state.gunPitch : 0;
      const fireSeq = Number.isFinite(state.fireSeq) ? state.fireSeq : tank.fireSeq;
      if (fireSeq > tank.fireSeq) {
        playFireAnimation(tank);
        options.onTankSound?.('shot', tank);
      }
      tank.fireSeq = fireSeq;
      const machineGunSeq = Number.isFinite(state.machineGunSeq) ? state.machineGunSeq : tank.machineGunSeq;
      if (machineGunSeq > tank.machineGunSeq
        && Array.isArray(state.machineGunOrigin) && Array.isArray(state.machineGunEnd)
        && [...state.machineGunOrigin, ...state.machineGunEnd].every(Number.isFinite)) {
        spawnTracer(
          new THREE.Vector3(...state.machineGunOrigin),
          new THREE.Vector3(...state.machineGunEnd)
        );
      }
      tank.machineGunSeq = machineGunSeq;
      tank.machineGunOrigin = Array.isArray(state.machineGunOrigin) ? state.machineGunOrigin : tank.machineGunOrigin;
      tank.machineGunEnd = Array.isArray(state.machineGunEnd) ? state.machineGunEnd : tank.machineGunEnd;
      updateTankTransform(tank);
      setTankLocalView(tank, Boolean(!destroyed && localActorId
        && [tank.driverId, tank.gunnerId, tank.machineGunnerId].includes(localActorId)));
      tank.root.visible = !destroyed;
      if (!wasDestroyed && destroyed) {
        tank.speed = 0;
        tank.driverId = null;
        tank.gunnerId = null;
        tank.machineGunnerId = null;
        tank.driverTeam = null;
        tank.root.updateMatrixWorld(true);
        scatterTankParts(tank);
      }
      if (destroyed) continue;
      if (tank.turret) tank.turret.rotation.y = tank.turretYaw;
      if (tank.gunPivot) tank.gunPivot.rotation.x = -tank.gunPitch;
      const moving = Math.abs(tank.speed) >= 0.15;
      if (tank.actions.Drive) {
        tank.actions.Drive.paused = !moving;
        tank.actions.Drive.setEffectiveWeight(moving ? 1 : 0);
        tank.actions.Drive.timeScale = tank.speed / 0.4129;
      }
      if (tank.actions.Idle) tank.actions.Idle.setEffectiveWeight(moving ? 0 : 1);
      if (tank.actions.Engine_Run) {
        const crewed = !!(tank.driverId || tank.gunnerId || tank.machineGunnerId);
        tank.actions.Engine_Run.paused = !crewed;
        tank.actions.Engine_Run.setEffectiveWeight(crewed ? 0.75 : 0);
      }
      tank.mixer.update(1 / 60);
    }
    updateTransientEffects(Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 1 / 60);
    updateTankAudio();
    updateHud();
  }

  function serialize() {
    const states = Object.fromEntries(tanks.map((tank) => [tank.id, {
      x: +tank.pos.x.toFixed(2),
      y: +tank.pos.y.toFixed(2),
      z: +tank.pos.z.toFixed(2),
      yaw: +tank.yaw.toFixed(3),
      pitch: +tank.pitch.toFixed(3),
      roll: +tank.roll.toFixed(3),
      speed: +tank.speed.toFixed(2),
      hp: +tank.hp.toFixed(1),
      destroyed: tank.destroyed,
      respawnAt: tank.respawnAt,
      driverId: tank.driverId || '',
      gunnerId: tank.gunnerId || '',
      machineGunnerId: tank.machineGunnerId || '',
      driverTeam: tank.driverTeam || tank.team,
      turretYaw: +tank.turretYaw.toFixed(3),
      gunPitch: +tank.gunPitch.toFixed(3),
      fireSeq: tank.fireSeq,
      machineGunSeq: tank.machineGunSeq,
      machineGunOrigin: tank.machineGunOrigin,
      machineGunEnd: tank.machineGunEnd
    }]));
    return { tanks: states };
  }

  function findActorTank(actorId) {
    if (!actorId) return null;
    for (const tank of tanks) {
      if (tank.driverId === actorId) return { tank, seat: 'driver' };
      if (tank.gunnerId === actorId) return { tank, seat: 'gunner' };
      if (tank.machineGunnerId === actorId) return { tank, seat: 'machineGunner' };
    }
    return null;
  }

  function adjustScopeZoom(actorId, deltaY, deltaMode = 0) {
    const info = findActorTank(actorId);
    if (info?.seat !== 'gunner') return false;
    const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? window.innerHeight : 1;
    scopeZoomWheelAccumulator += deltaY * unit;
    const steps = Math.trunc(scopeZoomWheelAccumulator / 80);
    if (steps) {
      scopeZoomWheelAccumulator -= steps * 80;
      info.tank.scopeZoom = THREE.MathUtils.clamp(
        info.tank.scopeZoom * Math.pow(1.15, -steps),
        1,
        4
      );
    }
    return true;
  }

  function getSeatOccupant(tank, seat) {
    return seat === 'driver' ? tank.driverId
      : seat === 'gunner' ? tank.gunnerId
        : seat === 'machineGunner' ? tank.machineGunnerId : null;
  }

  function setSeatOccupant(tank, seat, actorId) {
    if (seat === 'driver') tank.driverId = actorId || null;
    else if (seat === 'gunner') tank.gunnerId = actorId || null;
    else if (seat === 'machineGunner') tank.machineGunnerId = actorId || null;
  }

  function setActorSeat(actorId, seat) {
    if (!['driver', 'gunner', 'machineGunner'].includes(seat)) return false;
    const info = findActorTank(actorId);
    if (!info) return false;
    const currentOccupant = getSeatOccupant(info.tank, seat);
    if (currentOccupant && currentOccupant !== actorId) return false;
    setSeatOccupant(info.tank, info.seat, null);
    setSeatOccupant(info.tank, seat, actorId);
    info.tank.cameraSeat = seat;
    return true;
  }

  function setDriver(tankId, actorId, team, seat = 'driver') {
    const tank = tanks.find((item) => item.id === tankId);
    if (!tank || tank.destroyed) return false;
    if (!['driver', 'gunner', 'machineGunner'].includes(seat)) return false;
    if (actorId) {
      const current = findActorTank(actorId);
      if (current && current.tank !== tank) return false;
      const occupant = getSeatOccupant(tank, seat);
      if (occupant && occupant !== actorId) return false;
      if (current) setSeatOccupant(tank, current.seat, null);
    }
    const previous = getSeatOccupant(tank, seat);
    if (previous === localActorId && actorId !== localActorId && attachedCameraTank === tank) detachCamera();
    setSeatOccupant(tank, seat, actorId);
    tank.driverTeam = team || tank.team;
    return true;
  }

  function tryEnterNearest(position, actorId, team, _allowAnyTeam = true, maxDistance = 7) {
    if (!position || !actorId || findActorTank(actorId)) return null;
    let candidate = null;
    let candidateSeat = null;
    let distance = maxDistance;
    for (const tank of tanks) {
      if (tank.destroyed) continue;
      const seat = ['driver', 'gunner', 'machineGunner'].find((name) => !getSeatOccupant(tank, name));
      if (!seat) continue;
      const nextDistance = tank.pos.distanceTo(position);
      if (nextDistance < distance) {
        candidate = tank;
        candidateSeat = seat;
        distance = nextDistance;
      }
    }
    if (!candidate) return null;
    setSeatOccupant(candidate, candidateSeat, actorId);
    candidate.driverTeam = team || candidate.team;
    candidate.cameraSeat = candidateSeat;
    return candidate;
  }

  function getDriverCameraPose(tank) {
    tank.root.updateMatrixWorld(true);
    const cameraNode = getCameraNode(tank, tank.cameraSeat) || tank.cameraNodes?.driver;
    if (cameraNode) {
      const poseNode = attachedCameraTank === tank && options.camera?.parent === cameraNode ? options.camera : cameraNode;
      poseNode.updateWorldMatrix(true, false);
      const pos = poseNode.getWorldPosition(new THREE.Vector3());
      const rotation = new THREE.Euler().setFromQuaternion(
        poseNode.getWorldQuaternion(new THREE.Quaternion()),
        'YXZ'
      );
      return { pos, yaw: rotation.y, pitch: rotation.x };
    }
    const pos = DRIVER_OFFSET.clone().applyMatrix4(tank.root.matrixWorld);
    return { pos, yaw: tank.yaw - Math.PI, pitch: tank.pitch };
  }

  function getExitPosition(tank) {
    const side = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), tank.yaw);
    return tank.pos.clone().addScaledVector(side, TANK_WIDTH * 0.5 + 1.4);
  }

  function exitTank(actorId, force = false) {
    const info = findActorTank(actorId);
    if (!info || (!force && Math.abs(info.tank.speed) > 2.2)) return null;
    const tank = info.tank;
    if (attachedCameraTank === tank) detachCamera();
    setTankLocalView(tank, false);
    setSeatOccupant(tank, info.seat, null);
    if (!tank.driverId && !tank.gunnerId && !tank.machineGunnerId) tank.driverTeam = null;
    return { tank, pos: getExitPosition(tank) };
  }

  function getAimReadout(tank) {
    tank.root.updateMatrixWorld(true);
    const origin = tank.muzzle
      ? tank.muzzle.getWorldPosition(new THREE.Vector3())
      : tank.pos.clone().add(new THREE.Vector3(0, 2, 4));
    const direction = getGunDirection(tank);
    const maxRange = 600;
    const end = origin.clone().addScaledVector(direction, maxRange);
    let obstructionDistance = Infinity;
    for (const box of colliders) {
      const hit = segmentBoxHit(origin, end, box);
      if (hit !== null && hit > 0.01) obstructionDistance = Math.min(obstructionDistance, hit * maxRange);
    }

    let target = null;
    let targetDistance = Infinity;
    const minAlignment = Math.cos(0.09);
    for (const contact of options.getRadarContacts?.(tank) || []) {
      if (![contact.x, contact.y, contact.z].every(Number.isFinite)) continue;
      const offset = new THREE.Vector3(contact.x - origin.x, contact.y - origin.y, contact.z - origin.z);
      const distance = offset.length();
      if (distance < 3 || distance >= targetDistance || distance > maxRange) continue;
      if (offset.normalize().dot(direction) < minAlignment || distance > obstructionDistance + 2) continue;
      target = contact;
      targetDistance = distance;
    }

    const tankHit = raycast(origin, end, tank.id);
    if (tankHit) {
      const distance = tankHit.hitPoint.distanceTo(origin);
      if (distance < targetDistance && distance <= obstructionDistance + 2) {
        target = { name: `${tankHit.tank.team.toUpperCase()} TANK`, kind: 'tank' };
        targetDistance = distance;
      }
    }
    return {
      target,
      distance: target ? targetDistance : Number.isFinite(obstructionDistance) ? obstructionDistance : null
    };
  }

  function compassHeading(yaw) {
    return (Math.round(Math.atan2(Math.sin(yaw), -Math.cos(yaw)) * 180 / Math.PI) + 360) % 360;
  }

  function updateHud() {
    const seat = localActorId ? findActorTank(localActorId) : null;
    const active = !!seat;
    hud.classList.toggle('active', active);
    for (const tank of tanks) tank.marker.visible = !active || tank !== seat.tank;
    prompt.classList.remove('visible');
    prompt.dataset.enterable = 'false';
    if (!active && options.getPlayerPosition) {
      const position = options.getPlayerPosition();
      let nearest = null;
      let nearestDistance = 7;
      for (const tank of tanks) {
        if (tank.destroyed || ['driver', 'gunner', 'machineGunner']
          .every((seatName) => getSeatOccupant(tank, seatName))) continue;
        const distance = tank.pos.distanceTo(position);
        if (distance < nearestDistance) {
          nearest = tank;
          nearestDistance = distance;
        }
      }
      if (nearest) {
        if (nearest.destroyed) {
          const seconds = Math.max(0, Math.ceil((nearest.respawnAt - Date.now()) / 1000));
          prompt.textContent = `รถถังถูกทำลาย • เกิดใหม่ใน ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
        } else {
          prompt.textContent = `กด F ขึ้นรถถัง ${nearest.team === 'red' ? 'RED' : 'BLUE'}`;
          prompt.dataset.enterable = 'true';
        }
        prompt.classList.add('visible');
      }
    }
    if (!active) return;
    const tank = seat.tank;
    const role = tank.cameraSeat;
    reticle.classList.toggle('active', role === 'machineGunner');
    const touchFire = hud.querySelector('.tank-touch-fire');
    touchFire.style.display = role === 'driver' ? 'none' : '';
    touchFire.textContent = role === 'gunner' ? 'CANNON' : 'MACHINE GUN';
    renderScreenFeeds(tank);
    const hpPercent = Math.max(0, tank.hp / tank.maxHp * 100);
    const hpFill = hud.querySelector('.tank-hp-fill');
    hpFill.style.width = `${hpPercent}%`;
    hpFill.style.background = hpPercent < 25 ? '#ef4444' : hpPercent < 50 ? '#f59e0b' : '#22c55e';
    hud.querySelector('.tank-hp-value').textContent = `${Math.ceil(tank.hp)} / ${tank.maxHp}`;
    hud.querySelector('.tank-speed').textContent = `${Math.round(Math.abs(tank.speed) * 3.6)} KM/H`;
    hud.querySelector('.tank-team').textContent = `${tank.team.toUpperCase()} ARMOR`;
    const roleName = role === 'machineGunner' ? 'MACHINE GUNNER' : role.toUpperCase();
    const weaponStatus = role === 'gunner'
      ? tank.fireCooldown > 0 ? `CANNON RELOAD ${tank.fireCooldown.toFixed(1)}s` : 'CANNON READY'
      : role === 'machineGunner' ? 'MACHINE GUN READY' : 'DRIVING STATION';
    hud.querySelector('.tank-shell').textContent = tank.destroyed ? 'TANK DISABLED' : weaponStatus;
    hud.querySelector('.tank-shell').classList.toggle('ready',
      role === 'gunner' ? tank.fireCooldown <= 0 : role === 'machineGunner');
    const roleHints = {
      driver: 'W/S DRIVE · A/D STEER · F EXIT',
      gunner: 'MOUSE AIM · WHEEL ZOOM SIGHT · FIRE CANNON · F EXIT',
      machineGunner: 'MOUSE AIM · FIRE MACHINE GUN · F EXIT'
    };
    hud.querySelector('.tank-hints').textContent =
      `${roleName} · NUM1 DRIVER · NUM2 CANNON · NUM3 MACHINE GUN · ${roleHints[role]}`;
    const now = performance.now();
    if (now - lastInstrumentUpdate < 100) return;
    lastInstrumentUpdate = now;
    const heading = compassHeading(tank.yaw);
    const turretHeading = compassHeading(tank.yaw + tank.turretYaw);
    const pitchDegrees = Math.round((tank.gunPitch - tank.pitch) * 180 / Math.PI);
    hud.querySelector('.tank-heading').textContent = `HDG ${String(heading).padStart(3, '0')}°`;
    hud.querySelector('.tank-gps').textContent = `X ${tank.pos.x.toFixed(1)}  Z ${tank.pos.z.toFixed(1)}`;
    hud.querySelector('.tank-gun-direction').textContent = `GUN ${String(turretHeading).padStart(3, '0')}°  EL ${pitchDegrees >= 0 ? '+' : ''}${pitchDegrees}°`;
    hud.querySelector('.tank-silhouette-hull').setAttribute('transform', `rotate(${heading} 32 32)`);
    hud.querySelector('.tank-silhouette-turret').setAttribute('transform', `rotate(${tank.turretYaw * 180 / Math.PI} 32 32)`);
    const gaugeAngle = (value, max) => `${-125 + THREE.MathUtils.clamp(value / max, 0, 1) * 250}deg`;
    const speedKmh = Math.abs(tank.speed) * 3.6;
    hud.querySelector('.tank-gauge-speed i').style.transform = `rotate(${gaugeAngle(speedKmh, 120)})`;
    hud.querySelector('.tank-gauge-rpm i').style.transform = `rotate(${gaugeAngle(speedKmh * 480, 7000)})`;
    hud.querySelector('.tank-gauge-heading i').style.transform = `rotate(${heading}deg)`;
    hud.querySelector('.tank-gauge-hull i').style.transform = `rotate(${gaugeAngle(hpPercent, 100)})`;
    const aim = getAimReadout(tank);
    hud.querySelector('.tank-range').textContent = aim.distance === null ? '-- m' : `${Math.round(aim.distance)} m`;
    hud.querySelector('.tank-target').textContent = aim.target ? (aim.target.name || (aim.target.kind === 'tank' ? 'TANK' : 'CONTACT')) : 'NO LOCK';
    hud.querySelector('.tank-target').classList.toggle('locked', !!aim.target);
    reticle.classList.toggle('locked', !!aim.target);
    drawTankScreens(tank, aim);
    drawHolographicRoute(tank);
    drawCameraHologram(tank, aim);
  }

  const style = document.createElement('style');
  style.textContent = `
    #tank-hud{display:none;position:fixed;left:50%;bottom:18px;z-index:34;transform:translateX(-50%);width:min(760px,calc(100vw - 32px));padding:12px 16px;color:#e5fff8;background:linear-gradient(145deg,rgba(3,18,24,.76),rgba(7,32,36,.58));border:1px solid rgba(94,234,212,.34);border-radius:12px;font:700 12px/1.35 "Segoe UI",sans-serif;box-shadow:0 0 22px rgba(45,212,191,.16),inset 0 0 18px rgba(45,212,191,.06);backdrop-filter:blur(3px);pointer-events:none}
    #tank-hud.active{display:block}
    @media(min-width:601px){#tank-hud.active{display:none}}
    .tank-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid #ffffff18}
    .tank-team{font-size:13px;letter-spacing:.12em;color:#93c5fd}.tank-speed{font-size:15px;color:#f8fafc}
    .tank-instruments{display:grid;grid-template-columns:78px minmax(220px,1fr) 200px;gap:12px;align-items:center;margin:8px 0 12px}
    .tank-compass{display:flex;flex-direction:column;align-items:center;gap:2px;padding:5px;border:1px solid #ffffff18;border-radius:10px;background:#02061788}
    .tank-silhouette{width:64px;height:64px;filter:drop-shadow(0 0 5px #38bdf866)}
    .tank-heading{color:#67e8f9;font:800 10px/1.2 ui-monospace,monospace;letter-spacing:.04em}
    .tank-readouts{display:grid;grid-template-columns:1fr 1fr;gap:6px}
    .tank-readout{min-width:0;padding:5px 7px;border-radius:6px;background:#02061766;border-left:2px solid #38bdf855}
    .tank-readout small{display:block;margin-bottom:2px;color:#94a3b8;font-size:8px;letter-spacing:.09em}
    .tank-readout span{display:block;overflow:hidden;color:#e2e8f0;font:700 10px/1.25 ui-monospace,monospace;text-overflow:ellipsis;white-space:nowrap}
    .tank-route-panel{min-width:0;padding:5px;border:1px solid rgba(94,234,212,.2);border-radius:8px;background:#02061766}.tank-route-label{margin:0 0 3px;color:#99f6e4;font:700 8px ui-monospace,monospace;letter-spacing:.08em}.tank-route-map{display:block;width:100%;height:auto}.tank-holo-gauges{display:flex;justify-content:space-around;gap:4px;margin-top:5px}.tank-gauge{position:relative;display:grid;place-items:start center;width:42px;height:40px;padding-top:4px;border:1px solid rgba(94,234,212,.42);border-radius:50% 50% 42% 42%;background:radial-gradient(circle,#0c2830,#031218);color:#99f6e4;font:700 7px ui-monospace,monospace}.tank-gauge:before{content:"";position:absolute;left:50%;bottom:8px;width:2px;height:13px;border-radius:2px;background:#5eead4;transform:translateX(-50%);opacity:.28}.tank-gauge i{position:absolute;left:calc(50% - 1px);bottom:8px;width:2px;height:13px;border-radius:2px;background:#fca5a5;transform:rotate(-125deg);transform-origin:50% 100%}
    .tank-target.locked{color:#fca5a5}
    .tank-hp-row{display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;color:#cbd5e1}.tank-hp-bg{height:8px;overflow:hidden;border-radius:8px;background:#ffffff20}.tank-hp-fill{height:100%;width:100%;transition:width .12s,background .12s}.tank-shell{margin-top:9px;color:#fbbf24;font-size:11px;letter-spacing:.1em}.tank-shell.ready{color:#86efac}.tank-hints{margin-top:8px;color:#94a3b8;font-size:10px;font-weight:600;white-space:normal}
    #tank-reticle{display:none;position:fixed;left:50%;top:50%;z-index:33;width:24px;height:24px;transform:translate(-50%,-50%);border:1px solid rgba(226,232,240,.78);border-radius:50%;box-shadow:0 0 0 2px #0f172a55;pointer-events:none}
    #tank-reticle:before,#tank-reticle:after{content:"";position:absolute;background:#e2e8f0b8}.tank-reticle-x{position:absolute;left:50%;top:50%;width:34px;height:1px;transform:translate(-50%,-50%)}.tank-reticle-y{position:absolute;left:50%;top:50%;width:1px;height:34px;transform:translate(-50%,-50%)}
    #tank-reticle.locked{border-color:#fca5a5;box-shadow:0 0 10px #ef444499,0 0 0 2px #0f172a88}
    #tank-reticle.locked:before,#tank-reticle.locked:after{background:#fca5a5}
    #tank-hud.active~#tank-reticle.active{display:block}
    #tank-interact-prompt{display:none;position:fixed;left:50%;bottom:16%;z-index:34;transform:translateX(-50%);padding:10px 16px;border:1px solid #ffffff44;border-radius:9px;background:#101820e8;color:#f8fafc;font:800 13px "Segoe UI",sans-serif;white-space:nowrap;pointer-events:none}
    #tank-interact-prompt.visible{display:block}
    .tank-touch-controls{display:none;gap:8px;margin-top:10px;pointer-events:auto}.tank-touch-controls button{flex:1;padding:8px 10px;border:1px solid #ffffff35;border-radius:8px;background:#ffffff12;color:#f8fafc;font:800 10px "Segoe UI",sans-serif}
    @media(max-width:600px){#tank-hud{left:50%;right:auto;bottom:calc(92px + env(safe-area-inset-bottom));width:min(430px,calc(100vw - 20px));padding:10px 12px}.tank-instruments{grid-template-columns:64px minmax(0,1fr);gap:8px}.tank-route-panel{grid-column:1/-1}.tank-route-map{height:82px}.tank-silhouette{width:54px;height:54px}.tank-readouts{gap:4px}.tank-readout{padding:4px 5px}.tank-readout small{font-size:7px}.tank-readout span{font-size:9px}.tank-hints{font-size:9px}.tank-touch-controls{display:flex}#tank-interact-prompt{bottom:22%;font-size:11px;pointer-events:auto;cursor:pointer}}
  `;
  document.head.appendChild(style);
  const hud = document.createElement('div');
  hud.id = 'tank-hud';
  hud.innerHTML = `
    <div class="tank-top"><span class="tank-team">RED ARMOR</span><span class="tank-speed">0 KM/H</span></div>
    <div class="tank-instruments">
      <div class="tank-compass">
        <svg class="tank-silhouette" viewBox="0 0 64 64" aria-label="Vehicle heading">
          <g class="tank-silhouette-hull">
            <rect x="8" y="12" width="10" height="40" rx="4" fill="#334155" stroke="#94a3b8" stroke-width="1.5"/>
            <rect x="46" y="12" width="10" height="40" rx="4" fill="#334155" stroke="#94a3b8" stroke-width="1.5"/>
            <path d="M22 8h20l5 8v32l-7 9H24l-7-9V16z" fill="#475569" stroke="#cbd5e1" stroke-width="1.5"/>
            <g class="tank-silhouette-turret">
              <path d="M30 33V14h4v19" fill="#cbd5e1" stroke="#0f172a" stroke-width="1"/>
              <rect x="23" y="27" width="18" height="15" rx="5" fill="#64748b" stroke="#e2e8f0" stroke-width="1.5"/>
            </g>
            <path d="M27 48h10" stroke="#34d399" stroke-width="2" stroke-linecap="round"/>
          </g>
        </svg>
        <span class="tank-heading">HDG 000°</span>
      </div>
      <div class="tank-readouts">
        <div class="tank-readout"><small>GPS / GRID</small><span class="tank-gps">X 0.0  Z 0.0</span></div>
        <div class="tank-readout"><small>RANGEFINDER</small><span class="tank-range">-- m</span></div>
        <div class="tank-readout"><small>AIM ASSIST</small><span class="tank-target">NO LOCK</span></div>
        <div class="tank-readout"><small>TURRET / ELEVATION</small><span class="tank-gun-direction">GUN 000°  EL +0°</span></div>
      </div>
      <div class="tank-route-panel">
        <div class="tank-route-label">HOLOGRAPHIC ROUTE</div>
        <canvas class="tank-route-map" width="200" height="116"></canvas>
        <div class="tank-holo-gauges">
          <div class="tank-gauge tank-gauge-speed">SPD<i></i></div>
          <div class="tank-gauge tank-gauge-rpm">RPM<i></i></div>
          <div class="tank-gauge tank-gauge-heading">HDG<i></i></div>
          <div class="tank-gauge tank-gauge-hull">HULL<i></i></div>
        </div>
      </div>
    </div>
    <div class="tank-hp-row"><span>HULL INTEGRITY</span><span class="tank-hp-value"></span></div>
    <div class="tank-hp-bg"><div class="tank-hp-fill"></div></div>
    <div class="tank-shell ready">CANNON READY</div>
    <div class="tank-hints">W/S DRIVE · A/D STEER · MOUSE AIM/FIRE · F EXIT</div>
    <div class="tank-touch-controls"><button type="button" class="tank-touch-exit">EXIT</button><button type="button" class="tank-touch-fire">FIRE</button></div>
  `;
  document.body.appendChild(hud);
  hud.querySelector('.tank-touch-exit').addEventListener('click', () => options.onHudExit?.());
  hud.querySelector('.tank-touch-fire').addEventListener('click', () => options.onHudFire?.());
  const reticle = document.createElement('div');
  reticle.id = 'tank-reticle';
  reticle.innerHTML = '<i class="tank-reticle-x"></i><i class="tank-reticle-y"></i>';
  document.body.appendChild(reticle);
  const prompt = document.createElement('div');
  prompt.id = 'tank-interact-prompt';
  prompt.addEventListener('click', () => {
    if (prompt.dataset.enterable === 'true') options.onHudEnter?.();
  });
  document.body.appendChild(prompt);

  function dispose() {
    if (disposed) return;
    detachCamera();
    disposed = true;
    cameraHologram?.geometry.dispose();
    cameraHologram?.material.dispose();
    cameraHologramTexture?.dispose();
    driverFeedTarget?.dispose();
    scopeFeedTarget?.dispose();
    for (const tank of tanks) {
      options.stopTankAudio?.(tank.id);
      scene.remove(tank.root);
      tank.mixer.stopAllAction();
      tank.markerMaterial.dispose();
      const screenMaterials = new Set(tank.screenDisplays.map((display) => display.material));
      tank.root.traverse((object) => {
        if (!object.isMesh) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          if (material !== tank.markerMaterial && !screenMaterials.has(material)) material.dispose?.();
        }
      });
      for (const display of tank.screenDisplays) {
        display.texture.dispose();
        display.material.dispose();
      }
    }
    for (const shell of shells) scene.remove(shell.mesh);
    for (const tracer of tracers) {
      scene.remove(tracer.mesh);
      tracer.geometry.dispose();
      tracer.material.dispose();
    }
    for (const debris of debrisPieces) {
      scene.remove(debris.mesh);
      for (const material of debris.materials) material.dispose();
    }
    for (const effect of effects) {
      scene.remove(effect.mesh);
      effect.material.dispose();
    }
    gltf.scene.traverse((object) => {
      if (!object.isMesh) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) material.dispose();
    });
    shellGeometry.dispose();
    shellMaterial.dispose();
    fxGeometry.dispose();
    style.remove();
    hud.remove();
    reticle.remove();
    prompt.remove();
    tanks.length = 0;
    shells.length = 0;
    tracers.length = 0;
    debrisPieces.length = 0;
    effects.length = 0;
  }

  return {
    tanks,
    update,
    applyNetworkState,
    serialize,
    findActorTank,
    adjustScopeZoom,
    setDriver,
    tryEnterNearest,
    getDriverCameraPose,
    setCameraSeat,
    isCameraAttached,
    detachCamera,
    getExitPosition,
    exitTank,
    raycast,
    applyBulletHit,
    applyExplosion,
    dispose
  };
}
