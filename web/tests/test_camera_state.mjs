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
