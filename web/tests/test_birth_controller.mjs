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
