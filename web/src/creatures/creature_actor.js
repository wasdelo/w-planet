import * as THREE from "three";
import {
  createEldenShellMaterial,
  createPhotorealEldenGlbMaterial,
  updateEldenMaterialUniforms,
} from "../shaders/elden_materials.js";
import { ConstellationRig } from "../constellation.js";
import { prepareNormalizedGlbInstance } from "./glb_loader.js";
import {
  buildCreatureBodyGeometry,
  computeSpineFrames,
  deformSpineBoundGeometry,
  getSpeciesProfile,
  interpolateSpineFrame,
  updateLoftedPositions,
} from "./species_profiles.js";

const _tmpMatrix = new THREE.Matrix4();
const _normInvMatrix = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpVec = new THREE.Vector3();
const _bPos = new THREE.Vector3();
const _bNorm = new THREE.Vector3();
const _bBinorm = new THREE.Vector3();
const _accPos = new THREE.Vector3();
const _accNorm = new THREE.Vector3();
const _accBinorm = new THREE.Vector3();
const _pitchAxis = new THREE.Vector3(1, 0, 0);

function _hashId(id) {
  const str = String(id || "");
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function _jawHash(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function _quintic01(u) {
  const c = u < 0 ? 0 : u > 1 ? 1 : u;
  return c * c * c * (c * (c * 6 - 15) + 10);
}

/**
 * Compute natural, occasional mouth-opening angle (radians): stays closed
 * most of the time, opens slowly, holds briefly, and closes smoothly.
 */
export function computeNaturalJawOpen(jawState, dt, maxOpenRad = 0.22) {
  if (!jawState) return 0;
  const safeDt = Math.max(0, Number(dt) || 0);

  if (!jawState.active) {
    jawState.timer -= safeDt;
    if (jawState.timer > 0) return 0;
    jawState.active = true;
    jawState.cycle += 1;
    const r1 = _jawHash(jawState.seed + jawState.cycle * 13.7);
    const r2 = _jawHash(jawState.seed + jawState.cycle * 29.3);
    jawState.duration = 2.6 + r1 * 1.6;
    jawState.peakRad = maxOpenRad * (0.55 + r2 * 0.45);
    jawState.timer = 0;
  }

  jawState.timer += safeDt;
  const p = jawState.timer / Math.max(0.1, jawState.duration);
  if (p >= 1.0) {
    jawState.active = false;
    const r3 = _jawHash(jawState.seed + jawState.cycle * 47.1);
    jawState.timer = 7.5 + r3 * 11.5;
    return 0;
  }

  let envelope = 0;
  if (p < 0.42) {
    envelope = _quintic01(p / 0.42);
  } else if (p < 0.56) {
    envelope = 1.0 - 0.03 * Math.sin(((p - 0.42) / 0.14) * Math.PI);
  } else {
    envelope = 1.0 - _quintic01((p - 0.56) / 0.44);
  }
  return envelope * jawState.peakRad;
}

/**
 * Advance continuous fin-stroke phase monotonically with zero phase jump when
 * transitioning between swimming (restSmooth=0) and resting (restSmooth=1).
 */
export function advanceFinPhase(currentPhase, dt, swimSpeed, restSmooth, restSpeedScale = 0.38) {
  const safeDt = Math.max(0, Number(dt) || 0);
  const rate = swimSpeed * (1.0 - restSmooth * (1.0 - restSpeedScale));
  return currentPhase + safeDt * rate;
}
const _negBinormal = new THREE.Vector3();
const _negTangent = new THREE.Vector3();
const _scratchFrame = {
  t: 0,
  pos: new THREE.Vector3(),
  tangent: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  binormal: new THREE.Vector3(),
  rx: 0,
  ry: 0,
  radius: 0,
};

export class CreatureActor {
  constructor(creatureData) {
    this.id = creatureData.id;
    this.data = creatureData;
    this.profile = getSpeciesProfile(creatureData.species);
    this.scaleFactor = creatureData?.bertin?.size?.scale_factor ?? 1.0;

    this.group = new THREE.Group();
    this.group.name = `creature-${this.id}`;
    this.group.userData.creatureId = this.id;

    this.bodyPivot = new THREE.Group();
    this.bodyPivot.scale.setScalar(this.scaleFactor);
    this.group.add(this.bodyPivot);

    this.currentSpineFrames = computeSpineFrames(this.profile, 0, 0);
    const { bodyGeo, rigParts, restFrames } = buildCreatureBodyGeometry(this.profile, 55, {
      buildMergedAppendages: false,
    });
    this.restSpineFrames = restFrames;

    this.shellMaterial = createEldenShellMaterial(creatureData.bertin);
    this.ownedGeometries = [bodyGeo];
    this.hitMeshes = [];

    this.bodyMesh = new THREE.Mesh(bodyGeo, this.shellMaterial);
    this.bodyMesh.userData.creatureId = this.id;
    this.bodyPivot.add(this.bodyMesh);
    this.hitMeshes.push(this.bodyMesh);

    // Articulated head & mandible
    this.headRig = rigParts.head;
    this.headGroup = new THREE.Group();
    this.headGroup.position.copy(this.headRig.restPos);
    this.headGroup.quaternion.copy(this.headRig.restQuat);
    this.bodyPivot.add(this.headGroup);

    this.upperSkullMesh = new THREE.Mesh(this.headRig.upperGeo, this.shellMaterial);
    this.upperSkullMesh.userData.creatureId = this.id;
    this.headGroup.add(this.upperSkullMesh);
    this.ownedGeometries.push(this.headRig.upperGeo);
    this.hitMeshes.push(this.upperSkullMesh);

    this.jawGroup = new THREE.Group();
    this.jawGroup.position.set(...this.headRig.jawPivot);
    this.headGroup.add(this.jawGroup);

    this.jawMesh = new THREE.Mesh(this.headRig.jawGeo, this.shellMaterial);
    this.jawMesh.userData.creatureId = this.id;
    this.jawGroup.add(this.jawMesh);
    this.ownedGeometries.push(this.headRig.jawGeo);
    this.hitMeshes.push(this.jawMesh);

    // Spine-bound dorsal/caudal sculptures (Spinosaurus sail, Stegosaurus plates, tail flukes/fans)
    this.spineDorsalMesh = null;
    if (rigParts.spineDorsalGeo) {
      this.spineDorsalMesh = new THREE.Mesh(rigParts.spineDorsalGeo, this.shellMaterial);
      this.spineDorsalMesh.userData.creatureId = this.id;
      this.bodyPivot.add(this.spineDorsalMesh);
      this.ownedGeometries.push(rigParts.spineDorsalGeo);
      this.hitMeshes.push(this.spineDorsalMesh);
    }

    // Articulated limb rigs (biped hindlegs, arms, quadruped pillars, wings, hydrofoil flippers)
    this.appendagesGroup = new THREE.Group();
    this.bodyPivot.add(this.appendagesGroup);
    this.limbRigs = [];

    for (const limb of rigParts.limbs) {
      const rootGroup = new THREE.Group();
      rootGroup.position.set(...limb.restSocket);
      this.appendagesGroup.add(rootGroup);

      const upperMesh = new THREE.Mesh(limb.upperGeo, this.shellMaterial);
      upperMesh.userData.creatureId = this.id;
      rootGroup.add(upperMesh);
      this.ownedGeometries.push(limb.upperGeo);
      this.hitMeshes.push(upperMesh);

      let distalGroup = null;
      if (limb.distalGeo && limb.distalPivot) {
        distalGroup = new THREE.Group();
        distalGroup.position.set(...limb.distalPivot);
        rootGroup.add(distalGroup);

        const distalMesh = new THREE.Mesh(limb.distalGeo, this.shellMaterial);
        distalMesh.userData.creatureId = this.id;
        distalGroup.add(distalMesh);
        this.ownedGeometries.push(limb.distalGeo);
        this.hitMeshes.push(distalMesh);
      }

      const restFrame = interpolateSpineFrame(this.restSpineFrames, limb.attachT);
      this.limbRigs.push({
        role: limb.role,
        side: limb.side,
        attachT: limb.attachT,
        restSocket: new THREE.Vector3(...limb.restSocket),
        restFramePos: restFrame.pos.clone(),
        phaseOffset: limb.phaseOffset || 0,
        strideAmp: limb.strideAmp || 0.25,
        kneeFlexAmp: limb.kneeFlexAmp || 0.25,
        rootGroup,
        distalGroup,
      });
    }

    // Inner star constellation (Bertin #7 Orientation tilts internal constellation alignment)
    this.constellation = new ConstellationRig(
      creatureData.stars || [],
      creatureData.internal_links || [],
      creatureData.bertin?.color || {},
      creatureData.bertin?.orientation || {}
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
    this.roarRingMesh.position.set(this.headRig.restPos.x, this.headRig.restPos.y, this.headRig.restPos.z + 0.15);
    this.bodyPivot.add(this.roarRingMesh);
    this.ownedGeometries.push(ringGeo);

    this._roarTimer = -1;
    this._roarDuration = 2.0;
    this.nodAmount = 0;

    this.isGlbActive = false;
    this.glbRoot = null;
    this.glbMixer = null;
    this.glbMoveAction = null;
    this.glbIdleAction = null;
    this.glbHasAnimation = false;
    this.glbHasIdleClip = false;
    this.glbBaseSpineFrames = null;
    this.glbMaterials = [];
    this.glbSwimWaveAmp = 0;
    this.glbTorsoBone = null;
    this.glbTorsoChain = null;
    this.glbJawRig = null;
    this._jawState = null;
    this.glbTorsoRestPos = null;
    this.glbBoundBones = [];
    this.glbScale = 1.0;
    this.restBlend = 0;
    this.turnBank = 0;
    this._idlePhase = _hashId(creatureData.id) * Math.PI * 2;
    this.glbFinRig = null;
    this._finPhase = this._idlePhase;
    this.interactionType = null;
    this.interactionProgress = 0;
    this.interactionStrength = 0;
  }

  applyGlbTemplate(gltf) {
    if (!gltf || !gltf.scene) return;

    // Clean up any previous GLB root if hot-swapping
    if (this.glbRoot) {
      if (this.constellation.group.parent === this.glbRoot) {
        this.glbRoot.remove(this.constellation.group);
      }
      this.bodyPivot.remove(this.glbRoot);
      for (const m of this.glbMaterials) m.dispose();
      this.glbMaterials = [];
      this.glbRoot = null;
    }

    // Remove procedural shell meshes when upgrading to photorealistic GLB
    if (this.bodyMesh) {
      this.bodyPivot.remove(this.bodyMesh);
      this.bodyMesh = null;
    }
    if (this.headGroup) {
      this.bodyPivot.remove(this.headGroup);
      this.headGroup = null;
    }
    if (this.spineDorsalMesh) {
      this.bodyPivot.remove(this.spineDorsalMesh);
      this.spineDorsalMesh = null;
    }
    if (this.appendagesGroup) {
      this.bodyPivot.remove(this.appendagesGroup);
      this.appendagesGroup = null;
      this.limbRigs = [];
    }

    const prepared = prepareNormalizedGlbInstance(gltf, this.profile);
    this.glbRoot = prepared.normGroup;
    this.glbMixer = prepared.mixer;
    this.glbMoveAction = prepared.moveAction || null;
    this.glbIdleAction = prepared.idleAction || null;
    this.glbHasAnimation = prepared.hasAnimation;
    this.glbHasIdleClip = Boolean(prepared.hasIdleClip);
    this.glbWalkRig = prepared.proceduralWalkRig || null;
    this.glbJawRig = prepared.proceduralJawRig || null;
    this.glbFinRig = prepared.proceduralFinRig || null;
    this._finPhase = this._idlePhase;
    this._jawState = this.glbJawRig
      ? {
          active: false,
          timer: 3.5 + ((this._idlePhase * 1.73) % 10.5),
          duration: 0,
          peakRad: 0,
          cycle: 0,
          seed: this._idlePhase * 17.3 + 1.0,
        }
      : null;
    this.glbWalkGaitAmp = prepared.shaderWalkCfg ? prepared.shaderWalkCfg.amp : 0.0;
    this.glbSwimWaveAmp =
      prepared.hasAnimation || this.glbWalkRig || this.glbWalkGaitAmp > 0
        ? 0.0
        : Math.min(0.11, (this.profile.swayAmp || 0.07) * 0.9);
    this.glbBaseSpineFrames = prepared.medialSpine;
    this.glbTorsoBone = prepared.torsoBone || null;
    this.glbTorsoRestPos = prepared.torsoRestPos ? prepared.torsoRestPos.clone() : null;
    this.glbBoundBones = prepared.boundBones || [];
    this.glbScale = prepared.scale || 1.0;
    this.glbTorsoChain = null;
    if (this.glbTorsoBone && this.glbRoot) {
      const chain = [];
      let n = this.glbTorsoBone;
      while (n && n !== this.glbRoot) {
        chain.push(n);
        n = n.parent;
      }
      if (n === this.glbRoot && chain.length > 0) {
        chain.reverse();
        this.glbTorsoChain = chain;
      }
    }
    this.currentSpineFrames = prepared.medialSpine.map((f) => ({
      ...f,
      pos: f.pos.clone(),
      tangent: f.tangent.clone(),
      normal: f.normal.clone(),
      binormal: f.binormal.clone(),
    }));
    this.currentSpineFrames.validRange = prepared.medialSpine.validRange || null;

    this.hitMeshes = [];
    this.glbMaterials = [];
    for (const mesh of prepared.meshes) {
      const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const meshXf = prepared.shaderWalkCfg?.meshTransforms?.get(mesh);
      const eldenMat = createPhotorealEldenGlbMaterial(srcMat, this.data.bertin, {
        swimWaveAmp: this.glbSwimWaveAmp,
        bodyLen: this.profile.length,
        gaitSpeed: this.profile.gaitSpeed,
        walkGaitAmp: this.glbWalkGaitAmp,
        walkGaitSpeed: prepared.shaderWalkCfg?.gaitSpeed,
        bodyHeight: prepared.shaderWalkCfg?.bodyHeight,
        meshToNormMat: meshXf?.meshToNormMat,
        normToMeshMat: meshXf?.normToMeshMat,
      });
      mesh.material = eldenMat;
      mesh.userData.creatureId = this.id;
      mesh.frustumCulled = false;
      this.glbMaterials.push(eldenMat);
      this.hitMeshes.push(mesh);
    }
    this.bodyPivot.add(this.glbRoot);
    this.glbRoot.add(this.constellation.group);

    const headBase = interpolateSpineFrame(this.glbBaseSpineFrames, 0.10, _scratchFrame);
    this.roarRingMesh.position.set(headBase.pos.x, headBase.pos.y, headBase.pos.z + 0.15);
    this.isGlbActive = true;
  }

  triggerSilentRoar() {
    this._roarTimer = 0;
    this.roarRingMesh.visible = true;
    this.roarRingMesh.scale.setScalar(1.0);
    this.roarMat.opacity = 0.85;
  }

  /**
   * Ensure locomotion state and primary movement animation clip are active
   * (e.g. immediately after birth settles on the planet).
   */
  ensureLocomotionActive() {
    this.restBlend = 0;
    this.turnBank = 0;
    this.interactionType = null;
    this.interactionProgress = 0;
    this.interactionStrength = 0;
    if (this.glbMoveAction) {
      this.glbMoveAction.paused = false;
      this.glbMoveAction.enabled = true;
      this.glbMoveAction.setEffectiveWeight(1.0);
      this.glbMoveAction.play();
    }
    if (this.glbIdleAction) {
      this.glbIdleAction.setEffectiveWeight(0.0);
    }
  }

  updateAnimation(dt, elapsed, focusFade = 1.0, highlightedStarId = null) {
    const rest = THREE.MathUtils.clamp(this.restBlend || 0, 0, 1);
    const restSmooth = rest * rest * (3 - 2 * rest);
    const nodSlow = 1.0 - 0.38 * THREE.MathUtils.clamp(this.nodAmount, 0, 1);
    const t = elapsed + this._idlePhase;

    const intType = this.interactionType;
    const intP = THREE.MathUtils.clamp(this.interactionProgress || 0, 0, 1);
    const intStr = intType ? THREE.MathUtils.clamp(this.interactionStrength || 0, 0, 1) : 0;
    let intPitch = 0;
    let intYaw = 0;
    let intRoll = 0;
    let intLiftY = 0;
    if (intStr > 0.001) {
      if (intType === "greeting") {
        intPitch = Math.sin(intP * Math.PI * 3.0) * 0.11 * intStr;
        intYaw = Math.sin(intP * Math.PI * 2.0) * 0.05 * intStr;
      } else if (intType === "roar_challenge") {
        intPitch = -Math.sin(intP * Math.PI) * 0.14 * intStr;
      } else if (intType === "caution") {
        intPitch = Math.sin(intP * Math.PI * 2.0) * 0.08 * intStr;
        intYaw = Math.sin(intP * Math.PI * 4.0) * 0.06 * intStr;
      } else if (intType === "social_follow") {
        intPitch = Math.sin(t * 2.2) * 0.04 * intStr;
      } else if (intType === "sky_spiral") {
        intRoll = Math.sin(intP * Math.PI) * 0.16 * intStr;
        intLiftY = Math.sin(intP * Math.PI * 2.0) * 0.12 * intStr;
      } else if (intType === "ocean_circle") {
        intPitch = Math.sin(intP * Math.PI * 3.0) * 0.09 * intStr;
        intLiftY = Math.sin(intP * Math.PI * 2.0) * 0.10 * intStr;
      }
    }
    if (this.data.realm === "land" && intLiftY < 0) intLiftY = 0;

    this.bodyPivot.position.y = intLiftY;
    this.bodyPivot.rotation.x = intPitch;
    this.bodyPivot.rotation.y = intYaw;
    this.bodyPivot.rotation.z = (this.turnBank || 0) + intRoll;

    if (this.isGlbActive && this.glbBaseSpineFrames) {
      if (this.glbMixer && this.glbHasAnimation) {
        if (this.glbHasIdleClip && this.glbMoveAction && this.glbIdleAction) {
          this.glbMoveAction.setEffectiveWeight(1.0 - restSmooth);
          this.glbIdleAction.setEffectiveWeight(restSmooth);
          this.glbMoveAction.timeScale = 0.62 + 0.38 * (1.0 - restSmooth);
          this.glbMixer.update(dt * nodSlow);
        } else {
          const restTimeScale = 1.0 - restSmooth * 0.94;
          this.glbMixer.update(dt * nodSlow * restTimeScale);
        }
      }
      if (this.glbWalkRig && this.glbWalkRig.bones.length > 0) {
        const walkAmp = 1.0 - restSmooth;
        const phaseBase = elapsed * this.glbWalkRig.gaitSpeed + this._idlePhase;
        for (let bi = 0; bi < this.glbWalkRig.bones.length; bi++) {
          const entry = this.glbWalkRig.bones[bi];
          if (!entry.hasClipTrack) {
            entry.bone.quaternion.copy(entry.restQuat);
          }
          if (walkAmp > 0.001) {
            const phase = phaseBase + entry.phaseOffset;
            const angle =
              entry.role === "upper"
                ? Math.sin(phase) * this.glbWalkRig.strideAmp * walkAmp
                : -Math.max(0, Math.cos(phase)) * this.glbWalkRig.kneeAmp * walkAmp;
            _tmpQuat.setFromAxisAngle(entry.localPitchAxis, angle);
            entry.bone.quaternion.multiply(_tmpQuat);
          }
        }
      }
      if (this.glbWalkGaitAmp > 0.0005) {
        const effWalkAmp = this.glbWalkGaitAmp * (1.0 - restSmooth);
        for (const mat of this.glbMaterials) {
          if (mat.userData?.eldenUniforms?.uWalkGaitAmp) {
            mat.userData.eldenUniforms.uWalkGaitAmp.value = effWalkAmp;
          }
        }
      }
      if (this.glbJawRig && this.glbJawRig.bones.length > 0 && this._jawState) {
        let openRad = computeNaturalJawOpen(this._jawState, Math.max(0, dt), this.glbJawRig.maxOpenRad);
        if (this._roarTimer >= 0) {
          const roarP = Math.min(1.0, this._roarTimer / this._roarDuration);
          openRad = Math.min(this.glbJawRig.maxOpenRad + 0.16, openRad + Math.sin(roarP * Math.PI) * 0.16);
        }
        for (let ji = 0; ji < this.glbJawRig.bones.length; ji++) {
          const entry = this.glbJawRig.bones[ji];
          if (!entry.hasClipTrack) {
            entry.bone.quaternion.copy(entry.restQuat);
          }
          if (openRad > 1e-4) {
            _tmpQuat.setFromAxisAngle(entry.localOpenAxis, openRad);
            entry.bone.quaternion.multiply(_tmpQuat);
          }
        }
      }
      if (this.glbFinRig && this.glbFinRig.bones.length > 0) {
        this._finPhase = advanceFinPhase(
          this._finPhase,
          dt,
          this.glbFinRig.swimSpeed,
          restSmooth,
          this.glbFinRig.restSpeedScale
        );
        const ampFactor = 1.0 - restSmooth * (1.0 - this.glbFinRig.restAmpScale);
        for (let fi = 0; fi < this.glbFinRig.bones.length; fi++) {
          const entry = this.glbFinRig.bones[fi];
          if (!entry.hasClipTrack) {
            entry.bone.quaternion.copy(entry.restQuat);
          }
          const ph = this._finPhase + entry.phaseOffset;
          const flapAng = entry.side * Math.sin(ph) * this.glbFinRig.flapAmp * entry.segScale * ampFactor;
          const featherAng = Math.cos(ph) * this.glbFinRig.featherAmp * entry.segScale * ampFactor;
          _tmpQuat.setFromAxisAngle(entry.localRollAxis, flapAng);
          entry.bone.quaternion.multiply(_tmpQuat);
          _tmpQuat.setFromAxisAngle(entry.localPitchAxis, featherAng);
          entry.bone.quaternion.multiply(_tmpQuat);
        }
      }
      let effWaveAmp = this.glbSwimWaveAmp;
      if (!this.glbHasAnimation && this.glbSwimWaveAmp > 0.0005) {
        effWaveAmp =
          this.data.realm === "ocean"
            ? this.glbSwimWaveAmp * (1.0 - restSmooth * 0.62)
            : this.glbSwimWaveAmp * (1.0 - restSmooth * 0.72);
        for (const mat of this.glbMaterials) {
          if (mat.userData?.eldenUniforms?.uSwimWaveAmp) {
            mat.userData.eldenUniforms.uSwimWaveAmp.value = effWaveAmp;
          }
        }
      }
      if (this.glbRoot) {
        if (this.glbHasIdleClip) {
          this.glbRoot.position.set(0, 0, 0);
          this.glbRoot.rotation.set(0, 0, 0);
          this.glbRoot.scale.set(1, 1, 1);
        } else if (this.data.realm === "ocean") {
          this.glbRoot.position.set(0, restSmooth * Math.sin(t * 1.15) * 0.14, 0);
          this.glbRoot.rotation.set(
            restSmooth * Math.sin(t * 0.95) * 0.04,
            restSmooth * Math.sin(t * 0.55) * 0.06,
            restSmooth * Math.sin(t * 0.72) * 0.06
          );
          this.glbRoot.scale.set(1, 1, 1);
        } else if (this.data.realm === "land") {
          this.glbRoot.position.set(0, 0, 0);
          const breath = Math.sin(t * 1.45);
          this.glbRoot.scale.set(1 + restSmooth * breath * 0.014, 1 + restSmooth * breath * 0.022, 1);
          this.glbRoot.rotation.set(
            restSmooth * Math.sin(t * 1.45 - 0.6) * 0.025,
            restSmooth * Math.sin(t * 0.52) * 0.09,
            restSmooth * Math.sin(t * 0.78) * 0.018
          );
        }
      }
      if (this.glbHasAnimation && this.glbBoundBones.length > 0) {
        let hasWorldFallback = false;
        for (let b = 0; b < this.glbBoundBones.length; b++) {
          const entry = this.glbBoundBones[b];
          if (entry.chain && entry.chain.length > 0) {
            entry.curMatrix.identity();
            for (let k = 0; k < entry.chain.length; k++) {
              const node = entry.chain[k];
              node.updateMatrix();
              entry.curMatrix.multiply(node.matrix);
            }
          } else {
            if (!hasWorldFallback) {
              this.glbRoot.updateMatrixWorld(true);
              _normInvMatrix.copy(this.glbRoot.matrixWorld).invert();
              hasWorldFallback = true;
            }
            entry.curMatrix.multiplyMatrices(_normInvMatrix, entry.bone.matrixWorld);
          }
        }
        for (let i = 0; i < this.glbBaseSpineFrames.length; i++) {
          const base = this.glbBaseSpineFrames[i];
          const curr = this.currentSpineFrames[i];
          if (base.bindBones && base.bindBones.length > 0) {
            _accPos.set(0, 0, 0);
            _accNorm.set(0, 0, 0);
            _accBinorm.set(0, 0, 0);
            for (let j = 0; j < base.bindBones.length; j++) {
              const bb = base.bindBones[j];
              const m = this.glbBoundBones[bb.boneIdx].curMatrix;
              _bPos.copy(bb.localPos).applyMatrix4(m).multiplyScalar(bb.weight);
              _bNorm.copy(bb.localNormal).transformDirection(m).multiplyScalar(bb.weight);
              _bBinorm.copy(bb.localBinormal).transformDirection(m).multiplyScalar(bb.weight);
              _accPos.add(_bPos);
              _accNorm.add(_bNorm);
              _accBinorm.add(_bBinorm);
            }
            curr.pos.copy(_accPos);
            if (_accNorm.lengthSq() > 1e-6) {
              curr.normal.copy(_accNorm).normalize();
            } else {
              curr.normal.copy(base.normal);
            }
            if (_accBinorm.lengthSq() > 1e-6) {
              curr.binormal.copy(_accBinorm).normalize();
            } else {
              curr.binormal.copy(base.binormal);
            }
          } else {
            curr.pos.copy(base.pos);
            curr.normal.copy(base.normal);
            curr.binormal.copy(base.binormal);
          }
        }
      } else {
        let boneDx = 0;
        let boneDy = 0;
        let boneDz = 0;
        if (this.glbTorsoBone && this.glbTorsoRestPos && this.glbHasAnimation) {
          if (this.glbTorsoChain && this.glbTorsoChain.length > 0) {
            _tmpMatrix.identity();
            for (let i = 0; i < this.glbTorsoChain.length; i++) {
              const node = this.glbTorsoChain[i];
              node.updateMatrix();
              _tmpMatrix.multiply(node.matrix);
            }
            _tmpVec.setFromMatrixPosition(_tmpMatrix);
          } else {
            this.glbRoot.updateMatrixWorld(true);
            this.glbTorsoBone.getWorldPosition(_tmpVec);
            this.glbRoot.worldToLocal(_tmpVec);
          }
          boneDx = Math.max(-0.35, Math.min(0.35, _tmpVec.x - this.glbTorsoRestPos.x));
          boneDy = Math.max(-0.35, Math.min(0.35, _tmpVec.y - this.glbTorsoRestPos.y));
          boneDz = Math.max(-0.35, Math.min(0.35, _tmpVec.z - this.glbTorsoRestPos.z));
        }
        const len = Math.max(0.5, this.profile.length);
        const waveScale = Math.min(1.0, this.glbScale || 1.0);
        for (let i = 0; i < this.glbBaseSpineFrames.length; i++) {
          const base = this.glbBaseSpineFrames[i];
          const curr = this.currentSpineFrames[i];
          const spineFrac = Math.min(1, Math.max(0, 0.5 - base.pos.z / len));
          const waveX =
            effWaveAmp > 0.0005
              ? Math.sin(elapsed * this.profile.gaitSpeed - spineFrac * 4.6) *
                effWaveAmp *
                (0.12 + 0.88 * spineFrac) *
                waveScale
              : 0;
          const breathY =
            effWaveAmp > 0.0005 ? Math.sin(elapsed * 1.6 + spineFrac * 2.0) * 0.018 * waveScale : 0;
          curr.pos.set(base.pos.x + waveX + boneDx, base.pos.y + breathY + boneDy, base.pos.z + boneDz);
        }
      }
      const headFrame = interpolateSpineFrame(this.currentSpineFrames, 0.10, _scratchFrame);

      if (this._roarTimer >= 0) {
        this._roarTimer += dt;
        const p = this._roarTimer / this._roarDuration;
        if (p >= 1.0) {
          this._roarTimer = -1;
          this.roarRingMesh.visible = false;
          this.roarMat.opacity = 0.0;
        } else {
          this.roarRingMesh.position.set(headFrame.pos.x, headFrame.pos.y, headFrame.pos.z + 0.15);
          this.roarRingMesh.scale.setScalar(1.0 + p * 4.5);
          this.roarMat.opacity = (1.0 - p) * 0.85;
        }
      }

      updateEldenMaterialUniforms(this.glbMaterials, elapsed, focusFade);
      this.constellation.updateFromSpine(this.currentSpineFrames, elapsed, highlightedStarId, intStr);
      return;
    }

    this.currentSpineFrames = computeSpineFrames(this.profile, elapsed, this.nodAmount, undefined, this.currentSpineFrames);
    updateLoftedPositions(this.bodyMesh.geometry, this.currentSpineFrames);

    // Deform species sails/plates/flukes along swaying spine
    if (this.spineDorsalMesh) {
      deformSpineBoundGeometry(this.spineDorsalMesh.geometry, this.currentSpineFrames);
    }

    // Track head position & tangent orientation on cervical frame
    const headFrame = interpolateSpineFrame(this.currentSpineFrames, this.headRig.attachT, _scratchFrame);
    this.headGroup.position.copy(headFrame.pos);
    _negBinormal.copy(headFrame.binormal).negate();
    _negTangent.copy(headFrame.tangent).negate();
    _tmpMatrix.makeBasis(_negBinormal, headFrame.normal, _negTangent);
    this.headGroup.quaternion.setFromRotationMatrix(_tmpMatrix);
    if (this.profile.headAngle) {
      _tmpQuat.setFromAxisAngle(_pitchAxis, this.profile.headAngle);
      this.headGroup.quaternion.multiply(_tmpQuat);
    }

    // Advance silent roar state before jaw pitch so tests & visuals respond immediately
    let roarOpen = 0;
    if (this._roarTimer >= 0) {
      this._roarTimer += dt;
      const p = this._roarTimer / this._roarDuration;
      if (p >= 1.0) {
        this._roarTimer = -1;
        this.roarRingMesh.visible = false;
        this.roarMat.opacity = 0.0;
      } else {
        this.roarRingMesh.position.set(headFrame.pos.x, headFrame.pos.y, headFrame.pos.z + 0.15);
        this.roarRingMesh.scale.setScalar(1.0 + p * 4.5);
        this.roarMat.opacity = (1.0 - p) * 0.85;
        roarOpen = Math.sin(Math.min(1.0, p) * Math.PI) * 0.36;
      }
    }

    // Lower jaw opens subtly with breathing and wide during carnivore silent roar
    const breathJaw = 0.025 + 0.02 * Math.sin(elapsed * 1.6);
    this.jawGroup.rotation.x = breathJaw + roarOpen;

    // Articulated limb locomotion (walking strides, 2-joint wingbeats, hydrofoil strokes)
    const gaitFreq = this.profile.gaitSpeed * 1.45;
    const legRestMul = 1.0 - rest * 0.92;
    const flipperRestMul = 1.0 - rest * 0.65;
    for (const rig of this.limbRigs) {
      const f = interpolateSpineFrame(this.currentSpineFrames, rig.attachT, _scratchFrame);
      const dx = f.pos.x - rig.restFramePos.x;
      const dy = f.pos.y - rig.restFramePos.y;
      const dz = f.pos.z - rig.restFramePos.z;
      const phase = elapsed * gaitFreq + rig.phaseOffset;

      if (rig.role === "hindleg" || rig.role === "quadleg") {
        // Keep stance feet near ground plane while following lateral spine sway
        rig.rootGroup.position.set(
          rig.restSocket.x + dx,
          rig.restSocket.y + dy * 0.25,
          rig.restSocket.z + dz
        );
        const swing = Math.sin(phase);
        rig.rootGroup.rotation.x = swing * rig.strideAmp * legRestMul;
        if (rig.distalGroup) {
          // Bend knee/ankle anatomically backward (+rx) during forward swing so feet clear terrain
          const swingBend = Math.max(0, -Math.sin(phase) + 0.35 * Math.cos(phase));
          rig.distalGroup.rotation.x = swingBend * rig.kneeFlexAmp * legRestMul;
        }
      } else if (rig.role === "forearm") {
        rig.rootGroup.position.set(rig.restSocket.x + dx, rig.restSocket.y + dy, rig.restSocket.z + dz);
        rig.rootGroup.rotation.x = Math.sin(phase) * rig.strideAmp * legRestMul;
        if (rig.distalGroup) {
          rig.distalGroup.rotation.x = -0.10 + Math.cos(phase) * rig.kneeFlexAmp * legRestMul;
        }
      } else if (rig.role === "wing") {
        rig.rootGroup.position.set(rig.restSocket.x + dx, rig.restSocket.y + dy, rig.restSocket.z + dz);
        rig.rootGroup.rotation.z = rig.side * (Math.sin(phase) * rig.strideAmp + 0.05);
        rig.rootGroup.rotation.x = Math.cos(phase) * 0.08;
        if (rig.distalGroup) {
          rig.distalGroup.rotation.z = rig.side * (Math.sin(phase - 0.55) * rig.kneeFlexAmp - 0.06);
        }
      } else if (rig.role === "flipper") {
        rig.rootGroup.position.set(rig.restSocket.x + dx, rig.restSocket.y + dy, rig.restSocket.z + dz);
        rig.rootGroup.rotation.z = rig.side * Math.sin(phase) * rig.strideAmp * flipperRestMul;
        rig.rootGroup.rotation.x = Math.cos(phase) * 0.16 * flipperRestMul;
        rig.rootGroup.rotation.y = rig.side * Math.sin(phase) * 0.10 * flipperRestMul;
      } else if (rig.role === "trailing_leg") {
        rig.rootGroup.position.set(rig.restSocket.x + dx, rig.restSocket.y + dy, rig.restSocket.z + dz);
        rig.rootGroup.rotation.x = Math.sin(phase) * rig.strideAmp * legRestMul;
      }
    }

    updateEldenMaterialUniforms(this.shellMaterial, elapsed, focusFade);
    this.constellation.updateFromSpine(this.currentSpineFrames, elapsed, highlightedStarId, intStr);
  }

  getHitMeshes() {
    return this.hitMeshes;
  }

  getStarMeshes() {
    return this.constellation.starMeshes;
  }

  dispose() {
    for (const geo of this.ownedGeometries) {
      geo.dispose();
    }
    for (const mat of this.glbMaterials) {
      mat.dispose();
    }
    this.shellMaterial.dispose();
    this.roarMat.dispose();
    this.constellation.dispose();
  }
}
