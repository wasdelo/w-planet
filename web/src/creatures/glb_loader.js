import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

export const SPECIES_GLB_CONFIG = {
  trex: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["walk", "run", "idle"] },
  spinosaurus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["object", "walk", "swim", "idle"] },
  velociraptor: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["jog", "walk", "sprint", "idle"] },
  brachiosaurus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["walk", "move", "idle"] },
  triceratops: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["skin", "walk", "trot", "idle"] },
  stegosaurus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["take", "walk", "idle"] },
  mosasaurus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["swim", "glide", "idle"] },
  plesiosaurus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["swim", "glide", "idle"] },
  ichthyosaurus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["swim", "glide", "idle"] },
  pteranodon: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["flap", "flight", "glide", "soar", "fly"] },
  quetzalcoatlus: { yawOffset: Math.PI, pitchOffset: 0, rollOffset: 0, targetSpan: 5.0, preferClips: ["animation", "fly", "glide"] },
};

export function parseGlbBuffer(arrayBuffer) {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.parse(arrayBuffer, "", resolve, reject);
  });
}

export function selectBestAnimationClip(clips = [], realm = "land", preferClips = null) {
  if (!clips || clips.length === 0) return null;
  const preferred = preferClips || (
    realm === "sky"
      ? ["fly", "flap", "glide", "soar", "locomotion", "walk", "idle"]
      : realm === "ocean"
        ? ["swim", "glide", "cruise", "walk", "locomotion", "idle"]
        : ["walk", "trot", "march", "move", "locomotion", "run", "loop", "idle"]
  );
  const badRe = /(die|death|dead|hit|hurt|static|tpose|bind|sleep|corpse)/i;

  let best = clips[0];
  let bestScore = -Infinity;
  for (const clip of clips) {
    const name = String(clip.name || "").toLowerCase();
    let score = clip.duration > 0.1 ? 1.0 : -5.0;
    if (badRe.test(name)) score -= 50.0;
    for (let i = 0; i < preferred.length; i++) {
      if (name.includes(preferred[i])) {
        score += (preferred.length - i) * 10.0;
        break;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = clip;
    }
  }
  return best;
}

export function stripRootHorizontalDrift(clip) {
  if (!clip) return null;
  const cloned = clip.clone();
  const rootPosRe = /(root|hips|pelvis|armature|center|cog|body|master|main).*\.position$/i;
  let targetTrack = cloned.tracks.find((tr) => tr.name.endsWith(".position") && rootPosRe.test(tr.name));
  if (!targetTrack) {
    targetTrack = cloned.tracks.find((tr) => tr.name.endsWith(".position"));
  }
  if (targetTrack && targetTrack.values.length >= 6) {
    const vals = targetTrack.values;
    const x0 = vals[0];
    const z0 = vals[2];
    let maxDx = 0;
    let maxDz = 0;
    for (let i = 3; i < vals.length; i += 3) {
      maxDx = Math.max(maxDx, Math.abs(vals[i] - x0));
      maxDz = Math.max(maxDz, Math.abs(vals[i + 2] - z0));
    }
    if (maxDx > 1e-4 || maxDz > 1e-4) {
      for (let i = 0; i < vals.length; i += 3) {
        vals[i] = x0;
        vals[i + 2] = z0;
      }
    }
  }
  return cloned;
}

function _sampleWorldVertices(rootObj, maxTotalSamples = 6000) {
  rootObj.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(rootObj.matrixWorld).invert();
  const relMat = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const points = [];
  const box = new THREE.Box3();

  const meshes = [];
  let totalVerts = 0;
  rootObj.traverse((obj) => {
    if (obj.isMesh && obj.geometry?.attributes?.position) {
      meshes.push(obj);
      totalVerts += obj.geometry.attributes.position.count;
    }
  });
  const stride = Math.max(1, Math.floor(totalVerts / maxTotalSamples));

  for (const mesh of meshes) {
    if (mesh.isSkinnedMesh && mesh.skeleton) {
      mesh.skeleton.update();
    }
    relMat.multiplyMatrices(rootInv, mesh.matrixWorld);
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += stride) {
      v.fromBufferAttribute(pos, i);
      if (mesh.isSkinnedMesh && mesh.skeleton) {
        mesh.applyBoneTransform(i, v);
      }
      v.applyMatrix4(relMat);
      if (Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)) {
        points.push({ x: v.x, y: v.y, z: v.z });
        box.expandByPoint(v);
      }
    }
  }
  return { points, box, meshes };
}

export function extractGlbMedialSpine(normGroup, segs = 56, profile = {}) {
  const { points, box } = _sampleWorldVertices(normGroup, 8000);
  const zMin = box.isEmpty() ? -(profile.length || 3.8) * 0.5 : box.min.z;
  const zMax = box.isEmpty() ? (profile.length || 3.8) * 0.5 : box.max.z;
  const zSpan = Math.max(1e-4, zMax - zMin);

  const bins = Array.from({ length: segs }, () => []);
  for (const p of points) {
    const t = clamp((zMax - p.z) / zSpan, 0, 1);
    const idx = Math.min(segs - 1, Math.floor(t * (segs - 1)));
    bins[idx].push(p);
  }

  const rawFrames = new Array(segs);
  const fallbackY = profile.realm === "land" ? (box.isEmpty() ? 0.8 : (box.min.y + box.max.y) * 0.5) : 0.0;

  for (let i = 0; i < segs; i++) {
    const t = i / (segs - 1);
    const z = lerp(zMax, zMin, t);
    const bin = bins[i];
    let cx = 0;
    let cy = fallbackY;
    let rx = 0.14;
    let ry = 0.14;
    if (bin.length >= 3) {
      const xs = bin.map((pt) => pt.x).sort((a, b) => a - b);
      const ys = bin.map((pt) => pt.y).sort((a, b) => a - b);
      const mid = Math.floor(bin.length * 0.5);
      cx = xs[mid];
      cy = ys[mid];
      const qLo = Math.floor(bin.length * 0.20);
      const qHi = Math.min(bin.length - 1, Math.floor(bin.length * 0.80));
      rx = Math.max(0.08, Math.min(0.65, (xs[qHi] - xs[qLo]) * 0.65));
      ry = Math.max(0.08, Math.min(0.65, (ys[qHi] - ys[qLo]) * 0.65));
    }
    rawFrames[i] = { t, x: cx, y: cy, z, rx, ry };
  }

  // Smooth bin centers & radii horizontally across empty/sparse bins
  const frames = new Array(segs);
  for (let i = 0; i < segs; i++) {
    let sx = 0;
    let sy = 0;
    let srx = 0;
    let sry = 0;
    let wSum = 0;
    for (let k = -2; k <= 2; k++) {
      const j = clamp(i + k, 0, segs - 1);
      const w = bins[j].length > 0 ? 3 - Math.abs(k) : 0.25;
      sx += rawFrames[j].x * w;
      sy += rawFrames[j].y * w;
      srx += rawFrames[j].rx * w;
      sry += rawFrames[j].ry * w;
      wSum += w;
    }
    const cx = sx / wSum;
    const cy = sy / wSum;
    const rx = Math.max(0.08, srx / wSum);
    const ry = Math.max(0.08, sry / wSum);
    frames[i] = {
      t: rawFrames[i].t,
      pos: new THREE.Vector3(cx, cy, rawFrames[i].z),
      rx,
      ry,
      radius: Math.min(rx, ry),
      tangent: new THREE.Vector3(),
      binormal: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      halfLen: zSpan * 0.5,
    };
  }

  for (let i = 0; i < segs; i++) {
    const prev = frames[i > 0 ? i - 1 : 0].pos;
    const next = frames[i < segs - 1 ? i + 1 : segs - 1].pos;
    const f = frames[i];
    f.tangent.subVectors(next, prev);
    if (f.tangent.lengthSq() < 1e-8) f.tangent.set(0, 0, -1);
    f.tangent.normalize();
    f.binormal.set(f.tangent.z, 0, -f.tangent.x);
    if (f.binormal.lengthSq() < 1e-5) f.binormal.set(-1, 0, 0);
    f.binormal.normalize();
    f.normal.crossVectors(f.tangent, f.binormal).normalize();
  }
  return frames;
}

export function prepareNormalizedGlbInstance(gltf, profile, speciesCfg = null) {
  const cfg = speciesCfg || SPECIES_GLB_CONFIG[profile?.id] || { yawOffset: "auto", pitchOffset: 0, rollOffset: 0 };
  const clonedScene = SkeletonUtils.clone(gltf.scene);

  const normGroup = new THREE.Group();
  const alignGroup = new THREE.Group();
  normGroup.add(alignGroup);
  alignGroup.add(clonedScene);

  if (typeof cfg.yawOffset === "number") alignGroup.rotation.y = cfg.yawOffset;
  if (cfg.pitchOffset) alignGroup.rotation.x = cfg.pitchOffset;
  if (cfg.rollOffset) alignGroup.rotation.z = cfg.rollOffset;

  const rawClip = selectBestAnimationClip(gltf.animations || [], profile?.realm || "land", cfg.preferClips);
  const clip = stripRootHorizontalDrift(rawClip);
  const mixer = new THREE.AnimationMixer(clonedScene);
  if (clip) {
    const action = mixer.clipAction(clip);
    action.play();
    mixer.update(0.0001);
  }

  let { box } = _sampleWorldVertices(normGroup, 4000);
  const rawSize = new THREE.Vector3();
  box.getSize(rawSize);

  if (cfg.yawOffset === "auto") {
    const wantsWideX = (profile?.wingSpan || 0) > 0;
    if (wantsWideX && rawSize.z > rawSize.x * 1.12) {
      alignGroup.rotation.y = Math.PI * 0.5;
      ({ box } = _sampleWorldVertices(normGroup, 4000));
      box.getSize(rawSize);
    } else if (!wantsWideX && rawSize.x > rawSize.z * 1.12) {
      alignGroup.rotation.y = Math.PI * 0.5;
      ({ box } = _sampleWorldVertices(normGroup, 4000));
      box.getSize(rawSize);
    }
  }

  const rawCenter = new THREE.Vector3();
  box.getCenter(rawCenter);

  const targetLen = profile?.length || 3.8;
  const targetWing = (profile?.wingSpan || 0) * 2.05;
  const scale = cfg.targetSpan
    ? cfg.targetSpan / Math.max(1e-4, Math.max(rawSize.x, rawSize.z))
    : targetWing > 0
      ? targetWing / Math.max(1e-4, rawSize.x)
      : targetLen / Math.max(1e-4, rawSize.z);

  alignGroup.scale.setScalar(scale);
  const targetY = (profile?.realm || "land") === "land" ? -box.min.y * scale : -rawCenter.y * scale;
  alignGroup.position.set(-rawCenter.x * scale, targetY, -rawCenter.z * scale);
  normGroup.updateMatrixWorld(true);

  const medialSpine = extractGlbMedialSpine(normGroup, 56, profile);

  const meshes = [];
  clonedScene.traverse((obj) => {
    if (obj.isMesh) {
      meshes.push(obj);
    }
  });

  return {
    normGroup,
    alignGroup,
    clonedScene,
    mixer,
    hasAnimation: Boolean(clip),
    medialSpine,
    meshes,
    scale,
  };
}

export class GlbModelRegistry {
  constructor() {
    this.templates = new Map(); // species -> gltf
    this.availableUrls = new Map(); // species -> url
    this.listeners = new Set();
    this._loading = new Map();

    this.loader = new GLTFLoader();
    this.loader.setMeshoptDecoder(MeshoptDecoder);
    if (typeof window !== "undefined") {
      const draco = new DRACOLoader();
      draco.setDecoderPath("/vendor/draco/");
      this.loader.setDRACOLoader(draco);
    }
  }

  onModelReady(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  getTemplate(species) {
    return this.templates.get(species) || null;
  }

  async refreshAvailableModels() {
    try {
      const res = await fetch("/api/models", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const models = data?.models || {};
      const fetches = [];
      for (const [species, url] of Object.entries(models)) {
        const prevUrl = this.availableUrls.get(species);
        if (prevUrl === url && this.templates.has(species)) continue;
        this.availableUrls.set(species, url);
        fetches.push(this._loadOne(species, url));
      }
      await Promise.allSettled(fetches);
    } catch {
      // Procedural silhouettes remain active silently if /api/models is unavailable
    }
  }

  _loadOne(species, url) {
    if (this._loading.has(url)) return this._loading.get(url);
    const p = new Promise((resolve) => {
      this.loader.load(
        url,
        (gltf) => {
          this.templates.set(species, gltf);
          this._loading.delete(url);
          for (const cb of this.listeners) {
            try {
              cb(species, gltf);
            } catch (err) {
              console.error(`GLB listener error (${species}):`, err);
            }
          }
          resolve(gltf);
        },
        undefined,
        () => {
          this._loading.delete(url);
          resolve(null);
        }
      );
    });
    this._loading.set(url, p);
    return p;
  }
}
