import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const SPECIES_IDS = [
  "trex",
  "spinosaurus",
  "velociraptor",
  "brachiosaurus",
  "triceratops",
  "stegosaurus",
  "ankylosaurus",
  "parasaurolophus",
  "mosasaurus",
  "plesiosaurus",
  "ichthyosaurus",
  "dunkleosteus",
  "pteranodon",
  "quetzalcoatlus",
  "dimorphodon",
];

const GAUSS = (t, center, width) => Math.exp(-Math.pow((t - center) / width, 2));
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export const DEFAULT_SPINE_SEGS = 56;
export const DEFAULT_RADIAL_SEGS = 28;

export const SPECIES_PROFILES = {
  trex: {
    id: "trex",
    realm: "land",
    length: 4.1,
    swayAmp: 0.085,
    gaitSpeed: 2.15,
    swimWave: 0.0,
    wingSpan: 0.0,
    headAttachT: 0.08,
    headAngle: -0.08,
    spineY: (t) => {
      if (t < 0.22) return 1.12 + 0.18 * GAUSS(t, 0.09, 0.09) - 0.06 * GAUSS(t, 0.19, 0.06);
      if (t < 0.56) return 1.08 - 0.08 * Math.sin(((t - 0.22) / 0.34) * Math.PI * 0.5);
      return 1.0 - (t - 0.56) * 0.14;
    },
    spineZ: (t) => (0.5 - t) * 4.1 + 0.05 * GAUSS(t, 0.14, 0.07),
    rx: (t) => {
      const taper = 1 - smoothstep(0.52, 0.99, t) * 0.78;
      const head = 0.10 * GAUSS(t, 0.08, 0.07);
      const neck = 0.08 * GAUSS(t, 0.20, 0.09);
      const torso = 0.23 * GAUSS(t, 0.40, 0.16);
      const hips = 0.14 * GAUSS(t, 0.56, 0.13);
      return Math.max(0.032, (0.068 + head + neck + torso + hips) * taper);
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.52, 0.99, t) * 0.76;
      const head = 0.14 * GAUSS(t, 0.08, 0.07);
      const neck = 0.11 * GAUSS(t, 0.20, 0.09);
      const torso = 0.38 * GAUSS(t, 0.40, 0.16);
      const hips = 0.22 * GAUSS(t, 0.56, 0.13);
      return Math.max(0.035, (0.085 + head + neck + torso + hips) * taper);
    },
    boxiness: (t) => 0.24 * GAUSS(t, 0.42, 0.18) + 0.22 * GAUSS(t, 0.08, 0.07),
    dorsalRidge: (t) => 0.14 * GAUSS(t, 0.52, 0.24),
    bellyDrop: (t) => 0.18 * GAUSS(t, 0.38, 0.14),
    ventralFlat: () => 0.05,
    legs: "biped_heavy",
    feature: "jaw_and_arms",
  },
  spinosaurus: {
    id: "spinosaurus",
    realm: "land",
    length: 4.5,
    swayAmp: 0.115,
    gaitSpeed: 2.0,
    swimWave: 0.22,
    wingSpan: 0.0,
    headAttachT: 0.08,
    headAngle: -0.05,
    spineY: (t) => {
      if (t < 0.22) return 0.84 + 0.18 * Math.sin(((0.22 - t) / 0.22) * 1.15);
      return 0.84 - (t - 0.22) * 0.12 + 0.06 * Math.sin((t - 0.22) * Math.PI * 1.4);
    },
    spineZ: (t) => (0.5 - t) * 4.5,
    rx: (t) => {
      const taper = 1 - smoothstep(0.50, 0.99, t) * 0.76;
      return Math.max(
        0.032,
        (0.068 + 0.09 * GAUSS(t, 0.08, 0.07) + 0.20 * GAUSS(t, 0.42, 0.18) + 0.10 * GAUSS(t, 0.60, 0.16)) * taper
      );
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.50, 0.99, t) * 0.74;
      return Math.max(
        0.036,
        (0.085 + 0.14 * GAUSS(t, 0.08, 0.07) + 0.36 * GAUSS(t, 0.43, 0.18) + 0.18 * GAUSS(t, 0.62, 0.17)) * taper
      );
    },
    boxiness: (t) => 0.16 * GAUSS(t, 0.44, 0.18),
    dorsalRidge: (t) => 0.22 * GAUSS(t, 0.48, 0.22),
    bellyDrop: (t) => 0.14 * GAUSS(t, 0.40, 0.14),
    ventralFlat: () => 0.04,
    legs: "biped_spino",
    feature: "dorsal_sail",
  },
  velociraptor: {
    id: "velociraptor",
    realm: "land",
    length: 3.1,
    swayAmp: 0.11,
    gaitSpeed: 3.7,
    swimWave: 0.0,
    wingSpan: 0.0,
    headAttachT: 0.08,
    headAngle: -0.06,
    spineY: (t) => {
      if (t < 0.24) return 0.66 + 0.22 * Math.sin(((0.24 - t) / 0.24) * 1.45);
      return 0.66 - (t - 0.24) * 0.06;
    },
    spineZ: (t) => (0.5 - t) * 3.1 + 0.04 * Math.sin(clamp(t * 4, 0, Math.PI)),
    rx: (t) => {
      const taper = 1 - smoothstep(0.50, 0.99, t) * 0.78;
      return Math.max(
        0.025,
        (0.055 + 0.07 * GAUSS(t, 0.08, 0.06) + 0.13 * GAUSS(t, 0.40, 0.16) + 0.07 * GAUSS(t, 0.58, 0.14)) * taper
      );
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.50, 0.99, t) * 0.76;
      return Math.max(
        0.028,
        (0.065 + 0.11 * GAUSS(t, 0.08, 0.06) + 0.24 * GAUSS(t, 0.40, 0.16) + 0.11 * GAUSS(t, 0.58, 0.13)) * taper
      );
    },
    boxiness: (t) => 0.15 * GAUSS(t, 0.40, 0.15),
    dorsalRidge: (t) => 0.10 * GAUSS(t, 0.50, 0.22),
    bellyDrop: (t) => 0.12 * GAUSS(t, 0.38, 0.12),
    ventralFlat: () => 0.04,
    legs: "biped_agile",
    feature: "raptor_claws",
  },
  brachiosaurus: {
    id: "brachiosaurus",
    realm: "land",
    length: 4.5,
    swayAmp: 0.045,
    gaitSpeed: 1.35,
    swimWave: 0.0,
    wingSpan: 0.0,
    headAttachT: 0.055,
    headAngle: 0.02,
    spineY: (t) => {
      if (t < 0.36) {
        const u = (0.36 - t) / 0.36;
        return 1.28 + Math.pow(u, 1.18) * 1.65 + 0.12 * Math.sin(u * Math.PI);
      }
      // Iconic sloping sauropod back toward pelvis and balanced tail
      return 1.28 - (t - 0.36) * 0.72;
    },
    spineZ: (t) => {
      // Strictly decreasing Z with smooth S-neck forward thrust
      if (t < 0.36) {
        const u = t / 0.36; // 0 head .. 1 shoulder
        return lerp(2.05, 0.52, Math.pow(u, 0.85));
      }
      return lerp(0.52, -2.35, (t - 0.36) / 0.64);
    },
    rx: (t) => {
      const taper = 1 - smoothstep(0.62, 0.99, t) * 0.86;
      return Math.max(
        0.04,
        (0.08 + 0.09 * GAUSS(t, 0.05, 0.05) + 0.07 * GAUSS(t, 0.20, 0.10) + 0.42 * GAUSS(t, 0.48, 0.15)) * taper
      );
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.62, 0.99, t) * 0.85;
      return Math.max(
        0.04,
        (0.085 + 0.10 * GAUSS(t, 0.05, 0.05) + 0.08 * GAUSS(t, 0.20, 0.10) + 0.48 * GAUSS(t, 0.48, 0.15)) * taper
      );
    },
    boxiness: (t) => 0.16 * GAUSS(t, 0.48, 0.16),
    dorsalRidge: (t) => 0.15 * GAUSS(t, 0.40, 0.16),
    bellyDrop: (t) => 0.22 * GAUSS(t, 0.50, 0.14),
    ventralFlat: () => 0.05,
    legs: "quadruped_tall",
    feature: "sauropod",
  },
  triceratops: {
    id: "triceratops",
    realm: "land",
    length: 3.6,
    swayAmp: 0.055,
    gaitSpeed: 1.75,
    swimWave: 0.0,
    wingSpan: 0.0,
    headAttachT: 0.09,
    headAngle: 0.08,
    spineY: (t) => 0.72 + 0.16 * GAUSS(t, 0.44, 0.22) - 0.10 * GAUSS(t, 0.10, 0.08),
    spineZ: (t) => (0.5 - t) * 3.6,
    rx: (t) => {
      const taper = 1 - smoothstep(0.60, 0.99, t) * 0.85;
      return Math.max(
        0.04,
        (0.085 + 0.22 * GAUSS(t, 0.12, 0.08) + 0.44 * GAUSS(t, 0.45, 0.18)) * taper
      );
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.60, 0.99, t) * 0.84;
      return Math.max(
        0.04,
        (0.085 + 0.21 * GAUSS(t, 0.12, 0.08) + 0.42 * GAUSS(t, 0.45, 0.18)) * taper
      );
    },
    boxiness: (t) => 0.20 * GAUSS(t, 0.45, 0.18),
    dorsalRidge: (t) => 0.12 * GAUSS(t, 0.44, 0.18),
    bellyDrop: (t) => 0.20 * GAUSS(t, 0.46, 0.15),
    ventralFlat: () => 0.06,
    legs: "quadruped_heavy",
    feature: "frill_and_horns",
  },
  stegosaurus: {
    id: "stegosaurus",
    realm: "land",
    length: 3.7,
    swayAmp: 0.065,
    gaitSpeed: 1.65,
    swimWave: 0.0,
    wingSpan: 0.0,
    headAttachT: 0.075,
    headAngle: 0.12,
    spineY: (t) => {
      // Low slung head, high arched pelvis/back, long horizontal spiked tail
      const backArch = 0.46 * GAUSS(t, 0.50, 0.20);
      const headDip = -0.14 * GAUSS(t, 0.08, 0.08);
      return 0.64 + backArch + headDip - Math.max(0, t - 0.65) * 0.25;
    },
    spineZ: (t) => (0.5 - t) * 3.7,
    rx: (t) => {
      const taper = 1 - smoothstep(0.60, 0.99, t) * 0.84;
      return Math.max(
        0.04,
        (0.078 + 0.10 * GAUSS(t, 0.10, 0.06) + 0.39 * GAUSS(t, 0.48, 0.17)) * taper
      );
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.60, 0.99, t) * 0.84;
      return Math.max(
        0.04,
        (0.082 + 0.11 * GAUSS(t, 0.10, 0.06) + 0.44 * GAUSS(t, 0.48, 0.17)) * taper
      );
    },
    boxiness: (t) => 0.14 * GAUSS(t, 0.48, 0.16),
    dorsalRidge: (t) => 0.22 * GAUSS(t, 0.48, 0.22),
    bellyDrop: (t) => 0.18 * GAUSS(t, 0.48, 0.15),
    ventralFlat: () => 0.05,
    legs: "quadruped_stego",
    feature: "stego_plates",
  },
  mosasaurus: {
    id: "mosasaurus",
    realm: "ocean",
    length: 4.6,
    swayAmp: 0.25,
    gaitSpeed: 2.55,
    swimWave: 1.0,
    wingSpan: 0.0,
    headAttachT: 0.085,
    headAngle: 0.0,
    spineY: (t) => {
      // Classic hypocercal downturned caudal bend at tail tip
      const bend = t > 0.78 ? -Math.pow((t - 0.78) / 0.22, 1.4) * 0.34 : 0.0;
      return 0.04 * Math.sin(t * Math.PI * 1.5) + bend;
    },
    spineZ: (t) => (0.5 - t) * 4.6,
    rx: (t) => {
      const taper = 1 - smoothstep(0.55, 0.99, t) * 0.86;
      return Math.max(
        0.032,
        (0.075 + 0.18 * GAUSS(t, 0.10, 0.08) + 0.33 * GAUSS(t, 0.38, 0.18)) * taper
      );
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.56, 0.99, t) * 0.80;
      return Math.max(
        0.038,
        (0.08 + 0.16 * GAUSS(t, 0.10, 0.08) + 0.34 * GAUSS(t, 0.38, 0.18)) * taper
      );
    },
    boxiness: (t) => 0.12 * GAUSS(t, 0.38, 0.16),
    dorsalRidge: (t) => 0.12 * GAUSS(t, 0.55, 0.25),
    bellyDrop: (t) => 0.10 * GAUSS(t, 0.36, 0.14),
    ventralFlat: () => 0.04,
    legs: "flippers_4",
    feature: "marine_fluke",
  },
  plesiosaurus: {
    id: "plesiosaurus",
    realm: "ocean",
    length: 4.3,
    swayAmp: 0.15,
    gaitSpeed: 2.05,
    swimWave: 0.55,
    wingSpan: 0.0,
    headAttachT: 0.055,
    headAngle: 0.05,
    spineY: (t) => {
      if (t < 0.42) {
        const u = (0.42 - t) / 0.42;
        return 0.58 * Math.pow(u, 1.15) + 0.10 * Math.sin(u * Math.PI * 1.3) - 0.04;
      }
      return -0.05 - Math.max(0, t - 0.72) * 0.16;
    },
    spineZ: (t) => {
      if (t < 0.42) {
        return lerp(2.05, 0.22, t / 0.42);
      }
      return lerp(0.22, -2.15, (t - 0.42) / 0.58);
    },
    rx: (t) => {
      const taper = 1 - smoothstep(0.68, 0.99, t) * 0.84;
      return Math.max(
        0.038,
        (0.068 + 0.09 * GAUSS(t, 0.06, 0.05) + 0.06 * GAUSS(t, 0.24, 0.11) + 0.39 * GAUSS(t, 0.56, 0.15)) * taper
      );
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.68, 0.99, t) * 0.84;
      return Math.max(
        0.038,
        (0.068 + 0.09 * GAUSS(t, 0.06, 0.05) + 0.06 * GAUSS(t, 0.24, 0.11) + 0.32 * GAUSS(t, 0.56, 0.15)) * taper
      );
    },
    boxiness: (t) => 0.18 * GAUSS(t, 0.56, 0.14),
    dorsalRidge: () => 0.06,
    bellyDrop: (t) => 0.14 * GAUSS(t, 0.56, 0.14),
    ventralFlat: () => 0.08,
    legs: "flippers_long",
    feature: "swan_marine",
  },
  ichthyosaurus: {
    id: "ichthyosaurus",
    realm: "ocean",
    length: 3.3,
    swayAmp: 0.19,
    gaitSpeed: 3.2,
    swimWave: 0.85,
    wingSpan: 0.0,
    headAttachT: 0.095,
    headAngle: 0.0,
    spineY: () => 0.0,
    spineZ: (t) => (0.5 - t) * 3.3,
    rx: (t) => {
      const taper = 1 - smoothstep(0.56, 0.99, t) * 0.86;
      return Math.max(
        0.03,
        (0.06 + 0.31 * GAUSS(t, 0.38, 0.18) + 0.10 * GAUSS(t, 0.14, 0.07)) * taper
      );
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.56, 0.99, t) * 0.82;
      return Math.max(
        0.035,
        (0.065 + 0.35 * GAUSS(t, 0.38, 0.18) + 0.11 * GAUSS(t, 0.14, 0.07)) * taper
      );
    },
    boxiness: (t) => 0.08 * GAUSS(t, 0.38, 0.16),
    dorsalRidge: (t) => 0.18 * GAUSS(t, 0.42, 0.16),
    bellyDrop: (t) => 0.12 * GAUSS(t, 0.38, 0.16),
    ventralFlat: () => 0.04,
    legs: "flippers_small",
    feature: "dorsal_fin_and_fluke",
  },
  pteranodon: {
    id: "pteranodon",
    realm: "sky",
    length: 2.6,
    swayAmp: 0.04,
    gaitSpeed: 1.96,
    swimWave: 0.0,
    wingSpan: 2.5,
    headAttachT: 0.09,
    headAngle: 0.04,
    spineY: (t) => (t < 0.32 ? 0.24 * Math.sin(((0.32 - t) / 0.32) * 1.2) : 0.0),
    spineZ: (t) => (0.5 - t) * 2.6,
    rx: (t) => {
      const taper = 1 - smoothstep(0.62, 0.99, t) * 0.80;
      return Math.max(
        0.03,
        (0.065 + 0.11 * GAUSS(t, 0.12, 0.07) + 0.25 * GAUSS(t, 0.45, 0.16)) * taper
      );
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.62, 0.99, t) * 0.80;
      return Math.max(
        0.03,
        (0.065 + 0.12 * GAUSS(t, 0.12, 0.07) + 0.23 * GAUSS(t, 0.45, 0.16)) * taper
      );
    },
    boxiness: (t) => 0.12 * GAUSS(t, 0.45, 0.16),
    dorsalRidge: () => 0.08,
    bellyDrop: (t) => 0.24 * GAUSS(t, 0.42, 0.14), // keeled sternum
    ventralFlat: () => 0.03,
    legs: "wings_and_trailing",
    feature: "pterosaur_crest",
  },
  quetzalcoatlus: {
    id: "quetzalcoatlus",
    realm: "sky",
    length: 3.5,
    swayAmp: 0.035,
    gaitSpeed: 1.9,
    swimWave: 0.0,
    wingSpan: 3.6,
    headAttachT: 0.065,
    headAngle: 0.06,
    spineY: (t) => (t < 0.38 ? 0.44 * Math.pow((0.38 - t) / 0.38, 1.05) : 0.0),
    spineZ: (t) => {
      if (t < 0.38) {
        return lerp(1.75, 0.18, t / 0.38);
      }
      return lerp(0.18, -1.75, (t - 0.38) / 0.62);
    },
    rx: (t) => {
      const taper = 1 - smoothstep(0.64, 0.99, t) * 0.80;
      return Math.max(
        0.032,
        (0.07 + 0.09 * GAUSS(t, 0.08, 0.06) + 0.29 * GAUSS(t, 0.50, 0.16)) * taper
      );
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.64, 0.99, t) * 0.80;
      return Math.max(
        0.032,
        (0.07 + 0.10 * GAUSS(t, 0.08, 0.06) + 0.27 * GAUSS(t, 0.50, 0.16)) * taper
      );
    },
    boxiness: (t) => 0.12 * GAUSS(t, 0.50, 0.16),
    dorsalRidge: () => 0.08,
    bellyDrop: (t) => 0.26 * GAUSS(t, 0.46, 0.14),
    ventralFlat: () => 0.03,
    legs: "wings_and_trailing",
    feature: "azhdarchid_crest",
  },
  ankylosaurus: {
    id: "ankylosaurus",
    realm: "land",
    length: 3.9,
    swayAmp: 0.055,
    gaitSpeed: 1.45,
    swimWave: 0.0,
    wingSpan: 0.0,
    headAttachT: 0.10,
    headAngle: 0.08,
    spineY: (t) => 0.72 + 0.12 * GAUSS(t, 0.44, 0.20) - 0.10 * smoothstep(0.65, 0.99, t),
    spineZ: (t) => (0.5 - t) * 3.9,
    rx: (t) => {
      const taper = 1 - smoothstep(0.68, 0.98, t) * 0.72;
      const club = 0.14 * GAUSS(t, 0.94, 0.04);
      return Math.max(0.04, (0.09 + 0.46 * GAUSS(t, 0.44, 0.20) + club) * taper);
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.68, 0.98, t) * 0.75;
      return Math.max(0.04, (0.09 + 0.30 * GAUSS(t, 0.44, 0.20)) * taper);
    },
    boxiness: (t) => 0.30 * GAUSS(t, 0.44, 0.20),
    dorsalRidge: (t) => 0.12 * GAUSS(t, 0.44, 0.20),
    bellyDrop: (t) => 0.10 * GAUSS(t, 0.44, 0.18),
    ventralFlat: () => 0.14,
    legs: "quadruped_heavy",
    feature: "brow_horns",
  },
  parasaurolophus: {
    id: "parasaurolophus",
    realm: "land",
    length: 4.1,
    swayAmp: 0.075,
    gaitSpeed: 1.95,
    swimWave: 0.0,
    wingSpan: 0.0,
    headAttachT: 0.085,
    headAngle: -0.05,
    spineY: (t) => {
      if (t < 0.26) return 1.06 + 0.22 * GAUSS(t, 0.09, 0.09);
      return 1.0 - (t - 0.26) * 0.12;
    },
    spineZ: (t) => (0.5 - t) * 4.1,
    rx: (t) => {
      const taper = 1 - smoothstep(0.56, 0.99, t) * 0.78;
      return Math.max(0.032, (0.07 + 0.26 * GAUSS(t, 0.44, 0.18)) * taper);
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.56, 0.99, t) * 0.76;
      return Math.max(0.035, (0.085 + 0.38 * GAUSS(t, 0.44, 0.18)) * taper);
    },
    boxiness: (t) => 0.16 * GAUSS(t, 0.44, 0.18),
    dorsalRidge: (t) => 0.10 * GAUSS(t, 0.48, 0.20),
    bellyDrop: (t) => 0.18 * GAUSS(t, 0.42, 0.16),
    ventralFlat: () => 0.06,
    legs: "biped_heavy",
    feature: "jaw_and_arms",
  },
  dunkleosteus: {
    id: "dunkleosteus",
    realm: "ocean",
    length: 4.2,
    swayAmp: 0.20,
    gaitSpeed: 2.3,
    swimWave: 0.85,
    wingSpan: 0.0,
    headAttachT: 0.10,
    headAngle: 0.0,
    spineY: (t) => Math.sin(t * Math.PI) * 0.04,
    spineZ: (t) => (0.5 - t) * 4.2,
    rx: (t) => {
      const taper = 1 - smoothstep(0.50, 0.99, t) * 0.82;
      return Math.max(0.03, (0.09 + 0.38 * GAUSS(t, 0.34, 0.18)) * taper);
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.50, 0.99, t) * 0.80;
      return Math.max(0.032, (0.10 + 0.42 * GAUSS(t, 0.34, 0.18)) * taper);
    },
    boxiness: (t) => 0.20 * GAUSS(t, 0.28, 0.14),
    dorsalRidge: (t) => 0.14 * GAUSS(t, 0.40, 0.16),
    bellyDrop: (t) => 0.16 * GAUSS(t, 0.34, 0.16),
    ventralFlat: () => 0.04,
    legs: "flippers_4",
    feature: "tail_fluke",
  },
  dimorphodon: {
    id: "dimorphodon",
    realm: "sky",
    length: 2.8,
    swayAmp: 0.04,
    gaitSpeed: 2.8,
    swimWave: 0.0,
    wingSpan: 2.4,
    headAttachT: 0.10,
    headAngle: 0.04,
    spineY: (t) => (t < 0.36 ? 0.24 * Math.pow((0.36 - t) / 0.36, 1.1) : 0.0),
    spineZ: (t) => (0.5 - t) * 2.8,
    rx: (t) => {
      const taper = 1 - smoothstep(0.56, 0.99, t) * 0.82;
      return Math.max(0.03, (0.07 + 0.24 * GAUSS(t, 0.44, 0.16)) * taper);
    },
    ry: (t) => {
      const taper = 1 - smoothstep(0.56, 0.99, t) * 0.82;
      return Math.max(0.03, (0.08 + 0.24 * GAUSS(t, 0.44, 0.16)) * taper);
    },
    boxiness: (t) => 0.14 * GAUSS(t, 0.44, 0.16),
    dorsalRidge: () => 0.08,
    bellyDrop: (t) => 0.20 * GAUSS(t, 0.42, 0.14),
    ventralFlat: () => 0.04,
    legs: "wings_and_trailing",
    feature: "pteranodon_crest",
  },
};

export function getSpeciesProfile(speciesId) {
  return SPECIES_PROFILES[speciesId] || SPECIES_PROFILES.trex;
}

export function computeSpineFrames(profile, time = 0, nodAmount = 0, segs = DEFAULT_SPINE_SEGS, reuseFrames = null) {
  const frames = reuseFrames && reuseFrames.length === segs ? reuseFrames : new Array(segs);
  const halfLen = profile.length * 0.5;
  const waveFreq = profile.swimWave > 0 ? 5.4 : 3.2;
  const ht = profile.headAttachT ?? 0.08;
  const zAtHt = profile.spineZ ? profile.spineZ(ht) : (0.5 - ht) * profile.length;
  const yAtHt = profile.spineY(ht);
  const rxAtHt = profile.rx(ht);
  const ryAtHt = profile.ry(ht);

  for (let i = 0; i < segs; i++) {
    const t = i / (segs - 1);
    let z;
    let baseY;
    let rx;
    let ry;
    if (t < ht) {
      // Terminate bodyGeo cleanly inside the occipital skull socket behind the sculpted cranium
      const s = t / ht;
      z = zAtHt + (1 - s) * 0.10;
      baseY = yAtHt;
      const socketTaper = lerp(0.38, 1.0, Math.pow(s, 0.7));
      rx = rxAtHt * socketTaper;
      ry = ryAtHt * socketTaper;
    } else {
      z = profile.spineZ ? profile.spineZ(t) : (0.5 - t) * profile.length;
      baseY = profile.spineY(t);
      rx = profile.rx(t);
      ry = profile.ry(t);
    }

    const swayMask = profile.swimWave > 0 ? 0.15 + 0.85 * Math.pow(t, 0.9) : 0.10 + 0.90 * Math.pow(t, 1.25);
    const sway = Math.sin(time * profile.gaitSpeed - t * waveFreq) * profile.swayAmp * swayMask;
    const breath = Math.sin(time * 1.6 + t * 2.2) * 0.025;
    const nod = t < 0.28 ? -nodAmount * ((0.28 - t) / 0.28) * 0.30 : 0;
    const y = baseY + breath + nod;

    const boxiness = profile.boxiness ? profile.boxiness(t) : 0;
    const dorsalRidge = profile.dorsalRidge ? profile.dorsalRidge(t) : 0;
    const bellyDrop = profile.bellyDrop ? profile.bellyDrop(t) : 0;
    const ventralFlat = profile.ventralFlat ? profile.ventralFlat(t) : 0;

    let f = frames[i];
    if (!f) {
      f = {
        t,
        pos: new THREE.Vector3(),
        tangent: new THREE.Vector3(),
        normal: new THREE.Vector3(),
        binormal: new THREE.Vector3(),
      };
      frames[i] = f;
    }
    f.t = t;
    f.pos.set(sway, y, z);
    f.rx = rx;
    f.ry = ry;
    f.boxiness = boxiness;
    f.dorsalRidge = dorsalRidge;
    f.bellyDrop = bellyDrop;
    f.ventralFlat = ventralFlat;
    f.radius = Math.min(rx, ry * (1 - ventralFlat));
    f.halfLen = halfLen;
  }

  for (let i = 0; i < segs; i++) {
    const prev = frames[i > 0 ? i - 1 : 0].pos;
    const next = frames[i < segs - 1 ? i + 1 : segs - 1].pos;
    const f = frames[i];
    f.tangent.subVectors(next, prev);
    if (f.tangent.lengthSq() < 1e-8) f.tangent.set(0, 0, -1);
    f.tangent.normalize();

    // cross((0, 1, 0), tangent) == (tangent.z, 0, -tangent.x)
    f.binormal.set(f.tangent.z, 0, -f.tangent.x);
    if (f.binormal.lengthSq() < 1e-5) f.binormal.set(-1, 0, 0);
    f.binormal.normalize();
    f.normal.crossVectors(f.tangent, f.binormal).normalize();
  }
  return frames;
}

export function interpolateSpineFrame(frames, t, out = null) {
  const n = frames.length;
  const fIdx = clamp(t, 0, 1) * (n - 1);
  const i0 = Math.min(n - 1, Math.floor(fIdx));
  const i1 = Math.min(n - 1, i0 + 1);
  const alpha = fIdx - i0;
  const a = frames[i0];
  const b = frames[i1];

  const res = out || {
    t,
    pos: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    binormal: new THREE.Vector3(),
  };
  res.t = t;
  res.pos.copy(a.pos).lerp(b.pos, alpha);
  res.tangent.copy(a.tangent).lerp(b.tangent, alpha).normalize();
  res.binormal.copy(a.binormal).lerp(b.binormal, alpha).normalize();
  res.normal.crossVectors(res.tangent, res.binormal).normalize();
  res.rx = lerp(a.rx, b.rx, alpha);
  res.ry = lerp(a.ry, b.ry, alpha);
  res.radius = Math.min(res.rx, res.ry);
  return res;
}

function _shapeRingOffsets(cos, sin, rx, ry, boxiness, dorsalRidge, bellyDrop, ventralFlat) {
  let sc = cos;
  let ss = sin;
  if (boxiness > 0.005) {
    const exp = clamp(1 - boxiness, 0.55, 1.0);
    sc = (cos >= 0 ? 1 : -1) * Math.pow(Math.abs(cos), exp);
    ss = (sin >= 0 ? 1 : -1) * Math.pow(Math.abs(sin), exp);
  }
  let yScale = 1.0;
  if (sin > 0) {
    if (dorsalRidge !== 0) yScale += dorsalRidge * sin * sin * sin;
  } else {
    if (bellyDrop !== 0 || ventralFlat !== 0) yScale += (bellyDrop - ventralFlat) * sin * sin;
  }
  return { ox: sc * rx, oy: ss * ry * yScale };
}

export function updateLoftedPositions(geometry, frames, radialSegs = null) {
  const rSegs = radialSegs || geometry.userData?.radialSegs || DEFAULT_RADIAL_SEGS;
  const posAttr = geometry.attributes.position;
  const segs = frames.length;
  const ringStride = rSegs + 1;

  for (let i = 0; i < segs; i++) {
    const f = frames[i];
    const box = f.boxiness || 0;
    const dRidge = f.dorsalRidge || 0;
    const bDrop = f.bellyDrop || 0;
    const vFlat = f.ventralFlat || 0;
    const hasBox = box > 0.005;
    const exp = hasBox ? clamp(1 - box, 0.55, 1.0) : 1.0;
    const bvDelta = bDrop - vFlat;
    const bx = f.binormal.x;
    const by = f.binormal.y;
    const bz = f.binormal.z;
    const nx = f.normal.x;
    const ny = f.normal.y;
    const nz = f.normal.z;
    const px = f.pos.x;
    const py = f.pos.y;
    const pz = f.pos.z;

    for (let j = 0; j <= rSegs; j++) {
      const theta = (j / rSegs) * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const sc = hasBox ? (cos >= 0 ? 1 : -1) * Math.pow(Math.abs(cos), exp) : cos;
      const ss = hasBox ? (sin >= 0 ? 1 : -1) * Math.pow(Math.abs(sin), exp) : sin;
      let yScale = 1.0;
      if (sin > 0) {
        if (dRidge !== 0) yScale += dRidge * sin * sin * sin;
      } else if (bvDelta !== 0) {
        yScale += bvDelta * sin * sin;
      }
      const ox = sc * f.rx;
      const oy = ss * f.ry * yScale;
      const idx = i * ringStride + j;
      posAttr.setXYZ(idx, px + bx * ox + nx * oy, py + by * ox + ny * oy, pz + bz * ox + nz * oy);
    }
  }

  const arr = posAttr.array;
  const f0 = frames[0];
  const fN = frames[segs - 1];
  const noseCenterIdx = segs * ringStride;
  const tailCenterIdx = noseCenterIdx + 1;
  posAttr.setXYZ(
    noseCenterIdx,
    f0.pos.x - f0.tangent.x * f0.ry * 0.42,
    f0.pos.y - f0.tangent.y * f0.ry * 0.42,
    f0.pos.z - f0.tangent.z * f0.ry * 0.42
  );
  posAttr.setXYZ(
    tailCenterIdx,
    fN.pos.x + fN.tangent.x * fN.ry * 0.65,
    fN.pos.y + fN.tangent.y * fN.ry * 0.65,
    fN.pos.z + fN.tangent.z * fN.ry * 0.65
  );

  // Fast O(V) smooth outward normals directly on the (segs x rSegs) grid
  let normAttr = geometry.attributes.normal;
  if (!normAttr || normAttr.count !== posAttr.count) {
    normAttr = new THREE.BufferAttribute(new Float32Array(posAttr.count * 3), 3);
    geometry.setAttribute("normal", normAttr);
  }
  const nArr = normAttr.array;
  for (let i = 0; i < segs; i++) {
    const iPrev = i > 0 ? i - 1 : 0;
    const iNext = i < segs - 1 ? i + 1 : segs - 1;
    for (let j = 0; j <= rSegs; j++) {
      const jPrev = j > 0 ? j - 1 : rSegs - 1;
      const jNext = j < rSegs ? j + 1 : 1;

      const idxUPrev = (iPrev * ringStride + j) * 3;
      const idxUNext = (iNext * ringStride + j) * 3;
      const dux = arr[idxUNext] - arr[idxUPrev];
      const duy = arr[idxUNext + 1] - arr[idxUPrev + 1];
      const duz = arr[idxUNext + 2] - arr[idxUPrev + 2];

      const idxVPrev = (i * ringStride + jPrev) * 3;
      const idxVNext = (i * ringStride + jNext) * 3;
      const dvx = arr[idxVNext] - arr[idxVPrev];
      const dvy = arr[idxVNext + 1] - arr[idxVPrev + 1];
      const dvz = arr[idxVNext + 2] - arr[idxVPrev + 2];

      // dV x dU points outward (+Y on dorsal surface, -X on binormal=-X flank)
      let nx = dvy * duz - dvz * duy;
      let ny = dvz * dux - dvx * duz;
      let nz = dvx * duy - dvy * dux;
      const len = Math.hypot(nx, ny, nz);
      const outIdx = (i * ringStride + j) * 3;
      if (len > 1e-8) {
        const inv = 1 / len;
        nArr[outIdx] = nx * inv;
        nArr[outIdx + 1] = ny * inv;
        nArr[outIdx + 2] = nz * inv;
      } else {
        nArr[outIdx] = 0;
        nArr[outIdx + 1] = 1;
        nArr[outIdx + 2] = 0;
      }
    }
  }
  normAttr.setXYZ(noseCenterIdx, -f0.tangent.x, -f0.tangent.y, -f0.tangent.z);
  normAttr.setXYZ(tailCenterIdx, fN.tangent.x, fN.tangent.y, fN.tangent.z);

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  geometry.boundingBox = null;
  geometry.boundingSphere = null;
}

function buildLoftedBodyGeometry(frames, radialSegs = DEFAULT_RADIAL_SEGS) {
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
  uvs[segs * ringStride * 2] = 0.5;
  uvs[segs * ringStride * 2 + 1] = 0.0;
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
  geo.userData.radialSegs = radialSegs;
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  updateLoftedPositions(geo, frames, radialSegs);
  return geo;
}

// ---------- Organic Multi-Spline Procedural Sculpting Primitives ----------

function _mergeClean(parts) {
  if (!parts || parts.length === 0) {
    return buildCurveTubeGeometry(
      [
        { pos: [0, 0, -0.04], rx: 0.04, ry: 0.04 },
        { pos: [0, 0, 0.04], rx: 0.04, ry: 0.04 },
      ],
      8,
      6
    );
  }
  const nonIndexed = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    return g;
  });
  const merged = mergeGeometries(nonIndexed, false);
  for (const p of parts) p.dispose();
  for (const g of nonIndexed) g.dispose();
  return merged;
}

function _samplePointParams(points, u) {
  const last = points.length - 1;
  const f = clamp(u, 0, 1) * last;
  const i0 = Math.min(last, Math.floor(f));
  const i1 = Math.min(last, i0 + 1);
  const a = f - i0;
  const p0 = points[i0];
  const p1 = points[i1];
  return {
    rx: lerp(p0.rx, p1.rx, a),
    ry: lerp(p0.ry, p1.ry, a),
    boxiness: lerp(p0.boxiness || 0, p1.boxiness || 0, a),
    dorsalRidge: lerp(p0.dorsalRidge || 0, p1.dorsalRidge || 0, a),
    bellyDrop: lerp(p0.bellyDrop || 0, p1.bellyDrop || 0, a),
    ventralFlat: lerp(p0.ventralFlat || 0, p1.ventralFlat || 0, a),
  };
}

export function buildCurveTubeGeometry(
  points,
  radialSegs = 14,
  tubularSegs = 16,
  upHint = null,
  { capStart = true, capEnd = true } = {}
) {
  const vecs = points.map((p) => new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]));
  const curve = new THREE.CatmullRomCurve3(vecs, false, "centripetal", 0.5);
  const segs = Math.max(4, tubularSegs);
  const ringStride = radialSegs + 1;
  const baseVerts = (segs + 1) * ringStride;
  const vertCount = baseVerts + (capStart ? 1 : 0) + (capEnd ? 1 : 0);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  const tangents = [];
  const centers = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    centers.push(curve.getPoint(u));
    const tan = curve.getTangent(u);
    if (tan.lengthSq() < 1e-8) tan.set(0, 0, 1);
    tangents.push(tan.normalize());
  }

  // Rotation-minimizing parallel-transport frames (zero gimbal-lock twist)
  const normals = [];
  const binormals = [];
  const initUp = upHint ? upHint.clone().normalize() : new THREE.Vector3(0, 1, 0);
  if (Math.abs(initUp.dot(tangents[0])) > 0.92) {
    initUp.set(0, 0, 1);
  }
  const b0 = new THREE.Vector3().crossVectors(initUp, tangents[0]).normalize();
  const n0 = new THREE.Vector3().crossVectors(tangents[0], b0).normalize();
  normals.push(n0);
  binormals.push(b0);

  for (let i = 1; i <= segs; i++) {
    const prevT = tangents[i - 1];
    const currT = tangents[i];
    const q = new THREE.Quaternion().setFromUnitVectors(prevT, currT);
    const ni = normals[i - 1].clone().applyQuaternion(q).normalize();
    const bi = new THREE.Vector3().crossVectors(ni, currT).normalize();
    normals.push(ni);
    binormals.push(bi);
  }

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const c = centers[i];
    const b = binormals[i];
    const n = normals[i];
    const prm = _samplePointParams(points, u);
    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const { ox, oy } = _shapeRingOffsets(
        Math.cos(theta),
        Math.sin(theta),
        prm.rx,
        prm.ry,
        prm.boxiness,
        prm.dorsalRidge,
        prm.bellyDrop,
        prm.ventralFlat
      );
      const idx = i * ringStride + j;
      positions[idx * 3] = c.x + b.x * ox + n.x * oy;
      positions[idx * 3 + 1] = c.y + b.y * ox + n.y * oy;
      positions[idx * 3 + 2] = c.z + b.z * ox + n.z * oy;
      uvs[idx * 2] = j / radialSegs;
      uvs[idx * 2 + 1] = u;
    }
  }

  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ringStride + j;
      const b = a + 1;
      const c = (i + 1) * ringStride + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  let nextCapIdx = baseVerts;
  if (capStart) {
    const startCapIdx = nextCapIdx++;
    const pStart = _samplePointParams(points, 0);
    const capOffset0 = Math.min(pStart.rx, pStart.ry) * 0.45;
    positions[startCapIdx * 3] = centers[0].x - tangents[0].x * capOffset0;
    positions[startCapIdx * 3 + 1] = centers[0].y - tangents[0].y * capOffset0;
    positions[startCapIdx * 3 + 2] = centers[0].z - tangents[0].z * capOffset0;
    uvs[startCapIdx * 2] = 0.5;
    uvs[startCapIdx * 2 + 1] = 0.0;
    for (let j = 0; j < radialSegs; j++) {
      indices.push(startCapIdx, j, j + 1);
    }
  }
  if (capEnd) {
    const endCapIdx = nextCapIdx++;
    const pEnd = _samplePointParams(points, 1);
    const capOffset1 = Math.min(pEnd.rx, pEnd.ry) * 0.45;
    positions[endCapIdx * 3] = centers[segs].x + tangents[segs].x * capOffset1;
    positions[endCapIdx * 3 + 1] = centers[segs].y + tangents[segs].y * capOffset1;
    positions[endCapIdx * 3 + 2] = centers[segs].z + tangents[segs].z * capOffset1;
    uvs[endCapIdx * 2] = 0.5;
    uvs[endCapIdx * 2 + 1] = 1.0;
    const base = segs * ringStride;
    for (let j = 0; j < radialSegs; j++) {
      indices.push(endCapIdx, base + j + 1, base + j);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildFoilFinGeometry({
  length = 0.8,
  rootChord = 0.34,
  tipChord = 0.08,
  thickness = 0.07,
  sweep = -0.28,
  arch = 0.04,
  dihedral = 0.0,
  spanSegs = 14,
  chordSegs = 12,
  dir = 1,
}) {
  const ringSegs = chordSegs * 2;
  const ringStride = ringSegs + 1;
  const vertCount = (spanSegs + 1) * ringStride + 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  for (let i = 0; i <= spanSegs; i++) {
    const u = i / spanSegs;
    const x = dir * u * length;
    const yBase = dihedral * u + arch * Math.sin(u * Math.PI);
    const chord = lerp(rootChord, tipChord, Math.pow(u, 0.8));
    const leadZ = sweep * Math.pow(u, 1.25);
    const thickScale = (1 - 0.72 * Math.pow(u, 0.9)) * Math.sin((1 - u * 0.85) * Math.PI * 0.5);

    for (let j = 0; j <= ringSegs; j++) {
      const ang = (j / ringSegs) * Math.PI * 2;
      const c = 0.5 * (1 - Math.cos(ang)); // 0 at leading edge, 1 at trailing edge
      const sideSign = Math.sin(ang);
      const naca =
        5.0 *
        (0.2969 * Math.sqrt(Math.max(0, c)) - 0.126 * c - 0.3516 * c * c + 0.2843 * c * c * c - 0.1036 * Math.pow(c, 4));
      const y = yBase + sideSign * thickness * naca * thickScale;
      const z = leadZ + (0.28 - c) * chord;

      const idx = i * ringStride + j;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = j / ringSegs;
      uvs[idx * 2 + 1] = u;
    }
  }

  const rootCap = (spanSegs + 1) * ringStride;
  const tipCap = rootCap + 1;
  positions[rootCap * 3] = 0;
  positions[rootCap * 3 + 1] = 0;
  positions[rootCap * 3 + 2] = 0;
  uvs[rootCap * 2] = 0.5;
  uvs[rootCap * 2 + 1] = 0;

  positions[tipCap * 3] = dir * length * 1.02;
  positions[tipCap * 3 + 1] = dihedral + arch * 0.05;
  positions[tipCap * 3 + 2] = sweep - tipChord * 0.2;
  uvs[tipCap * 2] = 0.5;
  uvs[tipCap * 2 + 1] = 1;

  for (let i = 0; i < spanSegs; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * ringStride + j;
      const b = a + 1;
      const c = (i + 1) * ringStride + j;
      const d = c + 1;
      if (dir >= 0) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  }
  for (let j = 0; j < ringSegs; j++) {
    const base = spanSegs * ringStride;
    if (dir >= 0) {
      indices.push(rootCap, j, j + 1);
      indices.push(tipCap, base + j + 1, base + j);
    } else {
      indices.push(rootCap, j + 1, j);
      indices.push(tipCap, base + j, base + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildScallopedFrillGeometry({ width = 0.96, height = 0.72, thickness = 0.08, curvature = 0.24, scallops = 11 }) {
  const uSegs = 28;
  const vSegs = 12;
  const ringCols = uSegs + 1;
  const layerVerts = (vSegs + 1) * ringCols;
  const vertCount = layerVerts * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const zSign = sideIdx === 0 ? 1 : -1;
    const offset = sideIdx * layerVerts;
    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs; // 0 skull root .. 1 scalloped outer crest
      for (let iu = 0; iu <= uSegs; iu++) {
        const u = iu / uSegs;
        const phi = (u - 0.5) * Math.PI * 1.02; // upper & cheek fan without dipping under chin
        const epoccipital = 1.0 + 0.13 * Math.pow(Math.max(0, Math.cos(phi * (scallops * 0.55))), 2) * Math.pow(v, 1.4);
        const rX = (0.14 + v * (width * 0.5 - 0.14)) * epoccipital;
        const rY = (0.10 + v * (height - 0.10)) * epoccipital;
        const x = Math.sin(phi) * rX;
        const y = Math.max(-0.04, Math.cos(phi) * rY);
        const saddleZ = -Math.pow(v, 1.25) * 0.28 + curvature * Math.cos(phi) * v * (1 - 0.45 * v);
        const localT = thickness * 0.5 * (1 - 0.72 * Math.pow(v, 1.5)) * Math.sin(Math.PI * 0.5 * (1 - 0.35 * v));

        const idx = offset + iv * ringCols + iu;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = saddleZ + zSign * localT;
        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = v;
      }
    }
  }

  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a0 = iv * ringCols + iu;
      const b0 = a0 + 1;
      const c0 = (iv + 1) * ringCols + iu;
      const d0 = c0 + 1;
      indices.push(a0, b0, c0, b0, d0, c0);

      const a1 = layerVerts + a0;
      const b1 = layerVerts + b0;
      const c1 = layerVerts + c0;
      const d1 = layerVerts + d0;
      indices.push(a1, c1, b1, b1, c1, d1);
    }
  }
  // Stitch outer scalloped rim + lateral edges
  for (let iu = 0; iu < uSegs; iu++) {
    const f0 = vSegs * ringCols + iu;
    const b0 = layerVerts + f0;
    indices.push(f0, f0 + 1, b0, f0 + 1, b0 + 1, b0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildPentagonalPlateGeometry({ baseWidth = 0.22, midWidth = 0.34, height = 0.52, thickness = 0.045 }) {
  // 5-profile kite cross-sections lofted cleanly for authentic Stegosaurus plate
  return buildCurveTubeGeometry(
    [
      { pos: [0, 0.0, 0], rx: thickness * 0.65, ry: baseWidth * 0.5, boxiness: 0.22 },
      { pos: [0, height * 0.26, -0.01], rx: thickness * 0.52, ry: midWidth * 0.48, boxiness: 0.35 },
      { pos: [0, height * 0.58, -0.02], rx: thickness * 0.35, ry: midWidth * 0.52, boxiness: 0.32 },
      { pos: [0, height * 0.85, -0.03], rx: thickness * 0.20, ry: midWidth * 0.24, boxiness: 0.25 },
      { pos: [0, height, -0.04], rx: 0.008, ry: 0.025 },
    ],
    10,
    8,
    new THREE.Vector3(0, 0, 1)
  );
}

// ---------- Spine-Basis Skinning for Dorsal Sails, Plates, Flukes & Light Crests ----------

function _findFrameIntervalByZ(frames, z) {
  const n = frames.length;
  if (z >= frames[0].pos.z) return { i0: 0, i1: 1, alpha: 0 };
  if (z <= frames[n - 1].pos.z) return { i0: n - 2, i1: n - 1, alpha: 1 };
  for (let i = 0; i < n - 1; i++) {
    const z0 = frames[i].pos.z;
    const z1 = frames[i + 1].pos.z;
    if (z <= z0 + 1e-5 && z >= z1 - 1e-5) {
      const span = z0 - z1;
      const alpha = span > 1e-6 ? clamp((z0 - z) / span, 0, 1) : 0;
      return { i0: i, i1: i + 1, alpha };
    }
  }
  return { i0: n - 2, i1: n - 1, alpha: 1 };
}

export function bindGeometryToSpine(geometry, restFrames, profileLength = 4.0) {
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  const pos = geometry.attributes.position;
  const norm = geometry.attributes.normal;
  const count = pos.count;

  const u0 = new Uint16Array(count);
  const alphaArr = new Float32Array(count);
  const localPos = new Float32Array(count * 3);
  const localNorm = new Float32Array(count * 3);

  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const origin = new THREE.Vector3();
  const b = new THREE.Vector3();
  const upN = new THREE.Vector3();
  const t = new THREE.Vector3();
  const delta = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(norm, i).normalize();

    const interval = _findFrameIntervalByZ(restFrames, p.z);
    const f0 = restFrames[interval.i0];
    const f1 = restFrames[interval.i1];
    const a = interval.alpha;

    origin.copy(f0.pos).lerp(f1.pos, a);
    b.copy(f0.binormal).lerp(f1.binormal, a).normalize();
    t.copy(f0.tangent).lerp(f1.tangent, a).normalize();
    upN.crossVectors(t, b).normalize();

    delta.subVectors(p, origin);
    localPos[i * 3] = delta.dot(b);
    localPos[i * 3 + 1] = delta.dot(upN);
    localPos[i * 3 + 2] = delta.dot(t);

    localNorm[i * 3] = n.dot(b);
    localNorm[i * 3 + 1] = n.dot(upN);
    localNorm[i * 3 + 2] = n.dot(t);

    u0[i] = interval.i0;
    alphaArr[i] = a;
  }

  geometry.userData.spineSkin = { u0, alpha: alphaArr, localPos, localNorm, profileLength };
  return geometry;
}

const _defOrigin = new THREE.Vector3();
const _defB = new THREE.Vector3();
const _defT = new THREE.Vector3();
const _defUp = new THREE.Vector3();

export function deformSpineBoundGeometry(geometry, currentFrames) {
  const skin = geometry?.userData?.spineSkin;
  if (!skin || !currentFrames || currentFrames.length < 2) return;

  const { u0, alpha, localPos, localNorm } = skin;
  const posAttr = geometry.attributes.position;
  const normAttr = geometry.attributes.normal;
  const count = posAttr.count;
  const maxIdx = currentFrames.length - 1;

  for (let i = 0; i < count; i++) {
    const i0 = Math.min(maxIdx - 1, u0[i]);
    const i1 = i0 + 1;
    const a = alpha[i];
    const f0 = currentFrames[i0];
    const f1 = currentFrames[i1];

    _defOrigin.copy(f0.pos).lerp(f1.pos, a);
    _defB.copy(f0.binormal).lerp(f1.binormal, a).normalize();
    _defT.copy(f0.tangent).lerp(f1.tangent, a).normalize();
    _defUp.crossVectors(_defT, _defB).normalize();

    const lx = localPos[i * 3];
    const ly = localPos[i * 3 + 1];
    const lz = localPos[i * 3 + 2];
    posAttr.setXYZ(
      i,
      _defOrigin.x + _defB.x * lx + _defUp.x * ly + _defT.x * lz,
      _defOrigin.y + _defB.y * lx + _defUp.y * ly + _defT.y * lz,
      _defOrigin.z + _defB.z * lx + _defUp.z * ly + _defT.z * lz
    );

    if (normAttr) {
      const nx = localNorm[i * 3];
      const ny = localNorm[i * 3 + 1];
      const nz = localNorm[i * 3 + 2];
      normAttr.setXYZ(
        i,
        _defB.x * nx + _defUp.x * ny + _defT.x * nz,
        _defB.y * nx + _defUp.y * ny + _defT.y * nz,
        _defB.z * nx + _defUp.z * ny + _defT.z * nz
      );
    }
  }
  posAttr.needsUpdate = true;
  if (normAttr) normAttr.needsUpdate = true;
  geometry.boundingBox = null;
  geometry.boundingSphere = null;
}

// ---------- Bertin #7 Dorsal Light Crests (Curved Luminous Filaments) ----------

function _buildCurvedFilamentBlade(length = 0.56, baseWidth = 0.085) {
  const segsY = 7;
  const cols = 3;
  const vertCount = (segsY + 1) * cols;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  for (let iy = 0; iy <= segsY; iy++) {
    const v = iy / segsY;
    const halfW = baseWidth * 0.5 * (1 - Math.pow(v, 1.35)) * Math.sin(clamp(0.18 + v * 0.82, 0, 1) * Math.PI * 0.5);
    const y = v * length;
    const sweepBack = -Math.pow(v, 1.8) * length * 0.24;
    for (let ix = 0; ix < cols; ix++) {
      const u = ix / (cols - 1);
      const x = (u - 0.5) * 2 * Math.max(0.004, halfW);
      const centerRidge = ix === 1 ? 0.012 * (1 - v) : 0.0;
      const idx = iy * cols + ix;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = sweepBack + centerRidge;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < cols - 1; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = (iy + 1) * cols + ix;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildDorsalCrestsGeometry(frames, crestAngleDeg = 55) {
  const rad = THREE.MathUtils.degToRad(clamp(crestAngleDeg, 15, 85));
  const parts = [];
  const meta = [];

  const bladeCount = 8;
  for (let k = 0; k < bladeCount; k++) {
    const t = 0.24 + k * 0.068;
    const f = interpolateSpineFrame(frames, t);
    const len = 0.44 + 0.26 * Math.sin((k / (bladeCount - 1)) * Math.PI);
    const tilt = Math.PI * 0.5 - rad; // 85 deg -> nearly vertical; 15 deg -> swept back
    for (const side of [-1, 1]) {
      const blade = _buildCurvedFilamentBlade(len, 0.088);
      blade.rotateX(-tilt * 0.85);
      blade.rotateZ(side * (0.26 + (1 - rad / 1.5) * 0.34));
      blade.translate(f.pos.x + side * f.rx * 0.36, f.pos.y + f.ry * 0.68, f.pos.z);
      parts.push(blade);
      meta.push({ t, side, angleDeg: crestAngleDeg });
    }
  }
  const merged = _mergeClean(parts);
  const lengthApprox = Math.abs(frames[0].pos.z - frames[frames.length - 1].pos.z);
  bindGeometryToSpine(merged, frames, lengthApprox);
  return { geo: merged, meta };
}

// ---------- Species-Specific Cranium + Articulated Mandible Sculptors ----------

function _buildHeadParts(profile, frames) {
  const attachT = profile.headAttachT ?? 0.08;
  const f = interpolateSpineFrame(frames, attachT);
  const restPos = f.pos.clone();
  const lookMatrix = new THREE.Matrix4().makeBasis(f.binormal.clone().negate(), f.normal, f.tangent.clone().negate());
  const restQuat = new THREE.Quaternion().setFromRotationMatrix(lookMatrix);
  // Apply mild pitch tilt per species
  if (profile.headAngle) {
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), profile.headAngle);
    restQuat.multiply(pitchQ);
  }

  const upperParts = [];
  let jawGeo;
  let jawPivot = [0, -0.06, -0.05];

  switch (profile.id) {
    case "trex": {
      // Deep boxy tyrannosaur skull with prominent postorbital horns & brow crests
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.05, -0.14], rx: 0.24, ry: 0.22, boxiness: 0.36, ventralFlat: 0.14 },
            { pos: [0, 0.07, 0.12], rx: 0.22, ry: 0.21, boxiness: 0.34, ventralFlat: 0.14 },
            { pos: [0, 0.04, 0.42], rx: 0.14, ry: 0.16, boxiness: 0.30, ventralFlat: 0.12 },
            { pos: [0, 0.01, 0.68], rx: 0.085, ry: 0.10, boxiness: 0.22, ventralFlat: 0.10 },
          ],
          16,
          16,
          null,
          { capStart: false, capEnd: true }
        )
      );
      // Brow lacrimal horns + nasal ridge
      for (const side of [-1, 1]) {
        upperParts.push(
          buildCurveTubeGeometry(
            [
              { pos: [side * 0.13, 0.21, 0.02], rx: 0.05, ry: 0.045 },
              { pos: [side * 0.15, 0.28, 0.12], rx: 0.036, ry: 0.045 },
              { pos: [side * 0.12, 0.22, 0.26], rx: 0.02, ry: 0.025 },
            ],
            8,
            8,
            null,
            { capStart: false, capEnd: true }
          )
        );
      }
      jawPivot = [0, -0.08, -0.06];
      jawGeo = buildCurveTubeGeometry(
        [
          { pos: [0, 0.0, 0.02], rx: 0.18, ry: 0.10, boxiness: 0.30 },
          { pos: [0, -0.02, 0.26], rx: 0.14, ry: 0.095, boxiness: 0.28 },
          { pos: [0, -0.01, 0.56], rx: 0.09, ry: 0.075, boxiness: 0.22 },
          { pos: [0, 0.01, 0.71], rx: 0.055, ry: 0.048 },
        ],
        12,
        12,
        null,
        { capStart: false, capEnd: true }
      );
      break;
    }

    case "spinosaurus": {
      // Elongated croc-like snout with terminal spoon rosette & tall nasal crest
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.06, -0.14], rx: 0.17, ry: 0.17, boxiness: 0.22 },
            { pos: [0, 0.05, 0.14], rx: 0.12, ry: 0.13, boxiness: 0.20, dorsalRidge: 0.28 },
            { pos: [0, 0.02, 0.52], rx: 0.068, ry: 0.08, dorsalRidge: 0.20 },
            { pos: [0, 0.00, 0.80], rx: 0.075, ry: 0.068 }, // terminal rosette
            { pos: [0, -0.01, 0.88], rx: 0.045, ry: 0.042 },
          ],
          14,
          18,
          null,
          { capStart: false, capEnd: true }
        )
      );
      // Nasal sagittal crest between orbits
      upperParts.push(
        buildFoilFinGeometry({
          length: 0.20,
          rootChord: 0.22,
          tipChord: 0.08,
          thickness: 0.04,
          sweep: -0.06,
          dir: 1,
        })
          .rotateZ(Math.PI * 0.5)
          .translate(0, 0.14, 0.12)
      );
      jawPivot = [0, -0.06, -0.06];
      jawGeo = buildCurveTubeGeometry(
        [
          { pos: [0, 0.0, 0.02], rx: 0.13, ry: 0.07, boxiness: 0.18 },
          { pos: [0, -0.02, 0.40], rx: 0.07, ry: 0.055 },
          { pos: [0, -0.01, 0.78], rx: 0.062, ry: 0.048 },
          { pos: [0, 0.0, 0.88], rx: 0.036, ry: 0.032 },
        ],
        12,
        14,
        null,
        { capStart: false, capEnd: true }
      );
      break;
    }

    case "velociraptor": {
      // Sleek agile theropod skull + feathered occipital crest
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.04, -0.10], rx: 0.12, ry: 0.11, boxiness: 0.18 },
            { pos: [0, 0.03, 0.12], rx: 0.095, ry: 0.095, boxiness: 0.16 },
            { pos: [0, 0.01, 0.36], rx: 0.055, ry: 0.062 },
            { pos: [0, -0.005, 0.49], rx: 0.032, ry: 0.036 },
          ],
          12,
          14,
          null,
          { capStart: false, capEnd: true }
        )
      );
      for (const side of [-0.035, 0, 0.035]) {
        upperParts.push(
          buildCurveTubeGeometry(
            [
              { pos: [side, 0.11, -0.06], rx: 0.014, ry: 0.024 },
              { pos: [side * 1.4, 0.16, -0.22], rx: 0.009, ry: 0.018 },
              { pos: [side * 1.7, 0.14, -0.34], rx: 0.004, ry: 0.008 },
            ],
            8,
            8,
            null,
            { capStart: false, capEnd: true }
          )
        );
      }
      jawPivot = [0, -0.045, -0.04];
      jawGeo = buildCurveTubeGeometry(
        [
          { pos: [0, 0.0, 0.0], rx: 0.095, ry: 0.05 },
          { pos: [0, -0.01, 0.25], rx: 0.055, ry: 0.042 },
          { pos: [0, 0.0, 0.46], rx: 0.028, ry: 0.026 },
        ],
        10,
        10,
        null,
        { capStart: false, capEnd: true }
      );
      break;
    }

    case "brachiosaurus": {
      // Iconic arched nasal dome crest + delicate cropping muzzle
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.02, -0.10], rx: 0.12, ry: 0.13 },
            { pos: [0, 0.07, 0.06], rx: 0.105, ry: 0.16, dorsalRidge: 0.35 },
            { pos: [0, 0.01, 0.25], rx: 0.085, ry: 0.09 },
            { pos: [0, -0.02, 0.38], rx: 0.068, ry: 0.058 },
          ],
          14,
          14,
          null,
          { capStart: false, capEnd: true }
        )
      );
      jawPivot = [0, -0.05, -0.04];
      jawGeo = buildCurveTubeGeometry(
        [
          { pos: [0, 0.0, 0.0], rx: 0.09, ry: 0.055 },
          { pos: [0, -0.02, 0.20], rx: 0.07, ry: 0.045 },
          { pos: [0, -0.01, 0.36], rx: 0.05, ry: 0.036 },
        ],
        10,
        10,
        null,
        { capStart: false, capEnd: true }
      );
      break;
    }

    case "triceratops": {
      // Broad ceratopsian cranium + parrot beak + scalloped epoccipital frill + 3 horns
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.03, -0.12], rx: 0.23, ry: 0.22, boxiness: 0.22 },
            { pos: [0, 0.02, 0.15], rx: 0.20, ry: 0.20, boxiness: 0.20 },
            { pos: [0, -0.04, 0.42], rx: 0.12, ry: 0.14, dorsalRidge: 0.25 },
            { pos: [0, -0.11, 0.58], rx: 0.065, ry: 0.085 }, // hooked rostral beak
          ],
          16,
          14
        )
      );
      // Iconic scalloped parietal shield frill arching up & back
      upperParts.push(
        buildScallopedFrillGeometry({ width: 1.02, height: 0.74, thickness: 0.085, curvature: 0.24, scallops: 11 })
          .rotateX(-0.38)
          .translate(0, 0.08, -0.10)
      );
      // Two curved brow horns
      for (const side of [-1, 1]) {
        upperParts.push(
          buildCurveTubeGeometry(
            [
              { pos: [side * 0.17, 0.17, 0.06], rx: 0.068, ry: 0.068 },
              { pos: [side * 0.22, 0.24, 0.32], rx: 0.046, ry: 0.046 },
              { pos: [side * 0.20, 0.31, 0.56], rx: 0.025, ry: 0.025 },
              { pos: [side * 0.17, 0.39, 0.70], rx: 0.008, ry: 0.008 },
            ],
            12,
            14,
            null,
            { capStart: false, capEnd: true }
          )
        );
      }
      // Nasal horn
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.08, 0.36], rx: 0.052, ry: 0.058 },
            { pos: [0, 0.21, 0.45], rx: 0.032, ry: 0.035 },
            { pos: [0, 0.33, 0.52], rx: 0.010, ry: 0.010 },
          ],
          10,
          10,
          null,
          { capStart: false, capEnd: true }
        )
      );
      jawPivot = [0, -0.09, -0.05];
      jawGeo = buildCurveTubeGeometry(
        [
          { pos: [0, 0.0, 0.0], rx: 0.16, ry: 0.085 },
          { pos: [0, -0.02, 0.26], rx: 0.12, ry: 0.075 },
          { pos: [0, -0.04, 0.48], rx: 0.06, ry: 0.05 },
        ],
        12,
        10,
        null,
        { capStart: false, capEnd: true }
      );
      break;
    }

    case "stegosaurus": {
      // Narrow low-slung ornithischian skull & beak
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.02, -0.08], rx: 0.105, ry: 0.105 },
            { pos: [0, 0.01, 0.12], rx: 0.075, ry: 0.082 },
            { pos: [0, -0.02, 0.32], rx: 0.042, ry: 0.048 },
          ],
          12,
          12,
          null,
          { capStart: false, capEnd: true }
        )
      );
      jawPivot = [0, -0.04, -0.03];
      jawGeo = buildCurveTubeGeometry(
        [
          { pos: [0, 0.0, 0.0], rx: 0.08, ry: 0.045 },
          { pos: [0, -0.01, 0.22], rx: 0.045, ry: 0.032 },
          { pos: [0, -0.02, 0.33], rx: 0.030, ry: 0.024 },
        ],
        10,
        8,
        null,
        { capStart: false, capEnd: true }
      );
      break;
    }

    case "mosasaurus": {
      // Heavy streamlined marine mosasaur cranium + long toothed jaws
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.04, -0.14], rx: 0.19, ry: 0.16, boxiness: 0.18 },
            { pos: [0, 0.03, 0.16], rx: 0.14, ry: 0.13, boxiness: 0.15 },
            { pos: [0, 0.01, 0.52], rx: 0.078, ry: 0.08 },
            { pos: [0, 0.00, 0.78], rx: 0.04, ry: 0.042 },
          ],
          14,
          16,
          null,
          { capStart: false, capEnd: true }
        )
      );
      jawPivot = [0, -0.06, -0.08];
      jawGeo = buildCurveTubeGeometry(
        [
          { pos: [0, 0.0, 0.0], rx: 0.15, ry: 0.075 },
          { pos: [0, -0.01, 0.34], rx: 0.10, ry: 0.062 },
          { pos: [0, 0.0, 0.76], rx: 0.035, ry: 0.034 },
        ],
        12,
        12,
        null,
        { capStart: false, capEnd: true }
      );
      break;
    }

    case "plesiosaurus": {
      // Sleek compact plesiosaur head with tapering piscivorous snout
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.02, -0.08], rx: 0.10, ry: 0.095 },
            { pos: [0, 0.01, 0.12], rx: 0.075, ry: 0.07 },
            { pos: [0, 0.00, 0.34], rx: 0.040, ry: 0.038 },
          ],
          12,
          12,
          null,
          { capStart: false, capEnd: true }
        )
      );
      jawPivot = [0, -0.035, -0.03];
      jawGeo = buildCurveTubeGeometry(
        [
          { pos: [0, 0.0, 0.0], rx: 0.08, ry: 0.042 },
          { pos: [0, 0.0, 0.28], rx: 0.036, ry: 0.028 },
        ],
        10,
        10,
        null,
        { capStart: false, capEnd: true }
      );
      break;
    }

    case "ichthyosaurus": {
      // Dolphin-like domed skull with long pointed rostrum & orbital eye ridges
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.02, -0.14], rx: 0.16, ry: 0.15 },
            { pos: [0, 0.02, 0.08], rx: 0.11, ry: 0.11, dorsalRidge: 0.15 },
            { pos: [0, 0.005, 0.34], rx: 0.048, ry: 0.048 },
            { pos: [0, 0.0, 0.62], rx: 0.02, ry: 0.022 },
          ],
          14,
          14,
          null,
          { capStart: false, capEnd: true }
        )
      );
      jawPivot = [0, -0.04, -0.04];
      jawGeo = buildCurveTubeGeometry(
        [
          { pos: [0, 0.0, 0.0], rx: 0.11, ry: 0.055 },
          { pos: [0, 0.0, 0.28], rx: 0.045, ry: 0.035 },
          { pos: [0, 0.0, 0.60], rx: 0.018, ry: 0.018 },
        ],
        10,
        10,
        null,
        { capStart: false, capEnd: true }
      );
      break;
    }

    case "pteranodon": {
      // Swept-back pointed occipital crest + needle-sharp toothless spear beak
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.04, -0.10], rx: 0.11, ry: 0.11 },
            { pos: [0, 0.03, 0.10], rx: 0.08, ry: 0.09 },
            { pos: [0, 0.02, 0.44], rx: 0.038, ry: 0.046 },
            { pos: [0, 0.02, 0.78], rx: 0.012, ry: 0.015 },
          ],
          12,
          14,
          null,
          { capStart: false, capEnd: true }
        )
      );
      // Iconic swept-back cranial crest blade
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.06, -0.02], rx: 0.045, ry: 0.11 },
            { pos: [0, 0.22, -0.32], rx: 0.032, ry: 0.085 },
            { pos: [0, 0.38, -0.66], rx: 0.016, ry: 0.042 },
            { pos: [0, 0.46, -0.84], rx: 0.006, ry: 0.012 },
          ],
          10,
          14,
          null,
          { capStart: false, capEnd: true }
        )
      );
      jawPivot = [0, -0.03, -0.03];
      jawGeo = buildCurveTubeGeometry(
        [
          { pos: [0, 0.0, 0.0], rx: 0.07, ry: 0.04 },
          { pos: [0, 0.0, 0.35], rx: 0.032, ry: 0.028 },
          { pos: [0, 0.01, 0.74], rx: 0.010, ry: 0.012 },
        ],
        10,
        10,
        null,
        { capStart: false, capEnd: true }
      );
      break;
    }

    case "quetzalcoatlus":
    default: {
      // Giant azhdarchid spear beak with tall sagittal mid-beak crest
      upperParts.push(
        buildCurveTubeGeometry(
          [
            { pos: [0, 0.04, -0.10], rx: 0.11, ry: 0.12 },
            { pos: [0, 0.04, 0.18], rx: 0.072, ry: 0.10, dorsalRidge: 0.40 },
            { pos: [0, 0.02, 0.56], rx: 0.038, ry: 0.055 },
            { pos: [0, 0.01, 0.96], rx: 0.012, ry: 0.016 },
          ],
          12,
          16,
          null,
          { capStart: false, capEnd: true }
        )
      );
      // Azhdarchid cranial ridge crest
      upperParts.push(
        buildFoilFinGeometry({
          length: 0.26,
          rootChord: 0.44,
          tipChord: 0.10,
          thickness: 0.04,
          sweep: -0.12,
          dir: 1,
        })
          .rotateZ(Math.PI * 0.5)
          .translate(0, 0.08, 0.16)
      );
      jawPivot = [0, -0.035, -0.04];
      jawGeo = buildCurveTubeGeometry(
        [
          { pos: [0, 0.0, 0.0], rx: 0.068, ry: 0.042 },
          { pos: [0, -0.01, 0.44], rx: 0.032, ry: 0.03 },
          { pos: [0, 0.0, 0.90], rx: 0.010, ry: 0.012 },
        ],
        10,
        12,
        null,
        { capStart: false, capEnd: true }
      );
      break;
    }
  }

  return {
    attachT,
    restPos,
    restQuat,
    upperGeo: _mergeClean(upperParts),
    jawPivot,
    jawGeo,
  };
}

// ---------- Spine-Skinned Dorsal & Caudal Feature Sculptors ----------

function _buildSpinosaurusSailAndTail(frames) {
  const parts = [];

  // 1. Continuous 3D M-notched ribbed dorsal neural sail over frames t = 0.22..0.67
  const uSegs = 26;
  const vSegs = 9;
  const cols = uSegs + 1;
  const sideVerts = (vSegs + 1) * cols;
  const sailPos = new Float32Array(sideVerts * 2 * 3);
  const sailUvs = new Float32Array(sideVerts * 2 * 2);
  const sailIndices = [];

  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const xSign = sideIdx === 0 ? 1 : -1;
    const offset = sideIdx * sideVerts;
    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      for (let iu = 0; iu <= uSegs; iu++) {
        const u = iu / uSegs;
        const t = lerp(0.22, 0.67, u);
        const f = interpolateSpineFrame(frames, t);
        // Authentic Spinosaurus aegyptiacus M-notched crest envelope
        const baseEnvelope = Math.sin(Math.pow(u, 0.85) * Math.PI);
        const saddleDip = 1.0 - 0.24 * Math.exp(-Math.pow((u - 0.44) / 0.11, 2));
        const ribRelief = 0.015 * Math.pow(Math.max(0, Math.sin(u * Math.PI * 10)), 2) * (1 - 0.35 * v);
        const sailH = (0.14 + 1.18 * baseEnvelope * saddleDip) * v;
        const thick = (0.055 * (1 - 0.84 * Math.pow(v, 1.3)) + ribRelief) * (0.35 + 0.65 * baseEnvelope);

        const idx = offset + iv * cols + iu;
        sailPos[idx * 3] = f.pos.x + xSign * thick;
        sailPos[idx * 3 + 1] = f.pos.y + f.ry * 0.72 + sailH;
        sailPos[idx * 3 + 2] = f.pos.z;
        sailUvs[idx * 2] = u;
        sailUvs[idx * 2 + 1] = v;
      }
    }
  }
  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a0 = iv * cols + iu;
      const b0 = a0 + 1;
      const c0 = (iv + 1) * cols + iu;
      const d0 = c0 + 1;
      sailIndices.push(a0, c0, b0, b0, c0, d0);

      const a1 = sideVerts + a0;
      const b1 = sideVerts + b0;
      const c1 = sideVerts + c0;
      const d1 = sideVerts + d0;
      sailIndices.push(a1, b1, c1, b1, d1, c1);
    }
  }
  for (let iu = 0; iu < uSegs; iu++) {
    const t0 = vSegs * cols + iu;
    const t1 = sideVerts + t0;
    sailIndices.push(t0, t1, t0 + 1, t0 + 1, t1, t1 + 1);
  }
  const sailGeo = new THREE.BufferGeometry();
  sailGeo.setAttribute("position", new THREE.BufferAttribute(sailPos, 3));
  sailGeo.setAttribute("uv", new THREE.BufferAttribute(sailUvs, 2));
  sailGeo.setIndex(sailIndices);
  sailGeo.computeVertexNormals();
  parts.push(sailGeo);

  // 2. Continuous spine-hugging double-sided caudal paddle fin along t = 0.64..0.98
  const tSegs = 22;
  const hSegs = 8;
  const tCols = tSegs + 1;
  const tSideVerts = (hSegs + 1) * tCols;
  const tailPos = new Float32Array(tSideVerts * 2 * 3);
  const tailUvs = new Float32Array(tSideVerts * 2 * 2);
  const tailIndices = [];

  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const xSign = sideIdx === 0 ? 1 : -1;
    const offset = sideIdx * tSideVerts;
    for (let iv = 0; iv <= hSegs; iv++) {
      const v = iv / hSegs; // 0 ventral margin -> 1 dorsal crest margin
      const spineEnv = 1 - Math.abs(2 * v - 1);
      for (let iu = 0; iu <= tSegs; iu++) {
        const u = iu / tSegs;
        const t = lerp(0.64, 0.98, u);
        const f = interpolateSpineFrame(frames, t);
        const lobeEnv = Math.sin(Math.pow(u, 0.78) * Math.PI);
        const yBot = f.pos.y - f.ry * 0.55 - 0.14 * lobeEnv;
        const yTop = f.pos.y + f.ry * 0.68 + 0.30 * lobeEnv;
        const y = lerp(yBot, yTop, v);
        const thick = 0.030 * (0.20 + 0.80 * spineEnv) * (0.25 + 0.75 * lobeEnv);

        const idx = offset + iv * tCols + iu;
        tailPos[idx * 3] = f.pos.x + xSign * thick;
        tailPos[idx * 3 + 1] = y;
        tailPos[idx * 3 + 2] = f.pos.z;
        tailUvs[idx * 2] = u;
        tailUvs[idx * 2 + 1] = v;
      }
    }
  }
  for (let iv = 0; iv < hSegs; iv++) {
    for (let iu = 0; iu < tSegs; iu++) {
      const a0 = iv * tCols + iu;
      const b0 = a0 + 1;
      const c0 = (iv + 1) * tCols + iu;
      const d0 = c0 + 1;
      tailIndices.push(a0, c0, b0, b0, c0, d0);

      const a1 = tSideVerts + a0;
      const b1 = tSideVerts + b0;
      const c1 = tSideVerts + c0;
      const d1 = tSideVerts + d0;
      tailIndices.push(a1, b1, c1, b1, d1, c1);
    }
  }
  for (let iu = 0; iu < tSegs; iu++) {
    const top0 = hSegs * tCols + iu;
    const top1 = tSideVerts + top0;
    tailIndices.push(top0, top1, top0 + 1, top0 + 1, top1, top1 + 1);
    const bot0 = iu;
    const bot1 = tSideVerts + bot0;
    tailIndices.push(bot0, bot0 + 1, bot1, bot0 + 1, bot1 + 1, bot1);
  }
  const paddleGeo = new THREE.BufferGeometry();
  paddleGeo.setAttribute("position", new THREE.BufferAttribute(tailPos, 3));
  paddleGeo.setAttribute("uv", new THREE.BufferAttribute(tailUvs, 2));
  paddleGeo.setIndex(tailIndices);
  paddleGeo.computeVertexNormals();
  parts.push(paddleGeo);

  const merged = _mergeClean(parts);
  bindGeometryToSpine(merged, frames, 4.5);
  return merged;
}

function _buildStegoPlatesAndThagomizer(frames) {
  const parts = [];
  // 13 alternating iconic pentagonal plates along neck -> back -> upper tail
  for (let i = 0; i < 13; i++) {
    const frac = i / 12;
    const t = lerp(0.16, 0.74, frac);
    const f = interpolateSpineFrame(frames, t);
    const scale = 0.45 + 0.75 * Math.sin(Math.pow(frac, 0.9) * Math.PI);
    const plate = buildPentagonalPlateGeometry({
      baseWidth: 0.16 * scale + 0.06,
      midWidth: 0.26 * scale + 0.08,
      height: 0.46 * scale + 0.10,
      thickness: 0.042,
    });
    const sideOffset = (i % 2 === 0 ? -1 : 1) * Math.min(0.08, f.rx * 0.36);
    plate.rotateY(i % 2 === 0 ? 0.08 : -0.08);
    plate.rotateX((0.45 - frac) * 0.22);
    plate.translate(f.pos.x + sideOffset, f.pos.y + f.ry * 0.78, f.pos.z);
    parts.push(plate);
  }
  // 4 outward-pointing tail thagomizer spikes
  for (let pair = 0; pair < 2; pair++) {
    const fTail = interpolateSpineFrame(frames, 0.88 + pair * 0.055);
    const spikeLen = pair === 0 ? 0.46 : 0.36;
    for (const side of [-1, 1]) {
      parts.push(
        buildCurveTubeGeometry(
          [
            { pos: [fTail.pos.x + side * 0.04, fTail.pos.y + 0.02, fTail.pos.z], rx: 0.038, ry: 0.038 },
            { pos: [fTail.pos.x + side * 0.24, fTail.pos.y + 0.14, fTail.pos.z - 0.06], rx: 0.022, ry: 0.022 },
            { pos: [fTail.pos.x + side * spikeLen, fTail.pos.y + 0.22, fTail.pos.z - 0.14], rx: 0.005, ry: 0.005 },
          ],
          10,
          8,
          null,
          { capStart: false, capEnd: true }
        )
      );
    }
  }
  const merged = _mergeClean(parts);
  bindGeometryToSpine(merged, frames, 3.7);
  return merged;
}

function _buildMosasaurusFluke(frames) {
  const parts = [];
  const fTail = interpolateSpineFrame(frames, 0.90);
  // Upper hypocercal crescent lobe
  const upperLobe = buildFoilFinGeometry({
    length: 0.62,
    rootChord: 0.36,
    tipChord: 0.08,
    thickness: 0.055,
    sweep: -0.34,
    spanSegs: 12,
    chordSegs: 10,
  });
  upperLobe.rotateZ(Math.PI * 0.5);
  upperLobe.translate(fTail.pos.x, fTail.pos.y + 0.04, fTail.pos.z - 0.05);
  parts.push(upperLobe);

  // Lower caudal fluke lobe supporting down-bent tail vertebrae
  const lowerLobe = buildFoilFinGeometry({
    length: 0.54,
    rootChord: 0.32,
    tipChord: 0.08,
    thickness: 0.05,
    sweep: -0.26,
    spanSegs: 12,
    chordSegs: 10,
  });
  lowerLobe.rotateZ(-Math.PI * 0.5);
  lowerLobe.translate(fTail.pos.x, fTail.pos.y - 0.02, fTail.pos.z - 0.10);
  parts.push(lowerLobe);

  const merged = _mergeClean(parts);
  bindGeometryToSpine(merged, frames, 4.6);
  return merged;
}

function _buildIchthyosaurusFins(frames) {
  const parts = [];
  const fMid = interpolateSpineFrame(frames, 0.42);
  const dorsalFin = buildFoilFinGeometry({
    length: 0.52,
    rootChord: 0.38,
    tipChord: 0.07,
    thickness: 0.06,
    sweep: -0.26,
    spanSegs: 12,
    chordSegs: 10,
  });
  dorsalFin.rotateZ(Math.PI * 0.5);
  dorsalFin.translate(fMid.pos.x, fMid.pos.y + fMid.ry * 0.80, fMid.pos.z);
  parts.push(dorsalFin);

  const fTail = interpolateSpineFrame(frames, 0.94);
  for (const dirSign of [1, -1]) {
    const fluke = buildFoilFinGeometry({
      length: 0.56,
      rootChord: 0.28,
      tipChord: 0.06,
      thickness: 0.05,
      sweep: -0.26,
      spanSegs: 12,
      chordSegs: 10,
    });
    fluke.rotateZ(dirSign * Math.PI * 0.5);
    fluke.translate(fTail.pos.x, fTail.pos.y, fTail.pos.z - 0.06);
    parts.push(fluke);
  }
  const merged = _mergeClean(parts);
  bindGeometryToSpine(merged, frames, 3.3);
  return merged;
}

function _buildVelociraptorTailFan(frames) {
  const fTail = interpolateSpineFrame(frames, 0.88);
  const fan = buildFoilFinGeometry({
    length: 0.34,
    rootChord: 0.65,
    tipChord: 0.45,
    thickness: 0.026,
    sweep: -0.18,
    arch: 0.02,
    spanSegs: 10,
    chordSegs: 8,
  });
  const fanL = fan.clone().rotateZ(Math.PI).translate(fTail.pos.x, fTail.pos.y, fTail.pos.z - 0.05);
  fan.translate(fTail.pos.x, fTail.pos.y, fTail.pos.z - 0.05);
  const merged = _mergeClean([fan, fanL]);
  bindGeometryToSpine(merged, frames, 3.1);
  return merged;
}

// ---------- Articulated Limb Builders (Thigh->Knee->Foot / Wings / Hydrofoils) ----------

function _buildClawedDigitigradeFoot(clawCount = 3, scale = 1.0, hasSickleClaw = false) {
  const parts = [];
  // Central metatarsal pad resting at y = 0.032 (foot bottom ~0.0)
  parts.push(
    buildCurveTubeGeometry(
      [
        { pos: [0, 0.07 * scale, -0.05 * scale], rx: 0.065 * scale, ry: 0.055 * scale },
        { pos: [0, 0.035 * scale, 0.06 * scale], rx: 0.072 * scale, ry: 0.036 * scale },
      ],
      10,
      8
    )
  );
  const angles = clawCount === 3 ? [-0.36, 0.0, 0.36] : [-0.4, -0.13, 0.13, 0.4];
  for (const ang of angles) {
    const sx = Math.sin(ang);
    const cz = Math.cos(ang);
    parts.push(
      buildCurveTubeGeometry(
        [
          { pos: [sx * 0.04 * scale, 0.032 * scale, 0.05 * scale], rx: 0.026 * scale, ry: 0.026 * scale },
          { pos: [sx * 0.14 * scale, 0.024 * scale, (0.05 + cz * 0.14) * scale], rx: 0.020 * scale, ry: 0.022 * scale },
          { pos: [sx * 0.21 * scale, 0.015 * scale, (0.05 + cz * 0.23) * scale], rx: 0.006 * scale, ry: 0.010 * scale },
        ],
        8,
        8
      )
    );
  }
  if (hasSickleClaw) {
    // Iconic raised velociraptor inner killing claw
    parts.push(
      buildCurveTubeGeometry(
        [
          { pos: [-0.075 * scale, 0.07 * scale, 0.04 * scale], rx: 0.020 * scale, ry: 0.024 * scale },
          { pos: [-0.085 * scale, 0.16 * scale, 0.12 * scale], rx: 0.016 * scale, ry: 0.022 * scale },
          { pos: [-0.080 * scale, 0.08 * scale, 0.19 * scale], rx: 0.005 * scale, ry: 0.008 * scale },
        ],
        8,
        10
      )
    );
  }
  return parts;
}

function _buildColumnarFoot(radius = 0.14) {
  return buildCurveTubeGeometry(
    [
      { pos: [0, radius * 0.72, 0], rx: radius * 0.88, ry: radius * 0.88 },
      { pos: [0, radius * 0.30, 0.02], rx: radius, ry: radius * 0.96, ventralFlat: 0.12 },
      { pos: [0, 0.015, 0.03], rx: radius * 0.95, ry: radius * 0.88, ventralFlat: 0.16 },
    ],
    14,
    8,
    new THREE.Vector3(0, 0, 1),
    { capStart: false, capEnd: true }
  );
}

function _buildBipedLegRig(frames, attachT, side, opts) {
  const { thighLen, kneeForward, ankleDrop, legThick, footScale, hasSickleClaw = false, phaseOffset = 0 } = opts;
  const fHip = interpolateSpineFrame(frames, attachT);
  const hipSocket = [fHip.pos.x + side * (fHip.rx * 0.84 + 0.04), fHip.pos.y - fHip.ry * 0.25, fHip.pos.z];
  const kneeLocalY = -thighLen;
  const kneeLocalZ = kneeForward;
  const ankleLocalY = Math.min(-0.08, -(hipSocket[1] - 0.16));
  const kneeToGroundY = -hipSocket[1] - kneeLocalY; // distance from knee to y=0 ground

  // Upper thigh (open caps inside hip & knee joints to prevent glowing pill rings)
  const upperGeo = buildCurveTubeGeometry(
    [
      { pos: [0, 0.08, -0.02], rx: legThick * 1.15, ry: legThick * 1.35 },
      { pos: [side * 0.02, kneeLocalY * 0.55, kneeLocalZ * 0.55], rx: legThick * 0.95, ry: legThick * 1.10 },
      { pos: [side * 0.02, kneeLocalY, kneeLocalZ], rx: legThick * 0.72, ry: legThick * 0.78 },
    ],
    12,
    12,
    new THREE.Vector3(0, 0, 1),
    { capStart: false, capEnd: false }
  );

  // Lower crus + metatarsus + 3 clawed toes (in knee-local space, resting toes cleanly at ground y=0)
  const ankleRelY = clamp(ankleLocalY - kneeLocalY, kneeToGroundY * 0.72, -0.10);
  const ankleRelZ = -kneeLocalZ - ankleDrop;
  const lowerParts = [
    buildCurveTubeGeometry(
      [
        { pos: [side * 0.02, 0.0, 0], rx: legThick * 0.72, ry: legThick * 0.78 },
        { pos: [side * 0.01, ankleRelY * 0.45, ankleRelZ * 0.55], rx: legThick * 0.48, ry: legThick * 0.54 },
        { pos: [0, ankleRelY * 0.85, ankleRelZ], rx: legThick * 0.36, ry: legThick * 0.40 },
        { pos: [0, kneeToGroundY + 0.035 * footScale, 0.02], rx: legThick * 0.32, ry: legThick * 0.34 },
      ],
      12,
      14,
      new THREE.Vector3(0, 0, 1),
      { capStart: false, capEnd: false }
    ),
  ];
  for (const fp of _buildClawedDigitigradeFoot(3, footScale, hasSickleClaw)) {
    fp.translate(0, kneeToGroundY, 0.02);
    lowerParts.push(fp);
  }

  return {
    role: "hindleg",
    side,
    attachT,
    restSocket: hipSocket,
    phaseOffset,
    strideAmp: hasSickleClaw ? 0.36 : 0.28,
    kneeFlexAmp: hasSickleClaw ? 0.42 : 0.30,
    upperGeo,
    distalPivot: [side * 0.02, kneeLocalY, kneeLocalZ],
    distalGeo: _mergeClean(lowerParts),
  };
}

function _buildQuadrupedLegRig(frames, attachT, side, opts) {
  const { attachWeight, legRadius, isHind, phaseOffset = 0 } = opts;
  const fAtt = interpolateSpineFrame(frames, attachT);
  const sock = [fAtt.pos.x + side * (fAtt.rx * 0.80 + 0.03), fAtt.pos.y - fAtt.ry * 0.35, fAtt.pos.z];
  const kneeY = -sock[1] * 0.52;
  const kneeZ = isHind ? 0.08 : -0.05;
  const toGround = -sock[1] - kneeY;

  const upperGeo = buildCurveTubeGeometry(
    [
      { pos: [0, 0.08, 0], rx: legRadius * 1.25, ry: legRadius * 1.32 },
      { pos: [side * 0.02, kneeY * 0.5, kneeZ * 0.5], rx: legRadius * 1.05, ry: legRadius * 1.08 },
      { pos: [side * 0.01, kneeY, kneeZ], rx: legRadius * 0.88, ry: legRadius * 0.90 },
    ],
    12,
    10,
    new THREE.Vector3(0, 0, 1),
    { capStart: false, capEnd: false }
  );

  const lowerParts = [
    buildCurveTubeGeometry(
      [
        { pos: [side * 0.01, 0.0, 0], rx: legRadius * 0.88, ry: legRadius * 0.90 },
        { pos: [0, toGround * 0.55, -kneeZ * 0.4], rx: legRadius * 0.72, ry: legRadius * 0.74 },
        { pos: [0, toGround + legRadius * 0.45, -kneeZ * 0.7], rx: legRadius * 0.76, ry: legRadius * 0.76 },
      ],
      12,
      10,
      new THREE.Vector3(0, 0, 1),
      { capStart: false, capEnd: false }
    ),
    _buildColumnarFoot(legRadius * (attachWeight ? 1.05 : 0.95)).translate(0, toGround, -kneeZ * 0.7),
  ];

  return {
    role: "quadleg",
    side,
    attachT,
    restSocket: sock,
    phaseOffset,
    strideAmp: 0.22,
    kneeFlexAmp: 0.24,
    upperGeo,
    distalPivot: [side * 0.01, kneeY, kneeZ],
    distalGeo: _mergeClean(lowerParts),
  };
}

function _buildTheropodArmRig(frames, attachT, side, armScale = 1.0, withFeathers = false) {
  const fSh = interpolateSpineFrame(frames, attachT);
  const sock = [fSh.pos.x + side * (fSh.rx * 0.85), fSh.pos.y - fSh.ry * 0.35, fSh.pos.z];
  const elbowPivot = [side * 0.05 * armScale, -0.14 * armScale, -0.02 * armScale];

  const upperGeo = buildCurveTubeGeometry(
    [
      { pos: [0, 0, 0], rx: 0.042 * armScale, ry: 0.048 * armScale },
      { pos: elbowPivot, rx: 0.030 * armScale, ry: 0.032 * armScale },
    ],
    10,
    8,
    new THREE.Vector3(0, 0, 1),
    { capStart: false, capEnd: false }
  );

  const lowerParts = [
    buildCurveTubeGeometry(
      [
        { pos: [0, 0, 0], rx: 0.030 * armScale, ry: 0.032 * armScale },
        { pos: [side * 0.02 * armScale, -0.11 * armScale, 0.13 * armScale], rx: 0.022 * armScale, ry: 0.024 * armScale },
        { pos: [side * 0.01 * armScale, -0.15 * armScale, 0.21 * armScale], rx: 0.012 * armScale, ry: 0.016 * armScale },
      ],
      8,
      8,
      null,
      { capStart: false, capEnd: true }
    ),
  ];
  // Claws
  for (const offset of [-0.018 * armScale, 0.018 * armScale]) {
    lowerParts.push(
      buildCurveTubeGeometry(
        [
          { pos: [offset, -0.15 * armScale, 0.20 * armScale], rx: 0.008 * armScale, ry: 0.010 * armScale },
          { pos: [offset, -0.20 * armScale, 0.26 * armScale], rx: 0.003 * armScale, ry: 0.004 * armScale },
        ],
        6,
        6
      )
    );
  }
  if (withFeathers) {
    lowerParts.push(
      buildFoilFinGeometry({
        length: 0.26 * armScale,
        rootChord: 0.16 * armScale,
        tipChord: 0.04 * armScale,
        thickness: 0.022 * armScale,
        sweep: -0.10 * armScale,
        dir: side,
      })
        .rotateY(-side * 0.85)
        .translate(side * 0.02, -0.09 * armScale, 0.04 * armScale)
    );
  }

  return {
    role: "forearm",
    side,
    attachT,
    restSocket: sock,
    phaseOffset: side > 0 ? 0 : Math.PI,
    strideAmp: 0.09,
    kneeFlexAmp: 0.12,
    upperGeo,
    distalPivot: elbowPivot,
    distalGeo: _mergeClean(lowerParts),
  };
}

function _buildFlipperRig(frames, attachT, side, span, rootChord, sweep, phaseOffset) {
  const f = interpolateSpineFrame(frames, attachT);
  const sock = [f.pos.x + side * (f.rx * 0.82), f.pos.y - f.ry * 0.28, f.pos.z];
  const fin = buildFoilFinGeometry({
    length: span,
    rootChord,
    tipChord: rootChord * 0.22,
    thickness: Math.min(0.09, rootChord * 0.24),
    sweep,
    arch: 0.04,
    dihedral: -0.10,
    spanSegs: 16,
    chordSegs: 12,
    dir: side,
  });
  return {
    role: "flipper",
    side,
    attachT,
    restSocket: sock,
    phaseOffset,
    strideAmp: 0.28,
    kneeFlexAmp: 0,
    upperGeo: fin,
    distalPivot: null,
    distalGeo: null,
  };
}

function buildPterosaurWingSegmentGeometry({
  span = 1.0,
  leadZ0 = 0.08,
  leadZ1 = 0.10,
  trailZ0 = -0.58,
  trailZ1 = -0.38,
  y0 = 0.0,
  y1 = 0.0,
  arch = 0.04,
  sparThick0 = 0.045,
  sparThick1 = 0.018,
  dir = 1,
  scallop = 0.0,
  capStart = false,
  capEnd = true,
  spanSegs = 16,
  chordSegs = 12,
}) {
  const ringSegs = chordSegs * 2;
  const ringStride = ringSegs + 1;
  const baseVerts = (spanSegs + 1) * ringStride;
  const vertCount = baseVerts + (capStart ? 1 : 0) + (capEnd ? 1 : 0);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  for (let i = 0; i <= spanSegs; i++) {
    const u = i / spanSegs;
    const x = dir * u * span;
    const yBase = lerp(y0, y1, u) + arch * Math.sin(u * Math.PI);
    const zLead = lerp(leadZ0, leadZ1, Math.pow(u, 1.15));
    const zTrail = lerp(trailZ0, trailZ1, u) + scallop * Math.sin(u * Math.PI * 2);
    const sparThick = lerp(sparThick0, sparThick1, u);

    for (let j = 0; j <= ringSegs; j++) {
      const ang = (j / ringSegs) * Math.PI * 2;
      const c = 0.5 * (1 - Math.cos(ang)); // 0 = leading bone spar, 1 = trailing patagium edge
      const sideSign = Math.sin(ang);
      const sq = Math.sqrt(Math.max(0, c));
      const sparBulb = 2.2 * sq * (1 - c) * Math.exp(-c * 6.5);
      const membrane = 0.55 * sq * (1 - c);
      const halfT = sparThick * (sparBulb + membrane);
      const camber = 0.025 * Math.sin(c * Math.PI) * (1 - 0.6 * u);
      const y = yBase + camber + sideSign * halfT;
      const z = lerp(zLead, zTrail, c);

      const idx = i * ringStride + j;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = j / ringSegs;
      uvs[idx * 2 + 1] = u;
    }
  }

  for (let i = 0; i < spanSegs; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * ringStride + j;
      const b = a + 1;
      const c = (i + 1) * ringStride + j;
      const d = c + 1;
      if (dir >= 0) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  let nextCapIdx = baseVerts;
  if (capStart) {
    const rootCap = nextCapIdx++;
    positions[rootCap * 3] = 0;
    positions[rootCap * 3 + 1] = y0;
    positions[rootCap * 3 + 2] = (leadZ0 + trailZ0) * 0.5;
    uvs[rootCap * 2] = 0.5;
    uvs[rootCap * 2 + 1] = 0;
    for (let j = 0; j < ringSegs; j++) {
      if (dir >= 0) indices.push(rootCap, j, j + 1);
      else indices.push(rootCap, j + 1, j);
    }
  }
  if (capEnd) {
    const tipCap = nextCapIdx++;
    positions[tipCap * 3] = dir * span * 1.015;
    positions[tipCap * 3 + 1] = y1;
    positions[tipCap * 3 + 2] = (leadZ1 + trailZ1) * 0.5;
    uvs[tipCap * 2] = 0.5;
    uvs[tipCap * 2 + 1] = 1;
    const base = spanSegs * ringStride;
    for (let j = 0; j < ringSegs; j++) {
      if (dir >= 0) indices.push(tipCap, base + j + 1, base + j);
      else indices.push(tipCap, base + j, base + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function _buildPterosaurWingRig(profile, frames, attachT, side) {
  const fSh = interpolateSpineFrame(frames, attachT);
  const sock = [fSh.pos.x + side * (fSh.rx * 0.85), fSh.pos.y + 0.02, fSh.pos.z];

  const innerSpan = profile.wingSpan * 0.42;
  const outerSpan = profile.wingSpan * 0.60;
  const wristOffset = [side * innerSpan, 0.05, 0.10];

  const innerWingGeo = buildPterosaurWingSegmentGeometry({
    span: innerSpan,
    leadZ0: 0.08,
    leadZ1: 0.10,
    trailZ0: -0.58,
    trailZ1: -0.38,
    y0: 0.0,
    y1: 0.05,
    arch: 0.03,
    sparThick0: 0.048,
    sparThick1: 0.032,
    dir: side,
    scallop: -0.02,
    capStart: false,
    capEnd: false,
    spanSegs: 14,
    chordSegs: 12,
  });

  const tipZ = -0.55 * (profile.wingSpan / 2.5);
  const outerWingGeo = buildPterosaurWingSegmentGeometry({
    span: outerSpan,
    leadZ0: 0.0,
    leadZ1: tipZ,
    trailZ0: -0.48,
    trailZ1: tipZ - 0.04,
    y0: 0.0,
    y1: -0.06,
    arch: 0.025,
    sparThick0: 0.032,
    sparThick1: 0.008,
    dir: side,
    scallop: -0.025,
    capStart: false,
    capEnd: true,
    spanSegs: 16,
    chordSegs: 12,
  });

  return {
    role: "wing",
    side,
    attachT,
    restSocket: sock,
    phaseOffset: 0,
    strideAmp: 0.34,
    kneeFlexAmp: 0.28,
    upperGeo: innerWingGeo,
    distalPivot: wristOffset,
    distalGeo: outerWingGeo,
  };
}

function _buildTrailingPterosaurLegRig(frames, attachT, side) {
  const fPelvis = interpolateSpineFrame(frames, attachT);
  const sock = [fPelvis.pos.x + side * (fPelvis.rx * 0.65), fPelvis.pos.y - 0.04, fPelvis.pos.z];
  const legGeo = buildCurveTubeGeometry(
    [
      { pos: [0, 0, 0], rx: 0.035, ry: 0.035 },
      { pos: [side * 0.03, -0.08, -0.32], rx: 0.024, ry: 0.024 },
      { pos: [side * 0.05, -0.10, -0.64], rx: 0.034, ry: 0.015 },
    ],
    8,
    10,
    null,
    { capStart: false, capEnd: true }
  );
  return {
    role: "trailing_leg",
    side,
    attachT,
    restSocket: sock,
    phaseOffset: side > 0 ? 0 : Math.PI * 0.5,
    strideAmp: 0.06,
    kneeFlexAmp: 0,
    upperGeo: legGeo,
    distalPivot: null,
    distalGeo: null,
  };
}

// ---------- Complete Rig Descriptor Builder ----------

export function buildCreatureRigParts(profile, restFrames = null) {
  const frames = restFrames || computeSpineFrames(profile, 0, 0);
  const head = _buildHeadParts(profile, frames);
  const limbs = [];

  if (profile.legs === "biped_heavy" || profile.legs === "biped_spino" || profile.legs === "biped_agile") {
    const isSpino = profile.id === "spinosaurus";
    const isRaptor = profile.id === "velociraptor";
    const legOpts = isRaptor
      ? { thighLen: 0.28, kneeForward: 0.14, ankleDrop: 0.16, legThick: 0.072, footScale: 0.82, hasSickleClaw: true }
      : isSpino
        ? { thighLen: 0.36, kneeForward: 0.14, ankleDrop: 0.12, legThick: 0.115, footScale: 1.05 }
        : { thighLen: 0.44, kneeForward: 0.16, ankleDrop: 0.16, legThick: 0.14, footScale: 1.18 };

    limbs.push(_buildBipedLegRig(frames, 0.52, -1, { ...legOpts, phaseOffset: 0 }));
    limbs.push(_buildBipedLegRig(frames, 0.52, 1, { ...legOpts, phaseOffset: Math.PI }));

    const armScale = isRaptor ? 1.55 : isSpino ? 1.65 : 0.72;
    limbs.push(_buildTheropodArmRig(frames, 0.27, -1, armScale, isRaptor));
    limbs.push(_buildTheropodArmRig(frames, 0.27, 1, armScale, isRaptor));
  } else if (profile.legs === "quadruped_tall" || profile.legs === "quadruped_heavy" || profile.legs === "quadruped_stego") {
    const isTall = profile.legs === "quadruped_tall";
    const isStego = profile.legs === "quadruped_stego";
    const fT = isTall ? 0.35 : isStego ? 0.28 : 0.30;
    const hT = isTall ? 0.58 : isStego ? 0.53 : 0.56;
    const fR = isTall ? 0.145 : isStego ? 0.095 : 0.135;
    const hR = isTall ? 0.135 : isStego ? 0.115 : 0.14;

    limbs.push(_buildQuadrupedLegRig(frames, fT, -1, { attachWeight: 1, legRadius: fR, isHind: false, phaseOffset: 0 }));
    limbs.push(_buildQuadrupedLegRig(frames, fT, 1, { attachWeight: 1, legRadius: fR, isHind: false, phaseOffset: Math.PI }));
    limbs.push(_buildQuadrupedLegRig(frames, hT, -1, { attachWeight: 0, legRadius: hR, isHind: true, phaseOffset: Math.PI * 1.5 }));
    limbs.push(_buildQuadrupedLegRig(frames, hT, 1, { attachWeight: 0, legRadius: hR, isHind: true, phaseOffset: Math.PI * 0.5 }));
  } else if (profile.legs.startsWith("flippers")) {
    const isPlesio = profile.legs === "flippers_long";
    const isMosa = profile.legs === "flippers_4";
    const foreT = isPlesio ? 0.45 : isMosa ? 0.28 : 0.28;
    const hindT = isPlesio ? 0.67 : isMosa ? 0.58 : 0.58;
    const fSpan = isPlesio ? 1.15 : isMosa ? 0.85 : 0.62;
    const hSpan = isPlesio ? 1.05 : isMosa ? 0.62 : 0.38;
    const chord = isPlesio ? 0.30 : isMosa ? 0.34 : 0.26;
    const sweep = isPlesio ? -0.34 : -0.26;

    for (const side of [-1, 1]) {
      limbs.push(_buildFlipperRig(frames, foreT, side, fSpan, chord, sweep, 0));
      limbs.push(_buildFlipperRig(frames, hindT, side, hSpan, chord * 0.82, sweep * 0.8, Math.PI * 0.75));
    }
  } else if (profile.legs === "wings_and_trailing") {
    const wingT = profile.id === "quetzalcoatlus" ? 0.38 : 0.33;
    for (const side of [-1, 1]) {
      limbs.push(_buildPterosaurWingRig(profile, frames, wingT, side));
      limbs.push(_buildTrailingPterosaurLegRig(frames, 0.58, side));
    }
  }

  let spineDorsalGeo = null;
  if (profile.feature === "dorsal_sail") {
    spineDorsalGeo = _buildSpinosaurusSailAndTail(frames);
  } else if (profile.feature === "stego_plates") {
    spineDorsalGeo = _buildStegoPlatesAndThagomizer(frames);
  } else if (profile.feature === "marine_fluke") {
    spineDorsalGeo = _buildMosasaurusFluke(frames);
  } else if (profile.feature === "dorsal_fin_and_fluke") {
    spineDorsalGeo = _buildIchthyosaurusFins(frames);
  } else if (profile.feature === "raptor_claws") {
    spineDorsalGeo = _buildVelociraptorTailFan(frames);
  }

  return { head, limbs, spineDorsalGeo, restFrames: frames };
}

export function buildAppendagesGeometry(profile, frames, rigParts = null) {
  const rig = rigParts || buildCreatureRigParts(profile, frames);
  const parts = [];

  // Transform head & jaw into creature-local rest space
  const headMat = new THREE.Matrix4().compose(rig.head.restPos, rig.head.restQuat, new THREE.Vector3(1, 1, 1));
  parts.push(rig.head.upperGeo.clone().applyMatrix4(headMat));
  const jawMat = headMat.clone().multiply(new THREE.Matrix4().makeTranslation(...rig.head.jawPivot));
  parts.push(rig.head.jawGeo.clone().applyMatrix4(jawMat));

  if (rig.spineDorsalGeo) {
    parts.push(rig.spineDorsalGeo.clone());
  }

  for (const limb of rig.limbs) {
    const sockMat = new THREE.Matrix4().makeTranslation(...limb.restSocket);
    parts.push(limb.upperGeo.clone().applyMatrix4(sockMat));
    if (limb.distalGeo && limb.distalPivot) {
      const distMat = sockMat.clone().multiply(new THREE.Matrix4().makeTranslation(...limb.distalPivot));
      parts.push(limb.distalGeo.clone().applyMatrix4(distMat));
    }
  }

  return _mergeClean(parts);
}

export function buildCreatureBodyGeometry(profile, crestAngleDeg = 55, { buildMergedAppendages = true } = {}) {
  const frames = computeSpineFrames(profile, 0, 0);
  const bodyGeo = buildLoftedBodyGeometry(frames, DEFAULT_RADIAL_SEGS);
  const rigParts = buildCreatureRigParts(profile, frames);
  const appendagesGeo = buildMergedAppendages ? buildAppendagesGeometry(profile, frames, rigParts) : null;
  const { meta } = buildDorsalCrestsGeometry(frames, crestAngleDeg);
  return { bodyGeo, appendagesGeo, dorsalCrestsMeta: meta, rigParts, restFrames: frames };
}
