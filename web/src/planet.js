import * as THREE from "three";
import { loadAndPopulatePrehistoricFlora } from "./flora_loader.js";
import {
  createAtmosphereMaterial,
  createGalacticNebulaMaterial,
  createGalacticStarMaterial,
  createOceanMaterial,
  createSporeCloudMaterial,
} from "./shaders/elden_materials.js";

export const PLANET_RADIUS = 28.0;
export const TERRAIN_AMP = 3.2;

const UP_Y = new THREE.Vector3(0, 1, 0);
export const VOLCANO_SITES = [
  new THREE.Vector3(0.46, 0.72, 0.52).normalize(),
  new THREE.Vector3(-0.62, 0.48, 0.62).normalize(),
  new THREE.Vector3(0.28, -0.58, -0.76).normalize(),
];

const VOLCANO_BASES = VOLCANO_SITES.map((site) => {
  const ref = Math.abs(site.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(ref, site).normalize();
  const v = new THREE.Vector3().crossVectors(site, u).normalize();
  return { site, u, v };
});

export function sampleTerrainHeight(unitDir) {
  const x = unitDir.x;
  const y = unitDir.y;
  const z = unitDir.z;
  // Domain warp so continents and bays are organic and winding (no boxy sin/cos pools)
  const wx = x + 0.24 * Math.sin(y * 3.1 + z * 2.7);
  const wy = y + 0.24 * Math.sin(z * 2.9 - x * 2.5);
  const wz = z + 0.24 * Math.sin(x * 3.3 + y * 2.4);

  const n1 = Math.sin(wx * 2.2 + wy * 1.6) * Math.cos(wz * 2.0 - wx * 1.1);
  const n2 = Math.sin(wy * 4.3 - wz * 3.5) * Math.cos(wx * 3.9 + wy * 1.7) * 0.48;
  const n3 = Math.sin(wz * 7.4 + wx * 5.8 - wy * 4.9) * 0.20;
  // Crisp ridged multifractal detail for real 3D continental ridges
  const ridge = (1.0 - Math.abs(Math.sin(wx * 5.2 - wy * 4.6 + wz * 3.9))) * 0.16 - 0.08;
  let h = (n1 + n2 + n3) * 0.65 + ridge;

  // Sculpted sandy coastal taper (thin beach lip) + steeper continental bank
  if (h > -0.06 && h < 0.07) {
    h = -0.06 + (h + 0.06) * 0.62;
  } else if (h >= 0.07) {
    h = 0.0206 + (h - 0.07) * 1.18;
  }

  // Prominent 3D volcanic cones with smooth land-skirt blend, radial erosion ridges & caldera crater
  if (h > 0.02) {
    const landGate = THREE.MathUtils.smoothstep(h, 0.02, 0.22);
    for (const vb of VOLCANO_BASES) {
      const dot = x * vb.site.x + y * vb.site.y + z * vb.site.z;
      if (dot > 0.945) {
        const cone = (dot - 0.945) / 0.055;
        const skirt = THREE.MathUtils.smoothstep(cone, 0.0, 0.25);
        const du = x * vb.u.x + y * vb.u.y + z * vb.u.z;
        const dv = x * vb.v.x + y * vb.v.y + z * vb.v.z;
        const az = Math.atan2(dv, du);
        const radialRidge = Math.sin(az * 12.0) * 0.032 * cone * (1.0 - cone);
        const rim = Math.pow(cone, 1.35) * 0.62;
        const crater = cone > 0.78 ? -Math.pow((cone - 0.78) / 0.22, 1.6) * 0.24 : 0;
        h += (rim + radialRidge + crater) * skirt * landGate;
      }
    }
  }
  return THREE.MathUtils.clamp(h, -1.0, 1.0);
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

function _loadOfflineTexture(url, isColor = true) {
  if (typeof Image === "undefined") return null;
  const loader = new THREE.TextureLoader();
  const tex = loader.load(url);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  return tex;
}

function _buildMiniatureFloraGroup() {
  const floraGroup = new THREE.Group();
  floraGroup.name = "spore-miniature-flora";

  const trunkGeo = new THREE.CylinderGeometry(0.035, 0.085, 0.44, 6);
  const canopyGeo = new THREE.IcosahedronGeometry(0.24, 1);
  const crownGeo = new THREE.IcosahedronGeometry(0.17, 1);
  const rockGeo = new THREE.DodecahedronGeometry(0.19, 0);

  const trunkMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02 });
  const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0.03 });
  const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.90, metalness: 0.04 });

  const treeSpots = [];
  const rockSpots = [];
  const totalCandidates = 1100;
  for (let i = 0; i < totalCandidates; i++) {
    const y = 1 - ((i + 0.5) / totalCandidates) * 2;
    const rProj = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * 2.39996323 + 0.35;
    const dir = new THREE.Vector3(Math.cos(phi) * rProj, y, Math.sin(phi) * rProj).normalize();
    const h = sampleTerrainHeight(dir);
    if (h > 0.14 && h < 0.54) {
      const slope = sampleTerrainGradient(dir, 0.024).length();
      if (slope < 0.65) {
        if (i % 6 === 0 && rockSpots.length < 44) {
          rockSpots.push({ dir, h, seed: i });
        } else if (treeSpots.length < 196) {
          treeSpots.push({ dir, h, seed: i });
        }
        if (treeSpots.length >= 196 && rockSpots.length >= 44) break;
      }
    }
  }

  const tCount = Math.max(1, treeSpots.length);
  const rCount = Math.max(1, rockSpots.length);
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, tCount);
  const canopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, tCount);
  const crownMesh = new THREE.InstancedMesh(crownGeo, canopyMat, tCount);
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rCount);
  trunkMesh.count = treeSpots.length;
  canopyMesh.count = treeSpots.length;
  crownMesh.count = treeSpots.length;
  rockMesh.count = rockSpots.length;

  const dummy = new THREE.Object3D();
  const qAlign = new THREE.Quaternion();
  const qTilt = new THREE.Quaternion();
  const cGreenA = new THREE.Color("#2c5316");
  const cGreenB = new THREE.Color("#3d6e1c");
  const cGreenC = new THREE.Color("#558822");
  const cBark = new THREE.Color("#4d3926");
  const cRock = new THREE.Color("#736b5c");
  const tmpCol = new THREE.Color();

  for (let i = 0; i < treeSpots.length; i++) {
    const { dir, h, seed } = treeSpots[i];
    const groundR = PLANET_RADIUS + h * TERRAIN_AMP;
    const sc = 0.72 + ((seed * 0.6180339) % 1.0) * 0.68;
    qAlign.setFromUnitVectors(UP_Y, dir);
    qTilt.setFromAxisAngle(UP_Y, (seed * 1.73) % (Math.PI * 2));

    // Slender dark-bark trunk
    dummy.quaternion.copy(qAlign).multiply(qTilt);
    dummy.position.copy(dir).multiplyScalar(groundR + 0.19 * sc);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(i, dummy.matrix);
    trunkMesh.setColorAt(i, cBark);

    // Lower organic foliage tuft
    dummy.position.copy(dir).multiplyScalar(groundR + 0.44 * sc);
    dummy.scale.set(sc * 1.05, sc * 0.88, sc * 1.05);
    dummy.updateMatrix();
    canopyMesh.setMatrixAt(i, dummy.matrix);
    tmpCol.lerpColors(cGreenA, cGreenB, (seed * 0.381966) % 1.0);
    canopyMesh.setColorAt(i, tmpCol);

    // Upper offset crown tuft
    dummy.position.copy(dir).multiplyScalar(groundR + 0.60 * sc);
    dummy.scale.set(sc * 0.92, sc * 0.98, sc * 0.92);
    dummy.updateMatrix();
    crownMesh.setMatrixAt(i, dummy.matrix);
    tmpCol.lerpColors(cGreenB, cGreenC, (seed * 0.754877) % 1.0);
    crownMesh.setColorAt(i, tmpCol);
  }

  for (let i = 0; i < rockSpots.length; i++) {
    const { dir, h, seed } = rockSpots[i];
    const groundR = PLANET_RADIUS + h * TERRAIN_AMP;
    const sc = 0.75 + ((seed * 0.6180339) % 1.0) * 0.85;
    qAlign.setFromUnitVectors(UP_Y, dir);
    qTilt.setFromAxisAngle(UP_Y, (seed * 2.17) % (Math.PI * 2));
    dummy.quaternion.copy(qAlign).multiply(qTilt);
    dummy.position.copy(dir).multiplyScalar(groundR + 0.11 * sc);
    dummy.scale.set(sc * 1.35, sc * 0.72, sc * 1.15);
    dummy.updateMatrix();
    rockMesh.setMatrixAt(i, dummy.matrix);
    rockMesh.setColorAt(i, cRock);
  }

  for (const m of [trunkMesh, canopyMesh, crownMesh, rockMesh]) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    floraGroup.add(m);
  }

  return {
    floraGroup,
    treeSpots,
    placeholderTreeMeshes: [trunkMesh, canopyMesh, crownMesh],
    dispose() {
      trunkGeo.dispose();
      canopyGeo.dispose();
      crownGeo.dispose();
      rockGeo.dispose();
      trunkMat.dispose();
      canopyMat.dispose();
      rockMat.dispose();
      trunkMesh.dispose();
      canopyMesh.dispose();
      crownMesh.dispose();
      rockMesh.dispose();
    },
  };
}

function _buildSporeCloudsGroup(cloudTex = null) {
  const cloudGroup = new THREE.Group();
  cloudGroup.name = "spore-orbital-clouds";

  const puffGeo = new THREE.PlaneGeometry(1, 1);
  const cloudMat = createSporeCloudMaterial(cloudTex);
  const clusterCount = 24;
  const puffsPerCluster = 6;
  const totalPuffs = clusterCount * puffsPerCluster;

  const cloudMesh = new THREE.InstancedMesh(puffGeo, cloudMat, totalPuffs);
  cloudMesh.count = totalPuffs;

  const dummy = new THREE.Object3D();
  const t1 = new THREE.Vector3();
  const t2 = new THREE.Vector3();

  let ptr = 0;
  for (let c = 0; c < clusterCount; c++) {
    const y = 1 - ((c + 0.5) / clusterCount) * 2;
    const rProj = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = c * 2.39996323 + 0.9;
    const dir = new THREE.Vector3(Math.cos(phi) * rProj, y, Math.sin(phi) * rProj).normalize();
    const ref = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    t1.crossVectors(ref, dir).normalize();
    t2.crossVectors(dir, t1).normalize();
    const altBase = PLANET_RADIUS + 3.45 + ((c * 0.6180339) % 1.0) * 0.85;

    for (let p = 0; p < puffsPerCluster; p++) {
      const ang = (p / puffsPerCluster) * Math.PI * 2 + c * 0.7;
      const spread = p === 0 ? 0.0 : 1.05 + ((p * 0.37) % 1.0) * 1.45;
      const puffDir = dir
        .clone()
        .addScaledVector(t1, (Math.cos(ang) * spread) / altBase)
        .addScaledVector(t2, (Math.sin(ang) * spread * 0.72) / altBase)
        .normalize();
      const puffR = altBase + (p === 0 ? 0.14 : -0.08 + (p % 2) * 0.14);

      dummy.quaternion.identity();
      dummy.position.copy(puffDir).multiplyScalar(puffR);

      const width = p === 0 ? 5.2 : 3.2 + ((p * 0.43 + c * 0.19) % 1.0) * 2.4;
      const height = p === 0 ? 3.5 : 2.2 + ((p * 0.31) % 1.0) * 1.5;
      dummy.scale.set(width, height, 1.0);
      dummy.updateMatrix();
      cloudMesh.setMatrixAt(ptr++, dummy.matrix);
    }
  }
  cloudMesh.instanceMatrix.needsUpdate = true;
  cloudGroup.add(cloudMesh);

  return {
    cloudGroup,
    cloudMat,
    dispose() {
      puffGeo.dispose();
      cloudMat.dispose();
      cloudMesh.dispose();
    },
  };
}

function _buildGalacticBackdropGroup(galaxyTex = null) {
  const galaxyGroup = new THREE.Group();
  galaxyGroup.name = "spore-galactic-space";

  // 1. Diagonal Milky Way warm dust nebula sphere (NO planetary rings)
  const nebulaGeo = new THREE.SphereGeometry(195, 48, 32);
  const nebulaMat = createGalacticNebulaMaterial(galaxyTex);
  const nebulaMesh = new THREE.Mesh(nebulaGeo, nebulaMat);
  nebulaMesh.name = "galactic-nebula-dome";
  galaxyGroup.add(nebulaMesh);

  // 2. Diagonal clumped Milky Way star band + sparse background void stars
  const galNormal = new THREE.Vector3(-0.52, 0.78, 0.34).normalize();
  const galU = new THREE.Vector3(0, 1, 0).cross(galNormal).normalize();
  const galV = new THREE.Vector3().crossVectors(galNormal, galU).normalize();

  const starCount = 3000;
  const starPos = new Float32Array(starCount * 3);
  const starSizes = new Float32Array(starCount);
  const starColors = new Float32Array(starCount * 3);

  const palGold = new THREE.Color("#ffd996");
  const palCream = new THREE.Color("#fff1d6");
  const palRose = new THREE.Color("#f3b6a4");
  const palBlue = new THREE.Color("#cbd5ff");
  const tmpCol = new THREE.Color();
  const p = new THREE.Vector3();

  const starHash = (n) => {
    let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
  };

  for (let i = 0; i < starCount; i++) {
    const u1 = starHash(i * 3 + 1);
    const u2 = starHash(i * 3 + 2);
    const u3 = starHash(i * 3 + 3);
    const rad = 138 + u3 * 48;

    if (i < starCount * 0.76) {
      // Concentrated diagonal Milky Way star clusters
      const theta = u1 * Math.PI * 2 + Math.sin(u2 * 12.0) * 0.22;
      const lat = (u2 + u3 - 1.0) * 0.24; // peaked around galactic plane
      const cosLat = Math.cos(lat);
      p.copy(galU)
        .multiplyScalar(Math.cos(theta) * cosLat)
        .addScaledVector(galV, Math.sin(theta) * cosLat)
        .addScaledVector(galNormal, Math.sin(lat))
        .normalize()
        .multiplyScalar(rad);
      starSizes[i] = 1.6 + Math.pow(u2, 2.0) * 3.8;
      if (i % 4 === 0) tmpCol.copy(palGold);
      else if (i % 4 === 1) tmpCol.copy(palCream);
      else if (i % 4 === 2) tmpCol.copy(palRose);
      else tmpCol.copy(palBlue).lerp(palCream, 0.4);
    } else {
      // Sparse deep void stars
      const z = u1 * 2 - 1;
      const phi = i * 2.39996323;
      const rProj = Math.sqrt(Math.max(0, 1 - z * z));
      p.set(Math.cos(phi) * rProj, z, Math.sin(phi) * rProj).multiplyScalar(rad + 10);
      starSizes[i] = 0.95 + u2 * 1.45;
      tmpCol.copy(palCream).lerp(palBlue, u3 * 0.6);
    }

    starPos[i * 3] = p.x;
    starPos[i * 3 + 1] = p.y;
    starPos[i * 3 + 2] = p.z;
    starColors[i * 3] = tmpCol.r;
    starColors[i * 3 + 1] = tmpCol.g;
    starColors[i * 3 + 2] = tmpCol.b;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute("aSize", new THREE.BufferAttribute(starSizes, 1));
  starGeo.setAttribute("aColor", new THREE.BufferAttribute(starColors, 3));
  const starMat = createGalacticStarMaterial();
  const starPoints = new THREE.Points(starGeo, starMat);
  starPoints.name = "galactic-star-clusters";
  galaxyGroup.add(starPoints);

  return {
    galaxyGroup,
    nebulaMat,
    dispose() {
      nebulaGeo.dispose();
      nebulaMat.dispose();
      starGeo.dispose();
      starMat.dispose();
    },
  };
}

export function createPrimordialPlanet(planktonList = []) {
  const group = new THREE.Group();
  group.name = "primordial-planet-group";

  const albedoTex = _loadOfflineTexture("/assets/textures/spore_albedo.png", true);
  const normalTex = _loadOfflineTexture("/assets/textures/spore_normal.png", false);
  const roughTex = _loadOfflineTexture("/assets/textures/spore_roughness.png", false);
  const cloudTex = _loadOfflineTexture("/assets/textures/spore_cloud_puff.png", true);
  const galaxyTex = _loadOfflineTexture("/assets/textures/spore_galaxy.png", true);

  // 1. Vibrant Spore-style continents, sandy beaches, grasslands, ochre plateaus & 3D volcanoes
  const wSeg = 192;
  const hSeg = 128;
  const terrainGeo = new THREE.SphereGeometry(PLANET_RADIUS, wSeg, hSeg);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const v = new THREE.Vector3();

  const cSeabedDeep = new THREE.Color("#0f3d7a");
  const cCoastShelf = new THREE.Color("#2fa4c7");
  const cSandLight = new THREE.Color("#e8d28e");
  const cSandGold = new THREE.Color("#d8b86a");
  const cGrassBright = new THREE.Color("#86be36");
  const cGrassDeep = new THREE.Color("#4e8f23");
  const cSoilPatch = new THREE.Color("#a88b63");
  const cClearing = new THREE.Color("#c2b89e");
  const cSlopeMoss = new THREE.Color("#3e741d");
  const cPlateau = new THREE.Color("#caa055");
  const cPlateauHigh = new THREE.Color("#ad7e40");
  const cVolcano = new THREE.Color("#a94e27");
  const cVolcanoGlow = new THREE.Color("#c86432");
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).normalize();
    const h = sampleTerrainHeight(v);
    const radius = PLANET_RADIUS + h * TERRAIN_AMP;
    posAttr.setXYZ(i, v.x * radius, v.y * radius, v.z * radius);

    // Deterministic biome mottling noise for Spore-like organic grass vs tan patches
    const mottle = Math.sin(v.x * 7.5 + v.z * 6.2) * Math.cos(v.y * 8.1 - v.x * 4.4);
    const clearingSpot = Math.sin(v.z * 11.2 - v.y * 9.4) * Math.cos(v.x * 10.7 + v.z * 5.3);

    if (h < -0.02) {
      const t = THREE.MathUtils.clamp((h + 1.0) / 0.98, 0, 1);
      tmpColor.lerpColors(cSeabedDeep, cCoastShelf, Math.pow(t, 1.5));
    } else if (h < 0.065) {
      const t = (h + 0.02) / 0.085;
      tmpColor.lerpColors(cSandGold, cSandLight, 0.35 + 0.5 * Math.sin(t * Math.PI));
      if (t > 0.72) tmpColor.lerp(cGrassBright, (t - 0.72) / 0.28 * 0.45);
    } else if (h < 0.38) {
      const t = (h - 0.065) / 0.315;
      tmpColor.lerpColors(cGrassBright, cGrassDeep, t * 0.65 + (mottle * 0.5 + 0.5) * 0.35);
      if (mottle > 0.46) {
        const pMix = THREE.MathUtils.clamp((mottle - 0.46) / 0.38, 0, 1);
        tmpColor.lerp(clearingSpot > 0.35 ? cClearing : cSoilPatch, pMix * 0.78);
      }
    } else if (h < 0.64) {
      const t = (h - 0.38) / 0.26;
      tmpColor.lerpColors(cSlopeMoss, cPlateau, THREE.MathUtils.smoothstep(t, 0.08, 0.55));
      if (t > 0.65) tmpColor.lerp(cPlateauHigh, (t - 0.65) / 0.35 * 0.6);
    } else {
      const t = THREE.MathUtils.clamp((h - 0.64) / 0.32, 0, 1);
      tmpColor.lerpColors(cVolcano, cVolcanoGlow, t);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  // Stitch prime-meridian seam normals (ix = 0 and ix = wSeg) so there is zero lighting seam
  const normAttr = terrainGeo.attributes.normal;
  const stride = wSeg + 1;
  const n0 = new THREE.Vector3();
  const n1 = new THREE.Vector3();
  for (let iy = 0; iy <= hSeg; iy++) {
    const i0 = iy * stride;
    const i1 = iy * stride + wSeg;
    n0.fromBufferAttribute(normAttr, i0);
    n1.fromBufferAttribute(normAttr, i1);
    n0.add(n1).normalize();
    normAttr.setXYZ(i0, n0.x, n0.y, n0.z);
    normAttr.setXYZ(i1, n0.x, n0.y, n0.z);
  }
  normAttr.needsUpdate = true;

  const terrainMat = new THREE.MeshStandardMaterial({
    map: albedoTex,
    normalMap: normalTex,
    normalScale: new THREE.Vector2(2.2, 2.2),
    roughnessMap: roughTex,
    vertexColors: !albedoTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.name = "spore-terrain";
  group.add(terrainMesh);

  // 2. Translucent sunlit cerulean ocean (keeps marine Elden-Beast dinosaurs visible)
  const oceanGeo = new THREE.SphereGeometry(PLANET_RADIUS, 64, 48);
  const oceanMat = createOceanMaterial();
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.name = "spore-ocean";
  group.add(oceanMesh);

  // 3. Soft sky-blue Spore atmospheric halo
  const atmoGeo = new THREE.SphereGeometry(PLANET_RADIUS + 4.8, 48, 36);
  const atmoMat = createAtmosphereMaterial();
  const atmosphereMesh = new THREE.Mesh(atmoGeo, atmoMat);
  atmosphereMesh.name = "spore-atmosphere";
  group.add(atmosphereMesh);

  // 4. Radial miniature Spore trees & boulders + async 3D Sketchfab prehistoric flora
  const flora = _buildMiniatureFloraGroup();
  const floraLoaderHandle = loadAndPopulatePrehistoricFlora(
    flora.floraGroup,
    flora.treeSpots,
    (dir) => PLANET_RADIUS + sampleTerrainHeight(dir) * TERRAIN_AMP,
    flora.placeholderTreeMeshes
  );
  group.add(flora.floraGroup);

  // 5. Drifting fluffy cotton-smoke clouds
  const clouds = _buildSporeCloudsGroup(cloudTex);
  group.add(clouds.cloudGroup);

  // 6. Diagonal Milky Way galactic nebula & star clusters (NO rings)
  const galaxy = _buildGalacticBackdropGroup(galaxyTex);
  group.add(galaxy.galaxyGroup);

  // 7. InstancedMesh for isolated/pair concepts (cosmic fireflies / plankton)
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
    floraGroup: flora.floraGroup,
    cloudGroup: clouds.cloudGroup,
    galaxyGroup: galaxy.galaxyGroup,
    get planktonMesh() {
      return planktonMesh;
    },
    rebuildPlankton,
    update(time) {
      if (oceanMat.uniforms?.uTime) oceanMat.uniforms.uTime.value = time;
      if (atmoMat.uniforms?.uTime) atmoMat.uniforms.uTime.value = time;
      if (clouds.cloudMat.uniforms?.uTime) clouds.cloudMat.uniforms.uTime.value = time;
      if (galaxy.nebulaMat.uniforms?.uTime) galaxy.nebulaMat.uniforms.uTime.value = time;

      clouds.cloudGroup.rotation.y = time * 0.016;
      clouds.cloudGroup.rotation.x = Math.sin(time * 0.05) * 0.025;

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
      if (albedoTex) albedoTex.dispose();
      if (normalTex) normalTex.dispose();
      if (roughTex) roughTex.dispose();
      if (cloudTex) cloudTex.dispose();
      if (galaxyTex) galaxyTex.dispose();
      oceanGeo.dispose();
      oceanMat.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
      floraLoaderHandle.dispose();
      flora.dispose();
      clouds.dispose();
      galaxy.dispose();
      planktonGeo.dispose();
      planktonMat.dispose();
      if (planktonMesh) planktonMesh.dispose();
    },
  };
}
