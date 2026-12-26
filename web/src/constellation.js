import * as THREE from "three";
import { createCoreStarMaterial } from "./shaders/elden_materials.js";

const _linkMid = new THREE.Vector3();
const _linkPrev = new THREE.Vector3();
const _linkCurr = new THREE.Vector3();

export class ConstellationRig {
  constructor(stars = [], internalLinks = [], bertinColor = {}, bertinOrientation = {}) {
    this.group = new THREE.Group();
    this.group.name = "constellation-rig";
    this.stars = stars;
    this.internalLinks = internalLinks;
    this.starRecords = [];
    this.starById = new Map();
    this.starMeshes = [];
    const flowDeg = Number.isFinite(bertinOrientation?.flow_angle_deg) ? bertinOrientation.flow_angle_deg : 52.5;
    this.flowAngleRad = THREE.MathUtils.degToRad(flowDeg);

    const rimHex = bertinColor?.rim_hex || "#bae6fd";
    const baseHex = bertinColor?.hex || "#38bdf8";

    this.coreRadius = 0.105;
    this.normalRadius = 0.052;
    const coreGeo = new THREE.SphereGeometry(this.coreRadius * 1.55, 16, 16);
    const normalGeo = new THREE.SphereGeometry(this.normalRadius * 1.75, 14, 14);
    this.coreMat = createCoreStarMaterial("#fde68a", {
      intensity: 1.55,
      spikeStrength: 0.58,
      twinkleSpeed: 2.6,
      twinklePhase: 0.0,
    });
    this.starMat = createCoreStarMaterial(rimHex, {
      intensity: 1.25,
      spikeStrength: 0.45,
      twinkleSpeed: 2.1,
      twinklePhase: 1.3,
    });
    this.highlightMat = createCoreStarMaterial("#ffffff", {
      intensity: 1.85,
      spikeStrength: 0.72,
      twinkleSpeed: 3.4,
      twinklePhase: 0.7,
    });

    for (const st of stars) {
      const isCore = Boolean(st.is_core_hub);
      const mesh = new THREE.Mesh(isCore ? coreGeo : normalGeo, isCore ? this.coreMat : this.starMat);
      mesh.renderOrder = 2;
      mesh.userData.star = st;
      mesh.userData.baseColorHex = isCore ? "#fde68a" : baseHex;
      this.group.add(mesh);
      this.starMeshes.push(mesh);
      const rec = { data: st, mesh, localPos: new THREE.Vector3() };
      this.starRecords.push(rec);
      this.starById.set(st.id, rec);
    }

    // Batched internal Bézier-like luminous filaments
    const validPairs = internalLinks.filter(([a, b]) => this.starById.has(a) && this.starById.has(b));
    this.validPairs = validPairs;
    const segsPerLink = 5;
    const totalLineVerts = Math.max(2, validPairs.length * segsPerLink * 2);
    this.linkPositions = new Float32Array(totalLineVerts * 3);
    this.linkGeo = new THREE.BufferGeometry();
    this.linkGeo.setAttribute("position", new THREE.BufferAttribute(this.linkPositions, 3));
    this.linkMat = new THREE.LineBasicMaterial({
      color: new THREE.Color("#f5c85c"),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.linksMesh = new THREE.LineSegments(this.linkGeo, this.linkMat);
    this.linksMesh.visible = validPairs.length > 0;
    this.group.add(this.linksMesh);
  }

  updateFromSpine(spineFrames, time = 0, highlightedStarId = null, interactionGlow = 0) {
    if (!spineFrames || spineFrames.length === 0) return;
    const glow = Math.min(1.0, Math.max(0.0, interactionGlow || 0));
    this.linkMat.opacity = 0.55 + 0.35 * glow;
    if (this.coreMat.uniforms?.uTime) {
      this.coreMat.uniforms.uTime.value = time;
    }
    if (this.starMat.uniforms?.uTime) {
      this.starMat.uniforms.uTime.value = time;
    }
    if (this.highlightMat.uniforms?.uTime) {
      this.highlightMat.uniforms.uTime.value = time;
    }

    const lastIdx = spineFrames.length - 1;
    const validRange = spineFrames.validRange || { minT: 0.18, maxT: 0.78 };
    for (const rec of this.starRecords) {
      const st = rec.data;
      rec.mesh.material = highlightedStarId === st.id
        ? this.highlightMat
        : (st.is_core_hub ? this.coreMat : this.starMat);
      const rawT = Math.min(1.0, Math.max(0.0, st.spine_t ?? 0.5));
      const mappedT = validRange.minT + rawT * (validRange.maxT - validRange.minT);
      const idx = Math.min(lastIdx, Math.max(0, Math.round(mappedT * lastIdx)));
      const seg = spineFrames[idx];
      const segRx = seg.rx ?? seg.radius ?? 0.12;
      const segRy = seg.ry ?? seg.radius ?? 0.12;
      const minAxis = Math.min(segRx, segRy);
      if (st.is_core_hub) {
        rec.localPos.copy(seg.pos);
        const maxCoreScale = Math.min(1.08, Math.max(0.32, (minAxis * 0.62) / (this.coreRadius * 1.25)));
        const pulse = Math.min(maxCoreScale, (0.95 + 0.12 * Math.sin(time * 2.6)) * (1.0 + 0.14 * glow));
        rec.mesh.scale.setScalar(pulse);
      } else {
        const maxScale = Math.min(0.95, Math.max(0.32, (minAxis * 0.56) / (this.normalRadius * 1.25)));
        const desiredScale = highlightedStarId === st.id ? Math.min(1.30, maxScale * 1.25) : maxScale;
        const actualStarR = this.normalRadius * 1.25 * desiredScale;
        const availX = Math.max(0.0, segRx * 0.62 - actualStarR);
        const availY = Math.max(0.0, segRy * 0.62 - actualStarR);
        const radialFrac = Math.min(0.78, Math.max(0.0, st.radial_r ?? 0.4));
        const ang = (st.radial_angle ?? 0) + this.flowAngleRad + Math.sin(time * 0.65 + idx) * 0.06;
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        const offX = cos * radialFrac * availX;
        const offY = sin * radialFrac * availY;
        rec.localPos.set(
          seg.pos.x + seg.binormal.x * offX + seg.normal.x * offY,
          seg.pos.y + seg.binormal.y * offX + seg.normal.y * offY,
          seg.pos.z + seg.binormal.z * offX + seg.normal.z * offY
        );
        rec.mesh.scale.setScalar(desiredScale);
      }
      rec.mesh.position.copy(rec.localPos);
    }

    // Update curved internal filament segments
    let ptr = 0;
    const segsPerLink = 5;
    for (const [aId, bId] of this.validPairs) {
      const a = this.starById.get(aId).localPos;
      const b = this.starById.get(bId).localPos;
      _linkMid.addVectors(a, b).multiplyScalar(0.5);
      _linkMid.y += 0.015;
      _linkPrev.copy(a);
      for (let s = 1; s <= segsPerLink; s++) {
        const u = s / segsPerLink;
        const inv = 1 - u;
        _linkCurr.set(
          inv * inv * a.x + 2 * inv * u * _linkMid.x + u * u * b.x,
          inv * inv * a.y + 2 * inv * u * _linkMid.y + u * u * b.y,
          inv * inv * a.z + 2 * inv * u * _linkMid.z + u * u * b.z
        );
        this.linkPositions[ptr++] = _linkPrev.x;
        this.linkPositions[ptr++] = _linkPrev.y;
        this.linkPositions[ptr++] = _linkPrev.z;
        this.linkPositions[ptr++] = _linkCurr.x;
        this.linkPositions[ptr++] = _linkCurr.y;
        this.linkPositions[ptr++] = _linkCurr.z;
        _linkPrev.copy(_linkCurr);
      }
    }
    if (this.validPairs.length > 0) {
      this.linkGeo.attributes.position.needsUpdate = true;
    }
  }

  getStarLocalPosition(starId, outVec) {
    const rec = this.starById.get(starId);
    if (!rec) return false;
    outVec.copy(rec.localPos);
    return true;
  }

  getStarWorldPosition(starId, outVec) {
    const rec = this.starById.get(starId);
    if (!rec) return false;
    rec.mesh.getWorldPosition(outVec);
    return true;
  }

  dispose() {
    this.linkGeo.dispose();
    this.linkMat.dispose();
    this.coreMat.dispose();
    this.starMat.dispose();
    this.highlightMat.dispose();
    for (const m of this.starMeshes) m.geometry.dispose();
  }
}
