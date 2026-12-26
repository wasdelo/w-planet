import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  CloudWeatherSystem,
  WEATHER_TYPES,
  computeLightningFlashEnvelope,
  computeRainCoreAngularRadius,
  pickWeatherEventType,
} from "../src/cloud_weather.js";

function makeSpots() {
  return [
    { dir: new THREE.Vector3(0, 1, 0), radius: 36, scale: 1.0 },
    { dir: new THREE.Vector3(1, 0, 0), radius: 36.5, scale: 1.2 },
    { dir: new THREE.Vector3(0, 0, 1), radius: 35.8, scale: 0.9 },
  ];
}

test("pickWeatherEventType distributes across rain, lightning, and combined", () => {
  assert.equal(pickWeatherEventType(0.0), "rain");
  assert.equal(pickWeatherEventType(0.39), "rain");
  assert.equal(pickWeatherEventType(0.40), "lightning");
  assert.equal(pickWeatherEventType(0.69), "lightning");
  assert.equal(pickWeatherEventType(0.70), "combined");
  assert.equal(pickWeatherEventType(0.99), "combined");
  assert.deepEqual(WEATHER_TYPES, ["rain", "lightning", "combined"]);
});

test("computeLightningFlashEnvelope returns 0 outside [0,1] and double-flickers inside", () => {
  assert.equal(computeLightningFlashEnvelope(-0.1), 0);
  assert.equal(computeLightningFlashEnvelope(1.1), 0);
  assert.equal(computeLightningFlashEnvelope(0.05), 1.0);
  assert.equal(computeLightningFlashEnvelope(0.25), 0.25);
  assert.equal(computeLightningFlashEnvelope(0.38), 0.85);
  assert.ok(computeLightningFlashEnvelope(0.95) < 0.15);
});

test("CloudWeatherSystem starts calm, respects low-frequency cooldown, and returns to calm", () => {
  const cloudGroup = new THREE.Group();
  const spots = makeSpots();
  const sys = new CloudWeatherSystem({
    cloudGroup,
    cloudSpots: spots,
    planetRadius: 28,
    terrainAmp: 2.8,
    sampleTerrainHeight: () => 0.2,
  });

  // Starts calm
  let st = sys.getWeatherState();
  assert.equal(st.active, false);
  assert.equal(st.rainIntensity, 0);
  assert.equal(st.flashIntensity, 0);

  // Small step stays calm (low-frequency cooldown is >= 5s)
  sys.update(0.1, 0.1);
  assert.equal(sys.getWeatherState().active, false);

  // Advance past initial cooldown -> activates exactly 1 cloud
  for (let i = 0; i < 110; i++) {
    sys.update(0.1, i * 0.1);
    if (sys.getWeatherState().active) break;
  }
  st = sys.getWeatherState();
  assert.equal(st.active, true);
  assert.ok(st.cloudIndex >= 0 && st.cloudIndex < spots.length);
  assert.ok(WEATHER_TYPES.includes(st.type));

  // Advance through event duration -> returns to calm
  for (let i = 0; i < 120; i++) {
    sys.update(0.1, 12 + i * 0.1);
    if (!sys.getWeatherState().active) break;
  }
  st = sys.getWeatherState();
  assert.equal(st.active, false);
  assert.equal(st.rainIntensity, 0);
  assert.equal(st.flashIntensity, 0);

  sys.dispose();
});

test("CloudWeatherSystem triggerNow supports rain, lightning, combined, and material tinting", () => {
  const cloudGroup = new THREE.Group();
  const spots = makeSpots();
  const sys = new CloudWeatherSystem({
    cloudGroup,
    cloudSpots: spots,
    planetRadius: 28,
    terrainAmp: 2.8,
    sampleTerrainHeight: () => 0.15,
  });

  const mats = spots.map(() => [
    new THREE.MeshStandardMaterial({ color: "#f8fafc" }),
  ]);
  const baseR = mats[0][0].color.r;
  sys.setCloudMaterials(mats);

  // 1. Rain mode
  assert.equal(sys.triggerNow("rain", 0), true);
  for (let i = 0; i < 15; i++) sys.update(0.1, i * 0.1);
  let st = sys.getWeatherState();
  assert.equal(st.active, true);
  assert.equal(st.type, "rain");
  assert.ok(st.rainIntensity > 0.8);
  assert.equal(st.flashIntensity, 0);
  assert.ok(mats[0][0].color.r < baseR * 0.85); // darkened storm cloud
  assert.ok(Math.abs(mats[1][0].color.r - baseR) < 1e-5); // unaffected cloud

  // 2. Lightning mode
  assert.equal(sys.triggerNow("lightning", 1), true);
  let sawFlashTrigger = false;
  let sawFlashIntensity = false;
  for (let i = 0; i < 10; i++) {
    sys.update(0.05, 2 + i * 0.05);
    const s = sys.getWeatherState();
    if (s.flashJustTriggered) sawFlashTrigger = true;
    if (s.flashIntensity > 0.5) sawFlashIntensity = true;
  }
  assert.equal(sawFlashTrigger, true);
  assert.equal(sawFlashIntensity, true);
  assert.ok(Math.abs(mats[0][0].color.r - baseR) < 1e-5); // previous cloud restored

  // 3. Combined mode
  assert.equal(sys.triggerNow("combined", 2), true);
  let sawCombinedRain = false;
  let sawCombinedFlash = false;
  for (let i = 0; i < 45; i++) {
    sys.update(0.1, 4 + i * 0.1);
    const s = sys.getWeatherState();
    if (s.rainIntensity > 0.5) sawCombinedRain = true;
    if (s.flashIntensity > 0.1) sawCombinedFlash = true;
  }
  assert.equal(sawCombinedRain, true);
  assert.equal(sawCombinedFlash, true);
  assert.ok(sys.getWeatherState().worldPos.length() > 30);

  sys.dispose();
  for (const arr of mats) {
    for (const m of arr) m.dispose();
  }
});

test("rain drops stay sparse and strictly within central core of active cloud", () => {
  const cloudGroup = new THREE.Group();
  const spots = [
    {
      dir: new THREE.Vector3(0, 1, 0),
      radius: 36,
      scale: 1.35,
      scaleVec: [1.4, 0.9, 1.3],
      formationType: "large",
    },
    {
      dir: new THREE.Vector3(1, 0, 0),
      radius: 35.5,
      scale: 1.15,
      formationType: "cluster",
      subClouds: [{ scaleVec: [0.68, 0.58, 0.65] }],
    },
  ];
  const sys = new CloudWeatherSystem({
    cloudGroup,
    cloudSpots: spots,
    planetRadius: 28,
    terrainAmp: 2.8,
    sampleTerrainHeight: () => 0.15,
  });

  for (let idx = 0; idx < spots.length; idx++) {
    const spot = spots[idx];
    const maxAngle = computeRainCoreAngularRadius(spot);
    assert.ok(maxAngle > 0.01 && maxAngle <= 0.052);
    sys.triggerNow("rain", idx);

    let peakActiveDrops = 0;
    for (let step = 0; step < 30; step++) {
      sys.update(0.05, step * 0.05);
      let activeDrops = 0;
      for (const d of sys._drops) {
        if (!d.active) continue;
        activeDrops++;
        const ang = Math.acos(Math.max(-1, Math.min(1, d.dir.dot(spot.dir))));
        assert.ok(ang <= maxAngle + 1e-4, `Drop angle ${ang} exceeded core radius ${maxAngle}`);
      }
      peakActiveDrops = Math.max(peakActiveDrops, activeDrops);
    }
    assert.ok(peakActiveDrops > 0 && peakActiveDrops <= 34, `Unexpected active drop count: ${peakActiveDrops}`);
  }

  sys.dispose();
});
