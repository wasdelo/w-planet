import * as THREE from "three";
import { createCoreStarMaterial } from "./shaders/elden_materials.js";

export class ConstellationRig {
  constructor(stars = [], internalLinks = [], bertinColor = {}) {
    this.group = new THREE.Group();
    this.group.name = "constellation-rig";
    this.stars = stars;
    this.internalLinks = internalLinks;
    this.starRecords = [];
    this.starById = new Map();
    this.starMeshes = [];

    const rimHex = bertinColor?.rim_hex || "#bae6fd";
    const baseHex = bertinColor?.hex || "#38bdf8";

    const coreGeo = new THREE.SphereGeometry(0.13, 14, 14);
    const normalGeo = new THREE.SphereGeometry(0.062, 10, 10);
    this.coreMat = createCoreStarMaterial("#fde68a");
    this.starMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(rimHex),
      transparent: true,
      opacity: 0.95,
    });
    this.highlightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#ffffff"),
    });

    for (const st of stars) {
      const isCore = Boolean(st.is_core_hub);
      const mesh = new THREE.Mesh(isCore ? coreGeo : normalGeo, isCore ? this.coreMat : this.starMat);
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

  updateFromSpine(spineFrames, time = 0, highlightedStarId = null) {
    if (!spineFrames || spineFrames.length === 0) return;
    if (this.coreMat.uniforms?.uTime) {
      this.coreMat.uniforms.uTime.value = time;
    }

    const lastIdx = spineFrames.length - 1;
    for (const rec of this.starRecords) {
      const st = rec.data;
      const idx = Math.min(lastIdx, Math.max(0, Math.round((st.spine_t ?? 0.5) * lastIdx)));
      const seg = spineFrames[idx];
      if (st.is_core_hub) {
        rec.localPos.copy(seg.pos);
        const pulse = 1.0 + 0.14 * Math.sin(time * 2.6);
        rec.mesh.scale.setScalar(pulse);
      } else {
        // Strictly bounded within 0.85 * seg.radius so stars never poke out of the translucent shell
        const safeR = Math.min(0.84, Math.max(0.0, st.radial_r ?? 0.4)) * seg.radius * 0.88;
        const ang = (st.radial_angle ?? 0) + Math.sin(time * 0.8 + idx) * 0.08;
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        rec.localPos.set(
          seg.pos.x + (seg.binormal.x * cos + seg.normal.x * sin) * safeR,
          seg.pos.y + (seg.binormal.y * cos + seg.normal.y * sin) * safeR,
          seg.pos.z + (seg.binormal.z * cos + seg.normal.z * sin) * safeR
        );
        const scale = highlightedStarId === st.id ? 1.65 : 1.0;
        rec.mesh.scale.setScalar(scale);
      }
      rec.mesh.position.copy(rec.localPos);
    }

    // Update curved internal filament segments
    let ptr = 0;
    const segsPerLink = 5;
    const mid = new THREE.Vector3();
    const pPrev = new THREE.Vector3();
    const pCurr = new THREE.Vector3();
    for (const [aId, bId] of this.validPairs) {
      const a = this.starById.get(aId).localPos;
      const b = this.starById.get(bId).localPos;
      mid.addVectors(a, b).multiplyScalar(0.5);
      mid.y += 0.06;
      pPrev.copy(a);
      for (let s = 1; s <= segsPerLink; s++) {
        const u = s / segsPerLink;
        const inv = 1 - u;
        pCurr.set(
          inv * inv * a.x + 2 * inv * u * mid.x + u * u * b.x,
          inv * inv * a.y + 2 * inv * u * mid.y + u * u * b.y,
          inv * inv * a.z + 2 * inv * u * mid.z + u * u * b.z
        );
        this.linkPositions[ptr++] = pPrev.x;
        this.linkPositions[ptr++] = pPrev.y;
        this.linkPositions[ptr++] = pPrev.z;
        this.linkPositions[ptr++] = pCurr.x;
        this.linkPositions[ptr++] = pCurr.y;
        this.linkPositions[ptr++] = pCurr.z;
        pPrev.copy(pCurr);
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
