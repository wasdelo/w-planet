import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

export const SPECIES_GLB_CONFIG = {
  trex: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["walk", "run", "idle"] },
  spinosaurus: {
    yawOffset: 0,
    pitchOffset: 0,
    rollOffset: 0,
    preferClips: ["object", "walk", "swim", "idle"],
    proceduralWalk: { mode: "biped", strideAmp: 0.36, kneeAmp: 0.28, gaitSpeed: 3.4 },
  },
  velociraptor: { yawOffset: 0, pitchOffset: 0, rollOffset: 0, preferClips: ["jog", "walk", "sprint", "idle"] },
  brachiosaurus: {
    yawOffset: 0,
    pitchOffset: 0,
    rollOffset: 0,
    preferClips: ["walk", "move", "idle"],
    proceduralWalk: { mode: "shader_quadruped", strideAmp: 0.28, gaitSpeed: 2.3 },
  },
  triceratops: {
    yawOffset: 0,
    pitchOffset: 0,
    rollOffset: 0,
    preferClips: ["skin", "walk", "trot", "idle"],
    proceduralWalk: { mode: "quadruped", strideAmp: 0.30, kneeAmp: 0.22, gaitSpeed: 3.1 },
  },
  stegosaurus: {
    yawOffset: 0,
    pitchOffset: 0,
    rollOffset: 0,
    disableClip: true,
    proceduralWalk: { mode: "quadruped", strideAmp: 0.34, kneeAmp: 0.24, gaitSpeed: 3.2 },
  },
  ankylosaurus: {
    yawOffset: 0,
    pitchOffset: 0,
    rollOffset: 0,
    preferClips: ["animation", "walk", "idle"],
    proceduralWalk: { mode: "quadruped", strideAmp: 0.28, kneeAmp: 0.20, gaitSpeed: 3.1 },
  },
  parasaurolophus: {
    yawOffset: 0,
    pitchOffset: 0,
    rollOffset: 0,
    preferClips: ["animation", "walk", "idle"],
    proceduralWalk: { mode: "quadruped", strideAmp: 0.32, kneeAmp: 0.22, gaitSpeed: 3.3 },
  },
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
  const badRe = /(die|death|dead|hit|hurt|static|tpose|bind|sleep|corpse|attack|bite|strike|whip|roar|combat|charge|leap|tackle|knock)/i;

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
  const rootPosRe = /(root|hips|pelvis|armature|center|cog|body|torso|master|main).*\.position$/i;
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
  let validRange = { minT: 0.20, maxT: 0.74 };
  if (bestStart >= 0 && bestEnd - bestStart >= 6) {
    let minT = clamp(frames[bestStart].t, 0.14, 0.45);
    let maxT = clamp(frames[bestEnd].t, 0.52, 0.82);
    if (maxT - minT > 0.24) {
      minT += 0.03;
      maxT -= 0.03;
    }
    validRange = { minT, maxT };
  }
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

function _bindSpineFramesToSkeleton(normGroup, medialSpine, meshes) {
  normGroup.updateMatrixWorld(true);
  const normInv = new THREE.Matrix4().copy(normGroup.matrixWorld).invert();
  const skinnedMeshes = meshes.filter(
    (m) =>
      m.isSkinnedMesh &&
      m.skeleton?.bones?.length &&
      m.geometry?.attributes?.position &&
      m.geometry?.attributes?.skinIndex &&
      m.geometry?.attributes?.skinWeight
  );
  if (skinnedMeshes.length === 0) return [];

  const boneMeta = new Map();
  const _boneWorldPos = new THREE.Vector3();
  const getBoneEntry = (bone) => {
    let entry = boneMeta.get(bone);
    if (!entry) {
      const restMat = new THREE.Matrix4().multiplyMatrices(normInv, bone.matrixWorld);
      const invRestMat = new THREE.Matrix4().copy(restMat).invert();
      const restPos = new THREE.Vector3().setFromMatrixPosition(restMat);
      entry = { bone, restMat, invRestMat, restPos };
      boneMeta.set(bone, entry);
    }
    return entry;
  };

  let totalVerts = 0;
  for (const m of skinnedMeshes) {
    totalVerts += m.geometry.attributes.position.count;
  }
  const stride = Math.max(1, Math.floor(totalVerts / 6000));
  const relMat = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const samples = [];

  for (const mesh of skinnedMeshes) {
    mesh.skeleton.update();
    relMat.multiplyMatrices(normInv, mesh.matrixWorld);
    const pos = mesh.geometry.attributes.position;
    const skinIdx = mesh.geometry.attributes.skinIndex;
    const skinWt = mesh.geometry.attributes.skinWeight;
    const bones = mesh.skeleton.bones;
    for (const b of bones) getBoneEntry(b);

    for (let i = 0; i < pos.count; i += stride) {
      v.fromBufferAttribute(pos, i);
      mesh.applyBoneTransform(i, v);
      v.applyMatrix4(relMat);
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) continue;
      const influences = [];
      const ix = skinIdx.getX(i);
      const iy = skinIdx.getY(i);
      const iz = skinIdx.getZ(i);
      const iw = skinIdx.getW(i);
      const wx = skinWt.getX(i);
      const wy = skinWt.getY(i);
      const wz = skinWt.getZ(i);
      const ww = skinWt.getW(i);
      if (wx > 0.001 && bones[ix]) influences.push({ bone: bones[ix], weight: wx });
      if (wy > 0.001 && bones[iy]) influences.push({ bone: bones[iy], weight: wy });
      if (wz > 0.001 && bones[iz]) influences.push({ bone: bones[iz], weight: wz });
      if (ww > 0.001 && bones[iw]) influences.push({ bone: bones[iw], weight: ww });
      if (influences.length > 0) {
        samples.push({ x: v.x, y: v.y, z: v.z, influences });
      }
    }
  }

  const limbRe =
    /(toe|finger|claw|thumb|index|middle|pinky|ring|eye|eyelid|tongue|jaw|wingtip|wing_tip|foot|ankle|shin|calf|thigh|knee|hand|wrist|forearm|humerus|leg|arm|fin|flipper)/i;
  const boundBones = [];
  const boundIndexByBone = new Map();

  const registerBoundBone = (bone) => {
    let idx = boundIndexByBone.get(bone);
    if (idx !== undefined) return idx;
    const chain = [];
    let n = bone;
    while (n && n !== normGroup) {
      chain.push(n);
      n = n.parent;
    }
    const entry = {
      bone,
      chain: n === normGroup && chain.length > 0 ? chain.reverse() : null,
      curMatrix: new THREE.Matrix4(),
    };
    idx = boundBones.length;
    boundBones.push(entry);
    boundIndexByBone.set(bone, idx);
    return idx;
  };

  for (const f of medialSpine) {
    const zTol = Math.max(0.08, (f.halfLen || 1.5) / 16);
    const rTol = Math.max(f.rx, f.ry) * 1.9 + 0.18;
    const weightByBone = new Map();
    let totalWeight = 0;

    for (const s of samples) {
      if (Math.abs(s.z - f.pos.z) > zTol) continue;
      if (Math.hypot(s.x - f.pos.x, s.y - f.pos.y) > rTol) continue;
      for (const inf of s.influences) {
        weightByBone.set(inf.bone, (weightByBone.get(inf.bone) || 0) + inf.weight);
        totalWeight += inf.weight;
      }
    }

    let chosen = [];
    if (totalWeight > 0) {
      const nonLimb = [];
      let nonLimbWeight = 0;
      const allEntries = [];
      for (const [bone, w] of weightByBone.entries()) {
        allEntries.push([bone, w]);
        if (!limbRe.test(String(bone.name || ""))) {
          nonLimb.push([bone, w]);
          nonLimbWeight += w;
        }
      }
      const pool = nonLimbWeight >= 0.15 * totalWeight && nonLimb.length > 0 ? nonLimb : allEntries;
      pool.sort((a, b) => b[1] - a[1]);
      if (pool.length > 0) {
        chosen.push(pool[0]);
        if (pool.length > 1 && pool[1][1] >= 0.25 * pool[0][1]) {
          chosen.push(pool[1]);
        }
      }
    } else {
      let bestNonLimb = null;
      let bestNonLimbDist = Infinity;
      let bestAny = null;
      let bestAnyDist = Infinity;
      for (const [bone, entry] of boneMeta.entries()) {
        const d = entry.restPos.distanceToSquared(f.pos);
        if (d < bestAnyDist) {
          bestAnyDist = d;
          bestAny = bone;
        }
        if (!limbRe.test(String(bone.name || "")) && d < bestNonLimbDist) {
          bestNonLimbDist = d;
          bestNonLimb = bone;
        }
      }
      const fallbackBone = bestNonLimb || bestAny;
      if (fallbackBone) chosen.push([fallbackBone, 1.0]);
    }

    const sumW = chosen.reduce((acc, item) => acc + item[1], 0);
    if (sumW > 0) {
      f.bindBones = chosen.map(([bone, w]) => {
        const meta = getBoneEntry(bone);
        const boneIdx = registerBoundBone(bone);
        return {
          boneIdx,
          weight: w / sumW,
          localPos: f.pos.clone().applyMatrix4(meta.invRestMat),
          localNormal: f.normal.clone().transformDirection(meta.invRestMat),
          localBinormal: f.binormal.clone().transformDirection(meta.invRestMat),
        };
      });
    }
  }

  return boundBones;
}

const UPPER_LIMB_RE = /(thigh|upleg|upperarm|[lr]_leg_skinjnt|[lr]_arm_skinjnt)/i;
const LOWER_LIMB_RE = /(calf|shin|lowleg|forearm|knee|elbow)/i;
const EXCLUDE_LIMB_RE = /(toe|finger|claw|foot|hand|nub|end|ik|twist|roll|shoulder|hip)/i;

/**
 * Build a procedural skeletal walk rig for rigged terrestrial GLBs whose embedded
 * animation clips lack active walking leg motion.
 */
export function buildProceduralWalkRig(normGroup, meshes, clip, walkCfg) {
  if (!walkCfg || walkCfg.mode === "shader_quadruped") return null;

  normGroup.updateMatrixWorld(true);
  const normInv = normGroup.matrixWorld.clone().invert();
  const uniqueBones = new Set();
  for (const mesh of meshes || []) {
    if (mesh.isSkinnedMesh && mesh.skeleton?.bones) {
      for (const bone of mesh.skeleton.bones) {
        if (bone) uniqueBones.add(bone);
      }
    }
  }
  if (uniqueBones.size === 0) return null;

  const clipQuatTargets = new Set();
  if (clip?.tracks) {
    for (const tr of clip.tracks) {
      if (tr.name.endsWith(".quaternion")) {
        clipQuatTargets.add(tr.name.slice(0, -".quaternion".length));
      }
    }
  }

  const bones = [];
  const boneInNorm = new THREE.Matrix4();
  const posInNorm = new THREE.Vector3();
  const quatInNorm = new THREE.Quaternion();
  const scaleTmp = new THREE.Vector3();

  for (const bone of uniqueBones) {
    const bName = String(bone.name || "");
    if (EXCLUDE_LIMB_RE.test(bName)) continue;

    let role = null;
    if (UPPER_LIMB_RE.test(bName)) role = "upper";
    else if (LOWER_LIMB_RE.test(bName)) role = "lower";
    if (!role) continue;

    boneInNorm.multiplyMatrices(normInv, bone.matrixWorld);
    boneInNorm.decompose(posInNorm, quatInNorm, scaleTmp);

    const side = posInNorm.x >= 0 ? 1 : -1;
    const isFront = walkCfg.mode === "quadruped" ? posInNorm.z >= 0 : false;
    const phaseOffset =
      walkCfg.mode === "quadruped"
        ? (side > 0) === isFront
          ? 0
          : Math.PI
        : side > 0
          ? 0
          : Math.PI;

    const localPitchAxis = new THREE.Vector3(1, 0, 0)
      .applyQuaternion(quatInNorm.clone().invert())
      .normalize();

    bones.push({
      bone,
      role,
      phaseOffset,
      localPitchAxis,
      restQuat: bone.quaternion.clone(),
      hasClipTrack: clipQuatTargets.has(bName),
    });
  }

  return {
    mode: walkCfg.mode,
    strideAmp: walkCfg.strideAmp,
    kneeAmp: walkCfg.kneeAmp,
    gaitSpeed: walkCfg.gaitSpeed,
    bones,
  };
}

const JAW_BONE_RE = /(jaw|mandib)/i;
const EXCLUDE_JAW_RE = /(upr|upper|(?:^|[_-])top(?:[_-]|$)|membrane|end|nub|tip|tongue|lip|teeth|tooth|cheek|jaw_2|jaw_base)/i;
const CARNIVORE_JAW_SPECIES = new Set(["trex", "velociraptor", "mosasaurus", "ichthyosaurus", "dunkleosteus"]);

/**
 * Build a procedural lower-jaw opening rig only for GLBs that have a rigged
 * lower jaw bone and do not already animate their mouth in the active clip.
 */
export function buildProceduralJawRig(normGroup, meshes, clip, profile) {
  const uniqueBones = new Set();
  for (const mesh of meshes || []) {
    if (mesh.isSkinnedMesh && mesh.skeleton?.bones) {
      for (const bone of mesh.skeleton.bones) {
        if (bone) uniqueBones.add(bone);
      }
    }
  }
  if (uniqueBones.size === 0) return null;

  const matchedBones = [];
  for (const bone of uniqueBones) {
    const bName = String(bone.name || "");
    if (JAW_BONE_RE.test(bName) && !EXCLUDE_JAW_RE.test(bName)) {
      matchedBones.push(bone);
    }
  }
  if (matchedBones.length === 0) return null;

  const trackByTarget = new Map();
  if (clip?.tracks) {
    for (const tr of clip.tracks) {
      if (tr.name.endsWith(".quaternion")) {
        const targetName = tr.name.slice(0, -".quaternion".length);
        trackByTarget.set(targetName, tr);
      }
    }
  }

  let hasClipTrack = false;
  for (const bone of matchedBones) {
    const bName = String(bone.name || "");
    let tr = trackByTarget.get(bName) || null;
    if (!tr) {
      for (const [tName, cand] of trackByTarget.entries()) {
        if (tName.endsWith(`.${bName}`)) {
          tr = cand;
          break;
        }
      }
    }
    if (tr && tr.values.length >= 8) {
      hasClipTrack = true;
      const vals = tr.values;
      const x0 = vals[0];
      const y0 = vals[1];
      const z0 = vals[2];
      const w0 = vals[3];
      let maxAngle = 0;
      for (let i = 4; i < vals.length; i += 4) {
        const dot = Math.min(1.0, Math.abs(x0 * vals[i] + y0 * vals[i + 1] + z0 * vals[i + 2] + w0 * vals[i + 3]));
        const ang = 2.0 * Math.acos(dot);
        if (ang > maxAngle) maxAngle = ang;
      }
      if (maxAngle >= 0.09) {
        return null;
      }
    }
  }

  normGroup.updateMatrixWorld(true);
  const normInv = normGroup.matrixWorld.clone().invert();
  const boneInNorm = new THREE.Matrix4();
  const posInNorm = new THREE.Vector3();
  const quatInNorm = new THREE.Quaternion();
  const scaleTmp = new THREE.Vector3();

  const primaryBone = matchedBones[0];
  boneInNorm.multiplyMatrices(normInv, primaryBone.matrixWorld);
  boneInNorm.decompose(posInNorm, quatInNorm, scaleTmp);

  const localOpenAxis = new THREE.Vector3(1, 0, 0)
    .applyQuaternion(quatInNorm.clone().invert())
    .normalize();

  const maxOpenRad = CARNIVORE_JAW_SPECIES.has(profile?.id) ? 0.26 : 0.17;

  return {
    bones: [
      {
        bone: primaryBone,
        localOpenAxis,
        restQuat: primaryBone.quaternion.clone(),
        hasClipTrack,
      },
    ],
    maxOpenRad,
  };
}

const FIN_BONE_RE = /(fin|flipper|paddle)/i;
const EXCLUDE_FIN_RE = /(tailfin|topfin|dorsal|caudal|pelvic|anal|end|nub|tip)/i;
const PLESIO_TAIL_FIN_RE = /^DEF-tail/i;

/**
 * Build a procedural fin/flipper swimming rig for ocean GLBs whose embedded
 * animation clips lack active fin motion.
 */
export function buildProceduralFinRig(normGroup, meshes, clip, profile) {
  if ((profile?.realm || "land") !== "ocean") return null;

  const uniqueBones = new Set();
  for (const mesh of meshes || []) {
    if (mesh.isSkinnedMesh && mesh.skeleton?.bones) {
      for (const bone of mesh.skeleton.bones) {
        if (bone) uniqueBones.add(bone);
      }
    }
  }
  if (uniqueBones.size === 0) return null;

  normGroup.updateMatrixWorld(true);
  const normInv = normGroup.matrixWorld.clone().invert();
  const boneInNorm = new THREE.Matrix4();
  const posInNorm = new THREE.Vector3();
  const quatInNorm = new THREE.Quaternion();
  const scaleTmp = new THREE.Vector3();

  const matched = [];
  for (const bone of uniqueBones) {
    const bName = String(bone.name || "");
    if (FIN_BONE_RE.test(bName) && !EXCLUDE_FIN_RE.test(bName)) {
      boneInNorm.multiplyMatrices(normInv, bone.matrixWorld);
      boneInNorm.decompose(posInNorm, quatInNorm, scaleTmp);
      matched.push({ bone, pos: posInNorm.clone(), quat: quatInNorm.clone() });
    }
  }

  // Plesiosaurus Rigify fallback: lateral flipper chains named DEF-tail* with |x| >= 0.14
  if (matched.length === 0) {
    for (const bone of uniqueBones) {
      const bName = String(bone.name || "");
      if (!PLESIO_TAIL_FIN_RE.test(bName) || EXCLUDE_FIN_RE.test(bName)) continue;
      boneInNorm.multiplyMatrices(normInv, bone.matrixWorld);
      boneInNorm.decompose(posInNorm, quatInNorm, scaleTmp);
      if (Math.abs(posInNorm.x) >= 0.14) {
        matched.push({ bone, pos: posInNorm.clone(), quat: quatInNorm.clone() });
      }
    }
  }

  if (matched.length === 0) return null;

  const trackByTarget = new Map();
  if (clip?.tracks) {
    for (const tr of clip.tracks) {
      if (tr.name.endsWith(".quaternion")) {
        trackByTarget.set(tr.name.slice(0, -".quaternion".length), tr);
      }
    }
  }

  for (const entry of matched) {
    const bName = String(entry.bone.name || "");
    let tr = trackByTarget.get(bName) || null;
    if (!tr) {
      for (const [tName, cand] of trackByTarget.entries()) {
        if (tName.endsWith(`.${bName}`)) {
          tr = cand;
          break;
        }
      }
    }
    entry.hasClipTrack = Boolean(tr);
    if (tr && tr.values.length >= 8) {
      const vals = tr.values;
      const x0 = vals[0];
      const y0 = vals[1];
      const z0 = vals[2];
      const w0 = vals[3];
      let maxAngle = 0;
      for (let i = 4; i < vals.length; i += 4) {
        const dot = Math.min(1.0, Math.abs(x0 * vals[i] + y0 * vals[i + 1] + z0 * vals[i + 2] + w0 * vals[i + 3]));
        const ang = 2.0 * Math.acos(dot);
        if (ang > maxAngle) maxAngle = ang;
      }
      if (maxAngle >= 0.09) {
        return null;
      }
    }
  }

  const matchedSet = new Set(matched.map((m) => m.bone));
  let zMin = Infinity;
  let zMax = -Infinity;
  for (const m of matched) {
    if (m.pos.z < zMin) zMin = m.pos.z;
    if (m.pos.z > zMax) zMax = m.pos.z;
  }
  const zSpan = zMax - zMin;
  const zMid = 0.5 * (zMin + zMax);

  const bones = [];
  for (const m of matched) {
    let chainDepth = 0;
    let p = m.bone.parent;
    while (p) {
      if (matchedSet.has(p)) chainDepth++;
      p = p.parent;
    }
    const side = m.pos.x >= 0 ? 1 : -1;
    const isRear = zSpan > 0.35 ? m.pos.z < zMid : false;
    const segScale = chainDepth === 0 ? 1.0 : chainDepth === 1 ? 0.55 : 0.35;
    const phaseOffset = (isRear ? -1.35 : 0) - chainDepth * 0.45;
    const invQuat = m.quat.clone().invert();
    const localRollAxis = new THREE.Vector3(0, 0, 1).applyQuaternion(invQuat).normalize();
    const localPitchAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(invQuat).normalize();

    bones.push({
      bone: m.bone,
      side,
      chainDepth,
      phaseOffset,
      localRollAxis,
      localPitchAxis,
      segScale,
      restQuat: m.bone.quaternion.clone(),
      hasClipTrack: m.hasClipTrack,
    });
  }

  return {
    bones,
    swimSpeed: 1.45,
    restSpeedScale: 0.38,
    restAmpScale: 0.45,
    flapAmp: profile?.id === "plesiosaurus" ? 0.22 : 0.18,
    featherAmp: 0.07,
  };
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

  const rawClip = cfg.disableClip
    ? null
    : selectBestAnimationClip(gltf.animations || [], profile?.realm || "land", cfg.preferClips);
  const clip = rawClip ? stripRootHorizontalDrift(rawClip) : null;
  const rawIdleClip = cfg.disableClip ? null : selectIdleAnimationClip(gltf.animations || [], rawClip);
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
  const boundBones = clip ? _bindSpineFramesToSkeleton(normGroup, medialSpine, meshes) : [];
  const proceduralWalkRig = buildProceduralWalkRig(normGroup, meshes, clip, cfg.proceduralWalk);
  const proceduralJawRig = buildProceduralJawRig(normGroup, meshes, clip, profile);
  const proceduralFinRig = buildProceduralFinRig(normGroup, meshes, clip, profile);

  let shaderWalkCfg = null;
  if (cfg.proceduralWalk?.mode === "shader_quadruped") {
    const normHeight = Math.max(0.5, rawSize.y * scale);
    const normInv = normGroup.matrixWorld.clone().invert();
    const meshTransforms = new Map();
    for (const mesh of meshes) {
      const meshToNormMat = new THREE.Matrix4().multiplyMatrices(normInv, mesh.matrixWorld);
      const normToMeshMat = meshToNormMat.clone().invert();
      meshTransforms.set(mesh, { meshToNormMat, normToMeshMat });
    }
    shaderWalkCfg = {
      amp: cfg.proceduralWalk.strideAmp,
      gaitSpeed: cfg.proceduralWalk.gaitSpeed,
      bodyHeight: normHeight,
      meshTransforms,
    };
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
    boundBones,
    proceduralWalkRig,
    proceduralJawRig,
    proceduralFinRig,
    shaderWalkCfg,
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
