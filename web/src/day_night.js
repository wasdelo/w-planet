import * as THREE from "three";

export const DAY_NIGHT_MODES = ["cycle", "day", "sunset", "night"];

const MODE_LABELS = {
  cycle: "⟳ Ciclo",
  day: "☀ Giorno",
  sunset: "◐ Tramonto",
  night: "☾ Notte",
};

const MODE_TARGET_PHASE = {
  day: 0.0,
  sunset: 0.26,
  night: 0.5,
};

const BASE_SUN_DIR = new THREE.Vector3(74, 34, 48).normalize();
const ORBIT_AXIS = new THREE.Vector3(-0.18, 0.927, 0.33).normalize();

const DAY_RIM_COLOR = new THREE.Color("#fff8eb");
const SUNSET_RIM_COLOR = new THREE.Color("#ffb870");
const DAY_HEMI_SKY = new THREE.Color("#9dd0ff");
const NIGHT_HEMI_SKY = new THREE.Color("#3b5d9e");
const DAY_HEMI_GROUND = new THREE.Color("#25381c");
const NIGHT_HEMI_GROUND = new THREE.Color("#0d1526");
const DAY_FILL_COLOR = new THREE.Color("#60a5fa");
const NIGHT_FILL_COLOR = new THREE.Color("#8ab4ff");

const _orbitQuat = new THREE.Quaternion();

/**
 * Controls the orbital sun revolution, twilight scattering, and scene lighting
 * for the Primordial Planet day/night cycle.
 */
export class DayNightController {
  constructor({ mode = "cycle", cycleDuration = 90, initialPhase = 0 } = {}) {
    this.mode = DAY_NIGHT_MODES.includes(mode) ? mode : "cycle";
    this.cycleDuration = Math.max(10, Number(cycleDuration) || 90);
    this.phase = ((initialPhase % 1) + 1) % 1;
    this.sunDir = BASE_SUN_DIR.clone();
    this.moonDir = BASE_SUN_DIR.clone().negate();
    this.sunPosition = new THREE.Vector3();
    this.moonPosition = new THREE.Vector3();
    this.frontDayFactor = 1.0;
    this.twilightFactor = 0.0;
    this._syncVectors();
  }

  setMode(mode) {
    if (!DAY_NIGHT_MODES.includes(mode)) return this.mode;
    this.mode = mode;
    return this.mode;
  }

  cycleMode() {
    const idx = DAY_NIGHT_MODES.indexOf(this.mode);
    const next = DAY_NIGHT_MODES[(idx + 1) % DAY_NIGHT_MODES.length];
    return this.setMode(next);
  }

  _syncVectors() {
    const angle = this.phase * Math.PI * 2.0;
    _orbitQuat.setFromAxisAngle(ORBIT_AXIS, angle);
    this.sunDir.copy(BASE_SUN_DIR).applyQuaternion(_orbitQuat).normalize();
    this.moonDir.copy(this.sunDir).negate();
    this.sunPosition.copy(this.sunDir).multiplyScalar(95);
    this.moonPosition.copy(this.moonDir).multiplyScalar(72);

    const sunDot = this.sunDir.dot(BASE_SUN_DIR);
    this.frontDayFactor = THREE.MathUtils.clamp((sunDot + 1.0) * 0.5, 0.0, 1.0);
    const twX = (sunDot - 0.02) / 0.36;
    this.twilightFactor = Math.exp(-twX * twX);
  }

  update(dt = 0) {
    const safeDt = Math.max(0, Math.min(0.25, Number(dt) || 0));
    if (this.mode === "cycle") {
      this.phase = (this.phase + safeDt / this.cycleDuration) % 1.0;
    } else {
      const target = MODE_TARGET_PHASE[this.mode] ?? 0.0;
      let diff = target - this.phase;
      if (diff > 0.5) diff -= 1.0;
      if (diff < -0.5) diff += 1.0;
      const alpha = 1.0 - Math.exp(-3.4 * safeDt);
      this.phase = (((this.phase + diff * alpha) % 1.0) + 1.0) % 1.0;
    }
    this._syncVectors();
  }

  applyToScene({ hemi, rimLight, coolFill, bloomPass } = {}) {
    if (rimLight) {
      rimLight.position.copy(this.sunPosition);
      rimLight.color.copy(DAY_RIM_COLOR).lerp(SUNSET_RIM_COLOR, this.twilightFactor * 0.65);
      rimLight.intensity = 1.65;
    }
    if (hemi) {
      const nightAmt = 1.0 - this.frontDayFactor;
      hemi.color.copy(DAY_HEMI_SKY).lerp(NIGHT_HEMI_SKY, nightAmt);
      hemi.groundColor.copy(DAY_HEMI_GROUND).lerp(NIGHT_HEMI_GROUND, nightAmt);
      hemi.intensity = THREE.MathUtils.lerp(0.42, 0.78, this.frontDayFactor);
    }
    if (coolFill) {
      const nightAmt = 1.0 - this.frontDayFactor;
      coolFill.position.copy(this.moonPosition);
      coolFill.color.copy(DAY_FILL_COLOR).lerp(NIGHT_FILL_COLOR, nightAmt);
      coolFill.intensity = THREE.MathUtils.lerp(0.32, 0.44, nightAmt);
    }
    if (bloomPass) {
      const nightAmt = 1.0 - this.frontDayFactor;
      bloomPass.strength = THREE.MathUtils.lerp(0.36, 0.5, nightAmt);
    }
  }

  getUiState() {
    return {
      mode: this.mode,
      label: MODE_LABELS[this.mode] || MODE_LABELS.cycle,
      phase: this.phase,
      frontDayFactor: this.frontDayFactor,
    };
  }
}
