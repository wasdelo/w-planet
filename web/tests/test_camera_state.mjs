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
