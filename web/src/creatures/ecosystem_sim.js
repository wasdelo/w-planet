import * as THREE from "three";
import {
  CRATER_CENTER,
  PLANET_RADIUS,
  TERRAIN_AMP,
  sampleCraterNormalizedDist,
  sampleTerrainGradient,
  sampleTerrainHeight,
} from "../planet.js";
import { CreatureActor } from "./creature_actor.js";

function buildCandidateSphereDirections(count = 420) {
  const dirs = [];
  for (let i = 0; i < count; i++) {
    const y = 1 - ((i + 0.5) / count) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * 2.39996323;
    dirs.push(new THREE.Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r).normalize());
  }
  return dirs;
}

const SPHERE_CANDIDATES = buildCandidateSphereDirections(900);

const _vPosA = new THREE.Vector3();
const _vPosB = new THREE.Vector3();
const _vDiff = new THREE.Vector3();
const _vPushDir = new THREE.Vector3();
const _vPush = new THREE.Vector3();
const _vTA = new THREE.Vector3();
const _vTB = new THREE.Vector3();
const _vCand = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vLookAhead = new THREE.Vector3();
const _vAway = new THREE.Vector3();
const _vDesiredFwd = new THREE.Vector3();
const _vNextUnit = new THREE.Vector3();
const _vTurnDir = new THREE.Vector3();
const _vPushed = new THREE.Vector3();
const _vDeflect = new THREE.Vector3();
const _vObsTang = new THREE.Vector3();
const _vProbeDir = new THREE.Vector3();
const _vSlideDir = new THREE.Vector3();
const _vBestCand = new THREE.Vector3();
const _vGrad = new THREE.Vector3();

const ESCAPE_PROBE_ANGLES = [0.52, -0.52, 1.05, -1.05, 1.57, -1.57, 2.09, -2.09, 2.62, -2.62, Math.PI, 0];
const ESCAPE_PROBE_DISTS = [1.2, 2.5, 4.2];
const _vSurfUp = new THREE.Vector3();
const _vAlignedUp = new THREE.Vector3();
const _vAlignedFwd = new THREE.Vector3();
const _vFootFwd = new THREE.Vector3();
const _vFootRight = new THREE.Vector3();
const _vFootSample = new THREE.Vector3();
const _vBridgePA = new THREE.Vector3();
const _vBridgePB = new THREE.Vector3();
const _vBridgeMid = new THREE.Vector3();
const _vBridgePrev = new THREE.Vector3();
const _vBridgeCurr = new THREE.Vector3();
const _vIntToPartner = new THREE.Vector3();
const _vIntTangent = new THREE.Vector3();
const _vIntMid = new THREE.Vector3();
const _vIntPosA = new THREE.Vector3();
const _vIntPosB = new THREE.Vector3();
const _vIntSpark = new THREE.Vector3();
const _cSparkColor = new THREE.Color();
const _mRot = new THREE.Matrix4();
const _qTarget = new THREE.Quaternion();

function _createSoftSparkTexture() {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0.0, "rgba(255,255,255,1.0)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.75)");
  grad.addColorStop(0.7, "rgba(255,255,255,0.22)");
  grad.addColorStop(1.0, "rgba(255,255,255,0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function classifyMicroInteraction(actorA, actorB, dist, affinityCount, stateA, stateB) {
  if (!actorA || !actorB || !stateA || !stateB) return null;
  if (stateA.birthLocked || stateB.birthLocked) return null;
  if ((stateA.interactionTimer || 0) > 0 || (stateB.interactionTimer || 0) > 0) return null;
  if ((stateA.cooldown || 0) > 0 || (stateB.cooldown || 0) > 0) return null;

  const realmA = actorA.data?.realm;
  const realmB = actorB.data?.realm;
  if (!realmA || realmA !== realmB) return null;

  if (realmA === "sky") {
    if (dist >= 8.4) return null;
    return {
      groupType: "sky_spiral",
      typeA: "sky_spiral",
      typeB: "sky_spiral",
      duration: 3.8,
      colorHex: "#bae6fd",
    };
  }

  if (realmA === "ocean") {
    if (dist >= 7.4) return null;
    return {
      groupType: "ocean_circle",
      typeA: "ocean_circle",
      typeB: "ocean_circle",
      duration: 4.0,
      colorHex: "#5eead4",
    };
  }

  if (realmA === "land") {
    if (dist >= 7.2) return null;
    const aCarn = Boolean(actorA.data?.is_carnivore);
    const bCarn = Boolean(actorB.data?.is_carnivore);
    if (aCarn && bCarn) {
      return {
        groupType: "roar_challenge",
        typeA: "roar_challenge",
        typeB: "roar_challenge",
        duration: 3.4,
        colorHex: "#fb923c",
      };
    }
    if (aCarn || bCarn) {
      return {
        groupType: "roar_challenge",
        typeA: aCarn ? "roar_challenge" : "caution",
        typeB: bCarn ? "roar_challenge" : "caution",
        duration: 3.2,
        colorHex: "#fb923c",
      };
    }
    if (!stateA.isResting && !stateB.isResting && ((affinityCount || 0) > 0 || dist >= 4.8)) {
      return {
        groupType: "social_follow",
        typeA: "social_follow",
        typeB: "social_follow",
        duration: 4.4,
        colorHex: "#a7f3d0",
      };
    }
    return {
      groupType: "greeting",
      typeA: "greeting",
      typeB: "greeting",
      duration: 3.4,
      colorHex: "#fde68a",
    };
  }

  return null;
}

function randomTangent(normal, seed) {
  const ref = Math.abs(normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const t1 = new THREE.Vector3().crossVectors(ref, normal).normalize();
  const t2 = new THREE.Vector3().crossVectors(normal, t1).normalize();
  const ang = seed * 2.39996323;
  return new THREE.Vector3().addScaledVector(t1, Math.cos(ang)).addScaledVector(t2, Math.sin(ang)).normalize();
}

function _phaseHash(a, b) {
  let x = Math.imul((a + 1) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 17, 0xc2b2ae35);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
}

export class EcosystemSimulator {
  constructor(planetContext, glbRegistry = null) {
    this.planet = planetContext;
    this.glbRegistry = glbRegistry;
    this._unsubGlb = glbRegistry
      ? glbRegistry.onModelReady((species, gltf) => this.applyGlbForSpecies(species, gltf))
      : null;
    this.group = new THREE.Group();
    this.group.name = "ecosystem-creatures";

    this.actors = new Map(); // id -> CreatureActor
    this.states = new Map(); // id -> { unitDir, forwardDir, radius, speed, encounterTimer, cooldown }
    this._hasInitialSync = false;
    this._steerForces = new Map();
    this._swimmersScratch = [];
    this._swimmersPool = [];
    this._actorList = [];
    this.bridgesMeta = [];
    this.affinitiesMap = new Map(); // "a|b" -> count
    this.activeBridges = []; // { sourceCreatureId, targetCreatureId, sourceStar, targetStar, ttl }
    this.activeInteractions = []; // { idA, idB, groupType, typeA, typeB, timer, duration, colorHex, orbitSign }

    // Pre-allocated Starlight Interaction Spark Pool
    this.maxInteractionSparks = 96;
    this.sparkPos = new Float32Array(this.maxInteractionSparks * 3);
    this.sparkCol = new Float32Array(this.maxInteractionSparks * 3);
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute("position", new THREE.BufferAttribute(this.sparkPos, 3));
    this.sparkGeo.setAttribute("color", new THREE.BufferAttribute(this.sparkCol, 3));
    this.sparkGeo.setDrawRange(0, 0);
    this._sparkTex = _createSoftSparkTexture();
    this.sparkMat = new THREE.PointsMaterial({
      size: 0.42,
      map: this._sparkTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.interactionSparkPoints = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.interactionSparkPoints.frustumCulled = false;
    this.interactionSparkPoints.visible = false;
    this.group.add(this.interactionSparkPoints);

    // Batched golden lines for temporary peaceful inter-creature encounter bridges
    this.maxBridgeLines = 64;
    this.bridgeSegs = 8;
    this.bridgePos = new Float32Array(this.maxBridgeLines * this.bridgeSegs * 2 * 3);
    this.bridgeGeo = new THREE.BufferGeometry();
    this.bridgeGeo.setAttribute("position", new THREE.BufferAttribute(this.bridgePos, 3));
    this.bridgeMat = new THREE.LineBasicMaterial({
      color: new THREE.Color("#fde68a"),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.bridgeMesh = new THREE.LineSegments(this.bridgeGeo, this.bridgeMat);
    this.bridgeMesh.frustumCulled = false;
    this.group.add(this.bridgeMesh);
  }

  _minLandHeight(creature) {
    return creature.species === "spinosaurus" ? 0.12 : 0.16;
  }

  _isLandDirSafe(creatureData, dir, minLandH, curH = null, curCrater = null, spinoMaxH = 0.30) {
    const nextH = sampleTerrainHeight(dir);
    const nextCrater = sampleCraterNormalizedDist(dir);
    const lowOk = nextH > minLandH || (curH !== null && curH <= minLandH && nextH > curH);
    const craterOk = nextCrater >= 1.12 || (curCrater !== null && curCrater < 1.12 && nextCrater > curCrater);
    const highOk =
      creatureData.species !== "spinosaurus" ||
      nextH <= spinoMaxH ||
      (curH !== null && curH > spinoMaxH && nextH < curH);
    return lowOk && craterOk && highOk;
  }

  _chooseEscapeDirection(actor, st, obstacles, list, dinoR, minLandH, idx, outDir) {
    _vRight.crossVectors(st.unitDir, st.forwardDir).normalize();
    const invR = 1 / Math.max(1, st.radius);
    const startH = sampleTerrainHeight(st.unitDir);
    const startCrater = sampleCraterNormalizedDist(st.unitDir);
    const escapeSpinoMaxH = actor.data.species === "spinosaurus" && st.roamTimer >= 3.8 ? 0.55 : 0.30;
    const bandPenalty = escapeSpinoMaxH > 0.30 ? 1.5 : 6.0;
    let bestScore = -Infinity;
    let bestFound = false;

    for (let ai = 0; ai < ESCAPE_PROBE_ANGLES.length; ai++) {
      const ang = ESCAPE_PROBE_ANGLES[ai];
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      _vCand.copy(st.forwardDir).multiplyScalar(c).addScaledVector(_vRight, s);
      _vCand.addScaledVector(st.unitDir, -_vCand.dot(st.unitDir));
      if (_vCand.lengthSq() < 1e-6) continue;
      _vCand.normalize();

      let clearSteps = 0;
      let minObsClr = 8.0;
      let minOtherClr = 6.0;
      let maxBandDev = 0;
      let prevH = startH;
      let prevCrater = startCrater;

      for (let di = 0; di < ESCAPE_PROBE_DISTS.length; di++) {
        const probeStep = ESCAPE_PROBE_DISTS[di] * invR;
        _vProbeDir.copy(st.unitDir).addScaledVector(_vCand, probeStep).normalize();
        if (!this._isLandDirSafe(actor.data, _vProbeDir, minLandH, prevH, prevCrater, escapeSpinoMaxH)) break;
        prevH = sampleTerrainHeight(_vProbeDir);
        prevCrater = sampleCraterNormalizedDist(_vProbeDir);
        if (actor.data.species === "spinosaurus") {
          const bandDev = Math.abs(prevH - 0.20);
          if (bandDev > maxBandDev) maxBandDev = bandDev;
        }

        let stepObsClr = 8.0;
        for (let oi = 0; oi < obstacles.length; oi++) {
          const obs = obstacles[oi];
          const clr = _vProbeDir.distanceTo(obs.dir) * st.radius - (obs.radius + dinoR);
          if (clr < stepObsClr) stepObsClr = clr;
        }
        if (stepObsClr < minObsClr) minObsClr = stepObsClr;
        if (stepObsClr < 0) break;

        for (let li = 0; li < list.length; li++) {
          const other = list[li];
          if (other === actor || other.data.realm !== "land") continue;
          const ost = this.states.get(other.id);
          if (!ost || ost.birthLocked) continue;
          const otherMin = Math.max(3.1, 2.0 * ((actor.scaleFactor || 1.0) + (other.scaleFactor || 1.0)));
          const oClr = _vProbeDir.distanceTo(ost.unitDir) * st.radius - otherMin;
          if (oClr < minOtherClr) minOtherClr = oClr;
        }

        clearSteps++;
      }

      if (clearSteps === 0) continue;
      const score =
        clearSteps * 4.0 +
        Math.min(minObsClr, 6.0) +
        0.35 * Math.min(minOtherClr, 5.0) -
        0.12 * Math.abs(ang) -
        (actor.data.species === "spinosaurus" ? maxBandDev * bandPenalty : 0);
      if (score > bestScore) {
        bestScore = score;
        _vBestCand.copy(_vCand);
        bestFound = true;
      }
    }

    if (bestFound) {
      outDir.copy(_vBestCand);
    } else {
      outDir.copy(_vRight).multiplyScalar((idx & 1) ? 1 : -1);
    }
    return bestFound;
  }

  _pickInitialDirection(creature, idx, targetContinent = null, usedLandDirs = []) {
    const realm = creature.realm;
    const sp = creature.species;
    const wantMin = sp === "spinosaurus" ? 0.15 : realm === "land" ? 0.24 : realm === "ocean" ? -1.0 : -1.0;
    const wantMax = sp === "spinosaurus" ? 0.26 : realm === "land" ? 1.0 : realm === "ocean" ? -0.22 : 1.0;

    const matches = [];
    for (const d of SPHERE_CANDIDATES) {
      const h = sampleTerrainHeight(d);
      if (h >= wantMin && h <= wantMax) {
        if (realm !== "land" || sampleCraterNormalizedDist(d) >= 1.25) {
          matches.push(d);
        }
      }
    }
    let pool = matches.length > 0 ? matches : SPHERE_CANDIDATES;
    if (realm === "land" && targetContinent) {
      const continentPool = pool.filter((d) =>
        targetContinent === "main" ? d.z >= 0 : d.z < 0
      );
      if (continentPool.length > 0) pool = continentPool;
    }
    if (realm === "land") {
      const obstacles = this.planet?.solidObstacles || [];
      if (obstacles.length > 0) {
        let clearPool = pool.filter((d) =>
          obstacles.every((obs) => d.distanceTo(obs.dir) * PLANET_RADIUS >= obs.radius + 1.5)
        );
        if (clearPool.length === 0) {
          clearPool = pool.filter((d) =>
            obstacles.every((obs) => d.distanceTo(obs.dir) * PLANET_RADIUS >= obs.radius + 1.25)
          );
        }
        if (clearPool.length > 0) {
          pool = clearPool;
        } else {
          // Pick candidate with maximum clearance from any obstacle so step 0 never clips
          let bestDir = pool[0];
          let bestClearance = -Infinity;
          for (const d of pool) {
            let minClr = Infinity;
            for (const obs of obstacles) {
              const clr = d.distanceTo(obs.dir) * PLANET_RADIUS - obs.radius;
              if (clr < minClr) minClr = clr;
            }
            if (minClr > bestClearance) {
              bestClearance = minClr;
              bestDir = d;
            }
          }
          pool = [bestDir];
        }
      }
      if (usedLandDirs.length > 0) {
        const spacedPool = pool.filter((d) =>
          usedLandDirs.every((u) => d.distanceTo(u) * PLANET_RADIUS >= 4.5)
        );
        if (spacedPool.length > 0) pool = spacedPool;
      }
    }
    const chosen = pool[(idx * 17 + 7) % pool.length].clone();
    return chosen;
  }

  _targetRadius(creature, unitDir, forwardDir = null, scaleFactor = 1.0) {
    const h = sampleTerrainHeight(unitDir);
    if (creature.realm === "sky") {
      const transv = creature.bertin?.position?.transversality ?? 0.5;
      return PLANET_RADIUS + 4.4 + transv * 2.6;
    }
    if (creature.realm === "ocean") {
      // Swim gracefully below translucent water surface, above seabed
      const seabed = PLANET_RADIUS + h * TERRAIN_AMP;
      return Math.min(PLANET_RADIUS - 0.85, Math.max(seabed + 0.55, PLANET_RADIUS - 1.35));
    }
    // Land: footprint-aware ground clearance so feet never clip into slopes or ridges
    const rCenter = PLANET_RADIUS + h * TERRAIN_AMP;
    if (forwardDir) {
      _vFootFwd.copy(forwardDir).addScaledVector(unitDir, -forwardDir.dot(unitDir));
      if (_vFootFwd.lengthSq() < 1e-6) _vFootFwd.copy(randomTangent(unitDir, 1));
      else _vFootFwd.normalize();
    } else {
      _vFootFwd.copy(randomTangent(unitDir, 1));
    }
    _vFootRight.crossVectors(unitDir, _vFootFwd).normalize();

    const halfLenAng = (1.8 * scaleFactor) / PLANET_RADIUS;
    const halfWidAng = (0.75 * scaleFactor) / PLANET_RADIUS;
    const rFront = PLANET_RADIUS + sampleTerrainHeight(_vFootSample.copy(unitDir).addScaledVector(_vFootFwd, halfLenAng).normalize()) * TERRAIN_AMP;
    const rBack = PLANET_RADIUS + sampleTerrainHeight(_vFootSample.copy(unitDir).addScaledVector(_vFootFwd, -halfLenAng).normalize()) * TERRAIN_AMP;
    const rLeft = PLANET_RADIUS + sampleTerrainHeight(_vFootSample.copy(unitDir).addScaledVector(_vFootRight, halfWidAng).normalize()) * TERRAIN_AMP;
    const rRight = PLANET_RADIUS + sampleTerrainHeight(_vFootSample.copy(unitDir).addScaledVector(_vFootRight, -halfWidAng).normalize()) * TERRAIN_AMP;

    const rMidFB = 0.5 * (rFront + rBack);
    const rMidLR = 0.5 * (rLeft + rRight);
    const rMaxFoot = Math.max(rFront, rBack, rLeft, rRight);
    const minFloor = creature.species === "spinosaurus" ? PLANET_RADIUS + 0.04 : PLANET_RADIUS + 0.08;
    return Math.max(minFloor, Math.max(rCenter, rMidFB, rMidLR, rMaxFoot - 0.14) + 0.08);
  }

  syncPayload(payload) {
    const creatures = payload?.creatures || [];
    this.bridgesMeta = payload?.inter_creature_bridges || [];
    this.affinitiesMap.clear();
    for (const af of payload?.pair_affinities || []) {
      const k = af.creature_a < af.creature_b ? `${af.creature_a}|${af.creature_b}` : `${af.creature_b}|${af.creature_a}`;
      this.affinitiesMap.set(k, af.bridge_count || 1);
    }

    const incomingIds = new Set(creatures.map((c) => c.id));
    const addedIds = [];
    for (const [id, actor] of this.actors.entries()) {
      const st = this.states.get(id);
      if (st?.isTemporary) continue;
      if (!incomingIds.has(id)) {
        this.group.remove(actor.group);
        actor.dispose();
        this.actors.delete(id);
        this.states.delete(id);
      }
    }

    let mainLandCount = 0;
    let craterLandCount = 0;
    const usedLandDirs = [];
    for (const cData of creatures) {
      if (cData.realm !== "land") continue;
      const prevState = this.states.get(cData.id);
      if (prevState) {
        if (prevState.unitDir.z >= 0) mainLandCount++;
        else craterLandCount++;
        usedLandDirs.push(prevState.unitDir);
      }
    }

    creatures.forEach((cData, idx) => {
      const prevState = this.states.get(cData.id);
      if (this._hasInitialSync && !prevState) {
        addedIds.push(cData.id);
      }
      if (this.actors.has(cData.id)) {
        const old = this.actors.get(cData.id);
        this.group.remove(old.group);
        old.dispose();
      }
      const actor = new CreatureActor(cData);
      const cachedGlb = this.glbRegistry?.getTemplate(cData.species);
      if (cachedGlb) {
        actor.applyGlbTemplate(cachedGlb);
      }
      this.actors.set(cData.id, actor);
      this.group.add(actor.group);

      let unitDir;
      if (prevState) {
        unitDir = prevState.unitDir.clone();
      } else if (cData.realm === "land") {
        const targetContinent = mainLandCount >= (craterLandCount + 1) * 2 ? "crater" : "main";
        if (targetContinent === "main") mainLandCount++;
        else craterLandCount++;
        unitDir = this._pickInitialDirection(cData, idx, targetContinent, usedLandDirs);
        usedLandDirs.push(unitDir);
      } else {
        unitDir = this._pickInitialDirection(cData, idx);
      }
      const forwardDir = prevState ? prevState.forwardDir.clone() : randomTangent(unitDir, idx + 1);
      const speed = cData.realm === "sky" ? 2.4 : cData.species === "velociraptor" ? 1.85 : cData.realm === "ocean" ? 1.65 : 1.15;

      const canRest = cData.realm === "land" || cData.realm === "ocean";
      const st = {
        unitDir,
        forwardDir,
        radius: this._targetRadius(cData, unitDir, forwardDir, actor.scaleFactor),
        speed,
        encounterTimer: 0,
        cooldown: 0,
        isResting: prevState?.isResting ?? false,
        restBlend: prevState?.restBlend ?? 0,
        phaseCycle: prevState?.phaseCycle ?? 0,
        phaseTimer: prevState?.phaseTimer ?? (canRest ? 2.5 + _phaseHash(idx + 1, 0) * 10.0 : Infinity),
        smoothedUp: prevState?.smoothedUp ? prevState.smoothedUp.clone() : unitDir.clone(),
        displayQuat: prevState?.displayQuat ? prevState.displayQuat.clone() : new THREE.Quaternion(),
        hasDisplayQuat: prevState?.hasDisplayQuat ?? false,
        smoothedTurnRate: prevState?.smoothedTurnRate ?? 0,
        prevFwd: prevState?.prevFwd ? prevState.prevFwd.clone() : forwardDir.clone(),
        stuckAnchorDir: prevState?.stuckAnchorDir ? prevState.stuckAnchorDir.clone() : unitDir.clone(),
        stuckTimer: prevState?.stuckTimer ?? 0,
        roamAnchorDir: prevState?.roamAnchorDir ? prevState.roamAnchorDir.clone() : unitDir.clone(),
        roamTimer: prevState?.roamTimer ?? 0,
        escapeTimer: prevState?.escapeTimer ?? 0,
        escapeDir: prevState?.escapeDir ? prevState.escapeDir.clone() : new THREE.Vector3(),
        interactionType: prevState?.interactionType ?? null,
        interactionPartnerId: prevState?.interactionPartnerId ?? null,
        interactionTimer: prevState?.interactionTimer ?? 0,
        interactionDuration: prevState?.interactionDuration ?? 0,
        interactionOrbitSign: prevState?.interactionOrbitSign ?? 1,
      };
      this.states.set(cData.id, st);
      this._applyTransform(actor, st, 0, null);
    });
    if (creatures.length > 0) {
      this._hasInitialSync = true;
    }
    return { addedIds };
  }

  addTemporaryActor(creatureData) {
    if (!creatureData?.id) return null;
    this.removeTemporaryActor(creatureData.id);

    const actor = new CreatureActor(creatureData);
    const cachedGlb = this.glbRegistry?.getTemplate(creatureData.species);
    if (cachedGlb) {
      actor.applyGlbTemplate(cachedGlb);
    }
    this.actors.set(creatureData.id, actor);
    this.group.add(actor.group);

    const idx = this.actors.size + 3;
    const unitDir = this._pickInitialDirection(creatureData, idx, creatureData.realm === "land" ? "main" : null);
    const forwardDir = randomTangent(unitDir, idx + 1);
    const speed = creatureData.realm === "sky" ? 2.4 : creatureData.species === "velociraptor" ? 1.85 : creatureData.realm === "ocean" ? 1.65 : 1.15;
    const canRest = creatureData.realm === "land" || creatureData.realm === "ocean";
    const st = {
      unitDir,
      forwardDir,
      radius: this._targetRadius(creatureData, unitDir, forwardDir, actor.scaleFactor),
      speed,
      encounterTimer: 0,
      cooldown: 0,
      isResting: false,
      restBlend: 0,
      phaseCycle: 0,
      phaseTimer: canRest ? 6.0 : Infinity,
      smoothedUp: unitDir.clone(),
      displayQuat: new THREE.Quaternion(),
      hasDisplayQuat: false,
      smoothedTurnRate: 0,
      prevFwd: forwardDir.clone(),
      stuckAnchorDir: unitDir.clone(),
      stuckTimer: 0,
      roamAnchorDir: unitDir.clone(),
      roamTimer: 0,
      escapeTimer: 0,
      escapeDir: new THREE.Vector3(),
      isTemporary: true,
      birthLocked: true,
      interactionType: null,
      interactionPartnerId: null,
      interactionTimer: 0,
      interactionDuration: 0,
      interactionOrbitSign: 1,
    };
    this.states.set(creatureData.id, st);
    this._applyTransform(actor, st, 0, null);
    return { actor, state: st };
  }

  removeTemporaryActor(id) {
    const actor = this.actors.get(id);
    if (actor) {
      this.group.remove(actor.group);
      actor.dispose();
      this.actors.delete(id);
    }
    this.states.delete(id);
  }

  _applyTransform(actor, st, dt = 0, precomputedGrad = null) {
    const up = st.unitDir;
    _vAlignedFwd.copy(st.forwardDir).addScaledVector(up, -st.forwardDir.dot(up));
    if (_vAlignedFwd.lengthSq() < 1e-6) {
      _vAlignedFwd.copy(randomTangent(up, 1));
    } else {
      _vAlignedFwd.normalize();
    }
    st.forwardDir.copy(_vAlignedFwd);

    if (actor.data.realm === "land") {
      const grad = precomputedGrad || sampleTerrainGradient(up, 0.025, _vGrad);
      _vSurfUp.copy(up).addScaledVector(grad, -(TERRAIN_AMP / PLANET_RADIUS)).normalize();
      const angle = Math.acos(THREE.MathUtils.clamp(up.dot(_vSurfUp), -1, 1));
      const maxTilt = 0.42;
      if (angle > maxTilt && angle > 1e-4) {
        _vSurfUp.copy(up).lerp(_vSurfUp, maxTilt / angle).normalize();
      }
      const upAlpha = dt > 0 ? 1 - Math.exp(-7.5 * dt) : 1;
      st.smoothedUp.lerp(_vSurfUp, upAlpha).normalize();
    } else {
      const upAlpha = dt > 0 ? 1 - Math.exp(-8.5 * dt) : 1;
      st.smoothedUp.lerp(up, upAlpha).normalize();
    }

    _vAlignedUp.copy(st.smoothedUp);
    _vAlignedFwd.copy(st.forwardDir).addScaledVector(_vAlignedUp, -st.forwardDir.dot(_vAlignedUp));
    if (_vAlignedFwd.lengthSq() < 1e-6) {
      _vAlignedFwd.copy(randomTangent(_vAlignedUp, 1));
    } else {
      _vAlignedFwd.normalize();
    }
    _vRight.crossVectors(_vAlignedUp, _vAlignedFwd).normalize();
    _mRot.makeBasis(_vRight, _vAlignedUp, _vAlignedFwd);
    _qTarget.setFromRotationMatrix(_mRot);

    if (!st.hasDisplayQuat || dt <= 0) {
      st.displayQuat.copy(_qTarget);
      st.hasDisplayQuat = true;
    } else {
      const quatRate = actor.data.realm === "sky" ? 6.5 : 8.5;
      st.displayQuat.slerp(_qTarget, 1 - Math.exp(-quatRate * dt));
    }

    actor.group.position.copy(up).multiplyScalar(st.radius);
    actor.group.quaternion.copy(st.displayQuat);
  }

  applyGlbForSpecies(species, gltf) {
    for (const actor of this.actors.values()) {
      if (actor.data.species === species) {
        actor.applyGlbTemplate(gltf);
      }
    }
  }

  getActors() {
    return Array.from(this.actors.values());
  }

  getActor(id) {
    return this.actors.get(id) || null;
  }

  getState(id) {
    return this.states.get(id) || null;
  }

  getActiveBridges() {
    return this.activeBridges;
  }

  getActiveInteractions() {
    return this.activeInteractions;
  }

  getOceanSwimmers() {
    this._swimmersScratch.length = 0;
    let poolIdx = 0;
    for (const actor of this.actors.values()) {
      const st = this.states.get(actor.id);
      if (!st) continue;
      if (actor.data.realm !== "ocean" && !st.isCrossingWater) continue;
      const intensity = st.isCrossingWater
        ? 0.85
        : THREE.MathUtils.clamp((1.0 - (st.restBlend || 0)) * (st.encounterTimer > 0 ? 0.35 : 1.0), 0, 1);
      let slot = this._swimmersPool[poolIdx];
      if (!slot) {
        slot = { dir: st.unitDir, forward: st.forwardDir, intensity: 0, scale: 1 };
        this._swimmersPool[poolIdx] = slot;
      }
      slot.dir = st.unitDir;
      slot.forward = st.forwardDir;
      slot.intensity = intensity;
      slot.scale = ((actor.profile?.length || 4.0) * 0.25) * (actor.scaleFactor || 1.0);
      this._swimmersScratch.push(slot);
      poolIdx++;
    }
    return this._swimmersScratch;
  }

  step(dt, elapsed, focusFadeForId = null, highlightedStarId = null, showCrossCreatureBridges = true) {
    this._actorList.length = 0;
    for (const actor of this.actors.values()) {
      this._actorList.push(actor);
      let f = this._steerForces.get(actor.id);
      if (!f) {
        f = new THREE.Vector3();
        this._steerForces.set(actor.id, f);
      } else {
        f.set(0, 0, 0);
      }
    }
    const list = this._actorList;

    // 1. Pairwise soft separation, affinity attraction & peaceful encounters
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const sa = this.states.get(a.id);
      _vPosA.copy(sa.unitDir).multiplyScalar(sa.radius);

      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const sb = this.states.get(b.id);
        _vPosB.copy(sb.unitDir).multiplyScalar(sb.radius);

        _vDiff.subVectors(_vPosA, _vPosB);
        const dist = _vDiff.length();

        // Minimum personal space separation + gentle tangential non-clipping push
        const minPairDist =
          a.data.realm === b.data.realm
            ? Math.max(3.1, 2.0 * ((a.scaleFactor || 1.0) + (b.scaleFactor || 1.0)))
            : 3.1;
        const softPairDist = minPairDist + 2.2;
        if (dist < softPairDist && dist > 1e-4) {
          _vPushDir.copy(_vDiff).divideScalar(dist);
          _vPush.copy(_vPushDir).multiplyScalar((softPairDist - dist) * 3.2);
          this._steerForces.get(a.id).add(_vPush);
          this._steerForces.get(b.id).sub(_vPush);
          if (dist < minPairDist && a.data.realm === b.data.realm) {
            const corrA = ((minPairDist - dist) * 0.52) / Math.max(1, sa.radius);
            const corrB = ((minPairDist - dist) * 0.52) / Math.max(1, sb.radius);
            _vTA.copy(_vPushDir).addScaledVector(sa.unitDir, -_vPushDir.dot(sa.unitDir));
            _vTB.copy(_vPushDir).negate().addScaledVector(sb.unitDir, _vPushDir.dot(sb.unitDir));
            if (_vTA.lengthSq() > 1e-6) {
              _vCand.copy(sa.unitDir).addScaledVector(_vTA.normalize(), corrA).normalize();
              const minLandA = this._minLandHeight(a.data);
              if (
                a.data.realm !== "land" ||
                this._isLandDirSafe(a.data, _vCand, minLandA, sampleTerrainHeight(sa.unitDir), sampleCraterNormalizedDist(sa.unitDir))
              ) {
                sa.unitDir.copy(_vCand);
              }
            }
            if (_vTB.lengthSq() > 1e-6) {
              _vCand.copy(sb.unitDir).addScaledVector(_vTB.normalize(), corrB).normalize();
              const minLandB = this._minLandHeight(b.data);
              if (
                b.data.realm !== "land" ||
                this._isLandDirSafe(b.data, _vCand, minLandB, sampleTerrainHeight(sb.unitDir), sampleCraterNormalizedDist(sb.unitDir))
              ) {
                sb.unitDir.copy(_vCand);
              }
            }
          }
        }

        // Gentle affinity pull toward connected clusters
        const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        const aff = this.affinitiesMap.get(pairKey) || 0;
        if (aff > 0 && dist > 9.0 && dist < 24.0) {
          _vPush.copy(_vDiff).divideScalar(dist).multiplyScalar(-0.18 * Math.min(3, aff));
          this._steerForces.get(a.id).add(_vPush);
          this._steerForces.get(b.id).sub(_vPush);
        }

        // Micro-interaction trigger (realm- & diet-aware choreography + silent roar + golden bridges)
        const intSpec = classifyMicroInteraction(a, b, dist, aff, sa, sb);
        if (intSpec) {
          const orbitSign = (i + j) % 2 === 0 ? 1 : -1;
          sa.encounterTimer = intSpec.duration;
          sb.encounterTimer = intSpec.duration;
          sa.cooldown = 10.0;
          sb.cooldown = 10.0;
          sa.interactionType = intSpec.typeA;
          sb.interactionType = intSpec.typeB;
          sa.interactionPartnerId = b.id;
          sb.interactionPartnerId = a.id;
          sa.interactionTimer = intSpec.duration;
          sb.interactionTimer = intSpec.duration;
          sa.interactionDuration = intSpec.duration;
          sb.interactionDuration = intSpec.duration;
          sa.interactionOrbitSign = orbitSign;
          sb.interactionOrbitSign = orbitSign;

          this.activeInteractions.push({
            idA: a.id,
            idB: b.id,
            groupType: intSpec.groupType,
            typeA: intSpec.typeA,
            typeB: intSpec.typeB,
            timer: intSpec.duration,
            duration: intSpec.duration,
            colorHex: intSpec.colorHex,
            orbitSign,
          });

          if (a.data.is_carnivore) a.triggerSilentRoar();
          if (b.data.is_carnivore) b.triggerSilentRoar();

          for (const br of this.bridgesMeta) {
            if (
              (br.source_creature === a.id && br.target_creature === b.id) ||
              (br.source_creature === b.id && br.target_creature === a.id)
            ) {
              this.activeBridges.push({
                sourceCreatureId: br.source_creature,
                targetCreatureId: br.target_creature,
                sourceStar: br.source_star,
                targetStar: br.target_star,
                ttl: 4.5,
              });
            }
          }
        }
      }
    }

    // 2. Biome steering & spherical geodesic integration
    for (let idx = 0; idx < list.length; idx++) {
      const actor = list[idx];
      const st = this.states.get(actor.id);
      if (st.birthLocked) {
        continue;
      }
      if (st.cooldown > 0) st.cooldown = Math.max(0, st.cooldown - dt);
      if (st.encounterTimer > 0) st.encounterTimer = Math.max(0, st.encounterTimer - dt);
      if (st.interactionTimer > 0) {
        st.interactionTimer = Math.max(0, st.interactionTimer - dt);
        if (st.interactionTimer === 0) {
          st.interactionType = null;
          st.interactionPartnerId = null;
          st.interactionDuration = 0;
        }
      }

      if (actor.data.realm === "land" || actor.data.realm === "ocean") {
        st.phaseTimer -= dt;
        if (st.phaseTimer <= 0) {
          st.isResting = !st.isResting;
          st.phaseCycle += 1;
          const r = _phaseHash(idx + 1, st.phaseCycle);
          st.phaseTimer = st.isResting ? 4.5 + r * 4.0 : 7.5 + r * 8.0;
        }
        const targetRest = st.isResting ? 1.0 : 0.0;
        const ramp = dt > 0 ? 1 - Math.exp(-2.4 * dt) : 1;
        st.restBlend += (targetRest - st.restBlend) * ramp;
        if (st.restBlend > 0.995) st.restBlend = 1.0;
        else if (st.restBlend < 0.005) st.restBlend = 0.0;
      } else {
        st.isResting = false;
        st.restBlend = 0;
      }

      const restSmooth = st.restBlend * st.restBlend * (3 - 2 * st.restBlend);
      actor.nodAmount = st.encounterTimer > 0 ? Math.sin((3.2 - st.encounterTimer) * 4.0) * 0.5 + 0.5 : 0;

      const force = this._steerForces.get(actor.id);
      // Gentle meandering wander (suppressed during anti-stuck escape maneuver)
      _vRight.crossVectors(st.unitDir, st.forwardDir).normalize();
      if (st.escapeTimer > 0) {
        st.escapeTimer = Math.max(0, st.escapeTimer - dt);
        _vDesiredFwd.copy(st.escapeDir).addScaledVector(st.unitDir, -st.escapeDir.dot(st.unitDir));
        if (_vDesiredFwd.lengthSq() > 1e-6) {
          force.addScaledVector(_vDesiredFwd.normalize(), 9.5);
        }
      } else {
        const wander = Math.sin(elapsed * 0.55 + idx * 2.1) * 0.45;
        force.addScaledVector(_vRight, wander);
      }

      // Micro-interaction choreography steering (applied before biome/obstacle guards)
      let intSpeedMul = 1.0;
      const partnerSt = st.interactionPartnerId ? this.states.get(st.interactionPartnerId) : null;
      if (st.interactionTimer > 0 && st.interactionDuration > 0 && partnerSt && !partnerSt.birthLocked) {
        const progress = 1.0 - st.interactionTimer / Math.max(0.01, st.interactionDuration);
        const strength = Math.sin(THREE.MathUtils.clamp(progress, 0, 1) * Math.PI);
        actor.interactionType = st.interactionType;
        actor.interactionProgress = progress;
        actor.interactionStrength = strength;

        _vIntToPartner.copy(partnerSt.unitDir).sub(st.unitDir);
        _vIntToPartner.addScaledVector(st.unitDir, -_vIntToPartner.dot(st.unitDir));
        const hasPartnerDir = _vIntToPartner.lengthSq() > 1e-6;
        if (hasPartnerDir) _vIntToPartner.normalize();

        if (st.interactionType === "greeting" || st.interactionType === "roar_challenge") {
          if (hasPartnerDir) force.addScaledVector(_vIntToPartner, 3.0 * strength);
          intSpeedMul = 0.22;
        } else if (st.interactionType === "caution") {
          if (hasPartnerDir) force.addScaledVector(_vIntToPartner, -3.6 * strength);
          intSpeedMul = 1.18;
        } else if (st.interactionType === "social_follow") {
          _vIntTangent.copy(partnerSt.forwardDir).addScaledVector(st.unitDir, -partnerSt.forwardDir.dot(st.unitDir));
          if (_vIntTangent.lengthSq() > 1e-6) {
            force.addScaledVector(_vIntTangent.normalize(), 2.6 * strength);
          }
          intSpeedMul = 0.88;
        } else if (st.interactionType === "sky_spiral" || st.interactionType === "ocean_circle") {
          if (hasPartnerDir) {
            _vIntTangent.crossVectors(st.unitDir, _vIntToPartner).normalize();
            force.addScaledVector(_vIntTangent, st.interactionOrbitSign * 3.2 * strength);
          }
          intSpeedMul = 0.92;
        }
      } else {
        actor.interactionType = null;
        actor.interactionProgress = 0;
        actor.interactionStrength = 0;
      }

      // Biome constraint forces
      const h = sampleTerrainHeight(st.unitDir);
      sampleTerrainGradient(st.unitDir, 0.025, _vGrad);
      const obstacles = actor.data.realm === "land" ? this.planet?.solidObstacles || [] : [];
      const dinoR = 1.15 * (actor.scaleFactor || 1.0);
      if (actor.data.realm === "land") {
        _vLookAhead.copy(st.unitDir).addScaledVector(st.forwardDir, 0.16).normalize();
        const hAhead = sampleTerrainHeight(_vLookAhead);
        if (actor.data.species === "spinosaurus") {
          // Upper coastal hills: stay near h = 0.20 (0.12 .. 0.30) and cruise along the coastal contour,
          // relaxing inland pull during escape so it can cross small coastal hill rings.
          const err = 0.20 - h;
          const bandGain = st.escapeTimer > 0 ? 2.5 : 9.0;
          force.addScaledVector(_vGrad, err * bandGain);
          if (h < 0.14 || hAhead < 0.13) {
            force.addScaledVector(_vGrad, 8.5);
          }
          if ((st.escapeTimer <= 0 && (h > 0.27 || hAhead > 0.28)) || h > 0.52) {
            force.addScaledVector(_vGrad, -8.5);
          }
          if (st.escapeTimer <= 0) {
            _vSlideDir.crossVectors(st.unitDir, _vGrad);
            if (_vSlideDir.lengthSq() > 1e-6) {
              _vSlideDir.normalize();
              const slideDot = _vSlideDir.dot(st.forwardDir);
              if (slideDot < -0.08 || (Math.abs(slideDot) <= 0.08 && (idx & 1) === 1)) {
                _vSlideDir.negate();
              }
              force.addScaledVector(_vSlideDir, 2.6);
            }
          }
        } else {
          // Keep terrestrial creatures comfortably inland away from coastlines
          if (h < 0.22 || hAhead < 0.20) {
            force.addScaledVector(_vGrad, 12.0);
          }
        }
        // Keep all land dinosaurs outside Island C's greenish crater lake
        const craterU = sampleCraterNormalizedDist(st.unitDir);
        const craterUAhead = sampleCraterNormalizedDist(_vLookAhead);
        if (craterU < 1.32 || craterUAhead < 1.24) {
          _vAway.copy(st.unitDir).sub(CRATER_CENTER);
          _vAway.addScaledVector(st.unitDir, -_vAway.dot(st.unitDir));
          if (_vAway.lengthSq() > 1e-6) {
            force.addScaledVector(_vAway.normalize(), 16.0);
          }
        }
        // Soft repulsion + tangential slide & forward lookahead from solid terrestrial obstacles
        const obsWeight = st.escapeTimer > 0 ? 0.35 : 1.0;
        const invR = 1 / Math.max(1, st.radius);
        const lookAng = 2.4 * invR;
        _vProbeDir.copy(st.unitDir).addScaledVector(st.forwardDir, lookAng).normalize();
        for (let oi = 0; oi < obstacles.length; oi++) {
          const obs = obstacles[oi];
          const minClearance = obs.radius + dinoR;
          const threshChord = (minClearance + 2.4) * invR;
          const distSq = st.unitDir.distanceToSquared(obs.dir);
          const probeDistSq = _vProbeDir.distanceToSquared(obs.dir);
          const probeThreshChord = (minClearance + 1.35) * invR;
          if (distSq < threshChord * threshChord || probeDistSq < probeThreshChord * probeThreshChord) {
            const worldDist = Math.sqrt(distSq) * st.radius;
            const probeWorldDist = Math.sqrt(probeDistSq) * st.radius;
            _vAway.copy(st.unitDir).sub(obs.dir);
            _vAway.addScaledVector(st.unitDir, -_vAway.dot(st.unitDir));
            if (_vAway.lengthSq() < 1e-6) {
              _vAway.copy(_vRight);
            }
            if (_vAway.lengthSq() > 1e-6) {
              _vAway.normalize();
              _vObsTang.crossVectors(st.unitDir, _vAway);
              if (_vObsTang.lengthSq() > 1e-6) {
                _vObsTang.normalize();
                const tangDot = _vObsTang.dot(st.forwardDir);
                if (tangDot < -0.08 || (Math.abs(tangDot) <= 0.08 && (idx & 1) === 1)) {
                  _vObsTang.negate();
                }
              } else {
                _vObsTang.copy(_vRight);
              }
              if (worldDist < minClearance + 2.4) {
                const prox = minClearance + 2.4 - worldDist;
                force.addScaledVector(_vAway, prox * 3.8 * obsWeight);
                force.addScaledVector(_vObsTang, prox * 3.4 * obsWeight);
              }
              if (probeWorldDist < minClearance + 1.35) {
                const aheadProx = minClearance + 1.35 - probeWorldDist;
                force.addScaledVector(_vObsTang, aheadProx * 3.0 * obsWeight);
              }
            }
          }
        }
      } else if (actor.data.realm === "ocean") {
        _vLookAhead.copy(st.unitDir).addScaledVector(st.forwardDir, 0.10).normalize();
        const hAhead = sampleTerrainHeight(_vLookAhead);
        if (h > -0.14 || hAhead > -0.12) {
          force.addScaledVector(_vGrad, -10.5);
        }
      }

      st.prevFwd.copy(st.forwardDir);

      // Project steering onto tangent plane and rotate forwardDir smoothly
      force.addScaledVector(st.unitDir, -force.dot(st.unitDir));
      const moveFactor = 1.0 - restSmooth;
      const speedMul = (st.interactionTimer > 0 ? intSpeedMul : st.encounterTimer > 0 ? 0.25 : 1.0) * moveFactor;
      const turnRate = 1.0 - restSmooth * 0.92;
      _vDesiredFwd.copy(st.forwardDir).addScaledVector(force, dt * 1.4 * turnRate);
      _vDesiredFwd.addScaledVector(st.unitDir, -_vDesiredFwd.dot(st.unitDir));
      if (_vDesiredFwd.lengthSq() > 1e-6) {
        const fwdAlpha = dt > 0 ? 1 - Math.exp(-4.6 * turnRate * dt) : 1;
        st.forwardDir.lerp(_vDesiredFwd.normalize(), fwdAlpha).normalize();
      }

      const angStep = (st.speed * speedMul * dt) / st.radius;
      _vNextUnit.copy(st.unitDir).addScaledVector(st.forwardDir, angStep).normalize();

      // Hard safety guard so land/ocean creatures never accidentally cross forbidden thresholds
      const nextH = sampleTerrainHeight(_vNextUnit);
      const minLandH = this._minLandHeight(actor.data);
      const spinoMaxH = st.escapeTimer > 0 ? 0.55 : 0.30;
      const curCrater = actor.data.realm === "land" ? sampleCraterNormalizedDist(st.unitDir) : 3.0;
      const landCraterBlocked = actor.data.realm === "land" && sampleCraterNormalizedDist(_vNextUnit) < 1.12;
      const spinoTooHigh = actor.data.realm === "land" && actor.data.species === "spinosaurus" && nextH > spinoMaxH;
      const safeToAdvance =
        actor.data.realm === "sky" ||
        (actor.data.realm === "land" && this._isLandDirSafe(actor.data, _vNextUnit, minLandH, h, curCrater, spinoMaxH)) ||
        (actor.data.realm === "ocean" && nextH < -0.06);

      if (safeToAdvance) {
        st.unitDir.copy(_vNextUnit);
      } else {
        // Cause-aware recovery: turn back along the relevant safe direction and slide tangentially
        if (landCraterBlocked) {
          _vTurnDir.copy(st.unitDir).sub(CRATER_CENTER);
        } else if (spinoTooHigh) {
          _vTurnDir.copy(_vGrad).negate();
        } else {
          _vTurnDir.copy(_vGrad);
          if (actor.data.realm === "ocean") _vTurnDir.negate();
        }
        _vTurnDir.addScaledVector(st.unitDir, -_vTurnDir.dot(st.unitDir));
        const safeAlpha = dt > 0 ? 1 - Math.exp(-7.5 * dt) : 0.55;
        if (_vTurnDir.lengthSq() > 1e-6) {
          _vTurnDir.normalize();
          st.forwardDir.lerp(_vTurnDir, safeAlpha).addScaledVector(st.unitDir, -st.forwardDir.dot(st.unitDir)).normalize();
          if (st.escapeTimer > 0) {
            st.escapeDir.copy(_vTurnDir);
          }
        } else {
          _vRight.crossVectors(st.unitDir, st.forwardDir).normalize();
          st.forwardDir.lerp(_vRight, safeAlpha).addScaledVector(st.unitDir, -st.forwardDir.dot(st.unitDir)).normalize();
        }
        if (actor.data.realm === "land" && _vTurnDir.lengthSq() > 1e-6) {
          _vSlideDir.crossVectors(st.unitDir, _vTurnDir);
          if (_vSlideDir.lengthSq() > 1e-6) {
            _vSlideDir.normalize();
            const slideDot = _vSlideDir.dot(st.forwardDir);
            if (slideDot < -0.08 || (Math.abs(slideDot) <= 0.08 && (idx & 1) === 1)) {
              _vSlideDir.negate();
            }
            _vCand.copy(st.unitDir).addScaledVector(_vSlideDir, angStep * 0.65).normalize();
            if (this._isLandDirSafe(actor.data, _vCand, minLandH, h, curCrater, spinoMaxH)) {
              st.unitDir.copy(_vCand);
            }
          }
        }
      }

      // Hard non-penetration guard against solid land obstacles (trees, rocks, palms, driftwood)
      if (actor.data.realm === "land" && obstacles.length > 0) {
        const invR = 1 / Math.max(1, st.radius);
        for (let oi = 0; oi < obstacles.length; oi++) {
          const obs = obstacles[oi];
          const minClearance = obs.radius + dinoR;
          const threshChord = minClearance * invR;
          const distSq = st.unitDir.distanceToSquared(obs.dir);
          if (distSq < threshChord * threshChord) {
            const worldDist = Math.sqrt(distSq) * st.radius;
            _vAway.copy(st.unitDir).sub(obs.dir);
            _vAway.addScaledVector(st.unitDir, -_vAway.dot(st.unitDir));
            if (_vAway.lengthSq() < 1e-6) _vAway.copy(randomTangent(st.unitDir, idx + 3));
            _vAway.normalize();
            const pushAng = (minClearance - worldDist + 0.05) / Math.max(1, st.radius);
            _vPushed.copy(st.unitDir).addScaledVector(_vAway, pushAng).normalize();
            if (
              this._isLandDirSafe(
                actor.data,
                _vPushed,
                minLandH,
                sampleTerrainHeight(st.unitDir),
                sampleCraterNormalizedDist(st.unitDir),
                spinoMaxH
              )
            ) {
              st.unitDir.copy(_vPushed);
            }
            // Deflect forwardDir tangentially around the obstacle
            _vObsTang.crossVectors(st.unitDir, _vAway);
            if (_vObsTang.lengthSq() > 1e-6) {
              _vObsTang.normalize();
              if (_vObsTang.dot(st.forwardDir) < 0) _vObsTang.negate();
            } else {
              _vObsTang.copy(_vAway);
            }
            _vDeflect.copy(st.forwardDir).addScaledVector(_vObsTang, 0.95).addScaledVector(_vAway, 0.45);
            _vDeflect.addScaledVector(st.unitDir, -_vDeflect.dot(st.unitDir));
            if (_vDeflect.lengthSq() > 1e-6) {
              const defAlpha = dt > 0 ? 1 - Math.exp(-10.0 * dt) : 1;
              st.forwardDir.lerp(_vDeflect.normalize(), defAlpha).normalize();
            }
          }
        }
      }

      // Anti-stuck + ping-pong recovery: detect both stalling and pocket oscillation, then steer via 360° multi-step probe
      if (actor.data.realm === "land" && dt > 0 && moveFactor > 0.65 && st.encounterTimer <= 0 && st.interactionTimer <= 0) {
        const progressed = st.unitDir.distanceTo(st.stuckAnchorDir) * st.radius;
        if (progressed >= 0.55) {
          st.stuckAnchorDir.copy(st.unitDir);
          st.stuckTimer = 0;
        } else {
          st.stuckTimer += dt;
        }
        const roamDist = st.unitDir.distanceTo(st.roamAnchorDir) * st.radius;
        if (roamDist >= 1.85) {
          st.roamAnchorDir.copy(st.unitDir);
          st.roamTimer = 0;
        } else {
          st.roamTimer += dt;
        }

        if (st.stuckTimer >= 1.2 || st.roamTimer >= 3.8) {
          this._chooseEscapeDirection(actor, st, obstacles, list, dinoR, minLandH, idx, st.escapeDir);
          st.escapeTimer = 2.6;
          st.stuckTimer = 0;
          st.roamTimer = 0;
          st.stuckAnchorDir.copy(st.unitDir);
          st.roamAnchorDir.copy(st.unitDir);

          // Rotate forwardDir decisively toward escapeDir without 180° cancellation
          const escDot = st.forwardDir.dot(st.escapeDir);
          if (escDot < -0.5) {
            _vRight.crossVectors(st.unitDir, st.forwardDir).normalize();
            const turnSign = _vRight.dot(st.escapeDir) >= 0 ? 1 : -1;
            st.forwardDir
              .multiplyScalar(-0.32)
              .addScaledVector(_vRight, turnSign * 0.95)
              .addScaledVector(st.escapeDir, 0.45);
          } else {
            st.forwardDir.lerp(st.escapeDir, 0.72);
          }
          st.forwardDir.addScaledVector(st.unitDir, -st.forwardDir.dot(st.unitDir));
          if (st.forwardDir.lengthSq() > 1e-6) {
            st.forwardDir.normalize();
          } else {
            st.forwardDir.copy(st.escapeDir);
          }
        }
      } else {
        st.stuckAnchorDir.copy(st.unitDir);
        st.stuckTimer = 0;
        st.roamAnchorDir.copy(st.unitDir);
        st.roamTimer = 0;
      }

      // Smooth signed turn banking
      _vRight.crossVectors(st.unitDir, st.prevFwd);
      const rawTurn = THREE.MathUtils.clamp(_vRight.dot(st.forwardDir) / Math.max(1e-4, dt), -2.5, 2.5);
      const bankRateAlpha = dt > 0 ? 1 - Math.exp(-6.0 * dt) : 1;
      st.smoothedTurnRate += (rawTurn - st.smoothedTurnRate) * bankRateAlpha;
      const bankScale = actor.data.realm === "sky" ? 0.12 : actor.data.realm === "ocean" ? 0.055 : 0.022;
      const bankMax = actor.data.realm === "sky" ? 0.18 : actor.data.realm === "ocean" ? 0.08 : 0.03;
      actor.turnBank = THREE.MathUtils.clamp(-st.smoothedTurnRate * bankScale * moveFactor, -bankMax, bankMax);

      const targetR = this._targetRadius(actor.data, st.unitDir, st.forwardDir, actor.scaleFactor);
      if (actor.data.realm === "land") {
        if (st.radius < targetR) {
          st.radius = targetR;
        } else {
          const rAlpha = dt > 0 ? 1 - Math.exp(-8.5 * dt) : 1;
          st.radius = Math.max(targetR, THREE.MathUtils.lerp(st.radius, targetR, rAlpha));
        }
      } else {
        const rAlpha = dt > 0 ? 1 - Math.exp(-5.5 * dt) : 1;
        st.radius = THREE.MathUtils.lerp(st.radius, targetR, rAlpha);
      }
      this._applyTransform(actor, st, dt, _vGrad);

      const fade = focusFadeForId ? focusFadeForId(actor.id) : 1.0;
      actor.restBlend = st.restBlend;
      actor.updateAnimation(dt, elapsed, fade, highlightedStarId);
    }

    // 3. Update active golden encounter bridges, micro-interactions, and starlight sparks
    for (let i = this.activeBridges.length - 1; i >= 0; i--) {
      this.activeBridges[i].ttl -= dt;
      if (this.activeBridges[i].ttl <= 0) {
        this.activeBridges.splice(i, 1);
      }
    }
    this._updateBridgeGeometry(highlightedStarId, showCrossCreatureBridges);

    for (let i = this.activeInteractions.length - 1; i >= 0; i--) {
      const entry = this.activeInteractions[i];
      entry.timer -= dt;
      const sa = this.states.get(entry.idA);
      const sb = this.states.get(entry.idB);
      if (entry.timer <= 0 || !sa || !sb || sa.birthLocked || sb.birthLocked) {
        this.activeInteractions.splice(i, 1);
      }
    }
    this._updateInteractionSparks(elapsed);
  }

  _updateInteractionSparks(elapsed = 0) {
    let vertCount = 0;
    const motesPerPair = 8;
    for (let i = 0; i < this.activeInteractions.length; i++) {
      if (vertCount + motesPerPair > this.maxInteractionSparks) break;
      const entry = this.activeInteractions[i];
      const actA = this.actors.get(entry.idA);
      const actB = this.actors.get(entry.idB);
      if (!actA || !actB) continue;

      const progress = 1.0 - entry.timer / Math.max(0.01, entry.duration);
      const fade = Math.sin(THREE.MathUtils.clamp(progress, 0, 1) * Math.PI);
      if (fade <= 0.01) continue;

      _vIntPosA.copy(actA.group.position);
      _vIntPosB.copy(actB.group.position);
      _vIntMid.addVectors(_vIntPosA, _vIntPosB).multiplyScalar(0.5);
      const arcR = Math.max(_vIntPosA.length(), _vIntPosB.length()) + 1.35;
      if (_vIntMid.lengthSq() > 1e-4) _vIntMid.normalize().multiplyScalar(arcR);

      _cSparkColor.set(entry.colorHex || "#fde68a").multiplyScalar(0.65 + 0.35 * fade);

      for (let m = 0; m < motesPerPair; m++) {
        const u = ((m / motesPerPair) + elapsed * 0.42 + i * 0.17) % 1.0;
        const inv = 1.0 - u;
        _vIntSpark.set(
          inv * inv * _vIntPosA.x + 2 * inv * u * _vIntMid.x + u * u * _vIntPosB.x,
          inv * inv * _vIntPosA.y + 2 * inv * u * _vIntMid.y + u * u * _vIntPosB.y,
          inv * inv * _vIntPosA.z + 2 * inv * u * _vIntMid.z + u * u * _vIntPosB.z
        );
        const flutter = Math.sin(elapsed * 4.5 + m * 1.9) * 0.14 * fade;
        const pIdx = vertCount * 3;
        this.sparkPos[pIdx] = _vIntSpark.x;
        this.sparkPos[pIdx + 1] = _vIntSpark.y + flutter;
        this.sparkPos[pIdx + 2] = _vIntSpark.z;
        this.sparkCol[pIdx] = _cSparkColor.r;
        this.sparkCol[pIdx + 1] = _cSparkColor.g;
        this.sparkCol[pIdx + 2] = _cSparkColor.b;
        vertCount++;
      }
    }

    this.sparkGeo.setDrawRange(0, vertCount);
    this.sparkGeo.attributes.position.needsUpdate = true;
    this.sparkGeo.attributes.color.needsUpdate = true;
    this.interactionSparkPoints.visible = vertCount > 0;
  }

  _updateBridgeGeometry(highlightedStarId = null, showCrossCreatureBridges = true) {
    let ptr = 0;

    const bridgesToRender = [...this.activeBridges];
    if (highlightedStarId && showCrossCreatureBridges) {
      for (const br of this.bridgesMeta) {
        if (br.source_star === highlightedStarId || br.target_star === highlightedStarId) {
          bridgesToRender.push({
            sourceCreatureId: br.source_creature,
            targetCreatureId: br.target_creature,
            sourceStar: br.source_star,
            targetStar: br.target_star,
          });
        }
      }
    }

    const count = Math.min(this.maxBridgeLines, bridgesToRender.length);

    for (let i = 0; i < count; i++) {
      const b = bridgesToRender[i];
      const actA = this.actors.get(b.sourceCreatureId);
      const actB = this.actors.get(b.targetCreatureId);
      if (!actA || !actB) continue;
      if (!actA.constellation.getStarWorldPosition(b.sourceStar, _vBridgePA)) _vBridgePA.copy(actA.group.position);
      if (!actB.constellation.getStarWorldPosition(b.targetStar, _vBridgePB)) _vBridgePB.copy(actB.group.position);

      _vBridgeMid.addVectors(_vBridgePA, _vBridgePB).multiplyScalar(0.5);
      const radialLen = Math.max(_vBridgePA.length(), _vBridgePB.length()) + 1.8;
      if (_vBridgeMid.lengthSq() > 1e-4) _vBridgeMid.normalize().multiplyScalar(radialLen);

      _vBridgePrev.copy(_vBridgePA);
      for (let s = 1; s <= this.bridgeSegs; s++) {
        const u = s / this.bridgeSegs;
        const inv = 1 - u;
        _vBridgeCurr.set(
          inv * inv * _vBridgePA.x + 2 * inv * u * _vBridgeMid.x + u * u * _vBridgePB.x,
          inv * inv * _vBridgePA.y + 2 * inv * u * _vBridgeMid.y + u * u * _vBridgePB.y,
          inv * inv * _vBridgePA.z + 2 * inv * u * _vBridgeMid.z + u * u * _vBridgePB.z
        );
        this.bridgePos[ptr++] = _vBridgePrev.x;
        this.bridgePos[ptr++] = _vBridgePrev.y;
        this.bridgePos[ptr++] = _vBridgePrev.z;
        this.bridgePos[ptr++] = _vBridgeCurr.x;
        this.bridgePos[ptr++] = _vBridgeCurr.y;
        this.bridgePos[ptr++] = _vBridgeCurr.z;
        _vBridgePrev.copy(_vBridgeCurr);
      }
    }
    this.bridgeGeo.setDrawRange(0, ptr / 3);
    this.bridgeGeo.attributes.position.needsUpdate = true;
    this.bridgeMesh.visible = ptr > 0;
  }

  dispose() {
    if (this._unsubGlb) {
      this._unsubGlb();
      this._unsubGlb = null;
    }
    for (const actor of this.actors.values()) actor.dispose();
    this.actors.clear();
    this.states.clear();
    this.bridgeGeo.dispose();
    this.bridgeMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    if (this._sparkTex) this._sparkTex.dispose();
  }
}
