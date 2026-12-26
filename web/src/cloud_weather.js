import * as THREE from "three";

export const WEATHER_TYPES = ["rain", "lightning", "combined"];

export function pickWeatherEventType(roll = Math.random()) {
  if (roll < 0.40) return "rain";
  if (roll < 0.70) return "lightning";
  return "combined";
}

/**
 * Double-flicker envelope for lightning flash across progress01 in [0, 1].
 */
export function computeLightningFlashEnvelope(progress01) {
  if (progress01 < 0 || progress01 > 1 || !Number.isFinite(progress01)) return 0;
  if (progress01 < 0.18) return 1.0;
  if (progress01 < 0.32) return 0.25;
  if (progress01 < 0.46) return 0.85;
  return Math.max(0, 0.85 * (1 - (progress01 - 0.46) / 0.54));
}

function _createRadialGlowTexture() {
  if (typeof document === "undefined") return null;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, "rgba(224, 242, 254, 1.0)");
  grad.addColorStop(0.35, "rgba(147, 197, 253, 0.65)");
  grad.addColorStop(0.72, "rgba(56, 189, 248, 0.18)");
  grad.addColorStop(1.0, "rgba(56, 189, 248, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Computes a tight angular radius (in radians) around spot.dir so rain
 * emerges strictly from the central core of the cloud, never from its outer edges.
 */
export function computeRainCoreAngularRadius(spot) {
  if (!spot) return 0.025;
  const radius = Math.max(10, spot.radius || 36);
  let coreWorldRadius;
  if (spot.formationType === "cluster") {
    const subScale = spot.subClouds?.[0]?.scaleVec?.[0] ?? 0.65;
    coreWorldRadius = 2.4 * subScale * 0.48;
  } else {
    const sx = spot.scaleVec?.[0] ?? spot.scale ?? 1.0;
    const sz = spot.scaleVec?.[2] ?? spot.scale ?? 1.0;
    coreWorldRadius = 2.4 * Math.min(sx, sz) * 0.42;
  }
  return Math.max(0.012, Math.min(0.052, coreWorldRadius / radius));
}

const MAX_RAIN_DROPS = 34;
const MAX_SPLASHES = 14;
const MAX_BOLT_SEGMENTS = 48;
const STORM_TINT_COLOR = new THREE.Color("#7b93b0");
const LIGHTNING_EMISSIVE_COLOR = new THREE.Color("#93c5fd");
const UP_Y = new THREE.Vector3(0, 1, 0);
const UP_Z = new THREE.Vector3(0, 0, 1);

export class CloudWeatherSystem {
  constructor(options = {}) {
    this.cloudGroup = options.cloudGroup;
    this.cloudSpots = Array.isArray(options.cloudSpots) ? options.cloudSpots : [];
    this.planetRadius = Number.isFinite(options.planetRadius) ? options.planetRadius : 28.0;
    this.terrainAmp = Number.isFinite(options.terrainAmp) ? options.terrainAmp : 2.8;
    this.sampleTerrainHeight =
      typeof options.sampleTerrainHeight === "function" ? options.sampleTerrainHeight : null;

    this.group = new THREE.Group();
    this.group.name = "cloud-weather-fx";
    if (this.cloudGroup) {
      this.cloudGroup.add(this.group);
    }

    this._spotMaterials = [];
    this._glowTex = _createRadialGlowTexture();

    // 1. Rain streaks pool (LineSegments in cloudGroup local space)
    this._rainPositions = new Float32Array(MAX_RAIN_DROPS * 2 * 3);
    this._rainGeo = new THREE.BufferGeometry();
    this._rainPosAttr = new THREE.BufferAttribute(this._rainPositions, 3);
    this._rainPosAttr.setUsage(THREE.DynamicDrawUsage);
    this._rainGeo.setAttribute("position", this._rainPosAttr);
    this._rainGeo.setDrawRange(0, 0);
    this._rainMat = new THREE.LineBasicMaterial({
      color: "#b8e1ff",
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    this._rainLines = new THREE.LineSegments(this._rainGeo, this._rainMat);
    this._rainLines.frustumCulled = false;
    this._rainLines.visible = false;
    this.group.add(this._rainLines);

    this._drops = Array.from({ length: MAX_RAIN_DROPS }, () => ({
      active: false,
      dir: new THREE.Vector3(0, 1, 0),
      radius: this.planetRadius + 7,
      targetRadius: this.planetRadius,
      speed: 7.5,
      len: 0.7,
    }));

    // 2. Surface splashes pool (InstancedMesh using CircleGeometry to avoid RingGeometry planet-ring check)
    this._splashGeo = new THREE.CircleGeometry(0.16, 12);
    this._splashMat = new THREE.MeshBasicMaterial({
      color: "#bae6fd",
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this._splashMesh = new THREE.InstancedMesh(this._splashGeo, this._splashMat, MAX_SPLASHES);
    this._splashMesh.count = 0;
    this._splashMesh.frustumCulled = false;
    this._splashMesh.visible = false;
    this.group.add(this._splashMesh);

    this._splashes = Array.from({ length: MAX_SPLASHES }, () => ({
      active: false,
      pos: new THREE.Vector3(),
      dir: new THREE.Vector3(0, 1, 0),
      age: 0,
      maxAge: 0.48,
    }));

    // 3. 3D forked lightning bolt (LineSegments)
    this._boltPositions = new Float32Array(MAX_BOLT_SEGMENTS * 2 * 3);
    this._boltGeo = new THREE.BufferGeometry();
    this._boltPosAttr = new THREE.BufferAttribute(this._boltPositions, 3);
    this._boltPosAttr.setUsage(THREE.DynamicDrawUsage);
    this._boltGeo.setAttribute("position", this._boltPosAttr);
    this._boltGeo.setDrawRange(0, 0);
    this._boltMat = new THREE.LineBasicMaterial({
      color: "#e0f2fe",
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._boltLines = new THREE.LineSegments(this._boltGeo, this._boltMat);
    this._boltLines.frustumCulled = false;
    this._boltLines.visible = false;
    this.group.add(this._boltLines);

    // 4. Internal cloud flash sprite
    this._cloudGlowMat = new THREE.SpriteMaterial({
      map: this._glowTex,
      color: "#bae6fd",
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._cloudGlowSprite = new THREE.Sprite(this._cloudGlowMat);
    this._cloudGlowSprite.scale.set(5.4, 3.6, 1);
    this._cloudGlowSprite.visible = false;
    this.group.add(this._cloudGlowSprite);

    // 5. Surface bounce light plane tangent to strike point
    this._groundGlowGeo = new THREE.PlaneGeometry(4.6, 4.6);
    this._groundGlowMat = new THREE.MeshBasicMaterial({
      map: this._glowTex,
      color: "#bae6fd",
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this._groundGlowMesh = new THREE.Mesh(this._groundGlowGeo, this._groundGlowMat);
    this._groundGlowMesh.visible = false;
    this.group.add(this._groundGlowMesh);

    // Low-frequency storm state
    this.active = false;
    this.type = null;
    this.cloudIndex = -1;
    this._lastCloudIndex = -1;
    this.rainIntensity = 0;
    this.flashIntensity = 0;
    this.flashJustTriggered = false;

    this._elapsedInEvent = 0;
    this._eventDuration = 0;
    this._cooldown = 5.0 + Math.random() * 4.0;
    this._boltTimer = 0;
    this._boltDuration = 0.42;
    this._nextBoltDelay = 0;
    this._boltsRemaining = 0;
    this._rainSpawnAccum = 0;

    // Reusable scratch objects (zero per-frame GC)
    this._worldPos = new THREE.Vector3();
    this._vLocal = new THREE.Vector3();
    this._vWorldDir = new THREE.Vector3();
    this._vTangentU = new THREE.Vector3();
    this._vTangentV = new THREE.Vector3();
    this._vStart = new THREE.Vector3();
    this._vEnd = new THREE.Vector3();
    this._vMid = new THREE.Vector3();
    this._vSegA = new THREE.Vector3();
    this._vSegB = new THREE.Vector3();
    this._qScratch = new THREE.Quaternion();
    this._mScratch = new THREE.Matrix4();
    this._sScratch = new THREE.Vector3();
  }

  setCloudMaterials(spotMaterials) {
    this._spotMaterials = Array.isArray(spotMaterials)
      ? spotMaterials.map((arr) =>
          (arr || []).map((mat) => ({
            mat,
            baseColor: mat?.color ? mat.color.clone() : new THREE.Color("#f8fafc"),
          }))
        )
      : [];
  }

  _pickNextCloudIndex() {
    const count = this.cloudSpots.length;
    if (count <= 0) return -1;
    if (count === 1) return 0;
    let idx = Math.floor(Math.random() * count);
    if (idx === this._lastCloudIndex) {
      idx = (idx + 1 + Math.floor(Math.random() * (count - 1))) % count;
    }
    return idx;
  }

  _computeSurfaceRadius(localDir) {
    if (!this.sampleTerrainHeight) return this.planetRadius + 0.08;
    this._vWorldDir.copy(localDir);
    if (this.cloudGroup) {
      this._vWorldDir.applyQuaternion(this.cloudGroup.quaternion);
    }
    this._vWorldDir.normalize();
    const h = this.sampleTerrainHeight(this._vWorldDir);
    return this.planetRadius + Math.max(0.05, h) * this.terrainAmp;
  }

  _buildTangentFrame(dir) {
    const ref = Math.abs(dir.y) > 0.9 ? UP_Z : UP_Y;
    this._vTangentU.crossVectors(ref, dir).normalize();
    this._vTangentV.crossVectors(dir, this._vTangentU).normalize();
  }

  _triggerLightningBolt() {
    if (this.cloudIndex < 0 || this.cloudIndex >= this.cloudSpots.length) return;
    const spot = this.cloudSpots[this.cloudIndex];
    this._buildTangentFrame(spot.dir);

    const coreWorldRadius = computeRainCoreAngularRadius(spot) * Math.max(10, spot.radius || 36) * 0.6;
    const jx = (Math.random() - 0.5) * coreWorldRadius * 2;
    const jz = (Math.random() - 0.5) * coreWorldRadius * 2;
    this._vStart
      .copy(spot.dir)
      .multiplyScalar(spot.radius - 0.55)
      .addScaledVector(this._vTangentU, jx)
      .addScaledVector(this._vTangentV, jz);

    const strikeDir = this._vLocal
      .copy(spot.dir)
      .addScaledVector(this._vTangentU, (Math.random() - 0.5) * 0.075)
      .addScaledVector(this._vTangentV, (Math.random() - 0.5) * 0.075)
      .normalize();

    const surfR = this._computeSurfaceRadius(strikeDir);
    this._vEnd.copy(strikeDir).multiplyScalar(surfR);

    // Build jagged 8-segment main bolt + 2 small branches in _boltPositions
    let segIdx = 0;
    const mainSteps = 8;
    let prevX = this._vStart.x;
    let prevY = this._vStart.y;
    let prevZ = this._vStart.z;

    for (let i = 1; i <= mainSteps && segIdx < MAX_BOLT_SEGMENTS; i++) {
      const t = i / mainSteps;
      const jitterScale = i === mainSteps ? 0 : Math.sin(t * Math.PI) * 0.72;
      const nx =
        THREE.MathUtils.lerp(this._vStart.x, this._vEnd.x, t) +
        (this._vTangentU.x * (Math.random() - 0.5) + this._vTangentV.x * (Math.random() - 0.5)) * jitterScale;
      const ny =
        THREE.MathUtils.lerp(this._vStart.y, this._vEnd.y, t) +
        (this._vTangentU.y * (Math.random() - 0.5) + this._vTangentV.y * (Math.random() - 0.5)) * jitterScale;
      const nz =
        THREE.MathUtils.lerp(this._vStart.z, this._vEnd.z, t) +
        (this._vTangentU.z * (Math.random() - 0.5) + this._vTangentV.z * (Math.random() - 0.5)) * jitterScale;

      const base = segIdx * 6;
      this._boltPositions[base] = prevX;
      this._boltPositions[base + 1] = prevY;
      this._boltPositions[base + 2] = prevZ;
      this._boltPositions[base + 3] = nx;
      this._boltPositions[base + 4] = ny;
      this._boltPositions[base + 5] = nz;
      segIdx++;

      // Optional fork branch
      if ((i === 3 || i === 5) && segIdx + 2 <= MAX_BOLT_SEGMENTS) {
        const bx1 = nx + (this._vTangentU.x * (Math.random() - 0.5) + this._vTangentV.x * (Math.random() - 0.5)) * 1.1;
        const by1 = ny - 0.7 * spot.dir.y + (Math.random() - 0.5) * 0.6;
        const bz1 = nz + (this._vTangentU.z * (Math.random() - 0.5) + this._vTangentV.z * (Math.random() - 0.5)) * 1.1;
        const b1 = segIdx * 6;
        this._boltPositions[b1] = nx;
        this._boltPositions[b1 + 1] = ny;
        this._boltPositions[b1 + 2] = nz;
        this._boltPositions[b1 + 3] = bx1;
        this._boltPositions[b1 + 4] = by1;
        this._boltPositions[b1 + 5] = bz1;
        segIdx++;
      }

      prevX = nx;
      prevY = ny;
      prevZ = nz;
    }

    this._boltGeo.setDrawRange(0, segIdx * 2);
    this._boltPosAttr.needsUpdate = true;

    // Position internal cloud glow and surface bounce glow
    this._cloudGlowSprite.position.copy(spot.dir).multiplyScalar(spot.radius);
    this._groundGlowMesh.position.copy(strikeDir).multiplyScalar(surfR + 0.08);
    this._groundGlowMesh.quaternion.setFromUnitVectors(UP_Z, strikeDir);

    this._boltTimer = this._boltDuration;
    this.flashIntensity = 1.0;
    this.flashJustTriggered = true;
  }

  triggerNow(type = null, cloudIndex = null) {
    if (this.cloudSpots.length === 0) return false;
    this._restoreCloudMaterial(this.cloudIndex);

    const chosenType = WEATHER_TYPES.includes(type) ? type : pickWeatherEventType();
    const chosenIdx =
      Number.isInteger(cloudIndex) && cloudIndex >= 0 && cloudIndex < this.cloudSpots.length
        ? cloudIndex
        : this._pickNextCloudIndex();

    this.active = true;
    this.type = chosenType;
    this.cloudIndex = chosenIdx;
    this._lastCloudIndex = chosenIdx;
    this._elapsedInEvent = 0;
    this.rainIntensity = 0;
    this.flashIntensity = 0;
    this._boltTimer = 0;
    this._rainSpawnAccum = 0;
    for (const d of this._drops) d.active = false;

    if (chosenType === "rain") {
      this._eventDuration = 5.5 + Math.random() * 2.0;
      this._boltsRemaining = 0;
    } else if (chosenType === "lightning") {
      this._eventDuration = 2.4 + Math.random() * 1.4;
      this._boltsRemaining = Math.random() < 0.45 ? 2 : 1;
      this._nextBoltDelay = 0.08;
    } else {
      this._eventDuration = 6.5 + Math.random() * 2.0;
      this._boltsRemaining = Math.random() < 0.5 ? 2 : 1;
      this._nextBoltDelay = 1.2 + Math.random() * 1.2;
    }
    return true;
  }

  _restoreCloudMaterial(idx) {
    if (idx < 0 || idx >= this._spotMaterials.length) return;
    const list = this._spotMaterials[idx];
    if (!list) return;
    for (const entry of list) {
      if (!entry?.mat) continue;
      entry.mat.color.copy(entry.baseColor);
      if (entry.mat.emissive) {
        entry.mat.emissive.setScalar(0);
        entry.mat.emissiveIntensity = 0;
      }
    }
  }

  _updateCloudMaterialTint() {
    if (this.cloudIndex < 0 || this.cloudIndex >= this._spotMaterials.length) return;
    const list = this._spotMaterials[this.cloudIndex];
    if (!list) return;
    const darken = this.rainIntensity * 0.42;
    const glow = this.flashIntensity * 0.95;
    for (const entry of list) {
      if (!entry?.mat) continue;
      entry.mat.color.copy(entry.baseColor).lerp(STORM_TINT_COLOR, darken);
      if (entry.mat.emissive) {
        entry.mat.emissive.copy(LIGHTNING_EMISSIVE_COLOR);
        entry.mat.emissiveIntensity = glow;
      }
    }
  }

  _updateRainAndSplashes(dt, spot) {
    const hasRain = this.rainIntensity > 0.02 && (this.type === "rain" || this.type === "combined");
    if (hasRain && spot) {
      this._buildTangentFrame(spot.dir);
      this._rainSpawnAccum += dt * 16.0 * this.rainIntensity;
      const spawnTarget = Math.floor(this._rainSpawnAccum);
      this._rainSpawnAccum -= spawnTarget;

      const coreAngularRadius = computeRainCoreAngularRadius(spot);
      let spawned = 0;
      for (let i = 0; i < MAX_RAIN_DROPS && spawned < spawnTarget; i++) {
        const d = this._drops[i];
        if (d.active) continue;
        const theta = Math.random() * Math.PI * 2;
        const radial = coreAngularRadius * Math.pow(Math.random(), 0.65);
        d.dir
          .copy(spot.dir)
          .addScaledVector(this._vTangentU, Math.cos(theta) * radial)
          .addScaledVector(this._vTangentV, Math.sin(theta) * radial)
          .normalize();
        d.radius = spot.radius - 0.65 - Math.random() * 0.35;
        d.targetRadius = this._computeSurfaceRadius(d.dir);
        d.speed = 6.4 + Math.random() * 2.2;
        d.len = 0.40 + Math.random() * 0.28;
        d.active = true;
        spawned++;
      }
    } else {
      this._rainSpawnAccum = 0;
    }

    let lineCount = 0;
    for (let i = 0; i < MAX_RAIN_DROPS; i++) {
      const d = this._drops[i];
      if (!d.active) continue;
      d.radius -= d.speed * dt;
      if (d.radius <= d.targetRadius) {
        d.active = false;
        if (hasRain && Math.random() < 0.28) {
          for (let j = 0; j < MAX_SPLASHES; j++) {
            const sp = this._splashes[j];
            if (!sp.active) {
              sp.active = true;
              sp.dir.copy(d.dir);
              sp.pos.copy(d.dir).multiplyScalar(d.targetRadius + 0.06);
              sp.age = 0;
              sp.maxAge = 0.38 + Math.random() * 0.18;
              break;
            }
          }
        }
        continue;
      }

      const rTop = d.radius + d.len;
      const base = lineCount * 6;
      this._rainPositions[base] = d.dir.x * d.radius;
      this._rainPositions[base + 1] = d.dir.y * d.radius;
      this._rainPositions[base + 2] = d.dir.z * d.radius;
      this._rainPositions[base + 3] = d.dir.x * rTop;
      this._rainPositions[base + 4] = d.dir.y * rTop;
      this._rainPositions[base + 5] = d.dir.z * rTop;
      lineCount++;
    }

    this._rainLines.visible = lineCount > 0;
    this._rainMat.opacity = 0.38 * Math.max(0.25, this.rainIntensity);
    this._rainGeo.setDrawRange(0, lineCount * 2);
    if (lineCount > 0) this._rainPosAttr.needsUpdate = true;

    let splashCount = 0;
    for (let i = 0; i < MAX_SPLASHES; i++) {
      const sp = this._splashes[i];
      if (!sp.active) continue;
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        sp.active = false;
        continue;
      }
      const p = sp.age / sp.maxAge;
      const s = 0.45 + p * 1.45;
      this._qScratch.setFromUnitVectors(UP_Z, sp.dir);
      this._sScratch.set(s, s, s);
      this._mScratch.compose(sp.pos, this._qScratch, this._sScratch);
      this._splashMesh.setMatrixAt(splashCount, this._mScratch);
      splashCount++;
    }

    this._splashMesh.count = splashCount;
    this._splashMesh.visible = splashCount > 0;
    if (splashCount > 0) {
      this._splashMesh.instanceMatrix.needsUpdate = true;
    }
  }

  update(dt, _time = 0) {
    const safeDt = Math.min(0.1, Math.max(0, dt || 0));
    this.flashJustTriggered = false;

    if (!this.active) {
      this.rainIntensity = 0;
      this.flashIntensity = 0;
      this._cooldown -= safeDt;
      if (this._cooldown <= 0 && this.cloudSpots.length > 0) {
        this.triggerNow();
      }
      this._updateRainAndSplashes(safeDt, null);
      this._boltLines.visible = false;
      this._cloudGlowSprite.visible = false;
      this._groundGlowMesh.visible = false;
      return;
    }

    this._elapsedInEvent += safeDt;
    const spot = this.cloudSpots[this.cloudIndex];

    // Smooth rain envelope
    if (this.type === "rain" || this.type === "combined") {
      if (this._elapsedInEvent < 1.0) {
        this.rainIntensity = Math.min(1, this._elapsedInEvent / 1.0);
      } else if (this._elapsedInEvent > this._eventDuration - 1.3) {
        this.rainIntensity = Math.max(0, (this._eventDuration - this._elapsedInEvent) / 1.3);
      } else {
        this.rainIntensity = 1.0;
      }
    } else {
      this.rainIntensity = 0;
    }

    // Lightning scheduling & double-flicker envelope
    if (this._boltsRemaining > 0 && (this.type === "lightning" || this.type === "combined")) {
      this._nextBoltDelay -= safeDt;
      if (this._nextBoltDelay <= 0) {
        this._triggerLightningBolt();
        this._boltsRemaining--;
        this._nextBoltDelay = this.type === "lightning" ? 1.1 + Math.random() * 0.9 : 2.2 + Math.random() * 1.4;
      }
    }

    if (this._boltTimer > 0) {
      this._boltTimer = Math.max(0, this._boltTimer - safeDt);
      const progress = 1.0 - this._boltTimer / this._boltDuration;
      this.flashIntensity = computeLightningFlashEnvelope(progress);
    } else {
      this.flashIntensity = 0;
    }

    const showFlash = this.flashIntensity > 0.02;
    this._boltLines.visible = showFlash;
    this._boltMat.opacity = this.flashIntensity * 0.95;
    this._cloudGlowSprite.visible = showFlash;
    this._cloudGlowMat.opacity = this.flashIntensity * 0.72;
    this._groundGlowMesh.visible = showFlash;
    this._groundGlowMat.opacity = this.flashIntensity * 0.45;

    this._updateCloudMaterialTint();
    this._updateRainAndSplashes(safeDt, spot);

    if (this._elapsedInEvent >= this._eventDuration && this._boltTimer <= 0) {
      this._restoreCloudMaterial(this.cloudIndex);
      this.active = false;
      this.type = null;
      this.rainIntensity = 0;
      this.flashIntensity = 0;
      this._cooldown = 10.0 + Math.random() * 8.0;
    }
  }

  getWeatherState() {
    if (this.active && this.cloudIndex >= 0 && this.cloudIndex < this.cloudSpots.length) {
      const spot = this.cloudSpots[this.cloudIndex];
      this._worldPos.copy(spot.dir).multiplyScalar(spot.radius);
      if (this.cloudGroup) {
        this._worldPos.applyMatrix4(this.cloudGroup.matrixWorld);
      }
    } else {
      this._worldPos.set(0, 0, 0);
    }

    return {
      active: this.active,
      type: this.type,
      cloudIndex: this.cloudIndex,
      rainIntensity: this.rainIntensity,
      flashIntensity: this.flashIntensity,
      flashJustTriggered: this.flashJustTriggered,
      worldPos: this._worldPos,
    };
  }

  dispose() {
    this._restoreCloudMaterial(this.cloudIndex);
    if (this.cloudGroup && this.group.parent === this.cloudGroup) {
      this.cloudGroup.remove(this.group);
    }
    this._rainGeo.dispose();
    this._rainMat.dispose();
    this._splashGeo.dispose();
    this._splashMat.dispose();
    this._splashMesh.dispose();
    this._boltGeo.dispose();
    this._boltMat.dispose();
    this._cloudGlowMat.dispose();
    this._groundGlowGeo.dispose();
    this._groundGlowMat.dispose();
    if (this._glowTex) {
      this._glowTex.dispose();
      this._glowTex = null;
    }
  }
}
