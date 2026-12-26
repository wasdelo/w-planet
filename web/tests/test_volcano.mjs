import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  PLANET_RADIUS,
  TERRAIN_AMP,
  createPrimordialPlanet,
  sampleBeachWeight,
  sampleLushBiomeWeight,
  sampleTerrainHeight,
} from "../src/planet.js";
import { VOLCANO_CENTER, createVolcanoController } from "../src/volcano_loader.js";

test("VOLCANO_CENTER lies on Continent B brown rocky highland", () => {
  const h = sampleTerrainHeight(VOLCANO_CENTER);
  const lush = sampleLushBiomeWeight(VOLCANO_CENTER);
  const beach = sampleBeachWeight(VOLCANO_CENTER);

  assert.ok(h > 0.5, `Expected high terrain at volcano center, got ${h}`);
  assert.ok(lush < 0.2, `Expected non-lush rocky zone at volcano center, got ${lush}`);
  assert.ok(beach < 0.05, `Expected non-beach zone at volcano center, got ${beach}`);
});

test("createVolcanoController builds cone, obstacle, animates bubbles/lava/smoke, and disposes cleanly", () => {
  const ctrl = createVolcanoController({
    planetRadius: PLANET_RADIUS,
    terrainAmp: TERRAIN_AMP,
    sampleTerrainHeight,
  });

  assert.ok(ctrl.group, "Expected volcano THREE.Group");
  assert.equal(ctrl.obstacle.kind, "volcano");
  assert.ok(ctrl.obstacle.radius > 1.5);

  let hasRingOrTorus = false;
  ctrl.group.traverse((obj) => {
    const t = obj.geometry?.type || "";
    if (t === "RingGeometry" || t === "TorusGeometry") hasRingOrTorus = true;
  });
  assert.equal(hasRingOrTorus, false, "Volcano must not use RingGeometry or TorusGeometry");

  for (let i = 0; i < 60; i++) {
    ctrl.update(0.1, i * 0.1);
  }
  assert.ok(Number.isFinite(ctrl.group.position.x));
  assert.ok(Number.isFinite(ctrl.group.position.y));
  assert.ok(Number.isFinite(ctrl.group.position.z));

  ctrl.dispose();
});

test("createPrimordialPlanet integrates volcanoGroup and volcano obstacle", () => {
  const planet = createPrimordialPlanet([]);
  assert.ok(planet.volcanoGroup, "Expected volcanoGroup on planet");
  assert.ok(
    planet.solidObstacles.some((o) => o.kind === "volcano"),
    "Expected volcano in planet.solidObstacles"
  );
  planet.update(0.5, []);
  planet.dispose();
});
