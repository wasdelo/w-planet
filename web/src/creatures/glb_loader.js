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
  ankylosaurus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["animation", "walk", "idle"] },
  parasaurolophus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["animation", "walk", "idle"] },
  mosasaurus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["swim", "glide", "idle"] },
  plesiosaurus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["swim", "glide", "idle"] },
  ichthyosaurus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["swim", "glide", "idle"] },
  dunkleosteus: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["swim", "glide", "idle"] },
  pteranodon: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, animTimeScale: 0.7, preferClips: ["flap", "flight", "glide", "soar", "fly"] },
  quetzalcoatlus: { yawOffset: Math.PI, pitchOffset: 0, rollOffset: 0, targetSpan: 5.0, preferClips: ["animation", "fly", "glide"] },
  dimorphodon: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["animation", "fly", "glide"] },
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

export function selectIdleAnimationClip(clips = [], moveClip = null) {
  if (!clips || clips.length === 0) return null;
  const preferred = ["idle_02", "idle_01", "idle", "rest", "breathe", "sniff", "stand"];
  const badRe = /(die|death|dead|hurt|attack|bite|leap|tackle|knock|sleep|static|tpose|bind|corpse|roar|call|eat|drink)/i;

  let best = null;
  let bestScore = -Infinity;
  for (const clip of clips) {
    if (!clip || clip === moveClip || clip.duration <= 0.1) continue;
    const name = String(clip.name || "").toLowerCase();
    if (badRe.test(name)) continue;
    for (let i = 0; i < preferred.length; i++) {
      if (name.includes(preferred[i])) {
        const score = (preferred.length - i) * 10.0;
        if (score > bestScore) {
          bestScore = score;
          best = clip;
        }
        break;
      }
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

function _raySliceInterval(raycaster, origin, dir, meshes, axis, refCoord) {
  raycaster.set(origin, dir);
  const hits = raycaster.intersectObjects(meshes, false);
  if (!hits || hits.length < 2) return null;

  // Deduplicate nearly-coincident hits (e.g. double-sided seam vertices)
  const coords = [];
  for (const h of hits) {
    const c = h.point[axis];
    if (coords.length === 0 || Math.abs(c - coords[coords.length - 1]) > 0.004) {
      coords.push(c);
    }
  }
  if (coords.length < 2) return null;

  // Pair entry/exit intervals and pick the one containing or closest to refCoord
  let best = null;
  let bestDist = Infinity;
  for (let k = 0; k + 1 < coords.length; k += 2) {
    const a = coords[k];
    const b = coords[k + 1];
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    if (hi - lo < 0.04) continue;
    const dist = refCoord >= lo && refCoord <= hi ? 0 : Math.min(Math.abs(refCoord - lo), Math.abs(refCoord - hi));
    if (dist < bestDist) {
      bestDist = dist;
      best = { lo, hi };
    }
  }
  return best;
}

export function extractGlbMedialSpine(normGroup, segs = 56, profile = {}) {
  const { points, box, meshes } = _sampleWorldVertices(normGroup, 8000);
  const zMin = box.isEmpty() ? -(profile.length || 3.8) * 0.5 : box.min.z;
  const zMax = box.isEmpty() ? (profile.length || 3.8) * 0.5 : box.max.z;
  const zSpan = Math.max(1e-4, zMax - zMin);
  const yBoxMin = box.isEmpty() ? 0 : box.min.y;
  const yBoxMax = box.isEmpty() ? 1.6 : box.max.y;
  const xBoxMin = box.isEmpty() ? -1.5 : box.min.x;
  const yBoxSpan = Math.max(1e-4, yBoxMax - yBoxMin);

  const bins = Array.from({ length: segs }, () => []);
  for (const p of points) {
    const t = clamp((zMax - p.z) / zSpan, 0, 1);
    const idx = Math.min(segs - 1, Math.floor(t * (segs - 1)));
    bins[idx].push(p);
  }

  // Temporarily ensure DoubleSide during raycasting so exit faces are always detected
  const savedSides = [];
  for (const m of meshes) {
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (mat) {
        savedSides.push([mat, mat.side]);
        mat.side = THREE.DoubleSide;
      }
    }
  }

  const raycaster = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();
  const rayDown = new THREE.Vector3(0, -1, 0);
  const rayRight = new THREE.Vector3(1, 0, 0);

  const rawFrames = new Array(segs);
  const fallbackY = profile.realm === "land" ? (box.isEmpty() ? 0.8 : (yBoxMin + yBoxMax) * 0.55) : 0.0;
  const isWinged = (profile?.wingSpan || 0) > 0;
  const isLand = (profile?.realm || "land") === "land";

  for (let i = 0; i < segs; i++) {
    const t = i / (segs - 1);
    const z = lerp(zMax, zMin, t);
    let bin = bins[i];

    // Filter out outstretched wingtips and lower legs when estimating torso center
    if (bin.length >= 6) {
      if (isWinged) {
        const central = bin.filter((pt) => Math.abs(pt.x) < Math.max(0.55, (profile.length || 3.0) * 0.28));
        if (central.length >= 4) bin = central;
      }
      if (isLand) {
        const upper = bin.filter((pt) => pt.y >= yBoxMin + yBoxSpan * 0.36);
        if (upper.length >= 4) bin = upper;
      }
    }

    let cx = 0;
    let cy = fallbackY;
    let rx = 0.08;
    let ry = 0.08;
    let validInterior = false;

    if (bin.length >= 3) {
      const xs = bin.map((pt) => pt.x).sort((a, b) => a - b);
      const ys = bin.map((pt) => pt.y).sort((a, b) => a - b);
      const mid = Math.floor(bin.length * 0.5);
      cx = xs[mid];
      cy = ys[mid];
      const qLo = Math.floor(bin.length * 0.30);
      const qHi = Math.min(bin.length - 1, Math.floor(bin.length * 0.70));
      rx = Math.max(0.05, Math.min(0.35, (xs[qHi] - xs[qLo]) * 0.42));
      ry = Math.max(0.05, Math.min(0.35, (ys[qHi] - ys[qLo]) * 0.42));
      if (bin.length >= 6 && rx >= 0.08 && ry >= 0.08) {
        validInterior = true;
      }
    }

    if (meshes.length > 0 && bin.length >= 3) {
      rayOrigin.set(cx, yBoxMax + 1.0, z);
      const yInt = _raySliceInterval(raycaster, rayOrigin, rayDown, meshes, "y", cy);
      if (yInt) {
        cy = 0.5 * (yInt.lo + yInt.hi);
        ry = 0.5 * (yInt.hi - yInt.lo);
      }
      rayOrigin.set(xBoxMin - 1.0, cy, z);
      const xInt = _raySliceInterval(raycaster, rayOrigin, rayRight, meshes, "x", cx);
      if (xInt) {
        cx = 0.5 * (xInt.lo + xInt.hi);
        rx = 0.5 * (xInt.hi - xInt.lo);
      }
      if (yInt && xInt) {
        validInterior = rx >= 0.065 && ry >= 0.065;
      }
    }

    rawFrames[i] = { t, x: cx, y: cy, z, rx, ry, validInterior };
  }

  for (const [mat, origSide] of savedSides) {
    mat.side = origSide;
  }

  // Smooth bin centers & radii conservatively so interior bounds stay inside the mesh
  const frames = new Array(segs);
  for (let i = 0; i < segs; i++) {
    let sx = 0;
    let sy = 0;
    let srx = 0;
    let sry = 0;
    let wSum = 0;
    for (let k = -1; k <= 1; k++) {
      const j = clamp(i + k, 0, segs - 1);
      const w = bins[j].length > 0 ? 2 - Math.abs(k) : 0.25;
      sx += rawFrames[j].x * w;
      sy += rawFrames[j].y * w;
      srx += rawFrames[j].rx * w;
      sry += rawFrames[j].ry * w;
      wSum += w;
    }
    const cx = sx / wSum;
    const cy = sy / wSum;
    const rx = Math.max(0.04, Math.min(rawFrames[i].rx * 1.05, srx / wSum));
    const ry = Math.max(0.04, Math.min(rawFrames[i].ry * 1.05, sry / wSum));
    frames[i] = {
      t: rawFrames[i].t,
      pos: new THREE.Vector3(cx, cy, rawFrames[i].z),
      rx,
      ry,
      radius: Math.min(rx, ry),
      validInterior: rawFrames[i].validInterior,
      tangent: new THREE.Vector3(),
      binormal: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      halfLen: zSpan * 0.5,
    };
  }

  // Find largest contiguous valid torso range [minT, maxT]
  let bestStart = -1;
  let bestEnd = -1;
  let curStart = -1;
  for (let i = 0; i < segs; i++) {
    if (frames[i].validInterior) {
      if (curStart < 0) curStart = i;
      if (i - curStart > bestEnd - bestStart) {
        bestStart = curStart;
        bestEnd = i;
      }
    } else {
      curStart = -1;
    }
  }
  const validRange =
    bestStart >= 0 && bestEnd - bestStart >= 6
      ? {
          minT: clamp(frames[bestStart].t, 0.12, 0.45),
          maxT: clamp(frames[bestEnd].t, 0.52, 0.84),
        }
      : { minT: 0.20, maxT: 0.74 };
  frames.validRange = validRange;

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
  const rawIdleClip = selectIdleAnimationClip(gltf.animations || [], rawClip);
  const idleClip = rawIdleClip ? stripRootHorizontalDrift(rawIdleClip) : null;
  const mixer = new THREE.AnimationMixer(clonedScene);
  mixer.timeScale = typeof cfg.animTimeScale === "number" ? cfg.animTimeScale : 1.0;
  let moveAction = null;
  let idleAction = null;
  if (clip) {
    moveAction = mixer.clipAction(clip);
    moveAction.setEffectiveWeight(1.0);
    moveAction.play();
  }
  if (idleClip) {
    idleAction = mixer.clipAction(idleClip);
    idleAction.setEffectiveWeight(0.0);
    idleAction.play();
  }
  if (clip || idleClip) {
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
  let torsoBone = null;
  const torsoRe = /(hips|pelvis|spine|chest|torso|body|root)/i;
  clonedScene.traverse((obj) => {
    if (obj.isMesh) {
      meshes.push(obj);
      if (!torsoBone && obj.isSkinnedMesh && obj.skeleton?.bones?.length) {
        torsoBone =
          obj.skeleton.bones.find((b) => torsoRe.test(String(b.name || ""))) || obj.skeleton.bones[0];
      }
    }
  });
  let torsoRestPos = null;
  if (torsoBone) {
    torsoRestPos = new THREE.Vector3();
    torsoBone.getWorldPosition(torsoRestPos);
    normGroup.worldToLocal(torsoRestPos);
  }

  return {
    normGroup,
    alignGroup,
    clonedScene,
    mixer,
    moveAction,
    idleAction,
    hasAnimation: Boolean(clip),
    hasIdleClip: Boolean(idleAction),
    medialSpine,
    meshes,
    scale,
    torsoBone,
    torsoRestPos,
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
