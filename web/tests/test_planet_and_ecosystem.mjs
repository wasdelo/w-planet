import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");

function makeCreature(id, realm, species, isCarnivore = true) {
  return {
    id,
    title: `${realm}-${species}`,
    realm,
    species,
    species_label: species,
    is_carnivore: isCarnivore,
    bertin: {
      position: { realm, transversality: 0.5, altitude_band: realm === "sky" ? 1 : realm === "ocean" ? -1 : 0, coastal_affinity: species === "spinosaurus" },
      size: { concept_count: 6, scale_factor: 1.0 },
      shape: { species, species_label: species, hub_dominance: 2.0, diameter: 2 },
      color: { domain: "AI", hex: "#38bdf8", rim_hex: "#bae6fd", is_hybrid_gold: false },
      value: { mastery_score: 0.7, avg_padronanza: 3.5 },
      grain: { internal_density: 0.4, internal_edges: 5 },
      orientation: { vitality: 0.6, crest_angle_deg: 55 },
    },
    stars: [
      { id: `${id}-s0`, label: "Hub", is_core_hub: true, spine_t: 0.42, radial_r: 0, radial_angle: 0, obsidian_url: "obsidian://open?vault=SB&file=A" },
      { id: `${id}-s1`, label: "N1", is_core_hub: false, spine_t: 0.25, radial_r: 0.35, radial_angle: 1.0, obsidian_url: "obsidian://open?vault=SB&file=B" },
      { id: `${id}-s2`, label: "N2", is_core_hub: false, spine_t: 0.72, radial_r: 0.35, radial_angle: 2.5, obsidian_url: "obsidian://open?vault=SB&file=C" },
    ],
    internal_links: [[`${id}-s0`, `${id}-s1`]],
  };
}

test("creatures respect spherical biomes and coastal spinosaurus", async () => {
  const { PLANET_RADIUS, sampleTerrainHeight, createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  const payload = {
    creatures: [
      makeCreature("s1", "sky", "pteranodon", true),
      makeCreature("s2", "sky", "quetzalcoatlus", true),
      makeCreature("s3", "sky", "pteranodon", true),
      makeCreature("l1", "land", "trex", true),
      makeCreature("l2", "land", "spinosaurus", true),
      makeCreature("l3", "land", "brachiosaurus", false),
      makeCreature("o1", "ocean", "mosasaurus", true),
      makeCreature("o2", "ocean", "plesiosaurus", false),
      makeCreature("o3", "ocean", "ichthyosaurus", false),
    ],
    plankton: [],
    inter_creature_bridges: [],
    pair_affinities: [],
  };
  sim.syncPayload(payload);

  for (let i = 0; i < 600; i++) {
    sim.step(0.033, i * 0.033);
  }

  for (const actor of sim.getActors()) {
    const pos = actor.group.position;
    const r = pos.length();
    const unit = pos.clone().normalize();
    const h = sampleTerrainHeight(unit);

    if (actor.data.realm === "land") {
      assert.ok(r >= PLANET_RADIUS - 0.15, `Land ${actor.id} sank: r=${r}`);
      assert.ok(h > -0.05, `Land ${actor.id} went into deep ocean: h=${h}`);
      if (actor.data.species === "spinosaurus") {
        assert.ok(h <= 0.32, `Spinosaurus drifted too far inland: h=${h}`);
      }
    } else if (actor.data.realm === "ocean") {
      assert.ok(r < PLANET_RADIUS - 0.25, `Ocean ${actor.id} surfaced onto land: r=${r}`);
    } else if (actor.data.realm === "sky") {
      assert.ok(r >= PLANET_RADIUS + 3.0, `Sky ${actor.id} flew too low: r=${r}`);
    }
  }
  sim.dispose();
});

test("peaceful encounter activates silent roar and golden bridges", async () => {
  const { createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  const payload = {
    creatures: [
      makeCreature("cA", "sky", "pteranodon", true),
      makeCreature("cB", "sky", "quetzalcoatlus", true),
    ],
    plankton: [],
    inter_creature_bridges: [
      { source_creature: "cA", target_creature: "cB", source_star: "cA-s0", target_star: "cB-s0" },
    ],
    pair_affinities: [{ creature_a: "cA", creature_b: "cB", bridge_count: 2 }],
  };
  sim.syncPayload(payload);

  // Place them near each other on converging tangent headings
  const actors = sim.getActors();
  const stA = sim.getState("cA");
  const stB = sim.getState("cB");
  stA.unitDir.set(0, 1, 0).normalize();
  stA.forwardDir.set(1, 0, 0).normalize();
  stB.unitDir.set(0.16, 1, 0).normalize();
  stB.forwardDir.set(-1, 0, 0).normalize();

  let sawBridge = false;
  let sawRoar = false;
  let minPairDist = Infinity;
  for (let i = 0; i < 120; i++) {
    sim.step(0.033, i * 0.033);
    const dist = actors[0].group.position.distanceTo(actors[1].group.position);
    if (dist < minPairDist) minPairDist = dist;
    if (sim.getActiveBridges().length > 0) sawBridge = true;
    if (actors[0].roarRingMesh.visible || actors[1].roarRingMesh.visible) sawRoar = true;
  }

  assert.ok(sawBridge, "Expected golden inter-creature bridge to light up during encounter");
  assert.ok(sawRoar, "Expected carnivore silent roar ring during encounter");
  assert.ok(minPairDist >= 2.2, `Creatures overlapped too closely: minPairDist=${minPairDist}`);

  // Also verify highlighted star lights up inter-creature bridges only when enabled (default OFF in UI)
  sim.activeBridges.length = 0;
  stA.unitDir.set(0, 1, 0).normalize();
  stB.unitDir.set(0, -1, 0).normalize();
  sim.step(0.033, 4.9, null, "cA-s0", false);
  assert.equal(sim.bridgeMesh.visible, false, "Expected cross-creature bridge to stay hidden when option is OFF");
  sim.step(0.033, 5.0, null, "cA-s0", true);
  assert.equal(sim.bridgeMesh.visible, true, "Expected selected star to illuminate inter-creature bridge when option is ON");
  sim.dispose();
});

test("plankton instanced mesh matches payload count", async () => {
  const { PLANET_RADIUS, createPrimordialPlanet, sampleCraterNormalizedDist } = await import("../src/planet.js");
  const plankton = [
    { id: "p1", label: "Nota 1", hex: "#38bdf8" },
    { id: "p2", label: "Nota 2", hex: "#f5c85c" },
    { id: "p3", label: "Nota 3", hex: "#c084fc" },
    { id: "p4", label: "Nota 4", hex: "#34d399" },
    { id: "p5", label: "Nota 5", hex: "#f87171" },
    { id: "p6", label: "Nota 6", hex: "#a7f3d0" },
    { id: "p7", label: "Nota 7", hex: "#fde047" },
  ];
  const planet = createPrimordialPlanet(plankton);
  assert.ok(planet.planktonMesh);
  assert.ok(planet.microbeGroup);
  assert.equal(planet.planktonMesh.count, 7);

  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const initialDirs = [];
  for (let i = 0; i < plankton.length; i++) {
    planet.planktonMesh.getMatrixAt(i, mat);
    pos.setFromMatrixPosition(mat);
    const r = pos.length();
    assert.ok(r >= PLANET_RADIUS - 0.5 && r <= PLANET_RADIUS + 4.5, `Plankton radius out of band: ${r}`);
    const dir = pos.clone().normalize();
    assert.ok(sampleCraterNormalizedDist(dir) < 0.90, `Microbe ${i} spawned outside crater lake`);
    initialDirs.push(dir);
  }

  for (let t = 0.08; t <= 2.4; t += 0.08) {
    planet.update(t);
  }
  let moved = 0;
  for (let i = 0; i < plankton.length; i++) {
    planet.planktonMesh.getMatrixAt(i, mat);
    pos.setFromMatrixPosition(mat);
    const dir = pos.clone().normalize();
    assert.ok(sampleCraterNormalizedDist(dir) < 0.70, `Microbe ${i} swam too close to crater edge`);
    if (dir.angleTo(initialDirs[i]) > 1e-3) moved++;
  }
  assert.ok(moved === plankton.length, `Expected all microbes to swim inside crater, moved=${moved}`);
  assert.ok(
    planet.craterLakeMesh.material.uniforms.uMicrobePos.value[0].w > 0.5,
    "Expected crater lake shader uMicrobePos uniform populated by swimming microbes"
  );
  planet.dispose();
});

test("spore planet builds lush terrain, drifting clouds, galactic backdrop, miniature flora, and no rings", async () => {
  const {
    PLANET_RADIUS,
    TERRAIN_AMP,
    CONTINENT_A_CENTER,
    CONTINENT_B_CENTER,
    STRAIT_MIDPOINT,
    ISLAND_C_CENTER,
    sampleTerrainHeight,
    sampleTerrainGradient,
    sampleBeachProfile,
    sampleBeachWeight,
    sampleLushBiomeWeight,
    createPrimordialPlanet,
  } = await import("../src/planet.js");
  assert.ok(TERRAIN_AMP >= 2.0, `Expected 3D terrain amplitude >= 2.0, got ${TERRAIN_AMP}`);

  // Verify 3-continent geography: A & B connected by strait, C as large isolated island, ocean at poles & gap
  assert.ok(sampleTerrainHeight(CONTINENT_A_CENTER) > 0.25, "Expected Continent A to be elevated land");
  assert.ok(sampleTerrainHeight(CONTINENT_B_CENTER) > 0.25, "Expected Continent B to be elevated land");
  assert.ok(sampleTerrainHeight(STRAIT_MIDPOINT) > 0.08, "Expected strait to connect Continents A and B");
  assert.ok(sampleTerrainHeight(ISLAND_C_CENTER) > 0.25, "Expected Continent C to be a large elevated island");
  assert.ok(sampleTerrainHeight(new THREE.Vector3(0, 1, 0)) < -0.15, "Expected ocean at North Pole");
  assert.ok(sampleTerrainHeight(new THREE.Vector3(0, -1, 0)) < -0.15, "Expected ocean at South Pole");
  assert.ok(sampleTerrainHeight(new THREE.Vector3(1, 0, 0)) < -0.15, "Expected wide ocean separating Island C from A/B");

  const planet = createPrimordialPlanet([]);
  assert.equal(planet.terrainMesh.geometry.type, "IcosahedronGeometry", "Expected uniform IcosahedronGeometry (zero polar pinching)");
  assert.ok(planet.terrainMesh.geometry.attributes.aLush, "Expected per-vertex aLush attribute on terrainMesh");
  assert.ok(planet.terrainMesh.geometry.attributes.aHeight, "Expected per-vertex aHeight attribute on terrainMesh");
  assert.ok(planet.terrainMesh.geometry.attributes.aBeach, "Expected per-vertex aBeach attribute on terrainMesh");

  // Verify gradual coastal slopes and mix of small pocket beaches and large sweeping beaches
  let smallBeachSamples = 0;
  let largeBeachSamples = 0;
  let largeBeachSlopeSum = 0;
  let largeBeachSlopeCount = 0;
  let steepHillSlopeSum = 0;
  let steepHillSlopeCount = 0;
  for (let i = 0; i < 1200; i++) {
    const y = 1 - ((i + 0.5) / 1200) * 2;
    const rp = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * 2.39996323;
    const dir = new THREE.Vector3(Math.cos(phi) * rp, y, Math.sin(phi) * rp);
    const h = sampleTerrainHeight(dir);
    const bw = sampleBeachWeight(dir);
    const { beachScale } = sampleBeachProfile(dir);
    const slope = sampleTerrainGradient(dir, 0.025).length();
    if (h >= -0.04 && h <= 0.14 && bw > 0.15) {
      if (beachScale < 0.45) smallBeachSamples++;
      else if (beachScale > 0.65) {
        largeBeachSamples++;
        largeBeachSlopeSum += slope;
        largeBeachSlopeCount++;
      }
    }
    if (h >= 0.25 && h <= 0.60) {
      steepHillSlopeSum += slope;
      steepHillSlopeCount++;
    }
  }
  assert.ok(smallBeachSamples > 0, `Expected small pocket beach samples, got ${smallBeachSamples}`);
  assert.ok(largeBeachSamples > 0, `Expected large sweeping beach samples, got ${largeBeachSamples}`);
  const avgBeachSlope = largeBeachSlopeSum / Math.max(1, largeBeachSlopeCount);
  const avgHillSlope = steepHillSlopeSum / Math.max(1, steepHillSlopeCount);
  assert.ok(
    avgBeachSlope < avgHillSlope * 1.15,
    `Expected gradual coastal beach slope (${avgBeachSlope.toFixed(3)}) vs inland hills (${avgHillSlope.toFixed(3)})`
  );

  // Verify balanced lush-green vs rocky-amber biome distribution on land
  let landSamples = 0;
  let lushLandSamples = 0;
  let maxLush = 0;
  let minLushOnLand = 1;
  for (let i = 0; i < 600; i++) {
    const y = 1 - ((i + 0.5) / 600) * 2;
    const rp = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * 2.39996323;
    const dir = new THREE.Vector3(Math.cos(phi) * rp, y, Math.sin(phi) * rp);
    if (sampleTerrainHeight(dir) > 0.12) {
      landSamples++;
      const lw = sampleLushBiomeWeight(dir);
      maxLush = Math.max(maxLush, lw);
      minLushOnLand = Math.min(minLushOnLand, lw);
      if (lw > 0.45) lushLandSamples++;
    }
  }
  const lushFrac = lushLandSamples / Math.max(1, landSamples);
  assert.ok(maxLush > 0.6 && minLushOnLand < 0.3, `Expected both lush (>0.6) and rocky (<0.3) land, got [${minLushOnLand}, ${maxLush}]`);
  assert.ok(lushFrac >= 0.25 && lushFrac <= 0.75, `Expected balanced lush land fraction (25%-75%), got ${(lushFrac * 100).toFixed(1)}%`);

  assert.ok(planet.terrainMesh, "Missing terrainMesh");
  const tPos = planet.terrainMesh.geometry.attributes.position;
  const tNorm = planet.terrainMesh.geometry.attributes.normal;
  assert.ok(tPos && tPos.count >= 100000, `Expected high-detail terrain mesh (>= 100k vertices), got ${tPos?.count}`);
  assert.ok(tNorm && tNorm.count === tPos.count, "Expected smooth analytical normals matching terrain vertices");
  const seenVerts = new Map();
  let sharedChecked = 0;
  for (let i = 0; i < Math.min(tPos.count, 4000); i++) {
    const nx = tNorm.getX(i);
    const ny = tNorm.getY(i);
    const nz = tNorm.getZ(i);
    assert.ok(Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz), "Non-finite terrain normal");
    const nLen = Math.hypot(nx, ny, nz);
    assert.ok(Math.abs(nLen - 1.0) < 1e-3, `Expected unit terrain normal, got ${nLen}`);
    const key = `${tPos.getX(i).toFixed(3)},${tPos.getY(i).toFixed(3)},${tPos.getZ(i).toFixed(3)}`;
    if (seenVerts.has(key)) {
      const prev = seenVerts.get(key);
      const dot = prev.nx * nx + prev.ny * ny + prev.nz * nz;
      assert.ok(dot > 0.9999, `Shared vertex must have smooth analytical normal, got dot=${dot}`);
      sharedChecked++;
    } else {
      seenVerts.set(key, { nx, ny, nz });
    }
  }
  assert.ok(sharedChecked > 10, "Expected shared vertices checked for smooth analytical normals");
  assert.ok(planet.oceanMesh, "Missing oceanMesh");
  assert.ok(planet.atmosphereMesh, "Missing atmosphereMesh");
  assert.ok(planet.cloudGroup, "Missing cloudGroup");
  assert.ok(planet.galaxyGroup, "Missing galaxyGroup");
  assert.ok(planet.floraGroup, "Missing floraGroup");

  // Explicitly ensure ZERO planetary rings exist
  let foundRing = false;
  planet.group.traverse((obj) => {
    const nm = String(obj.name || "").toLowerCase();
    if (nm.includes("ring")) foundRing = true;
    const gType = obj.geometry?.type || "";
    if (gType === "RingGeometry" || gType === "TorusGeometry") foundRing = true;
  });
  assert.equal(foundRing, false, "Spore planet must NOT include planetary rings");

  // Verify drifting cloud band altitude and animation
  assert.ok(planet.cloudGroup.children.length > 0, "Expected cloud puffs in cloudGroup");
  let cloudRadiusSum = 0;
  let cloudCount = 0;
  const puffPos = new THREE.Vector3();
  for (const child of planet.cloudGroup.children) {
    if (child.isInstancedMesh) {
      const m = new THREE.Matrix4();
      for (let i = 0; i < child.count; i++) {
        child.getMatrixAt(i, m);
        puffPos.setFromMatrixPosition(m);
        const r = puffPos.length();
        assert.ok(r >= PLANET_RADIUS + 7.05 && r <= PLANET_RADIUS + 9.75, `Cloud puff radius out of band: ${r}`);
        cloudRadiusSum += r;
        cloudCount++;
      }
    } else if (child.isMesh) {
      child.geometry.computeBoundingSphere();
      const c = child.geometry.boundingSphere.center;
      const r = c.length() > 0.5 ? c.length() : child.position.length();
      assert.ok(r >= PLANET_RADIUS + 7.05 && r <= PLANET_RADIUS + 9.75, `Cloud mesh radius out of band: ${r}`);
      cloudRadiusSum += r;
      cloudCount++;
    }
  }
  assert.ok(cloudCount === 12 && cloudRadiusSum > 0, `Expected 12 random 3D clouds, got ${cloudCount}`);
  assert.equal(planet.atmosphereMesh.material.blending, THREE.NormalBlending, "Expected semi-transparent NormalBlending atmosphere (no white additive halo)");
  assert.ok(planet.atmosphereMesh.geometry.parameters.radius >= PLANET_RADIUS + 10.5, "Expected atmosphere shell to enclose all 3D clouds and flying dinosaurs");

  const depthAttr = planet.oceanMesh.geometry.attributes.aDepth;
  assert.ok(depthAttr && depthAttr.count > 100, "Expected per-vertex aDepth attribute on oceanMesh");
  let minDepth = Infinity;
  let maxDepth = -Infinity;
  for (let i = 0; i < depthAttr.count; i++) {
    const d = depthAttr.getX(i);
    minDepth = Math.min(minDepth, d);
    maxDepth = Math.max(maxDepth, d);
  }
  assert.ok(minDepth < 0.05 && maxDepth > 0.5, `Expected ocean aDepth to span shallow (<0.05) to deep (>0.5), got [${minDepth}, ${maxDepth}]`);

  const rotBefore = planet.cloudGroup.rotation.y;
  planet.update(10.0);
  assert.notEqual(planet.cloudGroup.rotation.y, rotBefore, "Expected cloudGroup to drift over time");

  // Verify lush Spore terrain palette (bright green grass & sandy ochre highlands)
  const colAttr = planet.terrainMesh.geometry.attributes.color;
  assert.ok(colAttr && colAttr.count > 1000);
  let maxG = 0;
  let maxR = 0;
  for (let i = 0; i < colAttr.count; i++) {
    maxR = Math.max(maxR, colAttr.getX(i));
    maxG = Math.max(maxG, colAttr.getY(i));
  }
  assert.ok(maxG > 0.45, `Expected bright green Spore grassland, got maxG=${maxG}`);
  assert.ok(maxR > 0.55, `Expected warm sandy/ochre beaches/plateaus, got maxR=${maxR}`);

  // Verify all 5 offline Spore PNG textures exist, are valid PNGs, and zero remote URLs exist in planet.js
  const requiredTextures = [
    "spore_albedo.png",
    "spore_normal.png",
    "spore_roughness.png",
    "spore_cloud_puff.png",
    "spore_galaxy.png",
  ];
  for (const fname of requiredTextures) {
    const fpath = path.join(WEB_ROOT, "assets", "textures", fname);
    assert.ok(fs.existsSync(fpath), `Missing offline Spore texture: ${fpath}`);
    const buf = fs.readFileSync(fpath);
    assert.ok(buf.length > 10000, `Spore texture too small (${buf.length}B): ${fname}`);
    assert.equal(buf[0], 0x89, `Invalid PNG magic byte 0 in ${fname}`);
    assert.equal(buf[1], 0x50, `Invalid PNG magic byte 1 in ${fname}`);
    assert.equal(buf[2], 0x4e, `Invalid PNG magic byte 2 in ${fname}`);
    assert.equal(buf[3], 0x47, `Invalid PNG magic byte 3 in ${fname}`);
  }
  const planetSrc = fs.readFileSync(path.join(WEB_ROOT, "src", "planet.js"), "utf8");
  assert.equal(/https?:\/\//.test(planetSrc), false, "planet.js must remain 100% offline with zero remote URLs");

  // Verify custom_planet.glb and extracted/baked planet textures exist
  const planetGlb = path.join(WEB_ROOT, "assets", "models", "planet", "custom_planet.glb");
  assert.ok(fs.existsSync(planetGlb), "Missing web/assets/models/planet/custom_planet.glb");
  const pfd = fs.openSync(planetGlb, "r");
  const phdr = Buffer.alloc(4);
  fs.readSync(pfd, phdr, 0, 4, 0);
  fs.closeSync(pfd);
  assert.equal(phdr.toString("ascii"), "glTF", "Invalid glTF magic header in custom_planet.glb");

  for (const cname of ["custom_planet_albedo.jpg", "custom_planet_normal.png", "custom_planet_clouds.png"]) {
    const cpath = path.join(WEB_ROOT, "assets", "textures", cname);
    assert.ok(fs.existsSync(cpath), `Missing extracted/baked custom planet texture: ${cname}`);
  }

  // Verify all 8 downloaded prehistoric tree & undergrowth GLB files exist with valid glTF headers and flora_loader is 100% offline
  const requiredFloraGlbs = [
    "araucaria.glb",
    "cycad.glb",
    "tree_fern.glb",
    "ancient_conifer.glb",
    "bush_lush.glb",
    "fern_cluster.glb",
    "grass_clump.glb",
    "moss_rock.glb",
    "coastal_palm.glb",
    "driftwood.glb",
    "coastal_rock.glb",
    "beach_grass.glb",
    "jungle_tree.glb",
    "tropical_shrub.glb",
    "boulder_rock.glb",
    "cliff_stone.glb",
    "rock_outcrop.glb",
    "desert_boulder.glb",
    "rock_spire.glb",
    "scree_stones.glb",
  ];
  for (const fname of requiredFloraGlbs) {
    const fpath = path.join(WEB_ROOT, "assets", "models", "flora", fname);
    assert.ok(fs.existsSync(fpath), `Missing prehistoric flora GLB: ${fpath}`);
    const fd = fs.openSync(fpath, "r");
    const hdr = Buffer.alloc(4);
    fs.readSync(fd, hdr, 0, 4, 0);
    fs.closeSync(fd);
    assert.equal(hdr.toString("ascii"), "glTF", `Invalid glTF magic header in ${fname}`);
  }
  const floraLoaderSrc = fs.readFileSync(path.join(WEB_ROOT, "src", "flora_loader.js"), "utf8");
  assert.equal(/https?:\/\//.test(floraLoaderSrc), false, "flora_loader.js must remain 100% offline with zero remote URLs");

  // Verify clouds_pack.glb exists with valid glTF header and cloud_loader is 100% offline
  const cloudsGlb = path.join(WEB_ROOT, "assets", "models", "clouds", "clouds_pack.glb");
  assert.ok(fs.existsSync(cloudsGlb), "Missing web/assets/models/clouds/clouds_pack.glb");
  const cfd = fs.openSync(cloudsGlb, "r");
  const chdr = Buffer.alloc(4);
  fs.readSync(cfd, chdr, 0, 4, 0);
  fs.closeSync(cfd);
  assert.equal(chdr.toString("ascii"), "glTF", "Invalid glTF magic header in clouds_pack.glb");
  const cloudLoaderSrc = fs.readFileSync(path.join(WEB_ROOT, "src", "cloud_loader.js"), "utf8");
  assert.equal(/https?:\/\//.test(cloudLoaderSrc), false, "cloud_loader.js must remain 100% offline with zero remote URLs");

  // Verify all 6 downloaded bacteria/cell GLB files exist with valid glTF headers and microbe_loader is 100% offline
  const requiredMicrobeGlbs = [
    "microbe_bacillus.glb",
    "microbe_amoeba.glb",
    "microbe_coccus.glb",
    "microbe_spirillum.glb",
    "microbe_paramecium.glb",
    "microbe_diatom.glb",
  ];
  for (const fname of requiredMicrobeGlbs) {
    const fpath = path.join(WEB_ROOT, "assets", "models", "microbes", fname);
    assert.ok(fs.existsSync(fpath), `Missing microbe GLB: ${fpath}`);
    const mfd = fs.openSync(fpath, "r");
    const mhdr = Buffer.alloc(4);
    fs.readSync(mfd, mhdr, 0, 4, 0);
    fs.closeSync(mfd);
    assert.equal(mhdr.toString("ascii"), "glTF", `Invalid glTF magic header in ${fname}`);
  }
  const microbeLoaderSrc = fs.readFileSync(path.join(WEB_ROOT, "src", "microbe_loader.js"), "utf8");
  assert.equal(/https?:\/\//.test(microbeLoaderSrc), false, "microbe_loader.js must remain 100% offline with zero remote URLs");

  planet.dispose();
});

test("land dinosaurs stay above solid terrain and avoid solid obstacles over 120 steps", async () => {
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");
  const { createPrimordialPlanet, PLANET_RADIUS, TERRAIN_AMP, sampleTerrainHeight } = await import("../src/planet.js");

  const planet = createPrimordialPlanet([]);
  assert.ok(Array.isArray(planet.solidObstacles) && planet.solidObstacles.length > 15, `Expected populated planet.solidObstacles, got ${planet.solidObstacles?.length}`);

  const sim = new EcosystemSimulator(planet);
  sim.syncPayload({
    creatures: [
      makeCreature("l1", "land", "trex", true),
      makeCreature("l2", "land", "triceratops", false),
      makeCreature("l3", "land", "brachiosaurus", false),
      makeCreature("l4", "land", "spinosaurus", true),
    ],
    inter_creature_bridges: [],
    pair_affinities: [],
  });

  for (let step = 0; step < 120; step++) {
    sim.step(0.05, step * 0.05);
    for (const actor of sim.getActors()) {
      const st = sim.getState(actor.id);
      const h = sampleTerrainHeight(st.unitDir);
      const minExpectedH = actor.data.species === "spinosaurus" ? 0.11 : 0.15;
      assert.ok(
        h >= minExpectedH,
        `Land dinosaur ${actor.id} got too close to coast at step ${step}: h=${h} < ${minExpectedH}`
      );
      const terrainR = PLANET_RADIUS + h * TERRAIN_AMP;
      assert.ok(
        st.radius >= terrainR - 1e-4,
        `Land dinosaur ${actor.id} sank below terrain at step ${step}: radius=${st.radius} < terrainR=${terrainR}`
      );
      const dinoR = 1.15 * (actor.scaleFactor || 1.0);
      for (const obs of planet.solidObstacles) {
        const worldDist = st.unitDir.distanceTo(obs.dir) * st.radius;
        const minClear = obs.radius + dinoR - 0.05;
        assert.ok(
          worldDist >= minClear,
          `Land dinosaur ${actor.id} clipped solid ${obs.kind} at step ${step}: dist=${worldDist} < ${minClear}`
        );
      }
    }
  }

  sim.dispose();
  planet.dispose();
});

test("generateRandomCloudSpots creates 12 formations with small, large, and clustered clouds", async () => {
  const { generateRandomCloudSpots } = await import("../src/cloud_loader.js");
  const { PLANET_RADIUS } = await import("../src/planet.js");

  const spots = generateRandomCloudSpots(12, PLANET_RADIUS);
  assert.equal(spots.length, 12, "Expected 12 cloud formations");

  const smalls = spots.filter((s) => s.formationType === "small");
  const larges = spots.filter((s) => s.formationType === "large");
  const clusters = spots.filter((s) => s.formationType === "cluster");

  assert.equal(smalls.length, 4, "Expected 4 small clouds");
  assert.equal(larges.length, 4, "Expected 4 large clouds");
  assert.equal(clusters.length, 4, "Expected 4 clustered clouds");

  for (const s of smalls) {
    assert.ok(s.scale < 0.72, `Small cloud scale should be < 0.72, got ${s.scale}`);
  }
  for (const l of larges) {
    assert.ok(l.scale > 1.2, `Large cloud scale should be > 1.2, got ${l.scale}`);
  }
  for (const c of clusters) {
    assert.ok(
      c.subClouds.length >= 3 && c.subClouds.length <= 4,
      `Clustered cloud should have 3-4 subClouds, got ${c.subClouds.length}`
    );
    const variantOffsets = new Set(c.subClouds.map((sub) => sub.variantOffset));
    assert.equal(variantOffsets.size, c.subClouds.length, "Cluster subClouds should use distinct variant offsets");
  }

  let minR = Infinity;
  let maxR = -Infinity;
  let upperTierCount = 0;
  let lowerTierCount = 0;
  for (const s of spots) {
    assert.ok(s.radius >= PLANET_RADIUS + 7.1, `Cloud radius below land dinosaur clearance: ${s.radius}`);
    assert.ok(s.radius <= PLANET_RADIUS + 9.7, `Cloud radius exceeds safe upper bound inside atmosphere: ${s.radius}`);
    if (s.formationType === "large") {
      assert.ok(
        s.radius >= PLANET_RADIUS + 7.9 && s.radius <= PLANET_RADIUS + 8.9,
        `Large cloud radius out of [7.9, 8.9] band: ${s.radius}`
      );
    }
    minR = Math.min(minR, s.radius);
    maxR = Math.max(maxR, s.radius);
    if (s.radius >= PLANET_RADIUS + 8.6) upperTierCount++;
    if (s.radius <= PLANET_RADIUS + 7.9) lowerTierCount++;
  }
  assert.ok(maxR - minR >= 2.0, `Expected vertical cloud spread >= 2.0, got ${(maxR - minR).toFixed(2)}`);
  assert.ok(upperTierCount >= 3, `Expected at least 3 upper-tier clouds (>= +8.6), got ${upperTierCount}`);
  assert.ok(lowerTierCount >= 2, `Expected at least 2 lower-tier clouds (<= +7.9), got ${lowerTierCount}`);
});

test("land and ocean dinosaurs periodically pause with restBlend while sky creatures keep flying", async () => {
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");
  const { createPrimordialPlanet } = await import("../src/planet.js");
  const { parseGlbBuffer, selectIdleAnimationClip } = await import("../src/creatures/glb_loader.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  sim.syncPayload({
    creatures: [
      makeCreature("land-rest", "land", "trex", true),
      makeCreature("ocean-rest", "ocean", "plesiosaurus", false),
      makeCreature("sky-fly", "sky", "pteranodon", false),
    ],
    inter_creature_bridges: [],
    pair_affinities: [],
  });

  let landRested = false;
  let oceanRested = false;
  let landStationaryDuringRest = false;
  let oceanStationaryDuringRest = false;

  let prevLandDir = sim.getState("land-rest").unitDir.clone();
  let prevOceanDir = sim.getState("ocean-rest").unitDir.clone();

  for (let step = 0; step < 320; step++) {
    sim.step(0.1, step * 0.1);
    const lSt = sim.getState("land-rest");
    const oSt = sim.getState("ocean-rest");
    const sSt = sim.getState("sky-fly");

    assert.equal(sSt.isResting, false, "Sky creature should never enter rest state");
    assert.equal(sSt.restBlend, 0, "Sky creature restBlend must stay 0");

    if (lSt.isResting && lSt.restBlend > 0.98) {
      landRested = true;
      if (lSt.unitDir.angleTo(prevLandDir) < 1e-4) {
        landStationaryDuringRest = true;
      }
    }
    if (oSt.isResting && oSt.restBlend > 0.98) {
      oceanRested = true;
      if (oSt.unitDir.angleTo(prevOceanDir) < 1e-4) {
        oceanStationaryDuringRest = true;
      }
    }

    prevLandDir.copy(lSt.unitDir);
    prevOceanDir.copy(oSt.unitDir);
  }

  assert.ok(landRested, "Expected land dinosaur to enter rest period");
  assert.ok(oceanRested, "Expected ocean dinosaur to enter rest period");
  assert.ok(landStationaryDuringRest, "Expected land dinosaur to stay stationary in place while fully resting");
  assert.ok(oceanStationaryDuringRest, "Expected ocean dinosaur to stay stationary in place while fully resting");

  // Verify ocean swimmer telemetry feeds ocean wake uniforms (high when swimming, near zero when resting)
  let sawActiveWake = false;
  let sawRestingWake = false;
  for (let step = 0; step < 260; step++) {
    sim.step(0.1, step * 0.1);
    const swimmers = sim.getOceanSwimmers();
    assert.equal(swimmers.length, 1, "Expected exactly 1 ocean swimmer in telemetry");
    planet.update(step * 0.1, swimmers);
    const u0 = planet.oceanMesh.material.uniforms.uSwimmerPos.value[0];
    if (swimmers[0].intensity > 0.9 && u0.w > 0.9) sawActiveWake = true;
    if (swimmers[0].intensity < 0.05 && u0.w < 0.05) sawRestingWake = true;
  }
  assert.ok(sawActiveWake, "Expected ocean swimmer wake intensity > 0.9 while swimming");
  assert.ok(sawRestingWake, "Expected ocean swimmer wake intensity < 0.05 while resting");

  // Verify dedicated idle clip selection on multi-clip GLBs
  for (const [sp, pattern] of [
    ["trex", /idle/i],
    ["velociraptor", /idle/i],
  ]) {
    const buf = fs.readFileSync(path.join(WEB_ROOT, "assets", "models", `${sp}.glb`));
    globalThis.self = globalThis;
    const gltf = await parseGlbBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const idleClip = selectIdleAnimationClip(gltf.animations || []);
    assert.ok(idleClip && pattern.test(idleClip.name), `Expected idle clip for ${sp}, got ${idleClip?.name}`);
  }

  sim.dispose();
  planet.dispose();
});

test("Island C has a natural ~10% crater lake with greenish water where no dinosaur can swim", async () => {
  const {
    CRATER_CENTER,
    CRATER_WATER_H,
    createPrimordialPlanet,
    sampleCraterNormalizedDist,
    sampleTerrainHeight,
  } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  assert.ok(planet.craterLakeMesh, "Expected craterLakeMesh on planet");
  assert.ok(planet.craterBubblesMesh, "Expected craterBubblesMesh on planet");

  // Verify simmering crater bubbles have varied sizes inside crater and appear/pop over time
  const bMat = new THREE.Matrix4();
  const bPos = new THREE.Vector3();
  const bScale = new THREE.Vector3();
  const bQuat = new THREE.Quaternion();
  const alphaAttr = planet.craterBubblesMesh.geometry.attributes.aBubbleAlpha;
  assert.ok(alphaAttr, "Expected aBubbleAlpha attribute on craterBubblesMesh");
  let minBScale = Infinity;
  let maxBScale = 0;
  let sawActiveBubble = false;
  let sawHiddenBubble = false;
  let sawFadingAlpha = false;
  for (let t = 0; t <= 16.0; t += 0.4) {
    planet.update(t);
    for (let i = 0; i < planet.craterBubblesMesh.count; i++) {
      planet.craterBubblesMesh.getMatrixAt(i, bMat);
      bMat.decompose(bPos, bQuat, bScale);
      const sx = bScale.x;
      const a = alphaAttr.getX(i);
      if (a > 0.05 && a < 0.90) sawFadingAlpha = true;
      if (sx > 0.01) {
        sawActiveBubble = true;
        minBScale = Math.min(minBScale, sx);
        maxBScale = Math.max(maxBScale, sx);
        assert.ok(
          sampleCraterNormalizedDist(bPos.clone().normalize()) < 0.85,
          `Bubble ${i} spawned outside crater lake at t=${t}`
        );
      } else {
        sawHiddenBubble = true;
      }
    }
  }
  assert.ok(sawActiveBubble && sawHiddenBubble, "Expected crater bubbles to rise and disappear over time");
  assert.ok(sawFadingAlpha, "Expected crater bubbles to fade out smoothly via aBubbleAlpha");
  assert.ok(maxBScale > minBScale * 1.4, `Expected varied bubble sizes, got [${minBScale}, ${maxBScale}]`);

  // Verify crater basin depth, raised rim, and ~10% Island C area ratio
  const hCenter = sampleTerrainHeight(CRATER_CENTER);
  assert.ok(hCenter < CRATER_WATER_H && hCenter > 0.15, `Expected crater floor below water (${CRATER_WATER_H}) & above ocean, got ${hCenter}`);

  const rimDir = CRATER_CENTER.clone().add(new THREE.Vector3(0.24, 0, 0)).normalize();
  assert.ok(sampleTerrainHeight(rimDir) > CRATER_WATER_H, "Expected raised crater rim above crater water level");

  let islandC = 0;
  let craterArea = 0;
  const N = 12000;
  for (let i = 0; i < N; i++) {
    const y = 1 - ((i + 0.5) / N) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * 2.39996323;
    const d = new THREE.Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r);
    if (d.z < -0.2 && sampleTerrainHeight(d) > 0.02) {
      islandC++;
      if (sampleCraterNormalizedDist(d) < 1.0) craterArea++;
    }
  }
  const areaRatio = craterArea / Math.max(1, islandC);
  assert.ok(areaRatio >= 0.075 && areaRatio <= 0.135, `Expected crater area ~10% of Island C, got ${(areaRatio * 100).toFixed(1)}%`);

  // Verify no land or ocean dinosaur can enter the crater lake even when steered toward it
  const sim = new EcosystemSimulator(planet);
  sim.syncPayload({
    creatures: [
      makeCreature("c-land", "land", "trex", true),
      makeCreature("c-ocean", "ocean", "mosasaurus", true),
    ],
    inter_creature_bridges: [],
    pair_affinities: [],
  });
  const lSt = sim.getState("c-land");
  const edgeDir = CRATER_CENTER.clone().add(new THREE.Vector3(0.32, 0.08, 0)).normalize();
  lSt.unitDir.copy(edgeDir);
  lSt.forwardDir.copy(CRATER_CENTER).sub(edgeDir).normalize();

  for (let step = 0; step < 120; step++) {
    sim.step(0.05, step * 0.05);
    assert.ok(
      sampleCraterNormalizedDist(sim.getState("c-land").unitDir) >= 1.08,
      `Land dinosaur entered crater lake at step ${step}`
    );
    assert.ok(
      sampleCraterNormalizedDist(sim.getState("c-ocean").unitDir) >= 1.08,
      `Ocean dinosaur entered crater lake at step ${step}`
    );
  }

  sim.dispose();
  planet.dispose();
});

test("land dinosaurs distribute in 2:1 ratio between main continent and crater island", async () => {
  const { createPrimordialPlanet, sampleCraterNormalizedDist } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");
  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);

  const countSides = (ids) => {
    let mainCount = 0;
    let craterCount = 0;
    for (const id of ids) {
      const st = sim.getState(id);
      assert.ok(st, `Missing state for ${id}`);
      assert.ok(
        sampleCraterNormalizedDist(st.unitDir) >= 1.15,
        `Land dinosaur ${id} spawned too close to crater lake`
      );
      if (st.unitDir.z >= 0) mainCount++;
      else craterCount++;
    }
    return { mainCount, craterCount };
  };

  // 3 land dinosaurs -> 2 on big continent (z >= 0), 1 on crater island (z < 0)
  const batch3 = [
    makeCreature("l1", "land", "trex", true),
    makeCreature("l2", "land", "triceratops", true),
    makeCreature("l3", "land", "velociraptor", false),
  ];
  sim.syncPayload({ creatures: batch3, inter_creature_bridges: [], pair_affinities: [] });
  const r3 = countSides(batch3.map((c) => c.id));
  assert.equal(r3.mainCount, 2, `Expected 2 land dinosaurs on big continent, got ${r3.mainCount}`);
  assert.equal(r3.craterCount, 1, `Expected 1 land dinosaur on crater island, got ${r3.craterCount}`);

  // Add 3 more -> 6 total -> 4 on big continent, 2 on crater island
  const batch6 = [
    ...batch3,
    makeCreature("l4", "land", "spinosaurus", true),
    makeCreature("l5", "land", "brachiosaurus", false),
    makeCreature("l6", "land", "ankylosaurus", false),
  ];
  sim.syncPayload({ creatures: batch6, inter_creature_bridges: [], pair_affinities: [] });
  const r6 = countSides(batch6.map((c) => c.id));
  assert.equal(r6.mainCount, 4, `Expected 4 land dinosaurs on big continent, got ${r6.mainCount}`);
  assert.equal(r6.craterCount, 2, `Expected 2 land dinosaurs on crater island, got ${r6.craterCount}`);

  sim.dispose();
  planet.dispose();
});

test("coastal breaking waves cover 40% of coastline in random sections >= 6% each", async () => {
  const { generateCoastalSurfSections, createPrimordialPlanet } = await import("../src/planet.js");

  const signatures = new Set();
  for (let seed = 1; seed <= 10; seed++) {
    const res = generateCoastalSurfSections({ seed });
    assert.ok(res.totalCoastLen > 1.0, `Expected non-trivial coastline length, got ${res.totalCoastLen}`);
    assert.ok(res.loops.length >= 2, `Expected at least 2 coastline loops (main + island), got ${res.loops.length}`);
    assert.ok(
      Math.abs(res.activeFraction - 0.40) <= 0.015,
      `Seed ${seed}: expected activeFraction ~0.40, got ${res.activeFraction}`
    );
    assert.ok(res.sections.length >= 1, `Seed ${seed}: expected at least 1 surf section`);
    for (const sec of res.sections) {
      assert.ok(sec.fraction >= 0.06, `Seed ${seed}: section fraction ${sec.fraction} is below 6%`);
    }
    signatures.add(res.sections.map((s) => `${s.loopIndex}:${s.startS.toFixed(3)}:${s.length.toFixed(3)}`).join("|"));
  }
  assert.ok(signatures.size >= 5, `Expected random section placements across seeds, got ${signatures.size} unique`);

  const planet = createPrimordialPlanet([]);
  const oceanGeo = planet.oceanMesh.geometry;
  const shoreHAttr = oceanGeo.getAttribute("aShoreH");
  const surfMaskAttr = oceanGeo.getAttribute("aSurfMask");
  const surfPhaseAttr = oceanGeo.getAttribute("aSurfPhase");
  assert.ok(shoreHAttr && surfMaskAttr && surfPhaseAttr, "Expected coastal surf attributes on oceanGeo");

  let coastVerts = 0;
  let activeCoastVerts = 0;
  for (let i = 0; i < shoreHAttr.count; i++) {
    if (Math.abs(shoreHAttr.getX(i)) < 0.035) {
      coastVerts++;
      if (surfMaskAttr.getX(i) > 0.05) activeCoastVerts++;
    }
  }
  assert.ok(coastVerts > 50, `Expected >50 coastline ocean vertices, got ${coastVerts}`);
  const activeRatio = activeCoastVerts / coastVerts;
  assert.ok(
    activeRatio >= 0.12 && activeRatio <= 0.68,
    `Expected active coastline vertex ratio in [0.12, 0.68], got ${activeRatio}`
  );

  const oceanMat = planet.oceanMesh.material;
  assert.match(oceanMat.vertexShader, /aSurfMask/);
  assert.match(oceanMat.fragmentShader, /vSurfMask/);
  assert.match(oceanMat.fragmentShader, /breakFoam/);

  planet.dispose();
});

test("open ocean waves spawn randomly in deep sea and thin out before reaching coast", async () => {
  const { createPrimordialPlanet, sampleTerrainHeight } = await import("../src/planet.js");
  const planet = createPrimordialPlanet([]);

  const wavesMesh = planet.openOceanWavesMesh;
  assert.ok(wavesMesh && wavesMesh.isInstancedMesh, "Expected openOceanWavesMesh to be an InstancedMesh");
  const alphaAttr = wavesMesh.geometry.getAttribute("aWaveAlpha");
  const thinAttr = wavesMesh.geometry.getAttribute("aWaveThin");
  assert.ok(alphaAttr && thinAttr, "Expected aWaveAlpha and aWaveThin attributes on openOceanWavesMesh");

  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const firstPosByIdx = new Map();
  let movedCount = 0;
  let maxActiveCount = 0;

  for (const t of [0.0, 2.5, 5.0, 8.5, 12.0]) {
    planet.update(t, []);
    let activeCount = 0;
    for (let i = 0; i < wavesMesh.count; i++) {
      const alpha = alphaAttr.getX(i);
      const thin = thinAttr.getX(i);
      if (alpha > 0.01) {
        if (alpha > 0.05) activeCount++;
        assert.ok(thin > 0.0 && thin <= 1.0, `Wave ${i} at t=${t} has invalid thin=${thin}`);
        wavesMesh.getMatrixAt(i, mat);
        mat.decompose(pos, quat, scale);
        assert.ok(
          scale.x > scale.z,
          `Wave ${i} at t=${t} must have long side parallel to coast (scale.x=${scale.x} > scale.z=${scale.z})`
        );
        const dir = pos.clone().normalize();
        const h = sampleTerrainHeight(dir);
        assert.ok(
          h <= -0.12,
          `Open ocean current ${i} at t=${t} got too close to coast: h=${h}`
        );
        const prev = firstPosByIdx.get(i);
        if (!prev) {
          firstPosByIdx.set(i, pos.clone());
        } else if (prev.distanceTo(pos) > 0.02) {
          movedCount++;
        }
      }
    }
    if (activeCount > maxActiveCount) maxActiveCount = activeCount;
  }

  assert.ok(maxActiveCount >= 4, `Expected at least 4 active open ocean waves, got ${maxActiveCount}`);
  assert.ok(movedCount >= 3, `Expected open ocean waves to move over time, movedCount=${movedCount}`);

  planet.dispose();
});

test("dinosaur locomotion stays smooth without abrupt heading snaps or frame lag", async () => {
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");
  const { createPrimordialPlanet } = await import("../src/planet.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  sim.syncPayload({
    creatures: [
      makeCreature("smooth-land-1", "land", "trex", true),
      makeCreature("smooth-land-2", "land", "triceratops", false),
      makeCreature("smooth-ocean", "ocean", "plesiosaurus", false),
      makeCreature("smooth-sky", "sky", "pteranodon", false),
    ],
    inter_creature_bridges: [],
    pair_affinities: [],
  });

  const prevQuats = new Map();
  for (const actor of sim.getActors()) {
    prevQuats.set(actor.id, actor.group.quaternion.clone());
  }

  let maxQuatDelta = 0;
  const dt = 1 / 60;
  for (let step = 0; step < 180; step++) {
    sim.step(dt, step * dt);
    for (const actor of sim.getActors()) {
      const q = actor.group.quaternion;
      const prevQ = prevQuats.get(actor.id);
      const angle = prevQ.angleTo(q);
      if (angle > maxQuatDelta) maxQuatDelta = angle;
      assert.ok(
        angle < 0.14,
        `Abrupt orientation snap for ${actor.id} at step ${step}: ${angle.toFixed(4)} rad`
      );
      assert.ok(Number.isFinite(actor.bodyPivot.rotation.z), `Non-finite turnBank on ${actor.id}`);
      assert.ok(
        Math.abs(actor.bodyPivot.rotation.z) <= 0.19,
        `Turn bank out of bounds for ${actor.id}: ${actor.bodyPivot.rotation.z}`
      );
      prevQ.copy(q);
    }
  }
  assert.ok(maxQuatDelta > 1e-4, "Expected creatures to actually turn/move during simulation");

  sim.dispose();
  planet.dispose();
});

test("solidObstacles maintain walkable corridors and anti-stuck recovery frees trapped land dinosaurs", async () => {
  const { PLANET_RADIUS, createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  // Verify corridor spacing between non-volcano solidObstacles and around volcano
  const floraObs = planet.solidObstacles.filter((o) => o.kind !== "volcano");
  const volcObs = planet.solidObstacles.find((o) => o.kind === "volcano");
  assert.ok(floraObs.length > 15, `Expected >15 landmark obstacles, got ${floraObs.length}`);
  assert.ok(volcObs, "Expected volcano obstacle in solidObstacles");
  for (let i = 0; i < floraObs.length; i++) {
    const volcGap = floraObs[i].dir.distanceTo(volcObs.dir) * PLANET_RADIUS - floraObs[i].radius - volcObs.radius;
    assert.ok(
      volcGap >= 2.95,
      `Obstacle ${i}(${floraObs[i].kind}) too close to volcano: gap=${volcGap.toFixed(2)}`
    );
    for (let j = i + 1; j < floraObs.length; j++) {
      const d = floraObs[i].dir.distanceTo(floraObs[j].dir) * PLANET_RADIUS;
      assert.ok(
        d >= floraObs[i].radius + floraObs[j].radius + 2.95,
        `Obstacles ${i}(${floraObs[i].kind}) and ${j}(${floraObs[j].kind}) too close: ${d.toFixed(2)}`
      );
    }
  }

  const sim = new EcosystemSimulator(planet);
  sim.syncPayload({
    creatures: [makeCreature("trap-dino", "land", "trex", true)],
    inter_creature_bridges: [],
    pair_affinities: [],
  });

  const st = sim.getState("trap-dino");
  st.isResting = false;
  st.restBlend = 0;
  st.phaseTimer = 999;

  // Build an artificial U-shaped obstacle pocket around the dinosaur's current forward direction
  const up = st.unitDir.clone().normalize();
  const fwd = st.forwardDir.clone().addScaledVector(up, -st.forwardDir.dot(up)).normalize();
  const right = new THREE.Vector3().crossVectors(up, fwd).normalize();
  const angDist = 1.9 / PLANET_RADIUS;
  const frontObs = up.clone().addScaledVector(fwd, angDist).normalize();
  const leftObs = up.clone().addScaledVector(fwd, angDist * 0.5).addScaledVector(right, angDist * 0.85).normalize();
  const rightObs = up.clone().addScaledVector(fwd, angDist * 0.5).addScaledVector(right, -angDist * 0.85).normalize();
  planet.solidObstacles.push(
    { dir: frontObs, radius: 0.75, kind: "trap_front" },
    { dir: leftObs, radius: 0.75, kind: "trap_left" },
    { dir: rightObs, radius: 0.75, kind: "trap_right" }
  );

  const startDir = st.unitDir.clone();
  let sawEscape = false;
  const dt = 0.05;
  for (let step = 0; step < 120; step++) {
    sim.step(dt, step * dt);
    if (st.escapeTimer > 0) sawEscape = true;
  }

  const traveled = st.unitDir.distanceTo(startDir) * st.radius;
  assert.ok(
    sawEscape || traveled > 1.8,
    `Expected dinosaur to steer around or escape U-pocket (sawEscape=${sawEscape}, traveled=${traveled.toFixed(2)})`
  );
  assert.ok(traveled > 1.2, `Dinosaur remained stuck in pocket (traveled=${traveled.toFixed(2)})`);

  sim.dispose();
  planet.dispose();
});

test("all 8 terrestrial dinosaur species walk without stalling or ping-ponging over 120s", async () => {
  const { createPrimordialPlanet } = await import("../src/planet.js");
  const { EcosystemSimulator } = await import("../src/creatures/ecosystem_sim.js");

  const planet = createPrimordialPlanet([]);
  const sim = new EcosystemSimulator(planet);
  const landSpecies = [
    "trex",
    "spinosaurus",
    "triceratops",
    "stegosaurus",
    "velociraptor",
    "brachiosaurus",
    "ankylosaurus",
    "parasaurolophus",
  ];
  const creatures = landSpecies.map((sp, i) => ({
    ...makeCreature(`walk-${sp}`, "land", sp, sp === "trex" || sp === "spinosaurus" || sp === "velociraptor"),
    size_score: 0.75 + (i % 3) * 0.12,
  }));
  sim.syncPayload({ creatures, inter_creature_bridges: [], pair_affinities: [] });

  const dt = 0.05;
  const winSteps = 80; // 4s rolling window
  const history = new Map(creatures.map((c) => [c.id, []]));
  const maxStuckRun = new Map(creatures.map((c) => [c.id, 0]));
  const curStuckRun = new Map(creatures.map((c) => [c.id, 0]));

  for (let step = 0; step < 2400; step++) {
    sim.step(dt, step * dt);
    for (const c of creatures) {
      const st = sim.getState(c.id);
      const h = history.get(c.id);
      if (st.restBlend < 0.1 && st.interactionTimer <= 0 && st.encounterTimer <= 0) {
        h.push(st.unitDir.clone());
        if (h.length > winSteps) h.shift();
        if (h.length === winSteps) {
          const net = h[h.length - 1].distanceTo(h[0]) * st.radius;
          if (net < 1.0) {
            const nextRun = curStuckRun.get(c.id) + 1;
            curStuckRun.set(c.id, nextRun);
            if (nextRun > maxStuckRun.get(c.id)) maxStuckRun.set(c.id, nextRun);
          } else {
            curStuckRun.set(c.id, 0);
          }
        }
      } else {
        h.length = 0;
        curStuckRun.set(c.id, 0);
      }
    }
  }

  for (const c of creatures) {
    const stuckSec = maxStuckRun.get(c.id) * dt;
    assert.ok(
      stuckSec < 2.5,
      `${c.id} remained stuck/oscillating for ${stuckSec.toFixed(2)}s (expected < 2.5s)`
    );
  }

  sim.dispose();
  planet.dispose();
});
