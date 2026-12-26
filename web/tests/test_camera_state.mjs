import assert from "node:assert/strict";
import test from "node:test";

test("camera three level transitions and esc step back", async () => {
  const { ContemplativeCameraController } = await import("../src/camera_hud.js");
  const cam = new ContemplativeCameraController();

  assert.equal(cam.mode, "ORBIT");
  assert.equal(cam.selectedCreatureId, null);
  assert.equal(cam.selectedStarId, null);

  cam.selectCreature("c1");
  assert.equal(cam.mode, "COMPANION");
  assert.equal(cam.selectedCreatureId, "c1");
  assert.equal(cam.selectedStarId, null);

  cam.selectStar("c1", "s1");
  assert.equal(cam.mode, "CONSTELLATION");
  assert.equal(cam.selectedCreatureId, "c1");
  assert.equal(cam.selectedStarId, "s1");

  cam.stepBack();
  assert.equal(cam.mode, "COMPANION");
  assert.equal(cam.selectedCreatureId, "c1");
  assert.equal(cam.selectedStarId, null);

  cam.stepBack();
  assert.equal(cam.mode, "ORBIT");
  assert.equal(cam.selectedCreatureId, null);
});

test("zoom threshold triggers constellation immersion", async () => {
  const { ContemplativeCameraController } = await import("../src/camera_hud.js");
  const cam = new ContemplativeCameraController();
  cam.selectCreature("c1");
  assert.equal(cam.mode, "COMPANION");
  assert.equal(cam.targetShellFade, 1.0);

  cam.setZoomDistance(4.2);
  assert.equal(cam.mode, "CONSTELLATION");
  assert.equal(cam.targetShellFade, 0.18);

  cam.setZoomDistance(11.0);
  assert.equal(cam.mode, "COMPANION");
  assert.equal(cam.targetShellFade, 1.0);
});

test("hot swap preserves selected creature and star", async () => {
  const { ContemplativeCameraController } = await import("../src/camera_hud.js");
  const cam = new ContemplativeCameraController();
  cam.selectStar("c1", "s2");

  const payloadStillHere = {
    creatures: [{ id: "c1", stars: [{ id: "s1" }, { id: "s2" }] }],
  };
  cam.preserveSelectionOnHotSwap(payloadStillHere);
  assert.equal(cam.mode, "CONSTELLATION");
  assert.equal(cam.selectedCreatureId, "c1");
  assert.equal(cam.selectedStarId, "s2");

  // Star deleted, creature remains -> degrade gracefully to COMPANION
  cam.preserveSelectionOnHotSwap({
    creatures: [{ id: "c1", stars: [{ id: "s1" }] }],
  });
  assert.equal(cam.mode, "COMPANION");
  assert.equal(cam.selectedCreatureId, "c1");
  assert.equal(cam.selectedStarId, null);

  // Creature disappeared -> degrade gracefully to ORBIT
  cam.preserveSelectionOnHotSwap({ creatures: [] });
  assert.equal(cam.mode, "ORBIT");
  assert.equal(cam.selectedCreatureId, null);
});

test("stepBack from close constellation does not snap back on updateThreeCamera", async () => {
  const THREE = await import("three");
  const { ContemplativeCameraController } = await import("../src/camera_hud.js");
  const cam = new ContemplativeCameraController();

  const starPos = new THREE.Vector3(28, 0, 0);
  const mockActor = {
    group: { position: new THREE.Vector3(28, 0, 0) },
    constellation: {
      getStarWorldPosition: (_sid, out) => {
        out.copy(starPos);
        return true;
      },
    },
  };
  const mockSim = { getActor: () => mockActor };
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 200);
  camera.position.set(32.3, 0, 0); // distance 4.3 (< immersionThreshold 5.8)
  const controls = { target: new THREE.Vector3(28, 0, 0) };

  cam.selectStar("c1", "s1");
  assert.equal(cam.mode, "CONSTELLATION");

  cam.stepBack();
  assert.equal(cam.mode, "COMPANION");
  assert.equal(cam.targetShellFade, 1.0);

  // Simulate next animation frames: must NOT snap back into CONSTELLATION
  cam.updateThreeCamera(camera, controls, mockSim, 0.016);
  assert.equal(cam.mode, "COMPANION");
  assert.equal(cam.targetShellFade, 1.0);

  // Once zoomed out past exitImmersionThreshold, auto-immersion works again
  camera.position.set(36.0, 0, 0); // distance 8.0 >= 6.5
  cam.updateThreeCamera(camera, controls, mockSim, 0.016);
  assert.equal(cam.mode, "COMPANION");
  camera.position.set(32.5, 0, 0); // distance 4.5 < 5.8
  cam.updateThreeCamera(camera, controls, mockSim, 0.016);
  assert.equal(cam.mode, "CONSTELLATION");
});

test("focusOnActor frames dinosaur laterally at increased distance and follows rotation", async () => {
  const THREE = await import("three");
  const { ContemplativeCameraController } = await import("../src/camera_hud.js");
  const cam = new ContemplativeCameraController();

  const makeBasisQuat = (upDir, fwdDir) => {
    const up = upDir.clone().normalize();
    const fwd = fwdDir.clone().addScaledVector(up, -fwdDir.dot(up)).normalize();
    const right = new THREE.Vector3().crossVectors(up, fwd).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, fwd));
  };

  const mockActor = {
    scaleFactor: 1.0,
    group: {
      position: new THREE.Vector3(0, 29, 0),
      quaternion: makeBasisQuat(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)),
    },
    constellation: { getStarWorldPosition: () => false },
  };
  const mockSim = { getActor: () => mockActor };

  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 200);
  camera.position.set(10, 40, 25);
  const controls = { target: new THREE.Vector3(0, 0, 0) };

  cam.selectCreature("c1");
  cam.focusOnActor(camera, controls, mockActor);

  const initialOffset = camera.position.clone().sub(controls.target);
  const initialDist = initialOffset.length();
  assert.ok(initialDist >= 14.0, `Expected lateral companion distance >= 14, got ${initialDist}`);

  const initialDir = initialOffset.clone().normalize();
  const initialFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(mockActor.group.quaternion);
  const initialRight = new THREE.Vector3(1, 0, 0).applyQuaternion(mockActor.group.quaternion);
  assert.ok(Math.abs(initialDir.dot(initialFwd)) < 0.05, "Initial framing must be lateral (orthogonal to forward)");
  assert.ok(Math.abs(initialDir.dot(initialRight)) > 0.9, "Initial framing must align with actor lateral axis");

  // Rotate and move dinosaur along planet surface (e.g. heading east along +X, up tilted)
  const newUp = new THREE.Vector3(0.45, 0.89, 0).normalize();
  const newFwd = new THREE.Vector3(0.89, -0.45, 0).normalize();
  mockActor.group.position.copy(newUp).multiplyScalar(29);
  mockActor.group.quaternion.copy(makeBasisQuat(newUp, newFwd));

  for (let i = 0; i < 60; i++) {
    cam.updateThreeCamera(camera, controls, mockSim, 0.05);
  }

  const followedOffset = camera.position.clone().sub(controls.target);
  const followedDist = followedOffset.length();
  const followedDir = followedOffset.clone().normalize();
  const movedFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(mockActor.group.quaternion);
  const movedRight = new THREE.Vector3(1, 0, 0).applyQuaternion(mockActor.group.quaternion);

  assert.ok(Math.abs(followedDist - initialDist) < 0.5, `Expected preserved distance ~${initialDist}, got ${followedDist}`);
  assert.ok(Math.abs(followedDir.dot(movedFwd)) < 0.08, "Followed camera must stay lateral as dinosaur turns");
  assert.ok(Math.abs(followedDir.dot(movedRight)) > 0.88, "Followed camera must stay aligned with actor lateral flank");
});

test("companion follow keeps horizon level with sky on top and restores world up on resetOrbit", async () => {
  const THREE = await import("three");
  const { ContemplativeCameraController } = await import("../src/camera_hud.js");
  const cam = new ContemplativeCameraController();

  const makeBasisQuat = (upDir, fwdDir) => {
    const up = upDir.clone().normalize();
    const fwd = fwdDir.clone().addScaledVector(up, -fwdDir.dot(up)).normalize();
    const right = new THREE.Vector3().crossVectors(up, fwd).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, fwd));
  };

  const startUp = new THREE.Vector3(0.6, 0.8, 0).normalize();
  const mockActor = {
    scaleFactor: 1.0,
    group: {
      position: startUp.clone().multiplyScalar(29),
      quaternion: makeBasisQuat(startUp, new THREE.Vector3(0, 0, 1)),
    },
    constellation: { getStarWorldPosition: () => false },
  };
  const mockSim = { getActor: () => mockActor };

  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 200);
  camera.position.set(0, 26, 66);
  const controls = {
    target: new THREE.Vector3(0, 0, 0),
    _quat: new THREE.Quaternion(),
    _quatInverse: new THREE.Quaternion(),
  };

  cam.selectCreature("c1");
  cam.focusOnActor(camera, controls, mockActor);
  assert.ok(camera.up.dot(startUp) > 0.999, "focusOnActor must align camera.up with local planet normal");

  const rotatedTest = new THREE.Vector3().copy(camera.up).applyQuaternion(controls._quat);
  assert.ok(rotatedTest.y > 0.999, "controls._quat must map camera.up to world +Y");

  // Move dinosaur to another hemisphere/latitude
  const nextUp = new THREE.Vector3(-0.7, -0.5, 0.5).normalize();
  mockActor.group.position.copy(nextUp).multiplyScalar(29);
  mockActor.group.quaternion.copy(makeBasisQuat(nextUp, new THREE.Vector3(1, 0, 0)));

  for (let i = 0; i < 60; i++) {
    cam.updateThreeCamera(camera, controls, mockSim, 0.05);
  }
  assert.ok(camera.up.dot(nextUp) > 0.98, `Expected camera.up aligned with planet normal, got dot=${camera.up.dot(nextUp)}`);

  cam.resetOrbit();
  for (let i = 0; i < 60; i++) {
    cam.updateThreeCamera(camera, controls, mockSim, 0.05);
  }
  assert.ok(camera.up.dot(new THREE.Vector3(0, 1, 0)) > 0.98, "resetOrbit must restore camera.up toward world +Y");
});

test("selectCrater and focusOnCrater enter CRATER mode and stepBack returns to ORBIT", async () => {
  const THREE = await import("three");
  const { ContemplativeCameraController } = await import("../src/camera_hud.js");
  const cam = new ContemplativeCameraController();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 200);
  const controls = {
    target: new THREE.Vector3(0, 0, 0),
    _quat: new THREE.Quaternion(),
    _quatInverse: new THREE.Quaternion(),
  };
  const craterPos = new THREE.Vector3(-4.2, -0.3, -28.9);

  cam.selectCrater();
  assert.equal(cam.mode, "CRATER");
  assert.equal(cam.isCraterSelected, true);

  cam.focusOnCrater(camera, controls, craterPos);
  assert.ok(controls.target.distanceTo(craterPos) < 1e-4, "focusOnCrater must target crater center");
  assert.ok(camera.position.distanceTo(craterPos) > 10.0, "focusOnCrater must frame crater from overview distance");

  cam.updateThreeCamera(camera, controls, { getActor: () => null }, 0.05);
  assert.equal(cam.mode, "CRATER", "CRATER mode must persist during updateThreeCamera");

  cam.stepBack();
  assert.equal(cam.mode, "ORBIT");
  assert.equal(cam.isCraterSelected, false);
});

test("PlanetTourController starts at trex, follows 10s, visits nearest unvisited without repeats, and returns to orbit", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const THREE = await import("three");
  const { ContemplativeCameraController, PlanetTourController } = await import("../src/camera_hud.js");

  const audioPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "audio", "tour_theme.mp3");
  assert.ok(fs.existsSync(audioPath) && fs.statSync(audioPath).size > 10000, "Missing tour_theme.mp3 asset");

  const makeActor = (id, species, dirArr) => {
    const dir = new THREE.Vector3(...dirArr).normalize();
    return {
      id,
      scaleFactor: 1.0,
      data: { id, species, species_label: species, title: id },
      group: {
        position: dir.clone().multiplyScalar(29),
        quaternion: new THREE.Quaternion(),
      },
      constellation: { getStarWorldPosition: () => false },
    };
  };

  // Placed so nearest-neighbor chain from trex is: trex -> raptor -> brachio -> mosa
  const actors = [
    makeActor("a-brachio", "brachiosaurus", [0.85, 0.25, 0.45]),
    makeActor("a-trex", "trex", [0.0, 0.0, 1.0]),
    makeActor("a-raptor", "velociraptor", [0.35, 0.10, 0.93]),
    makeActor("a-mosa", "mosasaurus", [0.0, 0.0, -1.0]),
  ];
  const sim = {
    getActors: () => actors,
    getActor: (id) => actors.find((a) => a.id === id) || null,
  };

  const cam = new ContemplativeCameraController();
  let resetCalls = 0;
  let playCount = 0;
  let pauseCount = 0;
  const mockAudio = {
    currentTime: 5,
    play() {
      playCount += 1;
      return Promise.resolve();
    },
    pause() {
      pauseCount += 1;
    },
  };
  const tour = new PlanetTourController({
    cameraCtrl: cam,
    dwellDuration: 10.0,
    transitionDuration: 1.0,
    planetRadius: 28.0,
    audio: mockAudio,
    onResetOrbit: () => {
      resetCalls += 1;
    },
  });

  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 450);
  camera.position.set(0, 42, 108);
  const controls = {
    enabled: true,
    target: new THREE.Vector3(0, 0, 0),
    _quat: new THREE.Quaternion(),
    _quatInverse: new THREE.Quaternion(),
  };

  assert.equal(playCount, 0, "Audio must not play before tour starts");
  const visitOrder = [];
  let minCamR = Infinity;
  assert.equal(tour.start(camera, controls, sim), true);
  assert.equal(playCount, 1, "Audio must start playing when tour starts");
  assert.equal(mockAudio.currentTime, 0, "Audio must start from 0");
  assert.equal(tour.currentActorId, "a-trex", "Tour must start at T. rex");
  visitOrder.push(tour.currentActorId);

  let prevId = tour.currentActorId;
  let guard = 0;
  while (tour.active && guard < 2000) {
    guard += 1;
    tour.update(0.25, camera, controls, sim);
    if (!tour.isTransitioning()) {
      cam.updateThreeCamera(camera, controls, sim, 0.25);
    }
    if (tour.active) {
      minCamR = Math.min(minCamR, camera.position.length());
      if (tour.currentActorId && tour.currentActorId !== prevId) {
        visitOrder.push(tour.currentActorId);
        prevId = tour.currentActorId;
      }
    }
  }

  assert.equal(tour.active, false, "Tour should finish after visiting all dinosaurs");
  assert.equal(pauseCount, 1, "Audio must pause when tour finishes");
  assert.equal(mockAudio.currentTime, 0, "Audio must reset when tour finishes");
  assert.equal(cam.mode, "ORBIT", "Tour completion must return camera to ORBIT");
  assert.equal(resetCalls, 1, "Tour completion must invoke onResetOrbit");
  assert.deepEqual(visitOrder, ["a-trex", "a-raptor", "a-brachio", "a-mosa"]);
  assert.equal(new Set(visitOrder).size, 4, "Tour must never repeat a dinosaur");
  assert.ok(minCamR >= 28.0 + 4.0, `Tour camera clipped too close to planet: minR=${minCamR}`);
});

test("PlanetTourController stop() exits tour early and restores normal orbit", async () => {
  const THREE = await import("three");
  const { ContemplativeCameraController, PlanetTourController } = await import("../src/camera_hud.js");

  const actors = [
    {
      id: "a-trex",
      scaleFactor: 1.0,
      data: { id: "a-trex", species: "trex", species_label: "T. rex" },
      group: { position: new THREE.Vector3(0, 0, 29), quaternion: new THREE.Quaternion() },
      constellation: { getStarWorldPosition: () => false },
    },
    {
      id: "a-ptero",
      scaleFactor: 1.0,
      data: { id: "a-ptero", species: "pteranodon", species_label: "Pteranodon" },
      group: { position: new THREE.Vector3(0, 34, 0), quaternion: new THREE.Quaternion() },
      constellation: { getStarWorldPosition: () => false },
    },
  ];
  const sim = {
    getActors: () => actors,
    getActor: (id) => actors.find((a) => a.id === id) || null,
  };

  const cam = new ContemplativeCameraController();
  let resetCalls = 0;
  let playCount = 0;
  let pauseCount = 0;
  const mockAudio = {
    currentTime: 12,
    play() {
      playCount += 1;
      return Promise.resolve();
    },
    pause() {
      pauseCount += 1;
    },
  };
  const tour = new PlanetTourController({
    cameraCtrl: cam,
    audio: mockAudio,
    onResetOrbit: () => {
      resetCalls += 1;
    },
  });
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 450);
  camera.position.set(0, 42, 108);
  const controls = {
    enabled: true,
    target: new THREE.Vector3(0, 0, 0),
    _quat: new THREE.Quaternion(),
    _quatInverse: new THREE.Quaternion(),
  };

  tour.start(camera, controls, sim);
  assert.equal(tour.active, true);
  assert.equal(playCount, 1);
  assert.equal(controls.enabled, false);

  mockAudio.currentTime = 4.2;
  tour.stop(controls, { resetView: true });
  assert.equal(tour.active, false);
  assert.equal(tour.phase, "IDLE");
  assert.equal(pauseCount, 1, "Audio must pause immediately on early exit");
  assert.equal(mockAudio.currentTime, 0, "Audio must reset to 0 on early exit");
  assert.equal(controls.enabled, true);
  assert.equal(cam.mode, "ORBIT");
  assert.equal(resetCalls, 1);
});

test("PlanetTourController transitions use smooth C2 geodesic arcs with zero handoff snap", async () => {
  const THREE = await import("three");
  const { ContemplativeCameraController, PlanetTourController } = await import("../src/camera_hud.js");

  const makeActor = (id, species, dirArr) => {
    const dir = new THREE.Vector3(...dirArr).normalize();
    return {
      id,
      scaleFactor: 1.0,
      data: { id, species, species_label: species, title: id },
      group: {
        position: dir.clone().multiplyScalar(29),
        quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir),
      },
      constellation: { getStarWorldPosition: () => false },
    };
  };

  // Includes an antipodal 180-degree jump (trex at +Z -> mosa at -Z)
  const actors = [
    makeActor("a-trex", "trex", [0, 0, 1]),
    makeActor("a-mosa", "mosasaurus", [0, 0, -1]),
  ];
  const sim = {
    getActors: () => actors,
    getActor: (id) => actors.find((a) => a.id === id) || null,
  };

  const cam = new ContemplativeCameraController();
  const tour = new PlanetTourController({
    cameraCtrl: cam,
    dwellDuration: 1.5,
    transitionDuration: 1.8,
    planetRadius: 28.0,
  });

  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 450);
  camera.position.set(0, 42, 108);
  const controls = {
    enabled: true,
    target: new THREE.Vector3(0, 0, 0),
    _quat: new THREE.Quaternion(),
    _quatInverse: new THREE.Quaternion(),
    _sphericalDelta: new THREE.Spherical(),
    _panOffset: new THREE.Vector3(),
  };

  tour.start(camera, controls, sim);

  const dt = 1 / 60;
  let prevPos = camera.position.clone();
  let prevUp = camera.up.clone();
  let prevPhase = tour.phase;
  let handoffs = 0;
  let minCamR = Infinity;

  for (let step = 0; step < 600 && tour.active; step++) {
    tour.update(dt, camera, controls, sim);
    if (!tour.isTransitioning()) {
      cam.updateThreeCamera(camera, controls, sim, dt);
    }
    if (!tour.active) break;

    const posDelta = camera.position.distanceTo(prevPos);
    const upDelta = prevUp.angleTo(camera.up);
    minCamR = Math.min(minCamR, camera.position.length());

    if (prevPhase === "TRANSITION" && tour.phase === "FOLLOW") {
      handoffs += 1;
      assert.ok(posDelta < 0.25, `Handoff position snap too large: ${posDelta.toFixed(4)}`);
      assert.ok(upDelta < 0.05, `Handoff up-vector snap too large: ${upDelta.toFixed(4)} rad`);
    } else if (tour.phase === "TRANSITION") {
      assert.ok(posDelta < 3.5, `Per-frame transition jump too large at step ${step}: ${posDelta.toFixed(3)}`);
      assert.ok(upDelta < 0.08, `Per-frame up-vector jump too large at step ${step}: ${upDelta.toFixed(4)} rad`);
    }

    prevPos.copy(camera.position);
    prevUp.copy(camera.up);
    prevPhase = tour.phase;
  }

  assert.equal(handoffs, 2, "Expected 2 smooth TRANSITION -> FOLLOW handoffs");
  assert.ok(minCamR >= 28.0 + 4.0, `Tour camera clipped too close to planet: minR=${minCamR}`);
});

test("searchPlanetEntities returns quick explore items and ranks matches accurately", async () => {
  const { searchPlanetEntities } = await import("../src/camera_hud.js");

  const payload = {
    creatures: [
      {
        id: "c1",
        title: "Neuroscienze",
        species_label: "Tyrannosaurus rex",
        realm: "land",
        bertin: { color: { domain: "Biologia", rim_hex: "#fbbf24" }, size: { concept_count: 2 } },
        stars: [
          { id: "s1", label: "Plasticità Sinapsi", area: "Biologia", excerpt: "Apprendimento", is_core_hub: true },
          { id: "s2", label: "Sinapsi", area: "Biologia", excerpt: "Trasmissione", is_core_hub: false },
        ],
      },
      {
        id: "c2",
        title: "Fisica Quantistica",
        species_label: "Pteranodon",
        realm: "sky",
        bertin: { color: { domain: "Fisica", rim_hex: "#38bdf8" }, size: { concept_count: 1 } },
        stars: [
          { id: "s3", label: "Entanglement", area: "Fisica", excerpt: "Correlazione tra sinapsi concettuali", is_core_hub: true },
        ],
      },
    ],
    plankton: [
      { id: "m1", label: "Autofagia", area: "Salute", excerpt: "Rigenerazione cellulare", hex: "#86efac" },
    ],
  };

  assert.deepEqual(searchPlanetEntities(null, "test"), []);

  // Empty query returns quick explore creatures + crater
  const quick = searchPlanetEntities(payload, "   ");
  assert.equal(quick.length, 3);
  assert.equal(quick[0].type, "creature");
  assert.equal(quick[2].type, "crater");

  // Accent-insensitive and case-insensitive search on star label
  const plastic = searchPlanetEntities(payload, "plasticita");
  assert.equal(plastic.length, 1);
  assert.equal(plastic[0].type, "star");
  assert.equal(plastic[0].starId, "s1");
  assert.equal(plastic[0].creatureId, "c1");

  // Ranking: exact title match ("Sinapsi") > primary substring ("Plasticità Sinapsi") > secondary excerpt match ("Entanglement")
  const sinapsi = searchPlanetEntities(payload, "sinapsi");
  assert.equal(sinapsi[0].starId, "s2");
  assert.equal(sinapsi[1].starId, "s1");
  assert.equal(sinapsi[2].starId, "s3");

  // Microbe search
  const microbe = searchPlanetEntities(payload, "autofagia");
  assert.equal(microbe.length, 1);
  assert.equal(microbe[0].type, "microbe");
  assert.equal(microbe[0].microbeId, "m1");

  // Multi-token search across species and domain
  const multi = searchPlanetEntities(payload, "pteranodon fisica");
  assert.ok(multi.some((r) => r.type === "creature" && r.creatureId === "c2"));
});

test("computeContextualOrbitPosition pulls back directly above crater, dinosaur, or zoomed orbit", async () => {
  const THREE = await import("three");
  const { computeContextualOrbitPosition } = await import("../src/camera_hud.js");
  const defaultOrbitPos = new THREE.Vector3(0, 42, 108);
  const expectedDist = defaultOrbitPos.length();

  // 1. From crater anchor on Island C (-Z)
  const craterDir = new THREE.Vector3(-0.145, -0.01, -0.989).normalize();
  const craterPos = craterDir.clone().multiplyScalar(30.4);
  const cam1 = { position: craterDir.clone().multiplyScalar(54) };
  const ctrl1 = { target: craterPos };
  const res1 = computeContextualOrbitPosition(cam1, ctrl1, defaultOrbitPos);
  assert.ok(Math.abs(res1.length() - expectedDist) < 1e-4, "Must pull back to full orbital distance");
  assert.ok(res1.clone().normalize().dot(craterDir) > 0.99, "Must orbit directly above crater");

  // 2. From dinosaur anchor on Continent B
  const dinoDir = new THREE.Vector3(0.26, -0.34, 0.90).normalize();
  const cam2 = { position: dinoDir.clone().multiplyScalar(48) };
  const ctrl2 = { target: dinoDir.clone().multiplyScalar(32) };
  const res2 = computeContextualOrbitPosition(cam2, ctrl2, defaultOrbitPos);
  assert.ok(Math.abs(res2.length() - expectedDist) < 1e-4);
  assert.ok(res2.clone().normalize().dot(dinoDir) > 0.99, "Must orbit directly above dinosaur");

  // 3. From zoomed-in orbit (target at planet center)
  const zoomDir = new THREE.Vector3(-0.6, 0.3, 0.7).normalize();
  const cam3 = { position: zoomDir.clone().multiplyScalar(55) };
  const ctrl3 = { target: new THREE.Vector3(0, 0, 0) };
  const res3 = computeContextualOrbitPosition(cam3, ctrl3, defaultOrbitPos);
  assert.ok(Math.abs(res3.length() - expectedDist) < 1e-4);
  assert.ok(res3.clone().normalize().dot(zoomDir) > 0.99, "Must pull back along current orbital direction");
});

test("ContemplativeCameraController smooth glides interpolate and cancel on user interaction", async () => {
  const THREE = await import("three");
  const { ContemplativeCameraController } = await import("../src/camera_hud.js");

  const camCtrl = new ContemplativeCameraController();
  const camera = new THREE.PerspectiveCamera(48, 1.3, 0.35, 450);
  camera.position.set(0, 42, 108);
  const controls = {
    target: new THREE.Vector3(0, 0, 0),
    _quat: new THREE.Quaternion(),
    _quatInverse: new THREE.Quaternion(),
    update() {},
  };

  // 1. focusOnCrater({ animate: true }) glides smoothly rather than jumping in 1 frame
  const craterPos = new THREE.Vector3(-4, 0, -29);
  camCtrl.selectCrater();
  camCtrl.focusOnCrater(camera, controls, craterPos, { animate: true, duration: 0.8 });
  assert.ok(camera.position.distanceTo(new THREE.Vector3(0, 42, 108)) < 1e-4, "Must start from current position");

  camCtrl.updateThreeCamera(camera, controls, { getActor: () => null }, 0.4);
  assert.ok(controls.target.length() > 1.0 && controls.target.distanceTo(craterPos) > 1.0, "Should be mid-glide at t=0.4s");

  camCtrl.updateThreeCamera(camera, controls, { getActor: () => null }, 0.5);
  assert.ok(controls.target.distanceTo(craterPos) < 1e-4, "Should finish glide at crater target");

  // 2. focusOnActor({ animate: true }) tracks a moving actor during glide
  const actorPos = new THREE.Vector3(10, 26, 5);
  const mockActor = {
    scaleFactor: 1.0,
    group: { position: actorPos, quaternion: new THREE.Quaternion() },
    constellation: { getStarWorldPosition: () => false },
  };
  const sim = { getActor: () => mockActor };
  camCtrl.selectCreature("c1");
  camCtrl.focusOnActor(camera, controls, mockActor, null, null, { animate: true, duration: 0.8 });
  camCtrl.updateThreeCamera(camera, controls, sim, 0.4);
  actorPos.set(12, 26, 6); // actor moves mid-glide
  camCtrl.updateThreeCamera(camera, controls, sim, 0.45);
  assert.ok(controls.target.distanceTo(actorPos) < 1e-3, "Must land on moved actor position at end of glide");

  // 3. glideToOrbit cancels immediately on beginUserInteraction
  camCtrl.glideToOrbit(camera, controls, new THREE.Vector3(0, 42, 108), 0.9);
  camCtrl.updateThreeCamera(camera, controls, sim, 0.2);
  const posAtCancel = camera.position.clone();
  camCtrl.beginUserInteraction();
  camCtrl.updateThreeCamera(camera, controls, sim, 0.5);
  assert.ok(camera.position.distanceTo(posAtCancel) < 1e-4, "Glide must stop immediately when user grabs camera");
});
