import * as THREE from "three";
import {
  createDorsalFilamentsMaterial,
  createEldenShellMaterial,
  updateEldenMaterialUniforms,
} from "../shaders/elden_materials.js";
import { ConstellationRig } from "../constellation.js";
import {
  buildCreatureBodyGeometry,
  buildDorsalCrestsGeometry,
  computeSpineFrames,
  getSpeciesProfile,
  updateLoftedPositions,
} from "./species_profiles.js";

export class CreatureActor {
  constructor(creatureData) {
    this.id = creatureData.id;
    this.data = creatureData;
    this.profile = getSpeciesProfile(creatureData.species);
    this.crestAngleDeg = creatureData?.bertin?.orientation?.crest_angle_deg ?? 55;
    this.scaleFactor = creatureData?.bertin?.size?.scale_factor ?? 1.0;

    this.group = new THREE.Group();
    this.group.name = `creature-${this.id}`;
    this.group.userData.creatureId = this.id;

    this.bodyPivot = new THREE.Group();
    this.bodyPivot.scale.setScalar(this.scaleFactor);
    this.group.add(this.bodyPivot);

    this.currentSpineFrames = computeSpineFrames(this.profile, 0, 0);
    const { bodyGeo, appendagesGeo } = buildCreatureBodyGeometry(this.profile, this.crestAngleDeg);

    this.shellMaterial = createEldenShellMaterial(creatureData.bertin);
    this.bodyMesh = new THREE.Mesh(bodyGeo, this.shellMaterial);
    this.bodyMesh.userData.creatureId = this.id;
    this.bodyPivot.add(this.bodyMesh);

    this.appendagesMesh = new THREE.Mesh(appendagesGeo, this.shellMaterial);
    this.appendagesMesh.userData.creatureId = this.id;
    this.bodyPivot.add(this.appendagesMesh);

    // Dorsal Elden Beast light filaments oriented by Bertin #7 (Orientation)
    const { geo: crestGeo } = buildDorsalCrestsGeometry(this.currentSpineFrames, this.crestAngleDeg);
    this.crestMaterial = createDorsalFilamentsMaterial(creatureData.bertin);
    this.dorsalCrestMesh = new THREE.Mesh(crestGeo, this.crestMaterial);
    this.dorsalCrestMesh.userData.creatureId = this.id;
    this.bodyPivot.add(this.dorsalCrestMesh);

    // Inner star constellation
    this.constellation = new ConstellationRig(
      creatureData.stars || [],
      creatureData.internal_links || [],
      creatureData.bertin?.color || {}
    );
    this.bodyPivot.add(this.constellation.group);

    // Silent roar golden wave ring (activated during peaceful carnivore encounters)
    const ringGeo = new THREE.RingGeometry(0.65, 0.82, 32);
    ringGeo.rotateX(-Math.PI * 0.5);
    this.roarMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#fde68a"),
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.roarRingMesh = new THREE.Mesh(ringGeo, this.roarMat);
    this.roarRingMesh.visible = false;
    this.roarRingMesh.position.set(0, 0.85, 0.35);
    this.bodyPivot.add(this.roarRingMesh);

    this._roarTimer = -1;
    this._roarDuration = 2.0;
    this.nodAmount = 0;
  }

  triggerSilentRoar() {
    this._roarTimer = 0;
    this.roarRingMesh.visible = true;
    this.roarRingMesh.scale.setScalar(1.0);
    this.roarMat.opacity = 0.85;
  }

  updateAnimation(dt, elapsed, focusFade = 1.0, highlightedStarId = null) {
    this.currentSpineFrames = computeSpineFrames(this.profile, elapsed, this.nodAmount);
    updateLoftedPositions(this.bodyMesh.geometry, this.currentSpineFrames);

    // Subtle wing flap for sky pterosaurs
    if (this.profile.wingSpan > 0) {
      this.appendagesMesh.position.y = Math.sin(elapsed * this.profile.gaitSpeed) * 0.08;
    }

    updateEldenMaterialUniforms(this.shellMaterial, elapsed, focusFade);
    updateEldenMaterialUniforms(this.crestMaterial, elapsed, focusFade);
    this.constellation.updateFromSpine(this.currentSpineFrames, elapsed, highlightedStarId);

    if (this._roarTimer >= 0) {
      this._roarTimer += dt;
      const p = this._roarTimer / this._roarDuration;
      if (p >= 1.0) {
        this._roarTimer = -1;
        this.roarRingMesh.visible = false;
        this.roarMat.opacity = 0.0;
      } else {
        this.roarRingMesh.scale.setScalar(1.0 + p * 4.5);
        this.roarMat.opacity = (1.0 - p) * 0.85;
      }
    }
  }

  getHitMeshes() {
    return [this.bodyMesh, this.appendagesMesh];
  }

  getStarMeshes() {
    return this.constellation.starMeshes;
  }

  dispose() {
    this.bodyMesh.geometry.dispose();
    this.appendagesMesh.geometry.dispose();
    this.dorsalCrestMesh.geometry.dispose();
    this.roarRingMesh.geometry.dispose();
    this.shellMaterial.dispose();
    this.crestMaterial.dispose();
    this.roarMat.dispose();
    this.constellation.dispose();
  }
}
