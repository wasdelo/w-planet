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

test("Hatched dinosaurs maintain terrain/seabed clearance and align to terrain slope", async () => {
  const {
    createPrimordialPlanet,
    CONTINENT_A_CENTER,
    ISLAND_C_CENTER,
    PLANET_RADIUS,
    TERRAIN_AMP,
    sampleTerrainHeight,
  } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");
  const { BirthController } = await import("../src/birth_controller.js");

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
      color: { domain: "Test", hex: "#22c55e", rim_hex: "#bbf7d0" },
      value: { mastery_score: 0.7 },
      grain: { internal_density: 0.5 },
      orientation: { flow_angle_deg: 50, vitality: 0.7 },
    },
    stars: [{ id: `${id}_s1`, label: "S1", is_core_hub: true, spine_t: 0.5, radial_r: 0, radial_angle: 0 }],
    internal_links: [],
  });

  // Same-continent land, sea-crossing land, ocean, and sky births
  const landSame = sim.addTemporaryActor(makeCreature("t_land_c", "trex", "land"));
  const sameDir = ISLAND_C_CENTER.clone().add(new THREE.Vector3(0.28, 0.14, 0.08)).normalize();
  landSame.state.unitDir.copy(sameDir);
  landSame.state.radius = sim._targetRadius(landSame.actor.data, sameDir, null, landSame.actor.scaleFactor);

  const landCross = sim.addTemporaryActor(makeCreature("t_land_a", "triceratops", "land"));
  const crossDir = CONTINENT_A_CENTER.clone().normalize();
  landCross.state.unitDir.copy(crossDir);
  landCross.state.radius = sim._targetRadius(landCross.actor.data, crossDir, null, landCross.actor.scaleFactor);

  sim.addTemporaryActor(makeCreature("t_ocean", "mosasaurus", "ocean"));
  sim.addTemporaryActor(makeCreature("t_sky", "pteranodon", "sky"));

  birthCtrl._startBirthSequence("t_land_c", { isSimulated: false });
  birthCtrl._startBirthSequence("t_land_a", { isSimulated: false });
  birthCtrl._startBirthSequence("t_ocean", { isSimulated: false });
  birthCtrl._startBirthSequence("t_sky", { isSimulated: false });

  let maxSlopeTilt = 0;
  for (let i = 0; i < 260; i++) {
    birthCtrl.update(0.05, i * 0.05);
    for (const id of ["t_land_c", "t_land_a", "t_ocean", "t_sky"]) {
      const act = sim.getActor(id);
      const st = sim.getState(id);
      if (!act.group.visible) continue;
      const terrainR = PLANET_RADIUS + sampleTerrainHeight(st.unitDir) * TERRAIN_AMP;
      assert.ok(
        st.radius >= terrainR + 0.04,
        `Creature ${id} penetrated terrain/seabed at step ${i}: radius=${st.radius.toFixed(3)}, terrainR=${terrainR.toFixed(3)}`
      );
      if (id === "t_land_c" || id === "t_land_a") {
        const tilt = st.smoothedUp.angleTo(st.unitDir);
        if (tilt > maxSlopeTilt) maxSlopeTilt = tilt;
      }
    }
  }

  assert.ok(maxSlopeTilt > 0.005, `Expected land birth to align smoothedUp with terrain slope, got maxSlopeTilt=${maxSlopeTilt}`);

  birthCtrl.dispose();
  sim.dispose();
  planet.dispose();
});

test("Settled births (simulated and real) reset locomotion state for land, ocean, and sky creatures", async () => {
  const { createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");
  const { BirthController, SIM_BIRTH_CREATURE_ID } = await import("../src/birth_controller.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet, null);
  const birthCtrl = new BirthController({ planet, simulator: sim });

  const makeCreature = (id, species, realm) => ({
    id,
    title: id,
    species,
    species_label: species,
    realm,
    is_carnivore: realm === "ocean",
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

  sim.addTemporaryActor(makeCreature("real_land", "stegosaurus", "land"));
  sim.addTemporaryActor(makeCreature("real_ocean", "mosasaurus", "ocean"));
  sim.addTemporaryActor(makeCreature("real_sky", "pteranodon", "sky"));

  birthCtrl._startBirthSequence("real_land", { isSimulated: false });
  birthCtrl._startBirthSequence("real_ocean", { isSimulated: false });
  birthCtrl._startBirthSequence("real_sky", { isSimulated: false });
  birthCtrl.startSimulation();

  // Force stale resting/stuck state before birth completes
  for (const id of ["real_land", "real_ocean", "real_sky", SIM_BIRTH_CREATURE_ID]) {
    const st = sim.getState(id);
    const act = sim.getActor(id);
    st.isResting = true;
    st.restBlend = 1.0;
    st.stuckTimer = 1.4;
    act.restBlend = 1.0;
  }

  for (let i = 0; i < 260; i++) {
    birthCtrl.update(0.05, i * 0.05);
  }

  for (const id of ["real_land", "real_ocean", "real_sky", SIM_BIRTH_CREATURE_ID]) {
    const st = sim.getState(id);
    const act = sim.getActor(id);
    assert.equal(st.birthLocked, false, `${id} should be unlocked after birth settles`);
    assert.equal(st.isResting, false, `${id} should not be resting after birth settles`);
    assert.equal(st.restBlend, 0, `${id} state.restBlend should be 0`);
    assert.equal(act.restBlend, 0, `${id} actor.restBlend should be 0`);
    assert.ok(st.phaseTimer >= 8, `${id} phaseTimer should be >= 8 (got ${st.phaseTimer})`);
    assert.equal(st.stuckTimer, 0, `${id} stuckTimer should be 0`);
  }

  birthCtrl.dispose();
  sim.dispose();
  planet.dispose();
});
