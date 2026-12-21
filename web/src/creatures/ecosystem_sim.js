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
    this.bridgesMeta = [];
    this.affinitiesMap = new Map(); // "a|b" -> count
    this.activeBridges = []; // { sourceCreatureId, targetCreatureId, sourceStar, targetStar, ttl }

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
    const fwd = forwardDir
      ? forwardDir.clone().addScaledVector(unitDir, -forwardDir.dot(unitDir))
      : randomTangent(unitDir, 1);
    if (fwd.lengthSq() < 1e-6) fwd.copy(randomTangent(unitDir, 1));
    else fwd.normalize();
    const right = new THREE.Vector3().crossVectors(unitDir, fwd).normalize();

    const halfLenAng = (1.8 * scaleFactor) / PLANET_RADIUS;
    const halfWidAng = (0.75 * scaleFactor) / PLANET_RADIUS;
    const rFront = PLANET_RADIUS + sampleTerrainHeight(unitDir.clone().addScaledVector(fwd, halfLenAng).normalize()) * TERRAIN_AMP;
    const rBack = PLANET_RADIUS + sampleTerrainHeight(unitDir.clone().addScaledVector(fwd, -halfLenAng).normalize()) * TERRAIN_AMP;
    const rLeft = PLANET_RADIUS + sampleTerrainHeight(unitDir.clone().addScaledVector(right, halfWidAng).normalize()) * TERRAIN_AMP;
    const rRight = PLANET_RADIUS + sampleTerrainHeight(unitDir.clone().addScaledVector(right, -halfWidAng).normalize()) * TERRAIN_AMP;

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
    for (const [id, actor] of this.actors.entries()) {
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
      };
      this.states.set(cData.id, st);
      this._applyTransform(actor, st);
    });
  }

  _applyTransform(actor, st) {
    const up = st.unitDir;
    const fwd = st.forwardDir.clone().addScaledVector(up, -st.forwardDir.dot(up));
    if (fwd.lengthSq() < 1e-6) {
      fwd.copy(randomTangent(up, 1));
    } else {
      fwd.normalize();
    }
    st.forwardDir.copy(fwd);

    let alignedUp = up;
    if (actor.data.realm === "land") {
      const grad = sampleTerrainGradient(up);
      const surfUp = up.clone().addScaledVector(grad, -(TERRAIN_AMP / PLANET_RADIUS)).normalize();
      const angle = Math.acos(THREE.MathUtils.clamp(up.dot(surfUp), -1, 1));
      const maxTilt = 0.42;
      if (angle > maxTilt && angle > 1e-4) {
        alignedUp = up.clone().lerp(surfUp, maxTilt / angle).normalize();
      } else {
        alignedUp = surfUp;
      }
    }

    const alignedFwd = fwd.clone().addScaledVector(alignedUp, -fwd.dot(alignedUp));
    if (alignedFwd.lengthSq() < 1e-6) {
      alignedFwd.copy(randomTangent(alignedUp, 1));
    } else {
      alignedFwd.normalize();
    }
    const right = new THREE.Vector3().crossVectors(alignedUp, alignedFwd).normalize();
    const rotMat = new THREE.Matrix4().makeBasis(right, alignedUp, alignedFwd);
    actor.group.position.copy(up).multiplyScalar(st.radius);
    actor.group.quaternion.setFromRotationMatrix(rotMat);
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

  getOceanSwimmers() {
    const swimmers = [];
    for (const actor of this.actors.values()) {
      if (actor.data.realm !== "ocean") continue;
      const st = this.states.get(actor.id);
      if (!st) continue;
      const intensity = THREE.MathUtils.clamp(
        (1.0 - (st.restBlend || 0)) * (st.encounterTimer > 0 ? 0.35 : 1.0),
        0,
        1
      );
      swimmers.push({
        dir: st.unitDir,
        forward: st.forwardDir,
        intensity,
        scale: ((actor.profile?.length || 4.0) * 0.25) * (actor.scaleFactor || 1.0),
      });
    }
    return swimmers;
  }

  step(dt, elapsed, focusFadeForId = null, highlightedStarId = null) {
    const list = this.getActors();
    const steerForces = new Map();
    for (const a of list) steerForces.set(a.id, new THREE.Vector3());

    // 1. Pairwise soft separation, affinity attraction & peaceful encounters
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const sa = this.states.get(a.id);
      const posA = sa.unitDir.clone().multiplyScalar(sa.radius);

      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const sb = this.states.get(b.id);
        const posB = sb.unitDir.clone().multiplyScalar(sb.radius);

        const diff = new THREE.Vector3().subVectors(posA, posB);
        const dist = diff.length();

        // Minimum personal space separation + gentle tangential non-clipping push
        const minPairDist =
          a.data.realm === b.data.realm
            ? Math.max(3.1, 2.0 * ((a.scaleFactor || 1.0) + (b.scaleFactor || 1.0)))
            : 3.1;
        const softPairDist = minPairDist + 2.2;
        if (dist < softPairDist && dist > 1e-4) {
          const pushDir = diff.clone().normalize();
          const push = pushDir.clone().multiplyScalar((softPairDist - dist) * 3.2);
          steerForces.get(a.id).add(push);
          steerForces.get(b.id).sub(push);
          if (dist < minPairDist && a.data.realm === b.data.realm) {
            const corrA = ((minPairDist - dist) * 0.52) / Math.max(1, sa.radius);
            const corrB = ((minPairDist - dist) * 0.52) / Math.max(1, sb.radius);
            const tA = pushDir.clone().addScaledVector(sa.unitDir, -pushDir.dot(sa.unitDir));
            const tB = pushDir.clone().negate().addScaledVector(sb.unitDir, pushDir.dot(sb.unitDir));
            if (tA.lengthSq() > 1e-6) {
              const candA = sa.unitDir.clone().addScaledVector(tA.normalize(), corrA).normalize();
              const minLandA = this._minLandHeight(a.data);
              if (a.data.realm !== "land" || (sampleTerrainHeight(candA) > minLandA && sampleCraterNormalizedDist(candA) >= 1.12)) {
                sa.unitDir.copy(candA);
              }
            }
            if (tB.lengthSq() > 1e-6) {
              const candB = sb.unitDir.clone().addScaledVector(tB.normalize(), corrB).normalize();
              const minLandB = this._minLandHeight(b.data);
              if (b.data.realm !== "land" || (sampleTerrainHeight(candB) > minLandB && sampleCraterNormalizedDist(candB) >= 1.12)) {
                sb.unitDir.copy(candB);
              }
            }
          }
        }

        // Gentle affinity pull toward connected clusters
        const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        const aff = this.affinitiesMap.get(pairKey) || 0;
        if (aff > 0 && dist > 9.0 && dist < 24.0) {
          const pull = diff.clone().normalize().multiplyScalar(-0.18 * Math.min(3, aff));
          steerForces.get(a.id).add(pull);
          steerForces.get(b.id).sub(pull);
        }

        // Peaceful encounter trigger
        if (dist < 6.4 && sa.cooldown <= 0 && sb.cooldown <= 0) {
          sa.encounterTimer = 3.2;
          sb.encounterTimer = 3.2;
          sa.cooldown = 10.0;
          sb.cooldown = 10.0;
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
      if (st.cooldown > 0) st.cooldown = Math.max(0, st.cooldown - dt);
      if (st.encounterTimer > 0) st.encounterTimer = Math.max(0, st.encounterTimer - dt);

      if (actor.data.realm === "land" || actor.data.realm === "ocean") {
        st.phaseTimer -= dt;
        if (st.phaseTimer <= 0) {
          st.isResting = !st.isResting;
          st.phaseCycle += 1;
          const r = _phaseHash(idx + 1, st.phaseCycle);
          st.phaseTimer = st.isResting ? 4.5 + r * 4.0 : 7.5 + r * 8.0;
        }
        const targetRest = st.isResting ? 1.0 : 0.0;
        const ramp = Math.min(1, dt * 2.2);
        st.restBlend += (targetRest - st.restBlend) * ramp;
        if (st.restBlend > 0.995) st.restBlend = 1.0;
        else if (st.restBlend < 0.005) st.restBlend = 0.0;
      } else {
        st.isResting = false;
        st.restBlend = 0;
      }

      actor.nodAmount = st.encounterTimer > 0 ? Math.sin((3.2 - st.encounterTimer) * 4.0) * 0.5 + 0.5 : 0;

      const force = steerForces.get(actor.id);
      // Gentle meandering wander
      const right = new THREE.Vector3().crossVectors(st.unitDir, st.forwardDir).normalize();
      const wander = Math.sin(elapsed * 0.55 + idx * 2.1) * 0.45;
      force.addScaledVector(right, wander);

      // Biome constraint forces
      const h = sampleTerrainHeight(st.unitDir);
      const grad = sampleTerrainGradient(st.unitDir);
      const obstacles = actor.data.realm === "land" ? this.planet?.solidObstacles || [] : [];
      const dinoR = 1.15 * (actor.scaleFactor || 1.0);
      if (actor.data.realm === "land") {
        const lookAhead = st.unitDir.clone().addScaledVector(st.forwardDir, 0.16).normalize();
        const hAhead = sampleTerrainHeight(lookAhead);
        if (actor.data.species === "spinosaurus") {
          // Upper coastal hills: stay near h = 0.19 (0.12 .. 0.28), clear of beaches & shoreline
          const err = 0.19 - h;
          force.addScaledVector(grad, err * 14.0);
          if (h < 0.14 || hAhead < 0.13) {
            force.addScaledVector(grad, 11.0);
          }
        } else {
          // Keep terrestrial creatures comfortably inland away from coastlines
          if (h < 0.22 || hAhead < 0.20) {
            force.addScaledVector(grad, 12.0);
          }
        }
        // Keep all land dinosaurs outside Island C's greenish crater lake
        const craterU = sampleCraterNormalizedDist(st.unitDir);
        const craterUAhead = sampleCraterNormalizedDist(lookAhead);
        if (craterU < 1.32 || craterUAhead < 1.24) {
          const awayCrater = st.unitDir.clone().sub(CRATER_CENTER);
          awayCrater.addScaledVector(st.unitDir, -awayCrater.dot(st.unitDir));
          if (awayCrater.lengthSq() > 1e-6) {
            force.addScaledVector(awayCrater.normalize(), 16.0);
          }
        }
        // Soft repulsion from solid terrestrial/coastal props (trees, palms, rocks, driftwood)
        for (const obs of obstacles) {
          const minClearance = obs.radius + dinoR;
          const worldDist = st.unitDir.distanceTo(obs.dir) * st.radius;
          if (worldDist < minClearance + 2.2) {
            const away = st.unitDir.clone().sub(obs.dir);
            away.addScaledVector(st.unitDir, -away.dot(st.unitDir));
            if (away.lengthSq() > 1e-6) {
              force.addScaledVector(away.normalize(), (minClearance + 2.2 - worldDist) * 4.5);
            }
          }
        }
      } else if (actor.data.realm === "ocean") {
        const lookAhead = st.unitDir.clone().addScaledVector(st.forwardDir, 0.10).normalize();
        const hAhead = sampleTerrainHeight(lookAhead);
        if (h > -0.14 || hAhead > -0.12) {
          force.addScaledVector(grad, -10.5);
        }
      }

      // Project steering onto tangent plane and rotate forwardDir smoothly
      force.addScaledVector(st.unitDir, -force.dot(st.unitDir));
      const moveFactor = 1.0 - st.restBlend;
      const speedMul = (st.encounterTimer > 0 ? 0.25 : 1.0) * moveFactor;
      const turnRate = 1.0 - st.restBlend * 0.92;
      const desiredFwd = st.forwardDir.clone().addScaledVector(force, dt * 1.4 * turnRate);
      desiredFwd.addScaledVector(st.unitDir, -desiredFwd.dot(st.unitDir));
      if (desiredFwd.lengthSq() > 1e-6) {
        st.forwardDir.lerp(desiredFwd.normalize(), Math.min(1, dt * 4.2 * turnRate)).normalize();
      }

      const angStep = (st.speed * speedMul * dt) / st.radius;
      const nextUnit = st.unitDir.clone().addScaledVector(st.forwardDir, angStep).normalize();

      // Hard safety guard so land/ocean creatures never accidentally cross forbidden thresholds
      const nextH = sampleTerrainHeight(nextUnit);
      const minLandH = this._minLandHeight(actor.data);
      const safeToAdvance =
        actor.data.realm === "sky" ||
        (actor.data.realm === "land" &&
          nextH > minLandH &&
          sampleCraterNormalizedDist(nextUnit) >= 1.12 &&
          (actor.data.species !== "spinosaurus" || nextH <= 0.28)) ||
        (actor.data.realm === "ocean" && nextH < -0.06);

      if (safeToAdvance) {
        st.unitDir.copy(nextUnit);
      } else {
        // Turn gently back along biome gradient instead of crossing shoreline
        const turnDir = actor.data.realm === "ocean" ? grad.clone().negate() : grad.clone();
        turnDir.addScaledVector(st.unitDir, -turnDir.dot(st.unitDir));
        if (turnDir.lengthSq() > 1e-6) {
          st.forwardDir.lerp(turnDir.normalize(), 0.55).normalize();
        } else {
          st.forwardDir.negate();
        }
      }

      // Hard non-penetration guard against solid land obstacles (trees, rocks, palms, driftwood)
      if (actor.data.realm === "land" && obstacles.length > 0) {
        for (const obs of obstacles) {
          const minClearance = obs.radius + dinoR;
          const worldDist = st.unitDir.distanceTo(obs.dir) * st.radius;
          if (worldDist < minClearance) {
            const away = st.unitDir.clone().sub(obs.dir);
            away.addScaledVector(st.unitDir, -away.dot(st.unitDir));
            if (away.lengthSq() < 1e-6) away.copy(randomTangent(st.unitDir, idx + 3));
            away.normalize();
            const pushAng = (minClearance - worldDist + 0.05) / Math.max(1, st.radius);
            const pushed = st.unitDir.clone().addScaledVector(away, pushAng).normalize();
            if (sampleTerrainHeight(pushed) > minLandH && sampleCraterNormalizedDist(pushed) >= 1.12) {
              st.unitDir.copy(pushed);
            }
            // Deflect forwardDir tangentially around the obstacle
            const tangentDeflect = st.forwardDir.clone().addScaledVector(away, 0.85);
            tangentDeflect.addScaledVector(st.unitDir, -tangentDeflect.dot(st.unitDir));
            if (tangentDeflect.lengthSq() > 1e-6) {
              st.forwardDir.copy(tangentDeflect.normalize());
            }
          }
        }
      }

      const targetR = this._targetRadius(actor.data, st.unitDir, st.forwardDir, actor.scaleFactor);
      if (actor.data.realm === "land") {
        if (st.radius < targetR) {
          st.radius = targetR;
        } else {
          st.radius = Math.max(targetR, THREE.MathUtils.lerp(st.radius, targetR, Math.min(1, dt * 8.0)));
        }
      } else {
        st.radius = THREE.MathUtils.lerp(st.radius, targetR, Math.min(1, dt * 5.0));
      }
      this._applyTransform(actor, st);

      const fade = focusFadeForId ? focusFadeForId(actor.id) : 1.0;
      actor.restBlend = st.restBlend;
      actor.updateAnimation(dt, elapsed, fade, highlightedStarId);
    }

    // 3. Update active golden encounter bridges + highlighted Level 3 star bridges
    for (let i = this.activeBridges.length - 1; i >= 0; i--) {
      this.activeBridges[i].ttl -= dt;
      if (this.activeBridges[i].ttl <= 0) {
        this.activeBridges.splice(i, 1);
      }
    }
    this._updateBridgeGeometry(highlightedStarId);
  }

  _updateBridgeGeometry(highlightedStarId = null) {
    let ptr = 0;
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const pPrev = new THREE.Vector3();
    const pCurr = new THREE.Vector3();

    const bridgesToRender = [...this.activeBridges];
    if (highlightedStarId) {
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
      if (!actA.constellation.getStarWorldPosition(b.sourceStar, pA)) pA.copy(actA.group.position);
      if (!actB.constellation.getStarWorldPosition(b.targetStar, pB)) pB.copy(actB.group.position);

      mid.addVectors(pA, pB).multiplyScalar(0.5);
      const radialLen = Math.max(pA.length(), pB.length()) + 1.8;
      if (mid.lengthSq() > 1e-4) mid.normalize().multiplyScalar(radialLen);

      pPrev.copy(pA);
      for (let s = 1; s <= this.bridgeSegs; s++) {
        const u = s / this.bridgeSegs;
        const inv = 1 - u;
        pCurr.set(
          inv * inv * pA.x + 2 * inv * u * mid.x + u * u * pB.x,
          inv * inv * pA.y + 2 * inv * u * mid.y + u * u * pB.y,
          inv * inv * pA.z + 2 * inv * u * mid.z + u * u * pB.z
        );
        this.bridgePos[ptr++] = pPrev.x;
        this.bridgePos[ptr++] = pPrev.y;
        this.bridgePos[ptr++] = pPrev.z;
        this.bridgePos[ptr++] = pCurr.x;
        this.bridgePos[ptr++] = pCurr.y;
        this.bridgePos[ptr++] = pCurr.z;
        pPrev.copy(pCurr);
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
  }
}
