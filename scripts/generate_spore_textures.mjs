#!/usr/bin/env node
/**
 * Zero-dependency offline 2K painterly Spore-style texture baker for Primordial Planet.
 * Bakes 5 PNG assets into web/assets/textures/ aligned pixel-for-pixel with
 * THREE.SphereGeometry(PLANET_RADIUS, 128, 96) and sampleTerrainHeight(unitDir).
 *
 * Pure primordial nature only (no cities, huts, or planetary rings).
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import {
  VOLCANO_SITES,
  sampleTerrainGradient,
  sampleTerrainHeight,
} from "../web/src/planet.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "web", "assets", "textures");

// Precompute CRC32 table for fast PNG encoding
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

function writePng(filePath, width, height, channels, pixelData) {
  const stride = width * channels;
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0 (None)
    pixelData.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = channels === 4 ? 6 : 2; // 6=RGBA, 2=RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const out = Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, out);
  return out.length;
}

// Fast deterministic 3D value noise & fBM (zero seams on sphere)
function hash3(ix, iy, iz) {
  let n = (ix * 374761393 + iy * 668265263 + iz * 2147483647) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function noise3(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const fz = smooth(z - iz);

  const c000 = hash3(ix, iy, iz);
  const c100 = hash3(ix + 1, iy, iz);
  const c010 = hash3(ix, iy + 1, iz);
  const c110 = hash3(ix + 1, iy + 1, iz);
  const c001 = hash3(ix, iy, iz + 1);
  const c101 = hash3(ix + 1, iy, iz + 1);
  const c011 = hash3(ix, iy + 1, iz + 1);
  const c111 = hash3(ix + 1, iy + 1, iz + 1);

  const x00 = lerp(c000, c100, fx);
  const x10 = lerp(c010, c110, fx);
  const x01 = lerp(c001, c101, fx);
  const x11 = lerp(c011, c111, fx);
  return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz);
}

function fbm3(x, y, z, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise3(x * freq, y * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return val / norm;
}

function hash2(ix, iy) {
  let n = (ix * 374761393 + iy * 668265263) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function noise2(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  return lerp(
    lerp(hash2(ix, iy), hash2(ix + 1, iy), fx),
    lerp(hash2(ix, iy + 1), hash2(ix + 1, iy + 1), fx),
    fy
  );
}

function fbm2(x, y, octaves = 5) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise2(x * freq, y * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return val / norm;
}

function mixRgb(a, b, t) {
  const k = clamp(t, 0, 1);
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

// Precompute tangent basis for each volcano site for radial erosion gullies
const VOLCANO_BASES = VOLCANO_SITES.map((site) => {
  const ref = Math.abs(site.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(ref, site).normalize();
  const v = new THREE.Vector3().crossVectors(site, u).normalize();
  return { site, u, v };
});

function uvPixelToDir(px, py, width, height, out) {
  const u = (px + 0.5) / width;
  const phi = u * Math.PI * 2.0;
  const theta = ((py + 0.5) / height) * Math.PI;
  const sinT = Math.sin(theta);
  out.set(-Math.cos(phi) * sinT, Math.cos(theta), Math.sin(phi) * sinT);
  return { phi, theta };
}

function evaluateSurfaceSample(dir) {
  const h = sampleTerrainHeight(dir);
  const slope = sampleTerrainGradient(dir, 0.024).length();

  const x = dir.x;
  const y = dir.y;
  const z = dir.z;

  const macro = fbm3(x * 4.5 + 3.1, y * 4.5 - 1.7, z * 4.5 + 2.4, 4);
  const mottle = fbm3(x * 11.5 - 2.3, y * 11.5 + 4.8, z * 11.5 - 1.1, 3);
  const fine = fbm3(x * 36.0 + 7.2, y * 36.0 - 5.4, z * 36.0 + 3.9, 3);
  const clover = noise3(x * 92.0 + 1.3, y * 92.0 - 2.7, z * 92.0 + 4.1);
  const clearingNoise = fbm3(x * 6.2 - 4.1, y * 6.2 + 2.9, z * 6.2 - 5.3, 3);

  // Check proximity to volcanic cones
  let bestVolcDot = -1;
  let bestVolc = null;
  for (const vb of VOLCANO_BASES) {
    const d = x * vb.site.x + y * vb.site.y + z * vb.site.z;
    if (d > bestVolcDot) {
      bestVolcDot = d;
      bestVolc = vb;
    }
  }

  let col;
  let microHeight = h;
  let rough = 0.85;

  if (h < -0.02) {
    // Deep-to-shallow cerulean seabed
    const t = Math.pow(clamp((h + 1.0) / 0.98, 0, 1), 1.45);
    col = mixRgb([18, 66, 152], [44, 132, 206], t);
    col = mixRgb(col, [32, 108, 186], macro * 0.22);
    microHeight = h + (macro - 0.5) * 0.02;
    rough = 0.55;
  } else if (h < 0.055) {
    // Crisp shoreline foam -> warm creamy-gold beach
    const t = (h + 0.02) / 0.075;
    const sand = mixRgb([217, 182, 92], [235, 215, 148], 0.4 + 0.45 * macro);
    const foamMask = 1.0 - smoothstep(0.0, 0.24, t + (mottle - 0.5) * 0.08);
    col = mixRgb(sand, [232, 246, 255], foamMask * 0.88);
    if (t > 0.72) {
      col = mixRgb(col, [127, 188, 46], smoothstep(0.72, 1.0, t) * 0.55);
    }
    microHeight = h + fine * 0.014;
    rough = lerp(0.52, 0.78, t);
  } else {
    // Base lush Spore grassland
    const grassDeep = [58, 101, 19];
    const grassMid = [106, 165, 35];
    const grassBright = [127, 188, 46];
    const heightT = smoothstep(0.055, 0.42, h);
    col = mixRgb(grassBright, grassMid, clamp(heightT * 0.6 + macro * 0.55, 0, 1));
    col = mixRgb(col, grassDeep, smoothstep(0.52, 0.88, mottle) * 0.55);

    // Clustered tiny pale-lime clover/foliage speckles (Spore meadow look)
    const clusterGate = smoothstep(0.46, 0.72, mottle);
    const speckleMask = smoothstep(0.68, 0.86, clover) * clusterGate;
    col = mixRgb(col, [202, 232, 134], speckleMask * 0.85);

    microHeight = h + (mottle - 0.5) * 0.018 + (fine - 0.5) * 0.012;
    rough = 0.86;

    // Natural tan/beige dirt clearings on flat mid-elevation meadows (PURE NATURE - NO CITIES)
    if (h > 0.13 && h < 0.37 && slope < 0.58) {
      const dirtRim = smoothstep(0.56, 0.62, clearingNoise);
      const dirtCore = smoothstep(0.60, 0.67, clearingNoise);
      const dirtCol = mixRgb([174, 153, 117], [187, 167, 132], fine);
      col = mixRgb(col, [94, 118, 36], dirtRim * (1.0 - dirtCore) * 0.65);
      col = mixRgb(col, dirtCol, dirtCore * 0.92);
      rough = lerp(rough, 0.92, dirtCore);
      microHeight -= dirtCore * 0.015;
    }

    // Smooth golden sandstone escarpment cliffs ONLY on genuinely steep slopes (keep lush green dominant)
    const cliffSlope = smoothstep(0.95, 1.38, slope);
    const cliffMask = clamp(cliffSlope * 0.92, 0, 1) * (1.0 - smoothstep(0.50, 0.68, h));
    if (cliffMask > 0.02) {
      const sandstone = mixRgb([198, 148, 56], [228, 190, 88], macro * 0.65 + fine * 0.35);
      const crease = [88, 72, 34];
      const creaseMask = smoothstep(0.55, 0.85, mottle) * smoothstep(0.98, 1.40, slope);
      const cliffCol = mixRgb(sandstone, crease, creaseMask * 0.45);
      col = mixRgb(col, cliffCol, cliffMask);
      microHeight += cliffMask * (fine - 0.5) * 0.025;
      rough = lerp(rough, 0.78, cliffMask);
    }

    // High plateau warm golden-ochre cap
    if (h > 0.38) {
      const platT = smoothstep(0.38, 0.58, h);
      const plateauCol = mixRgb([178, 134, 62], [206, 168, 92], mottle * 0.6 + fine * 0.4);
      col = mixRgb(col, plateauCol, platT * 0.72);
    }

    // Compact 3D volcanic cones with radial dark erosion gullies & terracotta-orange caldera rim
    if (bestVolcDot > 0.945 && h > 0.08) {
      const cone = (bestVolcDot - 0.945) / 0.055;
      const du = x * bestVolc.u.x + y * bestVolc.u.y + z * bestVolc.u.z;
      const dv = x * bestVolc.v.x + y * bestVolc.v.y + z * bestVolc.v.z;
      const az = Math.atan2(dv, du);
      const gullyWave = Math.sin(az * 12.0 + mottle * 3.2 + cone * 2.2);
      const gully = smoothstep(0.15, 0.85, -gullyWave) * smoothstep(0.05, 0.45, cone) * (1.0 - smoothstep(0.75, 0.95, cone));

      const slopeCol = mixRgb([60, 90, 28], [92, 74, 42], smoothstep(0.15, 0.7, cone));
      const coneCol = mixRgb(slopeCol, [46, 33, 24], gully * 0.82);
      const rimMask = smoothstep(0.58, 0.78, cone) * (1.0 - smoothstep(0.84, 0.96, cone));
      const calderaGlow = mixRgb([207, 92, 40], [232, 127, 60], fine);
      const craterCore = smoothstep(0.86, 0.96, cone);

      let volcFinal = mixRgb(coneCol, calderaGlow, rimMask * 0.92);
      volcFinal = mixRgb(volcFinal, [58, 37, 28], craterCore * 0.9);
      const volcBlend = smoothstep(0.0, 0.25, cone);
      col = mixRgb(col, volcFinal, volcBlend);
      microHeight -= gully * 0.04;
      rough = lerp(rough, 0.76, volcBlend);
    }
  }

  return { col, microHeight, rough };
}

function generatePlanetMaps() {
  const W = 2048;
  const H = 1024;
  const albedo = Buffer.allocUnsafe(W * H * 3);
  const normal = Buffer.allocUnsafe(W * H * 3);
  const heightGrid = new Float32Array(W * H);

  const RW = 1024;
  const RH = 512;
  const roughness = Buffer.allocUnsafe(RW * RH * 3);

  const dir = new THREE.Vector3();

  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      uvPixelToDir(px, py, W, H, dir);
      const { col, microHeight, rough } = evaluateSurfaceSample(dir);
      const idx = py * W + px;
      heightGrid[idx] = microHeight;

      const p3 = idx * 3;
      albedo[p3] = clamp(Math.round(col[0]), 0, 255);
      albedo[p3 + 1] = clamp(Math.round(col[1]), 0, 255);
      albedo[p3 + 2] = clamp(Math.round(col[2]), 0, 255);

      if ((px & 1) === 0 && (py & 1) === 0) {
        const rIdx = ((py >> 1) * RW + (px >> 1)) * 3;
        const rByte = clamp(Math.round(rough * 255), 0, 255);
        roughness[rIdx] = rByte;
        roughness[rIdx + 1] = rByte;
        roughness[rIdx + 2] = rByte;
      }
    }
  }

  // Compute crisp tangent-space normal map from heightGrid (wrapping horizontally)
  const strength = 30.0;
  for (let py = 0; py < H; py++) {
    const pyUp = py > 0 ? py - 1 : 0;
    const pyDn = py < H - 1 ? py + 1 : H - 1;
    const sinTheta = Math.max(0.18, Math.sin(((py + 0.5) / H) * Math.PI));
    for (let px = 0; px < W; px++) {
      const pxL = (px - 1 + W) % W;
      const pxR = (px + 1) % W;
      const dHdu = (heightGrid[py * W + pxR] - heightGrid[py * W + pxL]) / sinTheta;
      const dHdv = heightGrid[pyUp * W + px] - heightGrid[pyDn * W + px];

      let nx = -dHdu * strength;
      let ny = -dHdv * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const p3 = (py * W + px) * 3;
      normal[p3] = clamp(Math.round((nx * 0.5 + 0.5) * 255), 0, 255);
      normal[p3 + 1] = clamp(Math.round((ny * 0.5 + 0.5) * 255), 0, 255);
      normal[p3 + 2] = clamp(Math.round((nz * 0.5 + 0.5) * 255), 0, 255);
    }
  }

  const s1 = writePng(path.join(OUT_DIR, "spore_albedo.png"), W, H, 3, albedo);
  const s2 = writePng(path.join(OUT_DIR, "spore_normal.png"), W, H, 3, normal);
  const s3 = writePng(path.join(OUT_DIR, "spore_roughness.png"), RW, RH, 3, roughness);
  return { s1, s2, s3 };
}

function generateCloudPuff() {
  const S = 512;
  const rgba = Buffer.allocUnsafe(S * S * 4);
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const u = (px + 0.5) / S * 2.0 - 1.0;
      const v = (py + 0.5) / S * 2.0 - 1.0;
      const r = Math.hypot(u, v);

      // Domain-warped organic cotton puff silhouette (feathers cleanly to 0 before quad border)
      const wx = fbm2(u * 2.6 + 5.1, v * 2.6 - 3.4, 4) - 0.5;
      const wy = fbm2(u * 2.6 - 2.7, v * 2.6 + 6.2, 4) - 0.5;
      const n1 = fbm2((u + wx * 0.45) * 3.4 + 11.2, (v + wy * 0.45) * 3.4 + 7.8, 5);
      const n2 = fbm2(u * 7.2 - 4.3, v * 7.2 + 9.1, 4);

      const radial = clamp(1.0 - smoothstep(0.18, 0.94, r + (n1 - 0.5) * 0.42), 0, 1);
      const density = clamp(radial * (0.68 + 0.55 * n1) * (0.78 + 0.30 * n2), 0, 1);
      const alpha = Math.pow(density, 1.25);

      // Subtle internal warm highlight vs soft cool shadow tint
      const shade = clamp(0.86 + 0.14 * (1.0 - v * 0.6) * n1, 0.78, 1.0);
      const p4 = (py * S + px) * 4;
      rgba[p4] = clamp(Math.round(252 * shade), 0, 255);
      rgba[p4 + 1] = clamp(Math.round(252 * shade), 0, 255);
      rgba[p4 + 2] = clamp(Math.round(255 * (0.98 + 0.02 * shade)), 0, 255);
      rgba[p4 + 3] = clamp(Math.round(alpha * 255), 0, 255);
    }
  }
  return writePng(path.join(OUT_DIR, "spore_cloud_puff.png"), S, S, 4, rgba);
}

function generateGalaxyMap() {
  const W = 2048;
  const H = 1024;
  const rgb = Buffer.allocUnsafe(W * H * 3);
  const galNormal = new THREE.Vector3(-0.52, 0.78, 0.34).normalize();
  const dir = new THREE.Vector3();

  // Base warm sepia / amber / dark space Milky Way nebula + absorption rifts
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      uvPixelToDir(px, py, W, H, dir);
      const planeDist = Math.abs(dir.dot(galNormal));
      const band = Math.exp(-Math.pow(planeDist / 0.145, 1.75));
      const halo = Math.exp(-Math.pow(planeDist / 0.32, 1.45)) * 0.34;

      const clouds = fbm3(dir.x * 4.8 + 1.2, dir.y * 4.8 - 2.1, dir.z * 4.8 + 0.7, 5);
      const wisps = fbm3(dir.x * 11.4 - 3.3, dir.y * 11.4 + 1.9, dir.z * 11.4 - 4.2, 4);
      const rift = smoothstep(0.36, 0.66, fbm3(dir.x * 9.0 + 5.1, dir.y * 9.0 - 0.8, dir.z * 9.0 + 2.6, 4));

      const density = (band * (0.42 + 0.88 * clouds) * (0.38 + 0.62 * rift) + halo * clouds) * (0.72 + 0.38 * wisps);

      const baseR = 2 + density * (92 + 65 * clouds);
      const baseG = 2 + density * (58 + 42 * clouds);
      const baseB = 5 + density * (36 + 26 * (1.0 - clouds));

      const p3 = (py * W + px) * 3;
      rgb[p3] = clamp(Math.round(baseR), 0, 255);
      rgb[p3 + 1] = clamp(Math.round(baseG), 0, 255);
      rgb[p3 + 2] = clamp(Math.round(baseB), 0, 255);
    }
  }

  // Stamp crisp warm golden/cream pinpoint star clusters concentrated along diagonal band (NO rings)
  const galU = new THREE.Vector3(0, 1, 0).cross(galNormal).normalize();
  const galV = new THREE.Vector3().crossVectors(galNormal, galU).normalize();
  const starDir = new THREE.Vector3();

  function stampStar(sDir, radiusPx, rCol, gCol, bCol, intensity) {
    const theta = Math.acos(clamp(sDir.y, -1, 1));
    let phi = Math.atan2(sDir.z, -sDir.x);
    if (phi < 0) phi += Math.PI * 2;
    const cx = Math.floor((phi / (Math.PI * 2)) * W);
    const cy = Math.floor((theta / Math.PI) * H);
    const ir = Math.ceil(radiusPx);
    for (let dy = -ir; dy <= ir; dy++) {
      const py = cy + dy;
      if (py < 0 || py >= H) continue;
      for (let dx = -ir; dx <= ir; dx++) {
        const px = (cx + dx + W) % W;
        const d = Math.hypot(dx, dy) / Math.max(0.5, radiusPx);
        if (d > 1.0) continue;
        const falloff = Math.pow(1.0 - d, 2.2) * intensity;
        const p3 = (py * W + px) * 3;
        rgb[p3] = clamp(Math.round(rgb[p3] + rCol * falloff), 0, 255);
        rgb[p3 + 1] = clamp(Math.round(rgb[p3 + 1] + gCol * falloff), 0, 255);
        rgb[p3 + 2] = clamp(Math.round(rgb[p3 + 2] + bCol * falloff), 0, 255);
      }
    }
  }

  const starHash = (n) => {
    let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
  };

  const totalStars = 4200;
  for (let i = 0; i < totalStars; i++) {
    const u1 = starHash(i * 3 + 1);
    const u2 = starHash(i * 3 + 2);
    const u3 = starHash(i * 3 + 3);
    if (i < totalStars * 0.82) {
      const theta = u1 * Math.PI * 2 + Math.sin(u2 * 14.0) * 0.25;
      const lat = (u2 + u3 - 1.0) * 0.22;
      const cosLat = Math.cos(lat);
      starDir
        .copy(galU)
        .multiplyScalar(Math.cos(theta) * cosLat)
        .addScaledVector(galV, Math.sin(theta) * cosLat)
        .addScaledVector(galNormal, Math.sin(lat))
        .normalize();
      const rad = 0.85 + Math.pow(u3, 2.4) * 2.2;
      const tint = i % 3;
      if (tint === 0) stampStar(starDir, rad, 255, 224, 168, 0.85);
      else if (tint === 1) stampStar(starDir, rad, 248, 200, 145, 0.75);
      else stampStar(starDir, rad, 255, 242, 220, 0.82);
    } else {
      const z = u1 * 2 - 1;
      const phi = i * 2.39996323;
      const rp = Math.sqrt(Math.max(0, 1 - z * z));
      starDir.set(Math.cos(phi) * rp, z, Math.sin(phi) * rp);
      stampStar(starDir, 0.9 + u2 * 1.1, 220, 228, 255, 0.55);
    }
  }

  return writePng(path.join(OUT_DIR, "spore_galaxy.png"), W, H, 3, rgb);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const t0 = Date.now();
const planetSizes = generatePlanetMaps();
const cloudSize = generateCloudPuff();
const galaxySize = generateGalaxyMap();
const dt = ((Date.now() - t0) / 1000).toFixed(2);
console.log(
  `Baked 5 Spore offline textures in ${dt}s:`,
  `albedo=${planetSizes.s1}B`,
  `normal=${planetSizes.s2}B`,
  `roughness=${planetSizes.s3}B`,
  `cloud=${cloudSize}B`,
  `galaxy=${galaxySize}B`
);
