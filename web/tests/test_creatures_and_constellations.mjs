import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";

function makeSampleCreatureData(species, crestAngleDeg = 60, nStars = 10) {
  const stars = [];
  for (let i = 0; i < nStars; i++) {
    stars.push({
      id: `star-${i}`,
      label: `Concetto ${i}`,
      category: "atomic",
      area: "AI",
      excerpt: "Estratto",
      tags: [],
      stato: "consolidata",
      padronanza: 4,
      due: false,
      degree: nStars - i,
      is_core_hub: i === 0,
      spine_t: i === 0 ? 0.42 : 0.12 + (i / nStars) * 0.78,
      radial_r: i === 0 ? 0.0 : 0.45,
      radial_angle: i * 2.1,
      obsidian_url: "obsidian://open?vault=Second%20Brain&file=test",
    });
  }
  const internal_links = [];
  for (let i = 1; i < nStars; i++) {
    internal_links.push(["star-0", `star-${i}`]);
  }
  return {
    id: `cluster-${species}`,
    title: `Demo — ${species}`,
    realm: ["pteranodon", "quetzalcoatlus"].includes(species)
      ? "sky"
      : ["mosasaurus", "plesiosaurus", "ichthyosaurus"].includes(species)
        ? "ocean"
        : "land",
    species,
    species_label: species,
    is_carnivore: ["trex", "spinosaurus", "velociraptor", "mosasaurus", "pteranodon", "quetzalcoatlus"].includes(species),
    bertin: {
      position: { realm: "land", transversality: 0.5, altitude_band: 0.0, coastal_affinity: species === "spinosaurus" },
      size: { concept_count: nStars, scale_factor: 1.0 },
      shape: { species, species_label: species, hub_dominance: 2.0, diameter: 3 },
      color: { domain: "AI", hex: "#38bdf8", rim_hex: "#bae6fd", is_hybrid_gold: false },
      value: { mastery_score: 0.75, avg_padronanza: 3.8 },
      grain: { internal_density: 0.45, internal_edges: internal_links.length },
      orientation: { vitality: 0.65, crest_angle_deg: crestAngleDeg },
    },
    stars,
    internal_links,
  };
}

test("all 11 species generate finite distinct geometries", async () => {
  const { SPECIES_IDS, getSpeciesProfile, buildCreatureBodyGeometry } = await import(
    "../src/creatures/species_profiles.js"
  );
  assert.equal(SPECIES_IDS.length, 11);

  const boundsBySpecies = {};
  for (const sp of SPECIES_IDS) {
    const profile = getSpeciesProfile(sp);
    const { bodyGeo, appendagesGeo, dorsalCrestsMeta } = buildCreatureBodyGeometry(profile, 60);
    assert.ok(bodyGeo.attributes.position.count > 40, `${sp} body too simple`);
    assert.ok(Array.isArray(dorsalCrestsMeta) && dorsalCrestsMeta.length > 0);

    for (const geo of [bodyGeo, appendagesGeo]) {
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)), `${sp} NaN vertex`);
      }
    }

    bodyGeo.computeBoundingBox();
    appendagesGeo.computeBoundingBox();
    const fullBox = bodyGeo.boundingBox.clone().union(appendagesGeo.boundingBox);
    const size = new THREE.Vector3();
    fullBox.getSize(size);
    boundsBySpecies[sp] = { size, min: fullBox.min.clone(), max: fullBox.max.clone() };
  }

  // Distinct recognizable proportions
  assert.ok(boundsBySpecies.brachiosaurus.size.y > boundsBySpecies.velociraptor.size.y * 1.4);
  assert.ok(boundsBySpecies.pteranodon.size.x > boundsBySpecies.pteranodon.size.y * 2.0);
  assert.ok(boundsBySpecies.quetzalcoatlus.size.x > boundsBySpecies.pteranodon.size.x * 1.15);
  assert.ok(boundsBySpecies.spinosaurus.max.y > boundsBySpecies.velociraptor.max.y * 1.25);
});

test("constellation stars stay inside animated body", async () => {
  const { CreatureActor } = await import("../src/creatures/creature_actor.js");
  const actor = new CreatureActor(makeSampleCreatureData("trex", 65, 10));

  for (const t of [0, 0.7, 1.4, 2.1]) {
    actor.updateAnimation(0.016, t, 1.0);
    const frames = actor.currentSpineFrames;
    assert.ok(frames.length >= 16);

    const tmpPos = new THREE.Vector3();
    for (const st of actor.data.stars) {
      const ok = actor.constellation.getStarLocalPosition(st.id, tmpPos);
      assert.ok(ok, `Missing star ${st.id}`);
      const frameIdx = Math.min(frames.length - 1, Math.max(0, Math.round(st.spine_t * (frames.length - 1))));
      const seg = frames[frameIdx];
      const dist = tmpPos.distanceTo(seg.pos);
      assert.ok(dist <= seg.radius * 0.96 + 1e-4, `Star ${st.id} escaped segment radius (${dist} > ${seg.radius})`);
      if (st.is_core_hub) {
        assert.ok(dist < 0.05, "Core hub must sit at spine chest center");
      }
    }
  }
  actor.dispose();
});

test("bertin orientation modulates dorsal crest angle", async () => {
  const { CreatureActor } = await import("../src/creatures/creature_actor.js");
  const lowCrest = new CreatureActor(makeSampleCreatureData("trex", 20, 6));
  const highCrest = new CreatureActor(makeSampleCreatureData("trex", 80, 6));

  lowCrest.updateAnimation(0.016, 0.0, 1.0);
  highCrest.updateAnimation(0.016, 0.0, 1.0);

  const boxLow = new THREE.Box3().setFromObject(lowCrest.dorsalCrestMesh);
  const boxHigh = new THREE.Box3().setFromObject(highCrest.dorsalCrestMesh);
  // Higher crest angle lifts dorsal filaments upward (+Y), increasing vertical span
  assert.ok(boxHigh.max.y > boxLow.max.y + 0.15, `Expected high crest (${boxHigh.max.y}) > low crest (${boxLow.max.y})`);

  lowCrest.dispose();
  highCrest.dispose();
});

test("silent roar ring expands and fades", async () => {
  const { CreatureActor } = await import("../src/creatures/creature_actor.js");
  const actor = new CreatureActor(makeSampleCreatureData("spinosaurus", 70, 6));

  assert.equal(actor.roarRingMesh.visible, false);
  actor.triggerSilentRoar();
  assert.equal(actor.roarRingMesh.visible, true);

  actor.updateAnimation(0.2, 0.2, 1.0);
  const scaleEarly = actor.roarRingMesh.scale.x;
  actor.updateAnimation(0.6, 0.8, 1.0);
  const scaleMid = actor.roarRingMesh.scale.x;
  assert.ok(scaleMid > scaleEarly);

  // Advance past end of silent roar duration
  for (let i = 0; i < 10; i++) {
    actor.updateAnimation(0.25, 1.0 + i * 0.25, 1.0);
  }
  assert.equal(actor.roarRingMesh.visible, false);
  actor.dispose();
});
