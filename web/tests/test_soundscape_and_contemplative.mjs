import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");

test("computeSpatialMix responds accurately to ocean, sky wind, crater, and deep cosmos", async () => {
  const {
    CRATER_CENTER,
    PLANET_RADIUS,
    sampleCraterNormalizedDist,
    sampleTerrainHeight,
  } = await import("../src/planet.js");
  const { computeSpatialMix } = await import("../src/soundscape.js");

  // 1. Find an ocean direction
  let oceanDir = null;
  for (let i = 0; i < 400; i++) {
    const y = 1 - ((i + 0.5) / 400) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * 2.39996323;
    const d = new THREE.Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r).normalize();
    if (sampleTerrainHeight(d) < -0.22) {
      oceanDir = d;
      break;
    }
  }
  assert.ok(oceanDir, "Expected to find an ocean direction");

  const oceanMix = computeSpatialMix(oceanDir.clone().multiplyScalar(PLANET_RADIUS + 2.0), {
    planetRadius: PLANET_RADIUS,
    sampleTerrainHeight,
    sampleCraterNormalizedDist,
    cameraMode: "COMPANION",
    selectedRealm: "ocean",
    tourActive: false,
  });
  assert.ok(oceanMix.ocean > 0.75, `Expected high ocean gain near sea, got ${oceanMix.ocean}`);

  // 2. Sky-dinosaur altitude wind
  const skyMix = computeSpatialMix(oceanDir.clone().multiplyScalar(PLANET_RADIUS + 10.0), {
    planetRadius: PLANET_RADIUS,
    sampleTerrainHeight,
    sampleCraterNormalizedDist,
    cameraMode: "COMPANION",
    selectedRealm: "sky",
    tourActive: false,
  });
  assert.ok(skyMix.wind > 0.75, `Expected high wind gain at sky altitude, got ${skyMix.wind}`);

  // 3. Crater soup proximity
  const craterMix = computeSpatialMix(CRATER_CENTER.clone().multiplyScalar(PLANET_RADIUS + 4.0), {
    planetRadius: PLANET_RADIUS,
    sampleTerrainHeight,
    sampleCraterNormalizedDist,
    cameraMode: "CRATER",
    selectedRealm: null,
    tourActive: false,
  });
  assert.ok(craterMix.crater > 0.85, `Expected high crater gain in CRATER mode, got ${craterMix.crater}`);

  // 4. Deep cosmos orbit
  const cosmosMix = computeSpatialMix(new THREE.Vector3(0, 0, PLANET_RADIUS + 70.0), {
    planetRadius: PLANET_RADIUS,
    sampleTerrainHeight,
    sampleCraterNormalizedDist,
    cameraMode: "ORBIT",
    selectedRealm: null,
    tourActive: false,
  });
  assert.ok(cosmosMix.cosmos > 0.85, `Expected high cosmos gain in deep orbit, got ${cosmosMix.cosmos}`);
});

test("SpatialSoundscape smoothly ducks during Tour and restores afterward", async () => {
  const { PLANET_RADIUS, sampleCraterNormalizedDist, sampleTerrainHeight } = await import("../src/planet.js");
  const { SpatialSoundscape } = await import("../src/soundscape.js");

  const ss = new SpatialSoundscape({
    planetRadius: PLANET_RADIUS,
    sampleTerrainHeight,
    sampleCraterNormalizedDist,
  });

  const camPos = new THREE.Vector3(0, PLANET_RADIUS + 12, 0);
  for (let i = 0; i < 40; i++) {
    ss.update(0.05, camPos, { cameraMode: "COMPANION", selectedRealm: "sky", tourActive: true });
  }
  assert.ok(ss.tourDuckValue < 0.05, `Expected tourDuckValue to duck near 0 during tour, got ${ss.tourDuckValue}`);

  for (let i = 0; i < 40; i++) {
    ss.update(0.05, camPos, { cameraMode: "ORBIT", selectedRealm: null, tourActive: false });
  }
  assert.ok(ss.tourDuckValue > 0.95, `Expected tourDuckValue to restore near 1 after tour, got ${ss.tourDuckValue}`);

  ss.dispose();
});

test("SpatialSoundscape mute/unmute transitions and dispose work cleanly in headless Node", async () => {
  const { SpatialSoundscape } = await import("../src/soundscape.js");

  const events = [];
  const ss = new SpatialSoundscape({
    planetRadius: 22,
    onStateChange: (s) => events.push(s.muted),
  });

  assert.equal(ss.getStatus().muted, false);
  ss.setMuted(true);
  assert.equal(ss.getStatus().muted, true);
  ss.toggleMute();
  assert.equal(ss.getStatus().muted, false);
  assert.ok(events.includes(true) && events.includes(false));

  ss.dispose();
});

test("index.html and styles.css wire soundscape and contemplative mode cleanly without remote URLs", () => {
  const html = fs.readFileSync(path.join(WEB_ROOT, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(WEB_ROOT, "styles.css"), "utf8");

  assert.ok(html.includes('id="btn-sound"'), "Missing #btn-sound in index.html");
  assert.ok(html.includes('id="btn-contemplative"'), "Missing #btn-contemplative in index.html");
  assert.ok(html.includes('id="hud-contemplative-exit"'), "Missing #hud-contemplative-exit in index.html");
  assert.ok(css.includes("body.is-contemplative"), "Missing body.is-contemplative rules in styles.css");
  assert.ok(css.includes(".contemplative-exit.is-idle-hidden"), "Missing idle-hidden rule in styles.css");
  assert.ok(!/https?:\/\//i.test(html), "index.html must remain 100% offline");
  assert.ok(!/https?:\/\//i.test(css), "styles.css must remain 100% offline");
});
