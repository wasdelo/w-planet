import * as THREE from "three";
import { createAtmosphereMaterial, createOceanMaterial } from "./shaders/elden_materials.js";

export const PLANET_RADIUS = 28.0;
export const TERRAIN_AMP = 2.2;

export function sampleTerrainHeight(unitDir) {
  const x = unitDir.x;
  const y = unitDir.y;
  const z = unitDir.z;
  // Deterministic continuous multi-octave spherical harmonic noise
  const n1 = Math.sin(x * 2.3 + y * 1.7) * Math.cos(z * 2.1 - x * 0.9);
  const n2 = Math.sin(y * 4.1 - z * 3.2) * Math.cos(x * 3.7 + y * 1.4) * 0.45;
  const n3 = Math.sin(z * 6.8 + x * 5.2 - y * 4.4) * 0.18;
  return THREE.MathUtils.clamp((n1 + n2 + n3) * 0.72, -1.0, 1.0);
}

export function classifyBiome(unitDir) {
  const h = sampleTerrainHeight(unitDir);
  if (h >= 0.14) return "land";
  if (h >= -0.04) return "coast";
  return "ocean";
}

export function sampleTerrainGradient(unitDir, eps = 0.025) {
  const h0 = sampleTerrainHeight(unitDir);
  const up = Math.abs(unitDir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const t1 = new THREE.Vector3().crossVectors(up, unitDir).normalize();
  const t2 = new THREE.Vector3().crossVectors(unitDir, t1).normalize();

  const p1 = unitDir.clone().addScaledVector(t1, eps).normalize();
  const p2 = unitDir.clone().addScaledVector(t2, eps).normalize();
  const dh1 = (sampleTerrainHeight(p1) - h0) / eps;
  const dh2 = (sampleTerrainHeight(p2) - h0) / eps;
  return new THREE.Vector3().addScaledVector(t1, dh1).addScaledVector(t2, dh2);
}

export function createPrimordialPlanet(planktonList = []) {
  const group = new THREE.Group();
  group.name = "primordial-planet-group";

  // 1. Dark basaltic continents & seabed terrain sphere
  const terrainGeo = new THREE.IcosahedronGeometry(PLANET_RADIUS, 5);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const v = new THREE.Vector3();
  const cSeabed = new THREE.Color("#03060f");
  const cCoast = new THREE.Color("#102534");
  const cLandLow = new THREE.Color("#0b111e");
  const cLandHigh = new THREE.Color("#1a243b");
  const cBioVein = new THREE.Color("#1f5c63");
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).normalize();
    const h = sampleTerrainHeight(v);
    const radius = PLANET_RADIUS + h * TERRAIN_AMP;
    posAttr.setXYZ(i, v.x * radius, v.y * radius, v.z * radius);

    if (h < -0.03) {
      const t = THREE.MathUtils.clamp((h + 1.0) / 0.97, 0, 1);
      tmpColor.lerpColors(cSeabed, cCoast, t * 0.55);
    } else if (h < 0.12) {
      const t = (h + 0.03) / 0.15;
      tmpColor.lerpColors(cCoast, cBioVein, 0.35 + 0.25 * Math.sin(v.x * 18 + v.z * 14));
      tmpColor.lerp(cLandLow, t * 0.65);
    } else {
      const t = THREE.MathUtils.clamp((h - 0.12) / 0.75, 0, 1);
      tmpColor.lerpColors(cLandLow, cLandHigh, t);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.08,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  group.add(terrainMesh);

  // 2. Semi-transparent night ocean sphere
  const oceanGeo = new THREE.SphereGeometry(PLANET_RADIUS, 64, 48);
  const oceanMat = createOceanMaterial();
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  group.add(oceanMesh);

  // 3. Twilight atmospheric rim
  const atmoGeo = new THREE.SphereGeometry(PLANET_RADIUS + 4.4, 48, 36);
  const atmoMat = createAtmosphereMaterial();
  const atmosphereMesh = new THREE.Mesh(atmoGeo, atmoMat);
  group.add(atmosphereMesh);

  // 4. Deep starfield backdrop
  const starCount = 900;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const u = ((i * 0.6180339887) % 1.0) * 2 - 1;
    const phi = i * 2.39996323;
    const rad = 115 + (i % 40) * 1.8;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    starPos[i * 3] = rad * s * Math.cos(phi);
    starPos[i * 3 + 1] = rad * u;
    starPos[i * 3 + 2] = rad * s * Math.sin(phi);
  }
  const starFieldGeo = new THREE.BufferGeometry();
  starFieldGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  const starFieldMat = new THREE.PointsMaterial({ color: "#7c8eb8", size: 0.35, transparent: true, opacity: 0.55 });
  const starField = new THREE.Points(starFieldGeo, starFieldMat);
  group.add(starField);

  // 5. InstancedMesh for isolated/pair concepts (cosmic fireflies / plankton)
  const planktonGeo = new THREE.SphereGeometry(0.11, 8, 8);
  const planktonMat = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: 0.85,
  });
  let planktonMesh = null;
  let planktonData = [];

  function rebuildPlankton(list) {
    if (planktonMesh) {
      group.remove(planktonMesh);
      planktonMesh.dispose();
      planktonMesh = null;
    }
    planktonData = list || [];
    const count = Math.max(0, planktonData.length);
    planktonMesh = new THREE.InstancedMesh(planktonGeo, planktonMat, Math.max(1, count));
    planktonMesh.count = count;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const y = 1 - ((i + 0.5) / Math.max(1, count)) * 2;
      const rProj = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = i * 2.39996323 + 0.7;
      const dir = new THREE.Vector3(Math.cos(theta) * rProj, y, Math.sin(theta) * rProj).normalize();
      const h = sampleTerrainHeight(dir);
      const baseR = h > 0 ? PLANET_RADIUS + h * TERRAIN_AMP + 0.9 : PLANET_RADIUS + 0.45;
      dummy.position.copy(dir).multiplyScalar(baseR);
      dummy.scale.setScalar(1.0);
      dummy.updateMatrix();
      planktonMesh.setMatrixAt(i, dummy.matrix);
      col.set(planktonData[i]?.hex || "#93c5fd");
      planktonMesh.setColorAt(i, col);
      planktonData[i]._dir = dir;
      planktonData[i]._baseR = baseR;
    }
    planktonMesh.instanceMatrix.needsUpdate = true;
    if (planktonMesh.instanceColor) planktonMesh.instanceColor.needsUpdate = true;
    group.add(planktonMesh);
    return planktonMesh;
  }

  rebuildPlankton(planktonList);

  return {
    group,
    terrainMesh,
    oceanMesh,
    atmosphereMesh,
    get planktonMesh() {
      return planktonMesh;
    },
    rebuildPlankton,
    update(time) {
      if (oceanMat.uniforms?.uTime) oceanMat.uniforms.uTime.value = time;
      if (planktonMesh && planktonData.length > 0) {
        const dummy = new THREE.Object3D();
        for (let i = 0; i < planktonData.length; i++) {
          const item = planktonData[i];
          const bob = Math.sin(time * 1.7 + i * 1.3) * 0.25;
          dummy.position.copy(item._dir).multiplyScalar(item._baseR + bob);
          dummy.scale.setScalar(0.85 + 0.25 * Math.sin(time * 2.4 + i));
          dummy.updateMatrix();
          planktonMesh.setMatrixAt(i, dummy.matrix);
        }
        planktonMesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      terrainGeo.dispose();
      terrainMat.dispose();
      oceanGeo.dispose();
      oceanMat.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
      starFieldGeo.dispose();
      starFieldMat.dispose();
      planktonGeo.dispose();
      planktonMat.dispose();
      if (planktonMesh) planktonMesh.dispose();
    },
  };
}
