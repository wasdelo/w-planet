import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("vendor and offline html contain no remote urls", () => {
  const required = [
    "web/vendor/three.module.min.js",
    "web/vendor/jsm/postprocessing/EffectComposer.js",
    "web/vendor/jsm/postprocessing/RenderPass.js",
    "web/vendor/jsm/postprocessing/UnrealBloomPass.js",
    "web/vendor/jsm/postprocessing/OutputPass.js",
    "web/vendor/jsm/controls/OrbitControls.js",
  ];
  for (const rel of required) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing vendored file: ${rel}`);
  }

  const html = fs.readFileSync(path.join(ROOT, "web/index.html"), "utf-8");
  assert.match(html, /"three"\s*:\s*"\/vendor\/three\.module\.min\.js"/);
  assert.doesNotMatch(html, /https?:\/\//i);
});

test("elden materials export valid uniforms and glsl", async () => {
  const mats = await import("../src/shaders/elden_materials.js");
  const sampleBertin = {
    color: { hex: "#38bdf8", rim_hex: "#bae6fd", is_hybrid_gold: false },
    value: { mastery_score: 0.72 },
    grain: { internal_density: 0.55 },
    orientation: { crest_angle_deg: 62.0 },
  };

  const shellMat = mats.createEldenShellMaterial(sampleBertin);
  assert.equal(shellMat.transparent, true);
  assert.equal(shellMat.depthWrite, false);
  assert.match(shellMat.vertexShader, /\bmain\s*\(/);
  assert.match(shellMat.fragmentShader, /\bmain\s*\(/);

  for (const uName of ["uTime", "uBaseColor", "uRimColor", "uMasteryValue", "uGrainDensity", "uFocusFade"]) {
    assert.ok(uName in shellMat.uniforms, `Missing uniform ${uName}`);
  }

  mats.updateEldenMaterialUniforms(shellMat, 3.5, 0.22);
  assert.equal(shellMat.uniforms.uTime.value, 3.5);
  assert.equal(shellMat.uniforms.uFocusFade.value, 0.22);

  const filMat = mats.createDorsalFilamentsMaterial(sampleBertin);
  const starMat = mats.createCoreStarMaterial("#ffd780");
  const oceanMat = mats.createOceanMaterial();
  const lakeMat = mats.createCraterLakeMaterial();
  const atmoMat = mats.createAtmosphereMaterial();
  assert.ok(
    filMat.isShaderMaterial &&
      starMat.isShaderMaterial &&
      oceanMat.isShaderMaterial &&
      lakeMat.isShaderMaterial &&
      atmoMat.isShaderMaterial
  );
  assert.match(lakeMat.vertexShader, /aLakeDepth/);
  assert.match(lakeMat.vertexShader, /uMicrobePos/);
  assert.match(lakeMat.fragmentShader, /vLakeDepth/);
  assert.match(lakeMat.fragmentShader, /uMicrobePos/);
  assert.match(lakeMat.fragmentShader, /uMicrobeFwd/);
  assert.equal(lakeMat.uniforms.uMicrobePos.value.length, 12);
  assert.equal(lakeMat.uniforms.uMicrobeFwd.value.length, 12);
  assert.ok("uTime" in lakeMat.uniforms && "uSunDir" in lakeMat.uniforms);
  assert.match(oceanMat.vertexShader, /uTime/);
  assert.match(oceanMat.vertexShader, /vWaveHeight/);
  assert.match(oceanMat.vertexShader, /vWakeHeight/);
  assert.match(oceanMat.vertexShader, /uSwimmerPos/);
  assert.match(oceanMat.fragmentShader, /uSwimmerPos/);
  assert.match(oceanMat.fragmentShader, /uSwimmerFwd/);
  assert.equal(oceanMat.uniforms.uSwimmerPos.value.length, 8);
  assert.equal(oceanMat.uniforms.uSwimmerFwd.value.length, 8);
});
