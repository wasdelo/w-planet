import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const UP_Y = new THREE.Vector3(0, 1, 0);

export const FLORA_SPECIES_CONFIG = {
  araucaria: {
    url: "/assets/models/flora/araucaria.glb",
    targetHeight: 1.45,
    minH: 0.20,
    maxH: 0.56,
  },
  cycad: {
    url: "/assets/models/flora/cycad.glb",
    targetHeight: 0.85,
    minH: 0.09,
    maxH: 0.30,
  },
  tree_fern: {
    url: "/assets/models/flora/tree_fern.glb",
    targetHeight: 0.95,
    minH: 0.10,
    maxH: 0.34,
  },
  ancient_conifer: {
    url: "/assets/models/flora/ancient_conifer.glb",
    targetHeight: 1.55,
    minH: 0.22,
    maxH: 0.56,
  },
};

function _pickFloraSpecies(spot) {
  const { h, seed } = spot;
  const candidates = [];
  for (const [key, cfg] of Object.entries(FLORA_SPECIES_CONFIG)) {
    if (h >= cfg.minH && h <= cfg.maxH) candidates.push(key);
  }
  const pool = candidates.length > 0 ? candidates : Object.keys(FLORA_SPECIES_CONFIG);
  return pool[Math.abs(seed) % pool.length];
}

function _normalizeFloraMaterial(srcMat) {
  if (!srcMat) {
    return new THREE.MeshStandardMaterial({
      color: "#3f6e22",
      roughness: 0.84,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
  }
  const mat = srcMat.clone();
  mat.side = THREE.DoubleSide;
  if (mat.transparent || mat.alphaMap || mat.map) {
    if (mat.transparent || mat.alphaMap) {
      mat.alphaTest = Math.max(mat.alphaTest || 0, 0.35);
      mat.transparent = false;
      mat.depthWrite = true;
    }
  }
  if (typeof mat.roughness === "number") {
    mat.roughness = Math.max(mat.roughness, 0.74);
  }
  if (typeof mat.metalness === "number") {
    mat.metalness = 0.0;
  }
  if (mat.color) {
    const luma = mat.color.r * 0.299 + mat.color.g * 0.587 + mat.color.b * 0.114;
    if (luma < 0.35) {
      mat.color.lerp(new THREE.Color("#d9ead3"), 0.55);
    }
  }
  mat.emissive = new THREE.Color("#182c0e");
  mat.emissiveIntensity = 0.28;
  mat.needsUpdate = true;
  return mat;
}

function _extractNormalizedSubmeshes(root, cfg) {
  root.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(root);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const height = Math.max(0.001, rawSize.y);
  const scale = cfg.targetHeight / height;

  // Center X/Z around 0 and sink min.y to -0.08 so trunks sit firmly in sloped crust
  const centerX = (rawBox.min.x + rawBox.max.x) * 0.5;
  const centerZ = (rawBox.min.z + rawBox.max.z) * 0.5;
  const minY = rawBox.min.y;

  const normMatrix = new THREE.Matrix4()
    .makeTranslation(0, -0.08, 0)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
    .multiply(new THREE.Matrix4().makeTranslation(-centerX, -minY, -centerZ));

  const parts = [];
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const geom = obj.geometry.clone();
    const baked = normMatrix.clone().multiply(obj.matrixWorld);
    geom.applyMatrix4(baked);
    geom.computeVertexNormals();

    const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const mat = _normalizeFloraMaterial(rawMat);
    parts.push({ geometry: geom, material: mat });
  });
  return parts;
}

export function loadAndPopulatePrehistoricFlora(
  floraGroup,
  treeSpots,
  terrainRadiusAt,
  placeholderMeshes = []
) {
  if (typeof Image === "undefined" || typeof fetch === "undefined") {
    return { dispose() {} };
  }

  let disposed = false;
  const createdResources = [];
  const createdInstanced = [];
  let placeholdersHidden = false;

  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath("/vendor/draco/");
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);

  const buckets = {
    araucaria: [],
    cycad: [],
    tree_fern: [],
    ancient_conifer: [],
  };
  for (const spot of treeSpots) {
    const sp = _pickFloraSpecies(spot);
    buckets[sp].push(spot);
  }

  const dummy = new THREE.Object3D();
  const qAlign = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const qTilt = new THREE.Quaternion();

  for (const [species, cfg] of Object.entries(FLORA_SPECIES_CONFIG)) {
    const spots = buckets[species];
    if (!spots || spots.length === 0) continue;

    loader.load(
      cfg.url,
      (gltf) => {
        if (disposed) return;
        const parts = _extractNormalizedSubmeshes(gltf.scene, cfg);
        if (parts.length === 0) return;

        if (!placeholdersHidden) {
          placeholdersHidden = true;
          for (const pm of placeholderMeshes) {
            if (pm) {
              pm.visible = false;
              floraGroup.remove(pm);
            }
          }
        }

        for (const { geometry, material } of parts) {
          const im = new THREE.InstancedMesh(geometry, material, spots.length);
          im.name = `flora-${species}`;
          im.count = spots.length;

          for (let i = 0; i < spots.length; i++) {
            const { dir, seed } = spots[i];
            const groundR = terrainRadiusAt(dir);
            const sc = 0.78 + ((seed * 0.6180339887) % 1.0) * 0.57;
            const yaw = ((seed * 2.39996323) % (Math.PI * 2));
            const tiltX = (((seed * 0.381966) % 1.0) - 0.5) * 0.20; // ±6°
            const tiltZ = (((seed * 0.754877) % 1.0) - 0.5) * 0.20;

            qAlign.setFromUnitVectors(UP_Y, dir);
            qYaw.setFromAxisAngle(UP_Y, yaw);
            qTilt.setFromEuler(new THREE.Euler(tiltX, 0, tiltZ));
            dummy.quaternion.copy(qAlign).multiply(qYaw).multiply(qTilt);
            dummy.position.copy(dir).multiplyScalar(groundR);
            dummy.scale.setScalar(sc);
            dummy.updateMatrix();
            im.setMatrixAt(i, dummy.matrix);
          }
          im.instanceMatrix.needsUpdate = true;
          floraGroup.add(im);
          createdInstanced.push(im);
          createdResources.push(geometry, material);
        }
      },
      undefined,
      (err) => {
        console.warn(`Flora GLB load failed (${species}):`, err);
      }
    );
  }

  return {
    dispose() {
      disposed = true;
      draco.dispose();
      for (const im of createdInstanced) {
        floraGroup.remove(im);
        im.dispose();
      }
      for (const res of createdResources) {
        if (res && typeof res.dispose === "function") res.dispose();
      }
    },
  };
}
