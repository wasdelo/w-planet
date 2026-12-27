import * as THREE from "three";
import { sampleCraterNormalizedDist } from "./planet.js";

export const BERTIN_VARIABLES = [
  { key: "position", label: "1. Posizione", desc: "Regno (Cielo / Terra / Oceano) dalla trasversalità + attrazione verso ponti condivisi." },
  { key: "size", label: "2. Dimensione", desc: "Stazza 3D proporzionale al numero di concetti nel gruppo." },
  { key: "shape", label: "3. Forma", desc: "Specie anatomica (carnivori iconici garantiti + erbivori) dal ruolo nella rete." },
  { key: "color", label: "4. Colore", desc: "Tinta della nebulosa interna dall'area tematica (oro puro per ibridi)." },
  { key: "value", label: "5. Valore", desc: "Luminosità e radianza dalla padronanza SRS / consolidamento medio." },
  { key: "grain", label: "6. Grana", desc: "Densità e finezza della polvere cosmica interna dalla densità di legami." },
  { key: "orientation", label: "7. Orientamento", desc: "Angolo dei flussi stellari interni (15°–90°) dalla vitalità recente." },
];

const REALM_IT = { sky: "Cielo", land: "Terraferma", ocean: "Oceano" };
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const _camZero = new THREE.Vector3(0, 0, 0);
const _camAnchor = new THREE.Vector3();
const _camLocalUp = new THREE.Vector3();
const _camDelta = new THREE.Vector3();
const _camDesiredOffset = new THREE.Vector3();
const _camDesiredPos = new THREE.Vector3();
const _camAway = new THREE.Vector3();
const _alignUpScratch = new THREE.Vector3();
const _camGlideUp = new THREE.Vector3();
const _tourStartDir = new THREE.Vector3();
const _tourGoalDir = new THREE.Vector3();

export function computeContextualOrbitPosition(camera, controls, defaultOrbitPos) {
  const orbitDist = defaultOrbitPos.length();
  let dir = null;
  if (controls?.target && controls.target.lengthSq() > 1e-4) {
    dir = controls.target.clone().normalize();
  } else if (camera?.position && camera.position.lengthSq() > 1e-4) {
    dir = camera.position.clone().normalize();
  } else {
    dir = defaultOrbitPos.clone().normalize();
  }
  // Avoid exact OrbitControls pole gimbal lock
  if (Math.abs(dir.y) > 0.92) {
    const horizLen = Math.hypot(dir.x, dir.z);
    const scaleH = Math.sqrt(1.0 - 0.92 * 0.92);
    if (horizLen > 1e-4) {
      dir.x = (dir.x / horizLen) * scaleH;
      dir.z = (dir.z / horizLen) * scaleH;
    } else {
      dir.x = 0;
      dir.z = scaleH;
    }
    dir.y = Math.sign(dir.y) * 0.92;
    dir.normalize();
  }
  return dir.multiplyScalar(orbitDist);
}
const _tourCurrDir = new THREE.Vector3();
const _tourAxis = new THREE.Vector3();
const _tourQuat = new THREE.Quaternion();
const _tourPos = new THREE.Vector3();
const _tourUp = new THREE.Vector3();
const _tourRight = new THREE.Vector3();
const _tourOffset = new THREE.Vector3();
const _tourGoalCamPos = new THREE.Vector3();
const _tourGoalTarget = new THREE.Vector3();
const _tourGoalUp = new THREE.Vector3();
const _lblWorldPos = new THREE.Vector3();
const _lblProj = new THREE.Vector3();

function rotateUnitTowards(fromUnit, toUnit, frac, outVec) {
  const dot = THREE.MathUtils.clamp(fromUnit.dot(toUnit), -1.0, 1.0);
  if (dot > 0.99999) {
    return outVec.copy(fromUnit).lerp(toUnit, frac).normalize();
  }
  const ang = Math.acos(dot);
  if (dot < -0.9999) {
    _tourAxis.set(0, 1, 0);
    if (Math.abs(fromUnit.dot(_tourAxis)) > 0.9) _tourAxis.set(1, 0, 0);
    _tourAxis.crossVectors(fromUnit, _tourAxis).normalize();
  } else {
    _tourAxis.crossVectors(fromUnit, toUnit).normalize();
  }
  _tourQuat.setFromAxisAngle(_tourAxis, ang * frac);
  return outVec.copy(fromUnit).applyQuaternion(_tourQuat).normalize();
}

function syncControlsUp(controls, upVec) {
  if (controls?._quat && controls?._quatInverse) {
    controls._quat.setFromUnitVectors(upVec, WORLD_UP);
    controls._quatInverse.copy(controls._quat).invert();
  }
}

export class ContemplativeCameraController {
  constructor() {
    this.mode = "ORBIT";
    this.selectedCreatureId = null;
    this.selectedStarId = null;
    this.isCraterSelected = false;
    this._craterAnchor = new THREE.Vector3();
    this.targetShellFade = 1.0;
    this.immersionThreshold = 5.8;
    this.exitImmersionThreshold = 6.5;
    this._autoImmersionLatched = false;
    this._prevAnchor = new THREE.Vector3();
    this._hasPrevAnchor = false;
    this._localOffsetDir = new THREE.Vector3(0.95, 0.30, 0.0).normalize();
    this._followDistance = 16.0;
    this._companionDistance = 16.0;
    this._hasLateralFollow = false;
    this._userInteracting = false;
    this._wheelCooldown = 0;
    this._glide = null;
  }

  _startGlide(camera, controls, { endPos, endTarget, endUp, duration = 0.85, trackActor = null, onComplete = null } = {}) {
    if (!camera || !controls || !endPos || !endTarget) return;
    controls?._sphericalDelta?.set?.(0, 0, 0);
    controls?._panOffset?.set?.(0, 0, 0);
    const startUp = camera.up.lengthSq() > 1e-6 ? camera.up.clone().normalize() : WORLD_UP.clone();
    const goalUp = endUp && endUp.lengthSq() > 1e-6 ? endUp.clone().normalize() : WORLD_UP.clone();
    if (startUp.dot(goalUp) < -0.99) {
      startUp.x += 0.02;
      startUp.normalize();
    }
    this._glide = {
      elapsed: 0,
      duration: Math.max(0.05, duration),
      startPos: camera.position.clone(),
      startTarget: controls.target.clone(),
      startUp,
      endPos: endPos.clone(),
      endTarget: endTarget.clone(),
      endUp: goalUp,
      trackActor,
      lastActorPos: trackActor?.group?.position ? trackActor.group.position.clone() : null,
      onComplete,
    };
  }

  glideToOrbit(camera, controls, orbitPos, duration = 0.9) {
    this.resetOrbit();
    this._startGlide(camera, controls, {
      endPos: orbitPos,
      endTarget: _camZero,
      endUp: WORLD_UP,
      duration,
    });
  }

  selectCreature(creatureId) {
    this.selectedCreatureId = creatureId;
    this.selectedStarId = null;
    this.isCraterSelected = false;
    this.mode = "COMPANION";
    this.targetShellFade = 1.0;
    this._autoImmersionLatched = false;
    this._hasPrevAnchor = false;
    this._userInteracting = false;
    this._wheelCooldown = 0;
    this._glide = null;
  }

  selectStar(creatureId, starId) {
    this.selectedCreatureId = creatureId;
    this.selectedStarId = starId;
    this.isCraterSelected = false;
    this.mode = "CONSTELLATION";
    this.targetShellFade = 0.18;
    this._autoImmersionLatched = false;
    this._hasPrevAnchor = false;
    this._hasLateralFollow = false;
    this._userInteracting = false;
    this._wheelCooldown = 0;
    this._glide = null;
  }

  setZoomDistance(dist) {
    if (this._autoImmersionLatched) {
      if (dist >= this.exitImmersionThreshold) {
        this._autoImmersionLatched = false;
      }
      return;
    }
    if (this.mode === "COMPANION" && dist < this.immersionThreshold) {
      this.mode = "CONSTELLATION";
      this.targetShellFade = 0.18;
    } else if (this.mode === "CONSTELLATION" && !this.selectedStarId && dist >= this.exitImmersionThreshold) {
      this.mode = "COMPANION";
      this.targetShellFade = 1.0;
    }
  }

  selectCrater() {
    this.selectedCreatureId = null;
    this.selectedStarId = null;
    this.isCraterSelected = true;
    this.mode = "CRATER";
    this.targetShellFade = 1.0;
    this._autoImmersionLatched = false;
    this._hasPrevAnchor = false;
    this._hasLateralFollow = false;
    this._userInteracting = false;
    this._wheelCooldown = 0;
    this._glide = null;
  }

  focusOnCrater(camera, controls, craterCenterPos, opts = {}) {
    if (!craterCenterPos) return;
    this._craterAnchor.copy(craterCenterPos);
    const outDir = craterCenterPos.clone().normalize();
    const ref = Math.abs(outDir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const side = new THREE.Vector3().crossVectors(ref, outDir).normalize();
    const tangentUp = new THREE.Vector3().crossVectors(outDir, side).normalize();
    const aspect = camera?.aspect && camera.aspect > 0 ? camera.aspect : 1.0;
    const dist = 23.5 / Math.min(1.0, aspect);
    const camGoal = craterCenterPos
      .clone()
      .addScaledVector(outDir, dist * 0.94)
      .addScaledVector(side, dist * 0.30);
    if (opts?.animate) {
      this._startGlide(camera, controls, {
        endPos: camGoal,
        endTarget: craterCenterPos,
        endUp: tangentUp,
        duration: opts.duration ?? 0.85,
      });
      return;
    }
    this._alignCameraUp(camera, controls, tangentUp, 1.0);
    controls.target.copy(craterCenterPos);
    camera.position.copy(camGoal);
    camera.lookAt(craterCenterPos);
  }

  stepBack() {
    if (this.mode === "CONSTELLATION") {
      this.mode = "COMPANION";
      this.selectedStarId = null;
      this.targetShellFade = 1.0;
      this._autoImmersionLatched = true;
      if (this._hasLateralFollow) {
        this._followDistance = Math.max(this._followDistance, this._companionDistance || 16.0);
      }
    } else if (this.mode === "COMPANION" || this.mode === "CRATER") {
      this.resetOrbit();
    }
  }

  resetOrbit() {
    this.mode = "ORBIT";
    this.selectedCreatureId = null;
    this.selectedStarId = null;
    this.isCraterSelected = false;
    this.targetShellFade = 1.0;
    this._autoImmersionLatched = false;
    this._hasPrevAnchor = false;
    this._hasLateralFollow = false;
    this._userInteracting = false;
    this._wheelCooldown = 0;
    this._glide = null;
  }

  computeCompanionDistance(actor) {
    const scale = actor?.scaleFactor ?? actor?.data?.bertin?.size?.scale_factor ?? 1.0;
    return 15.5 * (0.8 + 0.25 * scale);
  }

  beginUserInteraction() {
    this._userInteracting = true;
    this._glide = null;
  }

  endUserInteraction(camera, controls, actor) {
    if (!this._userInteracting) return;
    this._userInteracting = false;
    if (this.mode === "COMPANION" && this._hasLateralFollow && actor?.group?.quaternion) {
      const worldOffset = camera.position.clone().sub(controls.target);
      const len = worldOffset.length();
      if (len > 1e-4) {
        this._followDistance = THREE.MathUtils.clamp(len, 2.4, 48.0);
        const invQuat = actor.group.quaternion.clone().invert();
        this._localOffsetDir = worldOffset.normalize().applyQuaternion(invQuat).normalize();
      }
    }
  }

  notifyUserWheel() {
    this._wheelCooldown = 0.35;
    this._glide = null;
  }

  _alignCameraUp(camera, controls, targetUp, alpha) {
    _alignUpScratch.copy(targetUp);
    if (_alignUpScratch.lengthSq() < 1e-6) _alignUpScratch.copy(WORLD_UP);
    _alignUpScratch.normalize();
    if (alpha >= 1) {
      camera.up.copy(_alignUpScratch);
    } else {
      if (camera.up.dot(_alignUpScratch) < -0.99) {
        camera.up.x += 0.02;
        camera.up.normalize();
      }
      camera.up.lerp(_alignUpScratch, alpha).normalize();
    }
    syncControlsUp(controls, camera.up);
  }

  preserveSelectionOnHotSwap(newPayload) {
    const creatures = newPayload?.creatures || [];
    if (!this.selectedCreatureId) return;
    const foundCreature = creatures.find((c) => c.id === this.selectedCreatureId);
    if (!foundCreature) {
      this.resetOrbit();
      return;
    }
    if (this.selectedStarId) {
      const foundStar = (foundCreature.stars || []).find((s) => s.id === this.selectedStarId);
      if (!foundStar) {
        this.selectCreature(foundCreature.id);
      }
    }
  }

  focusOnActor(camera, controls, actor, desiredDistance = null, lockedSideSign = null, opts = {}) {
    if (!actor) return;
    const dist = desiredDistance ?? this.computeCompanionDistance(actor);
    const targetPos = actor.group.position.clone();
    controls?._sphericalDelta?.set?.(0, 0, 0);
    controls?._panOffset?.set?.(0, 0, 0);

    let camGoal;
    let localUp;

    if (actor.group.quaternion) {
      const q = actor.group.quaternion;
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q).normalize();
      const sideSign =
        lockedSideSign !== null && lockedSideSign !== undefined
          ? lockedSideSign
          : camera.position.clone().sub(targetPos).dot(right) < 0
            ? -1
            : 1;
      this._localOffsetDir.set(sideSign * 0.97, 0.22, 0.0).normalize();
      const worldOffset = this._localOffsetDir.clone().applyQuaternion(q).multiplyScalar(dist);
      this._companionDistance = this.computeCompanionDistance(actor);
      this._followDistance = dist;
      this._hasLateralFollow = this.mode === "COMPANION";
      this._userInteracting = false;
      this._wheelCooldown = 0;
      localUp = targetPos.lengthSq() > 1e-6 ? targetPos.clone().normalize() : WORLD_UP.clone();
      camGoal = targetPos.clone().add(worldOffset);
    } else {
      const outDir = targetPos.clone().normalize();
      const side = new THREE.Vector3().crossVectors(outDir, new THREE.Vector3(0, 1, 0));
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
      side.normalize();
      camGoal = targetPos
        .clone()
        .addScaledVector(outDir, dist * 0.55)
        .addScaledVector(side, dist * 0.72);
      localUp = targetPos.lengthSq() > 1e-6 ? targetPos.clone().normalize() : WORLD_UP.clone();
    }

    if (opts?.animate) {
      this._startGlide(camera, controls, {
        endPos: camGoal,
        endTarget: targetPos,
        endUp: localUp,
        duration: opts.duration ?? 0.85,
        trackActor: actor,
      });
    } else {
      this._alignCameraUp(camera, controls, localUp, 1.0);
      controls.target.copy(targetPos);
      camera.position.copy(camGoal);
      camera.lookAt(targetPos);
    }

    this._prevAnchor.copy(targetPos);
    this._hasPrevAnchor = true;
  }

  updateThreeCamera(camera, controls, simulator, dt) {
    if (this._glide) {
      const g = this._glide;
      g.elapsed += Math.max(0, dt || 0);
      if (g.trackActor?.group?.position && g.lastActorPos) {
        _camDelta.subVectors(g.trackActor.group.position, g.lastActorPos);
        g.startPos.add(_camDelta);
        g.startTarget.add(_camDelta);
        g.endPos.add(_camDelta);
        g.endTarget.add(_camDelta);
        g.lastActorPos.copy(g.trackActor.group.position);
      }
      const rawT = g.duration > 0 ? Math.min(1, g.elapsed / g.duration) : 1;
      const ease = rawT * rawT * rawT * (rawT * (rawT * 6 - 15) + 10);
      camera.position.lerpVectors(g.startPos, g.endPos, ease);
      controls.target.lerpVectors(g.startTarget, g.endTarget, ease);
      _camGlideUp.copy(g.startUp).lerp(g.endUp, ease).normalize();
      this._alignCameraUp(camera, controls, _camGlideUp, 1.0);
      if (this.mode === "COMPANION" || this.mode === "CONSTELLATION") {
        this._prevAnchor.copy(controls.target);
        this._hasPrevAnchor = true;
        this.setZoomDistance(camera.position.distanceTo(controls.target));
      }
      if (rawT >= 1) {
        this._glide = null;
        if (g.onComplete) g.onComplete();
      }
      return;
    }
    if (this.mode === "CRATER" && this.isCraterSelected) {
      const alpha = dt > 0 ? 1 - Math.exp(-6.0 * dt) : 1;
      controls.target.lerp(this._craterAnchor, alpha);
      return;
    }
    if (this.mode === "ORBIT" || !this.selectedCreatureId) {
      const alpha = dt > 0 ? 1 - Math.exp(-4.5 * dt) : 1;
      controls.target.lerp(_camZero, alpha);
      this._alignCameraUp(camera, controls, WORLD_UP, alpha);
      this._hasPrevAnchor = false;
      return;
    }
    const actor = simulator.getActor(this.selectedCreatureId);
    if (!actor) {
      this.resetOrbit();
      return;
    }

    if (this.selectedStarId && actor.constellation.getStarWorldPosition(this.selectedStarId, _camAnchor)) {
      // Anchor on selected star
    } else {
      _camAnchor.copy(actor.group.position);
    }

    if (_camAnchor.lengthSq() > 1e-6) _camLocalUp.copy(_camAnchor).normalize();
    else _camLocalUp.copy(WORLD_UP);
    const upAlpha = dt > 0 ? 1 - Math.exp(-6.0 * dt) : 1;
    this._alignCameraUp(camera, controls, _camLocalUp, upAlpha);

    if (this._hasPrevAnchor) {
      _camDelta.subVectors(_camAnchor, this._prevAnchor);
      camera.position.add(_camDelta);
      controls.target.add(_camDelta);
    }

    if (
      this.mode === "COMPANION" &&
      this._hasLateralFollow &&
      actor.group.quaternion &&
      !this._userInteracting
    ) {
      if (this._wheelCooldown > 0) {
        this._wheelCooldown = Math.max(0, this._wheelCooldown - dt);
        this._followDistance = THREE.MathUtils.clamp(camera.position.distanceTo(controls.target), 2.4, 48.0);
      }
      _camDesiredOffset
        .copy(this._localOffsetDir)
        .applyQuaternion(actor.group.quaternion)
        .multiplyScalar(this._followDistance);
      _camDesiredPos.copy(_camAnchor).add(_camDesiredOffset);
      const posAlpha = dt > 0 ? 1 - Math.exp(-5.0 * dt) : 1;
      const tgtAlpha = dt > 0 ? 1 - Math.exp(-8.0 * dt) : 1;
      camera.position.lerp(_camDesiredPos, posAlpha);
      controls.target.lerp(_camAnchor, tgtAlpha);
    } else {
      const tgtAlpha = dt > 0 ? 1 - Math.exp(-6.0 * dt) : 1;
      controls.target.lerp(_camAnchor, tgtAlpha);
    }

    this._prevAnchor.copy(_camAnchor);
    this._hasPrevAnchor = true;

    let dist = camera.position.distanceTo(controls.target);
    if (this._autoImmersionLatched && dist < 7.8) {
      _camAway.subVectors(camera.position, controls.target);
      if (_camAway.lengthSq() < 1e-6) _camAway.set(0, 0.4, 1);
      _camAway.normalize();
      const pullAlpha = dt > 0 ? 1 - Math.exp(-6.0 * dt) : 1;
      const pulledDist = THREE.MathUtils.lerp(dist, 8.2, pullAlpha);
      camera.position.copy(controls.target).addScaledVector(_camAway, pulledDist);
      dist = pulledDist;
    }
    this.setZoomDistance(dist);
  }
}

export class PlanetTourController {
  constructor({
    cameraCtrl,
    dwellDuration = 10.0,
    transitionDuration = 3.8,
    planetRadius = 28.0,
    audio = null,
    audioSrc = "/assets/audio/tour_theme.mp3",
    onStateChange = null,
    onResetOrbit = null,
  }) {
    this.cameraCtrl = cameraCtrl;
    this.dwellDuration = dwellDuration;
    this.transitionDuration = transitionDuration;
    this.planetRadius = planetRadius;
    this.onStateChange = onStateChange;
    this.onResetOrbit = onResetOrbit;

    if (audio) {
      this._audio = audio;
    } else if (typeof Audio !== "undefined" && audioSrc) {
      const el = new Audio(audioSrc);
      el.loop = true;
      el.preload = "auto";
      el.volume = 0.85;
      this._audio = el;
    } else {
      this._audio = null;
    }

    this.active = false;
    this.phase = "IDLE"; // "IDLE" | "TRANSITION" | "FOLLOW"
    this.visitedIds = new Set();
    this.currentActorId = null;
    this.stopIndex = 0;
    this.totalStops = 0;
    this.dwellElapsed = 0;
    this.transitionElapsed = 0;

    this._startPos = new THREE.Vector3();
    this._startTarget = new THREE.Vector3();
    this._startUp = new THREE.Vector3(0, 1, 0);
    this._sideSign = 1;
    this._lastUiKey = "";
    this._uiDirty = false;
    this._goalScratch = {
      camPos: _tourGoalCamPos,
      target: _tourGoalTarget,
      up: _tourGoalUp,
      dist: 10,
      sideSign: 1,
    };
  }

  consumeUiDirty() {
    const rem = Math.max(0, Math.ceil(this.dwellDuration - this.dwellElapsed));
    const key = `${this.active ? 1 : 0}|${this.phase}|${this.stopIndex}|${this.currentActorId || ""}|${rem}`;
    if (key === this._lastUiKey && !this._uiDirty) return false;
    this._lastUiKey = key;
    this._uiDirty = false;
    return true;
  }

  start(camera, controls, simulator) {
    const actors = simulator?.getActors ? simulator.getActors() : [];
    if (!actors || actors.length === 0) return false;

    const first = actors.find((a) => a.data?.species === "trex") || actors[0];
    this.visitedIds.clear();
    this.visitedIds.add(first.id);
    this.totalStops = actors.length;
    this.stopIndex = 1;
    this.active = true;
    this.dwellElapsed = 0;
    this.transitionElapsed = 0;

    if (this._audio) {
      try {
        this._audio.currentTime = 0;
      } catch {
        // Ignore currentTime errors before metadata loads
      }
      const playRes = this._audio.play?.();
      if (playRes && typeof playRes.catch === "function") {
        playRes.catch(() => {});
      }
    }

    this._beginTransition(camera, controls, first);
    return true;
  }

  stop(controls, { resetView = true } = {}) {
    if (!this.active) return;
    this.active = false;
    this.phase = "IDLE";
    this.currentActorId = null;
    this.dwellElapsed = 0;
    this.transitionElapsed = 0;
    if (this._audio) {
      try {
        this._audio.pause?.();
        this._audio.currentTime = 0;
      } catch {
        // Ignore audio reset errors
      }
    }
    if (controls) controls.enabled = true;
    if (resetView) {
      this.cameraCtrl.resetOrbit();
      this.onResetOrbit?.();
    }
    this.onStateChange?.(this.getStatus());
  }

  _computeGoalPose(actor, refCamPos, lockedSideSign = null) {
    _tourGoalTarget.copy(actor.group.position);
    const dist = this.cameraCtrl.computeCompanionDistance(actor);
    if (_tourGoalTarget.lengthSq() > 1e-6) _tourGoalUp.copy(_tourGoalTarget).normalize();
    else _tourGoalUp.copy(WORLD_UP);

    if (actor.group.quaternion) {
      const q = actor.group.quaternion;
      _tourRight.set(1, 0, 0).applyQuaternion(q).normalize();
      let sideSign = lockedSideSign;
      if (sideSign === null || sideSign === undefined) {
        _tourOffset.copy(refCamPos).sub(_tourGoalTarget);
        sideSign = _tourOffset.dot(_tourRight) < 0 ? -1 : 1;
      }
      _tourOffset.set(sideSign * 0.97, 0.22, 0.0).normalize().applyQuaternion(q).multiplyScalar(dist);
      _tourGoalCamPos.copy(_tourGoalTarget).add(_tourOffset);
      this._goalScratch.dist = dist;
      this._goalScratch.sideSign = sideSign;
      return this._goalScratch;
    }

    _tourRight.crossVectors(_tourGoalUp, WORLD_UP);
    if (_tourRight.lengthSq() < 1e-4) _tourRight.set(1, 0, 0);
    _tourRight.normalize();
    _tourGoalCamPos
      .copy(_tourGoalTarget)
      .addScaledVector(_tourGoalUp, dist * 0.55)
      .addScaledVector(_tourRight, dist * 0.72);
    this._goalScratch.dist = dist;
    this._goalScratch.sideSign = 1;
    return this._goalScratch;
  }

  _beginTransition(camera, controls, nextActor) {
    this._startPos.copy(camera.position);
    this._startTarget.copy(controls?.target || nextActor.group.position);
    this._startUp.copy(camera.up).normalize();
    const initGoal = this._computeGoalPose(nextActor, camera.position);
    this._sideSign = initGoal.sideSign;

    this.currentActorId = nextActor.id;
    this.phase = "TRANSITION";
    this.transitionElapsed = 0;
    this.dwellElapsed = 0;
    if (controls) controls.enabled = false;
    this.cameraCtrl.selectCreature(nextActor.id);
    this.onStateChange?.(this.getStatus());
  }

  _advanceToNext(camera, controls, simulator, fromPos) {
    const actors = simulator?.getActors ? simulator.getActors() : [];
    let best = null;
    let bestDist = Infinity;
    for (const a of actors) {
      if (this.visitedIds.has(a.id)) continue;
      const d = fromPos ? a.group.position.distanceTo(fromPos) : 0;
      if (d < bestDist) {
        bestDist = d;
        best = a;
      }
    }
    if (!best) {
      this.stop(controls, { resetView: true });
      return;
    }
    this.visitedIds.add(best.id);
    this.stopIndex += 1;
    this._beginTransition(camera, controls, best);
  }

  update(dt, camera, controls, simulator) {
    if (!this.active) return;

    const actor = simulator?.getActor ? simulator.getActor(this.currentActorId) : null;
    if (!actor) {
      this._advanceToNext(camera, controls, simulator, this._startTarget);
      return;
    }

    if (this.phase === "TRANSITION") {
      this.transitionElapsed += dt;
      const t = Math.min(1.0, this.transitionElapsed / Math.max(0.05, this.transitionDuration));
      // C2 quintic smootherstep: zero velocity & zero acceleration at both endpoints
      const ease = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);

      const goal = this._computeGoalPose(actor, this._startPos, this._sideSign);

      if (this._startPos.lengthSq() > 1e-6) _tourStartDir.copy(this._startPos).normalize();
      else _tourStartDir.copy(WORLD_UP);
      if (goal.camPos.lengthSq() > 1e-6) _tourGoalDir.copy(goal.camPos).normalize();
      else _tourGoalDir.copy(WORLD_UP);

      const angSpan = Math.acos(THREE.MathUtils.clamp(_tourStartDir.dot(_tourGoalDir), -1.0, 1.0));
      rotateUnitTowards(_tourStartDir, _tourGoalDir, ease, _tourCurrDir);

      // Smooth C2 planetary clearance arc (no hard radial clamp kink)
      const rStart = this._startPos.length();
      const rGoal = goal.camPos.length();
      const baseR = THREE.MathUtils.lerp(rStart, rGoal, ease);
      const arcBell = Math.sin(ease * Math.PI);
      const arcBell2 = arcBell * arcBell;
      const minMidR = Math.max(this.planetRadius + 12.0, Math.min(rStart, rGoal));
      const clearanceLift = Math.max(0, minMidR - 0.5 * (rStart + rGoal));
      const arcR = baseR + (clearanceLift + angSpan * 6.5) * arcBell2;
      _tourPos.copy(_tourCurrDir).multiplyScalar(arcR);

      if (controls?.target) {
        controls.target.lerpVectors(this._startTarget, goal.target, ease);
      }
      rotateUnitTowards(this._startUp, goal.up, ease, _tourUp);
      camera.up.copy(_tourUp);
      syncControlsUp(controls, camera.up);
      camera.position.copy(_tourPos);
      camera.lookAt(controls?.target || goal.target);

      if (t >= 1.0) {
        this.phase = "FOLLOW";
        this.dwellElapsed = 0;
        this._uiDirty = true;
        if (controls) controls.enabled = true;
        this.cameraCtrl.selectCreature(actor.id);
        this.cameraCtrl.focusOnActor(camera, controls, actor, goal.dist, this._sideSign);
        this.onStateChange?.(this.getStatus());
      }
      return;
    }

    if (this.phase === "FOLLOW") {
      this.dwellElapsed += dt;
      if (this.dwellElapsed >= this.dwellDuration) {
        this._advanceToNext(camera, controls, simulator, actor.group.position);
      }
    }
  }

  getStatus() {
    return {
      active: this.active,
      phase: this.phase,
      currentActorId: this.currentActorId,
      stopIndex: this.stopIndex,
      totalStops: this.totalStops,
      remainingSec: Math.max(0, Math.ceil(this.dwellDuration - this.dwellElapsed)),
    };
  }

  isTransitioning() {
    return this.active && this.phase === "TRANSITION";
  }
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function normalizeSearchText(str) {
  return String(str ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function searchPlanetEntities(payload, query, limit = 18) {
  if (!payload) return [];
  const creatures = payload.creatures || [];
  const plankton = payload.plankton || [];
  const normQuery = normalizeSearchText(query);

  if (!normQuery) {
    const quick = [];
    const maxCreatures = Math.min(8, limit);
    for (let i = 0; i < creatures.length && quick.length < maxCreatures; i++) {
      const c = creatures[i];
      const count = c.bertin?.size?.concept_count ?? (c.stars?.length || 0);
      const domain = c.bertin?.color?.domain || "";
      quick.push({
        type: "creature",
        id: `creature:${c.id}`,
        creatureId: c.id,
        title: c.title || c.species_label || c.id,
        subtitle: `${c.species_label || "Dinosauro"}${domain ? ` · ${domain}` : ""} · ${count} ${count === 1 ? "stella" : "stelle"}`,
        badge: "Dinosauro",
        dotColor: c.bertin?.color?.rim_hex || c.bertin?.color?.hex || "#38bdf8",
        realm: c.realm || "land",
        score: 0,
      });
    }
    if (plankton.length > 0 && quick.length < limit) {
      quick.push({
        type: "crater",
        id: "crater:__broth__",
        title: "Brodo Primordiale",
        subtitle: `${plankton.length} ${plankton.length === 1 ? "organismo" : "organismi"} nel cratere`,
        badge: "Cratere",
        dotColor: "#86efac",
        score: 0,
      });
    }
    return quick;
  }

  const tokens = normQuery.split(/\s+/).filter(Boolean);
  const matches = [];

  for (const c of creatures) {
    const cTitle = c.title || c.species_label || c.id;
    const cDomain = c.bertin?.color?.domain || "";
    const cRealmIt = REALM_IT[c.realm] || c.realm || "";
    const cDot = c.bertin?.color?.rim_hex || c.bertin?.color?.hex || "#38bdf8";
    const cPrimary = normalizeSearchText(`${cTitle} ${c.species_label || ""}`);
    const cSecondary = normalizeSearchText(`${cDomain} ${cRealmIt} ${c.realm || ""}`);
    const cAll = `${cPrimary} ${cSecondary}`;

    if (tokens.every((t) => cAll.includes(t))) {
      let score = 3;
      const titleNorm = normalizeSearchText(cTitle);
      if (titleNorm === normQuery || normalizeSearchText(c.species_label) === normQuery) score += 120;
      else if (cPrimary.startsWith(normQuery)) score += 90;
      else if (cPrimary.includes(normQuery)) score += 60;
      for (const t of tokens) {
        score += cPrimary.includes(t) ? 20 : 8;
      }
      const count = c.bertin?.size?.concept_count ?? (c.stars?.length || 0);
      matches.push({
        type: "creature",
        id: `creature:${c.id}`,
        creatureId: c.id,
        title: cTitle,
        subtitle: `${c.species_label || "Dinosauro"}${cDomain ? ` · ${cDomain}` : ""} · ${count} ${count === 1 ? "stella" : "stelle"}`,
        badge: "Dinosauro",
        dotColor: cDot,
        realm: c.realm || "land",
        score,
      });
    }

    for (const s of c.stars || []) {
      const sTitle = s.label || s.id;
      const sPrimary = normalizeSearchText(sTitle);
      const sSecondary = normalizeSearchText(
        `${s.area || ""} ${s.category || ""} ${s.excerpt || ""} ${cTitle} ${c.species_label || ""} ${cDomain}`
      );
      const sAll = `${sPrimary} ${sSecondary}`;
      if (!tokens.every((t) => sAll.includes(t))) continue;

      let score = s.is_core_hub ? 4 : 0;
      if (sPrimary === normQuery) score += 120;
      else if (sPrimary.startsWith(normQuery)) score += 90;
      else if (sPrimary.includes(normQuery)) score += 60;
      for (const t of tokens) {
        score += sPrimary.includes(t) ? 20 : 8;
      }
      matches.push({
        type: "star",
        id: `star:${c.id}:${s.id}`,
        creatureId: c.id,
        starId: s.id,
        title: sTitle,
        subtitle: `${c.species_label || cTitle}${s.area ? ` · ${s.area}` : ""}${s.excerpt ? ` · ${s.excerpt}` : ""}`,
        badge: s.is_core_hub ? "Stella Core" : "Stella",
        dotColor: s.is_core_hub ? "#fde68a" : cDot,
        isCore: Boolean(s.is_core_hub),
        score,
      });
    }
  }

  for (const m of plankton) {
    const mTitle = m.label || m.id;
    const mPrimary = normalizeSearchText(mTitle);
    const mSecondary = normalizeSearchText(`${m.area || ""} ${m.excerpt || ""} brodo primordiale cratere organismo organismi`);
    const mAll = `${mPrimary} ${mSecondary}`;
    if (!tokens.every((t) => mAll.includes(t))) continue;

    let score = 0;
    if (mPrimary === normQuery) score += 120;
    else if (mPrimary.startsWith(normQuery)) score += 90;
    else if (mPrimary.includes(normQuery)) score += 60;
    for (const t of tokens) {
      score += mPrimary.includes(t) ? 20 : 8;
    }
    matches.push({
      type: "microbe",
      id: `microbe:${m.id}`,
      microbeId: m.id,
      title: mTitle,
      subtitle: `Brodo Primordiale${m.area ? ` · ${m.area}` : ""}${m.excerpt ? ` · ${m.excerpt}` : ""}`,
      badge: "Organismo",
      dotColor: m.hex || "#86efac",
      score,
    });
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.title.localeCompare(b.title, "it", { sensitivity: "base" });
  });
  return matches.slice(0, limit);
}

function formatSearchTitleWithMarks(title, query) {
  const raw = String(title ?? "");
  const tokens = String(query ?? "")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (tokens.length === 0) return escapeHtml(raw);
  const re = new RegExp(`(${tokens.join("|")})`, "gi");
  let out = "";
  let last = 0;
  for (const m of raw.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) out += escapeHtml(raw.slice(last, idx));
    out += `<mark>${escapeHtml(m[0])}</mark>`;
    last = idx + m[0].length;
  }
  if (last < raw.length) out += escapeHtml(raw.slice(last));
  return out;
}

export function initHudController({
  cameraCtrl,
  tourCtrl = null,
  dayNightCtrl = null,
  birthCtrl = null,
  soundscape = null,
  camera,
  controls,
  renderer,
  planet,
  simulator,
  onToggleNoise,
  onResetOrbit,
  onSelectBertinHighlight,
}) {
  const statsEl = document.getElementById("hud-stats");
  const bannerEl = document.getElementById("hud-status-banner");
  const tooltipEl = document.getElementById("hud-tooltip");
  const cardEl = document.getElementById("hud-card");
  const drawerEl = document.getElementById("hud-bertin-drawer");
  const legendListEl = document.getElementById("bertin-legend-list");
  const labelsEl = document.getElementById("hud-star-labels");
  const btnBrandMenu = document.getElementById("btn-brand-menu");
  const brandMenuEl = document.getElementById("hud-brand-menu");
  const btnConnectVault = document.getElementById("btn-connect-vault");
  const vaultOverlayEl = document.getElementById("hud-vault-overlay");
  const vaultFormEl = document.getElementById("hud-vault-form");
  const vaultInputEl = document.getElementById("hud-vault-input");
  const btnVaultClose = document.getElementById("btn-vault-close");
  const btnVaultCancel = document.getElementById("btn-vault-cancel");
  const vaultStatusBadgeEl = document.getElementById("vault-status-badge");
  const vaultCurrentPathEl = document.getElementById("vault-current-path");
  const vaultFeedbackEl = document.getElementById("hud-vault-feedback");
  const btnBertin = document.getElementById("btn-bertin");
  const btnCloseBertin = document.getElementById("btn-close-bertin");
  const btnBroth = document.getElementById("btn-broth");
  const btnTour = document.getElementById("btn-tour");
  const btnDayNight = document.getElementById("btn-daynight");
  const btnSound = document.getElementById("btn-sound");
  const btnContemplative = document.getElementById("btn-contemplative");
  const contemplativeExitBtn = document.getElementById("hud-contemplative-exit");
  const tourBarEl = document.getElementById("hud-tour-bar");
  const tourLabelEl = document.getElementById("hud-tour-label");
  const btnExitTour = document.getElementById("btn-exit-tour");
  const simBarEl = document.getElementById("hud-sim-bar");
  const simLabelEl = document.getElementById("hud-sim-label");
  const btnExitSim = document.getElementById("btn-exit-sim");
  const btnReset = document.getElementById("btn-reset");
  const toggleNoise = document.getElementById("toggle-noise");
  const btnSearch = document.getElementById("btn-search");
  const searchOverlayEl = document.getElementById("hud-search-overlay");
  const searchInputEl = document.getElementById("hud-search-input");
  const btnSearchClear = document.getElementById("btn-search-clear");
  const searchResultsEl = document.getElementById("hud-search-results");
  const searchCountEl = document.getElementById("hud-search-count");

  let currentPayload = null;
  let activeBertinKey = null;
  let isCardMinimized = false;
  let showStarCallouts = false;
  let showCrossDinosaurLinks = false;
  let hoveredStarId = null;
  let hoverFromCanvas = false;
  let isSearchOpen = false;
  let isVaultModalOpen = false;
  let searchResults = [];
  let searchActiveIndex = 0;
  let focusedMicrobeId = null;
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDownPos = { x: 0, y: 0 };
  let lastTourActive = null;
  let lastTourText = "";

  function updateTourUi(status) {
    const active = Boolean(status?.active);
    let labelText = "";
    if (active) {
      const actor = status.currentActorId ? simulator.getActor(status.currentActorId) : null;
      const name = actor?.data?.species_label || actor?.data?.title || "Dinosauro";
      labelText =
        status.phase === "TRANSITION"
          ? `Tour ${status.stopIndex}/${status.totalStops} · Spostamento verso ${name}…`
          : `Tour ${status.stopIndex}/${status.totalStops} · ${name} · ${status.remainingSec}s`;
    }

    if (lastTourActive !== active) {
      lastTourActive = active;
      if (btnTour) {
        btnTour.textContent = active ? "Esci dal tour" : "Tour";
        btnTour.classList.toggle("is-tour-active", active);
      }
      if (tourBarEl) {
        tourBarEl.classList.toggle("hidden", !active);
      }
    }
    if (tourLabelEl && labelText !== lastTourText) {
      lastTourText = labelText;
      tourLabelEl.textContent = labelText;
    }
  }

  function updateSimUi(status) {
    const active = Boolean(status?.active);
    simBarEl?.classList.toggle("hidden", !active);
    if (active && simLabelEl) {
      const phaseLabels = {
        EMERGE: "Uovo di stelle in emersione dal brodo…",
        HATCH: `Schiusa di ${status.label}…`,
        LEAP: `${status.label} salta fuori dal cratere…`,
        GLIDE_VEIL: `${status.label} scivola sul velo d'acqua verso il mare…`,
        SWIM_CROSSING: `${status.label} nuota verso la costa…`,
        TRAVEL: `${status.label} raggiunge il suo bioma…`,
        SETTLED: `Simulazione: ${status.label} (temporaneo)`,
      };
      simLabelEl.textContent = phaseLabels[status.phase] || `Simulazione: ${status.label}`;
    }
  }

  function syncHoveredListHighlight() {
    if (!cardEl) return;
    cardEl.querySelectorAll(".creature-star-item[data-star-id]").forEach((btn) => {
      const sid = btn.getAttribute("data-star-id");
      btn.classList.toggle("is-hovered", Boolean(hoveredStarId && sid === hoveredStarId));
    });
  }

  function renderBertinLegend() {
    legendListEl.innerHTML = BERTIN_VARIABLES.map(
      (v) => `
      <button type="button" class="bertin-item ${activeBertinKey === v.key ? "active" : ""}" data-bkey="${v.key}">
        <strong>${escapeHtml(v.label)}</strong>
        <span>${escapeHtml(v.desc)}</span>
      </button>`
    ).join("");
    legendListEl.querySelectorAll("[data-bkey]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-bkey");
        activeBertinKey = activeBertinKey === key ? null : key;
        renderBertinLegend();
        if (onSelectBertinHighlight) onSelectBertinHighlight(activeBertinKey);
      });
    });
  }
  renderBertinLegend();

  function closeBrandMenu() {
    if (!brandMenuEl || brandMenuEl.classList.contains("hidden")) return;
    brandMenuEl.classList.add("hidden");
    btnBrandMenu?.classList.remove("is-open");
    btnBrandMenu?.setAttribute("aria-expanded", "false");
  }

  function toggleBrandMenu() {
    if (!brandMenuEl) return;
    const willOpen = brandMenuEl.classList.contains("hidden");
    brandMenuEl.classList.toggle("hidden", !willOpen);
    btnBrandMenu?.classList.toggle("is-open", willOpen);
    btnBrandMenu?.setAttribute("aria-expanded", willOpen ? "true" : "false");
  }

  btnBrandMenu?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    toggleBrandMenu();
  });

  window.addEventListener("pointerdown", (ev) => {
    if (!brandMenuEl || brandMenuEl.classList.contains("hidden")) return;
    const target = ev.target;
    if (brandMenuEl.contains(target) || btnBrandMenu?.contains(target)) return;
    closeBrandMenu();
  });

  btnBertin?.addEventListener("click", () => {
    closeBrandMenu();
    drawerEl.classList.toggle("hidden");
    btnBertin.classList.toggle("active", !drawerEl.classList.contains("hidden"));
  });
  btnCloseBertin?.addEventListener("click", () => {
    drawerEl.classList.add("hidden");
    btnBertin?.classList.remove("active");
  });
  btnBroth?.addEventListener("click", () => {
    if (!planet?.craterWorldCenter) return;
    closeBrandMenu();
    if (tourCtrl?.active) tourCtrl.stop(controls, { resetView: false });
    if (birthCtrl?.simSession?.active) birthCtrl.stopSimulation({ resetCamera: false });
    tooltipEl?.classList.add("hidden");
    isCardMinimized = false;
    showStarCallouts = false;
    showCrossDinosaurLinks = false;
    hoveredStarId = null;
    hoverFromCanvas = false;
    focusedMicrobeId = null;
    cameraCtrl.selectCrater();
    cameraCtrl.focusOnCrater(camera, controls, planet.craterWorldCenter, { animate: true });
    renderCard();
  });
  btnTour?.addEventListener("click", () => {
    if (!tourCtrl) return;
    if (tourCtrl.active) {
      isCardMinimized = false;
      showStarCallouts = false;
      hoveredStarId = null;
      hoverFromCanvas = false;
      focusedMicrobeId = null;
      tourCtrl.stop(controls, { resetView: true });
      renderCard();
    } else {
      isCardMinimized = false;
      showStarCallouts = false;
      hoveredStarId = null;
      hoverFromCanvas = false;
      focusedMicrobeId = null;
      if (birthCtrl?.simSession?.active) {
        birthCtrl.stopSimulation({ resetCamera: false });
      }
      tooltipEl?.classList.add("hidden");
      tourCtrl.start(camera, controls, simulator);
      renderCard();
    }
  });
  btnExitTour?.addEventListener("click", () => {
    if (!tourCtrl) return;
    isCardMinimized = false;
    showStarCallouts = false;
    hoveredStarId = null;
    hoverFromCanvas = false;
    focusedMicrobeId = null;
    tourCtrl.stop(controls, { resetView: true });
    renderCard();
  });
  btnExitSim?.addEventListener("click", () => {
    if (!birthCtrl) return;
    isCardMinimized = false;
    showStarCallouts = false;
    hoveredStarId = null;
    hoverFromCanvas = false;
    focusedMicrobeId = null;
    birthCtrl.stopSimulation({ resetCamera: true, camera, controls, onResetOrbit });
    renderCard();
  });
  btnReset?.addEventListener("click", () => {
    if (tourCtrl?.active) tourCtrl.stop(controls, { resetView: false });
    if (birthCtrl?.simSession?.active) birthCtrl.stopSimulation({ resetCamera: false });
    isCardMinimized = false;
    showStarCallouts = false;
    showCrossDinosaurLinks = false;
    hoveredStarId = null;
    hoverFromCanvas = false;
    focusedMicrobeId = null;
    cameraCtrl.resetOrbit();
    if (onResetOrbit) onResetOrbit();
    renderCard();
  });
  toggleNoise?.addEventListener("change", () => {
    if (onToggleNoise) onToggleNoise(Boolean(toggleNoise.checked));
  });

  function updateDayNightUi(state) {
    if (!btnDayNight || !state) return;
    btnDayNight.textContent = state.label;
    btnDayNight.classList.toggle("is-cycle", state.mode === "cycle");
    btnDayNight.classList.toggle("is-sunset", state.mode === "sunset");
    btnDayNight.classList.toggle("is-night", state.mode === "night");
  }
  if (dayNightCtrl) {
    updateDayNightUi(dayNightCtrl.getUiState());
  }
  btnDayNight?.addEventListener("click", () => {
    if (!dayNightCtrl) return;
    dayNightCtrl.cycleMode();
    updateDayNightUi(dayNightCtrl.getUiState());
  });

  function updateSoundUi(state = soundscape?.getStatus?.()) {
    if (!btnSound || !state) return;
    const isMuted = Boolean(state.muted);
    btnSound.classList.toggle("is-muted", isMuted);
    btnSound.setAttribute("aria-pressed", isMuted ? "false" : "true");
    btnSound.title = isMuted
      ? "Audio disattivato — attiva (M)"
      : "Paesaggio sonoro spaziale — silenzia (M)";
  }
  if (soundscape) {
    updateSoundUi(soundscape.getStatus());
    const unlockSoundOnce = (ev) => {
      if (btnSound && ev?.target && btnSound.contains(ev.target)) {
        return;
      }
      if (!soundscape.muted && (!soundscape.initialized || soundscape.ctx?.state === "suspended")) {
        soundscape.ensureStarted();
      }
      if (soundscape.ctx?.state === "running") {
        window.removeEventListener("pointerdown", unlockSoundOnce);
        window.removeEventListener("keydown", unlockSoundOnce);
      }
    };
    window.addEventListener("pointerdown", unlockSoundOnce, { passive: true });
    window.addEventListener("keydown", unlockSoundOnce, { passive: true });
  }
  btnSound?.addEventListener("click", () => {
    if (!soundscape) return;
    soundscape.toggleMute();
    updateSoundUi(soundscape.getStatus());
  });

  let isContemplative = false;
  let contemplativeIdleTimer = null;

  function _clearContemplativeIdleTimer() {
    if (contemplativeIdleTimer !== null) {
      clearTimeout(contemplativeIdleTimer);
      contemplativeIdleTimer = null;
    }
  }

  function _scheduleContemplativeIdleHide() {
    _clearContemplativeIdleTimer();
    if (!isContemplative || !contemplativeExitBtn) return;
    contemplativeExitBtn.classList.remove("is-idle-hidden");
    contemplativeIdleTimer = setTimeout(() => {
      if (isContemplative) {
        contemplativeExitBtn.classList.add("is-idle-hidden");
      }
    }, 3500);
  }

  function setContemplativeMode(flag) {
    isContemplative = Boolean(flag);
    document.body.classList.toggle("is-contemplative", isContemplative);
    btnContemplative?.classList.toggle("active", isContemplative);
    btnContemplative?.setAttribute("aria-pressed", isContemplative ? "true" : "false");
    if (isContemplative) {
      if (isSearchOpen) closeSearch();
      tooltipEl?.classList.add("hidden");
      contemplativeExitBtn?.classList.remove("hidden");
      _scheduleContemplativeIdleHide();
    } else {
      _clearContemplativeIdleTimer();
      contemplativeExitBtn?.classList.add("hidden");
      contemplativeExitBtn?.classList.remove("is-idle-hidden");
    }
  }

  btnContemplative?.addEventListener("click", () => {
    setContemplativeMode(!isContemplative);
  });
  contemplativeExitBtn?.addEventListener("click", () => {
    setContemplativeMode(false);
  });
  window.addEventListener("mousemove", () => {
    if (isContemplative) {
      _scheduleContemplativeIdleHide();
    }
  }, { passive: true });

  function syncSearchActiveRow() {
    if (!searchResultsEl) return;
    const rows = searchResultsEl.querySelectorAll(".search-result-item");
    rows.forEach((row, idx) => {
      const active = idx === searchActiveIndex;
      row.classList.toggle("is-active", active);
      row.setAttribute("aria-selected", active ? "true" : "false");
      if (active) row.scrollIntoView({ block: "nearest" });
    });
  }

  function activateSearchResult(item) {
    if (!item) return;
    closeSearch();
    if (tourCtrl?.active) tourCtrl.stop(controls, { resetView: false });
    tooltipEl?.classList.add("hidden");
    isCardMinimized = false;
    hoveredStarId = null;
    hoverFromCanvas = false;

    if (item.type === "creature") {
      focusedMicrobeId = null;
      cameraCtrl.selectCreature(item.creatureId);
      const act = simulator.getActor(item.creatureId);
      if (act) cameraCtrl.focusOnActor(camera, controls, act, null, null, { animate: true });
      renderCard();
      return;
    }

    if (item.type === "star") {
      focusedMicrobeId = null;
      cameraCtrl.selectStar(item.creatureId, item.starId);
      const act = simulator.getActor(item.creatureId);
      if (act) cameraCtrl.focusOnActor(camera, controls, act, 4.3, null, { animate: true });
      renderCard();
      return;
    }

    if (item.type === "microbe" || item.type === "crater") {
      focusedMicrobeId = item.type === "microbe" ? item.microbeId : null;
      cameraCtrl.selectCrater();
      cameraCtrl.focusOnCrater(camera, controls, planet?.craterWorldCenter, { animate: true });
      renderCard();
      if (focusedMicrobeId && cardEl) {
        const highlighted = cardEl.querySelector(".crater-microbe-item.is-highlighted");
        highlighted?.scrollIntoView({ block: "nearest" });
      }
    }
  }

  function renderSearchResults() {
    if (!searchResultsEl || !searchInputEl) return;
    const query = searchInputEl.value || "";
    btnSearchClear?.classList.toggle("hidden", query.length === 0);
    searchResults = searchPlanetEntities(currentPayload, query, 18);
    if (searchResults.length === 0) {
      searchActiveIndex = 0;
      searchResultsEl.innerHTML = `<div class="search-empty">Nessun risultato per "<strong>${escapeHtml(query.trim())}</strong>"</div>`;
      if (searchCountEl) searchCountEl.textContent = "0 risultati";
      return;
    }
    searchActiveIndex = Math.max(0, Math.min(searchActiveIndex, searchResults.length - 1));
    const header = !query.trim() ? `<div class="search-section-label">Esplora rapidamente</div>` : "";
    searchResultsEl.innerHTML =
      header +
      searchResults
        .map(
          (item, idx) => `
          <button type="button" role="option" aria-selected="${idx === searchActiveIndex ? "true" : "false"}" class="search-result-item ${idx === searchActiveIndex ? "is-active" : ""}" data-search-idx="${idx}">
            <span class="search-result-dot" style="background:${escapeHtml(item.dotColor || "#38bdf8")};color:${escapeHtml(item.dotColor || "#38bdf8")}"></span>
            <div class="search-result-text">
              <div class="search-result-title">${formatSearchTitleWithMarks(item.title, query)}</div>
              <div class="search-result-sub">${escapeHtml(item.subtitle || "")}</div>
            </div>
            <span class="search-badge">${escapeHtml(item.badge || "")}</span>
          </button>`
        )
        .join("");

    if (searchCountEl) {
      searchCountEl.textContent = !query.trim()
        ? "Esplora rapidamente"
        : `${searchResults.length} ${searchResults.length === 1 ? "risultato" : "risultati"}`;
    }

    searchResultsEl.querySelectorAll("[data-search-idx]").forEach((btn) => {
      const idx = Number(btn.getAttribute("data-search-idx"));
      btn.addEventListener("mouseenter", () => {
        searchActiveIndex = idx;
        syncSearchActiveRow();
      });
      btn.addEventListener("click", () => {
        activateSearchResult(searchResults[idx]);
      });
    });
  }

  function openVaultConnector() {
    closeBrandMenu();
    if (window.webkit?.messageHandlers?.wPlanetChooseVault) {
      window.webkit.messageHandlers.wPlanetChooseVault.postMessage({});
      return;
    }
    if (!vaultOverlayEl) return;
    isVaultModalOpen = true;
    vaultOverlayEl.classList.remove("hidden");
    const status = currentPayload?.vault_status || "demo";
    if (vaultStatusBadgeEl) {
      const isOk = status === "ok";
      vaultStatusBadgeEl.textContent = isOk ? "Connesso" : "Modalità Demo";
      vaultStatusBadgeEl.classList.toggle("is-ok", isOk);
    }
    if (vaultCurrentPathEl) {
      vaultCurrentPathEl.textContent = currentPayload?.vault_path || "";
    }
    if (vaultInputEl) {
      vaultInputEl.value = currentPayload?.vault_path || "";
      vaultInputEl.focus();
      vaultInputEl.select();
    }
    vaultFeedbackEl?.classList.add("hidden");
  }

  function closeVaultModal() {
    if (!vaultOverlayEl) return;
    isVaultModalOpen = false;
    vaultOverlayEl.classList.add("hidden");
    vaultInputEl?.blur();
  }

  btnConnectVault?.addEventListener("click", () => {
    openVaultConnector();
  });
  btnVaultClose?.addEventListener("click", () => closeVaultModal());
  btnVaultCancel?.addEventListener("click", () => closeVaultModal());
  vaultOverlayEl?.addEventListener("mousedown", (ev) => {
    if (ev.target === vaultOverlayEl) closeVaultModal();
  });
  vaultFormEl?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const vp = vaultInputEl?.value?.trim() || "";
    if (!vp) {
      if (vaultFeedbackEl) {
        vaultFeedbackEl.textContent = "Inserisci il percorso di una cartella Obsidian valida.";
        vaultFeedbackEl.classList.remove("hidden", "is-ok");
      }
      return;
    }
    try {
      const res = await fetch("/api/config/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vault_path: vp }),
      });
      const data = await res.json();
      if (!res.ok || data.vault_status !== "ok") {
        const reason =
          data.vault_status === "permission_denied"
            ? "Permessi insufficienti per leggere questa cartella."
            : "Cartella non trovata. Verifica il percorso e riprova.";
        if (vaultFeedbackEl) {
          vaultFeedbackEl.textContent = reason;
          vaultFeedbackEl.classList.remove("hidden", "is-ok");
        }
        return;
      }
      if (vaultFeedbackEl) {
        vaultFeedbackEl.textContent = "Vault collegato! Aggiornamento pianeta…";
        vaultFeedbackEl.classList.remove("hidden");
        vaultFeedbackEl.classList.add("is-ok");
      }
      setTimeout(() => {
        closeVaultModal();
        window.location.reload();
      }, 350);
    } catch {
      if (vaultFeedbackEl) {
        vaultFeedbackEl.textContent = "Errore di connessione al server locale.";
        vaultFeedbackEl.classList.remove("hidden", "is-ok");
      }
    }
  });

  function openSearch() {
    if (!searchOverlayEl || !searchInputEl) return;
    isSearchOpen = true;
    searchActiveIndex = 0;
    searchOverlayEl.classList.remove("hidden");
    renderSearchResults();
    searchInputEl.focus();
    searchInputEl.select();
  }

  function closeSearch() {
    if (!searchOverlayEl) return;
    isSearchOpen = false;
    searchOverlayEl.classList.add("hidden");
    searchInputEl?.blur();
  }

  btnSearch?.addEventListener("click", () => {
    if (isSearchOpen) closeSearch();
    else openSearch();
  });
  searchOverlayEl?.addEventListener("mousedown", (ev) => {
    if (ev.target === searchOverlayEl) closeSearch();
  });
  searchInputEl?.addEventListener("input", () => {
    searchActiveIndex = 0;
    renderSearchResults();
  });
  btnSearchClear?.addEventListener("click", () => {
    if (!searchInputEl) return;
    searchInputEl.value = "";
    searchActiveIndex = 0;
    renderSearchResults();
    searchInputEl.focus();
  });
  searchInputEl?.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      if (searchResults.length > 0) {
        searchActiveIndex = (searchActiveIndex + 1) % searchResults.length;
        syncSearchActiveRow();
      }
      return;
    }
    if (ev.key === "ArrowUp") {
      ev.preventDefault();
      if (searchResults.length > 0) {
        searchActiveIndex = (searchActiveIndex - 1 + searchResults.length) % searchResults.length;
        syncSearchActiveRow();
      }
      return;
    }
    if (ev.key === "Enter") {
      ev.preventDefault();
      if (searchResults[searchActiveIndex]) {
        activateSearchResult(searchResults[searchActiveIndex]);
      }
      return;
    }
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      closeSearch();
    }
  });

  function updateStatsAndBanner(payload) {
    currentPayload = payload;
    const st = payload?.stats || {};
    if (statsEl) {
      statsEl.textContent = `Cielo ${st.sky_count ?? 0} · Terra ${st.land_count ?? 0} · Oceano ${st.ocean_count ?? 0} · Organismi ${st.plankton_count ?? 0}`;
    }
    if (bannerEl) {
      let msg = "";
      if (payload.vault_status === "permission_denied") {
        msg = "Modalità Demo — Consenti l'accesso al vault o scegli la cartella.";
      } else if (payload.vault_status === "not_found") {
        msg = "Modalità Demo — Cartella vault non trovata.";
      } else if (payload.vault_status === "demo") {
        msg = "Ecosistema Dimostrativo — Collega un vault Obsidian per popolare il pianeta.";
      }
      if (msg) {
        bannerEl.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button" class="banner-action-btn">Collega Vault</button>`;
        bannerEl.querySelector(".banner-action-btn")?.addEventListener("click", () => {
          openVaultConnector();
        });
        bannerEl.classList.remove("hidden");
      } else {
        bannerEl.classList.add("hidden");
      }
    }
    if (isSearchOpen) renderSearchResults();
  }

  function findConnectedStars(starId) {
    if (!currentPayload) return [];
    const results = [];
    const seen = new Set();
    const allStarsById = new Map();
    for (const c of currentPayload.creatures || []) {
      for (const s of c.stars || []) allStarsById.set(s.id, { star: s, creature: c });
      for (const [a, b] of c.internal_links || []) {
        const other = a === starId ? b : b === starId ? a : null;
        if (other && !seen.has(other)) {
          seen.add(other);
          results.push({ starId: other, creatureId: c.id, isBridge: false });
        }
      }
    }
    for (const br of currentPayload.inter_creature_bridges || []) {
      if (br.source_star === starId && !seen.has(br.target_star)) {
        seen.add(br.target_star);
        results.push({ starId: br.target_star, creatureId: br.target_creature, isBridge: true });
      } else if (br.target_star === starId && !seen.has(br.source_star)) {
        seen.add(br.source_star);
        results.push({ starId: br.source_star, creatureId: br.source_creature, isBridge: true });
      }
    }
    return results
      .map((r) => {
        const meta = allStarsById.get(r.starId);
        return meta ? { ...r, label: meta.star.label, species: meta.creature.species_label } : null;
      })
      .filter(Boolean);
  }

  function renderCard() {
    if (!cardEl || !currentPayload || cameraCtrl.mode === "ORBIT") {
      cardEl?.classList.remove("is-minimized");
      cardEl?.classList.add("hidden");
      return;
    }

    if (cameraCtrl.mode === "CRATER") {
      const microbes = currentPayload.plankton || [];
      if (isCardMinimized) {
        cardEl.classList.add("is-minimized");
        cardEl.classList.remove("hidden");
        cardEl.innerHTML = `
          <button id="btn-expand-card" class="card-minimized-btn" type="button" title="Espandi scheda: Brodo Primordiale" aria-label="Espandi scheda">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="3"></rect>
              <line x1="7" y1="9" x2="17" y2="9"></line>
              <line x1="7" y1="13" x2="14" y2="13"></line>
            </svg>
          </button>
        `;
        cardEl.querySelector("#btn-expand-card")?.addEventListener("click", () => {
          isCardMinimized = false;
          renderCard();
        });
        return;
      }

      cardEl.classList.remove("is-minimized");
      const listHtml =
        microbes.length > 0
          ? `<div class="crater-microbe-list">${microbes
              .map(
                (m) => `
              <div class="crater-microbe-item ${focusedMicrobeId && m.id === focusedMicrobeId ? "is-highlighted" : ""}" data-microbe-id="${escapeHtml(m.id)}">
                <span class="crater-microbe-dot" style="background:${escapeHtml(m.hex || "#86efac")}"></span>
                <div class="crater-microbe-meta">
                  <div class="crater-microbe-name">${escapeHtml(m.label || m.id)}</div>
                  <div class="crater-microbe-area">${escapeHtml(m.area || "Concetto isolato")}${m.excerpt ? ` · ${escapeHtml(m.excerpt)}` : ""}</div>
                </div>
                <a class="crater-microbe-open" href="${escapeHtml(m.obsidian_url || "#")}">Apri</a>
              </div>`
              )
              .join("")}</div>`
          : `<div class="card-excerpt">Nessun concetto isolato nel brodo primordiale in questa vista (tutti i concetti formano dinosauri).</div>`;

      cardEl.innerHTML = `
        <div class="card-head">
          <div class="card-eyebrow">Brodo Primordiale · Cratere</div>
          <button id="btn-minimize-card" class="icon-btn card-min-btn" type="button" title="Riduci ad icona" aria-label="Riduci scheda ad icona">—</button>
        </div>
        <div class="card-title">Organismi nel Cratere (${microbes.length})</div>
        ${listHtml}
        <div class="card-actions">
          ${birthCtrl ? `<button id="btn-simulate-hatch" class="card-btn card-btn-hatch" type="button">✦ Simula schiusa</button>` : ""}
          <button id="btn-back-orbit" class="card-btn card-btn-secondary" type="button">Torna all'Orbita</button>
        </div>
      `;
      cardEl.classList.remove("hidden");
      cardEl.querySelector("#btn-minimize-card")?.addEventListener("click", () => {
        isCardMinimized = true;
        renderCard();
      });
      cardEl.querySelector("#btn-simulate-hatch")?.addEventListener("click", () => {
        if (!birthCtrl) return;
        isCardMinimized = false;
        focusedMicrobeId = null;
        cameraCtrl.resetOrbit();
        renderCard();
        birthCtrl.startSimulation(camera, controls);
      });
      cardEl.querySelector("#btn-back-orbit")?.addEventListener("click", () => {
        isCardMinimized = false;
        showStarCallouts = false;
        hoveredStarId = null;
        hoverFromCanvas = false;
        cameraCtrl.resetOrbit();
        if (onResetOrbit) onResetOrbit();
        renderCard();
      });
      return;
    }

    if (!cameraCtrl.selectedCreatureId) {
      cardEl.classList.remove("is-minimized");
      cardEl.classList.add("hidden");
      return;
    }
    const creature =
      (currentPayload.creatures || []).find((c) => c.id === cameraCtrl.selectedCreatureId) ||
      simulator.getActor(cameraCtrl.selectedCreatureId)?.data;
    if (!creature) {
      cardEl.classList.remove("is-minimized");
      cardEl.classList.add("hidden");
      return;
    }

    if (isCardMinimized) {
      cardEl.classList.add("is-minimized");
      cardEl.classList.remove("hidden");
      cardEl.innerHTML = `
        <button id="btn-expand-card" class="card-minimized-btn" type="button" title="Espandi scheda: ${escapeHtml(creature.species_label)}" aria-label="Espandi scheda">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="3"></rect>
            <line x1="7" y1="9" x2="17" y2="9"></line>
            <line x1="7" y1="13" x2="14" y2="13"></line>
          </svg>
        </button>
      `;
      cardEl.querySelector("#btn-expand-card")?.addEventListener("click", () => {
        isCardMinimized = false;
        renderCard();
      });
      return;
    }

    cardEl.classList.remove("is-minimized");

    if (cameraCtrl.mode === "CONSTELLATION" && cameraCtrl.selectedStarId) {
      const star = (creature.stars || []).find((s) => s.id === cameraCtrl.selectedStarId);
      if (star) {
        const connected = findConnectedStars(star.id);
        const internalLinks = connected.filter((cn) => !cn.isBridge);
        const bridgeLinks = connected.filter((cn) => cn.isBridge);
        const padBars = "★".repeat(star.padronanza || 0) + "☆".repeat(Math.max(0, 5 - (star.padronanza || 0)));
        const internalHtml =
          internalLinks.length > 0
            ? `<div class="b-row" style="margin-top:10px;"><div class="b-row-head"><span>Collegamenti interni (${internalLinks.length})</span></div>
               <div class="star-links-list">${internalLinks
                 .slice(0, 8)
                 .map(
                   (cn) => `<button class="star-link-chip" data-jump-c="${escapeHtml(cn.creatureId)}" data-jump-s="${escapeHtml(cn.starId)}">${escapeHtml(cn.label)}</button>`
                 )
                 .join("")}</div></div>`
            : "";
        const crossHtml =
          bridgeLinks.length > 0
            ? `<div class="b-row" style="margin-top:10px;">
                 <button id="btn-toggle-cross-links" class="cross-links-toggle ${showCrossDinosaurLinks ? "is-open" : ""}" type="button" aria-expanded="${showCrossDinosaurLinks ? "true" : "false"}">
                   ✦ ${showCrossDinosaurLinks ? "Nascondi" : "Mostra"} connessioni con altri dinosauri (${bridgeLinks.length})
                 </button>
                 ${
                   showCrossDinosaurLinks
                     ? `<div class="star-links-list" style="margin-top:6px;">${bridgeLinks
                         .slice(0, 8)
                         .map(
                           (cn) => `<button class="star-link-chip" title="${escapeHtml(cn.species || "")}" data-jump-c="${escapeHtml(cn.creatureId)}" data-jump-s="${escapeHtml(cn.starId)}">✦ ${escapeHtml(cn.label)}${cn.species ? ` · ${escapeHtml(cn.species)}` : ""}</button>`
                         )
                         .join("")}</div>`
                     : ""
                 }
               </div>`
            : "";
        cardEl.innerHTML = `
          <div class="card-head">
            <div class="card-eyebrow">${escapeHtml(star.area || creature.bertin.color.domain)} · ${escapeHtml(star.category)}</div>
            <div class="card-head-actions">
              <button id="btn-toggle-callouts" class="card-callout-btn ${showStarCallouts ? "is-active" : ""}" type="button" title="Mostra o nascondi le etichette esterne delle stelle">Etichette: ${showStarCallouts ? "ON" : "OFF"}</button>
              <button id="btn-minimize-card" class="icon-btn card-min-btn" type="button" title="Riduci ad icona" aria-label="Riduci scheda ad icona">—</button>
            </div>
          </div>
          <div class="card-title">${escapeHtml(star.label)}</div>
          <div class="card-excerpt">${escapeHtml(star.excerpt || "Nessun estratto testuale disponibile.")}</div>
          <div class="b-row">
            <div class="b-row-head"><span>Padronanza SRS (${escapeHtml(star.stato || "nota")})</span><span>${padBars}</span></div>
          </div>
          ${internalHtml}
          ${crossHtml}
          <div class="card-actions">
            <a class="card-btn" href="${escapeHtml(star.obsidian_url)}">Apri in Obsidian</a>
            <button id="btn-back-companion" class="card-btn card-btn-secondary" type="button">Torna al Dinosauro</button>
          </div>
        `;
        cardEl.classList.remove("hidden");
        cardEl.querySelector("#btn-toggle-callouts")?.addEventListener("click", () => {
          showStarCallouts = !showStarCallouts;
          renderCard();
        });
        cardEl.querySelector("#btn-toggle-cross-links")?.addEventListener("click", () => {
          showCrossDinosaurLinks = !showCrossDinosaurLinks;
          renderCard();
        });
        cardEl.querySelector("#btn-minimize-card")?.addEventListener("click", () => {
          isCardMinimized = true;
          renderCard();
        });
        cardEl.querySelector("#btn-back-companion")?.addEventListener("click", () => {
          cameraCtrl.stepBack();
          renderCard();
        });
        cardEl.querySelectorAll("[data-jump-s]").forEach((chip) => {
          chip.addEventListener("click", () => {
            const cid = chip.getAttribute("data-jump-c");
            const sid = chip.getAttribute("data-jump-s");
            cameraCtrl.selectStar(cid, sid);
            const act = simulator.getActor(cid);
            if (act) cameraCtrl.focusOnActor(camera, controls, act, 4.4, null, { animate: true });
            renderCard();
          });
        });
        return;
      }
    }

    // Level 2: Creature Card
    const b = creature.bertin;
    const rows = [
      ["Posizione · Trasversalità", `${REALM_IT[creature.realm] || creature.realm}`, b.position.transversality],
      ["Dimensione · Concetti", `${b.size.concept_count} stelle`, Math.min(1, b.size.concept_count / 20)],
      ["Valore · Padronanza", `${Math.round(b.value.mastery_score * 100)}%`, b.value.mastery_score],
      ["Grana · Densità interna", `${Math.round(b.grain.internal_density * 100)}%`, b.grain.internal_density],
      ["Orientamento · Flusso stellare", `${Math.round(b.orientation.flow_angle_deg ?? 55)}°`, b.orientation.vitality],
    ];
    const sortedStars = [...(creature.stars || [])].sort(
      (a, b) => Number(Boolean(b.is_core_hub)) - Number(Boolean(a.is_core_hub))
    );
    const starDotColor = escapeHtml(creature.bertin?.color?.rim_hex || "#bae6fd");
    const starsListHtml =
      sortedStars.length > 0
        ? `<div class="creature-stars-section">
             <div class="b-row-head"><span>Stelle nel dinosauro (${sortedStars.length})</span></div>
             <div class="creature-star-list">
               ${sortedStars
                 .map(
                   (st) => `
                 <button type="button" class="creature-star-item ${st.is_core_hub ? "is-core" : ""} ${hoveredStarId === st.id ? "is-hovered" : ""}" data-star-id="${escapeHtml(st.id)}">
                   <span class="creature-star-dot" style="background:${st.is_core_hub ? "#fde68a" : starDotColor}"></span>
                   <span class="creature-star-name">${escapeHtml(st.label)}</span>
                 </button>`
                 )
                 .join("")}
             </div>
           </div>`
        : "";

    cardEl.innerHTML = `
      <div class="card-head">
        <div class="card-eyebrow">${escapeHtml(REALM_IT[creature.realm] || creature.realm)} · ${escapeHtml(creature.species_label)}</div>
        <div class="card-head-actions">
          <button id="btn-toggle-callouts" class="card-callout-btn ${showStarCallouts ? "is-active" : ""}" type="button" title="Mostra o nascondi le etichette esterne delle stelle">Etichette: ${showStarCallouts ? "ON" : "OFF"}</button>
          <button id="btn-minimize-card" class="icon-btn card-min-btn" type="button" title="Riduci ad icona" aria-label="Riduci scheda ad icona">—</button>
        </div>
      </div>
      <div class="card-title">${escapeHtml(creature.title)}</div>
      <div class="card-excerpt">Dominio: <strong>${escapeHtml(b.color.domain)}</strong> · Forma: hub dominance ${b.shape.hub_dominance}</div>
      <div class="bertin-bars">
        ${rows
          .map(
            ([lbl, val, pct]) => `
          <div class="b-row">
            <div class="b-row-head"><span>${escapeHtml(lbl)}</span><span>${escapeHtml(val)}</span></div>
            <div class="b-track"><div class="b-fill" style="width:${Math.round((pct || 0) * 100)}%"></div></div>
          </div>`
          )
          .join("")}
      </div>
      ${starsListHtml}
      <div class="card-actions">
        <button id="btn-immerse" class="card-btn" type="button">Immergiti nella Costellazione</button>
        <button id="btn-back-orbit" class="card-btn card-btn-secondary" type="button">Torna all'Orbita</button>
      </div>
    `;
    cardEl.classList.remove("hidden");
    cardEl.querySelector("#btn-toggle-callouts")?.addEventListener("click", () => {
      showStarCallouts = !showStarCallouts;
      renderCard();
    });
    cardEl.querySelector("#btn-minimize-card")?.addEventListener("click", () => {
      isCardMinimized = true;
      renderCard();
    });
    cardEl.querySelectorAll(".creature-star-item[data-star-id]").forEach((btn) => {
      const sid = btn.getAttribute("data-star-id");
      btn.addEventListener("mouseenter", () => {
        hoveredStarId = sid;
        hoverFromCanvas = false;
        syncHoveredListHighlight();
      });
      btn.addEventListener("mouseleave", () => {
        if (hoveredStarId === sid) hoveredStarId = null;
        syncHoveredListHighlight();
      });
      btn.addEventListener("click", () => {
        hoveredStarId = null;
        hoverFromCanvas = false;
        cameraCtrl.selectStar(creature.id, sid);
        const act = simulator.getActor(creature.id);
        if (act) cameraCtrl.focusOnActor(camera, controls, act, 4.3, null, { animate: true });
        renderCard();
      });
    });
    cardEl.querySelector("#btn-immerse")?.addEventListener("click", () => {
      const hub = (creature.stars || []).find((s) => s.is_core_hub) || creature.stars?.[0];
      if (hub) {
        cameraCtrl.selectStar(creature.id, hub.id);
        const act = simulator.getActor(creature.id);
        if (act) cameraCtrl.focusOnActor(camera, controls, act, 4.3, null, { animate: true });
        renderCard();
      }
    });
    cardEl.querySelector("#btn-back-orbit")?.addEventListener("click", () => {
      isCardMinimized = false;
      showStarCallouts = false;
      showCrossDinosaurLinks = false;
      hoveredStarId = null;
      hoverFromCanvas = false;
      cameraCtrl.resetOrbit();
      if (onResetOrbit) onResetOrbit();
      renderCard();
    });
  }

  function clearLabels() {
    if (labelsEl && labelsEl.childNodes.length > 0) {
      labelsEl.innerHTML = "";
    }
  }

  function updateStarLabels() {
    if (!labelsEl) return;
    if (cameraCtrl.mode === "ORBIT" || cameraCtrl.mode === "CRATER" || !cameraCtrl.selectedCreatureId) {
      clearLabels();
      return;
    }
    if (!showStarCallouts && !hoveredStarId && !(cameraCtrl.mode === "CONSTELLATION" && cameraCtrl.selectedStarId)) {
      clearLabels();
      return;
    }
    const actor = simulator.getActor(cameraCtrl.selectedCreatureId);
    if (!actor) {
      clearLabels();
      return;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const candidates = [];

    for (const rec of actor.constellation.starRecords) {
      rec.mesh.getWorldPosition(_lblWorldPos);
      const dist = camera.position.distanceTo(_lblWorldPos);
      _lblProj.copy(_lblWorldPos).project(camera);
      if (_lblProj.z > 1.0 || _lblProj.z < -1.0) continue;
      const sx = (_lblProj.x * 0.5 + 0.5) * w;
      const sy = (-_lblProj.y * 0.5 + 0.5) * h;
      if (sx < 20 || sx > w - 20 || sy < 50 || sy > h - 20) continue;
      candidates.push({ star: rec.data, sx, sy, dist });
    }

    if (candidates.length === 0) {
      clearLabels();
      return;
    }

    if (!showStarCallouts) {
      const targetId = hoveredStarId || (cameraCtrl.mode === "CONSTELLATION" ? cameraCtrl.selectedStarId : null);
      const target = targetId ? candidates.find((c) => c.star.id === targetId) : null;
      if (!target) {
        clearLabels();
        return;
      }
      const isHovered = Boolean(hoveredStarId && target.star.id === hoveredStarId);
      labelsEl.innerHTML = `<div class="star-label ${target.star.is_core_hub ? "is-core" : ""} ${isHovered ? "is-hovered" : ""}" style="left:${target.sx.toFixed(1)}px;top:${target.sy.toFixed(1)}px">${escapeHtml(target.star.label)}</div>`;
      return;
    }

    // External radial callouts with anti-overlap spacing and golden leader lines
    candidates.sort((a, b) => {
      const aPri = a.star.id === hoveredStarId || a.star.id === cameraCtrl.selectedStarId ? 1 : 0;
      const bPri = b.star.id === hoveredStarId || b.star.id === cameraCtrl.selectedStarId ? 1 : 0;
      if (aPri !== bPri) return bPri - aPri;
      if (a.star.is_core_hub !== b.star.is_core_hub) return a.star.is_core_hub ? -1 : 1;
      return a.dist - b.dist;
    });

    const visible = candidates.slice(0, 10);
    let cx = 0;
    let cy = 0;
    for (const v of visible) {
      cx += v.sx;
      cy += v.sy;
    }
    cx /= visible.length;
    cy /= visible.length;

    let clusterR = 0;
    for (const v of visible) {
      const d = Math.hypot(v.sx - cx, v.sy - cy);
      if (d > clusterR) clusterR = d;
    }
    const pushR = Math.max(115, clusterR + 78);

    const leftCol = [];
    const rightCol = [];
    for (const v of visible) {
      let dx = v.sx - cx;
      let dy = v.sy - cy;
      if (Math.hypot(dx, dy) < 8) {
        dx = v.star.is_core_hub ? 0.35 : -0.6;
        dy = -0.8;
      }
      const len = Math.hypot(dx, dy) || 1;
      let lx = cx + (dx / len) * pushR;
      let ly = cy + (dy / len) * pushR * 0.86;
      // Avoid overlapping the bottom-left HUD card
      if (!isCardMinimized && lx < 325 && ly > h - 410) {
        lx = Math.max(lx, cx + pushR * 0.72);
        if (lx < 325 && ly > h - 410) ly = Math.min(ly, h - 420);
      }
      lx = Math.min(w - 95, Math.max(95, lx));
      ly = Math.min(h - 42, Math.max(76, ly));
      const item = { ...v, lx, ly };
      if (lx < cx) leftCol.push(item);
      else rightCol.push(item);
    }

    const relaxColumn = (col) => {
      col.sort((a, b) => a.ly - b.ly);
      const minGap = 28;
      for (let i = 1; i < col.length; i++) {
        if (col[i].ly - col[i - 1].ly < minGap) {
          col[i].ly = col[i - 1].ly + minGap;
        }
      }
      if (col.length > 0 && col[col.length - 1].ly > h - 42) {
        col[col.length - 1].ly = h - 42;
        for (let i = col.length - 2; i >= 0; i--) {
          if (col[i + 1].ly - col[i].ly < minGap) {
            col[i].ly = Math.max(76, col[i + 1].ly - minGap);
          }
        }
      }
    };
    relaxColumn(leftCol);
    relaxColumn(rightCol);
    const placed = [...leftCol, ...rightCol];

    const linesSvg = `<svg class="star-callout-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${placed
      .map((v) => {
        const isHot = v.star.id === hoveredStarId || v.star.id === cameraCtrl.selectedStarId;
        return `<line class="star-callout-line ${v.star.is_core_hub ? "is-core" : ""} ${isHot ? "is-hovered" : ""}" x1="${v.sx.toFixed(1)}" y1="${v.sy.toFixed(1)}" x2="${v.lx.toFixed(1)}" y2="${v.ly.toFixed(1)}" />`;
      })
      .join("")}</svg>`;

    const tagsHtml = placed
      .map((v) => {
        const isHot = v.star.id === hoveredStarId || v.star.id === cameraCtrl.selectedStarId;
        return `<div class="star-label is-callout ${v.star.is_core_hub ? "is-core" : ""} ${isHot ? "is-hovered" : ""}" style="left:${v.lx.toFixed(1)}px;top:${v.ly.toFixed(1)}px">${escapeHtml(v.star.label)}</div>`;
      })
      .join("");

    labelsEl.innerHTML = linesSvg + tagsHtml;
  }

  // Pointer & keyboard handlers
  const canvas = renderer.domElement;
  controls.addEventListener?.("start", () => {
    cameraCtrl.beginUserInteraction();
  });
  controls.addEventListener?.("end", () => {
    const act = cameraCtrl.selectedCreatureId ? simulator.getActor(cameraCtrl.selectedCreatureId) : null;
    cameraCtrl.endUserInteraction(camera, controls, act);
  });
  canvas.addEventListener(
    "wheel",
    () => {
      cameraCtrl.notifyUserWheel();
    },
    { passive: true }
  );

  canvas.addEventListener("pointerdown", (ev) => {
    pointerDownPos = { x: ev.clientX, y: ev.clientY };
  });

  canvas.addEventListener("pointermove", (ev) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);

    if (cameraCtrl.mode !== "ORBIT" && cameraCtrl.mode !== "CRATER" && cameraCtrl.selectedCreatureId) {
      const actor = simulator.getActor(cameraCtrl.selectedCreatureId);
      const starHits = actor ? raycaster.intersectObjects(actor.getStarMeshes(), false) : [];
      if (starHits.length > 0 && tooltipEl) {
        const st = starHits[0].object.userData.star;
        hoveredStarId = st.id;
        hoverFromCanvas = true;
        syncHoveredListHighlight();
        tooltipEl.innerHTML = `<strong>${st.is_core_hub ? "★ " : ""}${escapeHtml(st.label)}</strong>${st.area ? ` · ${escapeHtml(st.area)}` : ""}`;
        tooltipEl.style.left = `${ev.clientX + 14}px`;
        tooltipEl.style.top = `${ev.clientY + 14}px`;
        tooltipEl.classList.remove("hidden");
        canvas.style.cursor = "pointer";
        return;
      }
      if (hoverFromCanvas) {
        hoveredStarId = null;
        hoverFromCanvas = false;
        syncHoveredListHighlight();
      }
    }

    const actors = simulator.getActors();
    const hitTargets = actors.flatMap((a) => a.getHitMeshes());
    const hits = raycaster.intersectObjects(hitTargets, false);
    if (hits.length > 0 && cameraCtrl.mode === "ORBIT") {
      const cid = hits[0].object.userData.creatureId;
      const c = currentPayload?.creatures?.find((x) => x.id === cid);
      if (c && tooltipEl) {
        tooltipEl.innerHTML = `<strong>${escapeHtml(c.species_label)}</strong> · ${escapeHtml(c.bertin.color.domain)} (${c.bertin.size.concept_count} stelle)`;
        tooltipEl.style.left = `${ev.clientX + 14}px`;
        tooltipEl.style.top = `${ev.clientY + 14}px`;
        tooltipEl.classList.remove("hidden");
        canvas.style.cursor = "pointer";
        return;
      }
    }
    if (cameraCtrl.mode === "ORBIT") {
      const craterTargets = [];
      if (planet?.microbeGroup) craterTargets.push(planet.microbeGroup);
      if (planet?.craterLakeMesh) craterTargets.push(planet.craterLakeMesh);
      const cHits = craterTargets.length > 0 ? raycaster.intersectObjects(craterTargets, true) : [];
      const insideCrater = cHits.some(
        (h) => h.object !== planet?.craterLakeMesh || sampleCraterNormalizedDist(h.point.clone().normalize()) < 1.06
      );
      if (insideCrater && tooltipEl) {
        const count = (currentPayload?.plankton || []).length;
        tooltipEl.innerHTML = `<strong>Brodo Primordiale</strong> · ${count} ${count === 1 ? "organismo" : "organismi"}`;
        tooltipEl.style.left = `${ev.clientX + 14}px`;
        tooltipEl.style.top = `${ev.clientY + 14}px`;
        tooltipEl.classList.remove("hidden");
        canvas.style.cursor = "pointer";
        return;
      }
    }
    tooltipEl?.classList.add("hidden");
    canvas.style.cursor = "grab";
  });

  canvas.addEventListener("pointerup", (ev) => {
    const moved = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
    if (moved > 6) return; // Dragging orbit, not a click

    const rect = canvas.getBoundingClientRect();
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);

    if (cameraCtrl.mode !== "ORBIT" && cameraCtrl.mode !== "CRATER" && cameraCtrl.selectedCreatureId) {
      const actor = simulator.getActor(cameraCtrl.selectedCreatureId);
      const starHits = actor ? raycaster.intersectObjects(actor.getStarMeshes(), false) : [];
      if (starHits.length > 0 && tooltipEl) {
        const st = starHits[0].object.userData.star;
        hoveredStarId = st.id;
        hoverFromCanvas = true;
        syncHoveredListHighlight();
        tooltipEl.innerHTML = `<strong>${st.is_core_hub ? "★ " : ""}${escapeHtml(st.label)}</strong>${st.area ? ` · ${escapeHtml(st.area)}` : ""}`;
        tooltipEl.style.left = `${ev.clientX + 14}px`;
        tooltipEl.style.top = `${ev.clientY + 14}px`;
        tooltipEl.classList.remove("hidden");
        canvas.style.cursor = "pointer";
        return;
      }
      if (hoverFromCanvas) {
        hoveredStarId = null;
        hoverFromCanvas = false;
        syncHoveredListHighlight();
      }
    }

    const actors = simulator.getActors();
    // Prioritize star selection when inside Companion or Constellation
    if (cameraCtrl.mode !== "ORBIT") {
      const starMeshes = actors.flatMap((a) => a.getStarMeshes());
      const starHits = raycaster.intersectObjects(starMeshes, false);
      if (starHits.length > 0) {
        const starData = starHits[0].object.userData.star;
        let ownerId = cameraCtrl.selectedCreatureId;
        for (const a of actors) {
          if (a.constellation.starById.has(starData.id)) {
            ownerId = a.id;
            break;
          }
        }
        cameraCtrl.selectStar(ownerId, starData.id);
        if (tourCtrl?.active) tourCtrl.stop(controls, { resetView: false });
        renderCard();
        return;
      }
    }

    const creatureHits = raycaster.intersectObjects(actors.flatMap((a) => a.getHitMeshes()), false);
    if (creatureHits.length > 0) {
      const cid = creatureHits[0].object.userData.creatureId;
      tooltipEl?.classList.add("hidden");
      if (tourCtrl?.active) tourCtrl.stop(controls, { resetView: false });
      cameraCtrl.selectCreature(cid);
      const act = simulator.getActor(cid);
      if (act) cameraCtrl.focusOnActor(camera, controls, act, null, null, { animate: true });
      renderCard();
      return;
    }

    const craterTargets = [];
    if (planet?.microbeGroup) craterTargets.push(planet.microbeGroup);
    if (planet?.craterLakeMesh) craterTargets.push(planet.craterLakeMesh);
    if (craterTargets.length > 0) {
      const cHits = raycaster.intersectObjects(craterTargets, true);
      const insideCrater = cHits.some(
        (h) => h.object !== planet?.craterLakeMesh || sampleCraterNormalizedDist(h.point.clone().normalize()) < 1.06
      );
      if (insideCrater) {
        tooltipEl?.classList.add("hidden");
        isCardMinimized = false;
        if (tourCtrl?.active) tourCtrl.stop(controls, { resetView: false });
        cameraCtrl.selectCrater();
        cameraCtrl.focusOnCrater(camera, controls, planet.craterWorldCenter, { animate: true });
        renderCard();
      }
    }
  });

  canvas.addEventListener("dblclick", () => {
    if (birthCtrl?.simSession?.active) {
      isCardMinimized = false;
      showStarCallouts = false;
      hoveredStarId = null;
      hoverFromCanvas = false;
      focusedMicrobeId = null;
      birthCtrl.stopSimulation({ resetCamera: true, camera, controls, onResetOrbit });
      renderCard();
      return;
    }
    if (tourCtrl?.active) {
      isCardMinimized = false;
      showStarCallouts = false;
      hoveredStarId = null;
      hoverFromCanvas = false;
      tourCtrl.stop(controls, { resetView: true });
      renderCard();
      return;
    }
    if (cameraCtrl.mode !== "ORBIT") {
      cameraCtrl.stepBack();
      if (cameraCtrl.mode === "ORBIT") {
        isCardMinimized = false;
        showStarCallouts = false;
        showCrossDinosaurLinks = false;
        hoveredStarId = null;
        hoverFromCanvas = false;
        if (onResetOrbit) onResetOrbit();
      }
      renderCard();
    }
  });

  window.addEventListener("keydown", (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
      ev.preventDefault();
      if (isContemplative) setContemplativeMode(false);
      if (isSearchOpen) closeSearch();
      else openSearch();
      return;
    }
    const ae = document.activeElement;
    const tag = ae?.tagName;
    const isTyping = tag === "INPUT" || tag === "TEXTAREA" || Boolean(ae?.isContentEditable);
    if (!isTyping && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      const lowerKey = ev.key.toLowerCase();
      if (lowerKey === "h") {
        ev.preventDefault();
        setContemplativeMode(!isContemplative);
        return;
      }
      if (lowerKey === "m") {
        ev.preventDefault();
        if (soundscape) {
          soundscape.toggleMute();
          updateSoundUi(soundscape.getStatus());
        }
        return;
      }
    }
    if (ev.key === "/" && !isSearchOpen && !isVaultModalOpen && !isTyping) {
      ev.preventDefault();
      if (isContemplative) setContemplativeMode(false);
      openSearch();
      return;
    }
    if (ev.key === "Escape") {
      if (isVaultModalOpen) {
        ev.preventDefault();
        closeVaultModal();
        return;
      }
      if (brandMenuEl && !brandMenuEl.classList.contains("hidden")) {
        ev.preventDefault();
        closeBrandMenu();
        return;
      }
      if (isSearchOpen) {
        ev.preventDefault();
        closeSearch();
        return;
      }
      if (isContemplative && !birthCtrl?.simSession?.active && !tourCtrl?.active && cameraCtrl.mode === "ORBIT") {
        ev.preventDefault();
        setContemplativeMode(false);
        return;
      }
      if (birthCtrl?.simSession?.active) {
        isCardMinimized = false;
        showStarCallouts = false;
        hoveredStarId = null;
        hoverFromCanvas = false;
        focusedMicrobeId = null;
        birthCtrl.stopSimulation({ resetCamera: true, camera, controls, onResetOrbit });
        renderCard();
        return;
      }
      if (tourCtrl?.active) {
        isCardMinimized = false;
        showStarCallouts = false;
        hoveredStarId = null;
        hoverFromCanvas = false;
        focusedMicrobeId = null;
        tourCtrl.stop(controls, { resetView: true });
        renderCard();
        return;
      }
      cameraCtrl.stepBack();
      if (cameraCtrl.mode === "ORBIT") {
        isCardMinimized = false;
        showStarCallouts = false;
        showCrossDinosaurLinks = false;
        hoveredStarId = null;
        hoverFromCanvas = false;
        focusedMicrobeId = null;
        if (onResetOrbit) onResetOrbit();
      }
      renderCard();
    }
  });

  return {
    updateStatsAndBanner,
    renderCard,
    updateStarLabels,
    updateTourUi,
    updateSimUi,
    updateSoundUi,
    setContemplativeMode,
    getHighlightedStarId: () => hoveredStarId || cameraCtrl.selectedStarId,
    shouldShowCrossCreatureBridges: () => showCrossDinosaurLinks,
  };
}
