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
  const oceanAltFade = 1.0 - smoothstep(10.0, 56.0, altitude);
  const distantOceanFloor = 0.10 * (1.0 - smoothstep(45.0, 115.0, altitude));
  let ocean = Math.max(seaWeight * oceanAltFade, distantOceanFloor);
  if (selectedRealm === "ocean") {
    ocean = Math.max(ocean, 0.90 * (1.0 - smoothstep(16.0, 56.0, altitude)));
  }

  // 2. High-altitude wind: peaks at sky-dinosaur altitude (5..24 above surface)
  const windRise = smoothstep(2.2, 6.5, altitude);
  const windFall = 1.0 - smoothstep(24.0, 62.0, altitude);
  let wind = windRise * windFall;
  if (selectedRealm === "sky") {
    wind = Math.max(wind, 0.85 * (1.0 - smoothstep(24.0, 62.0, altitude)));
  }

  // 3. Primordial crater bubbling: near Island C crater or in CRATER mode
  const craterProx = 1.0 - smoothstep(0.85, 2.4, craterU);
  const craterAltFade = 1.0 - smoothstep(6.0, 32.0, altitude);
  let crater = craterProx * craterAltFade;
  if (cameraMode === "CRATER") {
    crater = Math.max(crater, 0.92);
  }

  // 4. Deep cosmos harmonic pad: warm audible ambient chord in mid/outer orbit
  const cosmos = smoothstep(18.0, 56.0, altitude);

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

    this.bgmSrc = options.bgmSrc ?? "/assets/audio/planet_bgm.mp3";
    this.bgmBaseVolume = Number.isFinite(options.bgmBaseVolume) ? options.bgmBaseVolume : 0.55;
    this._bgmAudio = null;
    this.effectiveBgmVolume = 0;

    this.currentMix = { ocean: 0, wind: 0, crater: 0, cosmos: 0 };
    this.tourDuckValue = 1.0;
    this._bubbleTimer = 0.8;
    this._nodes = null;
    this._disposed = false;
  }

  _ensureBgmAudio() {
    if (this._bgmAudio || typeof Audio === "undefined" || !this.bgmSrc) return this._bgmAudio;
    const audio = new Audio(this.bgmSrc);
    audio.loop = true;
    audio.preload = "metadata";
    audio.volume = 0;
    this._bgmAudio = audio;
    return audio;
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
      bgmSrc: this.bgmSrc,
      bgmVolume: this.effectiveBgmVolume,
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
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.22;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  _buildAudioGraph(ctx) {
    const noiseBuffer = this._buildPinkNoiseBuffer(ctx, 4);

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0.0 : 0.55;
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
    oceanLowpass.frequency.value = 480;
    oceanLowpass.Q.value = 0.7;

    const oceanSurfBand = ctx.createBiquadFilter();
    oceanSurfBand.type = "bandpass";
    oceanSurfBand.frequency.value = 1250;
    oceanSurfBand.Q.value = 0.8;

    const oceanSurfSub = ctx.createGain();
    oceanSurfSub.gain.value = 0.45;

    const oceanLfo = ctx.createOscillator();
    oceanLfo.type = "sine";
    oceanLfo.frequency.value = 0.12;
    const oceanLfoGain = ctx.createGain();
    oceanLfoGain.gain.value = 200;
    oceanLfo.connect(oceanLfoGain);
    oceanLfoGain.connect(oceanLowpass.frequency);

    const oceanGain = ctx.createGain();
    oceanGain.gain.value = 0.0;

    oceanSrc.connect(oceanLowpass);
    oceanLowpass.connect(oceanGain);
    oceanSrc.connect(oceanSurfBand);
    oceanSurfBand.connect(oceanSurfSub);
    oceanSurfSub.connect(oceanGain);
    oceanGain.connect(tourDuckGain);

    // 2. High-altitude wind layer
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 780;
    windFilter.Q.value = 1.8;

    const windLfo = ctx.createOscillator();
    windLfo.type = "sine";
    windLfo.frequency.value = 0.18;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 280;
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
    craterFilter.frequency.value = 340;
    craterFilter.Q.value = 2.4;

    const craterGain = ctx.createGain();
    craterGain.gain.value = 0.0;
    craterSrc.connect(craterFilter);
    craterFilter.connect(craterGain);
    craterGain.connect(tourDuckGain);

    // 4. Deep cosmos warm harmonic pad (laptop-speaker audible C3-G3-C4)
    const cosmosOsc1 = ctx.createOscillator();
    cosmosOsc1.type = "sine";
    cosmosOsc1.frequency.value = 130.81;
    const cosmosSub1 = ctx.createGain();
    cosmosSub1.gain.value = 0.65;

    const cosmosOsc2 = ctx.createOscillator();
    cosmosOsc2.type = "sine";
    cosmosOsc2.frequency.value = 196.0;
    const cosmosSub2 = ctx.createGain();
    cosmosSub2.gain.value = 0.45;

    const cosmosOsc3 = ctx.createOscillator();
    cosmosOsc3.type = "triangle";
    cosmosOsc3.frequency.value = 261.63;
    const cosmosSub3 = ctx.createGain();
    cosmosSub3.gain.value = 0.25;

    const cosmosFilter = ctx.createBiquadFilter();
    cosmosFilter.type = "lowpass";
    cosmosFilter.frequency.value = 420;

    const cosmosLfo = ctx.createOscillator();
    cosmosLfo.type = "sine";
    cosmosLfo.frequency.value = 0.08;
    const cosmosLfoGain = ctx.createGain();
    cosmosLfoGain.gain.value = 90;
    cosmosLfo.connect(cosmosLfoGain);
    cosmosLfoGain.connect(cosmosFilter.frequency);

    const cosmosGain = ctx.createGain();
    cosmosGain.gain.value = 0.0;
    cosmosOsc1.connect(cosmosSub1);
    cosmosSub1.connect(cosmosFilter);
    cosmosOsc2.connect(cosmosSub2);
    cosmosSub2.connect(cosmosFilter);
    cosmosOsc3.connect(cosmosSub3);
    cosmosSub3.connect(cosmosFilter);
    cosmosFilter.connect(cosmosGain);
    cosmosGain.connect(tourDuckGain);

    // 5. Localized rain shower patter layer
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuffer;
    rainSrc.loop = true;

    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = "bandpass";
    rainFilter.frequency.value = 1650;
    rainFilter.Q.value = 0.7;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(tourDuckGain);

    oceanSrc.start();
    oceanLfo.start();
    windSrc.start();
    windLfo.start();
    craterSrc.start();
    cosmosOsc1.start();
    cosmosOsc2.start();
    cosmosOsc3.start();
    cosmosLfo.start();
    rainSrc.start();

    this._nodes = {
      masterGain,
      tourDuckGain,
      oceanGain,
      windGain,
      craterGain,
      cosmosGain,
      rainGain,
      noiseBuffer,
      sources: [oceanSrc, oceanLfo, windSrc, windLfo, craterSrc, cosmosOsc1, cosmosOsc2, cosmosOsc3, cosmosLfo, rainSrc],
    };
  }

  _applyCurrentGainsToAudio(timeConstant = 0.12) {
    if (!this._nodes || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    this._nodes.oceanGain.gain.setTargetAtTime(this.currentMix.ocean * 0.20, now, timeConstant);
    this._nodes.windGain.gain.setTargetAtTime(this.currentMix.wind * 0.16, now, timeConstant);
    this._nodes.craterGain.gain.setTargetAtTime(this.currentMix.crater * 0.16, now, timeConstant);
    this._nodes.cosmosGain.gain.setTargetAtTime(this.currentMix.cosmos * 0.045, now, Math.max(timeConstant, 0.18));
    this._nodes.tourDuckGain.gain.setTargetAtTime(this.tourDuckValue, now, 0.10);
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
        this.ctx.resume().then(() => {
          this._applyCurrentGainsToAudio(0.25);
        }).catch(() => {});
      } else {
        this._applyCurrentGainsToAudio(0.25);
      }
      this.running = true;
      const bgm = this._ensureBgmAudio();
      if (bgm && !this.muted) {
        bgm.play().catch(() => {});
      }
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
      this._nodes.masterGain.gain.setTargetAtTime(this.muted ? 0.0 : 0.55, now, 0.08);
    }
    if (this.muted) {
      this.effectiveBgmVolume = 0;
      if (this._bgmAudio) this._bgmAudio.volume = 0;
    } else if (this.initialized) {
      const bgm = this._ensureBgmAudio();
      if (bgm) bgm.play().catch(() => {});
    }
    this._emitState();
  }

  toggleMute() {
    if (!this.initialized || (this.ctx && this.ctx.state === "suspended")) {
      this.muted = false;
      this.ensureStarted();
      if (this._nodes?.masterGain && this.ctx) {
        this._nodes.masterGain.gain.setTargetAtTime(0.55, this.ctx.currentTime, 0.08);
      }
      const bgm = this._ensureBgmAudio();
      if (bgm) bgm.play().catch(() => {});
      this._emitState();
      return this.muted;
    }
    this.setMuted(!this.muted);
    return this.muted;
  }

  _triggerDistantThunder(proximity = 0.5) {
    if (this.muted || !this.running || !this.ctx || this.ctx.state !== "running" || !this._nodes?.noiseBuffer) return;
    if (this.tourDuckValue <= 0.05) return;

    const now = this.ctx.currentTime;
    const delay = 0.25 + Math.random() * 0.20;
    const startAt = now + delay;

    const src = this.ctx.createBufferSource();
    src.buffer = this._nodes.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 140;
    filter.Q.value = 0.9;

    const env = this.ctx.createGain();
    const peak = Math.max(0.01, 0.16 * clamp01(proximity));
    env.gain.setValueAtTime(0.0001, startAt);
    env.gain.linearRampToValueAtTime(peak, startAt + 0.18);
    env.gain.exponentialRampToValueAtTime(0.0001, startAt + 1.65);

    src.connect(filter);
    filter.connect(env);
    env.connect(this._nodes.tourDuckGain);
    src.start(startAt);
    src.stop(startAt + 1.75);
  }

  _triggerBubbleBlip() {
    if (!this.ctx || this.ctx.state !== "running" || !this._nodes?.craterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    const startFreq = 220 + Math.random() * 120;
    osc.type = "sine";
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 2.1, now + 0.095);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.09 * clamp01(this.currentMix.crater), now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.105);
    osc.connect(env);
    env.connect(this._nodes.tourDuckGain);
    osc.start(now);
    osc.stop(now + 0.12);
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

    const targetBgm = this.muted ? 0.0 : this.bgmBaseVolume * this.tourDuckValue;
    this.effectiveBgmVolume += (targetBgm - this.effectiveBgmVolume) * duckAlpha;
    if (this._bgmAudio) {
      this._bgmAudio.volume = clamp01(this.effectiveBgmVolume);
      if (!this.muted && this.initialized && this.tourDuckValue > 0.05 && this._bgmAudio.paused) {
        this._bgmAudio.play().catch(() => {});
      }
    }

    this._applyCurrentGainsToAudio(0.12);

    if (this._nodes?.rainGain && this.ctx && this.ctx.state === "running") {
      let targetRainGain = 0.0;
      const w = state.weather;
      if (w?.active && w?.worldPos && cameraPos) {
        const dist = cameraPos.distanceTo(w.worldPos);
        const prox = 1.0 - smoothstep(8.0, 46.0, dist);
        targetRainGain = 0.11 * prox * clamp01(w.rainIntensity || 0);
        if (w.flashJustTriggered && prox > 0.15) {
          this._triggerDistantThunder(prox);
        }
      }
      this._nodes.rainGain.gain.setTargetAtTime(targetRainGain, this.ctx.currentTime, 0.15);
    }

    if (this.currentMix.crater > 0.04 && !this.muted && this.tourDuckValue > 0.15) {
      this._bubbleTimer -= safeDt;
      if (this._bubbleTimer <= 0) {
        this._bubbleTimer = 0.35 + Math.random() * 0.55;
        this._triggerBubbleBlip();
      }
    } else {
      this._bubbleTimer = Math.min(this._bubbleTimer, 0.35);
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
    if (this._bgmAudio) {
      try {
        this._bgmAudio.pause();
        this._bgmAudio.currentTime = 0;
        this._bgmAudio.src = "";
      } catch {
        // ignore audio cleanup errors
      }
      this._bgmAudio = null;
    }
    this.effectiveBgmVolume = 0;
  }
}
