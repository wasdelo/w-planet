import * as THREE from "three";
import { generateRandomCloudSpots, loadAndPopulate3DClouds } from "./cloud_loader.js";
import { CloudWeatherSystem } from "./cloud_weather.js";
import { loadAndPopulatePrehistoricFlora } from "./flora_loader.js";
import { VOLCANO_CENTER, createVolcanoController } from "./volcano_loader.js";
import { createPrimordialSoupController } from "./microbe_loader.js";
import {
  createAtmosphereMaterial,
  createCraterLakeMaterial,
  createForestFireflyMaterial,
  createGalacticNebulaMaterial,
  createGalacticStarMaterial,
  createOceanMaterial,
  createOpenOceanWaveMaterial,
  createPolarAuroraMaterial,
  createSporeCloudMaterial,
  createTriplanarPlanetMaterial,
} from "./shaders/elden_materials.js";

export const PLANET_RADIUS = 28.0;
export const TERRAIN_AMP = 2.8;

export function sampleAuroraRarity(time) {
  const period = 110.0;
  const localT = ((time % period) + period) % period;
  if (localT < 18.0 || localT > 42.0) return 0.0;
  const fadeIn = THREE.MathUtils.smoothstep(localT, 18.0, 24.0);
  const fadeOut = 1.0 - THREE.MathUtils.smoothstep(localT, 36.0, 42.0);
  return fadeIn * fadeOut;
}

const UP_Y = new THREE.Vector3(0, 1, 0);

// 3-continent layout: North/South America-style A & B connected by a curved isthmus (+Z), C as a large irregular island (-Z)
export const CONTINENT_A_CENTER = new THREE.Vector3(-0.34, 0.44, 0.83).normalize();
export const CONTINENT_B_CENTER = new THREE.Vector3(0.26, -0.34, 0.90).normalize();
export const STRAIT_MIDPOINT = new THREE.Vector3(-0.04, 0.03, 0.998).normalize();
export const ISLAND_C_CENTER = new THREE.Vector3(-0.10, -0.08, -0.99).normalize();

// Natural circular volcanic/impact crater (~10% of Island C) filled with greenish water
export const CRATER_CENTER = new THREE.Vector3(-0.145, -0.01, -0.989).normalize();
export const CRATER_RADIUS_RAD = 0.212;
export const CRATER_WATER_H = 0.545;
const CRATER_T1 = new THREE.Vector3().crossVectors(UP_Y, CRATER_CENTER).normalize();
const CRATER_T2 = new THREE.Vector3().crossVectors(CRATER_CENTER, CRATER_T1).normalize();

function _craterNormalizedDistXYZ(x, y, z) {
  const dot = Math.max(-1.0, Math.min(1.0, x * CRATER_CENTER.x + y * CRATER_CENTER.y + z * CRATER_CENTER.z));
  const ang = Math.acos(dot);
  if (ang > CRATER_RADIUS_RAD * 2.2) return 3.0;
  const p1 = x * CRATER_T1.x + y * CRATER_T1.y + z * CRATER_T1.z;
  const p2 = x * CRATER_T2.x + y * CRATER_T2.y + z * CRATER_T2.z;
  const theta = Math.atan2(p2, p1);
  const rJitter =
    1.0 +
    0.11 * Math.sin(theta * 2.0 + 0.7) +
    0.08 * Math.cos(theta * 3.0 - 1.1) +
    0.05 * Math.sin(theta * 5.0 + 2.3);
  return ang / (CRATER_RADIUS_RAD * rJitter);
}

export function sampleCraterNormalizedDist(unitDir) {
  return _craterNormalizedDistXYZ(unitDir.x, unitDir.y, unitDir.z);
}

const STRAIT_P1 = new THREE.Vector3(-0.21, 0.19, 0.96).normalize();
const STRAIT_P2 = new THREE.Vector3(0.14, -0.14, 0.98).normalize();

// Multi-lobe non-spherical continental anchors
const NA_NORTH = new THREE.Vector3(-0.34, 0.56, 0.75).normalize();
const NA_WEST = new THREE.Vector3(-0.60, 0.34, 0.72).normalize();
const NA_EAST = new THREE.Vector3(-0.02, 0.45, 0.89).normalize();
const NA_NECK = new THREE.Vector3(-0.22, 0.22, 0.95).normalize();
const NA_GULF = new THREE.Vector3(0.06, 0.20, 0.978).normalize();

const SA_NORTH = new THREE.Vector3(0.24, -0.21, 0.95).normalize();
const SA_EAST = new THREE.Vector3(0.47, -0.34, 0.81).normalize();
const SA_WEST = new THREE.Vector3(0.08, -0.36, 0.93).normalize();
const SA_SOUTH = new THREE.Vector3(0.19, -0.58, 0.79).normalize();
const SA_BAY = new THREE.Vector3(-0.12, -0.48, 0.87).normalize();

const IC_WEST = new THREE.Vector3(-0.26, -0.06, -0.96).normalize();
const IC_NE = new THREE.Vector3(0.12, 0.16, -0.98).normalize();
const IC_SOUTH = new THREE.Vector3(-0.08, -0.32, -0.94).normalize();
const IC_BAY = new THREE.Vector3(0.24, -0.18, -0.95).normalize();

function _lobe(ux, uy, uz, c, dMin, dMax) {
  return THREE.MathUtils.smoothstep(ux * c.x + uy * c.y + uz * c.z, dMin, dMax);
}

function _segmentAngle(vx, vy, vz, p1, p2) {
  const abx = p2.x - p1.x;
  const aby = p2.y - p1.y;
  const abz = p2.z - p1.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  const tRaw = ((vx - p1.x) * abx + (vy - p1.y) * aby + (vz - p1.z) * abz) / len2;
  const t = tRaw < 0 ? 0 : tRaw > 1 ? 1 : tRaw;
  let cx = p1.x + abx * t;
  let cy = p1.y + aby * t;
  let cz = p1.z + abz * t;
  const invL = 1.0 / Math.hypot(cx, cy, cz);
  cx *= invL;
  cy *= invL;
  cz *= invL;
  const dot = Math.max(-1.0, Math.min(1.0, vx * cx + vy * cy + vz * cz));
  return Math.acos(dot);
}

function _straitAngle(vx, vy, vz) {
  return Math.min(
    _segmentAngle(vx, vy, vz, STRAIT_P1, STRAIT_MIDPOINT),
    _segmentAngle(vx, vy, vz, STRAIT_MIDPOINT, STRAIT_P2)
  );
}

export function sampleBeachProfile(unitDir) {
  const x = unitDir.x;
  const y = unitDir.y;
  const z = unitDir.z;
  const b1 = Math.sin(x * 3.1 + y * 2.6 - z * 3.4) * Math.cos(z * 2.9 - x * 2.3 + y * 3.2);
  const b2 = Math.sin(y * 5.7 - z * 4.9 + x * 4.3) * 0.35;
  const raw = (b1 + b2) * 0.5 + 0.5;
  const beachScale = THREE.MathUtils.smoothstep(raw, 0.22, 0.78);
  const beachWidth = 0.055 + beachScale * 0.135;
  return { beachScale, beachWidth };
}

function _smax(a, b, k = 0.08) {
  const h = Math.max(k - Math.abs(a - b), 0.0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

function _sampleTerrainHeightXYZ(x, y, z) {
  // Two-octave isotropic 3D domain warp for natural irregular peninsulas, gulfs, and capes
  const wx =
    x +
    0.13 * Math.sin(y * 3.8 + z * 3.4) * Math.cos(x * 2.9 - y * 2.2) +
    0.055 * Math.sin(z * 7.6 - y * 6.9 + x * 5.2);
  const wy =
    y +
    0.13 * Math.sin(z * 3.7 - x * 3.2) * Math.cos(y * 3.1 + z * 2.0) +
    0.055 * Math.sin(x * 7.4 + z * 6.5 - y * 5.6);
  const wz =
    z +
    0.13 * Math.sin(x * 4.0 + y * 3.1) * Math.cos(z * 2.7 - x * 2.4) +
    0.055 * Math.sin(y * 7.2 - x * 6.7 + z * 5.4);
  const wInv = 1.0 / Math.hypot(wx, wy, wz);
  const ux = wx * wInv;
  const uy = wy * wInv;
  const uz = wz * wInv;

  // Continent A (North America-style multi-lobe + eastern gulf carve)
  const naLobes = _smax(
    _smax(_lobe(ux, uy, uz, NA_NORTH, 0.78, 0.91), _lobe(ux, uy, uz, NA_WEST, 0.82, 0.93), 0.08),
    _smax(_lobe(ux, uy, uz, NA_EAST, 0.84, 0.94), _lobe(ux, uy, uz, NA_NECK, 0.88, 0.96), 0.08),
    0.08
  );
  const maskA = Math.max(0.0, naLobes - _lobe(ux, uy, uz, NA_GULF, 0.93, 0.985) * 0.55);

  // Continent B (South America-style broad northern shoulder tapering south + SW bay carve)
  const saLobes = _smax(
    _smax(_lobe(ux, uy, uz, SA_NORTH, 0.82, 0.93), _lobe(ux, uy, uz, SA_EAST, 0.81, 0.92), 0.08),
    _smax(_lobe(ux, uy, uz, SA_WEST, 0.86, 0.95), _lobe(ux, uy, uz, SA_SOUTH, 0.87, 0.96), 0.08),
    0.08
  );
  const maskB = Math.max(0.0, saLobes - _lobe(ux, uy, uz, SA_BAY, 0.93, 0.985) * 0.42);

  // Island C (Large elongated irregular isolated island on -Z + eastern bay carve)
  const icLobes = _smax(
    _smax(_lobe(ux, uy, uz, IC_WEST, 0.81, 0.92), _lobe(ux, uy, uz, IC_NE, 0.83, 0.93), 0.08),
    _lobe(ux, uy, uz, IC_SOUTH, 0.85, 0.95),
    0.08
  );
  const maskC = Math.max(0.0, icLobes - _lobe(ux, uy, uz, IC_BAY, 0.92, 0.98) * 0.48);

  // Slender curved Central America-style isthmus connecting A and B
  const straitAng = _straitAngle(ux, uy, uz);
  const maskStrait = (1.0 - THREE.MathUtils.smoothstep(straitAng, 0.038, 0.115)) * 0.62;

  // Smooth-max blending eliminates sharp V-creases at continent/isthmus junctions
  const landMask = _smax(_smax(maskA, maskB, 0.06), _smax(maskC, maskStrait, 0.06), 0.06);

  // Isotropic 3D rocky relief & fine natural micro-undulations (no sharp abs kinks)
  const n1 = Math.sin(x * 5.4 + y * 4.8) * Math.cos(z * 5.1 - x * 3.7);
  const s2 = Math.sin(x * 9.2 - y * 8.1 + z * 7.4);
  const n2 = (1.0 - Math.sqrt(s2 * s2 + 0.025)) * 0.35;
  const n3 = Math.sin(x * 16.5 + y * 14.2 - z * 15.8) * Math.cos(z * 13.4 - x * 12.1 + y * 14.9) * 0.042;
  const ridge = n1 * 0.14 + n2 * 0.22;

  const b1 = Math.sin(x * 3.1 + y * 2.6 - z * 3.4) * Math.cos(z * 2.9 - x * 2.3 + y * 3.2);
  const b2 = Math.sin(y * 5.7 - z * 4.9 + x * 4.3) * 0.35;
  const beachScale = THREE.MathUtils.smoothstep((b1 + b2) * 0.5 + 0.5, 0.22, 0.78);
  const shoreStart = 0.12 - beachScale * 0.04;

  const tSea = THREE.MathUtils.clamp(landMask / shoreStart, 0.0, 1.0);
  const shelf = Math.pow(tSea, 1.45) * (0.58 + beachScale * 0.08);
  const hSea = -0.78 + shelf + ridge * (0.28 - beachScale * 0.14);

  const tLand = THREE.MathUtils.clamp((landMask - shoreStart) / (1.0 - shoreStart), 0.0, 1.0);
  const coastExp = 1.85 + beachScale * 0.65;
  const gentleSlope = Math.pow(tLand, coastExp) * 0.72;
  const hillBoost = THREE.MathUtils.smoothstep(tLand, 0.38, 0.90) * 0.19;
  const beachSmooth = THREE.MathUtils.smoothstep(tLand, 0.04, 0.48);
  const ridgeWeight = (0.12 + 0.88 * beachSmooth) * (1.0 - beachScale * 0.35 * (1.0 - beachSmooth));
  const hLand = -0.18 + beachScale * 0.04 + gentleSlope + hillBoost + (ridge + n3) * ridgeWeight;

  const shoreBlend = THREE.MathUtils.smoothstep(landMask, shoreStart - 0.03, shoreStart + 0.03);
  let h = hSea * (1.0 - shoreBlend) + hLand * shoreBlend;

  const craterU = _craterNormalizedDistXYZ(x, y, z);
  if (craterU < 1.65) {
    const bowlMask = 1.0 - THREE.MathUtils.smoothstep(craterU, 0.92, 1.15);
    const floorH = 0.22 + 0.34 * Math.pow(THREE.MathUtils.clamp(craterU / 0.98, 0.0, 1.0), 1.9) + n3 * 0.6;
    const rimEnv = Math.exp(-Math.pow((craterU - 1.12) / 0.18, 2.0));
    const rimBump = rimEnv * (0.20 + 0.05 * Math.sin(x * 18.0 + y * 15.0));
    const rimFloor = 0.56 + 0.05 * Math.sin(x * 16.0 - z * 14.0);
    h = h * (1.0 - bowlMask) + floorH * bowlMask + rimBump * (1.0 - bowlMask * 0.45);
    if (craterU >= 0.92 && craterU <= 1.38) {
      const holdMask = 1.0 - THREE.MathUtils.smoothstep(Math.abs(craterU - 1.10), 0.08, 0.28);
      h = Math.max(h, rimFloor * holdMask + h * (1.0 - holdMask));
    }
  }

  // Two-tier organically ridged volcanic piedmont dome on Continent B rocky highland
  if (h > 0.22) {
    const vDot = THREE.MathUtils.clamp(
      x * VOLCANO_CENTER.x + y * VOLCANO_CENTER.y + z * VOLCANO_CENTER.z,
      -1.0,
      1.0
    );
    const vAng = Math.acos(vDot);
    if (vAng < 0.28) {
      const vRidge = 1.0 + 0.14 * Math.sin(x * 31.0 - y * 27.0) * Math.cos(z * 29.0 + x * 17.0);
      const vScaled = vAng * vRidge;
      h +=
        0.18 * Math.exp(-Math.pow(vScaled / 0.17, 2.0)) +
        0.24 * Math.exp(-Math.pow(vScaled / 0.085, 2.0));
    }
  }
  return THREE.MathUtils.clamp(h, -1.0, 1.28);
}

export function sampleTerrainHeight(unitDir) {
  return _sampleTerrainHeightXYZ(unitDir.x, unitDir.y, unitDir.z);
}

export function sampleBeachWeight(unitDir) {
  const h = sampleTerrainHeight(unitDir);
  const { beachScale } = sampleBeachProfile(unitDir);
  const hMax = 0.075 + beachScale * 0.165;
  const hMin = -0.15 - beachScale * 0.06;
  if (h < hMin || h > hMax + 0.05) return 0.0;
  const upFade = 1.0 - THREE.MathUtils.smoothstep(h, hMax * 0.60, hMax + 0.05);
  const downFade = THREE.MathUtils.smoothstep(h, hMin, -0.02);
  const coveBias = 0.42 + 0.58 * beachScale;
  return THREE.MathUtils.clamp(upFade * downFade * coveBias, 0.0, 1.0);
}

export function sampleLushBiomeWeight(unitDir) {
  const h = sampleTerrainHeight(unitDir);
  if (h < 0.04) return 0.0;
  const x = unitDir.x;
  const y = unitDir.y;
  const z = unitDir.z;
  // Isotropic 3D biome noise (zero polar distortion)
  const n1 = Math.sin(x * 3.8 - y * 3.1 + z * 2.7) * Math.cos(z * 3.5 + x * 2.4 - y * 2.9);
  const n2 = Math.sin(y * 7.2 + z * 6.4 - x * 5.8) * 0.35;
  const macro = (n1 + n2) * 0.5 + 0.5;
  const elevGate = 1.0 - THREE.MathUtils.smoothstep(h, 0.44, 0.72) * 0.75;
  const { beachScale } = sampleBeachProfile(unitDir);
  const beachTop = 0.07 + beachScale * 0.13;
  const coastGate = THREE.MathUtils.smoothstep(h, beachTop * 0.65, beachTop + 0.08);
  const raw = macro * (0.65 + 0.35 * elevGate) * coastGate;
  const craterWallFade = THREE.MathUtils.smoothstep(_craterNormalizedDistXYZ(x, y, z), 0.98, 1.24);
  return THREE.MathUtils.smoothstep(raw, 0.26, 0.54) * craterWallFade;
}

export function classifyBiome(unitDir) {
  const h = sampleTerrainHeight(unitDir);
  if (h >= 0.14) return "land";
  if (h >= -0.04) return "coast";
  return "ocean";
}

const _gradUp = new THREE.Vector3();
const _gradT1 = new THREE.Vector3();
const _gradT2 = new THREE.Vector3();
const _gradP1 = new THREE.Vector3();
const _gradP2 = new THREE.Vector3();

export function sampleTerrainGradient(unitDir, eps = 0.025, outVec = null) {
  const h0 = sampleTerrainHeight(unitDir);
  if (Math.abs(unitDir.y) < 0.9) _gradUp.set(0, 1, 0);
  else _gradUp.set(1, 0, 0);
  _gradT1.crossVectors(_gradUp, unitDir).normalize();
  _gradT2.crossVectors(unitDir, _gradT1).normalize();

  _gradP1.copy(unitDir).addScaledVector(_gradT1, eps).normalize();
  _gradP2.copy(unitDir).addScaledVector(_gradT2, eps).normalize();
  const dh1 = (sampleTerrainHeight(_gradP1) - h0) / eps;
  const dh2 = (sampleTerrainHeight(_gradP2) - h0) / eps;
  const out = outVec || new THREE.Vector3();
  return out.set(0, 0, 0).addScaledVector(_gradT1, dh1).addScaledVector(_gradT2, dh2);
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

function _hash01(n) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
}

function _randomSphereDir(seed) {
  const z = _hash01(seed * 3 + 17) * 2.0 - 1.0;
  const phi = _hash01(seed * 3 + 29) * Math.PI * 2.0;
  const rProj = Math.sqrt(Math.max(0.0, 1.0 - z * z));
  return new THREE.Vector3(Math.cos(phi) * rProj, z, Math.sin(phi) * rProj).normalize();
}

function _offsetTangentDir(baseDir, distWorld, angleRad) {
  const ref = Math.abs(baseDir.y) < 0.9 ? UP_Y : new THREE.Vector3(1, 0, 0);
  const t1 = new THREE.Vector3().crossVectors(ref, baseDir).normalize();
  const t2 = new THREE.Vector3().crossVectors(baseDir, t1).normalize();
  const ang = distWorld / PLANET_RADIUS;
  return baseDir
    .clone()
    .addScaledVector(t1, Math.cos(angleRad) * ang)
    .addScaledVector(t2, Math.sin(angleRad) * ang)
    .normalize();
}

function _isFarEnough(list, dir, minDot) {
  for (let k = list.length - 1; k >= 0; k--) {
    if (list[k].dir.dot(dir) > minDot) return false;
  }
  return true;
}

function _mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Extracts closed coastline loops via Marching Triangles on sampleTerrainHeight(v) === 0
 * and randomly selects contiguous surf sections totaling 40% of the coastline, each >= 6%.
 */
export function generateCoastalSurfSections(options = {}) {
  const seed = options.seed ?? Math.floor(Math.random() * 1e9);
  const rand = _mulberry32(seed);

  const probeGeo = new THREE.IcosahedronGeometry(1.0, 20);
  const posAttr = probeGeo.attributes.position;
  const idxAttr = probeGeo.index;
  const triCount = idxAttr ? idxAttr.count / 3 : posAttr.count / 3;

  const heightCache = new Map();
  const vTmp = new THREE.Vector3();
  function getVertexData(attrIdx) {
    vTmp.fromBufferAttribute(posAttr, attrIdx).normalize();
    const x = vTmp.x;
    const y = vTmp.y;
    const z = vTmp.z;
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let h = heightCache.get(key);
    if (h === undefined) {
      h = _sampleTerrainHeightXYZ(x, y, z);
      if (h === 0) h = -1e-6;
      heightCache.set(key, h);
    }
    return { x, y, z, key, h };
  }

  const edgePointCache = new Map();
  const segments = [];
  const adj = new Map();

  function addAdj(edgeKey, segIdx) {
    let list = adj.get(edgeKey);
    if (!list) {
      list = [];
      adj.set(edgeKey, list);
    }
    list.push(segIdx);
  }

  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
    const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
    const verts = [getVertexData(i0), getVertexData(i1), getVertexData(i2)];

    const crossings = [];
    for (let e = 0; e < 3; e++) {
      const a = verts[e];
      const b = verts[(e + 1) % 3];
      if ((a.h >= 0) !== (b.h >= 0)) {
        const edgeKey = a.key < b.key ? `${a.key}|${b.key}` : `${b.key}|${a.key}`;
        let pt = edgePointCache.get(edgeKey);
        if (!pt) {
          const frac = -a.h / (b.h - a.h);
          const px = a.x + (b.x - a.x) * frac;
          const py = a.y + (b.y - a.y) * frac;
          const pz = a.z + (b.z - a.z) * frac;
          const invL = 1.0 / Math.hypot(px, py, pz);
          pt = { x: px * invL, y: py * invL, z: pz * invL };
          edgePointCache.set(edgeKey, pt);
        }
        crossings.push({ edgeKey, pt });
      }
    }

    if (crossings.length === 2) {
      const segIdx = segments.length;
      segments.push({
        kA: crossings[0].edgeKey,
        pA: crossings[0].pt,
        kB: crossings[1].edgeKey,
        pB: crossings[1].pt,
        used: false,
      });
      addAdj(crossings[0].edgeKey, segIdx);
      addAdj(crossings[1].edgeKey, segIdx);
    }
  }

  probeGeo.dispose();

  const loops = [];
  for (let s = 0; s < segments.length; s++) {
    if (segments[s].used) continue;
    const firstSeg = segments[s];
    firstSeg.used = true;

    const points = [firstSeg.pA, firstSeg.pB];
    const startKey = firstSeg.kA;
    let curKey = firstSeg.kB;

    while (curKey !== startKey) {
      const neighbors = adj.get(curKey);
      if (!neighbors) break;
      let nextSeg = null;
      for (let j = 0; j < neighbors.length; j++) {
        const cand = segments[neighbors[j]];
        if (!cand.used) {
          nextSeg = cand;
          break;
        }
      }
      if (!nextSeg) break;
      nextSeg.used = true;
      if (nextSeg.kA === curKey) {
        points.push(nextSeg.pB);
        curKey = nextSeg.kB;
      } else {
        points.push(nextSeg.pA);
        curKey = nextSeg.kA;
      }
    }

    if (curKey === startKey && points.length > 1) {
      points.pop();
    }
    if (points.length < 4) continue;

    const cumLen = new Float32Array(points.length);
    let totalLen = 0;
    let sumZ = 0;
    for (let i = 0; i < points.length; i++) {
      cumLen[i] = totalLen;
      const p0 = points[i];
      const p1 = points[(i + 1) % points.length];
      totalLen += Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
      sumZ += p0.z;
    }
    if (totalLen < 0.08) continue;

    loops.push({
      points,
      cumLen,
      totalLen,
      hemisphere: sumZ / points.length >= 0 ? "main" : "island",
    });
  }

  let totalCoastLen = 0;
  for (let i = 0; i < loops.length; i++) {
    totalCoastLen += loops[i].totalLen;
  }

  const targetFraction = 0.40;
  const sectionCount = rand() < 0.5 ? 4 : 5;
  const minFrac = 0.064;
  const remFrac = Math.max(0.0, targetFraction - sectionCount * minFrac);
  const weights = [];
  let weightSum = 0;
  for (let i = 0; i < sectionCount; i++) {
    const w = 0.25 + rand();
    weights.push(w);
    weightSum += w;
  }

  const sectionLengths = weights
    .map((w) => (minFrac + remFrac * (w / weightSum)) * totalCoastLen)
    .sort((a, b) => b - a);

  const minGap = 0.025 * totalCoastLen;
  const loopBuckets = loops.map(() => []);
  const loopUsed = new Float64Array(loops.length);

  for (let i = 0; i < sectionLengths.length; i++) {
    const secLen = sectionLengths[i];
    let bestIdx = -1;
    let bestScore = -Infinity;
    let fallbackIdx = 0;
    let maxSlack = -Infinity;

    for (let l = 0; l < loops.length; l++) {
      const count = loopBuckets[l].length;
      const slack = loops[l].totalLen - loopUsed[l] - (count + 1) * minGap;
      if (slack > maxSlack) {
        maxSlack = slack;
        fallbackIdx = l;
      }
      if (slack >= secLen) {
        const score = slack * (0.35 + rand());
        if (score > bestScore) {
          bestScore = score;
          bestIdx = l;
        }
      }
    }

    const chosen = bestIdx >= 0 ? bestIdx : fallbackIdx;
    loopBuckets[chosen].push(secLen);
    loopUsed[chosen] += secLen;
  }

  const sections = [];
  for (let l = 0; l < loops.length; l++) {
    const lens = loopBuckets[l];
    if (lens.length === 0) continue;

    // Shuffle assigned lengths on this loop
    for (let i = lens.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = lens[i];
      lens[i] = lens[j];
      lens[j] = tmp;
    }

    const loopLen = loops[l].totalLen;
    const sumLen = lens.reduce((acc, val) => acc + val, 0);
    const freeLen = Math.max(0.01, loopLen - sumLen);
    const m = lens.length;
    const baseGap = Math.min(minGap, freeLen / m);
    const extraGap = Math.max(0.0, freeLen - baseGap * m);
    const gapWeights = [];
    let gapWeightSum = 0;
    for (let j = 0; j < m; j++) {
      const gw = 0.2 + rand();
      gapWeights.push(gw);
      gapWeightSum += gw;
    }

    let cursor = rand() * loopLen;
    for (let j = 0; j < m; j++) {
      const gap = baseGap + extraGap * (gapWeights[j] / gapWeightSum);
      const startS = ((cursor % loopLen) + loopLen) % loopLen;
      const length = lens[j];
      sections.push({
        loopIndex: l,
        startS,
        length,
        fraction: totalCoastLen > 0 ? length / totalCoastLen : 0,
        phaseOffset: rand() * Math.PI * 2.0,
      });
      cursor += length + gap;
    }
  }

  const activeLen = sections.reduce((acc, s) => acc + s.length, 0);
  const activeFraction = totalCoastLen > 0 ? activeLen / totalCoastLen : 0;

  return {
    loops,
    sections,
    totalCoastLen,
    activeFraction,
  };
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
  const undergrowthSpots = [];
  const mossRockSpots = [];
  const rockSpots = [];
  const heroRockSpots = [];
  const coastalPalmSpots = [];
  const beachGrassSpots = [];
  const driftwoodSpots = [];
  const coastalRockSpots = [];
  const deadTreeSpots = [];
  const fallenLogSpots = [];
  const dinoFossilSpots = [];
  const mushroomSpots = [];
  const coralSpots = [];
  const volcanoBasaltSpots = [];

  const minDotTree = Math.cos(0.48 / PLANET_RADIUS);
  const minDotBush = Math.cos(0.38 / PLANET_RADIUS);
  const minDotRock = Math.cos(0.62 / PLANET_RADIUS);
  const minDotHeroRock = Math.cos(3.4 / PLANET_RADIUS);
  const minDotSat = Math.cos(0.32 / PLANET_RADIUS);
  const minDotCoast = Math.cos(0.58 / PLANET_RADIUS);
  const minDotFossil = Math.cos(10.0 / PLANET_RADIUS);

  const totalCandidates = 16000;
  for (let i = 0; i < totalCandidates; i++) {
    const dir = _randomSphereDir(i + 1);
    if (sampleCraterNormalizedDist(dir) < 1.08) continue;
    const vDot = dir.dot(VOLCANO_CENTER);
    if (vDot > 0.988) continue;
    const h = sampleTerrainHeight(dir);
    const beachW = sampleBeachWeight(dir);
    if (h >= -0.09 && h <= -0.015 && beachW > 0.14 && coralSpots.length < 31) {
      if (_isFarEnough(coralSpots, dir, minDotCoast)) {
        coralSpots.push({ dir, h, seed: i, scaleMul: 0.72 + _hash01(i * 89 + 1) * 0.48 });
      }
      continue;
    }
    if (h > -0.02 && h < 0.99) {
      const lush = sampleLushBiomeWeight(dir);
      const slope = sampleTerrainGradient(dir, 0.024).length();
      const clump =
        0.5 +
        0.5 *
          Math.sin(dir.x * 11.5 + dir.y * 10.3 - dir.z * 12.1) *
          Math.cos(dir.z * 9.8 - dir.x * 10.7 + dir.y * 11.4);
      const rockCluster =
        0.5 +
        0.5 *
          Math.sin(dir.x * 7.8 - dir.y * 9.1 + dir.z * 6.7) *
          Math.cos(dir.z * 8.4 + dir.x * 6.9 - dir.y * 7.5);
      if (_hash01(i * 11 + 5) >= 0.25 + 0.75 * clump) continue;

      if (h > 0.11 && h < 0.72 && beachW < 0.35 && lush > 0.30 && slope < 7.5 && treeSpots.length < 275) {
        if (_isFarEnough(treeSpots, dir, minDotTree)) {
          const anchorScale = 0.78 + _hash01(i * 13 + 1) * 0.40;
          treeSpots.push({ dir, h, seed: i, scaleMul: anchorScale });
          const satCount = _hash01(i * 13 + 2) > 0.45 ? 2 : 1;
          for (let s = 0; s < satCount && treeSpots.length < 275; s++) {
            const dist = 0.50 + _hash01(i * 17 + s * 5 + 3) * 0.92;
            const ang = _hash01(i * 17 + s * 5 + 7) * Math.PI * 2.0;
            const sDir = _offsetTangentDir(dir, dist, ang);
            const sH = sampleTerrainHeight(sDir);
            if (sH > 0.11 && sH < 0.72 && sampleBeachWeight(sDir) < 0.35 && sampleLushBiomeWeight(sDir) > 0.28 && _isFarEnough(treeSpots, sDir, minDotSat)) {
              treeSpots.push({
                dir: sDir,
                h: sH,
                seed: i * 31 + s + 1,
                scaleMul: 0.52 + _hash01(i * 19 + s * 3 + 9) * 0.32,
              });
            }
          }
          if (lush > 0.32 && slope < 7.0 && fallenLogSpots.length < 27 && _hash01(i * 97 + 3) > 0.78) {
            const lDir = _offsetTangentDir(dir, 0.55 + _hash01(i * 97 + 5) * 0.45, _hash01(i * 97 + 7) * Math.PI * 2.0);
            const lH = sampleTerrainHeight(lDir);
            if (lH > 0.12 && sampleLushBiomeWeight(lDir) > 0.28 && _isFarEnough(fallenLogSpots, lDir, minDotRock)) {
              fallenLogSpots.push({ dir: lDir, h: lH, seed: i * 97 + 11, scaleMul: 0.78 + _hash01(i * 97 + 13) * 0.36 });
            }
          }
          if (lush > 0.42 && mushroomSpots.length < 36 && _hash01(i * 101 + 3) > 0.74) {
            const mDir = _offsetTangentDir(dir, 0.38 + _hash01(i * 101 + 5) * 0.45, _hash01(i * 101 + 7) * Math.PI * 2.0);
            const mH = sampleTerrainHeight(mDir);
            if (mH > 0.12 && sampleLushBiomeWeight(mDir) > 0.40 && _isFarEnough(mushroomSpots, mDir, minDotSat)) {
              mushroomSpots.push({ dir: mDir, h: mH, seed: i * 101 + 9, scaleMul: 0.78 + _hash01(i * 101 + 11) * 0.45 });
            }
          }
        }
      } else if (h > 0.10 && h < 0.68 && beachW < 0.38 && lush > 0.20 && slope < 8.5 && undergrowthSpots.length < 505) {
        if (_isFarEnough(undergrowthSpots, dir, minDotBush)) {
          undergrowthSpots.push({
            dir,
            h,
            seed: i,
            scaleMul: 0.75 + _hash01(i * 23 + 1) * 0.45,
          });
          if (_hash01(i * 23 + 4) > 0.42 && undergrowthSpots.length < 505) {
            const sDir = _offsetTangentDir(dir, 0.35 + _hash01(i * 29 + 2) * 0.75, _hash01(i * 29 + 3) * Math.PI * 2.0);
            const sH = sampleTerrainHeight(sDir);
            if (sH > 0.10 && sH < 0.68 && sampleBeachWeight(sDir) < 0.38 && sampleLushBiomeWeight(sDir) > 0.18 && _isFarEnough(undergrowthSpots, sDir, minDotSat)) {
              undergrowthSpots.push({
                dir: sDir,
                h: sH,
                seed: i * 37 + 1,
                scaleMul: 0.65 + _hash01(i * 31 + 5) * 0.45,
              });
            }
          }
        }
      } else if (h > 0.12 && h < 0.75 && beachW < 0.12 && lush >= 0.08 && lush <= 0.30 && mossRockSpots.length < 62) {
        if (_isFarEnough(mossRockSpots, dir, minDotRock)) {
          mossRockSpots.push({ dir, h, seed: i, scaleMul: 0.78 + _hash01(i * 41 + 1) * 0.42 });
          if (_hash01(i * 41 + 2) > 0.48 && mossRockSpots.length < 62) {
            const sDir = _offsetTangentDir(dir, 0.40 + _hash01(i * 43 + 3) * 0.70, _hash01(i * 43 + 4) * Math.PI * 2.0);
            const sH = sampleTerrainHeight(sDir);
            if (
              sH > 0.12 &&
              sampleBeachWeight(sDir) < 0.12 &&
              sampleLushBiomeWeight(sDir) <= 0.30 &&
              _isFarEnough(mossRockSpots, sDir, minDotSat)
            ) {
              mossRockSpots.push({
                dir: sDir,
                h: sH,
                seed: i * 47 + 2,
                scaleMul: 0.44 + _hash01(i * 47 + 5) * 0.34,
              });
            }
          }
        }
      } else if (h > 0.14 && beachW < 0.10 && lush < 0.20 && (rockSpots.length < 220 || heroRockSpots.length < 36)) {
        if (h > 0.20 && lush < 0.16 && vDot < 0.965 && dinoFossilSpots.length < 2 && _hash01(i * 109 + 3) > 0.86 && _isFarEnough(dinoFossilSpots, dir, minDotFossil)) {
          dinoFossilSpots.push({ dir, h, seed: i, scaleMul: 0.90 + _hash01(i * 109 + 5) * 0.25 });
        } else if (((h > 0.16 && lush >= 0.10) || h > 0.55) && slope < 7.5 && deadTreeSpots.length < 20 && _hash01(i * 127 + 3) > 0.74 && _isFarEnough(deadTreeSpots, dir, minDotTree)) {
          deadTreeSpots.push({ dir, h, seed: i, scaleMul: 0.78 + _hash01(i * 127 + 5) * 0.42 });
        } else if (h > 0.17 && beachW < 0.09 && lush < 0.17 && rockCluster > 0.38 && _hash01(i * 49 + 7) > 0.42 && heroRockSpots.length < 36) {
          if (_isFarEnough(heroRockSpots, dir, minDotHeroRock)) {
            heroRockSpots.push({ dir, h, seed: i, scaleMul: 0.88 + _hash01(i * 51 + 1) * 0.42 });
            const ridgeAng = _hash01(i * 51 + 9) * Math.PI * 2.0;
            const talusCount = 2 + Math.floor(_hash01(i * 51 + 2) * 2); // 2-3 talus satellites
            for (let s = 0; s < talusCount && rockSpots.length < 220; s++) {
              const tNorm = s / Math.max(1, talusCount - 1);
              const dist = 0.55 + tNorm * 0.65 + _hash01(i * 57 + s * 5 + 3) * 0.35;
              const ang = ridgeAng + (_hash01(i * 57 + s * 5 + 7) - 0.5) * 1.45;
              const sDir = _offsetTangentDir(dir, dist, ang);
              const sH = sampleTerrainHeight(sDir);
              if (
                sH > 0.14 &&
                sampleBeachWeight(sDir) < 0.10 &&
                sampleLushBiomeWeight(sDir) < 0.20 &&
                _isFarEnough(rockSpots, sDir, minDotSat)
              ) {
                rockSpots.push({
                  dir: sDir,
                  h: sH,
                  seed: i * 63 + s + 5,
                  scaleMul: Math.max(0.34, 0.70 - tNorm * 0.28 + _hash01(i * 69 + s * 3 + 5) * 0.18),
                });
              }
            }
          }
        } else if (rockCluster > 0.34 && rockSpots.length < 220 && _isFarEnough(rockSpots, dir, minDotRock)) {
          rockSpots.push({ dir, h, seed: i, scaleMul: 0.78 + _hash01(i * 53 + 1) * 0.46 });
          const clusterAng = _hash01(i * 53 + 11) * Math.PI * 2.0;
          const satCount = 1 + Math.floor(_hash01(i * 53 + 2) * 2); // 1-2 satellites
          for (let s = 0; s < satCount && rockSpots.length < 220; s++) {
            const dist = 0.38 + _hash01(i * 59 + s * 5 + 3) * 0.80;
            const ang = clusterAng + (_hash01(i * 59 + s * 5 + 7) - 0.5) * 1.8;
            const sDir = _offsetTangentDir(dir, dist, ang);
            const sH = sampleTerrainHeight(sDir);
            if (
              sH > 0.14 &&
              sampleBeachWeight(sDir) < 0.10 &&
              sampleLushBiomeWeight(sDir) < 0.20 &&
              _isFarEnough(rockSpots, sDir, minDotSat)
            ) {
              rockSpots.push({
                dir: sDir,
                h: sH,
                seed: i * 61 + s + 3,
                scaleMul: 0.38 + _hash01(i * 67 + s * 3 + 5) * 0.36,
              });
            }
          }
        }
      } else if (h >= 0.035 && h <= 0.185 && beachW > 0.38 && slope < 8.5 && coastalPalmSpots.length < 68) {
        if (_isFarEnough(coastalPalmSpots, dir, minDotCoast)) {
          coastalPalmSpots.push({ dir, h, seed: i, scaleMul: 0.82 + _hash01(i * 71 + 1) * 0.36 });
          if (beachW > 0.55 && coastalPalmSpots.length < 68 && _hash01(i * 71 + 4) > 0.52) {
            const pDir = _offsetTangentDir(dir, 0.55 + _hash01(i * 71 + 5) * 0.65, _hash01(i * 71 + 6) * Math.PI * 2.0);
            const pH = sampleTerrainHeight(pDir);
            if (pH >= 0.035 && pH <= 0.185 && sampleBeachWeight(pDir) > 0.35 && _isFarEnough(coastalPalmSpots, pDir, minDotSat)) {
              coastalPalmSpots.push({ dir: pDir, h: pH, seed: i * 71 + 9, scaleMul: 0.65 + _hash01(i * 71 + 8) * 0.28 });
            }
          }
        }
      } else if (h >= 0.04 && h <= 0.195 && beachW > 0.25 && beachGrassSpots.length < 150) {
        if (_isFarEnough(beachGrassSpots, dir, minDotBush)) {
          beachGrassSpots.push({ dir, h, seed: i, scaleMul: 0.72 + _hash01(i * 73 + 1) * 0.45 });
        }
      } else if (h >= 0.008 && h <= 0.065 && beachW > 0.38 && driftwoodSpots.length < 36) {
        if (_isFarEnough(driftwoodSpots, dir, minDotCoast)) {
          driftwoodSpots.push({ dir, h, seed: i, scaleMul: 0.80 + _hash01(i * 79 + 1) * 0.38 });
        }
      } else if (h >= -0.02 && h <= 0.075 && beachW < 0.55 && coastalRockSpots.length < 62) {
        if (_isFarEnough(coastalRockSpots, dir, minDotCoast)) {
          coastalRockSpots.push({ dir, h, seed: i, scaleMul: 0.75 + _hash01(i * 83 + 1) * 0.45 });
        }
      }
      if (
        treeSpots.length >= 275 &&
        undergrowthSpots.length >= 505 &&
        mossRockSpots.length >= 62 &&
        rockSpots.length >= 220 &&
        heroRockSpots.length >= 36 &&
        coastalPalmSpots.length >= 68 &&
        beachGrassSpots.length >= 150 &&
        driftwoodSpots.length >= 36 &&
        coastalRockSpots.length >= 62 &&
        fallenLogSpots.length >= 27 &&
        deadTreeSpots.length >= 20 &&
        mushroomSpots.length >= 36 &&
        coralSpots.length >= 31 &&
        dinoFossilSpots.length >= 2
      ) {
        break;
      }
    }
  }

  // Two-ring volcanic talus collar + outer basalt & scorched dead trees anchoring the volcano
  let innerBasaltCount = 0;
  for (let i = 0; i < 120 && innerBasaltCount < 10; i++) {
    const ang = _hash01(i * 113 + 5) * Math.PI * 2.0;
    const dist = 1.75 + _hash01(i * 113 + 11) * 0.85;
    const bDir = _offsetTangentDir(VOLCANO_CENTER, dist, ang);
    const bDot = bDir.dot(VOLCANO_CENTER);
    if (bDot <= 0.985 || bDot >= 0.9965) continue;
    const bH = sampleTerrainHeight(bDir);
    if (bH <= 0.16) continue;
    if (_isFarEnough(volcanoBasaltSpots, bDir, minDotSat)) {
      volcanoBasaltSpots.push({ dir: bDir, h: bH, seed: 4800 + i, scaleMul: 0.62 + _hash01(i * 127 + 3) * 0.50 });
      innerBasaltCount++;
    }
  }
  let outerBasaltCount = 0;
  for (let i = 0; i < 180 && (outerBasaltCount < 8 || deadTreeSpots.length < 22); i++) {
    const ang = _hash01(i * 131 + 3) * Math.PI * 2.0;
    const dist = 2.65 + _hash01(i * 131 + 7) * 1.85;
    const bDir = _offsetTangentDir(VOLCANO_CENTER, dist, ang);
    const bDot = bDir.dot(VOLCANO_CENTER);
    if (bDot <= 0.976 || bDot >= 0.992) continue;
    const bH = sampleTerrainHeight(bDir);
    if (bH <= 0.16) continue;
    if (outerBasaltCount < 8 && _isFarEnough(volcanoBasaltSpots, bDir, minDotSat)) {
      volcanoBasaltSpots.push({ dir: bDir, h: bH, seed: 5000 + i, scaleMul: 0.72 + _hash01(i * 137 + 1) * 0.55 });
      outerBasaltCount++;
    } else if (deadTreeSpots.length < 22) {
      const tDist = 2.85 + _hash01(i * 131 + 13) * 1.95;
      const tDir = _offsetTangentDir(VOLCANO_CENTER, tDist, ang);
      const tDot = tDir.dot(VOLCANO_CENTER);
      const tH = sampleTerrainHeight(tDir);
      if (tDot < 0.987 && tH > 0.16 && _isFarEnough(deadTreeSpots, tDir, minDotTree)) {
        deadTreeSpots.push({ dir: tDir, h: tH, seed: 6000 + i, scaleMul: 0.75 + _hash01(i * 139 + 1) * 0.35 });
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

  const rawSolidObstacles = [
    ...dinoFossilSpots.map((s) => ({ dir: s.dir.clone(), radius: 0.95, kind: "dino_fossil" })),
    ...heroRockSpots.map((s) => ({ dir: s.dir.clone(), radius: 0.95, kind: "rock_outcrop" })),
    ...coastalRockSpots.map((s) => ({ dir: s.dir.clone(), radius: 0.70, kind: "coastal_rock" })),
    ...coastalPalmSpots.map((s) => ({ dir: s.dir.clone(), radius: 0.75, kind: "coastal_palm" })),
    ...treeSpots.filter((_, idx) => idx % 5 === 0).map((s) => ({ dir: s.dir.clone(), radius: 0.65, kind: "tree" })),
  ];
  // Guarantee walkable corridors between solid obstacles so large dinosaurs never get pinched
  const solidObstacles = [];
  for (let i = 0; i < rawSolidObstacles.length; i++) {
    const cand = rawSolidObstacles[i];
    let tooClose = false;
    for (let j = 0; j < solidObstacles.length; j++) {
      const kept = solidObstacles[j];
      const minCenterDist = cand.radius + kept.radius + 3.0;
      if (cand.dir.distanceTo(kept.dir) * PLANET_RADIUS < minCenterDist) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) solidObstacles.push(cand);
  }

  return {
    floraGroup,
    solidObstacles,
    treeSpots,
    undergrowthSpots,
    mossRockSpots,
    rockSpots,
    heroRockSpots,
    coastalPalmSpots,
    beachGrassSpots,
    driftwoodSpots,
    coastalRockSpots,
    deadTreeSpots,
    fallenLogSpots,
    dinoFossilSpots,
    mushroomSpots,
    coralSpots,
    volcanoBasaltSpots,
    placeholderTreeMeshes: [trunkMesh, canopyMesh, crownMesh, rockMesh],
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

  const cloudSpots = generateRandomCloudSpots(12, PLANET_RADIUS);
  const puffGeo = new THREE.PlaneGeometry(1, 1);
  const cloudMat = createSporeCloudMaterial(cloudTex);
  const cloudMesh = new THREE.InstancedMesh(puffGeo, cloudMat, cloudSpots.length);
  cloudMesh.count = cloudSpots.length;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < cloudSpots.length; i++) {
    const spot = cloudSpots[i];
    dummy.quaternion.identity();
    dummy.position.copy(spot.dir).multiplyScalar(spot.radius);
    dummy.scale.set(3.6 * spot.scale, 2.24 * spot.scale, 1.0);
    dummy.updateMatrix();
    cloudMesh.setMatrixAt(i, dummy.matrix);
  }
  cloudMesh.instanceMatrix.needsUpdate = true;
  cloudGroup.add(cloudMesh);

  const weatherSystem = new CloudWeatherSystem({
    cloudGroup,
    cloudSpots,
    planetRadius: PLANET_RADIUS,
    terrainAmp: TERRAIN_AMP,
    sampleTerrainHeight,
  });

  const cloudLoaderHandle = loadAndPopulate3DClouds(cloudGroup, cloudSpots, cloudMesh, (spotMaterials) => {
    weatherSystem.setCloudMaterials(spotMaterials);
  });

  return {
    cloudGroup,
    cloudMat,
    weatherSystem,
    dispose() {
      weatherSystem.dispose();
      cloudLoaderHandle.dispose();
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

  const albedoTex = _loadOfflineTexture("/assets/textures/custom_planet_albedo.jpg", true);
  const normalTex = _loadOfflineTexture("/assets/textures/custom_planet_normal.png", false);
  const cloudTex = _loadOfflineTexture("/assets/textures/spore_cloud_puff.png", true);
  const galaxyTex = _loadOfflineTexture("/assets/textures/spore_galaxy.png", true);

  // 1. High-detail uniform-triangle IcosahedronGeometry (zero polar pinching/stretching) + smooth analytical normals
  const terrainGeo = new THREE.IcosahedronGeometry(PLANET_RADIUS, 52);
  const posAttr = terrainGeo.attributes.position;
  const normAttr = terrainGeo.attributes.normal;
  const colors = new Float32Array(posAttr.count * 3);
  const lushWeights = new Float32Array(posAttr.count);
  const heights = new Float32Array(posAttr.count);
  const beachWeights = new Float32Array(posAttr.count);
  const volcanoWeights = new Float32Array(posAttr.count);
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
  const cVolcanoBasalt = new THREE.Color("#221b18");
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).normalize();
    const h = sampleTerrainHeight(v);
    heights[i] = h;
    beachWeights[i] = sampleBeachWeight(v);
    lushWeights[i] = sampleLushBiomeWeight(v);
    const vDot = THREE.MathUtils.clamp(v.dot(VOLCANO_CENTER), -1.0, 1.0);
    const vAng = Math.acos(vDot);
    const nOrg = 1.0 + 0.18 * Math.sin(v.x * 23.0 + v.y * 19.0) * Math.cos(v.z * 21.0);
    const rawVolcW = 1.0 - THREE.MathUtils.smoothstep(vAng * nOrg, 0.04, 0.28);
    const landMaskVolc = THREE.MathUtils.smoothstep(h, 0.08, 0.35) * (1.0 - THREE.MathUtils.clamp(beachWeights[i], 0, 1));
    volcanoWeights[i] = rawVolcW * landMaskVolc;
    const radius = PLANET_RADIUS + h * TERRAIN_AMP;
    posAttr.setXYZ(i, v.x * radius, v.y * radius, v.z * radius);

    // Deterministic biome mottling noise for fallback vertex colors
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
    if (beachWeights[i] > 0.05) {
      tmpColor.lerp(cSandLight, beachWeights[i] * 0.8);
    }
    if (volcanoWeights[i] > 0.01) {
      tmpColor.lerp(cVolcanoBasalt, volcanoWeights[i] * 0.85);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeo.setAttribute("aLush", new THREE.BufferAttribute(lushWeights, 1));
  terrainGeo.setAttribute("aHeight", new THREE.BufferAttribute(heights, 1));
  terrainGeo.setAttribute("aBeach", new THREE.BufferAttribute(beachWeights, 1));
  terrainGeo.setAttribute("aVolcano", new THREE.BufferAttribute(volcanoWeights, 1));

  // Smooth analytical surface normals across every vertex (eliminates flat-triangle faceting)
  const epsN = 0.012;
  const invEpsN = 1.0 / epsN;
  const slopeScale = TERRAIN_AMP / PLANET_RADIUS;
  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).normalize();
    const vx = v.x;
    const vy = v.y;
    const vz = v.z;
    const h0 = heights[i];

    // Tangent basis (t1, t2) without heap allocations
    let t1x, t1y, t1z;
    if (Math.abs(vy) < 0.9) {
      t1x = vz;
      t1y = 0.0;
      t1z = -vx;
    } else {
      t1x = 0.0;
      t1y = -vz;
      t1z = vy;
    }
    const t1Inv = 1.0 / Math.hypot(t1x, t1y, t1z);
    t1x *= t1Inv;
    t1y *= t1Inv;
    t1z *= t1Inv;

    const t2x = vy * t1z - vz * t1y;
    const t2y = vz * t1x - vx * t1z;
    const t2z = vx * t1y - vy * t1x;

    let p1x = vx + t1x * epsN;
    let p1y = vy + t1y * epsN;
    let p1z = vz + t1z * epsN;
    const p1Inv = 1.0 / Math.hypot(p1x, p1y, p1z);
    const dh1 = (_sampleTerrainHeightXYZ(p1x * p1Inv, p1y * p1Inv, p1z * p1Inv) - h0) * invEpsN;

    let p2x = vx + t2x * epsN;
    let p2y = vy + t2y * epsN;
    let p2z = vz + t2z * epsN;
    const p2Inv = 1.0 / Math.hypot(p2x, p2y, p2z);
    const dh2 = (_sampleTerrainHeightXYZ(p2x * p2Inv, p2y * p2Inv, p2z * p2Inv) - h0) * invEpsN;

    let nx = vx - (t1x * dh1 + t2x * dh2) * slopeScale;
    let ny = vy - (t1y * dh1 + t2y * dh2) * slopeScale;
    let nz = vz - (t1z * dh1 + t2z * dh2) * slopeScale;
    const nInv = 1.0 / Math.hypot(nx, ny, nz);
    normAttr.setXYZ(i, nx * nInv, ny * nInv, nz * nInv);
  }
  normAttr.needsUpdate = true;

  const terrainMat = createTriplanarPlanetMaterial(albedoTex, normalTex);
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.name = "spore-terrain";
  group.add(terrainMesh);

  // 2. Translucent deep dark-blue ocean on high-detail uniform icosahedron (zero polar pinching)
  const coastalSurf = generateCoastalSurfSections();
  const coastPosZ = [];
  const coastNegZ = [];
  const coastAll = [];

  for (let l = 0; l < coastalSurf.loops.length; l++) {
    const loop = coastalSurf.loops[l];
    const loopSecs = coastalSurf.sections.filter((s) => s.loopIndex === l);
    const totalLen = loop.totalLen;
    for (let pIdx = 0; pIdx < loop.points.length; pIdx++) {
      const pt = loop.points[pIdx];
      const s = loop.cumLen[pIdx];
      let surfMask = 0.0;
      let surfPhase = 0.0;
      for (let k = 0; k < loopSecs.length; k++) {
        const sec = loopSecs[k];
        const rel = (((s - sec.startS) % totalLen) + totalLen) % totalLen;
        if (rel <= sec.length) {
          const dEdge = Math.min(rel, sec.length - rel);
          const feather = Math.min(0.08, sec.length * 0.14);
          const m = THREE.MathUtils.smoothstep(dEdge, 0.0, feather);
          if (m > surfMask) {
            surfMask = m;
            surfPhase = sec.phaseOffset + s * 1.4;
          }
        }
      }
      const entry = { x: pt.x, y: pt.y, z: pt.z, surfMask, surfPhase };
      coastAll.push(entry);
      if (pt.z >= 0) coastPosZ.push(entry);
      else coastNegZ.push(entry);
    }
  }

  const oceanGeo = new THREE.IcosahedronGeometry(PLANET_RADIUS, 36);
  const oPos = oceanGeo.attributes.position;
  const oDepths = new Float32Array(oPos.count);
  const oShoreH = new Float32Array(oPos.count);
  const oSurfMask = new Float32Array(oPos.count);
  const oSurfPhase = new Float32Array(oPos.count);

  for (let i = 0; i < oPos.count; i++) {
    v.fromBufferAttribute(oPos, i).normalize();
    const h = sampleTerrainHeight(v);
    oDepths[i] = THREE.MathUtils.clamp(-h, 0.0, 1.0);
    oShoreH[i] = h;

    if (h > -0.22 && h < 0.12 && coastAll.length > 0) {
      const bucket = v.z >= 0 ? (coastPosZ.length > 0 ? coastPosZ : coastAll) : (coastNegZ.length > 0 ? coastNegZ : coastAll);
      let bestDot = -2.0;
      let bestEntry = null;
      for (let j = 0; j < bucket.length; j++) {
        const c = bucket[j];
        const d = v.x * c.x + v.y * c.y + v.z * c.z;
        if (d > bestDot) {
          bestDot = d;
          bestEntry = c;
        }
      }
      if (bestEntry) {
        oSurfMask[i] = bestEntry.surfMask;
        oSurfPhase[i] = bestEntry.surfPhase;
      }
    }
  }
  oceanGeo.setAttribute("aDepth", new THREE.BufferAttribute(oDepths, 1));
  oceanGeo.setAttribute("aShoreH", new THREE.BufferAttribute(oShoreH, 1));
  oceanGeo.setAttribute("aSurfMask", new THREE.BufferAttribute(oSurfMask, 1));
  oceanGeo.setAttribute("aSurfPhase", new THREE.BufferAttribute(oSurfPhase, 1));
  const oceanMat = createOceanMaterial();
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.name = "spore-ocean";
  group.add(oceanMesh);

  // 2a. Small ocean currents that spawn in random sea spots, flow naturally toward a coast, thin out, and restart elsewhere
  const CURRENT_COUNT = 7;
  const STREAKS_PER_CURRENT = 5;
  const OPEN_WAVE_COUNT = CURRENT_COUNT * STREAKS_PER_CURRENT;
  const openWaveGeo = new THREE.PlaneGeometry(1.0, 1.0, 12, 4);
  openWaveGeo.rotateX(-Math.PI / 2);
  const openWaveAlphas = new Float32Array(OPEN_WAVE_COUNT);
  const openWaveThins = new Float32Array(OPEN_WAVE_COUNT);
  const waveAlphaAttr = new THREE.InstancedBufferAttribute(openWaveAlphas, 1);
  const waveThinAttr = new THREE.InstancedBufferAttribute(openWaveThins, 1);
  openWaveGeo.setAttribute("aWaveAlpha", waveAlphaAttr);
  openWaveGeo.setAttribute("aWaveThin", waveThinAttr);

  const openWaveMat = createOpenOceanWaveMaterial();
  const openOceanWavesMesh = new THREE.InstancedMesh(openWaveGeo, openWaveMat, OPEN_WAVE_COUNT);
  openOceanWavesMesh.name = "spore-open-ocean-waves";
  openOceanWavesMesh.renderOrder = 3;
  openOceanWavesMesh.frustumCulled = false;
  group.add(openOceanWavesMesh);

  const openWaveBaseSeed = Math.floor(Math.random() * 1e9);
  const currentSlots = Array.from({ length: CURRENT_COUNT }, (_, cIdx) => {
    const r0 = _mulberry32(openWaveBaseSeed + cIdx * 977 + 13);
    const period = 11.0 + r0() * 5.0;
    const streaks = Array.from({ length: STREAKS_PER_CURRENT }, (_, k) => ({
      lag: k * 0.85 + r0() * 0.35,
      latOffset: (k - (STREAKS_PER_CURRENT - 1) * 0.5) * 0.016 + (r0() - 0.5) * 0.010,
      lengthMul: 0.78 + r0() * 0.44,
      widthMul: 0.76 + r0() * 0.40,
    }));
    return {
      period,
      offset: (cIdx / CURRENT_COUNT) * period + r0() * 1.4,
      activeDur: 8.0 + r0() * 3.5,
      cycleIdx: -1,
      dir0: new THREE.Vector3(0, 1, 0),
      fwd0: new THREE.Vector3(1, 0, 0),
      lat0: new THREE.Vector3(0, 0, 1),
      angSpeed: 0.024,
      curveRate: 0.0,
      baseLength: 1.85,
      baseWidth: 0.36,
      streaks,
    };
  });

  const _wDummy = new THREE.Object3D();
  const _wBasis = new THREE.Matrix4();
  const _wCurDir = new THREE.Vector3();
  const _wCurFwd = new THREE.Vector3();
  const _wRight = new THREE.Vector3();

  function _initOceanCurrentSlot(slot, cIdx, cycleIdx) {
    slot.cycleIdx = cycleIdx;
    const rand = _mulberry32(openWaveBaseSeed + cIdx * 1931 + cycleIdx * 7919 + 31);
    slot.angSpeed = 0.020 + rand() * 0.008;
    slot.curveRate = (rand() - 0.5) * 0.16;
    slot.baseLength = 1.65 + rand() * 0.75;
    slot.baseWidth = 0.30 + rand() * 0.14;

    // 1. Pick a random deep open-sea origin
    let found = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      const z = rand() * 2.0 - 1.0;
      const phi = rand() * Math.PI * 2.0;
      const rProj = Math.sqrt(Math.max(0.0, 1.0 - z * z));
      _wCurDir.set(Math.cos(phi) * rProj, z, Math.sin(phi) * rProj).normalize();
      if (_sampleTerrainHeightXYZ(_wCurDir.x, _wCurDir.y, _wCurDir.z) < -0.26) {
        slot.dir0.copy(_wCurDir);
        found = true;
        break;
      }
    }
    if (!found) {
      slot.dir0.set(0.75, 0.35, -0.55).normalize();
    }

    // 2. Find a nearby coastline target (preferring 0.22..0.85 rad away so current flows naturally toward that coast)
    let bestTarget = null;
    let bestScore = Infinity;
    if (coastAll.length > 0) {
      for (let j = 0; j < coastAll.length; j++) {
        const c = coastAll[j];
        const dot = Math.max(-1.0, Math.min(1.0, slot.dir0.x * c.x + slot.dir0.y * c.y + slot.dir0.z * c.z));
        const ang = Math.acos(dot);
        const penalty = ang < 0.22 ? (0.22 - ang) * 3.0 : ang > 0.85 ? (ang - 0.85) * 2.0 : 0.0;
        const score = ang + penalty;
        if (score < bestScore) {
          bestScore = score;
          bestTarget = c;
        }
      }
    }

    if (bestTarget) {
      const dot = slot.dir0.x * bestTarget.x + slot.dir0.y * bestTarget.y + slot.dir0.z * bestTarget.z;
      slot.fwd0
        .set(
          bestTarget.x - slot.dir0.x * dot,
          bestTarget.y - slot.dir0.y * dot,
          bestTarget.z - slot.dir0.z * dot
        )
        .normalize();
    } else {
      const ref = Math.abs(slot.dir0.y) < 0.9 ? UP_Y : new THREE.Vector3(1, 0, 0);
      slot.fwd0.crossVectors(ref, slot.dir0).normalize();
    }
    slot.lat0.crossVectors(slot.dir0, slot.fwd0).normalize();
  }

  function _hideWaveInstance(idx) {
    _wDummy.position.set(0, 0, 0);
    _wDummy.scale.setScalar(0);
    _wDummy.updateMatrix();
    openOceanWavesMesh.setMatrixAt(idx, _wDummy.matrix);
    openWaveAlphas[idx] = 0.0;
    openWaveThins[idx] = 0.0;
  }

  function _updateOpenOceanWaves(time) {
    for (let c = 0; c < CURRENT_COUNT; c++) {
      const slot = currentSlots[c];
      const tCycle = time + slot.offset;
      const cycleIdx = Math.floor(tCycle / slot.period);
      const localT = tCycle - cycleIdx * slot.period;

      if (slot.cycleIdx !== cycleIdx) {
        _initOceanCurrentSlot(slot, c, cycleIdx);
      }

      const streakDur = Math.max(2.6, slot.activeDur - 3.6);
      for (let k = 0; k < STREAKS_PER_CURRENT; k++) {
        const idx = c * STREAKS_PER_CURRENT + k;
        const streak = slot.streaks[k];
        const fT = localT - streak.lag;

        if (fT <= 0.0 || fT >= streakDur) {
          _hideWaveInstance(idx);
          continue;
        }

        const travelAng = slot.angSpeed * fT;
        const latAng = streak.latOffset + slot.curveRate * travelAng * travelAng;
        const cosA = Math.cos(travelAng);
        const sinA = Math.sin(travelAng);

        _wCurDir
          .copy(slot.dir0)
          .multiplyScalar(cosA)
          .addScaledVector(slot.fwd0, sinA)
          .addScaledVector(slot.lat0, latAng)
          .normalize();

        _wCurFwd
          .copy(slot.fwd0)
          .multiplyScalar(cosA)
          .addScaledVector(slot.dir0, -sinA)
          .addScaledVector(slot.lat0, 2.0 * slot.curveRate * travelAng);
        _wCurFwd.addScaledVector(_wCurDir, -_wCurFwd.dot(_wCurDir)).normalize();

        const h = _sampleTerrainHeightXYZ(_wCurDir.x, _wCurDir.y, _wCurDir.z);
        const coastClear = THREE.MathUtils.smoothstep(-h, 0.12, 0.28);
        if (coastClear <= 0.005) {
          _hideWaveInstance(idx);
          continue;
        }

        const p = fT / streakDur;
        const fadeIn = THREE.MathUtils.smoothstep(p, 0.0, 0.20);
        const fadeOut = 1.0 - THREE.MathUtils.smoothstep(p, 0.55, 1.0);
        const alpha = fadeIn * fadeOut * coastClear;

        if (alpha <= 0.005) {
          _hideWaveInstance(idx);
          continue;
        }

        const thin = Math.max(0.08, (0.22 + 0.78 * fadeOut) * (0.18 + 0.82 * coastClear));
        const curLen = slot.baseLength * streak.lengthMul * (0.45 + 0.55 * fadeIn * (0.35 + 0.65 * fadeOut) * (0.4 + 0.6 * coastClear));
        const curDepth = slot.baseWidth * streak.widthMul * thin;

        _wRight.crossVectors(_wCurDir, _wCurFwd).normalize();
        _wCurFwd.crossVectors(_wRight, _wCurDir).normalize();
        _wBasis.makeBasis(_wRight, _wCurDir, _wCurFwd);

        _wDummy.quaternion.setFromRotationMatrix(_wBasis);
        _wDummy.position.copy(_wCurDir).multiplyScalar(PLANET_RADIUS + 0.085);
        _wDummy.scale.set(curLen, 1.0, curDepth);
        _wDummy.updateMatrix();
        openOceanWavesMesh.setMatrixAt(idx, _wDummy.matrix);
        openWaveAlphas[idx] = alpha;
        openWaveThins[idx] = thin;
      }
    }
    openOceanWavesMesh.instanceMatrix.needsUpdate = true;
    waveAlphaAttr.needsUpdate = true;
    waveThinAttr.needsUpdate = true;
  }
  _updateOpenOceanWaves(0);

  // 2b. Elevated greenish crater lake inside Island C's natural crater
  const lakeRadialSegs = 40;
  const lakeAngSegs = 96;
  const lakeVertCount = (lakeRadialSegs + 1) * (lakeAngSegs + 1);
  const lakePos = new Float32Array(lakeVertCount * 3);
  const lakeNorm = new Float32Array(lakeVertCount * 3);
  const lakeDepths = new Float32Array(lakeVertCount);
  const lakeIndices = [];
  const lakeR = PLANET_RADIUS + CRATER_WATER_H * TERRAIN_AMP;
  const lakeMaxAng = CRATER_RADIUS_RAD * 1.24;
  const tmpDir = new THREE.Vector3();
  let lp = 0;
  for (let r = 0; r <= lakeRadialSegs; r++) {
    const ang = (r / lakeRadialSegs) * lakeMaxAng;
    const sinA = Math.sin(ang);
    const cosA = Math.cos(ang);
    for (let a = 0; a <= lakeAngSegs; a++) {
      const th = (a / lakeAngSegs) * Math.PI * 2.0;
      const cosT = Math.cos(th);
      const sinT = Math.sin(th);
      tmpDir
        .set(
          CRATER_CENTER.x * cosA + (CRATER_T1.x * cosT + CRATER_T2.x * sinT) * sinA,
          CRATER_CENTER.y * cosA + (CRATER_T1.y * cosT + CRATER_T2.y * sinT) * sinA,
          CRATER_CENTER.z * cosA + (CRATER_T1.z * cosT + CRATER_T2.z * sinT) * sinA
        )
        .normalize();
      const idx3 = lp * 3;
      lakePos[idx3] = tmpDir.x * lakeR;
      lakePos[idx3 + 1] = tmpDir.y * lakeR;
      lakePos[idx3 + 2] = tmpDir.z * lakeR;
      lakeNorm[idx3] = tmpDir.x;
      lakeNorm[idx3 + 1] = tmpDir.y;
      lakeNorm[idx3 + 2] = tmpDir.z;
      const craterU = sampleCraterNormalizedDist(tmpDir);
      lakeDepths[lp] =
        craterU > 1.06 ? 0.0 : THREE.MathUtils.clamp((CRATER_WATER_H - sampleTerrainHeight(tmpDir)) / 0.28, 0.0, 1.0);
      lp++;
    }
  }
  for (let r = 0; r < lakeRadialSegs; r++) {
    for (let a = 0; a < lakeAngSegs; a++) {
      const i0 = r * (lakeAngSegs + 1) + a;
      const i1 = i0 + 1;
      const i2 = i0 + (lakeAngSegs + 1);
      const i3 = i2 + 1;
      lakeIndices.push(i0, i2, i1, i1, i2, i3);
    }
  }
  const craterLakeGeo = new THREE.BufferGeometry();
  craterLakeGeo.setAttribute("position", new THREE.BufferAttribute(lakePos, 3));
  craterLakeGeo.setAttribute("normal", new THREE.BufferAttribute(lakeNorm, 3));
  craterLakeGeo.setAttribute("aLakeDepth", new THREE.BufferAttribute(lakeDepths, 1));
  craterLakeGeo.setIndex(lakeIndices);
  const craterLakeMat = createCraterLakeMaterial();
  const craterLakeMesh = new THREE.Mesh(craterLakeGeo, craterLakeMat);
  craterLakeMesh.name = "spore-crater-lake";
  group.add(craterLakeMesh);

  // 2c. Simmering primordial soup bubbles that rise and fade out smoothly (no pop rings)
  const BUBBLE_COUNT = 18;
  const bubbleGeo = new THREE.SphereGeometry(1, 14, 10);
  const bubbleAlphas = new Float32Array(BUBBLE_COUNT);
  const bubbleAlphaAttr = new THREE.InstancedBufferAttribute(bubbleAlphas, 1);
  bubbleGeo.setAttribute("aBubbleAlpha", bubbleAlphaAttr);

  const bubbleMat = new THREE.MeshStandardMaterial({
    color: "#7ae8d4",
    emissive: "#165c58",
    emissiveIntensity: 0.52,
    roughness: 0.12,
    metalness: 0.04,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  bubbleMat.customProgramCacheKey = () => "primordial-bubble-alpha-v1";
  bubbleMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aBubbleAlpha;\nvarying float vBubbleAlpha;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBubbleAlpha = aBubbleAlpha;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vBubbleAlpha;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vBubbleAlpha;");
  };
  const craterBubblesMesh = new THREE.InstancedMesh(bubbleGeo, bubbleMat, BUBBLE_COUNT);
  craterBubblesMesh.name = "primordial-soup-bubbles";
  craterBubblesMesh.renderOrder = 4;
  group.add(craterBubblesMesh);

  const _bDummy = new THREE.Object3D();
  const _bQuat = new THREE.Quaternion();
  const _bDir = new THREE.Vector3();

  function _updateCraterBubbles(time) {
    for (let i = 0; i < BUBBLE_COUNT; i++) {
      const period = 6.5 + _hash01(i * 13 + 7) * 7.5;
      const offset = _hash01(i * 17 + 3) * period;
      const activeDur = 2.8 + _hash01(i * 19 + 5) * 2.4;
      const tCycle = time + offset;
      const cycleIdx = Math.floor(tCycle / period);
      const localT = tCycle - cycleIdx * period;

      // Pick deterministic crater-interior spot for this bubble cycle
      _bDir.copy(CRATER_CENTER);
      for (let attempt = 0; attempt < 10; attempt++) {
        const seedBase = i * 37 + cycleIdx * 101 + attempt * 13;
        const ang = _hash01(seedBase + 1) * Math.PI * 2.0;
        const rad = Math.sqrt(_hash01(seedBase + 2)) * CRATER_RADIUS_RAD * 0.80;
        const cand = CRATER_CENTER.clone()
          .addScaledVector(CRATER_T1, Math.cos(ang) * rad)
          .addScaledVector(CRATER_T2, Math.sin(ang) * rad)
          .normalize();
        if (sampleCraterNormalizedDist(cand) < 0.85) {
          _bDir.copy(cand);
          break;
        }
      }

      const maxR = 0.07 + Math.pow(_hash01(i * 31 + cycleIdx * 11 + 5), 1.6) * 0.21;
      _bQuat.setFromUnitVectors(UP_Y, _bDir);

      if (localT < activeDur) {
        const p = localT / activeDur;
        let curR = lakeR;
        let sxz = 0;
        let sy = 0;
        let alpha = 0;
        if (p < 0.22) {
          const k = p / 0.22;
          const ease = k * (2 - k);
          curR = lakeR - 0.14 + (0.14 + maxR * 0.32) * ease;
          sxz = maxR * ease * 1.04;
          sy = maxR * ease * 0.85;
          alpha = THREE.MathUtils.smoothstep(p, 0.0, 0.22);
        } else if (p < 0.62) {
          curR = lakeR + maxR * 0.32;
          sxz = maxR * 1.06;
          sy = maxR * (0.78 + 0.07 * Math.sin(time * 4.5 + i));
          alpha = 1.0;
        } else {
          const fadeT = (p - 0.62) / 0.38;
          const gentleGrow = 1.0 + 0.08 * fadeT;
          curR = lakeR + maxR * 0.32;
          sxz = maxR * 1.06 * gentleGrow;
          sy = maxR * (0.78 + 0.05 * Math.sin(time * 4.5 + i)) * gentleGrow;
          alpha = Math.pow(Math.max(0, 1.0 - fadeT), 1.5);
        }
        _bDummy.quaternion.copy(_bQuat);
        _bDummy.position.copy(_bDir).multiplyScalar(curR);
        _bDummy.scale.set(sxz, sy, sxz);
        _bDummy.updateMatrix();
        craterBubblesMesh.setMatrixAt(i, _bDummy.matrix);
        bubbleAlphas[i] = alpha;
      } else {
        _bDummy.position.copy(_bDir).multiplyScalar(lakeR);
        _bDummy.scale.setScalar(0);
        _bDummy.updateMatrix();
        craterBubblesMesh.setMatrixAt(i, _bDummy.matrix);
        bubbleAlphas[i] = 0;
      }
    }
    craterBubblesMesh.instanceMatrix.needsUpdate = true;
    bubbleAlphaAttr.needsUpdate = true;
  }
  _updateCraterBubbles(0);

  // 3. Delicate semi-transparent atmosphere enclosing all 3D clouds and flying dinosaurs (no glowing white halo)
  const atmoGeo = new THREE.SphereGeometry(PLANET_RADIUS + 11.2, 64, 48);
  const atmoMat = createAtmosphereMaterial();
  const atmosphereMesh = new THREE.Mesh(atmoGeo, atmoMat);
  atmosphereMesh.name = "spore-atmosphere";
  group.add(atmosphereMesh);

  // 3b. Local nocturnal point lights for Volcano crater and Primordial Broth
  const volcanoNightLight = new THREE.PointLight("#ff6824", 0, 16, 1.4);
  volcanoNightLight.position
    .copy(VOLCANO_CENTER)
    .multiplyScalar(PLANET_RADIUS + sampleTerrainHeight(VOLCANO_CENTER) * TERRAIN_AMP + 2.85);
  group.add(volcanoNightLight);

  const brothNightLight = new THREE.PointLight("#22e6c2", 0, 18, 1.4);
  brothNightLight.position
    .copy(CRATER_CENTER)
    .multiplyScalar(PLANET_RADIUS + CRATER_WATER_H * TERRAIN_AMP + 1.85);
  group.add(brothNightLight);

  // 3c. Nocturnal polar aurora curtains (custom BufferGeometry ribbons, never Ring/TorusGeometry)
  const auroraMat = createPolarAuroraMaterial();
  const auroraGroup = new THREE.Group();
  auroraGroup.name = "polar-auroras";
  const auroraGeos = [];
  const auroraSpecs = [
    { poleSign: 1, baseColat: 0.17, waveAmp: 0.028, waveFreq: 3, phase: 0.4, rMin: PLANET_RADIUS + 9.85, rMax: PLANET_RADIUS + 10.85 },
    { poleSign: 1, baseColat: 0.24, waveAmp: 0.022, waveFreq: 4, phase: 1.9, rMin: PLANET_RADIUS + 9.95, rMax: PLANET_RADIUS + 10.95 },
    { poleSign: -1, baseColat: 0.17, waveAmp: 0.028, waveFreq: 3, phase: 1.1, rMin: PLANET_RADIUS + 9.85, rMax: PLANET_RADIUS + 10.85 },
    { poleSign: -1, baseColat: 0.24, waveAmp: 0.022, waveFreq: 4, phase: 2.6, rMin: PLANET_RADIUS + 9.95, rMax: PLANET_RADIUS + 10.95 },
  ];
  for (const spec of auroraSpecs) {
    const segs = 72;
    const vCount = (segs + 1) * 2;
    const pos = new Float32Array(vCount * 3);
    const norm = new Float32Array(vCount * 3);
    const uvs = new Float32Array(vCount * 2);
    const indices = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const theta = u * Math.PI * 2.0;
      const colat = spec.baseColat + spec.waveAmp * Math.sin(theta * spec.waveFreq + spec.phase);
      const sinC = Math.sin(colat);
      const cosC = Math.cos(colat);
      const dx = sinC * Math.cos(theta);
      const dy = spec.poleSign * cosC;
      const dz = sinC * Math.sin(theta);
      for (let row = 0; row < 2; row++) {
        const idx = i * 2 + row;
        const rad = row === 0 ? spec.rMin : spec.rMax;
        pos[idx * 3] = dx * rad;
        pos[idx * 3 + 1] = dy * rad;
        pos[idx * 3 + 2] = dz * rad;
        norm[idx * 3] = dx;
        norm[idx * 3 + 1] = dy;
        norm[idx * 3 + 2] = dz;
        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = row;
      }
      if (i < segs) {
        const b0 = i * 2;
        const t0 = b0 + 1;
        const b1 = b0 + 2;
        const t1 = b0 + 3;
        indices.push(b0, b1, t0, t0, b1, t1);
      }
    }
    const aGeo = new THREE.BufferGeometry();
    aGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    aGeo.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
    aGeo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    aGeo.setIndex(indices);
    auroraGeos.push(aGeo);
    const aMesh = new THREE.Mesh(aGeo, auroraMat);
    aMesh.renderOrder = 6;
    auroraGroup.add(aMesh);
  }
  group.add(auroraGroup);

  // 4. Radial miniature Spore trees & boulders + async 3D Sketchfab prehistoric flora (8 species)
  const flora = _buildMiniatureFloraGroup();
  const floraLoaderHandle = loadAndPopulatePrehistoricFlora(
    flora.floraGroup,
    {
      treeSpots: flora.treeSpots,
      undergrowthSpots: flora.undergrowthSpots,
      mossRockSpots: flora.mossRockSpots,
      inlandRockSpots: flora.rockSpots,
      heroRockSpots: flora.heroRockSpots,
      coastalPalmSpots: flora.coastalPalmSpots,
      beachGrassSpots: flora.beachGrassSpots,
      driftwoodSpots: flora.driftwoodSpots,
      coastalRockSpots: flora.coastalRockSpots,
      deadTreeSpots: flora.deadTreeSpots,
      fallenLogSpots: flora.fallenLogSpots,
      dinoFossilSpots: flora.dinoFossilSpots,
      mushroomSpots: flora.mushroomSpots,
      coralSpots: flora.coralSpots,
      volcanoBasaltSpots: flora.volcanoBasaltSpots,
    },
    (dir) => PLANET_RADIUS + sampleTerrainHeight(dir) * TERRAIN_AMP,
    flora.placeholderTreeMeshes
  );
  group.add(flora.floraGroup);

  // 4b. Nocturnal forest fireflies (30% fewer, clustered naturally around tree groves)
  const MAX_FIREFLIES = 98;
  const allTrees = flora.treeSpots || [];
  const clusteredTrees = allTrees.filter((t) => {
    let nbrs = 0;
    for (let j = 0; j < allTrees.length; j++) {
      if (allTrees[j] !== t && t.dir.dot(allTrees[j].dir) > 0.992) {
        nbrs++;
        if (nbrs >= 2) return true;
      }
    }
    return false;
  });
  const hostTrees = clusteredTrees.length > 0 ? clusteredTrees : allTrees;
  const fireflyPositions = [];
  const fireflyNormals = [];
  const fireflySeeds = [];
  if (hostTrees.length > 0) {
    const stride = 7;
    for (let k = 0; k < hostTrees.length * 2 && fireflyPositions.length < MAX_FIREFLIES * 3; k++) {
      const idx = (k * stride) % hostTrees.length;
      const host = hostTrees[idx];
      const seedBase = k * 37 + idx * 13;
      const dist = 0.25 + _hash01(seedBase + 1) * 0.90;
      const ang = _hash01(seedBase + 2) * Math.PI * 2.0;
      const ffDir = _offsetTangentDir(host.dir, dist, ang);
      const h = sampleTerrainHeight(ffDir);
      if (h <= 0.11) continue;
      if (sampleCraterNormalizedDist(ffDir) <= 1.15) continue;
      if (ffDir.dot(VOLCANO_CENTER) >= 0.94) continue;
      const alt = PLANET_RADIUS + h * TERRAIN_AMP + 0.48 + _hash01(seedBase + 3) * 0.95;
      fireflyPositions.push(ffDir.x * alt, ffDir.y * alt, ffDir.z * alt);
      fireflyNormals.push(ffDir.x, ffDir.y, ffDir.z);
      fireflySeeds.push(
        _hash01(seedBase + 5),
        _hash01(seedBase + 7),
        0.72 + _hash01(seedBase + 11) * 0.56
      );
    }
  }
  const firefliesGeo = new THREE.BufferGeometry();
  firefliesGeo.setAttribute("position", new THREE.Float32BufferAttribute(fireflyPositions, 3));
  firefliesGeo.setAttribute("aNormal", new THREE.Float32BufferAttribute(fireflyNormals, 3));
  firefliesGeo.setAttribute("aSeed", new THREE.Float32BufferAttribute(fireflySeeds, 3));
  const firefliesMat = createForestFireflyMaterial();
  if (typeof window !== "undefined" && firefliesMat.uniforms?.uPixelRatio) {
    firefliesMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
  }
  const firefliesMesh = new THREE.Points(firefliesGeo, firefliesMat);
  firefliesMesh.name = "forest-fireflies";
  firefliesMesh.renderOrder = 5;
  group.add(firefliesMesh);

  // 5. 12 randomly scattered 3D Sketchfab clouds
  const clouds = _buildSporeCloudsGroup(cloudTex);
  group.add(clouds.cloudGroup);

  // 5b. Small realistic volcano on Continent B rocky highland
  const volcanoCtrl = createVolcanoController({
    planetRadius: PLANET_RADIUS,
    terrainAmp: TERRAIN_AMP,
    sampleTerrainHeight,
  });
  group.add(volcanoCtrl.group);
  const volcObs = volcanoCtrl.obstacle;
  for (let i = flora.solidObstacles.length - 1; i >= 0; i--) {
    const obs = flora.solidObstacles[i];
    if (obs.dir.distanceTo(volcObs.dir) * PLANET_RADIUS < obs.radius + volcObs.radius + 3.0) {
      flora.solidObstacles.splice(i, 1);
    }
  }
  flora.solidObstacles.push(volcObs);

  // 6. Diagonal Milky Way galactic nebula & star clusters (NO rings)
  const galaxy = _buildGalacticBackdropGroup(galaxyTex);
  group.add(galaxy.galaxyGroup);

  // 7. Primordial soup microbes inside Island C's crater (6 Sketchfab bacteria/cell GLBs + fallback InstancedMesh)
  const microbeGroup = new THREE.Group();
  microbeGroup.name = "primordial-soup-microbes";
  group.add(microbeGroup);
  const soupCtrl = createPrimordialSoupController(microbeGroup, {
    center: CRATER_CENTER,
    t1: CRATER_T1,
    t2: CRATER_T2,
    radiusRad: CRATER_RADIUS_RAD,
    waterRadius: PLANET_RADIUS + CRATER_WATER_H * TERRAIN_AMP,
    sampleCraterNormalizedDist,
  });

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
    group.add(planktonMesh);
    soupCtrl.rebuild(planktonData, planktonMesh);
    return planktonMesh;
  }

  rebuildPlankton(planktonList);
  let lastWeatherTime = null;
  const _defaultSunDir = new THREE.Vector3(0.62, 0.52, 0.58).normalize();

  return {
    group,
    terrainMesh,
    oceanMesh,
    openOceanWavesMesh,
    coastalSurf: {
      totalCoastLen: coastalSurf.totalCoastLen,
      activeFraction: coastalSurf.activeFraction,
      sections: coastalSurf.sections,
    },
    craterLakeMesh,
    craterBubblesMesh,
    atmosphereMesh,
    volcanoNightLight,
    brothNightLight,
    auroraGroup,
    firefliesMesh,
    floraGroup: flora.floraGroup,
    microbeGroup,
    craterWorldCenter: CRATER_CENTER.clone().multiplyScalar(PLANET_RADIUS + CRATER_WATER_H * TERRAIN_AMP),
    solidObstacles: flora.solidObstacles,
    cloudGroup: clouds.cloudGroup,
    galaxyGroup: galaxy.galaxyGroup,
    volcanoGroup: volcanoCtrl.group,
    volcanoCenter: VOLCANO_CENTER,
    getWeatherState() {
      return clouds.weatherSystem.getWeatherState();
    },
    get planktonMesh() {
      return planktonMesh;
    },
    rebuildPlankton,
    update(time, swimmers = [], sunDir = null) {
      const effectiveSun = sunDir || _defaultSunDir;
      if (sunDir) {
        if (oceanMat.uniforms?.uSunDir) oceanMat.uniforms.uSunDir.value.copy(sunDir);
        if (openWaveMat.uniforms?.uSunDir) openWaveMat.uniforms.uSunDir.value.copy(sunDir);
        if (craterLakeMat.uniforms?.uSunDir) craterLakeMat.uniforms.uSunDir.value.copy(sunDir);
        if (atmoMat.uniforms?.uSunDir) atmoMat.uniforms.uSunDir.value.copy(sunDir);
        if (clouds.cloudMat.uniforms?.uSunDir) clouds.cloudMat.uniforms.uSunDir.value.copy(sunDir);
      }
      if (auroraMat.uniforms?.uSunDir) auroraMat.uniforms.uSunDir.value.copy(effectiveSun);
      if (firefliesMat.uniforms?.uSunDir) firefliesMat.uniforms.uSunDir.value.copy(effectiveSun);
      if (auroraMat.uniforms?.uTime) auroraMat.uniforms.uTime.value = time;
      if (firefliesMat.uniforms?.uTime) firefliesMat.uniforms.uTime.value = time;

      const volcNight = 1.0 - THREE.MathUtils.smoothstep(VOLCANO_CENTER.dot(effectiveSun), -0.25, 0.22);
      const volcFlicker = 0.84 + 0.16 * Math.sin(time * 2.3) * Math.cos(time * 1.45 + 0.7);
      volcanoNightLight.intensity = (0.12 + 7.2 * volcNight) * volcFlicker;

      const brothNight = 1.0 - THREE.MathUtils.smoothstep(CRATER_CENTER.dot(effectiveSun), -0.25, 0.22);
      const brothPulse = 0.86 + 0.14 * Math.sin(time * 1.15 + 0.4);
      brothNightLight.intensity = 6.2 * brothNight * brothPulse;

      const auroraRarity = sampleAuroraRarity(time);
      if (auroraMat.uniforms?.uRarity) auroraMat.uniforms.uRarity.value = auroraRarity;
      auroraGroup.visible = auroraRarity > 0.005;
      if (oceanMat.uniforms?.uTime) oceanMat.uniforms.uTime.value = time;
      if (openWaveMat.uniforms?.uTime) openWaveMat.uniforms.uTime.value = time;
      _updateOpenOceanWaves(time);
      if (craterLakeMat.uniforms?.uTime) craterLakeMat.uniforms.uTime.value = time;
      if (oceanMat.uniforms?.uSwimmerPos && oceanMat.uniforms?.uSwimmerFwd) {
        const posArr = oceanMat.uniforms.uSwimmerPos.value;
        const fwdArr = oceanMat.uniforms.uSwimmerFwd.value;
        const n = Math.min(posArr.length, swimmers.length);
        for (let i = 0; i < posArr.length; i++) {
          if (i < n) {
            const s = swimmers[i];
            posArr[i].set(s.dir.x, s.dir.y, s.dir.z, s.intensity ?? 1.0);
            fwdArr[i].set(s.forward.x, s.forward.y, s.forward.z, s.scale ?? 1.0);
          } else {
            posArr[i].set(0, 1, 0, 0);
          }
        }
      }
      if (atmoMat.uniforms?.uTime) atmoMat.uniforms.uTime.value = time;
      if (clouds.cloudMat.uniforms?.uTime) clouds.cloudMat.uniforms.uTime.value = time;
      if (galaxy.nebulaMat.uniforms?.uTime) galaxy.nebulaMat.uniforms.uTime.value = time;

      clouds.cloudGroup.rotation.y = time * 0.016;
      clouds.cloudGroup.rotation.x = Math.sin(time * 0.05) * 0.025;
      clouds.cloudGroup.updateMatrixWorld();
      const weatherDt = lastWeatherTime === null ? 0.016 : Math.min(0.05, Math.max(0, time - lastWeatherTime));
      lastWeatherTime = time;
      clouds.weatherSystem.update(weatherDt, time);
      volcanoCtrl.update(weatherDt, time);

      soupCtrl.update(time, planktonMesh);
      _updateCraterBubbles(time);
      if (craterLakeMat.uniforms?.uMicrobePos && craterLakeMat.uniforms?.uMicrobeFwd) {
        const mPosArr = craterLakeMat.uniforms.uMicrobePos.value;
        const mFwdArr = craterLakeMat.uniforms.uMicrobeFwd.value;
        const mSwimmers = soupCtrl.getSwimmers();
        const mn = Math.min(mPosArr.length, mSwimmers.length);
        for (let i = 0; i < mPosArr.length; i++) {
          if (i < mn) {
            const s = mSwimmers[i];
            mPosArr[i].set(s.dir.x, s.dir.y, s.dir.z, s.intensity ?? 1.0);
            mFwdArr[i].set(s.forward.x, s.forward.y, s.forward.z, s.scale ?? 0.28);
          } else {
            mPosArr[i].set(0, 1, 0, 0);
          }
        }
      }
    },
    dispose() {
      terrainGeo.dispose();
      terrainMat.dispose();
      if (albedoTex) albedoTex.dispose();
      if (normalTex) normalTex.dispose();
      if (cloudTex) cloudTex.dispose();
      if (galaxyTex) galaxyTex.dispose();
      oceanGeo.dispose();
      oceanMat.dispose();
      openWaveGeo.dispose();
      openWaveMat.dispose();
      openOceanWavesMesh.dispose();
      craterLakeGeo.dispose();
      craterLakeMat.dispose();
      bubbleGeo.dispose();
      bubbleMat.dispose();
      craterBubblesMesh.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
      for (const aGeo of auroraGeos) aGeo.dispose();
      auroraMat.dispose();
      firefliesGeo.dispose();
      firefliesMat.dispose();
      floraLoaderHandle.dispose();
      flora.dispose();
      clouds.dispose();
      volcanoCtrl.dispose();
      galaxy.dispose();
      soupCtrl.dispose();
      planktonGeo.dispose();
      planktonMat.dispose();
      if (planktonMesh) planktonMesh.dispose();
    },
  };
}
