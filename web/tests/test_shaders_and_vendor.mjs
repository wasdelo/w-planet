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

test("all shaders guard against NaN pow/normalize and main.js sanitizes HDR before UnrealBloomPass", async () => {
  const mats = await import("../src/shaders/elden_materials.js");
  const sanitize = mats.createHdrSanitizeShader();
  assert.ok(sanitize && sanitize.uniforms?.tDiffuse);
  assert.match(sanitize.vertexShader, /\bmain\s*\(/);
  assert.match(sanitize.fragmentShader, /clamp\(c\.r,\s*0\.0,\s*8\.0\)/);

  const shaderSrc = fs.readFileSync(path.join(ROOT, "web/src/shaders/elden_materials.js"), "utf-8");
  assert.doesNotMatch(shaderSrc, /\bpow\s*\(\s*1\.0\s*-/, "Unsafe pow(1.0 - ...) can emit NaN at grazing angles");
  assert.doesNotMatch(shaderSrc, /\bnormalize\s*\(\s*sunDir\s*\+\s*viewDir\s*\)/, "Unsafe normalize(sunDir + viewDir) can emit NaN opposite sun");
  assert.doesNotMatch(shaderSrc, /\bnormalize\s*\(\s*\(viewMatrix\s*\*/, "Unsafe normalize((viewMatrix * ...) can emit NaN on flat normal texels");

  const mainSrc = fs.readFileSync(path.join(ROOT, "web/src/main.js"), "utf-8");
  const sanitizeIdx = mainSrc.indexOf("createHdrSanitizeShader");
  const bloomIdx = mainSrc.indexOf("new UnrealBloomPass");
  assert.ok(sanitizeIdx !== -1 && bloomIdx !== -1 && sanitizeIdx < bloomIdx, "sanitizePass must be added before UnrealBloomPass");

  // Every ShaderMaterial that calls eldenSafe* must define it in that shader stage
  const matFactories = [
    mats.createEldenShellMaterial({}),
    mats.createDorsalFilamentsMaterial({}),
    mats.createCoreStarMaterial(),
    mats.createOceanMaterial(),
    mats.createOpenOceanWaveMaterial(),
    mats.createCraterLakeMaterial(),
    mats.createAtmosphereMaterial(),
    mats.createPolarAuroraMaterial(),
    mats.createForestFireflyMaterial(),
    mats.createSporeCloudMaterial(),
    mats.createGalacticNebulaMaterial(),
    mats.createGalacticStarMaterial(),
  ];
  for (const m of matFactories) {
    for (const src of [m.vertexShader, m.fragmentShader]) {
      if (/eldenSafeNormalize\s*\(/.test(src)) {
        assert.match(src, /vec3\s+eldenSafeNormalize\s*\(/, "Shader calls eldenSafeNormalize without defining SAFE_MATH_GLSL");
      }
      if (/eldenSafePow\s*\(/.test(src)) {
        assert.match(src, /float\s+eldenSafePow\s*\(/, "Shader calls eldenSafePow without defining SAFE_MATH_GLSL");
      }
    }
  }
});
