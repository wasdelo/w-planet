import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const UP_Y = new THREE.Vector3(0, 1, 0);

function _hashU(n) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
}

export function generateRandomCloudSpots(count = 12, planetRadius = 28.0) {
  const spots = [];
  const minDot = 0.80; // ~37 deg separation so larger/clustered clouds don't clump
  let attempt = 0;

  while (spots.length < count && attempt < 400) {
    attempt++;
    const z = _hashU(attempt * 5 + 11) * 2.0 - 1.0;
    const phi = _hashU(attempt * 5 + 23) * Math.PI * 2.0;
    const rp = Math.sqrt(Math.max(0, 1.0 - z * z));
    const dir = new THREE.Vector3(Math.cos(phi) * rp, z, Math.sin(phi) * rp).normalize();

    let tooClose = false;
    for (const s of spots) {
      if (dir.dot(s.dir) > minDot) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const idx = spots.length;
    const mod = idx % 3;
    const formationType = mod === 0 ? "small" : mod === 1 ? "large" : "cluster";

    let scale = 1.0;
    let scaleVec = [1.0, 1.0, 1.0];
    let subClouds = [];

    if (formationType === "small") {
      scale = 0.48 + _hashU(attempt * 5 + 53) * 0.20;
      scaleVec = [
        scale * (0.90 + _hashU(attempt * 5 + 59) * 0.28),
        scale * (0.78 + _hashU(attempt * 5 + 61) * 0.24),
        scale * (0.88 + _hashU(attempt * 5 + 67) * 0.27),
      ];
    } else if (formationType === "large") {
      scale = 1.28 + _hashU(attempt * 5 + 53) * 0.34;
      scaleVec = [
        scale * (0.95 + _hashU(attempt * 5 + 59) * 0.30),
        scale * (0.62 + _hashU(attempt * 5 + 61) * 0.16),
        scale * (0.90 + _hashU(attempt * 5 + 67) * 0.28),
      ];
    } else {
      scale = 1.15 + _hashU(attempt * 5 + 53) * 0.20;
      const s0 = 0.62 + _hashU(attempt * 7 + 71) * 0.14;
      const s1 = 0.48 + _hashU(attempt * 7 + 73) * 0.16;
      const s2 = 0.45 + _hashU(attempt * 7 + 79) * 0.15;
      subClouds = [
        {
          offset: [0, 0, 0],
          scaleVec: [s0 * 1.08, s0 * 0.92, s0 * 1.02],
          yaw: _hashU(attempt * 7 + 83) * Math.PI * 2.0,
          variantOffset: 0,
        },
        {
          offset: [1.28 + _hashU(attempt * 7 + 89) * 0.56, -0.12 + _hashU(attempt * 7 + 97) * 0.32, -0.64 + _hashU(attempt * 7 + 101) * 1.28],
          scaleVec: [s1 * 1.12, s1 * 0.86, s1 * 0.96],
          yaw: _hashU(attempt * 7 + 103) * Math.PI * 2.0,
          variantOffset: 3,
        },
        {
          offset: [-1.20 - _hashU(attempt * 7 + 107) * 0.56, -0.08 + _hashU(attempt * 7 + 109) * 0.28, -0.64 + _hashU(attempt * 7 + 113) * 1.28],
          scaleVec: [s2 * 0.96, s2 * 0.90, s2 * 1.14],
          yaw: _hashU(attempt * 7 + 127) * Math.PI * 2.0,
          variantOffset: 7,
        },
      ];
      if (Math.floor(idx / 3) % 2 === 0) {
        const s3 = 0.38 + _hashU(attempt * 7 + 131) * 0.14;
        subClouds.push({
          offset: [-0.40 + _hashU(attempt * 7 + 137) * 0.96, 0.12 + _hashU(attempt * 7 + 139) * 0.18, 1.04 + _hashU(attempt * 7 + 149) * 0.48],
          scaleVec: [s3 * 1.05, s3 * 0.88, s3 * 1.08],
          yaw: _hashU(attempt * 7 + 151) * Math.PI * 2.0,
          variantOffset: 11,
        });
      }
    }

    const minAlt = formationType === "large" ? 7.9 : formationType === "cluster" ? 7.2 : 7.1;
    const maxAlt = formationType === "large" ? 8.9 : formationType === "cluster" ? 9.5 : 9.7;
    const altRoll = _hashU(attempt * 5 + 43);
    const altJitter = _hashU(attempt * 5 + 47);
    let t = 0;
    if (altRoll < 0.35) {
      t = altJitter * 0.28;
    } else if (altRoll < 0.70) {
      t = 0.35 + altJitter * 0.30;
    } else {
      t = 0.70 + altJitter * 0.30;
    }
    const altitude = minAlt + t * (maxAlt - minAlt);

    spots.push({
      dir,
      radius: planetRadius + altitude,
      yaw: _hashU(attempt * 5 + 41) * Math.PI * 2.0,
      scale,
      scaleVec,
      formationType,
      subClouds,
      variantSeed: attempt,
    });
  }
  return spots;
}

function _extractNormalizedCloudVariants(root, targetSpan = 4.8) {
  root.updateMatrixWorld(true);
  const variants = [];

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const geom = obj.geometry.clone();
    geom.applyMatrix4(obj.matrixWorld);
    geom.computeBoundingBox();
    const box = geom.boundingBox;
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);

    const maxHoriz = Math.max(0.001, size.x, size.z);
    const s = targetSpan / maxHoriz;
    geom.translate(-center.x, -center.y, -center.z);
    geom.scale(s, s, s);
    geom.computeVertexNormals();

    const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const mat = new THREE.MeshStandardMaterial({
      color: srcMat?.color ? srcMat.color.clone().lerp(new THREE.Color("#ffffff"), 0.7) : new THREE.Color("#f8fafc"),
      map: srcMat?.map || null,
      roughness: 0.92,
      metalness: 0.0,
      transparent: true,
      opacity: 0.72,
    });
    variants.push({ geometry: geom, material: mat });
  });

  return variants;
}

export function loadAndPopulate3DClouds(cloudGroup, cloudSpots, placeholderMesh = null, onCloudMaterialsReady = null) {
  if (typeof Image === "undefined" || typeof fetch === "undefined") {
    return { dispose() {} };
  }

  let disposed = false;
  const createdMeshes = [];
  const createdResources = [];

  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath("/vendor/draco/");
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);

  const qAlign = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();

  loader.load(
    "/assets/models/clouds/clouds_pack.glb",
    (gltf) => {
      if (disposed) return;
      const variants = _extractNormalizedCloudVariants(gltf.scene, 4.8);
      if (variants.length === 0) return;

      if (placeholderMesh) {
        placeholderMesh.visible = false;
        cloudGroup.remove(placeholderMesh);
      }

      for (const v of variants) {
        createdResources.push(v.geometry, v.material);
      }

      const spotMaterials = [];

      for (let i = 0; i < cloudSpots.length; i++) {
        const spot = cloudSpots[i];
        const perSpotMats = [];
        qAlign.setFromUnitVectors(UP_Y, spot.dir);
        qYaw.setFromAxisAngle(UP_Y, spot.yaw);

        if (spot.formationType === "cluster" && spot.subClouds?.length > 0) {
          const clusterGroup = new THREE.Group();
          clusterGroup.name = `cloud-3d-cluster-${i}`;
          clusterGroup.quaternion.copy(qAlign).multiply(qYaw);
          clusterGroup.position.copy(spot.dir).multiplyScalar(spot.radius);

          for (const sub of spot.subClouds) {
            const subVar = variants[(spot.variantSeed + sub.variantOffset) % variants.length];
            const subMat = subVar.material.clone();
            createdResources.push(subMat);
            perSpotMats.push(subMat);
            const subMesh = new THREE.Mesh(subVar.geometry, subMat);
            subMesh.position.set(...sub.offset);
            subMesh.rotation.y = sub.yaw;
            subMesh.scale.set(...sub.scaleVec);
            clusterGroup.add(subMesh);
          }

          cloudGroup.add(clusterGroup);
          createdMeshes.push(clusterGroup);
        } else {
          const variant = variants[spot.variantSeed % variants.length];
          const spotMat = variant.material.clone();
          createdResources.push(spotMat);
          perSpotMats.push(spotMat);
          const mesh = new THREE.Mesh(variant.geometry, spotMat);
          mesh.name = `cloud-3d-${i}`;
          mesh.quaternion.copy(qAlign).multiply(qYaw);
          mesh.position.copy(spot.dir).multiplyScalar(spot.radius);
          if (spot.scaleVec) {
            mesh.scale.set(...spot.scaleVec);
          } else {
            mesh.scale.setScalar(spot.scale);
          }
          cloudGroup.add(mesh);
          createdMeshes.push(mesh);
        }

        spotMaterials.push(perSpotMats);
      }

      if (typeof onCloudMaterialsReady === "function") {
        onCloudMaterialsReady(spotMaterials);
      }
    },
    undefined,
    (err) => {
      console.warn("Failed to load 3D clouds_pack.glb:", err);
    }
  );

  return {
    dispose() {
      disposed = true;
      draco.dispose();
      for (const m of createdMeshes) {
        cloudGroup.remove(m);
      }
      for (const res of createdResources) {
        if (res && typeof res.dispose === "function") res.dispose();
      }
    },
  };
}
