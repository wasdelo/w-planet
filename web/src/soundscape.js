import * as THREE from "three";

const _vCamDir = new THREE.Vector3();

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Pure zero-GC spatial mix calculator based on camera position, altitude,
 * terrain height under the camera, crater proximity, and active realm/tour state.
 */
export function computeSpatialMix(cameraPos, options = {}) {
  const planetRadius = Number.isFinite(options.planetRadius) ? options.planetRadius : 22;
  const sampleTerrainHeight = options.sampleTerrainHeight;
  const sampleCraterNormalizedDist = options.sampleCraterNormalizedDist;
  const cameraMode = options.cameraMode || "ORBIT";
  const selectedRealm = options.selectedRealm || null;
  const tourActive = Boolean(options.tourActive);

  const dist = cameraPos ? cameraPos.length() : planetRadius + 30;
  const altitude = Math.max(0, dist - planetRadius);

  if (cameraPos && dist > 1e-5) {
    _vCamDir.copy(cameraPos).divideScalar(dist);
  } else {
    _vCamDir.set(0, 1, 0);
  }

  const terrainH = typeof sampleTerrainHeight === "function" ? sampleTerrainHeight(_vCamDir) : 0;
  const craterU = typeof sampleCraterNormalizedDist === "function" ? sampleCraterNormalizedDist(_vCamDir) : 99;

  // 1. Ocean surf: strong near ocean/coastline and low-to-mid altitudes
  const seaWeight = 1.0 - smoothstep(0.02, 0.28, terrainH);
  const oceanAltFade = 1.0 - smoothstep(8.0, 38.0, altitude);
  let ocean = seaWeight * oceanAltFade;
  if (selectedRealm === "ocean") {
    ocean = Math.max(ocean, 0.85 * (1.0 - smoothstep(14.0, 44.0, altitude)));
  }

  // 2. High-altitude wind: peaks at sky-dinosaur altitude (5..20 above surface)
  const windRise = smoothstep(2.2, 6.5, altitude);
  const windFall = 1.0 - smoothstep(20.0, 46.0, altitude);
  let wind = windRise * windFall;
  if (selectedRealm === "sky") {
    wind = Math.max(wind, 0.82 * (1.0 - smoothstep(22.0, 48.0, altitude)));
  }

  // 3. Primordial crater bubbling: near Island C crater or in CRATER mode
  const craterProx = 1.0 - smoothstep(0.85, 2.4, craterU);
  const craterAltFade = 1.0 - smoothstep(6.0, 32.0, altitude);
  let crater = craterProx * craterAltFade;
  if (cameraMode === "CRATER") {
    crater = Math.max(crater, 0.92);
  }

  // 4. Deep cosmos drone: gentle contemplative harmonic bed in outer orbit
  const cosmos = smoothstep(22.0, 64.0, altitude);

  return {
    ocean: clamp01(ocean),
    wind: clamp01(wind),
    crater: clamp01(crater),
    cosmos: clamp01(cosmos),
    tourDuck: tourActive ? 0.0 : 1.0,
    altitude,
  };
}

export class SpatialSoundscape {
  constructor(options = {}) {
    this.planetRadius = options.planetRadius ?? 22;
    this.sampleTerrainHeight = options.sampleTerrainHeight;
    this.sampleCraterNormalizedDist = options.sampleCraterNormalizedDist;
    this.onStateChange = typeof options.onStateChange === "function" ? options.onStateChange : null;

    this.muted = false;
    this.initialized = false;
    this.running = false;
    this.ctx = null;

    this.currentMix = { ocean: 0, wind: 0, crater: 0, cosmos: 0 };
    this.tourDuckValue = 1.0;
    this._bubbleTimer = 0.8;
    this._nodes = null;
    this._disposed = false;
  }

  _emitState() {
    if (this.onStateChange) {
      this.onStateChange(this.getStatus());
    }
  }

  getStatus() {
    return {
      muted: this.muted,
      running: this.running,
      initialized: this.initialized,
      mix: { ...this.currentMix },
      tourDuck: this.tourDuckValue,
    };
  }

  _buildPinkNoiseBuffer(ctx, seconds = 4) {
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(1, Math.floor(sampleRate * seconds));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  _buildAudioGraph(ctx) {
    const noiseBuffer = this._buildPinkNoiseBuffer(ctx, 4);

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0.0 : 0.72;
    masterGain.connect(ctx.destination);

    const tourDuckGain = ctx.createGain();
    tourDuckGain.gain.value = this.tourDuckValue;
    tourDuckGain.connect(masterGain);

    // 1. Ocean surf layer
    const oceanSrc = ctx.createBufferSource();
    oceanSrc.buffer = noiseBuffer;
    oceanSrc.loop = true;

    const oceanLowpass = ctx.createBiquadFilter();
    oceanLowpass.type = "lowpass";
    oceanLowpass.frequency.value = 420;
    oceanLowpass.Q.value = 0.7;

    const oceanSurfBand = ctx.createBiquadFilter();
    oceanSurfBand.type = "bandpass";
    oceanSurfBand.frequency.value = 1100;
    oceanSurfBand.Q.value = 0.9;

    const oceanLfo = ctx.createOscillator();
    oceanLfo.type = "sine";
    oceanLfo.frequency.value = 0.11;
    const oceanLfoGain = ctx.createGain();
    oceanLfoGain.gain.value = 160;
    oceanLfo.connect(oceanLfoGain);
    oceanLfoGain.connect(oceanLowpass.frequency);

    const oceanGain = ctx.createGain();
    oceanGain.gain.value = 0.0;

    oceanSrc.connect(oceanLowpass);
    oceanLowpass.connect(oceanGain);
    oceanSrc.connect(oceanSurfBand);
    oceanSurfBand.connect(oceanGain);
    oceanGain.connect(tourDuckGain);

    // 2. High-altitude wind layer
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 680;
    windFilter.Q.value = 2.4;

    const windLfo = ctx.createOscillator();
    windLfo.type = "sine";
    windLfo.frequency.value = 0.17;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 240;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);

    const windGain = ctx.createGain();
    windGain.gain.value = 0.0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(tourDuckGain);

    // 3. Crater soup murmur layer
    const craterSrc = ctx.createBufferSource();
    craterSrc.buffer = noiseBuffer;
    craterSrc.loop = true;

    const craterFilter = ctx.createBiquadFilter();
    craterFilter.type = "lowpass";
    craterFilter.frequency.value = 260;
    craterFilter.Q.value = 3.2;

    const craterGain = ctx.createGain();
    craterGain.gain.value = 0.0;
    craterSrc.connect(craterFilter);
    craterFilter.connect(craterGain);
    craterGain.connect(tourDuckGain);

    // 4. Deep cosmos harmonic bed
    const cosmosOsc1 = ctx.createOscillator();
    cosmosOsc1.type = "sine";
    cosmosOsc1.frequency.value = 65.4;

    const cosmosOsc2 = ctx.createOscillator();
    cosmosOsc2.type = "sine";
    cosmosOsc2.frequency.value = 98.0;

    const cosmosFilter = ctx.createBiquadFilter();
    cosmosFilter.type = "lowpass";
    cosmosFilter.frequency.value = 180;

    const cosmosGain = ctx.createGain();
    cosmosGain.gain.value = 0.0;
    cosmosOsc1.connect(cosmosFilter);
    cosmosOsc2.connect(cosmosFilter);
    cosmosFilter.connect(cosmosGain);
    cosmosGain.connect(tourDuckGain);

    oceanSrc.start();
    oceanLfo.start();
    windSrc.start();
    windLfo.start();
    craterSrc.start();
    cosmosOsc1.start();
    cosmosOsc2.start();

    this._nodes = {
      masterGain,
      tourDuckGain,
      oceanGain,
      windGain,
      craterGain,
      cosmosGain,
      sources: [oceanSrc, oceanLfo, windSrc, windLfo, craterSrc, cosmosOsc1, cosmosOsc2],
    };
  }

  ensureStarted() {
    if (this._disposed) return false;
    if (typeof window === "undefined") return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this._buildAudioGraph(this.ctx);
        this.initialized = true;
      }
      if (this.ctx.state === "suspended" && typeof this.ctx.resume === "function") {
        this.ctx.resume().catch(() => {});
      }
      this.running = true;
      this._emitState();
      return true;
    } catch {
      return false;
    }
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
    if (this._nodes?.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this._nodes.masterGain.gain.setTargetAtTime(this.muted ? 0.0 : 0.72, now, 0.08);
    }
    this._emitState();
  }

  toggleMute() {
    if (!this.initialized || (this.ctx && this.ctx.state === "suspended")) {
      this.muted = false;
      this.ensureStarted();
      if (this._nodes?.masterGain && this.ctx) {
        this._nodes.masterGain.gain.setTargetAtTime(0.72, this.ctx.currentTime, 0.08);
      }
      this._emitState();
      return this.muted;
    }
    this.setMuted(!this.muted);
    return this.muted;
  }

  _triggerBubbleBlip() {
    if (!this.ctx || this.ctx.state !== "running" || !this._nodes?.craterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    const startFreq = 165 + Math.random() * 95;
    osc.type = "sine";
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 2.1, now + 0.085);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.045 * clamp01(this.currentMix.crater), now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    osc.connect(env);
    env.connect(this._nodes.tourDuckGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  update(dt, cameraPos, state = {}) {
    const safeDt = Math.min(0.25, Math.max(0, dt || 0));
    const target = computeSpatialMix(cameraPos, {
      planetRadius: this.planetRadius,
      sampleTerrainHeight: this.sampleTerrainHeight,
      sampleCraterNormalizedDist: this.sampleCraterNormalizedDist,
      cameraMode: state.cameraMode,
      selectedRealm: state.selectedRealm,
      tourActive: state.tourActive,
    });

    const layerAlpha = safeDt > 0 ? 1 - Math.exp(-3.2 * safeDt) : 1;
    const duckAlpha = safeDt > 0 ? 1 - Math.exp(-4.5 * safeDt) : 1;

    this.currentMix.ocean += (target.ocean - this.currentMix.ocean) * layerAlpha;
    this.currentMix.wind += (target.wind - this.currentMix.wind) * layerAlpha;
    this.currentMix.crater += (target.crater - this.currentMix.crater) * layerAlpha;
    this.currentMix.cosmos += (target.cosmos - this.currentMix.cosmos) * layerAlpha;
    this.tourDuckValue += (target.tourDuck - this.tourDuckValue) * duckAlpha;

    if (this._nodes && this.ctx && this.ctx.state === "running") {
      const now = this.ctx.currentTime;
      this._nodes.oceanGain.gain.setTargetAtTime(this.currentMix.ocean * 0.11, now, 0.12);
      this._nodes.windGain.gain.setTargetAtTime(this.currentMix.wind * 0.085, now, 0.12);
      this._nodes.craterGain.gain.setTargetAtTime(this.currentMix.crater * 0.075, now, 0.12);
      this._nodes.cosmosGain.gain.setTargetAtTime(this.currentMix.cosmos * 0.042, now, 0.18);
      this._nodes.tourDuckGain.gain.setTargetAtTime(this.tourDuckValue, now, 0.10);
    }

    if (this.currentMix.crater > 0.04 && !this.muted && this.tourDuckValue > 0.15) {
      this._bubbleTimer -= safeDt;
      if (this._bubbleTimer <= 0) {
        this._bubbleTimer = 0.55 + Math.random() * 1.1;
        this._triggerBubbleBlip();
      }
    } else {
      this._bubbleTimer = Math.min(this._bubbleTimer, 0.45);
    }
  }

  dispose() {
    this._disposed = true;
    this.running = false;
    if (this._nodes?.sources) {
      for (const s of this._nodes.sources) {
        try {
          s.stop();
        } catch {
          // ignore if already stopped
        }
      }
    }
    this._nodes = null;
    if (this.ctx && typeof this.ctx.close === "function") {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.initialized = false;
  }
}
