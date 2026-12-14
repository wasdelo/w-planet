import * as THREE from "three";
import { PLANET_RADIUS, TERRAIN_AMP, sampleTerrainGradient, sampleTerrainHeight } from "../planet.js";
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

const SPHERE_CANDIDATES = buildCandidateSphereDirections(420);

function randomTangent(normal, seed) {
  const ref = Math.abs(normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const t1 = new THREE.Vector3().crossVectors(ref, normal).normalize();
  const t2 = new THREE.Vector3().crossVectors(normal, t1).normalize();
  const ang = seed * 2.39996323;
  return new THREE.Vector3().addScaledVector(t1, Math.cos(ang)).addScaledVector(t2, Math.sin(ang)).normalize();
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

  _pickInitialDirection(creature, idx) {
    const realm = creature.realm;
    const sp = creature.species;
    const wantMin = sp === "spinosaurus" ? 0.01 : realm === "land" ? 0.14 : realm === "ocean" ? -1.0 : -1.0;
    const wantMax = sp === "spinosaurus" ? 0.16 : realm === "land" ? 1.0 : realm === "ocean" ? -0.22 : 1.0;

    const matches = [];
    for (const d of SPHERE_CANDIDATES) {
      const h = sampleTerrainHeight(d);
      if (h >= wantMin && h <= wantMax) matches.push(d);
    }
    const pool = matches.length > 0 ? matches : SPHERE_CANDIDATES;
    const chosen = pool[(idx * 17 + 7) % pool.length].clone();
    return chosen;
  }

  _targetRadius(creature, unitDir) {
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
    // Land: rest cleanly on terrain surface
    return Math.max(PLANET_RADIUS + 0.02, PLANET_RADIUS + h * TERRAIN_AMP + 0.02);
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

      const unitDir = prevState ? prevState.unitDir.clone() : this._pickInitialDirection(cData, idx);
      const forwardDir = prevState ? prevState.forwardDir.clone() : randomTangent(unitDir, idx + 1);
      const speed = cData.realm === "sky" ? 2.4 : cData.species === "velociraptor" ? 1.85 : cData.realm === "ocean" ? 1.65 : 1.15;

      const st = {
        unitDir,
        forwardDir,
        radius: this._targetRadius(cData, unitDir),
        speed,
        encounterTimer: 0,
        cooldown: 0,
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
    const right = new THREE.Vector3().crossVectors(up, fwd).normalize();
    const rotMat = new THREE.Matrix4().makeBasis(right, up, fwd);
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
        if (dist < 5.2 && dist > 1e-4) {
          const pushDir = diff.clone().normalize();
          const push = pushDir.clone().multiplyScalar((5.2 - dist) * 3.2);
          steerForces.get(a.id).add(push);
          steerForces.get(b.id).sub(push);
          if (dist < 3.1 && a.data.realm === b.data.realm) {
            const corr = ((3.1 - dist) * 0.52) / Math.max(1, sa.radius);
            const tA = pushDir.clone().addScaledVector(sa.unitDir, -pushDir.dot(sa.unitDir));
            const tB = pushDir.clone().negate().addScaledVector(sb.unitDir, pushDir.dot(sb.unitDir));
            if (tA.lengthSq() > 1e-6) sa.unitDir.addScaledVector(tA.normalize(), corr).normalize();
            if (tB.lengthSq() > 1e-6) sb.unitDir.addScaledVector(tB.normalize(), corr).normalize();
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

      actor.nodAmount = st.encounterTimer > 0 ? Math.sin((3.2 - st.encounterTimer) * 4.0) * 0.5 + 0.5 : 0;

      const force = steerForces.get(actor.id);
      // Gentle meandering wander
      const right = new THREE.Vector3().crossVectors(st.unitDir, st.forwardDir).normalize();
      const wander = Math.sin(elapsed * 0.55 + idx * 2.1) * 0.45;
      force.addScaledVector(right, wander);

      // Biome constraint forces
      const h = sampleTerrainHeight(st.unitDir);
      const grad = sampleTerrainGradient(st.unitDir);
      if (actor.data.realm === "land") {
        if (actor.data.species === "spinosaurus") {
          // Coastal affinity: stay near h = 0.06 (-0.01 .. 0.22)
          const err = 0.06 - h;
          force.addScaledVector(grad, err * 14.0);
        } else {
          // Keep terrestrial creatures on dry land
          const lookAhead = st.unitDir.clone().addScaledVector(st.forwardDir, 0.10).normalize();
          const hAhead = sampleTerrainHeight(lookAhead);
          if (h < 0.08 || hAhead < 0.06) {
            force.addScaledVector(grad, 9.5);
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
      const speedMul = st.encounterTimer > 0 ? 0.25 : 1.0;
      const desiredFwd = st.forwardDir.clone().addScaledVector(force, dt * 1.4);
      desiredFwd.addScaledVector(st.unitDir, -desiredFwd.dot(st.unitDir));
      if (desiredFwd.lengthSq() > 1e-6) {
        st.forwardDir.lerp(desiredFwd.normalize(), Math.min(1, dt * 4.2)).normalize();
      }

      const angStep = (st.speed * speedMul * dt) / st.radius;
      const nextUnit = st.unitDir.clone().addScaledVector(st.forwardDir, angStep).normalize();

      // Hard safety guard so land/ocean creatures never accidentally cross forbidden thresholds
      const nextH = sampleTerrainHeight(nextUnit);
      const safeToAdvance =
        actor.data.realm === "sky" ||
        (actor.data.realm === "land" && nextH > (actor.data.species === "spinosaurus" ? -0.025 : -0.01) && (actor.data.species !== "spinosaurus" || nextH <= 0.28)) ||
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

      st.radius = THREE.MathUtils.lerp(st.radius, this._targetRadius(actor.data, st.unitDir), Math.min(1, dt * 5.0));
      this._applyTransform(actor, st);

      const fade = focusFadeForId ? focusFadeForId(actor.id) : 1.0;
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
