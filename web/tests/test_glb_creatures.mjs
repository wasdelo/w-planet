import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function buildTestGlbArrayBuffer() {
  // Construct an oversized [200 x 120 x 500] off-center box prism with normals, UVs, and a drifting root animation clip
  const box = new THREE.BoxGeometry(200, 120, 500, 2, 2, 8);
  const nonIdx = box.toNonIndexed();
  const posAttr = nonIdx.attributes.position;
  const normAttr = nonIdx.attributes.normal;
  const uvAttr = nonIdx.attributes.uv;
  const vCount = posAttr.count;

  // Shift geometry off-center in local space to test centering + grounding
  const positions = new Float32Array(vCount * 3);
  const normals = new Float32Array(normAttr.array);
  const uvs = new Float32Array(uvAttr.array);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < vCount; i++) {
    const x = posAttr.getX(i) + 45;
    const y = posAttr.getY(i) - 30;
    const z = posAttr.getZ(i) + 110;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  // Root-motion translation track: drifts +300 in X and +500 in Z while bobbing +-10 in Y
  const animTimes = new Float32Array([0.0, 0.5, 1.0]);
  const animTrans = new Float32Array([
    0, 0, 0,
    150, 10, 250,
    300, 0, 500,
  ]);

  const posBytes = positions.byteLength;
  const normBytes = normals.byteLength;
  const uvBytes = uvs.byteLength;
  const timeBytes = animTimes.byteLength;
  const transBytes = animTrans.byteLength;
  const rawBinLen = posBytes + normBytes + uvBytes + timeBytes + transBytes;
  const binPadLen = (rawBinLen + 3) & ~3;
  const binBuf = new Uint8Array(binPadLen);
  let offset = 0;
  binBuf.set(new Uint8Array(positions.buffer), offset); const posOff = offset; offset += posBytes;
  binBuf.set(new Uint8Array(normals.buffer), offset); const normOff = offset; offset += normBytes;
  binBuf.set(new Uint8Array(uvs.buffer), offset); const uvOff = offset; offset += uvBytes;
  binBuf.set(new Uint8Array(animTimes.buffer), offset); const timeOff = offset; offset += timeBytes;
  binBuf.set(new Uint8Array(animTrans.buffer), offset); const transOff = offset;

  const gltfJson = {
    asset: { version: "2.0", generator: "primordial-test" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "Root", mesh: 0 }],
    meshes: [
      {
        name: "DinoBody",
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
            material: 0,
          },
        ],
      },
    ],
    materials: [
      {
        name: "DinoSkin",
        pbrMetallicRoughness: {
          baseColorFactor: [0.35, 0.28, 0.22, 1.0],
          metallicFactor: 0.05,
          roughnessFactor: 0.65,
        },
      },
    ],
    animations: [
      {
        name: "WalkLoop",
        samplers: [{ input: 3, output: 4, interpolation: "LINEAR" }],
        channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
      },
    ],
    buffers: [{ byteLength: binPadLen }],
    bufferViews: [
      { buffer: 0, byteOffset: posOff, byteLength: posBytes },
      { buffer: 0, byteOffset: normOff, byteLength: normBytes },
      { buffer: 0, byteOffset: uvOff, byteLength: uvBytes },
      { buffer: 0, byteOffset: timeOff, byteLength: timeBytes },
      { buffer: 0, byteOffset: transOff, byteLength: transBytes },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: vCount, type: "VEC3", min: [minX, minY, minZ], max: [maxX, maxY, maxZ] },
      { bufferView: 1, componentType: 5126, count: vCount, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: vCount, type: "VEC2" },
      { bufferView: 3, componentType: 5126, count: 3, type: "SCALAR", min: [0.0], max: [1.0] },
      { bufferView: 4, componentType: 5126, count: 3, type: "VEC3" },
    ],
  };

  const jsonText = JSON.stringify(gltfJson);
  const jsonBytesRaw = Buffer.from(jsonText, "utf8");
  const jsonPadLen = (jsonBytesRaw.length + 3) & ~3;
  const totalLen = 12 + 8 + jsonPadLen + 8 + binPadLen;

  const out = new ArrayBuffer(totalLen);
  const view = new DataView(out);
  const bytes = new Uint8Array(out);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLen, true);
  view.setUint32(12, jsonPadLen, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(jsonBytesRaw, 20);
  for (let i = 20 + jsonBytesRaw.length; i < 20 + jsonPadLen; i++) bytes[i] = 0x20;
  const binChunkStart = 20 + jsonPadLen;
  view.setUint32(binChunkStart, binPadLen, true);
  view.setUint32(binChunkStart + 4, 0x004e4942, true);
  bytes.set(binBuf, binChunkStart + 8);

  box.dispose();
  nonIdx.dispose();
  return out;
}

test("vendored offline GLTF, Draco, Meshopt, and SkeletonUtils exist", () => {
  const required = [
    "web/vendor/jsm/loaders/GLTFLoader.js",
    "web/vendor/jsm/loaders/DRACOLoader.js",
    "web/vendor/jsm/utils/SkeletonUtils.js",
    "web/vendor/jsm/libs/meshopt_decoder.module.js",
    "web/vendor/draco/draco_decoder.wasm",
    "web/vendor/draco/draco_wasm_wrapper.js",
  ];
  for (const rel of required) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing offline loader asset: ${rel}`);
  }
});

test("photoreal translucent Elden GLB material injects GLSL uniforms and preserves maps", async () => {
  const mats = await import("../src/shaders/elden_materials.js");
  assert.equal(typeof mats.createPhotorealEldenGlbMaterial, "function");

  const normalTex = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  const albedoTex = new THREE.DataTexture(new Uint8Array([90, 60, 40, 255]), 1, 1);
  const srcMat = new THREE.MeshStandardMaterial({ normalMap: normalTex, map: albedoTex });

  const eldenGlbMat = mats.createPhotorealEldenGlbMaterial(
    srcMat,
    {
      color: { hex: "#38bdf8", rim_hex: "#f5c85c" },
      value: { mastery_score: 0.8 },
      grain: { internal_density: 0.65 },
      orientation: { vitality: 0.7, flow_angle_deg: 67.5 },
    },
    { swimWaveAmp: 0.08, bodyLen: 4.1, gaitSpeed: 2.2 }
  );

  assert.equal(eldenGlbMat.transparent, true);
  assert.equal(eldenGlbMat.depthWrite, false);
  assert.equal(eldenGlbMat.side, THREE.DoubleSide);
  assert.equal(eldenGlbMat.normalMap, normalTex);
  assert.equal(eldenGlbMat.map, albedoTex);

  const mockShader = {
    uniforms: {},
    vertexShader: "#include <common>\nvoid main() {\n#include <begin_vertex>\n#include <project_vertex>\n}",
    fragmentShader: "#include <common>\nvoid main() {\nvec3 outgoingLight = vec3(0.5);\n#include <opaque_fragment>\n}",
  };
  eldenGlbMat.onBeforeCompile(mockShader, null);

  for (const u of ["uTime", "uBaseColor", "uRimColor", "uMasteryValue", "uGrainDensity", "uFlowAngle", "uFocusFade", "uSwimWaveAmp"]) {
    assert.ok(u in mockShader.uniforms, `Missing injected uniform ${u}`);
  }
  assert.match(mockShader.vertexShader, /vEldenLocalPos/);
  assert.match(mockShader.fragmentShader, /fbm3D/);
  assert.doesNotMatch(mockShader.fragmentShader, /#include <opaque_fragment>/);
  assert.doesNotMatch(mockShader.fragmentShader, /\bfloat\s+radiance\b/);

  mats.updateEldenMaterialUniforms(eldenGlbMat, 5.25, 0.18);
  assert.equal(eldenGlbMat.userData.eldenUniforms.uTime.value, 5.25);
  assert.equal(eldenGlbMat.userData.eldenUniforms.uFocusFade.value, 0.18);

  normalTex.dispose();
  albedoTex.dispose();
  srcMat.dispose();
  eldenGlbMat.dispose();
});

test("glb_loader normalizes giant off-center GLB, strips root drift, and extracts medial spine", async () => {
  const { parseGlbBuffer, prepareNormalizedGlbInstance } = await import("../src/creatures/glb_loader.js");
  const { getSpeciesProfile } = await import("../src/creatures/species_profiles.js");

  const glbBuf = buildTestGlbArrayBuffer();
  const gltf = await parseGlbBuffer(glbBuf);
  assert.ok(gltf && gltf.scene);
  assert.equal(gltf.animations.length, 1);

  const profile = getSpeciesProfile("trex");
  const prepared = prepareNormalizedGlbInstance(gltf, profile, { yawOffset: 0 });
  assert.ok(prepared.normGroup);
  assert.ok(prepared.mixer);
  assert.ok(Array.isArray(prepared.medialSpine) && prepared.medialSpine.length === 56);

  const box = new THREE.Box3().setFromObject(prepared.normGroup);
  const size = new THREE.Vector3();
  box.getSize(size);
  assert.ok(Math.abs(size.z - profile.length) < 0.25, `Expected normalized length ~${profile.length}, got ${size.z}`);
  assert.ok(box.min.y >= -0.08 && box.min.y <= 0.08, `Expected grounded feet y~0, got ${box.min.y}`);

  // Verify root horizontal drift was stripped while advancing mixer
  prepared.mixer.update(0.95);
  prepared.normGroup.updateMatrixWorld(true);
  const rootNode = prepared.clonedScene.getObjectByName("Root");
  assert.ok(rootNode);
  assert.ok(Math.abs(rootNode.position.x) < 1e-4 && Math.abs(rootNode.position.z) < 1e-4, `Root drift not stripped: ${rootNode.position.toArray()}`);

  for (const seg of prepared.medialSpine) {
    assert.ok(Number.isFinite(seg.pos.x) && Number.isFinite(seg.pos.y) && Number.isFinite(seg.pos.z));
    assert.ok(Number.isFinite(seg.radius) && seg.radius > 0.04, `Invalid spine radius ${seg.radius}`);
  }
});

test("CreatureActor upgrades from fallback to GLB template with enclosed stars", async () => {
  const { parseGlbBuffer } = await import("../src/creatures/glb_loader.js");
  const { CreatureActor } = await import("../src/creatures/creature_actor.js");

  const gltf = await parseGlbBuffer(buildTestGlbArrayBuffer());
  const actor = new CreatureActor({
    id: "c-trex",
    title: "Test T-Rex",
    realm: "land",
    species: "trex",
    species_label: "Tyrannosaurus rex",
    is_carnivore: true,
    bertin: {
      position: { realm: "land", transversality: 0.5 },
      size: { concept_count: 8, scale_factor: 1.0 },
      shape: { species: "trex" },
      color: { domain: "AI", hex: "#38bdf8", rim_hex: "#bae6fd" },
      value: { mastery_score: 0.78 },
      grain: { internal_density: 0.52 },
      orientation: { vitality: 0.7, flow_angle_deg: 67.5 },
    },
    stars: Array.from({ length: 8 }, (_, i) => ({
      id: `s-${i}`,
      label: `Star ${i}`,
      is_core_hub: i === 0,
      spine_t: i === 0 ? 0.42 : 0.14 + (i / 8) * 0.72,
      radial_r: i === 0 ? 0.0 : 0.48,
      radial_angle: i * 1.9,
      obsidian_url: "obsidian://open?vault=SB&file=Note",
    })),
    internal_links: [["s-0", "s-1"], ["s-0", "s-2"]],
  });

  assert.equal(actor.isGlbActive, false);
  actor.applyGlbTemplate(gltf);
  assert.equal(actor.isGlbActive, true);
  assert.ok(actor.getHitMeshes().length >= 1);
  for (const m of actor.getHitMeshes()) {
    assert.equal(m.userData.creatureId, "c-trex");
    assert.equal(m.material.transparent, true);
    assert.equal(m.material.depthWrite, false);
  }

  actor.updateAnimation(0.1, 1.2, 0.35);
  const tmpPos = new THREE.Vector3();
  const frames = actor.currentSpineFrames;
  const vr = frames.validRange || { minT: 0.18, maxT: 0.78 };
  for (const st of actor.data.stars) {
    assert.ok(actor.constellation.getStarLocalPosition(st.id, tmpPos));
    const mappedT = vr.minT + st.spine_t * (vr.maxT - vr.minT);
    const idx = Math.min(frames.length - 1, Math.max(0, Math.round(mappedT * (frames.length - 1))));
    const seg = frames[idx];
    const d = tmpPos.distanceTo(seg.pos);
    const maxR = Math.max(seg.rx ?? seg.radius, seg.ry ?? seg.radius);
    assert.ok(d <= maxR * 0.96 + 1e-4, `GLB star ${st.id} escaped spine radius (${d} > ${maxR})`);
  }
  actor.dispose();
});

test("real dinosaur GLB models keep all concept stars strictly inside their body volume", async () => {
  const { parseGlbBuffer } = await import("../src/creatures/glb_loader.js");
  const { CreatureActor } = await import("../src/creatures/creature_actor.js");

  const speciesList = ["trex", "pteranodon", "mosasaurus", "brachiosaurus"];
  for (const sp of speciesList) {
    const glbPath = path.join(ROOT, "web", "assets", "models", `${sp}.glb`);
    assert.ok(fs.existsSync(glbPath), `Missing dinosaur GLB: ${glbPath}`);
    const raw = fs.readFileSync(glbPath);
    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    let gltf;
    try {
      gltf = await parseGlbBuffer(ab);
    } catch {
      // Skip if a specific GLB requires browser Draco WASM decoder in Node
      continue;
    }

    const actor = new CreatureActor({
      id: `real-${sp}`,
      title: `Real ${sp}`,
      realm: sp === "pteranodon" ? "sky" : sp === "mosasaurus" ? "ocean" : "land",
      species: sp,
      species_label: sp,
      is_carnivore: sp !== "brachiosaurus",
      bertin: {
        position: { realm: "land", transversality: 0.5 },
        size: { concept_count: 10, scale_factor: 1.0 },
        shape: { species: sp },
        color: { domain: "AI", hex: "#38bdf8", rim_hex: "#bae6fd" },
        value: { mastery_score: 0.78 },
        grain: { internal_density: 0.52 },
        orientation: { vitality: 0.7, flow_angle_deg: 67.5 },
      },
      stars: Array.from({ length: 10 }, (_, i) => ({
        id: `s-${i}`,
        label: `Star ${i}`,
        is_core_hub: i === 0,
        spine_t: i === 0 ? 0.42 : 0.18 + (i / 10) * 0.60,
        radial_r: i === 0 ? 0.0 : 0.68,
        radial_angle: i * 1.9,
        obsidian_url: "obsidian://open?vault=SB&file=Note",
      })),
      internal_links: [["s-0", "s-1"], ["s-0", "s-2"]],
    });

    actor.applyGlbTemplate(gltf);
    assert.equal(actor.dorsalCrestMesh, undefined, `${sp} must have zero dorsal crest mesh`);
    actor.updateAnimation(0.05, 0.8, 0.5);

    const glbBox = new THREE.Box3().setFromObject(actor.glbRoot);
    const frames = actor.currentSpineFrames;
    const vr = frames.validRange || { minT: 0.18, maxT: 0.78 };
    const tmpPos = new THREE.Vector3();

    for (const st of actor.data.stars) {
      assert.ok(actor.constellation.getStarLocalPosition(st.id, tmpPos));
      assert.ok(glbBox.containsPoint(tmpPos), `${sp} star ${st.id} outside glbBox`);
      const mappedT = vr.minT + st.spine_t * (vr.maxT - vr.minT);
      const idx = Math.min(frames.length - 1, Math.max(0, Math.round(mappedT * (frames.length - 1))));
      const seg = frames[idx];
      const d = tmpPos.distanceTo(seg.pos);
      const maxR = Math.max(seg.rx ?? seg.radius, seg.ry ?? seg.radius);
      assert.ok(d <= maxR * 0.96 + 1e-4, `${sp} star ${st.id} escaped slice radius (${d} > ${maxR})`);
    }
    actor.dispose();
  }
});

test("pteranodon wing flapping is slowed down by 30% (0.7x) for GLB and fallback", async () => {
  const { SPECIES_GLB_CONFIG, parseGlbBuffer } = await import("../src/creatures/glb_loader.js");
  const { SPECIES_PROFILES } = await import("../src/creatures/species_profiles.js");
  const { CreatureActor } = await import("../src/creatures/creature_actor.js");

  assert.equal(SPECIES_GLB_CONFIG.pteranodon.animTimeScale, 0.7);
  assert.equal(SPECIES_PROFILES.pteranodon.gaitSpeed, 1.96);

  const gltf = await parseGlbBuffer(buildTestGlbArrayBuffer());
  const actor = new CreatureActor({
    id: "c-ptero-speed",
    title: "Test Pteranodon",
    realm: "sky",
    species: "pteranodon",
    species_label: "Pteranodon",
    is_carnivore: true,
    bertin: {
      position: { realm: "sky", transversality: 0.5 },
      size: { concept_count: 6, scale_factor: 1.0 },
      shape: { species: "pteranodon" },
      color: { domain: "AI", hex: "#38bdf8", rim_hex: "#bae6fd" },
      value: { mastery_score: 0.7 },
      grain: { internal_density: 0.45 },
      orientation: { vitality: 0.7, flow_angle_deg: 45 },
    },
    stars: [
      { id: "ps-0", label: "Hub", is_core_hub: true, spine_t: 0.42, radial_r: 0, radial_angle: 0, obsidian_url: "obsidian://open?vault=SB&file=A" },
    ],
    internal_links: [],
  });
  actor.applyGlbTemplate(gltf);
  assert.equal(actor.glbMixer.timeScale, 0.7);
  actor.dispose();
});

test("stegosaurus disables combat clip and selectBestAnimationClip avoids attack/whip clips", async () => {
  const { SPECIES_GLB_CONFIG, selectBestAnimationClip, prepareNormalizedGlbInstance, parseGlbBuffer } = await import(
    "../src/creatures/glb_loader.js"
  );
  const { getSpeciesProfile } = await import("../src/creatures/species_profiles.js");

  assert.equal(SPECIES_GLB_CONFIG.stegosaurus.disableClip, true);

  const gltf = await parseGlbBuffer(buildTestGlbArrayBuffer());
  const stegoPrepared = prepareNormalizedGlbInstance(gltf, getSpeciesProfile("stegosaurus"));
  assert.equal(stegoPrepared.hasAnimation, false);
  assert.equal(stegoPrepared.hasIdleClip, false);

  const fakeClips = [
    new THREE.AnimationClip("Tail_Whip_Attack", 2.0, []),
    new THREE.AnimationClip("01_Bite", 1.5, []),
    new THREE.AnimationClip("Walk_Calm", 3.0, []),
  ];
  const chosen = selectBestAnimationClip(fakeClips, "land");
  assert.equal(chosen.name, "Walk_Calm");
});

test("constellation stars track animated skinned spine bone and stay inside deformed mesh", async () => {
  const { CreatureActor } = await import("../src/creatures/creature_actor.js");

  // Build a box [1.2 x 1.0 x 3.6] skinned to a single spine bone that rotates 40° in Y and translates +0.6 in X
  const box = new THREE.BoxGeometry(1.2, 1.0, 3.6, 2, 2, 6);
  const posAttr = box.attributes.position;
  const vCount = posAttr.count;
  const skinIndices = new Uint16Array(vCount * 4);
  const skinWeights = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    skinIndices[i * 4] = 0;
    skinWeights[i * 4] = 1.0;
  }
  box.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4));
  box.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4));

  const rootBone = new THREE.Bone();
  rootBone.name = "Spine_Torso";
  const skeleton = new THREE.Skeleton([rootBone]);
  const skinned = new THREE.SkinnedMesh(box, new THREE.MeshStandardMaterial());
  skinned.add(rootBone);
  skinned.bind(skeleton);

  const scene = new THREE.Group();
  scene.add(skinned);

  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(40));
  const clip = new THREE.AnimationClip("Walk_Spine", 1.0, [
    new THREE.QuaternionKeyframeTrack(
      "Spine_Torso.quaternion",
      [0, 0.5, 1.0],
      [q0.x, q0.y, q0.z, q0.w, q1.x, q1.y, q1.z, q1.w, q0.x, q0.y, q0.z, q0.w]
    ),
    new THREE.VectorKeyframeTrack("Spine_Torso.position", [0, 0.5, 1.0], [0, 0, 0, 0.6, 0.15, 0, 0, 0, 0]),
  ]);

  const actor = new CreatureActor({
    id: "c-skinned-track",
    title: "Skinned Dino",
    realm: "land",
    species: "ankylosaurus",
    species_label: "Ankylosaurus",
    is_carnivore: false,
    bertin: {
      position: { realm: "land", transversality: 0.4 },
      size: { concept_count: 6, scale_factor: 1.0 },
      shape: { species: "ankylosaurus" },
      color: { domain: "Test", hex: "#38bdf8", rim_hex: "#bae6fd" },
      value: { mastery_score: 0.7 },
      grain: { internal_density: 0.5 },
      orientation: { vitality: 0.7, flow_angle_deg: 45 },
    },
    stars: Array.from({ length: 6 }, (_, i) => ({
      id: `sk-${i}`,
      label: `Star ${i}`,
      is_core_hub: i === 0,
      spine_t: i === 0 ? 0.45 : 0.15 + (i / 6) * 0.7,
      radial_r: i === 0 ? 0.0 : 0.55,
      radial_angle: i * 1.4,
      obsidian_url: "obsidian://open?vault=SB&file=Note",
    })),
    internal_links: [["sk-0", "sk-1"]],
  });

  actor.applyGlbTemplate({ scene, animations: [clip] });
  assert.ok(actor.glbBoundBones.length >= 1, "Expected spine frames to bind to skeleton bones");

  const worldPos = new THREE.Vector3();
  const invRoot = new THREE.Matrix4();
  const localInGlb = new THREE.Vector3();
  const invBone = new THREE.Matrix4();
  const localInBone = new THREE.Vector3();
  const meshBox = new THREE.Box3().setFromBufferAttribute(posAttr);
  // Expand slightly by half-star margin? No, stars must be strictly inside the deformed mesh box
  const prevPositions = new Map();

  for (const t of [0.0, 0.25, 0.5, 0.75]) {
    actor.glbMixer.setTime(t);
    actor.updateAnimation(0.0, t, 0.5);
    actor.group.updateMatrixWorld(true);
    invRoot.copy(actor.glbRoot.matrixWorld).invert();

    const boneObj = actor.glbBoundBones[0].bone;
    invBone.copy(boneObj.matrixWorld).invert();

    for (const st of actor.data.stars) {
      assert.ok(actor.constellation.getStarWorldPosition(st.id, worldPos));
      localInBone.copy(worldPos).applyMatrix4(invBone);
      assert.ok(
        meshBox.containsPoint(localInBone),
        `Star ${st.id} at t=${t} escaped deformed skinned mesh (${localInBone.x.toFixed(3)}, ${localInBone.y.toFixed(3)}, ${localInBone.z.toFixed(3)})`
      );
      localInGlb.copy(worldPos).applyMatrix4(invRoot);
      if (t === 0.0) {
        prevPositions.set(st.id, localInGlb.clone());
      } else if (t === 0.5) {
        const moved = localInGlb.distanceTo(prevPositions.get(st.id));
        assert.ok(moved > 0.1, `Star ${st.id} failed to follow animated bone (moved=${moved.toFixed(4)})`);
      }
    }
  }
  actor.dispose();
});
