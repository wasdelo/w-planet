import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import {
  CRATER_CENTER,
  CRATER_RADIUS_RAD,
  CRATER_WATER_H,
  PLANET_RADIUS,
  TERRAIN_AMP,
  sampleTerrainGradient,
  sampleTerrainHeight,
} from "./planet.js";
import {
  createCoreStarMaterial,
  createMulticolorEggMaterial,
  createWaterVeilMaterial,
  updateEldenMaterialUniforms,
} from "./shaders/elden_materials.js";

export const READY_SIM_SPECIES = [
  { species: "trex", label: "Tyrannosaurus Rex", realm: "land", domain: "Concetto Nascente", hex: "#f59e0b", rim_hex: "#fde68a" },
  { species: "spinosaurus", label: "Spinosaurus", realm: "land", domain: "Concetto Nascente", hex: "#14b8a6", rim_hex: "#99f6e4" },
  { species: "velociraptor", label: "Velociraptor", realm: "land", domain: "Concetto Nascente", hex: "#f97316", rim_hex: "#fed7aa" },
  { species: "brachiosaurus", label: "Brachiosaurus", realm: "land", domain: "Concetto Nascente", hex: "#22c55e", rim_hex: "#bbf7d0" },
  { species: "triceratops", label: "Triceratops", realm: "land", domain: "Concetto Nascente", hex: "#84cc16", rim_hex: "#d9f99d" },
  { species: "stegosaurus", label: "Stegosaurus", realm: "land", domain: "Concetto Nascente", hex: "#10b981", rim_hex: "#a7f3d0" },
  { species: "ankylosaurus", label: "Ankylosaurus", realm: "land", domain: "Concetto Nascente", hex: "#eab308", rim_hex: "#fef08a" },
  { species: "parasaurolophus", label: "Parasaurolophus", realm: "land", domain: "Concetto Nascente", hex: "#ec4899", rim_hex: "#fbcfe8" },
  { species: "mosasaurus", label: "Mosasaurus", realm: "ocean", domain: "Concetto Nascente", hex: "#06b6d4", rim_hex: "#a5f3fc" },
  { species: "plesiosaurus", label: "Plesiosaurus", realm: "ocean", domain: "Concetto Nascente", hex: "#3b82f6", rim_hex: "#bfdbfe" },
  { species: "ichthyosaurus", label: "Ichthyosaurus", realm: "ocean", domain: "Concetto Nascente", hex: "#0ea5e9", rim_hex: "#bae6fd" },
  { species: "dunkleosteus", label: "Dunkleosteus", realm: "ocean", domain: "Concetto Nascente", hex: "#6366f1", rim_hex: "#c7d2fe" },
  { species: "pteranodon", label: "Pteranodon", realm: "sky", domain: "Concetto Nascente", hex: "#a855f7", rim_hex: "#e9d5ff" },
  { species: "quetzalcoatlus", label: "Quetzalcoatlus", realm: "sky", domain: "Concetto Nascente", hex: "#d946ef", rim_hex: "#f5d0fe" },
  { species: "dimorphodon", label: "Dimorphodon", realm: "sky", domain: "Concetto Nascente", hex: "#f43f5e", rim_hex: "#fecdd3" },
];

export const SIM_BIRTH_CREATURE_ID = "__sim_birth__";

export function pickUnusedSimSpecies(
  presentSpeciesSet,
  readySpecies = READY_SIM_SPECIES,
  loadedCheck = null,
  lastSpecies = null,
  rng = Math.random
) {
  const present = presentSpeciesSet instanceof Set ? presentSpeciesSet : new Set(presentSpeciesSet || []);
  const unused = readySpecies.filter((s) => !present.has(s.species));
  const basePool = unused.length > 0 ? unused : readySpecies;
  const loadedPool = loadedCheck ? basePool.filter((s) => loadedCheck(s.species)) : [];
  let pool = loadedPool.length > 0 ? loadedPool : basePool;
  if (pool.length > 1 && lastSpecies) {
    const filtered = pool.filter((s) => s.species !== lastSpecies);
    if (filtered.length > 0) pool = filtered;
  }
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * pool.length);
  return pool[idx];
}

const EGG_STAR_COLORS = ["#fde68a", "#38bdf8", "#f472b6", "#a78bfa", "#34d399"];
const EMERGE_END = 3.4;
const HATCH_END = 5.8;
const LEAP_END = 7.4;
const TRAVEL_END = 11.4;

const _bAxis = new THREE.Vector3();
const _bQuat = new THREE.Quaternion();
const _bUp = new THREE.Vector3();
const _bRight = new THREE.Vector3();
const _bFwd = new THREE.Vector3();
const _bPos = new THREE.Vector3();
const _bCamDir = new THREE.Vector3();
const _bCamTarget = new THREE.Vector3();
const _bCamPos = new THREE.Vector3();
const _bMat = new THREE.Matrix4();
const _bPitchQuat = new THREE.Quaternion();
const _bPitchAxis = new THREE.Vector3(1, 0, 0);
const _bVeilTan = new THREE.Vector3();
const _bVeilSide = new THREE.Vector3();
const _bGrad = new THREE.Vector3();
const _bSurfUp = new THREE.Vector3();
const _bAlignedUp = new THREE.Vector3();
const _bAlignedFwd = new THREE.Vector3();
const _bFootFwd = new THREE.Vector3();
const _bFootRight = new THREE.Vector3();
const _bFootSample = new THREE.Vector3();
const _bObsAway = new THREE.Vector3();
const _bObsPush = new THREE.Vector3();
const _bTargetQuat = new THREE.Quaternion();
const _bWorldUp = new THREE.Vector3(0, 1, 0);
const _bCamFocus = new THREE.Vector3();
const _bCamTanUp = new THREE.Vector3();

function smoothstep01(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function quintic01(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
}

function rotateDirTowards(fromDir, toDir, frac, out) {
  const dot = Math.max(-1, Math.min(1, fromDir.dot(toDir)));
  if (dot > 0.99999) {
    return out.copy(fromDir).lerp(toDir, frac).normalize();
  }
  const ang = Math.acos(dot);
  if (dot < -0.9999) {
    _bAxis.set(0, 1, 0);
    if (Math.abs(fromDir.dot(_bAxis)) > 0.9) _bAxis.set(1, 0, 0);
    _bAxis.crossVectors(fromDir, _bAxis).normalize();
  } else {
    _bAxis.crossVectors(fromDir, toDir).normalize();
  }
  _bQuat.setFromAxisAngle(_bAxis, ang * frac);
  return out.copy(fromDir).applyQuaternion(_bQuat).normalize();
}

function tangentTowards(fromDir, toDir, out) {
  out.copy(toDir).addScaledVector(fromDir, -toDir.dot(fromDir));
  if (out.lengthSq() < 1e-6) {
    const ref = Math.abs(fromDir.y) < 0.9 ? _bAxis.set(0, 1, 0) : _bAxis.set(1, 0, 0);
    out.crossVectors(ref, fromDir);
  }
  return out.normalize();
}

export function createProceduralEggGeometry() {
  const geo = new THREE.SphereGeometry(0.68, 32, 24);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = y / 0.68; // -1..1
    const taper = 1.0 - 0.24 * Math.max(0, ny) + 0.08 * (1.0 - ny * ny);
    const organic = 1.0 + 0.022 * Math.sin(ny * 7.0 + x * 4.5) * Math.cos(z * 4.2);
    pos.setXYZ(i, x * taper * organic, y * 1.18, z * taper * organic);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildSimulatedCreaturePayload(entry, seedIdx) {
  const sampleConcepts = [
    "Sintesi Emergenti",
    "Connessione Sinaptica",
    "Nuovo Nucleo",
    "Pattern Latente",
    "Ipotesi Creativa",
    "Ponte Concettuale",
  ];
  return {
    id: SIM_BIRTH_CREATURE_ID,
    title: `${entry.label} (Simulazione)`,
    species: entry.species,
    species_label: entry.label,
    realm: entry.realm,
    is_carnivore: ["trex", "spinosaurus", "velociraptor", "mosasaurus", "dunkleosteus"].includes(entry.species),
    isSimulated: true,
    bertin: {
      position: { transversality: 0.55 },
      size: { concept_count: sampleConcepts.length },
      shape: { hub_dominance: 0.65 },
      color: { domain: entry.domain, hex: entry.hex, rim_hex: entry.rim_hex },
      value: { mastery_score: 0.85 },
      grain: { internal_density: 0.72 },
      orientation: { flow_angle_deg: 48 + (seedIdx % 5) * 8, vitality: 0.9 },
    },
    stars: sampleConcepts.map((lbl, i) => ({
      id: `__sim_star_${i}`,
      label: lbl,
      area: entry.domain,
      category: "atomic",
      excerpt: "Concetto aggregato nel brodo primordiale pronto alla schiusa.",
      is_core_hub: i === 0,
      spine_t: 0.12 + (i / Math.max(1, sampleConcepts.length - 1)) * 0.76,
      radial_r: i === 0 ? 0.0 : 0.36 + (i % 3) * 0.16,
      radial_angle: i * 1.35,
      padronanza: 4,
      stato: "emergente",
      obsidian_url: "#",
    })),
    internal_links: [
      ["__sim_star_0", "__sim_star_1"],
      ["__sim_star_0", "__sim_star_2"],
      ["__sim_star_1", "__sim_star_3"],
      ["__sim_star_2", "__sim_star_4"],
      ["__sim_star_3", "__sim_star_5"],
    ],
  };
}

export class BirthController {
  constructor({ planet, simulator, glbRegistry = null, cameraCtrl = null, onStateChange = null } = {}) {
    this.planet = planet;
    this.simulator = simulator;
    this.glbRegistry = glbRegistry;
    this.cameraCtrl = cameraCtrl;
    this.onStateChange = onStateChange;

    this.group = new THREE.Group();
    this.group.name = "birth-animations";

    this.activeBirths = [];
    this.fadingVeils = [];
    this.simSession = {
      active: false,
      species: null,
      label: "",
      phase: "IDLE",
    };
    this._lastSimSpecies = null;
    this._eggGlbTemplate = null;
    this._eggLoadStarted = false;
    this._sharedEggGeo = null;
    this._sharedStarGeo = null;
    this._sharedRippleGeo = null;
    this._warmedUp = false;
    this._loadOptionalEggGlb();
  }

  warmUp(renderer, camera, scene) {
    if (this._warmedUp || !renderer?.compile || !camera || !scene) return;
    this._warmedUp = true;
    const eggRig = this._createEggRig();
    const veilRig = this._createWaterVeilRig();
    eggRig.root.visible = false;
    veilRig.mesh.visible = false;
    try {
      renderer.compile(scene, camera);
    } catch {
      // Ignore compile errors in headless/mock environments
    }
    eggRig.dispose();
    veilRig.dispose();
  }

  _loadOptionalEggGlb() {
    if (this._eggLoadStarted || typeof window === "undefined") return;
    this._eggLoadStarted = true;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.load(
      "/assets/models/egg/dinosaur_egg.glb",
      (gltf) => {
        if (gltf?.scene) {
          this._eggGlbTemplate = gltf.scene;
        }
      },
      undefined,
      () => {
        // Fallback sculpted procedural starry egg remains active
      }
    );
  }

  _notifyState() {
    if (this.onStateChange) {
      this.onStateChange(this.getSimStatus());
    }
  }

  getSimStatus() {
    return { ...this.simSession };
  }

  isDrivingCamera() {
    return this.simSession.active && this.simSession.phase !== "SETTLED";
  }

  _createEggRig() {
    const root = new THREE.Group();
    const shellPivot = new THREE.Group();
    root.add(shellPivot);

    const shellMats = [];
    const geometriesToDispose = [];
    const materialsToDispose = [];

    if (this._eggGlbTemplate) {
      const clone = this._eggGlbTemplate.clone(true);
      const box = new THREE.Box3().setFromObject(clone);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 0.01);
      const scale = 1.55 / maxDim;
      clone.scale.setScalar(scale);
      clone.position.copy(center).multiplyScalar(-scale);
      clone.traverse((child) => {
        if (child.isMesh) {
          const mat = createMulticolorEggMaterial(child.material);
          child.material = mat;
          child.renderOrder = 3;
          shellMats.push(mat);
          materialsToDispose.push(mat);
        }
      });
      shellPivot.add(clone);
    } else {
      if (!this._sharedEggGeo) {
        this._sharedEggGeo = createProceduralEggGeometry();
      }
      const geo = this._sharedEggGeo;
      const mat = createMulticolorEggMaterial();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 3;
      shellPivot.add(mesh);
      shellMats.push(mat);
      materialsToDispose.push(mat);
    }

    // 16 twinkling internal stars + golden constellation filaments
    const starMats = EGG_STAR_COLORS.map((hex, i) => {
      const m = createCoreStarMaterial(hex, {
        intensity: i === 0 ? 1.8 : 1.45,
        spikeStrength: 0.65,
        twinkleSpeed: 2.5 + i * 0.4,
        twinklePhase: i * 1.1,
      });
      materialsToDispose.push(m);
      return m;
    });

    if (!this._sharedStarGeo) {
      this._sharedStarGeo = new THREE.SphereGeometry(0.068, 12, 12);
    }
    const starGeo = this._sharedStarGeo;

    const starPositions = [];
    const starMeshes = [];
    for (let i = 0; i < 16; i++) {
      const t = i / 15;
      const y = -0.42 + t * 0.86;
      const rMax = 0.32 * Math.sqrt(Math.max(0.08, 1 - Math.pow(y / 0.65, 2)));
      const ang = i * 2.39996323;
      const r = i === 0 ? 0 : rMax * (0.45 + 0.45 * ((i * 7) % 5) / 4);
      const pos = new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r);
      starPositions.push(pos);

      const m = starMats[i % starMats.length];
      const sm = new THREE.Mesh(starGeo, m);
      sm.position.copy(pos);
      sm.scale.setScalar(i === 0 ? 1.45 : 0.72 + (i % 3) * 0.16);
      sm.renderOrder = 4;
      shellPivot.add(sm);
      starMeshes.push(sm);
    }

    const linkVerts = [];
    for (let i = 1; i < starPositions.length; i++) {
      const prev = starPositions[Math.max(0, i - 2)];
      const curr = starPositions[i];
      linkVerts.push(prev.x, prev.y, prev.z, curr.x, curr.y, curr.z);
    }
    const linkGeo = new THREE.BufferGeometry();
    linkGeo.setAttribute("position", new THREE.Float32BufferAttribute(linkVerts, 3));
    const linkMat = new THREE.LineBasicMaterial({
      color: new THREE.Color("#fde68a"),
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const links = new THREE.LineSegments(linkGeo, linkMat);
    shellPivot.add(links);
    geometriesToDispose.push(linkGeo);
    materialsToDispose.push(linkMat);

    // Expanding prismatic star burst particles for hatch moment
    const burstCount = 48;
    const burstPos = new Float32Array(burstCount * 3);
    const burstCol = new Float32Array(burstCount * 3);
    const burstVel = [];
    const tmpCol = new THREE.Color();
    for (let i = 0; i < burstCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / burstCount);
      const theta = i * 2.39996323;
      const spd = 1.4 + (i % 5) * 0.45;
      burstVel.push(
        new THREE.Vector3(
          Math.sin(phi) * Math.cos(theta) * spd,
          Math.cos(phi) * spd + 0.4,
          Math.sin(phi) * Math.sin(theta) * spd
        )
      );
      tmpCol.set(EGG_STAR_COLORS[i % EGG_STAR_COLORS.length]);
      burstCol[i * 3] = tmpCol.r;
      burstCol[i * 3 + 1] = tmpCol.g;
      burstCol[i * 3 + 2] = tmpCol.b;
    }
    const burstGeo = new THREE.BufferGeometry();
    burstGeo.setAttribute("position", new THREE.BufferAttribute(burstPos, 3));
    burstGeo.setAttribute("color", new THREE.BufferAttribute(burstCol, 3));
    const burstMat = new THREE.PointsMaterial({
      size: 0.22,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const burstPoints = new THREE.Points(burstGeo, burstMat);
    burstPoints.visible = false;
    root.add(burstPoints);
    geometriesToDispose.push(burstGeo);
    materialsToDispose.push(burstMat);

    // Water ripple ring on the crater surface
    if (!this._sharedRippleGeo) {
      this._sharedRippleGeo = new THREE.RingGeometry(0.55, 0.85, 32);
      this._sharedRippleGeo.rotateX(-Math.PI / 2);
    }
    const rippleGeo = this._sharedRippleGeo;
    const rippleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#a7f3d0"),
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const rippleMesh = new THREE.Mesh(rippleGeo, rippleMat);
    root.add(rippleMesh);
    materialsToDispose.push(rippleMat);

    this.group.add(root);

    return {
      root,
      shellPivot,
      shellMats,
      starMats,
      starMeshes,
      linkMat,
      burstPoints,
      burstGeo,
      burstMat,
      burstVel,
      rippleMesh,
      rippleMat,
      dispose: () => {
        this.group.remove(root);
        for (const g of geometriesToDispose) g.dispose();
        for (const m of materialsToDispose) m.dispose();
      },
    };
  }

  _createWaterVeilRig() {
    const segs = 28;
    const vertCount = (segs + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      uvs[i * 4 + 0] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;
      if (i < segs) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mat = createWaterVeilMaterial();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    mesh.visible = false;
    this.group.add(mesh);

    const rig = {
      mesh,
      geo,
      mat,
      opacity: 0,
      trail: [],
      segs,
      updateRibbon: (halfWidth, time, opacity) => {
        rig.opacity = opacity;
        if (mat.uniforms?.uTime) mat.uniforms.uTime.value = time;
        if (mat.uniforms?.uOpacity) mat.uniforms.uOpacity.value = opacity;
        if (rig.trail.length < 2 || opacity <= 0.005) {
          mesh.visible = false;
          return;
        }
        mesh.visible = true;
        const posAttr = geo.attributes.position;
        const nPts = rig.trail.length;
        for (let i = 0; i <= segs; i++) {
          const f = (i / segs) * (nPts - 1);
          const idx0 = Math.min(nPts - 1, Math.floor(f));
          const idx1 = Math.min(nPts - 1, idx0 + 1);
          const frac = f - idx0;
          const p0 = rig.trail[idx0];
          const p1 = rig.trail[idx1];
          _bUp.copy(p0).lerp(p1, frac).normalize();

          const prev = rig.trail[Math.max(0, idx0 - 1)];
          const next = rig.trail[Math.min(nPts - 1, idx0 + 1)];
          _bVeilTan.copy(next).sub(prev);
          if (_bVeilTan.lengthSq() < 1e-8) _bVeilTan.set(1, 0, 0);
          _bVeilTan.addScaledVector(_bUp, -_bVeilTan.dot(_bUp)).normalize();
          _bVeilSide.crossVectors(_bUp, _bVeilTan).normalize();

          const h = sampleTerrainHeight(_bUp);
          const surfR = Math.max(PLANET_RADIUS, PLANET_RADIUS + h * TERRAIN_AMP) + 0.14;
          const u = i / segs;
          const w = halfWidth * Math.sin(Math.min(1, Math.max(0.06, u)) * Math.PI * 0.85 + 0.15);

          posAttr.setXYZ(
            i * 2,
            _bUp.x * surfR - _bVeilSide.x * w,
            _bUp.y * surfR - _bVeilSide.y * w,
            _bUp.z * surfR - _bVeilSide.z * w
          );
          posAttr.setXYZ(
            i * 2 + 1,
            _bUp.x * surfR + _bVeilSide.x * w,
            _bUp.y * surfR + _bVeilSide.y * w,
            _bUp.z * surfR + _bVeilSide.z * w
          );
        }
        posAttr.needsUpdate = true;
      },
      dispose: () => {
        this.group.remove(mesh);
        geo.dispose();
        mat.dispose();
      },
    };
    return rig;
  }

  _startBirthSequence(creatureId, { isSimulated = false } = {}) {
    const actor = this.simulator?.getActor(creatureId);
    const st = this.simulator?.getState(creatureId);
    if (!actor || !st) return null;

    const targetUnitDir = st.unitDir.clone().normalize();
    const targetRadius = st.radius;
    const rimExitDir = rotateDirTowards(
      CRATER_CENTER,
      targetUnitDir,
      Math.min(0.95, (CRATER_RADIUS_RAD * 1.18) / Math.max(0.05, CRATER_CENTER.angleTo(targetUnitDir))),
      new THREE.Vector3()
    );

    st.birthLocked = true;
    const waterR = PLANET_RADIUS + CRATER_WATER_H * TERRAIN_AMP;
    st.unitDir.copy(CRATER_CENTER);
    st.radius = waterR - 0.5;
    actor.group.visible = false;
    actor.group.scale.setScalar(0.18);

    const eggRig = this._createEggRig();
    const veilRig = actor.data.realm === "ocean" ? this._createWaterVeilRig() : null;
    const birth = {
      creatureId,
      isSimulated,
      elapsed: 0,
      phase: "EMERGE",
      subPhase: "EMERGE",
      waterR,
      targetUnitDir,
      targetRadius,
      rimExitDir,
      eggRig,
      veilRig,
      veilOpacity: 0,
      swimBlend: 0,
      disposed: false,
    };
    this.activeBirths.push(birth);
    return birth;
  }

  triggerRealBirth(creatureId) {
    if (!creatureId || creatureId === SIM_BIRTH_CREATURE_ID) return null;
    if (this.activeBirths.some((b) => b.creatureId === creatureId)) return null;
    return this._startBirthSequence(creatureId, { isSimulated: false });
  }

  startSimulation(camera = null, controls = null) {
    this.stopSimulation({ resetCamera: false });

    const presentSpecies = new Set(
      (this.simulator?.getActors?.() || [])
        .filter((a) => a.id !== SIM_BIRTH_CREATURE_ID)
        .map((a) => a.data?.species)
        .filter(Boolean)
    );
    const entry = pickUnusedSimSpecies(
      presentSpecies,
      READY_SIM_SPECIES,
      (sp) => Boolean(this.glbRegistry?.getTemplate?.(sp)),
      this._lastSimSpecies
    );
    this._lastSimSpecies = entry.species;

    const payload = buildSimulatedCreaturePayload(entry, READY_SIM_SPECIES.indexOf(entry));
    const added = this.simulator?.addTemporaryActor(payload);
    if (!added) return null;

    this.simSession = {
      active: true,
      species: entry.species,
      label: entry.label,
      phase: "EMERGE",
    };

    const birth = this._startBirthSequence(SIM_BIRTH_CREATURE_ID, { isSimulated: true });
    if (birth && camera && controls) {
      _bCamTarget.copy(CRATER_CENTER).multiplyScalar(birth.waterR + 0.8);
      controls.target.copy(_bCamTarget);
    }
    this._notifyState();
    return birth;
  }

  stopSimulation({ resetCamera = false, camera = null, controls = null, onResetOrbit = null } = {}) {
    for (let i = this.activeBirths.length - 1; i >= 0; i--) {
      const b = this.activeBirths[i];
      if (b.isSimulated) {
        if (!b.disposed) {
          b.eggRig.dispose();
          b.disposed = true;
        }
        if (b.veilRig) {
          b.veilRig.dispose();
          b.veilRig = null;
        }
        this.activeBirths.splice(i, 1);
      }
    }
    for (let i = this.fadingVeils.length - 1; i >= 0; i--) {
      const v = this.fadingVeils[i];
      if (v.isSimulated) {
        v.rig.dispose();
        this.fadingVeils.splice(i, 1);
      }
    }
    this.simulator?.removeTemporaryActor?.(SIM_BIRTH_CREATURE_ID);
    const wasActive = this.simSession.active;
    this.simSession = {
      active: false,
      species: null,
      label: "",
      phase: "IDLE",
    };
    if (wasActive && resetCamera && camera && controls) {
      this.cameraCtrl?.resetOrbit?.();
      if (onResetOrbit) onResetOrbit();
    }
    if (wasActive) this._notifyState();
  }

  _computeTerrainFloorRadius(unitDir, forwardDir, scaleFactor = 1.0) {
    const h = sampleTerrainHeight(unitDir);
    const rCenter = PLANET_RADIUS + h * TERRAIN_AMP;
    if (forwardDir) {
      _bFootFwd.copy(forwardDir).addScaledVector(unitDir, -forwardDir.dot(unitDir));
    } else {
      _bFootFwd.set(0, 0, 0);
    }
    if (_bFootFwd.lengthSq() < 1e-6) {
      const ref = Math.abs(unitDir.y) < 0.9 ? _bAxis.set(0, 1, 0) : _bAxis.set(1, 0, 0);
      _bFootFwd.crossVectors(ref, unitDir).normalize();
    } else {
      _bFootFwd.normalize();
    }
    _bFootRight.crossVectors(unitDir, _bFootFwd).normalize();

    const halfLenAng = (1.8 * scaleFactor) / PLANET_RADIUS;
    const halfWidAng = (0.75 * scaleFactor) / PLANET_RADIUS;
    const rFront = PLANET_RADIUS + sampleTerrainHeight(_bFootSample.copy(unitDir).addScaledVector(_bFootFwd, halfLenAng).normalize()) * TERRAIN_AMP;
    const rBack = PLANET_RADIUS + sampleTerrainHeight(_bFootSample.copy(unitDir).addScaledVector(_bFootFwd, -halfLenAng).normalize()) * TERRAIN_AMP;
    const rLeft = PLANET_RADIUS + sampleTerrainHeight(_bFootSample.copy(unitDir).addScaledVector(_bFootRight, halfWidAng).normalize()) * TERRAIN_AMP;
    const rRight = PLANET_RADIUS + sampleTerrainHeight(_bFootSample.copy(unitDir).addScaledVector(_bFootRight, -halfWidAng).normalize()) * TERRAIN_AMP;

    const rMidFB = 0.5 * (rFront + rBack);
    const rMidLR = 0.5 * (rLeft + rRight);
    const rMaxFoot = Math.max(rFront, rBack, rLeft, rRight);
    return Math.max(rCenter, rMidFB, rMidLR, rMaxFoot - 0.14) + 0.08;
  }

  _computeLandGroundRadius(actor, unitDir, forwardDir) {
    const minFloor = actor.data?.species === "spinosaurus" ? PLANET_RADIUS + 0.04 : PLANET_RADIUS + 0.08;
    return Math.max(minFloor, this._computeTerrainFloorRadius(unitDir, forwardDir, actor.scaleFactor || 1.0));
  }

  _deflectLandObstacles(unitDir, scaleFactor, u, forwardDir = null) {
    if (u >= 0.96) return;
    const obstacles = this.planet?.solidObstacles;
    if (!obstacles || obstacles.length === 0) return;
    const dinoR = 1.15 * scaleFactor;
    const invR = 1 / PLANET_RADIUS;
    for (let oi = 0; oi < obstacles.length; oi++) {
      const obs = obstacles[oi];
      const minClearance = obs.radius + dinoR;
      const threshChord = (minClearance + 0.6) * invR;
      const distSq = unitDir.distanceToSquared(obs.dir);
      if (distSq < threshChord * threshChord) {
        const worldDist = Math.sqrt(distSq) * PLANET_RADIUS;
        _bObsAway.copy(unitDir).sub(obs.dir);
        _bObsAway.addScaledVector(unitDir, -_bObsAway.dot(unitDir));
        if (_bObsAway.lengthSq() < 1e-6) {
          const ref = Math.abs(unitDir.y) < 0.9 ? _bAxis.set(0, 1, 0) : _bAxis.set(1, 0, 0);
          _bObsAway.crossVectors(ref, unitDir);
        }
        _bObsAway.normalize();
        if (worldDist < minClearance) {
          const pushAng = (minClearance - worldDist + 0.05) * invR;
          _bObsPush.copy(unitDir).addScaledVector(_bObsAway, pushAng).normalize();
          unitDir.copy(_bObsPush);
        }
        if (forwardDir) {
          _bRight.crossVectors(unitDir, _bObsAway);
          if (_bRight.lengthSq() > 1e-6) {
            _bRight.normalize();
            if (_bRight.dot(forwardDir) < 0) _bRight.negate();
            const blend = worldDist < minClearance ? 0.55 : 0.25;
            forwardDir.lerp(_bRight, blend);
            forwardDir.addScaledVector(unitDir, -forwardDir.dot(unitDir)).normalize();
          }
        }
      }
    }
  }

  _orientActorOnSphere(actor, st, unitDir, radius, forwardDir, { pitchRad = 0, alignSlope = 0, dt = 0 } = {}) {
    _bUp.copy(unitDir).normalize();
    _bFwd.copy(forwardDir).addScaledVector(_bUp, -forwardDir.dot(_bUp));
    if (_bFwd.lengthSq() < 1e-6) _bFwd.set(1, 0, 0).cross(_bUp).normalize();
    else _bFwd.normalize();

    if (alignSlope > 1e-4) {
      sampleTerrainGradient(_bUp, 0.025, _bGrad);
      _bSurfUp.copy(_bUp).addScaledVector(_bGrad, -(TERRAIN_AMP / PLANET_RADIUS)).normalize();
      const angle = Math.acos(THREE.MathUtils.clamp(_bUp.dot(_bSurfUp), -1, 1));
      const maxTilt = 0.42;
      if (angle > maxTilt && angle > 1e-4) {
        _bSurfUp.copy(_bUp).lerp(_bSurfUp, maxTilt / angle).normalize();
      }
      _bAlignedUp.copy(_bUp).lerp(_bSurfUp, Math.min(1, alignSlope)).normalize();
    } else {
      _bAlignedUp.copy(_bUp);
    }

    if (dt > 0) {
      const upAlpha = 1 - Math.exp(-7.5 * dt);
      st.smoothedUp.lerp(_bAlignedUp, upAlpha).normalize();
    } else {
      st.smoothedUp.copy(_bAlignedUp);
    }

    _bAlignedUp.copy(st.smoothedUp);
    _bAlignedFwd.copy(_bFwd).addScaledVector(_bAlignedUp, -_bFwd.dot(_bAlignedUp));
    if (_bAlignedFwd.lengthSq() < 1e-6) {
      const ref = Math.abs(_bAlignedUp.y) < 0.9 ? _bAxis.set(0, 1, 0) : _bAxis.set(1, 0, 0);
      _bAlignedFwd.crossVectors(ref, _bAlignedUp).normalize();
    } else {
      _bAlignedFwd.normalize();
    }

    _bRight.crossVectors(_bAlignedUp, _bAlignedFwd).normalize();
    _bMat.makeBasis(_bRight, _bAlignedUp, _bAlignedFwd);
    _bTargetQuat.setFromRotationMatrix(_bMat);
    if (Math.abs(pitchRad) > 1e-4) {
      _bPitchQuat.setFromAxisAngle(_bPitchAxis, -pitchRad);
      _bTargetQuat.multiply(_bPitchQuat);
    }

    if (!st.hasDisplayQuat || dt <= 0) {
      st.displayQuat.copy(_bTargetQuat);
      st.hasDisplayQuat = true;
    } else {
      const quatRate = actor.data?.realm === "sky" ? 6.5 : 8.5;
      st.displayQuat.slerp(_bTargetQuat, 1 - Math.exp(-quatRate * dt));
    }

    st.unitDir.copy(_bUp);
    st.forwardDir.copy(_bFwd);
    st.radius = radius;

    actor.group.position.copy(_bUp).multiplyScalar(radius);
    actor.group.quaternion.copy(st.displayQuat);
  }

  update(dt, elapsed, camera = null, controls = null) {
    const safeDt = Math.max(0, Math.min(0.05, Number(dt) || 0));
    let cameraFocusPos = null;

    for (let i = this.activeBirths.length - 1; i >= 0; i--) {
      const b = this.activeBirths[i];
      const actor = this.simulator?.getActor(b.creatureId);
      const st = this.simulator?.getState(b.creatureId);
      if (!actor || !st) {
        if (!b.disposed) {
          b.eggRig.dispose();
          b.disposed = true;
        }
        this.activeBirths.splice(i, 1);
        continue;
      }

      b.elapsed += safeDt;
      const t = b.elapsed;
      const rig = b.eggRig;

      if (t < EMERGE_END) {
        b.phase = "EMERGE";
        const u = smoothstep01(t / EMERGE_END);
        const eggR = THREE.MathUtils.lerp(b.waterR - 1.15, b.waterR + 1.45, u);
        _bPos.copy(CRATER_CENTER).multiplyScalar(eggR);
        rig.root.position.copy(_bPos);
        rig.root.quaternion.setFromUnitVectors(_bWorldUp, CRATER_CENTER);
        rig.shellPivot.rotation.y = t * 0.9;
        rig.shellPivot.rotation.z = Math.sin(t * 2.4) * 0.08;
        rig.shellPivot.position.set(0, 0, 0);

        for (const m of rig.shellMats) {
          updateEldenMaterialUniforms(m, elapsed);
          if (m.userData?.eldenUniforms?.uCrackProgress) m.userData.eldenUniforms.uCrackProgress.value = 0;
          if (m.userData?.eldenUniforms?.uOpacity) m.userData.eldenUniforms.uOpacity.value = 1;
        }
        for (const sm of rig.starMats) updateEldenMaterialUniforms(sm, elapsed);

        // Water ripple at surface
        const rippleAge = Math.max(0, t - 0.5);
        const rep = (rippleAge * 0.85) % 1.0;
        rig.rippleMesh.position.set(0, b.waterR - eggR, 0);
        rig.rippleMesh.scale.setScalar(0.6 + rep * 2.2);
        rig.rippleMat.opacity = (1.0 - rep) * 0.52 * smoothstep01(t / 1.2);
        _bCamFocus.copy(_bPos);
        cameraFocusPos = _bCamFocus;
      } else if (t < HATCH_END) {
        b.phase = "HATCH";
        const hatchU = (t - EMERGE_END) / (HATCH_END - EMERGE_END);
        const eggR = b.waterR + 1.45 + Math.sin(hatchU * Math.PI) * 0.18;
        _bPos.copy(CRATER_CENTER).multiplyScalar(eggR);
        rig.root.position.copy(_bPos);
        rig.root.quaternion.setFromUnitVectors(_bWorldUp, CRATER_CENTER);

        const shakeAmp = 0.04 + hatchU * 0.12;
        rig.shellPivot.position.set(
          Math.sin(t * 32.0) * shakeAmp,
          Math.cos(t * 27.0) * shakeAmp * 0.5,
          Math.cos(t * 36.0) * shakeAmp
        );
        rig.shellPivot.rotation.y = t * 1.1;
        rig.rippleMat.opacity = 0;

        const crackP = smoothstep01(hatchU * 1.25);
        const fadeOut = hatchU > 0.65 ? 1.0 - smoothstep01((hatchU - 0.65) / 0.35) : 1.0;
        for (const m of rig.shellMats) {
          updateEldenMaterialUniforms(m, elapsed);
          if (m.userData?.eldenUniforms?.uCrackProgress) m.userData.eldenUniforms.uCrackProgress.value = crackP;
          if (m.userData?.eldenUniforms?.uOpacity) m.userData.eldenUniforms.uOpacity.value = fadeOut;
        }
        rig.linkMat.opacity = 0.68 * fadeOut;
        for (const sm of rig.starMats) updateEldenMaterialUniforms(sm, elapsed);

        if (hatchU > 0.58) {
          const burstT = (hatchU - 0.58) / 0.42;
          rig.burstPoints.visible = true;
          const posAttr = rig.burstGeo.attributes.position;
          for (let p = 0; p < rig.burstVel.length; p++) {
            const v = rig.burstVel[p];
            posAttr.setXYZ(p, v.x * burstT * 1.6, v.y * burstT * 1.6, v.z * burstT * 1.6);
          }
          posAttr.needsUpdate = true;
          rig.burstMat.opacity = (1.0 - burstT) * 0.95;

          actor.group.visible = true;
          const grow = smoothstep01(burstT);
          actor.group.scale.setScalar(THREE.MathUtils.lerp(0.18, 1.0, grow));
          tangentTowards(CRATER_CENTER, b.targetUnitDir, _bFwd);
          const hatchFloor = this._computeTerrainFloorRadius(CRATER_CENTER, _bFwd, actor.scaleFactor || 1.0);
          this._orientActorOnSphere(actor, st, CRATER_CENTER, Math.max(b.waterR + 0.65, hatchFloor + 0.15), _bFwd, { dt: safeDt });
          actor.updateAnimation(safeDt, elapsed, 1.0, null);
        }
        _bCamFocus.copy(_bPos);
        cameraFocusPos = _bCamFocus;
      } else if (t < LEAP_END) {
        b.phase = "LEAP";
        b.subPhase = actor.data.realm === "ocean" ? "GLIDE_VEIL" : "LEAP";
        if (!b.disposed) {
          rig.dispose();
          b.disposed = true;
        }
        actor.group.visible = true;
        actor.group.scale.setScalar(1.0);

        const rawU = Math.max(0, Math.min(1, (t - HATCH_END) / (LEAP_END - HATCH_END)));
        const uDir = 1 - Math.pow(1 - rawU, 3);
        rotateDirTowards(CRATER_CENTER, b.rimExitDir, uDir, _bUp);
        const arc = Math.sin(rawU * Math.PI) * (actor.data.realm === "ocean" ? 0.95 : 2.7);
        tangentTowards(_bUp, b.targetUnitDir, _bFwd);
        const rimFloor = this._computeTerrainFloorRadius(b.rimExitDir, _bFwd, actor.scaleFactor || 1.0);
        const endGroundR = actor.data.realm === "ocean"
          ? Math.max(PLANET_RADIUS, rimFloor) + 0.36
          : actor.data.realm === "land"
          ? this._computeLandGroundRadius(actor, b.rimExitDir, _bFwd)
          : rimFloor + 0.85;
        const curGroundR = actor.data.realm === "land"
          ? this._computeLandGroundRadius(actor, _bUp, _bFwd)
          : this._computeTerrainFloorRadius(_bUp, _bFwd, actor.scaleFactor || 1.0);
        const leapR = Math.max(curGroundR, THREE.MathUtils.lerp(b.waterR + 0.65, endGroundR, uDir) + arc);
        const leapSlope = actor.data.realm === "sky" ? 0 : uDir;
        this._orientActorOnSphere(actor, st, _bUp, leapR, _bFwd, { alignSlope: leapSlope, dt: safeDt });
        actor.updateAnimation(safeDt, elapsed, 1.0, null);
        if (b.veilRig) {
          b.veilRig.trail.push(_bUp.clone());
          b.veilOpacity = Math.min(0.9, b.veilOpacity + safeDt * 2.2);
          b.veilRig.updateRibbon(0.95 * (actor.scaleFactor || 1), elapsed, b.veilOpacity);
        }
        _bCamFocus.copy(actor.group.position);
        cameraFocusPos = _bCamFocus;
      } else if (t < TRAVEL_END) {
        b.phase = "TRAVEL";
        actor.group.visible = true;
        actor.group.scale.setScalar(1.0);

        const u = quintic01((t - LEAP_END) / (TRAVEL_END - LEAP_END));
        rotateDirTowards(b.rimExitDir, b.targetUnitDir, u, _bUp);
        let h = sampleTerrainHeight(_bUp);
        tangentTowards(_bUp, b.targetUnitDir, _bFwd);

        let curR = b.targetRadius;
        let pitchRad = 0;
        let alignSlope = 0;

        if (actor.data.realm === "ocean") {
          b.subPhase = "GLIDE_VEIL";
          const terrainFloorR = this._computeTerrainFloorRadius(_bUp, _bFwd, actor.scaleFactor || 1.0);
          const surfaceGlideR = Math.max(PLANET_RADIUS, terrainFloorR) + 0.34;
          const seaBlend = smoothstep01((0.08 - h) / 0.24);
          const localOceanR = this.simulator?._targetRadius
            ? this.simulator._targetRadius(actor.data, _bUp, _bFwd, actor.scaleFactor || 1.0)
            : Math.min(PLANET_RADIUS - 0.85, Math.max(PLANET_RADIUS + h * TERRAIN_AMP + 0.55, PLANET_RADIUS - 1.35));
          curR = Math.max(terrainFloorR + 0.22, THREE.MathUtils.lerp(surfaceGlideR, localOceanR, seaBlend));
          pitchRad = -0.14 * seaBlend * Math.sin(u * Math.PI);
          alignSlope = 1 - seaBlend;
          if (b.veilRig) {
            if (b.veilRig.trail.length === 0 || b.veilRig.trail[b.veilRig.trail.length - 1].angleTo(_bUp) > 0.012) {
              b.veilRig.trail.push(_bUp.clone());
              if (b.veilRig.trail.length > 36) b.veilRig.trail.shift();
            }
            const targetVeilOpacity = h > 0.0 ? 0.88 : 0.0;
            const vRate = h > 0.0 ? 3.0 : 1.8;
            b.veilOpacity = THREE.MathUtils.lerp(b.veilOpacity, targetVeilOpacity, 1 - Math.exp(-vRate * safeDt));
            b.veilRig.updateRibbon(1.05 * (actor.scaleFactor || 1), elapsed, b.veilOpacity);
          }
        } else if (actor.data.realm === "land") {
          if (h > 0.06) {
            tangentTowards(_bUp, b.targetUnitDir, _bFwd);
            this._deflectLandObstacles(_bUp, actor.scaleFactor || 1.0, u, _bFwd);
            h = sampleTerrainHeight(_bUp);
          }
          const targetSwim = h < 0.06 ? smoothstep01((0.06 - h) / 0.12) : 0.0;
          b.swimBlend = THREE.MathUtils.lerp(b.swimBlend, targetSwim, 1 - Math.exp(-6.5 * safeDt));
          st.isCrossingWater = b.swimBlend > 0.15;
          b.subPhase = b.swimBlend > 0.25 ? "SWIM_CROSSING" : "TRAVEL";

          const landGroundR = this._computeLandGroundRadius(actor, _bUp, _bFwd);
          const seabedFloorR = this._computeTerrainFloorRadius(_bUp, _bFwd, actor.scaleFactor || 1.0);
          const landR = landGroundR + Math.sin(u * Math.PI) * 0.16 * (1 - b.swimBlend);
          const swimR = Math.max(seabedFloorR, PLANET_RADIUS - 0.34 * (actor.scaleFactor || 1.0) + Math.sin(elapsed * 4.2) * 0.045);
          curR = Math.max(seabedFloorR, THREE.MathUtils.lerp(landR, swimR, b.swimBlend));
          pitchRad = 0.28 * b.swimBlend;
          alignSlope = 1 - b.swimBlend;
          actor.turnBank = Math.sin(elapsed * 5.0) * 0.05 * b.swimBlend;
        } else {
          b.subPhase = "TRAVEL";
          const hop = Math.sin(u * Math.PI) * 2.2;
          const rimStartR = this._computeTerrainFloorRadius(b.rimExitDir, _bFwd, actor.scaleFactor || 1.0) + 0.85;
          const terrainFloorR = this._computeTerrainFloorRadius(_bUp, _bFwd, actor.scaleFactor || 1.0);
          curR = Math.max(terrainFloorR + 0.85, THREE.MathUtils.lerp(rimStartR, b.targetRadius, u) + hop);
        }

        this._orientActorOnSphere(actor, st, _bUp, curR, _bFwd, { pitchRad, alignSlope, dt: safeDt });
        actor.updateAnimation(safeDt, elapsed, 1.0, null);
        _bCamFocus.copy(actor.group.position);
        cameraFocusPos = _bCamFocus;
      } else {
        b.phase = "SETTLED";
        b.subPhase = "SETTLED";
        actor.group.visible = true;
        actor.group.scale.setScalar(1.0);
        actor.turnBank = 0;
        st.isCrossingWater = false;
        if (!b.disposed) {
          rig.dispose();
          b.disposed = true;
        }
        if (b.veilRig) {
          if (b.veilOpacity > 0.02) {
            this.fadingVeils.push({ rig: b.veilRig, isSimulated: b.isSimulated });
          } else {
            b.veilRig.dispose();
          }
          b.veilRig = null;
        }
        tangentTowards(b.targetUnitDir, b.rimExitDir, _bFwd).negate();
        const finalR = this.simulator?._targetRadius
          ? this.simulator._targetRadius(actor.data, b.targetUnitDir, _bFwd, actor.scaleFactor || 1.0)
          : b.targetRadius;
        this._orientActorOnSphere(actor, st, b.targetUnitDir, finalR, _bFwd, {
          alignSlope: actor.data.realm === "land" ? 1 : 0,
          dt: safeDt,
        });
        st.isResting = false;
        st.restBlend = 0;
        st.phaseTimer = actor.data.realm === "land" || actor.data.realm === "ocean" ? 10.0 : Infinity;
        st.stuckAnchorDir.copy(st.unitDir);
        st.stuckTimer = 0;
        if (st.roamAnchorDir) st.roamAnchorDir.copy(st.unitDir);
        st.roamTimer = 0;
        st.escapeTimer = 0;
        st.prevFwd.copy(st.forwardDir);
        st.smoothedTurnRate = 0;
        actor.ensureLocomotionActive?.();
        st.birthLocked = false;
        this.activeBirths.splice(i, 1);

        if (b.isSimulated && this.simSession.active) {
          this.simSession.phase = "SETTLED";
          if (this.cameraCtrl) {
            this.cameraCtrl.selectCreature(SIM_BIRTH_CREATURE_ID);
            if (camera && controls) {
              this.cameraCtrl.focusOnActor(camera, controls, actor, null, null, { animate: true, duration: 0.75 });
            }
          }
          this._notifyState();
        }
      }

      const nextUiPhase = b.phase === "LEAP" || b.phase === "TRAVEL" ? b.subPhase : b.phase;
      if (b.isSimulated && this.simSession.active && this.simSession.phase !== nextUiPhase) {
        this.simSession.phase = nextUiPhase;
        this._notifyState();
      }
    }

    for (let i = this.fadingVeils.length - 1; i >= 0; i--) {
      const fv = this.fadingVeils[i];
      const nextOp = Math.max(0, fv.rig.opacity - safeDt * 0.85);
      fv.rig.updateRibbon(1.0, elapsed, nextOp);
      if (nextOp <= 0.01) {
        fv.rig.dispose();
        this.fadingVeils.splice(i, 1);
      }
    }

    if (this.isDrivingCamera() && cameraFocusPos && camera && controls) {
      const targetR = cameraFocusPos.length();
      _bCamDir.copy(cameraFocusPos).normalize();
      _bCamTarget.copy(cameraFocusPos);
      const tgtAlpha = safeDt > 0 ? 1 - Math.exp(-6.5 * safeDt) : 1;
      const posAlpha = safeDt > 0 ? 1 - Math.exp(-4.8 * safeDt) : 1;
      const upAlpha = safeDt > 0 ? 1 - Math.exp(-5.5 * safeDt) : 1;
      controls.target.lerp(_bCamTarget, tgtAlpha);
      _bCamTanUp.copy(_bWorldUp).addScaledVector(_bCamDir, -_bWorldUp.dot(_bCamDir));
      if (_bCamTanUp.lengthSq() < 1e-6) _bCamTanUp.set(0, 0, 1).cross(_bCamDir);
      _bCamTanUp.normalize();
      _bCamPos.copy(_bCamDir).multiplyScalar(targetR + 10.5).addScaledVector(_bCamTanUp, 2.6);
      camera.position.lerp(_bCamPos, posAlpha);
      camera.up.lerp(_bCamDir, upAlpha).normalize();
      controls.update();
    }
  }

  dispose() {
    this.stopSimulation({ resetCamera: false });
    for (const b of this.activeBirths) {
      if (!b.disposed) b.eggRig.dispose();
      if (b.veilRig) b.veilRig.dispose();
    }
    for (const fv of this.fadingVeils) {
      fv.rig.dispose();
    }
    this.activeBirths = [];
    this.fadingVeils = [];
    if (this._sharedEggGeo) {
      this._sharedEggGeo.dispose();
      this._sharedEggGeo = null;
    }
    if (this._sharedStarGeo) {
      this._sharedStarGeo.dispose();
      this._sharedStarGeo = null;
    }
    if (this._sharedRippleGeo) {
      this._sharedRippleGeo.dispose();
      this._sharedRippleGeo = null;
    }
  }
}
