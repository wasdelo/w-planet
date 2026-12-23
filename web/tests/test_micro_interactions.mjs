import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";

function makeCreature(id, realm, species, isCarnivore = true) {
  return {
    id,
    title: `${realm}-${species}`,
    realm,
    species,
    species_label: species,
    is_carnivore: isCarnivore,
    bertin: {
      position: { realm, transversality: 0.5, altitude_band: realm === "sky" ? 1 : realm === "ocean" ? -1 : 0, coastal_affinity: species === "spinosaurus" },
      size: { concept_count: 6, scale_factor: 1.0 },
      shape: { species, species_label: species, hub_dominance: 2.0, diameter: 2 },
      color: { domain: "AI", hex: "#38bdf8", rim_hex: "#bae6fd", is_hybrid_gold: false },
      value: { mastery_score: 0.7, avg_padronanza: 3.5 },
      grain: { internal_density: 0.4, internal_edges: 5 },
      orientation: { vitality: 0.6, crest_angle_deg: 55 },
    },
    stars: [
      { id: `${id}-s0`, label: "Hub", is_core_hub: true, spine_t: 0.42, radial_r: 0, radial_angle: 0, obsidian_url: "obsidian://open?vault=SB&file=A" },
      { id: `${id}-s1`, label: "N1", is_core_hub: false, spine_t: 0.25, radial_r: 0.35, radial_angle: 1.0, obsidian_url: "obsidian://open?vault=SB&file=B" },
      { id: `${id}-s2`, label: "N2", is_core_hub: false, spine_t: 0.72, radial_r: 0.35, radial_angle: 2.5, obsidian_url: "obsidian://open?vault=SB&file=C" },
    ],
    internal_links: [[`${id}-s0`, `${id}-s1`]],
  };
}

function findValidPairDirections(sampleFn, planetRadius, desiredWorldDist = 4.6) {
  const step = 28;
  for (let i = 0; i < 600; i++) {
    const y = 1 - ((i + 0.5) / 600) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * 2.39996323;
    const a = new THREE.Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r).normalize();
    if (!sampleFn(a)) continue;
    const ref = Math.abs(a.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const t = new THREE.Vector3().crossVectors(ref, a).normalize();
    const b = a.clone().addScaledVector(t, desiredWorldDist / planetRadius).normalize();
    if (sampleFn(b)) return { a, b, tangent: t };
  }
  throw new Error("Could not find valid pair directions");
}

test("land carnivore + herbivore triggers roar_challenge, caution, roar ring, and sparks", async () => {
  const { PLANET_RADIUS, sampleTerrainHeight, sampleCraterNormalizedDist, createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  sim.syncPayload({
    creatures: [
      makeCreature("c_carn", "land", "trex", true),
      makeCreature("c_herb", "land", "triceratops", false),
    ],
    plankton: [],
    inter_creature_bridges: [],
    pair_affinities: [],
  });

  const { a, b, tangent } = findValidPairDirections(
    (d) => sampleTerrainHeight(d) > 0.25 && sampleCraterNormalizedDist(d) >= 1.35,
    PLANET_RADIUS,
    4.6
  );

  const stCarn = sim.getState("c_carn");
  const stHerb = sim.getState("c_herb");
  stCarn.unitDir.copy(a);
  stCarn.forwardDir.copy(tangent);
  stHerb.unitDir.copy(b);
  stHerb.forwardDir.copy(tangent).negate();

  const actCarn = sim.getActor("c_carn");
  const actHerb = sim.getActor("c_herb");

  let sawRoarChallenge = false;
  let sawCaution = false;
  let sawRoarRing = false;
  let sawSparks = false;
  let minPairDist = Infinity;

  for (let i = 0; i < 90; i++) {
    sim.step(0.033, i * 0.033);
    const dist = actCarn.group.position.distanceTo(actHerb.group.position);
    if (dist < minPairDist) minPairDist = dist;
    if (stCarn.interactionType === "roar_challenge") sawRoarChallenge = true;
    if (stHerb.interactionType === "caution") sawCaution = true;
    if (actCarn.roarRingMesh.visible) sawRoarRing = true;
    if (sim.interactionSparkPoints.visible) sawSparks = true;
    assert.ok(sampleTerrainHeight(stCarn.unitDir) > 0.16, "Carnivore left valid land");
    assert.ok(sampleTerrainHeight(stHerb.unitDir) > 0.16, "Herbivore left valid land");
  }

  assert.ok(sawRoarChallenge, "Expected carnivore to enter roar_challenge");
  assert.ok(sawCaution, "Expected herbivore to enter caution");
  assert.ok(sawRoarRing, "Expected carnivore silent roar ring to activate");
  assert.ok(sawSparks, "Expected starlight interaction sparks to become visible");
  assert.ok(minPairDist >= 2.2, `Creatures overlapped too closely: minPairDist=${minPairDist}`);

  sim.dispose();
});

test("land herbivores trigger greeting or social_follow, decay cleanly, and enforce cooldown", async () => {
  const { PLANET_RADIUS, sampleTerrainHeight, sampleCraterNormalizedDist, createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  sim.syncPayload({
    creatures: [
      makeCreature("h1", "land", "brachiosaurus", false),
      makeCreature("h2", "land", "stegosaurus", false),
    ],
    plankton: [],
    inter_creature_bridges: [],
    pair_affinities: [{ creature_a: "h1", creature_b: "h2", bridge_count: 1 }],
  });

  const { a, b, tangent } = findValidPairDirections(
    (d) => sampleTerrainHeight(d) > 0.25 && sampleCraterNormalizedDist(d) >= 1.35,
    PLANET_RADIUS,
    5.2
  );
  const st1 = sim.getState("h1");
  const st2 = sim.getState("h2");
  st1.unitDir.copy(a);
  st1.forwardDir.copy(tangent);
  st2.unitDir.copy(b);
  st2.forwardDir.copy(tangent).negate();

  const act1 = sim.getActor("h1");
  let sawType = null;
  let maxStrength = 0;
  let sawSparks = false;

  for (let i = 0; i < 60; i++) {
    sim.step(0.033, i * 0.033);
    if (act1.interactionType) sawType = act1.interactionType;
    if (act1.interactionStrength > maxStrength) maxStrength = act1.interactionStrength;
    if (sim.interactionSparkPoints.visible) sawSparks = true;
  }

  assert.ok(sawType === "greeting" || sawType === "social_follow", `Unexpected herbivore interaction: ${sawType}`);
  assert.ok(maxStrength > 0.1, `Expected non-zero interactionStrength, got ${maxStrength}`);
  assert.ok(sawSparks, "Expected sparks during herbivore interaction");

  // Advance past interaction duration (4.4s) but within cooldown (10s)
  for (let i = 0; i < 160; i++) {
    sim.step(0.033, (60 + i) * 0.033);
  }
  assert.equal(act1.interactionType, null, "Expected interactionType to decay cleanly to null");
  assert.equal(sim.getActiveInteractions().length, 0, "Expected activeInteractions to be empty after expiry");
  assert.ok(st1.cooldown > 0, "Expected cooldown to still be active after interaction ends");

  sim.dispose();
});

test("ocean pair triggers ocean_circle while staying in valid ocean", async () => {
  const { PLANET_RADIUS, sampleTerrainHeight, createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  sim.syncPayload({
    creatures: [
      makeCreature("o1", "ocean", "plesiosaurus", false),
      makeCreature("o2", "ocean", "ichthyosaurus", false),
    ],
    plankton: [],
    inter_creature_bridges: [],
    pair_affinities: [],
  });

  const { a, b, tangent } = findValidPairDirections(
    (d) => sampleTerrainHeight(d) < -0.22,
    PLANET_RADIUS,
    4.5
  );
  const st1 = sim.getState("o1");
  const st2 = sim.getState("o2");
  st1.unitDir.copy(a);
  st1.forwardDir.copy(tangent);
  st2.unitDir.copy(b);
  st2.forwardDir.copy(tangent).negate();

  let sawOceanCircle = false;
  for (let i = 0; i < 60; i++) {
    sim.step(0.033, i * 0.033);
    if (st1.interactionType === "ocean_circle" && st2.interactionType === "ocean_circle") {
      sawOceanCircle = true;
    }
    assert.ok(sampleTerrainHeight(st1.unitDir) < -0.06, "Ocean actor 1 left valid ocean");
    assert.ok(sampleTerrainHeight(st2.unitDir) < -0.06, "Ocean actor 2 left valid ocean");
  }

  assert.ok(sawOceanCircle, "Expected ocean_circle micro-interaction");
  sim.dispose();
});

test("sky pair triggers sky_spiral above minimum altitude and preserves carnivore roar", async () => {
  const { PLANET_RADIUS, createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  sim.syncPayload({
    creatures: [
      makeCreature("s1", "sky", "pteranodon", true),
      makeCreature("s2", "sky", "quetzalcoatlus", true),
    ],
    plankton: [],
    inter_creature_bridges: [],
    pair_affinities: [],
  });

  const st1 = sim.getState("s1");
  const st2 = sim.getState("s2");
  st1.unitDir.set(0, 1, 0).normalize();
  st1.forwardDir.set(1, 0, 0).normalize();
  st2.unitDir.set(0.16, 1, 0).normalize();
  st2.forwardDir.set(-1, 0, 0).normalize();

  const act1 = sim.getActor("s1");
  const act2 = sim.getActor("s2");
  let sawSkySpiral = false;
  let sawRoar = false;

  for (let i = 0; i < 60; i++) {
    sim.step(0.033, i * 0.033);
    if (st1.interactionType === "sky_spiral" && st2.interactionType === "sky_spiral") {
      sawSkySpiral = true;
    }
    if (act1.roarRingMesh.visible || act2.roarRingMesh.visible) {
      sawRoar = true;
    }
    assert.ok(act1.group.position.length() >= PLANET_RADIUS + 3.0, "Sky actor 1 flew too low");
    assert.ok(act2.group.position.length() >= PLANET_RADIUS + 3.0, "Sky actor 2 flew too low");
  }

  assert.ok(sawSkySpiral, "Expected sky_spiral micro-interaction");
  assert.ok(sawRoar, "Expected carnivore flyer silent roar ring");
  sim.dispose();
});

test("birthLocked actors do not trigger micro-interactions", async () => {
  const { PLANET_RADIUS, createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  sim.syncPayload({
    creatures: [
      makeCreature("b1", "sky", "pteranodon", true),
      makeCreature("b2", "sky", "quetzalcoatlus", true),
    ],
    plankton: [],
    inter_creature_bridges: [],
    pair_affinities: [],
  });

  const st1 = sim.getState("b1");
  const st2 = sim.getState("b2");
  st1.unitDir.set(0, 1, 0).normalize();
  st2.unitDir.set(0.08, 1, 0).normalize();
  st1.birthLocked = true;

  for (let i = 0; i < 30; i++) {
    sim.step(0.033, i * 0.033);
  }

  assert.equal(sim.getActiveInteractions().length, 0, "Expected no interactions when an actor is birthLocked");
  assert.equal(st2.interactionType, null);
  assert.ok(PLANET_RADIUS > 0);
  sim.dispose();
});
