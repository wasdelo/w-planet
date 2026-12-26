import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { BirthController } from "./birth_controller.js";
import { BootLoaderController } from "./boot_loader.js";
import {
  ContemplativeCameraController,
  PlanetTourController,
  computeContextualOrbitPosition,
  initHudController,
} from "./camera_hud.js";
import { DayNightController } from "./day_night.js";
import { EcosystemSimulator } from "./creatures/ecosystem_sim.js";
import { GlbModelRegistry } from "./creatures/glb_loader.js";
import {
  PLANET_RADIUS,
  createPrimordialPlanet,
  sampleCraterNormalizedDist,
  sampleTerrainHeight,
} from "./planet.js";
import { createHdrSanitizeShader } from "./shaders/elden_materials.js";
import { SpatialSoundscape } from "./soundscape.js";

const canvas = document.getElementById("planet-canvas");
const bootLoader = new BootLoaderController({
  overlayEl: document.getElementById("boot-loader"),
  barEl: document.getElementById("boot-bar"),
  percentEl: document.getElementById("boot-percent"),
  statusEl: document.getElementById("boot-status"),
});
bootLoader.attachLoadingManager(THREE.DefaultLoadingManager);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;

const scene = new THREE.Scene();
scene.background = new THREE.Color("#030306");

const DEFAULT_ORBIT_POS = new THREE.Vector3(0, 42, 108);
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.35, 450);
camera.position.copy(DEFAULT_ORBIT_POS);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.minDistance = 2.4;
controls.maxDistance = 180;

// Warm sunlit Spore key lighting angled obliquely for crisp 3D crust shadows & highlights
const hemi = new THREE.HemisphereLight("#9dd0ff", "#25381c", 0.78);
scene.add(hemi);
const rimLight = new THREE.DirectionalLight("#fff8eb", 1.65);
rimLight.position.set(74, 34, 48);
scene.add(rimLight);
const coolFill = new THREE.DirectionalLight("#60a5fa", 0.32);
coolFill.position.set(-55, -25, -40);
scene.add(coolFill);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const sanitizePass = new ShaderPass(createHdrSanitizeShader());
composer.addPass(sanitizePass);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(
    Math.max(1, Math.floor(window.innerWidth * 0.5)),
    Math.max(1, Math.floor(window.innerHeight * 0.5))
  ),
  0.36,
  0.36,
  0.84
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

const planet = createPrimordialPlanet([]);
scene.add(planet.group);

const glbRegistry = new GlbModelRegistry();
const simulator = new EcosystemSimulator(planet, glbRegistry);
scene.add(simulator.group);
bootLoader.markSceneReady();

const cameraCtrl = new ContemplativeCameraController();
const dayNightCtrl = new DayNightController({ mode: "cycle", cycleDuration: 90 });
let includeNoise = false;
let currentPayload = null;
let activeBertinKey = null;
let currentShellFade = 1.0;

function resetOrbitView(immediate = false) {
  const nextPos = computeContextualOrbitPosition(camera, controls, DEFAULT_ORBIT_POS);
  if (immediate) {
    camera.position.copy(nextPos);
    camera.up.set(0, 1, 0);
    controls.target.set(0, 0, 0);
    camera.lookAt(0, 0, 0);
    controls.update();
    return;
  }
  cameraCtrl.glideToOrbit(camera, controls, nextPos, 0.9);
}

let hud = null;
const birthCtrl = new BirthController({
  planet,
  simulator,
  glbRegistry,
  cameraCtrl,
  onStateChange: (status) => {
    hud?.updateSimUi(status);
    hud?.renderCard();
  },
});
scene.add(birthCtrl.group);
birthCtrl.warmUp(renderer, camera, scene);

const tourCtrl = new PlanetTourController({
  cameraCtrl,
  planetRadius: PLANET_RADIUS,
  onResetOrbit: () => resetOrbitView(),
  onStateChange: (status) => {
    hud?.updateTourUi(status);
    hud?.renderCard();
  },
});

const soundscape = new SpatialSoundscape({
  planetRadius: PLANET_RADIUS,
  sampleTerrainHeight,
  sampleCraterNormalizedDist,
  onStateChange: (status) => {
    hud?.updateSoundUi(status);
  },
});

hud = initHudController({
  cameraCtrl,
  tourCtrl,
  dayNightCtrl,
  birthCtrl,
  soundscape,
  camera,
  controls,
  renderer,
  planet,
  simulator,
  onToggleNoise: (flag) => {
    includeNoise = flag;
    fetchPlanet();
  },
  onResetOrbit: () => resetOrbitView(),
  onSelectBertinHighlight: (key) => {
    activeBertinKey = key;
  },
});

async function fetchPlanet() {
  try {
    const res = await fetch(`/api/planet?include_noise=${includeNoise ? "1" : "0"}`, {
      cache: "no-store",
    });
    if (!res.ok) return;
    const payload = await res.json();
    currentPayload = payload;
    cameraCtrl.preserveSelectionOnHotSwap(payload);
    planet.rebuildPlankton(payload.plankton || []);
    const { addedIds } = simulator.syncPayload(payload);
    for (const id of addedIds) {
      birthCtrl.triggerRealBirth(id);
    }
    hud.updateStatsAndBanner(payload);
    hud.renderCard();
  } catch (err) {
    console.error("Failed to fetch /api/planet:", err);
  }
}

// Subscribe to live-sync SSE events
function connectEvents() {
  const evtSrc = new EventSource("/api/events");
  evtSrc.addEventListener("planet_updated", () => {
    fetchPlanet();
    glbRegistry.refreshAvailableModels();
  });
  evtSrc.onerror = () => {
    // Browser automatically retries SSE connections; keep silent during reloads
  };
}

window.addEventListener("resize", () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
});

const clock = new THREE.Clock();
let elapsed = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  elapsed += dt;

  currentShellFade = THREE.MathUtils.lerp(currentShellFade, cameraCtrl.targetShellFade, 1 - Math.exp(-6.0 * dt));
  const fadeForId = (id) => {
    if (activeBertinKey === "orientation") {
      // Slightly dim shell to emphasize Bertin #7 internal angled cosmic streams
      return 0.45;
    }
    if (cameraCtrl.mode === "CONSTELLATION" && id === cameraCtrl.selectedCreatureId) {
      return currentShellFade;
    }
    return 1.0;
  };

  dayNightCtrl.update(dt);
  dayNightCtrl.applyToScene({ hemi, rimLight, coolFill, bloomPass });
  simulator.step(dt, elapsed, fadeForId, hud.getHighlightedStarId(), hud.shouldShowCrossCreatureBridges());
  planet.update(elapsed, simulator.getOceanSwimmers(), dayNightCtrl.sunDir);
  birthCtrl.update(dt, elapsed, camera, controls);
  tourCtrl.update(dt, camera, controls, simulator);
  if (tourCtrl.active && tourCtrl.consumeUiDirty()) {
    hud.updateTourUi(tourCtrl.getStatus());
  }
  if (!tourCtrl.isTransitioning() && !birthCtrl.isDrivingCamera()) {
    cameraCtrl.updateThreeCamera(camera, controls, simulator, dt);
    controls.update();
  }
  const selectedActor = cameraCtrl.selectedCreatureId
    ? simulator.getActor(cameraCtrl.selectedCreatureId)
    : null;
  soundscape.update(dt, camera.position, {
    cameraMode: cameraCtrl.mode,
    selectedRealm: selectedActor?.data?.realm || null,
    tourActive: Boolean(tourCtrl.active),
    weather: planet.getWeatherState(),
  });
  hud.updateStarLabels();
  composer.render();
  bootLoader.tick(dt);
}

// Keep reference to PLANET_RADIUS for camera bounds safety
controls.minDistance = Math.max(2.2, PLANET_RADIUS * 0.08);

Promise.all([
  fetchPlanet(),
  glbRegistry.refreshAvailableModels(),
]).finally(() => {
  bootLoader.markDataReady();
});
connectEvents();
soundscape.ensureStarted();
animate();
