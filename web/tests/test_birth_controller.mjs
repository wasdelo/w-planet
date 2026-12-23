import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";

test("createMulticolorEggMaterial exports prismatic uniforms and safe GLSL", async () => {
  const { createMulticolorEggMaterial } = await import("../src/shaders/elden_materials.js");
  const mat = createMulticolorEggMaterial();
  assert.equal(mat.transparent, true);
  assert.equal(mat.depthWrite, false);
  const uniforms = mat.userData?.eldenUniforms;
  assert.ok(uniforms && "uTime" in uniforms && "uCrackProgress" in uniforms && "uOpacity" in uniforms);
});

test("BirthController plays EMERGE->HATCH->LEAP->TRAVEL->SETTLED and stopSimulation removes temporary actor", async () => {
  const { createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");
  const { BirthController, SIM_BIRTH_CREATURE_ID } = await import("../src/birth_controller.js");
  const { ContemplativeCameraController } = await import("../src/camera_hud.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet, null);
  const camCtrl = new ContemplativeCameraController();
  const birthCtrl = new BirthController({ planet, simulator: sim, cameraCtrl: camCtrl });

  const initialPayload = {
    creatures: [
      {
        id: "c_existing",
        title: "Esistente",
        species: "trex",
        species_label: "Tyrannosaurus Rex",
        realm: "land",
        is_carnivore: true,
        bertin: {
          position: { transversality: 0.5 },
          size: { concept_count: 3 },
          shape: { hub_dominance: 0.5 },
          color: { domain: "Test", hex: "#f59e0b", rim_hex: "#fde68a" },
          value: { mastery_score: 0.7 },
          grain: { internal_density: 0.5 },
          orientation: { flow_angle_deg: 50, vitality: 0.7 },
        },
        stars: [{ id: "s1", label: "S1", is_core_hub: true, spine_t: 0.5, radial_r: 0, radial_angle: 0 }],
        internal_links: [],
      },
    ],
    plankton: [],
  };

  // Initial sync must not report addedIds
  const firstSync = sim.syncPayload(initialPayload);
  assert.deepEqual(firstSync.addedIds, []);
  assert.equal(sim.actors.size, 1);

  // Subsequent hot-swap sync reports newly added real creatures
  const secondPayload = {
    ...initialPayload,
    creatures: [
      ...initialPayload.creatures,
      { ...initialPayload.creatures[0], id: "c_new", title: "Nuovo" },
    ],
  };
  const secondSync = sim.syncPayload(secondPayload);
  assert.deepEqual(secondSync.addedIds, ["c_new"]);
  assert.equal(sim.actors.size, 2);

  // Start simulated hatch
  const camera = new THREE.PerspectiveCamera(48, 1, 0.35, 450);
  const controls = { target: new THREE.Vector3(), update() {} };
  const birth = birthCtrl.startSimulation(camera, controls);
  assert.ok(birth, "Simulation birth should start");
  assert.equal(sim.actors.size, 3);
  assert.ok(sim.getActor(SIM_BIRTH_CREATURE_ID));
  assert.equal(birthCtrl.simSession.active, true);

  const seenPhases = new Set();
  for (let i = 0; i < 250; i++) {
    birthCtrl.update(0.05, i * 0.05, camera, controls);
    seenPhases.add(birthCtrl.simSession.phase);
    const act = sim.getActor(SIM_BIRTH_CREATURE_ID);
    assert.ok(Number.isFinite(act.group.position.x) && Number.isFinite(act.group.position.y) && Number.isFinite(act.group.position.z));
  }

  for (const ph of ["EMERGE", "HATCH", "LEAP", "TRAVEL", "SETTLED"]) {
    assert.ok(seenPhases.has(ph), `Expected phase ${ph} to occur`);
  }
  assert.equal(sim.getState(SIM_BIRTH_CREATURE_ID).birthLocked, false);

  // Exiting simulation must completely remove the temporary dinosaur from the planet
  birthCtrl.stopSimulation({ resetCamera: true, camera, controls });
  assert.equal(birthCtrl.simSession.active, false);
  assert.equal(sim.getActor(SIM_BIRTH_CREATURE_ID), null);
  assert.equal(sim.actors.size, 2);

  birthCtrl.dispose();
  sim.dispose();
  planet.dispose();
});

test("createWaterVeilMaterial, marine veil glide, and terrestrial sea-crossing swim behave accurately", async () => {
  const { createWaterVeilMaterial } = await import("../src/shaders/elden_materials.js");
  const { createPrimordialPlanet, CONTINENT_A_CENTER, PLANET_RADIUS } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");
  const { BirthController } = await import("../src/birth_controller.js");

  const veilMat = createWaterVeilMaterial();
  assert.equal(veilMat.transparent, true);
  assert.ok("uTime" in veilMat.uniforms && "uOpacity" in veilMat.uniforms);

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet, null);
  const birthCtrl = new BirthController({ planet, simulator: sim });

  const makeCreature = (id, species, realm) => ({
    id,
    title: id,
    species,
    species_label: species,
    realm,
    is_carnivore: true,
    bertin: {
      position: { transversality: 0.5 },
      size: { concept_count: 3 },
      shape: { hub_dominance: 0.5 },
      color: { domain: "Test", hex: "#38bdf8", rim_hex: "#bae6fd" },
      value: { mastery_score: 0.7 },
      grain: { internal_density: 0.5 },
      orientation: { flow_angle_deg: 50, vitality: 0.7 },
    },
    stars: [{ id: `${id}_s1`, label: "S1", is_core_hub: true, spine_t: 0.5, radial_r: 0, radial_angle: 0 }],
    internal_links: [],
  });

  // 1. Marine birth creates and fades water veil
  sim.addTemporaryActor(makeCreature("m_ocean", "mosasaurus", "ocean"));
  const oceanBirth = birthCtrl._startBirthSequence("m_ocean", { isSimulated: false });
  assert.ok(oceanBirth.veilRig, "Ocean birth should allocate a water veil rig");

  let maxVeilOpacity = 0;
  for (let i = 0; i < 260; i++) {
    birthCtrl.update(0.05, i * 0.05);
    if (oceanBirth.veilRig) maxVeilOpacity = Math.max(maxVeilOpacity, oceanBirth.veilOpacity);
  }
  assert.ok(maxVeilOpacity > 0.3, `Expected visible water veil during marine travel, got ${maxVeilOpacity}`);
  assert.equal(birthCtrl.fadingVeils.length, 0, "Fading veil should dispose completely once faded");

  // 2. Terrestrial birth crossing the sea from Island C to Continent A swims with head above water
  const landTarget = CONTINENT_A_CENTER.clone().normalize();
  const addedLand = sim.addTemporaryActor(makeCreature("m_land", "trex", "land"));
  addedLand.state.unitDir.copy(landTarget);
  addedLand.state.radius = PLANET_RADIUS + 0.8;
  birthCtrl._startBirthSequence("m_land", { isSimulated: false });

  let sawSeaCrossing = false;
  let minSwimRadius = Infinity;
  for (let i = 0; i < 250; i++) {
    birthCtrl.update(0.05, i * 0.05);
    if (addedLand.state.isCrossingWater) {
      sawSeaCrossing = true;
      minSwimRadius = Math.min(minSwimRadius, addedLand.state.radius);
      const swimmers = sim.getOceanSwimmers();
      assert.ok(swimmers.some((s) => s.dir === addedLand.state.unitDir), "Crossing land dino must emit ocean ripples");
    }
  }
  assert.ok(sawSeaCrossing, "Expected land dino crossing between continents to enter swimming state");
  assert.ok(minSwimRadius > PLANET_RADIUS - 0.8, `Head must stay above waterline, minR=${minSwimRadius}`);
  assert.equal(addedLand.state.isCrossingWater, false, "Swimming flag should clear once settled on coast");

  birthCtrl.dispose();
  sim.dispose();
  planet.dispose();
});

test("pickUnusedSimSpecies and startSimulation always select species not already present on planet", async () => {
  const { pickUnusedSimSpecies, BirthController, READY_SIM_SPECIES, SIM_BIRTH_CREATURE_ID } = await import(
    "../src/birth_controller.js"
  );
  const { createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const present = new Set([
    "trex",
    "spinosaurus",
    "velociraptor",
    "mosasaurus",
    "plesiosaurus",
    "pteranodon",
    "quetzalcoatlus",
  ]);
  for (let i = 0; i < 12; i++) {
    const picked = pickUnusedSimSpecies(present, READY_SIM_SPECIES, null, null, () => (i * 0.13) % 1);
    assert.ok(!present.has(picked.species), `Picked already-present species ${picked.species}`);
  }

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet, null);
  const birthCtrl = new BirthController({ planet, simulator: sim });

  const makeCreature = (id, species, realm) => ({
    id,
    title: id,
    species,
    species_label: species,
    realm,
    is_carnivore: true,
    bertin: {
      position: { transversality: 0.5 },
      size: { concept_count: 3 },
      shape: { hub_dominance: 0.5 },
      color: { domain: "Test", hex: "#38bdf8", rim_hex: "#bae6fd" },
      value: { mastery_score: 0.7 },
      grain: { internal_density: 0.5 },
      orientation: { flow_angle_deg: 50, vitality: 0.7 },
    },
    stars: [{ id: `${id}_s1`, label: "S1", is_core_hub: true, spine_t: 0.5, radial_r: 0, radial_angle: 0 }],
    internal_links: [],
  });

  sim.syncPayload({
    creatures: [
      makeCreature("c1", "trex", "land"),
      makeCreature("c2", "spinosaurus", "land"),
      makeCreature("c3", "velociraptor", "land"),
      makeCreature("c4", "mosasaurus", "ocean"),
      makeCreature("c5", "pteranodon", "sky"),
      makeCreature("c6", "quetzalcoatlus", "sky"),
    ],
    plankton: [],
  });

  const existing = new Set(["trex", "spinosaurus", "velociraptor", "mosasaurus", "pteranodon", "quetzalcoatlus"]);
  let prevSim = null;
  for (let i = 0; i < 6; i++) {
    birthCtrl.startSimulation();
    const simActor = sim.getActor(SIM_BIRTH_CREATURE_ID);
    assert.ok(simActor);
    assert.ok(!existing.has(simActor.data.species), `Simulated dino repeated existing species: ${simActor.data.species}`);
    if (prevSim) {
      assert.notEqual(simActor.data.species, prevSim, "Consecutive simulated births should pick fresh species");
    }
    prevSim = simActor.data.species;
    birthCtrl.stopSimulation();
  }

  birthCtrl.dispose();
  sim.dispose();
  planet.dispose();
});
