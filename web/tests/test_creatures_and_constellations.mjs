import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";

function makeSampleCreatureData(species, flowAngleDeg = 60, nStars = 10) {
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
      orientation: { vitality: 0.65, flow_angle_deg: flowAngleDeg },
    },
    stars,
    internal_links,
  };
}

test("all 15 species generate finite distinct sculpted geometries", async () => {
  const { SPECIES_IDS, getSpeciesProfile, buildCreatureBodyGeometry } = await import(
    "../src/creatures/species_profiles.js"
  );
  assert.equal(SPECIES_IDS.length, 15);

  const boundsBySpecies = {};
  for (const sp of SPECIES_IDS) {
    const profile = getSpeciesProfile(sp);
    const { bodyGeo, appendagesGeo, dorsalCrestsMeta, rigParts, restFrames } = buildCreatureBodyGeometry(profile, 60);
    assert.ok(bodyGeo.attributes.position.count >= 1400, `${sp} body vertex count too low (${bodyGeo.attributes.position.count})`);
    assert.ok(appendagesGeo.attributes.position.count >= 400, `${sp} appendages vertex count too low (${appendagesGeo.attributes.position.count})`);
    assert.ok(Array.isArray(dorsalCrestsMeta) && dorsalCrestsMeta.length > 0);
    assert.ok(rigParts && rigParts.head && rigParts.head.upperGeo && rigParts.head.jawGeo, `${sp} missing articulated skull/jaw`);
    assert.ok(Array.isArray(restFrames) && restFrames.length >= 48, `${sp} spine resolution too low`);

    for (const geo of [bodyGeo, appendagesGeo]) {
      const pos = geo.attributes.position;
      const norm = geo.attributes.normal;
      assert.ok(norm && norm.count === pos.count, `${sp} missing vertex normals`);
      for (let i = 0; i < pos.count; i++) {
        assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)), `${sp} NaN vertex`);
        assert.ok(Number.isFinite(norm.getX(i)) && Number.isFinite(norm.getY(i)) && Number.isFinite(norm.getZ(i)), `${sp} NaN normal`);
      }
    }

    bodyGeo.computeBoundingBox();
    appendagesGeo.computeBoundingBox();
    const fullBox = bodyGeo.boundingBox.clone().union(appendagesGeo.boundingBox);
    const size = new THREE.Vector3();
    fullBox.getSize(size);
    boundsBySpecies[sp] = { size, min: fullBox.min.clone(), max: fullBox.max.clone() };

    assert.ok(
      appendagesGeo.boundingBox.max.z > bodyGeo.boundingBox.max.z + 0.12,
      `${sp} bodyGeo snout should stop at occipital socket behind sculpted skull (${bodyGeo.boundingBox.max.z} vs ${appendagesGeo.boundingBox.max.z})`
    );
    if (sp === "trex" || sp === "spinosaurus" || sp === "velociraptor") {
      const midFrame = restFrames[Math.round(0.42 * (restFrames.length - 1))];
      assert.ok(
        midFrame.rx < midFrame.ry * 0.82,
        `${sp} mid-thorax should be laterally compressed (rx=${midFrame.rx}, ry=${midFrame.ry})`
      );
    }

    if (profile.realm === "land") {
      assert.ok(
        fullBox.min.y >= -0.08 && fullBox.min.y <= 0.08,
        `${sp} feet should rest near ground plane y=0, got min.y=${fullBox.min.y}`
      );
    }
  }

  // Distinct recognizable proportions
  assert.ok(boundsBySpecies.brachiosaurus.size.y > boundsBySpecies.velociraptor.size.y * 1.4);
  assert.ok(boundsBySpecies.pteranodon.size.x > boundsBySpecies.pteranodon.size.y * 2.0);
  assert.ok(boundsBySpecies.quetzalcoatlus.size.x > boundsBySpecies.pteranodon.size.x * 1.15);
  assert.ok(boundsBySpecies.spinosaurus.max.y > boundsBySpecies.velociraptor.max.y * 1.25);
});

test("constellation stars stay inside animated body across all 15 species", async () => {
  const { CreatureActor } = await import("../src/creatures/creature_actor.js");
  const { SPECIES_IDS } = await import("../src/creatures/species_profiles.js");

  for (const sp of SPECIES_IDS) {
    const actor = new CreatureActor(makeSampleCreatureData(sp, 65, 10));
    for (const t of [0, 0.7, 1.4, 2.1]) {
      actor.updateAnimation(0.016, t, 1.0);
      const frames = actor.currentSpineFrames;
      assert.ok(frames.length >= 48);

      const tmpPos = new THREE.Vector3();
      const vr = frames.validRange || { minT: 0.18, maxT: 0.78 };
      for (const st of actor.data.stars) {
        const ok = actor.constellation.getStarLocalPosition(st.id, tmpPos);
        assert.ok(ok, `Missing star ${st.id}`);
        const mappedT = vr.minT + st.spine_t * (vr.maxT - vr.minT);
        const frameIdx = Math.min(frames.length - 1, Math.max(0, Math.round(mappedT * (frames.length - 1))));
        const seg = frames[frameIdx];
        const dist = tmpPos.distanceTo(seg.pos);
        const maxR = Math.max(seg.rx ?? seg.radius, seg.ry ?? seg.radius);
        assert.ok(dist <= maxR * 0.96 + 1e-4, `${sp} star ${st.id} escaped segment radius (${dist} > ${maxR})`);
        if (st.is_core_hub) {
          assert.ok(dist < 0.05, `${sp} core hub must sit at spine chest center`);
        }
      }
    }
    actor.dispose();
  }
});

test("articulated limbs, wings, jaws, and spine-bound dorsal features animate smoothly", async () => {
  const { CreatureActor } = await import("../src/creatures/creature_actor.js");

  const representative = ["trex", "spinosaurus", "triceratops", "stegosaurus", "mosasaurus", "plesiosaurus", "pteranodon"];
  for (const sp of representative) {
    const actor = new CreatureActor(makeSampleCreatureData(sp, 60, 8));
    const hits = actor.getHitMeshes();
    assert.ok(hits.length >= 4, `${sp} expected >= 4 articulated hit meshes, got ${hits.length}`);
    for (const m of hits) {
      assert.equal(m.userData.creatureId, actor.id, `${sp} hit mesh missing creatureId`);
    }

    actor.updateAnimation(0.016, 0.0, 1.0);
    const jawIdle = actor.jawGroup.rotation.x;
    const limbRotsZero = (actor.limbRigs || []).map((r) => ({
      sx: r.rootGroup.rotation.x,
      sz: r.rootGroup.rotation.z,
      kx: r.distalGroup ? r.distalGroup.rotation.x : 0,
      kz: r.distalGroup ? r.distalGroup.rotation.z : 0,
    }));

    actor.updateAnimation(0.016, 0.65, 1.0);
    const limbMoved = (actor.limbRigs || []).some((r, idx) => {
      const z0 = limbRotsZero[idx];
      const kx = r.distalGroup ? r.distalGroup.rotation.x : 0;
      const kz = r.distalGroup ? r.distalGroup.rotation.z : 0;
      return (
        Math.abs(r.rootGroup.rotation.x - z0.sx) > 0.03 ||
        Math.abs(r.rootGroup.rotation.z - z0.sz) > 0.03 ||
        Math.abs(kx - z0.kx) > 0.03 ||
        Math.abs(kz - z0.kz) > 0.03
      );
    });
    assert.ok(limbMoved, `${sp} limb joints did not articulate across stride/stroke`);

    if (sp === "pteranodon") {
      const wingRig = actor.limbRigs.find((r) => r.role === "wing");
      assert.ok(wingRig && wingRig.distalGroup, "Pterosaur wing must have 2-stage wrist articulation");
    }

    if (sp === "trex") {
      actor.triggerSilentRoar();
      actor.updateAnimation(0.25, 0.9, 1.0);
      assert.ok(
        actor.jawGroup.rotation.x > jawIdle + 0.12,
        `T-Rex jaw should open on silent roar (${actor.jawGroup.rotation.x} <= ${jawIdle})`
      );
    }

    if (sp === "spinosaurus" || sp === "stegosaurus") {
      assert.ok(actor.spineDorsalMesh, `${sp} missing spine-bound dorsal mesh`);
      actor.updateAnimation(0.016, 0.0, 1.0);
      const b0 = new THREE.Box3().setFromObject(actor.spineDorsalMesh);
      actor.updateAnimation(0.016, Math.PI / (2 * actor.profile.gaitSpeed), 1.0);
      const b1 = new THREE.Box3().setFromObject(actor.spineDorsalMesh);
      const pos = actor.spineDorsalMesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)));
      }
      assert.ok(Math.abs(b1.min.x - b0.min.x) > 0.01 || Math.abs(b1.max.x - b0.max.x) > 0.01, `${sp} dorsal feature did not sway with spine`);
    }

    actor.dispose();
  }
});

test("bertin orientation updates internal nebula flow angle without dorsal crests or geometry changes", async () => {
  const { CreatureActor } = await import("../src/creatures/creature_actor.js");
  const lowFlow = new CreatureActor(makeSampleCreatureData("trex", 20, 6));
  const highFlow = new CreatureActor(makeSampleCreatureData("trex", 85, 6));

  assert.equal(lowFlow.dorsalCrestMesh, undefined, "Expected zero dorsal crest mesh on creature");
  assert.equal(highFlow.dorsalCrestMesh, undefined, "Expected zero dorsal crest mesh on creature");

  lowFlow.updateAnimation(0.016, 0.0, 1.0);
  highFlow.updateAnimation(0.016, 0.0, 1.0);

  const boxLow = new THREE.Box3().setFromObject(lowFlow.bodyMesh);
  const boxHigh = new THREE.Box3().setFromObject(highFlow.bodyMesh);
  assert.ok(Math.abs(boxHigh.max.y - boxLow.max.y) < 1e-4, "Orientation must not alter outer 3D model geometry");

  const uLow = lowFlow.shellMaterial.uniforms.uFlowAngle.value;
  const uHigh = highFlow.shellMaterial.uniforms.uFlowAngle.value;
  assert.ok(uHigh > uLow + 0.8, `Expected uFlowAngle to increase with flow_angle_deg (${uLow} vs ${uHigh})`);

  const starLow = new THREE.Vector3();
  const starHigh = new THREE.Vector3();
  lowFlow.constellation.getStarLocalPosition("star-1", starLow);
  highFlow.constellation.getStarLocalPosition("star-1", starHigh);
  assert.ok(starLow.distanceTo(starHigh) > 1e-3, "Expected constellation orientation to respond to flow_angle_deg");

  lowFlow.dispose();
  highFlow.dispose();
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
