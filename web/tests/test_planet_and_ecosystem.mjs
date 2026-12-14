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

test("creatures respect spherical biomes and coastal spinosaurus", async () => {
  const { PLANET_RADIUS, sampleTerrainHeight, createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  const payload = {
    creatures: [
      makeCreature("s1", "sky", "pteranodon", true),
      makeCreature("s2", "sky", "quetzalcoatlus", true),
      makeCreature("s3", "sky", "pteranodon", true),
      makeCreature("l1", "land", "trex", true),
      makeCreature("l2", "land", "spinosaurus", true),
      makeCreature("l3", "land", "brachiosaurus", false),
      makeCreature("o1", "ocean", "mosasaurus", true),
      makeCreature("o2", "ocean", "plesiosaurus", false),
      makeCreature("o3", "ocean", "ichthyosaurus", false),
    ],
    plankton: [],
    inter_creature_bridges: [],
    pair_affinities: [],
  };
  sim.syncPayload(payload);

  for (let i = 0; i < 600; i++) {
    sim.step(0.033, i * 0.033);
  }

  for (const actor of sim.getActors()) {
    const pos = actor.group.position;
    const r = pos.length();
    const unit = pos.clone().normalize();
    const h = sampleTerrainHeight(unit);

    if (actor.data.realm === "land") {
      assert.ok(r >= PLANET_RADIUS - 0.15, `Land ${actor.id} sank: r=${r}`);
      assert.ok(h > -0.05, `Land ${actor.id} went into deep ocean: h=${h}`);
      if (actor.data.species === "spinosaurus") {
        assert.ok(h <= 0.32, `Spinosaurus drifted too far inland: h=${h}`);
      }
    } else if (actor.data.realm === "ocean") {
      assert.ok(r < PLANET_RADIUS - 0.25, `Ocean ${actor.id} surfaced onto land: r=${r}`);
    } else if (actor.data.realm === "sky") {
      assert.ok(r >= PLANET_RADIUS + 3.0, `Sky ${actor.id} flew too low: r=${r}`);
    }
  }
  sim.dispose();
});

test("peaceful encounter activates silent roar and golden bridges", async () => {
  const { createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  const payload = {
    creatures: [
      makeCreature("cA", "sky", "pteranodon", true),
      makeCreature("cB", "sky", "quetzalcoatlus", true),
    ],
    plankton: [],
    inter_creature_bridges: [
      { source_creature: "cA", target_creature: "cB", source_star: "cA-s0", target_star: "cB-s0" },
    ],
    pair_affinities: [{ creature_a: "cA", creature_b: "cB", bridge_count: 2 }],
  };
  sim.syncPayload(payload);

  // Place them near each other on converging tangent headings
  const actors = sim.getActors();
  const stA = sim.getState("cA");
  const stB = sim.getState("cB");
  stA.unitDir.set(0, 1, 0).normalize();
  stA.forwardDir.set(1, 0, 0).normalize();
  stB.unitDir.set(0.16, 1, 0).normalize();
  stB.forwardDir.set(-1, 0, 0).normalize();

  let sawBridge = false;
  let sawRoar = false;
  let minPairDist = Infinity;
  for (let i = 0; i < 120; i++) {
    sim.step(0.033, i * 0.033);
    const dist = actors[0].group.position.distanceTo(actors[1].group.position);
    if (dist < minPairDist) minPairDist = dist;
    if (sim.getActiveBridges().length > 0) sawBridge = true;
    if (actors[0].roarRingMesh.visible || actors[1].roarRingMesh.visible) sawRoar = true;
  }

  assert.ok(sawBridge, "Expected golden inter-creature bridge to light up during encounter");
  assert.ok(sawRoar, "Expected carnivore silent roar ring during encounter");
  assert.ok(minPairDist >= 2.2, `Creatures overlapped too closely: minPairDist=${minPairDist}`);

  // Also verify highlighted star lights up inter-creature bridges even when far apart
  sim.activeBridges.length = 0;
  stA.unitDir.set(0, 1, 0).normalize();
  stB.unitDir.set(0, -1, 0).normalize();
  sim.step(0.033, 5.0, null, "cA-s0");
  assert.equal(sim.bridgeMesh.visible, true, "Expected selected star to illuminate inter-creature bridge");
  sim.dispose();
});

test("plankton instanced mesh matches payload count", async () => {
  const { PLANET_RADIUS, createPrimordialPlanet } = await import("../src/planet.js");
  const plankton = [
    { id: "p1", label: "Nota 1", hex: "#38bdf8" },
    { id: "p2", label: "Nota 2", hex: "#f5c85c" },
    { id: "p3", label: "Nota 3", hex: "#c084fc" },
    { id: "p4", label: "Nota 4", hex: "#34d399" },
  ];
  const planet = createPrimordialPlanet(plankton);
  assert.ok(planet.planktonMesh);
  assert.equal(planet.planktonMesh.count, 4);

  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  for (let i = 0; i < plankton.length; i++) {
    planet.planktonMesh.getMatrixAt(i, mat);
    pos.setFromMatrixPosition(mat);
    const r = pos.length();
    assert.ok(r >= PLANET_RADIUS - 0.5 && r <= PLANET_RADIUS + 4.5, `Plankton radius out of band: ${r}`);
  }
});
