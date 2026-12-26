import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";

test("DayNightController cycles modes, advances sun orbit smoothly, and updates scene lighting", async () => {
  const { DayNightController, DAY_NIGHT_MODES } = await import("../src/day_night.js");
  assert.deepEqual(DAY_NIGHT_MODES, ["cycle", "day", "sunset", "night"]);

  const ctrl = new DayNightController({ mode: "cycle", cycleDuration: 60, initialPhase: 0 });
  assert.equal(ctrl.mode, "cycle");
  assert.ok(Math.abs(ctrl.sunDir.length() - 1.0) < 1e-5);
  assert.ok(ctrl.frontDayFactor > 0.99);

  // Advance half a cycle (30s with dt <= 0.25s clamp) -> opposite hemisphere (night on front)
  for (let i = 0; i < 120; i++) {
    ctrl.update(0.25);
  }
  assert.ok(Math.abs(ctrl.phase - 0.5) < 1e-4);
  assert.ok(Math.abs(ctrl.sunDir.length() - 1.0) < 1e-5);
  assert.ok(ctrl.frontDayFactor < 0.2, `Expected night on front hemisphere, got ${ctrl.frontDayFactor}`);

  // Mode cycling: cycle -> day -> sunset -> night -> cycle
  assert.equal(ctrl.cycleMode(), "day");
  assert.equal(ctrl.cycleMode(), "sunset");
  assert.equal(ctrl.cycleMode(), "night");
  assert.equal(ctrl.cycleMode(), "cycle");

  // Locked mode glides smoothly without snapping
  ctrl.setMode("day");
  const prevPhase = ctrl.phase;
  ctrl.update(0.05);
  const stepDelta = Math.abs(ctrl.phase - prevPhase);
  assert.ok(stepDelta > 0 && stepDelta < 0.2, `Locked mode should glide smoothly, delta=${stepDelta}`);

  const hemi = new THREE.HemisphereLight("#9dd0ff", "#25381c", 0.78);
  const rimLight = new THREE.DirectionalLight("#fff8eb", 1.65);
  const coolFill = new THREE.DirectionalLight("#60a5fa", 0.32);
  const bloomPass = { strength: 0.36 };

  for (let i = 0; i < 80; i++) ctrl.update(0.1);
  ctrl.applyToScene({ hemi, rimLight, coolFill, bloomPass });
  const dayHemiIntensity = hemi.intensity;
  const dayBloom = bloomPass.strength;

  ctrl.setMode("night");
  for (let i = 0; i < 80; i++) ctrl.update(0.1);
  ctrl.applyToScene({ hemi, rimLight, coolFill, bloomPass });
  const nightHemiIntensity = hemi.intensity;
  const nightBloom = bloomPass.strength;

  assert.ok(nightHemiIntensity < dayHemiIntensity, "Night hemi intensity should be lower than day");
  assert.ok(nightBloom > dayBloom, "Night bloom should lift slightly for constellation lantern glow");
  assert.ok(Number.isFinite(rimLight.position.x) && Number.isFinite(coolFill.position.z));
});

test("planet.update propagates sunDir to ocean, crater lake, atmosphere, and clouds", async () => {
  const { createPrimordialPlanet } = await import("../src/planet.js");
  const planet = createPrimordialPlanet([]);
  const customSun = new THREE.Vector3(-0.6, 0.4, -0.7).normalize();

  planet.update(2.5, [], customSun);

  const atmoSun = planet.atmosphereMesh.material.uniforms.uSunDir.value;
  const oceanSun = planet.oceanMesh.material.uniforms.uSunDir.value;
  const lakeSun = planet.craterLakeMesh.material.uniforms.uSunDir.value;
  assert.ok(atmoSun.distanceTo(customSun) < 1e-5);
  assert.ok(oceanSun.distanceTo(customSun) < 1e-5);
  assert.ok(lakeSun.distanceTo(customSun) < 1e-5);

  planet.dispose();
});

test("nocturnal volcano/broth lights, polar auroras, and forest fireflies respond to sunDir", async () => {
  const { CRATER_CENTER, PLANET_RADIUS, createPrimordialPlanet, sampleAuroraRarity } = await import("../src/planet.js");
  const planet = createPrimordialPlanet([]);
  const volcDir = planet.volcanoCenter;

  assert.ok(planet.volcanoNightLight?.isPointLight, "Expected volcanoNightLight PointLight");
  assert.ok(planet.brothNightLight?.isPointLight, "Expected brothNightLight PointLight");
  assert.ok(planet.auroraGroup && planet.auroraGroup.children.length === 4, "Expected 4 polar aurora curtains");
  assert.ok(planet.firefliesMesh?.isPoints, "Expected firefliesMesh Points");
  const ffCount = planet.firefliesMesh.geometry.attributes.position.count;
  assert.ok(ffCount > 40 && ffCount <= 98, `Expected clustered forest fireflies in (40, 98], got ${ffCount}`);

  // Ensure no RingGeometry or TorusGeometry in auroraGroup, and all vertices stay above clouds (>9.7) & inside atmosphere (<11.2)
  planet.auroraGroup.traverse((obj) => {
    if (obj.geometry) {
      assert.notEqual(obj.geometry.type, "RingGeometry");
      assert.notEqual(obj.geometry.type, "TorusGeometry");
      const posAttr = obj.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const r = Math.hypot(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
        assert.ok(r > PLANET_RADIUS + 9.7 && r < PLANET_RADIUS + 11.2, `Aurora vertex radius ${r} out of (37.7, 39.2)`);
      }
    }
  });

  // Verify aurora rarity is rare/intermittent (>70% absent over 110s cycle) and peaks during active window
  let zeroCount = 0;
  for (let t = 0; t < 110; t += 1) {
    if (sampleAuroraRarity(t) === 0) zeroCount++;
  }
  assert.ok(zeroCount / 110 > 0.70, `Expected auroras to be rare (>70% off), got ${zeroCount}/110`);
  assert.ok(sampleAuroraRarity(30) > 0.95, "Expected aurora active peak at t=30s");

  // Full day on volcano vs full night on volcano
  planet.update(1.5, [], volcDir.clone());
  const volcDayI = planet.volcanoNightLight.intensity;
  planet.update(1.5, [], volcDir.clone().negate());
  const volcNightI = planet.volcanoNightLight.intensity;
  assert.ok(volcNightI > volcDayI * 10.0, `Expected volcanoNightLight to brighten at night (${volcNightI} vs ${volcDayI})`);

  // Full day on broth vs full night on broth
  planet.update(1.5, [], CRATER_CENTER.clone());
  const brothDayI = planet.brothNightLight.intensity;
  planet.update(1.5, [], CRATER_CENTER.clone().negate());
  const brothNightI = planet.brothNightLight.intensity;
  assert.ok(brothNightI > 3.0 && brothDayI < 0.05, `Expected brothNightLight at night (${brothNightI}) and off in day (${brothDayI})`);

  // Aurora and firefly uniforms updated
  assert.ok(planet.auroraGroup.children[0].material.uniforms.uSunDir.value.distanceTo(CRATER_CENTER.clone().negate()) < 1e-5);
  assert.ok(planet.firefliesMesh.material.uniforms.uTime.value === 1.5);

  planet.dispose();
});
