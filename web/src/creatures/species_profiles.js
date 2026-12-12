import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const SPECIES_IDS = [
  "trex",
  "spinosaurus",
  "velociraptor",
  "brachiosaurus",
  "triceratops",
  "stegosaurus",
  "mosasaurus",
  "plesiosaurus",
  "ichthyosaurus",
  "pteranodon",
  "quetzalcoatlus",
];

const GAUSS = (t, center, width) => Math.exp(-Math.pow((t - center) / width, 2));

export const SPECIES_PROFILES = {
  trex: {
    id: "trex",
    realm: "land",
    length: 3.9,
    swayAmp: 0.09,
    gaitSpeed: 2.2,
    swimWave: 0.0,
    wingSpan: 0.0,
    spineY: (t) => {
      if (t < 0.22) return 1.05 + (0.22 - t) * 0.4;
      if (t < 0.55) return 0.95 - (t - 0.22) * 0.25;
      return 0.86 - (t - 0.55) * 0.22;
    },
    rx: (t) => 0.14 + 0.28 * GAUSS(t, 0.11, 0.09) + 0.40 * GAUSS(t, 0.42, 0.16) * (1 - t * 0.45) + 0.08 * (1 - t),
    ry: (t) => 0.13 + 0.34 * GAUSS(t, 0.10, 0.08) + 0.44 * GAUSS(t, 0.42, 0.16) * (1 - t * 0.45) + 0.07 * (1 - t),
    legs: "biped_heavy",
    feature: "jaw_and_arms",
  },
  spinosaurus: {
    id: "spinosaurus",
    realm: "land",
    length: 4.3,
    swayAmp: 0.11,
    gaitSpeed: 2.0,
    swimWave: 0.12,
    wingSpan: 0.0,
    spineY: (t) => 0.78 + 0.16 * Math.sin((1 - t) * 1.4),
    rx: (t) => 0.11 + 0.18 * GAUSS(t, 0.09, 0.09) + 0.36 * GAUSS(t, 0.44, 0.17) + 0.07 * (1 - t),
    ry: (t) => 0.11 + 0.22 * GAUSS(t, 0.09, 0.08) + 0.38 * GAUSS(t, 0.44, 0.17) + 0.08 * (1 - t),
    legs: "biped_heavy",
    feature: "dorsal_sail",
  },
  velociraptor: {
    id: "velociraptor",
    realm: "land",
    length: 2.8,
    swayAmp: 0.12,
    gaitSpeed: 3.8,
    swimWave: 0.0,
    wingSpan: 0.0,
    spineY: (t) => 0.62 + 0.18 * GAUSS(t, 0.08, 0.14),
    rx: (t) => 0.08 + 0.14 * GAUSS(t, 0.10, 0.08) + 0.22 * GAUSS(t, 0.40, 0.15) + 0.04 * (1 - t),
    ry: (t) => 0.08 + 0.16 * GAUSS(t, 0.10, 0.08) + 0.24 * GAUSS(t, 0.40, 0.15) + 0.04 * (1 - t),
    legs: "biped_agile",
    feature: "raptor_claws",
  },
  brachiosaurus: {
    id: "brachiosaurus",
    realm: "land",
    length: 4.4,
    swayAmp: 0.05,
    gaitSpeed: 1.4,
    swimWave: 0.0,
    wingSpan: 0.0,
    spineY: (t) => {
      if (t < 0.36) return 1.05 + Math.pow((0.36 - t) / 0.36, 1.35) * 1.95;
      return 1.05 - (t - 0.36) * 0.65;
    },
    rx: (t) => 0.12 + 0.15 * GAUSS(t, 0.05, 0.05) + 0.44 * GAUSS(t, 0.50, 0.16) + 0.06 * (1 - t),
    ry: (t) => 0.11 + 0.17 * GAUSS(t, 0.05, 0.05) + 0.48 * GAUSS(t, 0.50, 0.16) + 0.06 * (1 - t),
    legs: "quadruped_tall",
    feature: "sauropod",
  },
  triceratops: {
    id: "triceratops",
    realm: "land",
    length: 3.4,
    swayAmp: 0.06,
    gaitSpeed: 1.8,
    swimWave: 0.0,
    wingSpan: 0.0,
    spineY: (t) => 0.72 + 0.12 * GAUSS(t, 0.42, 0.24),
    rx: (t) => 0.13 + 0.30 * GAUSS(t, 0.13, 0.08) + 0.42 * GAUSS(t, 0.45, 0.18) + 0.05 * (1 - t),
    ry: (t) => 0.12 + 0.28 * GAUSS(t, 0.13, 0.08) + 0.40 * GAUSS(t, 0.45, 0.18) + 0.05 * (1 - t),
    legs: "quadruped_low",
    feature: "frill_and_horns",
  },
  stegosaurus: {
    id: "stegosaurus",
    realm: "land",
    length: 3.6,
    swayAmp: 0.07,
    gaitSpeed: 1.7,
    swimWave: 0.0,
    wingSpan: 0.0,
    spineY: (t) => 0.58 + 0.36 * GAUSS(t, 0.45, 0.22),
    rx: (t) => 0.10 + 0.14 * GAUSS(t, 0.08, 0.06) + 0.38 * GAUSS(t, 0.45, 0.17) + 0.05 * (1 - t),
    ry: (t) => 0.10 + 0.14 * GAUSS(t, 0.08, 0.06) + 0.42 * GAUSS(t, 0.45, 0.17) + 0.05 * (1 - t),
    legs: "quadruped_low",
    feature: "stego_plates",
  },
  mosasaurus: {
    id: "mosasaurus",
    realm: "ocean",
    length: 4.5,
    swayAmp: 0.26,
    gaitSpeed: 2.6,
    swimWave: 1.0,
    wingSpan: 0.0,
    spineY: (t) => 0.06 * Math.sin(t * Math.PI * 2.0),
    rx: (t) => 0.10 + 0.22 * GAUSS(t, 0.11, 0.09) + 0.34 * GAUSS(t, 0.38, 0.18) + 0.05 * (1 - t),
    ry: (t) => 0.09 + 0.18 * GAUSS(t, 0.11, 0.09) + 0.32 * GAUSS(t, 0.38, 0.18) + 0.07 * (1 - t),
    legs: "flippers_4",
    feature: "marine_fluke",
  },
  plesiosaurus: {
    id: "plesiosaurus",
    realm: "ocean",
    length: 4.0,
    swayAmp: 0.16,
    gaitSpeed: 2.1,
    swimWave: 0.6,
    wingSpan: 0.0,
    spineY: (t) => (t < 0.38 ? 0.42 * Math.sin(((0.38 - t) / 0.38) * 1.4) : -0.05),
    rx: (t) => 0.09 + 0.12 * GAUSS(t, 0.06, 0.05) + 0.38 * GAUSS(t, 0.54, 0.16) + 0.04 * (1 - t),
    ry: (t) => 0.09 + 0.11 * GAUSS(t, 0.06, 0.05) + 0.32 * GAUSS(t, 0.54, 0.16) + 0.04 * (1 - t),
    legs: "flippers_long",
    feature: "swan_marine",
  },
  ichthyosaurus: {
    id: "ichthyosaurus",
    realm: "ocean",
    length: 3.1,
    swayAmp: 0.20,
    gaitSpeed: 3.3,
    swimWave: 0.8,
    wingSpan: 0.0,
    spineY: () => 0.0,
    rx: (t) => 0.07 + 0.30 * GAUSS(t, 0.38, 0.18) + 0.05 * (1 - t),
    ry: (t) => 0.07 + 0.34 * GAUSS(t, 0.38, 0.18) + 0.06 * (1 - t),
    legs: "flippers_small",
    feature: "dorsal_fin_and_fluke",
  },
  pteranodon: {
    id: "pteranodon",
    realm: "sky",
    length: 2.5,
    swayAmp: 0.05,
    gaitSpeed: 2.8,
    swimWave: 0.0,
    wingSpan: 2.4,
    spineY: (t) => 0.18 * GAUSS(t, 0.14, 0.14),
    rx: (t) => 0.08 + 0.13 * GAUSS(t, 0.14, 0.08) + 0.24 * GAUSS(t, 0.44, 0.16),
    ry: (t) => 0.08 + 0.15 * GAUSS(t, 0.14, 0.08) + 0.22 * GAUSS(t, 0.44, 0.16),
    legs: "none",
    feature: "pterosaur_crest",
  },
  quetzalcoatlus: {
    id: "quetzalcoatlus",
    realm: "sky",
    length: 3.4,
    swayAmp: 0.04,
    gaitSpeed: 1.9,
    swimWave: 0.0,
    wingSpan: 3.5,
    spineY: (t) => (t < 0.35 ? 0.36 * ((0.35 - t) / 0.35) : 0.0),
    rx: (t) => 0.09 + 0.13 * GAUSS(t, 0.10, 0.07) + 0.28 * GAUSS(t, 0.48, 0.16),
    ry: (t) => 0.09 + 0.15 * GAUSS(t, 0.10, 0.07) + 0.26 * GAUSS(t, 0.48, 0.16),
    legs: "none",
    feature: "pterosaur_crest",
  },
};

export function getSpeciesProfile(speciesId) {
  return SPECIES_PROFILES[speciesId] || SPECIES_PROFILES.trex;
}

export function computeSpineFrames(profile, time = 0, nodAmount = 0) {
  const segs = 22;
  const frames = [];
  const halfLen = profile.length * 0.5;

  for (let i = 0; i < segs; i++) {
    const t = i / (segs - 1);
    const z = (0.5 - t) * profile.length; // head +Z, tail -Z
    const sway = Math.sin(time * profile.gaitSpeed - t * (profile.swimWave > 0 ? 5.2 : 3.2)) * profile.swayAmp * (0.15 + t * 0.85);
    const breath = Math.sin(time * 1.6 + t * 2.0) * 0.03;
    const nod = t < 0.28 ? -nodAmount * ((0.28 - t) / 0.28) * 0.35 : 0;
    const y = profile.spineY(t) + breath + nod;
    const pos = new THREE.Vector3(sway, y, z);
    const rx = profile.rx(t);
    const ry = profile.ry(t);
    frames.push({ t, pos, rx, ry, radius: Math.min(rx, ry) });
  }

  for (let i = 0; i < segs; i++) {
    const prev = frames[Math.max(0, i - 1)].pos;
    const next = frames[Math.min(segs - 1, i + 1)].pos;
    // Tangent points from head toward tail (-Z)
    const tangent = new THREE.Vector3().subVectors(next, prev).normalize();
    const worldUp = new THREE.Vector3(0, 1, 0);
    const binormal = new THREE.Vector3().crossVectors(worldUp, tangent);
    if (binormal.lengthSq() < 1e-5) binormal.set(1, 0, 0);
    binormal.normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, binormal).normalize();
    frames[i].tangent = tangent;
    frames[i].normal = normal;
    frames[i].binormal = binormal;
    frames[i].halfLen = halfLen;
  }
  return frames;
}

export function updateLoftedPositions(geometry, frames, radialSegs = 14) {
  const posAttr = geometry.attributes.position;
  const segs = frames.length;
  const ringStride = radialSegs + 1;

  for (let i = 0; i < segs; i++) {
    const f = frames[i];
    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const idx = i * ringStride + j;
      const vx = f.pos.x + f.binormal.x * cos * f.rx + f.normal.x * sin * f.ry;
      const vy = f.pos.y + f.binormal.y * cos * f.rx + f.normal.y * sin * f.ry;
      const vz = f.pos.z + f.binormal.z * cos * f.rx + f.normal.z * sin * f.ry;
      posAttr.setXYZ(idx, vx, vy, vz);
    }
  }
  // Nose cap center & tail cap center
  const noseCenterIdx = segs * ringStride;
  const tailCenterIdx = noseCenterIdx + 1;
  const f0 = frames[0];
  const fN = frames[segs - 1];
  posAttr.setXYZ(
    noseCenterIdx,
    f0.pos.x - f0.tangent.x * f0.ry * 0.5,
    f0.pos.y - f0.tangent.y * f0.ry * 0.5,
    f0.pos.z - f0.tangent.z * f0.ry * 0.5
  );
  posAttr.setXYZ(
    tailCenterIdx,
    fN.pos.x + fN.tangent.x * fN.ry * 0.5,
    fN.pos.y + fN.tangent.y * fN.ry * 0.5,
    fN.pos.z + fN.tangent.z * fN.ry * 0.5
  );
  posAttr.needsUpdate = true;
  geometry.computeVertexNormals();
}

function buildLoftedBodyGeometry(frames, radialSegs = 14) {
  const segs = frames.length;
  const ringStride = radialSegs + 1;
  const vertCount = segs * ringStride + 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  for (let i = 0; i < segs; i++) {
    for (let j = 0; j <= radialSegs; j++) {
      const idx = i * ringStride + j;
      uvs[idx * 2] = j / radialSegs;
      uvs[idx * 2 + 1] = i / (segs - 1);
    }
  }
  uvs[(segs * ringStride) * 2] = 0.5;
  uvs[(segs * ringStride) * 2 + 1] = 0.0;
  uvs[(segs * ringStride + 1) * 2] = 0.5;
  uvs[(segs * ringStride + 1) * 2 + 1] = 1.0;

  for (let i = 0; i < segs - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ringStride + j;
      const b = a + 1;
      const c = (i + 1) * ringStride + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const noseCenter = segs * ringStride;
  const tailCenter = noseCenter + 1;
  for (let j = 0; j < radialSegs; j++) {
    indices.push(noseCenter, j, j + 1);
    const base = (segs - 1) * ringStride;
    indices.push(tailCenter, base + j + 1, base + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  updateLoftedPositions(geo, frames, radialSegs);
  return geo;
}

function _taperedBox(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function _cone(r, h, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.ConeGeometry(r, h, 8);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function _frameAt(frames, t) {
  const idx = Math.min(frames.length - 1, Math.max(0, Math.round(t * (frames.length - 1))));
  return frames[idx];
}

export function buildDorsalCrestsGeometry(frames, crestAngleDeg = 55) {
  const rad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(crestAngleDeg, 15, 85));
  const parts = [];
  const meta = [];

  for (let k = 0; k < 6; k++) {
    const t = 0.28 + k * 0.075;
    const f = _frameAt(frames, t);
    const len = 0.42 + 0.24 * Math.sin((k / 5) * Math.PI);
    const tilt = Math.PI * 0.5 - rad; // 85 deg -> nearly vertical; 15 deg -> swept back
    for (const side of [-1, 1]) {
      const blade = new THREE.PlaneGeometry(0.08, len, 1, 4);
      blade.translate(0, len * 0.5, 0);
      blade.rotateX(-tilt * 0.85);
      blade.rotateZ(side * (0.28 + (1 - rad / 1.5) * 0.35));
      blade.translate(f.pos.x + side * f.rx * 0.42, f.pos.y + f.ry * 0.72, f.pos.z);
      parts.push(blade);
      meta.push({ t, side, angleDeg: crestAngleDeg });
    }
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return { geo: merged, meta };
}

export function buildAppendagesGeometry(profile, frames) {
  const parts = [];
  const fHip = _frameAt(frames, 0.52);
  const fSh = _frameAt(frames, 0.30);
  const fHead = _frameAt(frames, 0.08);
  const fTail = _frameAt(frames, 0.94);

  // Legs / Flippers / Wings
  if (profile.legs === "biped_heavy" || profile.legs === "biped_agile") {
    const legH = profile.legs === "biped_heavy" ? 0.95 : 0.68;
    const legW = profile.legs === "biped_heavy" ? 0.22 : 0.11;
    for (const side of [-1, 1]) {
      parts.push(_taperedBox(legW, legH, legW * 1.2, fHip.pos.x + side * (fHip.rx + 0.06), fHip.pos.y - legH * 0.48, fHip.pos.z, 0.14));
      parts.push(_taperedBox(legW * 1.1, 0.1, legW * 1.9, fHip.pos.x + side * (fHip.rx + 0.06), 0.06, fHip.pos.z + 0.12));
    }
  } else if (profile.legs === "quadruped_tall" || profile.legs === "quadruped_low") {
    const fh = profile.legs === "quadruped_tall" ? 1.15 : 0.68;
    const bh = profile.legs === "quadruped_tall" ? 0.92 : 0.68;
    const w = profile.legs === "quadruped_tall" ? 0.22 : 0.18;
    for (const side of [-1, 1]) {
      parts.push(_taperedBox(w, fh, w, fSh.pos.x + side * (fSh.rx + 0.05), fSh.pos.y - fh * 0.48, fSh.pos.z));
      parts.push(_taperedBox(w, bh, w, fHip.pos.x + side * (fHip.rx + 0.05), fHip.pos.y - bh * 0.48, fHip.pos.z));
    }
  } else if (profile.legs.startsWith("flippers")) {
    const span = profile.legs === "flippers_long" ? 0.95 : profile.legs === "flippers_4" ? 0.75 : 0.55;
    for (const side of [-1, 1]) {
      parts.push(_taperedBox(span, 0.05, 0.28, fSh.pos.x + side * (fSh.rx + span * 0.45), fSh.pos.y - 0.08, fSh.pos.z, 0, side * 0.35, -side * 0.18));
      parts.push(_taperedBox(span * 0.78, 0.05, 0.22, fHip.pos.x + side * (fHip.rx + span * 0.35), fHip.pos.y - 0.08, fHip.pos.z, 0, side * 0.42, -side * 0.15));
    }
  }

  // Species-defining iconic silhouettes
  if (profile.feature === "jaw_and_arms") {
    for (const side of [-1, 1]) {
      parts.push(_taperedBox(0.08, 0.24, 0.08, fSh.pos.x + side * fSh.rx, fSh.pos.y - 0.22, fSh.pos.z + 0.25, -0.45));
    }
  } else if (profile.feature === "dorsal_sail") {
    for (let i = 0; i < 8; i++) {
      const t = 0.28 + i * 0.05;
      const fs = _frameAt(frames, t);
      const h = 0.55 + 0.65 * Math.sin((i / 7) * Math.PI);
      parts.push(_taperedBox(0.07, h, 0.16, fs.pos.x, fs.pos.y + fs.ry + h * 0.45, fs.pos.z));
    }
  } else if (profile.feature === "frill_and_horns") {
    parts.push(_taperedBox(0.95, 0.85, 0.12, fHead.pos.x, fHead.pos.y + 0.28, fHead.pos.z - 0.15, -0.35));
    parts.push(_cone(0.06, 0.58, fHead.pos.x - 0.22, fHead.pos.y + 0.22, fHead.pos.z + 0.35, Math.PI * 0.42));
    parts.push(_cone(0.06, 0.58, fHead.pos.x + 0.22, fHead.pos.y + 0.22, fHead.pos.z + 0.35, Math.PI * 0.42));
    parts.push(_cone(0.05, 0.28, fHead.pos.x, fHead.pos.y + 0.08, fHead.pos.z + 0.46, Math.PI * 0.35));
  } else if (profile.feature === "stego_plates") {
    for (let i = 0; i < 7; i++) {
      const t = 0.26 + i * 0.075;
      const fs = _frameAt(frames, t);
      const h = 0.35 + 0.32 * Math.sin((i / 6) * Math.PI);
      const side = i % 2 === 0 ? -0.10 : 0.10;
      parts.push(_cone(0.16, h, fs.pos.x + side, fs.pos.y + fs.ry + h * 0.42, fs.pos.z));
    }
    for (const side of [-1, 1]) {
      parts.push(_cone(0.04, 0.32, fTail.pos.x + side * 0.12, fTail.pos.y + 0.12, fTail.pos.z, -0.3, 0, -side * 0.6));
    }
  } else if (profile.feature === "marine_fluke" || profile.feature === "dorsal_fin_and_fluke") {
    parts.push(_taperedBox(0.06, 0.55, 0.35, fTail.pos.x, fTail.pos.y + 0.05, fTail.pos.z - 0.15));
    if (profile.feature === "dorsal_fin_and_fluke") {
      const fm = _frameAt(frames, 0.44);
      parts.push(_cone(0.14, 0.48, fm.pos.x, fm.pos.y + fm.ry + 0.22, fm.pos.z, -0.25));
    }
  } else if (profile.feature === "pterosaur_crest") {
    parts.push(_cone(0.08, 0.65, fHead.pos.x, fHead.pos.y + 0.24, fHead.pos.z - 0.25, -Math.PI * 0.38));
    const span = profile.wingSpan;
    for (const side of [-1, 1]) {
      const wing = new THREE.PlaneGeometry(span, 0.72, 4, 2);
      wing.rotateX(-Math.PI * 0.5);
      wing.translate(side * (span * 0.52 + 0.18), fSh.pos.y + 0.06, fSh.pos.z - 0.05);
      parts.push(wing);
    }
  }

  if (parts.length === 0) {
    parts.push(_taperedBox(0.1, 0.1, 0.1, 0, 0, 0));
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

export function buildCreatureBodyGeometry(profile, crestAngleDeg = 55) {
  const frames = computeSpineFrames(profile, 0, 0);
  const bodyGeo = buildLoftedBodyGeometry(frames);
  const appendagesGeo = buildAppendagesGeometry(profile, frames);
  const { meta } = buildDorsalCrestsGeometry(frames, crestAngleDeg);
  return { bodyGeo, appendagesGeo, dorsalCrestsMeta: meta };
}
