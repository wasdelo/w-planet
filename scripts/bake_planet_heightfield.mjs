#!/usr/bin/env node
/**
 * Extracts embedded textures from web/assets/models/planet/custom_planet.glb,
 * derives a 3D luminance heightfield + tangent-space normal map so darkest
 * regions become deep dark-blue ocean basins (~38%) and brighter amber/ochre
 * regions rise as 3D continents, and writes web/src/planet_heightfield_data.js.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const GLB_PATH = path.join(ROOT, "web", "assets", "models", "planet", "custom_planet.glb");
const TEX_DIR = path.join(ROOT, "web", "assets", "textures");
const OUT_JS = path.join(ROOT, "web", "src", "planet_heightfield_data.js");

const GRID_W = 128;
const GRID_H = 64;
const SEA_PERCENTILE = 0.38;
const TERRAIN_AMP = 2.8;

// Precompute CRC32 table for PNG encoding
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}
function writePngRgb(filePath, width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgb.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const out = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 6 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, out);
  return out.length;
}

function decodeBmpToLuma(bmpPath) {
  const b = fs.readFileSync(bmpPath);
  const pixelOffset = b.readUInt32LE(10);
  const width = b.readInt32LE(18);
  const rawHeight = b.readInt32LE(22);
  const topDown = rawHeight < 0;
  const height = Math.abs(rawHeight);
  const bpp = b.readUInt16LE(28);
  const bytesPerPixel = bpp / 8;
  const rowStride = Math.floor((bpp * width + 31) / 32) * 4;

  const luma = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const srcY = topDown ? y : height - 1 - y;
    const rowOff = pixelOffset + srcY * rowStride;
    for (let x = 0; x < width; x++) {
      const p = rowOff + x * bytesPerPixel;
      const blue = b[p] / 255;
      const green = b[p + 1] / 255;
      const red = b[p + 2] / 255;
      luma[y * width + x] = 0.299 * red + 0.587 * green + 0.114 * blue;
    }
  }
  return { width, height, luma };
}

function boxBlurHorizontalWrap(src, w, h, radius) {
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  const win = radius * 2 + 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dx = -radius; dx <= radius; dx++) {
        const sx = (x + dx + w) % w;
        sum += src[row + sx];
      }
      tmp[row + x] = sum / win;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const sy = Math.max(0, Math.min(h - 1, y + dy));
        sum += tmp[sy * w + x];
      }
      dst[y * w + x] = sum / win;
    }
  }
  return dst;
}

function main() {
  fs.mkdirSync(TEX_DIR, { recursive: true });
  const glb = fs.readFileSync(GLB_PATH);
  const jsonLen = glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.slice(20, 20 + jsonLen).toString("utf8"));
  const binStart = 20 + jsonLen + 8;

  const bv0 = gltf.bufferViews[gltf.images[0].bufferView];
  const albedoBuf = glb.slice(binStart + (bv0.byteOffset || 0), binStart + (bv0.byteOffset || 0) + bv0.byteLength);
  const albedoPath = path.join(TEX_DIR, "custom_planet_albedo.jpg");
  fs.writeFileSync(albedoPath, albedoBuf);

  const bv1 = gltf.bufferViews[gltf.images[1].bufferView];
  const cloudsBuf = glb.slice(binStart + (bv1.byteOffset || 0), binStart + (bv1.byteOffset || 0) + bv1.byteLength);
  const cloudsPath = path.join(TEX_DIR, "custom_planet_clouds.png");
  fs.writeFileSync(cloudsPath, cloudsBuf);

  const tmpBmp = "/tmp/custom_planet_albedo.bmp";
  try {
    execFileSync("sips", ["-s", "format", "bmp", albedoPath, "--out", tmpBmp], { stdio: "pipe" });
    var { width: W, height: H, luma } = decodeBmpToLuma(tmpBmp);
  } finally {
    if (fs.existsSync(tmpBmp)) fs.unlinkSync(tmpBmp);
  }

  // Bake full-res tangent-space normal map from luma
  const normRgb = Buffer.allocUnsafe(W * H * 3);
  const strength = 14.0;
  for (let py = 0; py < H; py++) {
    const pyUp = py > 0 ? py - 1 : 0;
    const pyDn = py < H - 1 ? py + 1 : H - 1;
    const sinTheta = Math.max(0.22, Math.sin(((py + 0.5) / H) * Math.PI));
    for (let px = 0; px < W; px++) {
      const pxL = (px - 1 + W) % W;
      const pxR = (px + 1) % W;
      const dHdu = (luma[py * W + pxR] - luma[py * W + pxL]) / sinTheta;
      const dHdv = luma[pyUp * W + px] - luma[pyDn * W + px];
      let nx = -dHdu * strength;
      let ny = -dHdv * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const p3 = (py * W + px) * 3;
      normRgb[p3] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      normRgb[p3 + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
      normRgb[p3 + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
    }
  }
  const normalPath = path.join(TEX_DIR, "custom_planet_normal.png");
  const normSize = writePngRgb(normalPath, W, H, normRgb);

  // Build macro heightfield: downsample to 128x64 and apply 2 passes of 2px wrapped blur
  let grid = new Float32Array(GRID_W * GRID_H);
  for (let py = 0; py < GRID_H; py++) {
    const sy = Math.min(H - 1, Math.floor(((py + 0.5) / GRID_H) * H));
    for (let px = 0; px < GRID_W; px++) {
      const sx = Math.min(W - 1, Math.floor(((px + 0.5) / GRID_W) * W));
      grid[py * GRID_W + px] = luma[sy * W + sx];
    }
  }
  grid = boxBlurHorizontalWrap(grid, GRID_W, GRID_H, 2);
  grid = boxBlurHorizontalWrap(grid, GRID_W, GRID_H, 1);

  const sorted = Array.from(grid).sort((a, b) => a - b);
  const lMin = sorted[0];
  const lMax = sorted[sorted.length - 1];
  const lSea = sorted[Math.floor(sorted.length * SEA_PERCENTILE)];

  let landCount = 0;
  let coastCount = 0;
  let oceanCount = 0;
  const quant = new Array(GRID_W * GRID_H);

  for (let i = 0; i < grid.length; i++) {
    const v = grid[i];
    let h;
    if (v < lSea) {
      h = -Math.pow((lSea - v) / Math.max(1e-4, lSea - lMin), 0.85);
    } else {
      h = Math.pow((v - lSea) / Math.max(1e-4, lMax - lSea), 0.88);
    }
    // Gentle coastal shelf taper near h=0
    if (h > -0.06 && h < 0.06) h *= 0.72;
    h = Math.max(-1.0, Math.min(1.0, h));
    quant[i] = Math.max(-127, Math.min(127, Math.round(h * 127)));
    if (h >= 0.14) landCount++;
    else if (h >= -0.04) coastCount++;
    else oceanCount++;
  }

  const total = GRID_W * GRID_H;
  console.log(
    `Extracted albedo=${albedoBuf.length}B, clouds=${cloudsBuf.length}B, baked normal=${normSize}B (${W}x${H})`
  );
  console.log(
    `Luminance range=[${lMin.toFixed(3)}, ${lMax.toFixed(3)}], seaLuma=${lSea.toFixed(3)} |`,
    `Biomes: land=${((landCount / total) * 100).toFixed(1)}%,`,
    `coast=${((coastCount / total) * 100).toFixed(1)}%,`,
    `ocean=${((oceanCount / total) * 100).toFixed(1)}%`
  );

  const normMeta = {
    source: "planet-8833f9251838434d9590ee972d49d963",
    terrainAmp: TERRAIN_AMP,
    seaLuminance: Number(lSea.toFixed(4)),
  };

  const outJs = `// Auto-generated by scripts/bake_planet_heightfield.mjs from web/assets/models/planet/custom_planet.glb
export const PLANET_MODEL_NORM = ${JSON.stringify(normMeta, null, 2)};

export const HEIGHT_GRID_W = ${GRID_W};
export const HEIGHT_GRID_H = ${GRID_H};
export const HEIGHT_GRID_Q = new Int8Array([${quant.join(",")}]);
`;
  fs.writeFileSync(OUT_JS, outJs);
  console.log(`Wrote ${OUT_JS} (${outJs.length} bytes)`);
}

main();
