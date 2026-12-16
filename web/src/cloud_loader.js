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
  const minDot = 0.82; // ~35 deg separation so random clouds don't clump on top of each other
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

    spots.push({
      dir,
      radius: planetRadius + 3.45 + _hashU(attempt * 5 + 37) * 0.90,
      yaw: _hashU(attempt * 5 + 41) * Math.PI * 2.0,
      scale: 0.78 + _hashU(attempt * 5 + 53) * 0.57,
      variantSeed: attempt,
    });
  }
  return spots;
}

function _extractNormalizedCloudVariants(root, targetSpan = 6.0) {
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
      opacity: 0.92,
    });
    variants.push({ geometry: geom, material: mat });
  });

  return variants;
}

export function loadAndPopulate3DClouds(cloudGroup, cloudSpots, placeholderMesh = null) {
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
      const variants = _extractNormalizedCloudVariants(gltf.scene, 6.0);
      if (variants.length === 0) return;

      if (placeholderMesh) {
        placeholderMesh.visible = false;
        cloudGroup.remove(placeholderMesh);
      }

      for (const v of variants) {
        createdResources.push(v.geometry, v.material);
      }

      for (let i = 0; i < cloudSpots.length; i++) {
        const spot = cloudSpots[i];
        const variant = variants[spot.variantSeed % variants.length];
        const mesh = new THREE.Mesh(variant.geometry, variant.material);
        mesh.name = `cloud-3d-${i}`;
        qAlign.setFromUnitVectors(UP_Y, spot.dir);
        qYaw.setFromAxisAngle(UP_Y, spot.yaw);
        mesh.quaternion.copy(qAlign).multiply(qYaw);
        mesh.position.copy(spot.dir).multiplyScalar(spot.radius);
        mesh.scale.setScalar(spot.scale);
        cloudGroup.add(mesh);
        createdMeshes.push(mesh);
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
