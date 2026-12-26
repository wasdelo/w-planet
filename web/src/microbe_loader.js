import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const UP_Y = new THREE.Vector3(0, 1, 0);

export const MICROBE_SPECIES_CONFIG = {
  bacillus: { url: "/assets/models/microbes/microbe_bacillus.glb", targetSize: 0.86 },
  amoeba: { url: "/assets/models/microbes/microbe_amoeba.glb", targetSize: 0.94 },
  coccus: { url: "/assets/models/microbes/microbe_coccus.glb", targetSize: 0.80 },
  spirillum: { url: "/assets/models/microbes/microbe_spirillum.glb", targetSize: 0.90 },
  paramecium: { url: "/assets/models/microbes/microbe_paramecium.glb", targetSize: 0.98 },
  diatom: { url: "/assets/models/microbes/microbe_diatom.glb", targetSize: 0.84 },
};

const SPECIES_KEYS = Object.keys(MICROBE_SPECIES_CONFIG);

const ORGANISM_PALETTE = [
  "#ff9f43", // coral amber
  "#38e8ff", // electric cyan
  "#f472b6", // bioluminescent magenta
  "#a3e635", // acid lime
  "#c084fc", // violet orchid
  "#fde047", // solar gold
  "#2dd4bf", // turquoise mint
  "#fb7185", // crimson coral
  "#60a5fa", // sky periwinkle
  "#fb923c", // peach tangerine
  "#a78bfa", // lavender glow
  "#4ade80", // spring emerald
];

function _hashStr(str, salt = 0) {
  const s = String(str || "");
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function _extractNormalizedParts(root, targetSize) {
  root.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(root);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const maxDim = Math.max(0.001, rawSize.x, rawSize.y, rawSize.z);
  const scale = targetSize / maxDim;
  const center = new THREE.Vector3();
  rawBox.getCenter(center);

  const normMatrix = new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));

  const parts = [];
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const geom = obj.geometry.clone();
    geom.applyMatrix4(normMatrix.clone().multiply(obj.matrixWorld));
    geom.computeVertexNormals();
    const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    parts.push({ geometry: geom, srcMat });
  });
  return parts;
}

function _buildTintedMicrobeMaterial(srcMat, tintColor, partIdx = 0) {
  const mat = srcMat
    ? srcMat.clone()
    : new THREE.MeshStandardMaterial({ color: tintColor.clone(), roughness: 0.30, metalness: 0.08 });
  const partColor = tintColor.clone();
  if (partIdx > 0) {
    partColor.offsetHSL((partIdx % 3) * 0.08, 0, 0);
  }
  mat.color = partColor.clone().multiplyScalar(0.42);
  mat.roughness = 0.30;
  mat.metalness = 0.08;
  const glowColor = partColor.clone();
  const gHsl = { h: 0, s: 0, l: 0 };
  glowColor.getHSL(gHsl);
  glowColor.setHSL(
    gHsl.h,
    Math.min(1.0, gHsl.s + 0.10),
    Math.min(0.68, Math.max(0.54, gHsl.l + 0.26))
  );
  mat.emissive = glowColor;
  mat.emissiveIntensity = 0.92;
  mat.side = THREE.DoubleSide;
  mat.needsUpdate = true;
  return mat;
}

/**
 * Manages the 3D bacteria/cell models swimming inside Island C's greenish primordial soup crater.
 */
export function createPrimordialSoupController(soupGroup, craterSpec) {
  const { center, t1, t2, radiusRad, waterRadius, sampleCraterNormalizedDist } = craterSpec;
  const templates = new Map(); // species -> [{ geometry, srcMat }]
  const agents = [];
  const activeMeshes = [];
  const instanceMaterials = [];
  let currentFallbackMesh = null;
  let disposed = false;

  let draco = null;
  if (typeof Image !== "undefined" && typeof fetch !== "undefined") {
    const loader = new GLTFLoader();
    draco = new DRACOLoader();
    draco.setDecoderPath("/vendor/draco/");
    loader.setDRACOLoader(draco);
    loader.setMeshoptDecoder(MeshoptDecoder);

    for (const [species, cfg] of Object.entries(MICROBE_SPECIES_CONFIG)) {
      loader.load(
        cfg.url,
        (gltf) => {
          if (disposed) return;
          const parts = _extractNormalizedParts(gltf.scene, cfg.targetSize);
          if (parts.length > 0) {
            templates.set(species, parts);
            _rebuildMeshes();
          }
        },
        undefined,
        (err) => {
          console.warn(`Microbe GLB load failed (${species}):`, err);
        }
      );
    }
  }

  function _clearMeshes() {
    for (const m of activeMeshes) {
      soupGroup.remove(m);
    }
    activeMeshes.length = 0;
    for (const mat of instanceMaterials) {
      mat.dispose();
    }
    instanceMaterials.length = 0;
  }

  function _rebuildMeshes() {
    _clearMeshes();
    let mountedAny = false;
    for (const ag of agents) {
      ag.materials = [];
      const parts = templates.get(ag.species);
      if (!parts || parts.length === 0) {
        ag.meshGroup = null;
        continue;
      }
      const g = new THREE.Group();
      g.name = `microbe-${ag.species}-${ag.id}`;
      for (let pi = 0; pi < parts.length; pi++) {
        const p = parts[pi];
        const mat = _buildTintedMicrobeMaterial(p.srcMat, ag.color, pi);
        instanceMaterials.push(mat);
        ag.materials.push(mat);
        const mesh = new THREE.Mesh(p.geometry, mat);
        g.add(mesh);
      }
      g.scale.setScalar(ag.scaleMul);
      g.renderOrder = 3;
      soupGroup.add(g);
      activeMeshes.push(g);
      ag.meshGroup = g;
      mountedAny = true;
    }
    if (currentFallbackMesh) {
      currentFallbackMesh.visible = !mountedAny;
    }
  }

  function _tangentToSphere(u, v) {
    return center
      .clone()
      .addScaledVector(t1, u)
      .addScaledVector(t2, v)
      .normalize();
  }

  function rebuild(planktonList = [], fallbackMesh = null) {
    currentFallbackMesh = fallbackMesh;
    agents.length = 0;
    const list = planktonList || [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const id = item?.id ?? `m-${i}`;
      const species = SPECIES_KEYS[i % SPECIES_KEYS.length];
      const scaleMul = 0.78 + _hashStr(id, 11) * 0.48;

      const palIdx = (i * 5 + Math.floor(_hashStr(id, 17) * ORGANISM_PALETTE.length)) % ORGANISM_PALETTE.length;
      const baseCol = new THREE.Color(ORGANISM_PALETTE[palIdx]);
      if (item?.hex) {
        baseCol.lerp(new THREE.Color(item.hex), 0.14);
      }
      const hsl = { h: 0, s: 0, l: 0 };
      baseCol.getHSL(hsl);
      const hJitter = (_hashStr(id, 23) - 0.5) * 0.09;
      const sJitter = (_hashStr(id, 37) - 0.5) * 0.14;
      const lJitter = (_hashStr(id, 53) - 0.5) * 0.12;
      baseCol.setHSL(
        (hsl.h + hJitter + 1.0) % 1.0,
        THREE.MathUtils.clamp(hsl.s + sJitter, 0.72, 0.98),
        THREE.MathUtils.clamp(hsl.l + lJitter, 0.26, 0.44)
      );

      // Pick initial position well inside the crater lake (u < 0.56) away from edges
      let dir = center.clone();
      for (let attempt = 0; attempt < 16; attempt++) {
        const ang = _hashStr(id, 71 + attempt * 7) * Math.PI * 2.0;
        const rad = Math.sqrt(_hashStr(id, 89 + attempt * 11)) * radiusRad * 0.50;
        const cand = _tangentToSphere(Math.cos(ang) * rad, Math.sin(ang) * rad);
        if (sampleCraterNormalizedDist(cand) < 0.56) {
          dir = cand;
          break;
        }
      }

      const headAng = _hashStr(id, 101) * Math.PI * 2.0;
      const fwd = new THREE.Vector3()
        .addScaledVector(t1, Math.cos(headAng))
        .addScaledVector(t2, Math.sin(headAng));
      fwd.addScaledVector(dir, -fwd.dot(dir)).normalize();

      const ag = {
        id,
        species,
        scaleMul,
        color: baseCol,
        dir,
        fwd,
        speed: 0.0018 + Math.pow(_hashStr(id, 131), 1.35) * 0.0152, // wide [0.0018..0.017] range, keeping 0.017 max
        paceFreq: 0.35 + _hashStr(id, 173) * 0.55,
        phase: _hashStr(id, 151) * Math.PI * 2.0,
        meshGroup: null,
        materials: [],
      };
      agents.push(ag);
      if (item && typeof item === "object") {
        item._dir = dir;
        item._baseR = waterRadius - 0.02;
      }
    }

    _rebuildMeshes();
    update(0, fallbackMesh);
  }

  let lastTime = 0;
  const _dummy = new THREE.Object3D();
  const _qAlign = new THREE.Quaternion();
  const _qFwd = new THREE.Quaternion();
  const _qWiggle = new THREE.Quaternion();
  const _qInv = new THREE.Quaternion();
  const _localFwd = new THREE.Vector3(0, 0, 1);
  const _away = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _cand = new THREE.Vector3();
  const _localZ = new THREE.Vector3();
  const _euler = new THREE.Euler();
  const _col = new THREE.Color();
  const _swimmersScratch = [];
  const _swimmersPool = Array.from({ length: 12 }, () => ({ dir: null, forward: null, intensity: 1.0, scale: 0.28 }));

  function update(time, fallbackMesh = currentFallbackMesh) {
    if (fallbackMesh) currentFallbackMesh = fallbackMesh;
    const dt = Math.max(0, Math.min(0.1, time - lastTime));
    lastTime = time;
    if (agents.length === 0) return;

    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (dt > 0) {
        // Gentle organic meander inside the primordial soup
        _right.crossVectors(ag.dir, ag.fwd).normalize();
        const turn = Math.sin(time * 0.65 + ag.phase) * 0.55;
        ag.fwd.addScaledVector(_right, turn * dt);

        // Steer smoothly back inward well before reaching the crater rim
        const u = sampleCraterNormalizedDist(ag.dir);
        if (u > 0.54) {
          _away.subVectors(center, ag.dir);
          _away.addScaledVector(ag.dir, -_away.dot(ag.dir));
          if (_away.lengthSq() > 1e-6) {
            ag.fwd.lerp(_away.normalize(), 1 - Math.exp(-4.2 * dt));
          }
        }
        ag.fwd.addScaledVector(ag.dir, -ag.fwd.dot(ag.dir));
        if (ag.fwd.lengthSq() > 1e-6) ag.fwd.normalize();

        const paceMod = 0.65 + 0.35 * (0.5 + 0.5 * Math.sin(time * (ag.paceFreq || 0.5) + ag.phase));
        const curSpeed = ag.speed * paceMod;
        _cand.copy(ag.dir).addScaledVector(ag.fwd, curSpeed * dt).normalize();
        if (sampleCraterNormalizedDist(_cand) < 0.64) {
          ag.dir.copy(_cand);
        } else {
          _away.subVectors(center, ag.dir);
          _away.addScaledVector(ag.dir, -_away.dot(ag.dir));
          if (_away.lengthSq() > 1e-6) {
            ag.fwd.lerp(_away.normalize(), 1 - Math.exp(-8.0 * dt));
          }
        }
        ag.fwd.addScaledVector(ag.dir, -ag.fwd.dot(ag.dir)).normalize();
      }

      const speedRatio = Math.min(1, ag.speed / 0.017);
      const wiggleRate = 0.55 + 0.45 * speedRatio;
      const bob = Math.sin(time * 1.4 * wiggleRate + ag.phase) * 0.035;
      const r = waterRadius + 0.14 + bob;

      _qAlign.setFromUnitVectors(UP_Y, ag.dir);
      _qInv.copy(_qAlign).invert();
      _localZ.copy(ag.fwd).applyQuaternion(_qInv).setY(0);
      if (_localZ.lengthSq() > 1e-6) _localZ.normalize();
      else _localZ.set(0, 0, 1);
      _qFwd.setFromUnitVectors(_localFwd, _localZ);
      _euler.set(
        Math.sin(time * 1.4 * wiggleRate + ag.phase) * 0.05,
        Math.sin(time * 1.8 * wiggleRate + ag.phase) * 0.10,
        Math.cos(time * 1.3 * wiggleRate + ag.phase) * 0.05
      );
      _qWiggle.setFromEuler(_euler);

      if (ag.meshGroup) {
        ag.meshGroup.position.copy(ag.dir).multiplyScalar(r);
        ag.meshGroup.quaternion.copy(_qAlign).multiply(_qFwd).multiply(_qWiggle);
      }
      if (ag.materials && ag.materials.length > 0) {
        const bioIntensity = 0.76 + 0.28 * (0.5 + 0.5 * Math.sin(time * 1.55 + ag.phase));
        for (let mi = 0; mi < ag.materials.length; mi++) {
          ag.materials[mi].emissiveIntensity = bioIntensity;
        }
      }

      if (currentFallbackMesh && i < currentFallbackMesh.count) {
        _dummy.position.copy(ag.dir).multiplyScalar(r);
        _dummy.scale.setScalar(ag.scaleMul);
        _dummy.updateMatrix();
        currentFallbackMesh.setMatrixAt(i, _dummy.matrix);
        _col.copy(ag.color);
        currentFallbackMesh.setColorAt(i, _col);
      }
    }

    if (currentFallbackMesh && agents.length > 0) {
      currentFallbackMesh.instanceMatrix.needsUpdate = true;
      if (currentFallbackMesh.instanceColor) currentFallbackMesh.instanceColor.needsUpdate = true;
    }
  }

  function dispose() {
    disposed = true;
    _clearMeshes();
    for (const parts of templates.values()) {
      for (const p of parts) p.geometry.dispose();
    }
    templates.clear();
    if (draco) draco.dispose();
  }

  function getSwimmers() {
    _swimmersScratch.length = 0;
    const count = Math.min(12, agents.length);
    for (let i = 0; i < count; i++) {
      const ag = agents[i];
      const slot = _swimmersPool[i];
      slot.dir = ag.dir;
      slot.forward = ag.fwd;
      slot.intensity = 1.0;
      slot.scale = ag.scaleMul * 0.28;
      _swimmersScratch.push(slot);
    }
    return _swimmersScratch;
  }

  return { rebuild, update, dispose, getAgents: () => agents, getSwimmers };
}
