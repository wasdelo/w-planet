import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

// Dead-center of the brown rocky highland on Continent B, shifted slightly toward the lower-right coast
export const VOLCANO_CENTER = new THREE.Vector3(0.541, -0.621, 0.903).normalize();
export const VOLCANO_BASE_RADIUS = 2.64;
export const VOLCANO_HEIGHT = 2.66;

const UP_Y = new THREE.Vector3(0, 1, 0);

function _hashU(n) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
}

function _createMagmaTexture() {
  if (typeof document === "undefined") return null;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
  grad.addColorStop(0.0, "#fef08a");
  grad.addColorStop(0.42, "#fb923c");
  grad.addColorStop(0.78, "#ea580c");
  grad.addColorStop(1.0, "#7c2d12");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function _createSoftGlowTexture(r, g, b) {
  if (typeof document === "undefined") return null;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, 0.95)`);
  grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, 0.42)`);
  grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0.0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function _buildFallbackCone(baseRadius, height, rimRadius) {
  const geo = new THREE.CylinderGeometry(rimRadius, baseRadius, height, 28, 8, false);
  geo.translate(0, height * 0.5, 0);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, y / height));
    const ang = Math.atan2(z, x);

    // Subtle natural basalt ridges & slight crater rim undulation
    const ridge =
      Math.sin(ang * 5.0 + t * 1.8) * 0.09 +
      Math.cos(ang * 9.0 - t * 2.4) * 0.05 +
      (_hashU(i * 7 + 13) - 0.5) * 0.04;
    const radialScale = 1.0 + ridge * (1.0 - t * 0.35);

    // Depress the center top cap into a shallow caldera
    const rHoriz = Math.hypot(x, z);
    let yOut = y;
    if (t > 0.96 && rHoriz < rimRadius * 0.85) {
      yOut -= 0.16 * (1.0 - rHoriz / Math.max(0.01, rimRadius));
    }
    pos.setXYZ(i, x * radialScale, yOut, z * radialScale);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: "#3b2e2a",
    roughness: 0.94,
    metalness: 0.04,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "volcano-fallback-cone";
  return { mesh, geo, mat };
}

function _buildLavaRibbonGeometry(azimuth, craterY, rimRadius, baseRadius, curveSign) {
  const segs = 14;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const colors = new Float32Array((segs + 1) * 2 * 3);
  const indices = [];

  const reach = 0.66;
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const ang = azimuth + curveSign * 0.18 * Math.sin(u * Math.PI);
    const r = THREE.MathUtils.lerp(rimRadius * 0.92, baseRadius * 0.72, u * reach);
    const y = THREE.MathUtils.lerp(craterY - 0.03, craterY * 0.24, Math.pow(u, 0.92)) + 0.035;
    const halfW = THREE.MathUtils.lerp(0.055, 0.022, u);

    const cx = Math.cos(ang) * r;
    const cz = Math.sin(ang) * r;
    const tx = -Math.sin(ang) * halfW;
    const tz = Math.cos(ang) * halfW;

    const vBase = i * 6;
    positions[vBase] = cx - tx;
    positions[vBase + 1] = y;
    positions[vBase + 2] = cz - tz;
    positions[vBase + 3] = cx + tx;
    positions[vBase + 4] = y;
    positions[vBase + 5] = cz + tz;

    if (i < segs) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const colorAttr = new THREE.BufferAttribute(colors, 3);
  colorAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("color", colorAttr);
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return { geo, colorAttr, segs };
}

export function createVolcanoController(options = {}) {
  const planetRadius = Number.isFinite(options.planetRadius) ? options.planetRadius : 28.0;
  const terrainAmp = Number.isFinite(options.terrainAmp) ? options.terrainAmp : 2.8;
  const sampleTerrainHeight =
    typeof options.sampleTerrainHeight === "function" ? options.sampleTerrainHeight : null;

  const group = new THREE.Group();
  group.name = "volcano-system";

  const surfaceH = sampleTerrainHeight ? sampleTerrainHeight(VOLCANO_CENTER) : 0.85;
  const anchorRadius = planetRadius + Math.max(0.05, surfaceH) * terrainAmp - 0.36;
  group.position.copy(VOLCANO_CENTER).multiplyScalar(anchorRadius);
  group.quaternion.setFromUnitVectors(UP_Y, VOLCANO_CENTER);

  let craterY = VOLCANO_HEIGHT;
  let rimRadius = 0.48;

  // 1. Immediate procedural basalt cone (replaced when Sketchfab GLB loads)
  const fallback = _buildFallbackCone(VOLCANO_BASE_RADIUS, VOLCANO_HEIGHT, rimRadius);
  group.add(fallback.mesh);

  // 2. FX sub-group (re-positioned if GLB summit differs slightly)
  const fxGroup = new THREE.Group();
  fxGroup.name = "volcano-fx";
  group.add(fxGroup);

  const magmaTex = _createMagmaTexture();
  const craterGlowTex = _createSoftGlowTexture(251, 146, 60);
  const smokeTex = _createSoftGlowTexture(203, 213, 225);

  // Bubbling magma pool
  const magmaGeo = new THREE.CircleGeometry(rimRadius * 0.90, 20);
  magmaGeo.rotateX(-Math.PI / 2);
  const magmaMat = new THREE.MeshBasicMaterial({
    map: magmaTex,
    color: "#fb923c",
    transparent: true,
    opacity: 0.88,
  });
  const magmaMesh = new THREE.Mesh(magmaGeo, magmaMat);
  magmaMesh.position.y = craterY - 0.06;
  fxGroup.add(magmaMesh);

  // Soft ambient caldera glow sprite ("Delicato")
  const craterGlowMat = new THREE.SpriteMaterial({
    map: craterGlowTex,
    color: "#fb923c",
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const craterGlowSprite = new THREE.Sprite(craterGlowMat);
  craterGlowSprite.position.set(0, craterY + 0.18, 0);
  craterGlowSprite.scale.set(2.1, 1.6, 1);
  fxGroup.add(craterGlowSprite);

  // 8 magma bubbles inside the crater
  const BUBBLE_COUNT = 8;
  const bubbleGeo = new THREE.SphereGeometry(0.062, 8, 6);
  const bubbleMat = new THREE.MeshBasicMaterial({
    color: "#fde047",
    transparent: true,
    opacity: 0.78,
  });
  const bubbleMesh = new THREE.InstancedMesh(bubbleGeo, bubbleMat, BUBBLE_COUNT);
  bubbleMesh.frustumCulled = false;
  fxGroup.add(bubbleMesh);

  const bubbles = Array.from({ length: BUBBLE_COUNT }, (_, i) => ({
    angle: _hashU(i * 11 + 3) * Math.PI * 2,
    radial: 0.12 + _hashU(i * 11 + 7) * 0.58,
    phase: _hashU(i * 11 + 13),
    speed: 0.65 + _hashU(i * 11 + 17) * 0.55,
  }));

  // 3 slow flank lava rivulets (fade smoothly along the volcano's own sides)
  const lavaChannels = [
    { azimuth: 0.45, curve: 1, phase: 0.0, speed: 0.095 },
    { azimuth: 2.55, curve: -1, phase: 0.36, speed: 0.085 },
    { azimuth: 4.50, curve: 1, phase: 0.68, speed: 0.09 },
  ];
  const lavaMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.80,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const lavaMeshes = [];
  for (const ch of lavaChannels) {
    const built = _buildLavaRibbonGeometry(ch.azimuth, craterY, rimRadius, VOLCANO_BASE_RADIUS, ch.curve);
    const mesh = new THREE.Mesh(built.geo, lavaMat);
    mesh.name = "volcano-lava-stream";
    fxGroup.add(mesh);
    ch.geo = built.geo;
    ch.colorAttr = built.colorAttr;
    ch.segs = built.segs;
    ch.mesh = mesh;
    lavaMeshes.push(mesh);
  }

  // Occasional soft smoke puffs (pool of 14 sprites) + 3 lower-flank fumarole steam wisps (pool of 9)
  const SMOKE_COUNT = 14;
  const smokeSprites = [];
  const smokeMaterials = [];
  for (let i = 0; i < SMOKE_COUNT; i++) {
    const sMat = new THREE.SpriteMaterial({
      map: smokeTex,
      color: "#cbd5e1",
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(sMat);
    sp.visible = false;
    fxGroup.add(sp);
    smokeMaterials.push(sMat);
    smokeSprites.push({
      sprite: sp,
      mat: sMat,
      active: false,
      age: 0,
      maxAge: 3.6,
      vx: 0,
      vy: 0.75,
      vz: 0,
      startScale: 0.35,
      endScale: 1.35,
      peakOpacity: 0.24,
    });
  }

  const fumaroleVents = [
    { x: 1.55, y: 0.22, z: 0.55 },
    { x: -1.15, y: 0.24, z: 1.35 },
    { x: -0.45, y: 0.20, z: -1.62 },
  ];
  const fumaroleWisps = [];
  for (let i = 0; i < 9; i++) {
    const fMat = new THREE.SpriteMaterial({
      map: smokeTex,
      color: "#e2e8f0",
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const fSp = new THREE.Sprite(fMat);
    fSp.visible = false;
    fxGroup.add(fSp);
    smokeMaterials.push(fMat);
    fumaroleWisps.push({
      sprite: fSp,
      mat: fMat,
      ventIdx: i % fumaroleVents.length,
      phase: (i * 0.37) % 1.0,
      speed: 0.24 + _hashU(i * 19 + 5) * 0.14,
      driftX: (_hashU(i * 23 + 2) - 0.5) * 0.14,
      driftZ: (_hashU(i * 29 + 4) - 0.5) * 0.14,
    });
  }

  let smokeCooldown = 1.6;

  // Scratch objects (zero per-frame GC)
  const _mScratch = new THREE.Matrix4();
  const _pScratch = new THREE.Vector3();
  const _qIdentity = new THREE.Quaternion();
  const _sScratch = new THREE.Vector3();

  // Optional Sketchfab GLB upgrade (only in browser environment)
  let disposed = false;
  let glbRoot = null;
  const glbResources = [];
  let draco = null;

  if (typeof Image !== "undefined" && typeof fetch !== "undefined") {
    const loader = new GLTFLoader();
    draco = new DRACOLoader();
    draco.setDecoderPath("/vendor/draco/");
    loader.setDRACOLoader(draco);
    loader.setMeshoptDecoder(MeshoptDecoder);

    loader.load(
      "/assets/models/volcano/volcano.glb",
      (gltf) => {
        if (disposed || !gltf?.scene) return;
        const model = gltf.scene;
        model.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const horizSpan = Math.max(0.001, size.x, size.z);
        const targetSpan = VOLCANO_BASE_RADIUS * 2.38;
        const scale = targetSpan / horizSpan;

        model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
        model.scale.setScalar(scale);
        model.updateMatrixWorld(true);

        const scaledHeight = THREE.MathUtils.clamp(size.y * scale * 1.2, 2.08, 3.16);
        if (size.y * scale > 0.001 && Math.abs(scaledHeight - size.y * scale) > 0.05) {
          const yAdj = scaledHeight / (size.y * scale);
          model.scale.y *= yAdj;
          model.position.y = -box.min.y * model.scale.y;
        }
        model.updateMatrixWorld(true);

        // Tangent frame around VOLCANO_CENTER for exact spherical terrain conforming
        const tU = new THREE.Vector3(0, 1, 0).cross(VOLCANO_CENTER);
        if (tU.lengthSq() < 1e-5) tU.set(1, 0, 0);
        tU.normalize();
        const tV = new THREE.Vector3().crossVectors(VOLCANO_CENTER, tU).normalize();
        const vLocal = new THREE.Vector3();
        const vDir = new THREE.Vector3();
        const invMat = new THREE.Matrix4();
        const warmRockTint = new THREE.Color("#c8b09a");
        const baseLocalRadius = targetSpan * 0.5;

        model.traverse((obj) => {
          if (!obj.isMesh || !obj.geometry) return;

          // Conform vertices to local spherical terrain so base merges seamlessly into crust
          const geom = obj.geometry.clone();
          obj.geometry = geom;
          const posAttr = geom.attributes.position;
          const skirtArr = new Float32Array(posAttr.count);
          invMat.copy(obj.matrixWorld).invert();

          for (let i = 0; i < posAttr.count; i++) {
            vLocal.fromBufferAttribute(posAttr, i).applyMatrix4(obj.matrixWorld);
            const hNorm = THREE.MathUtils.clamp(vLocal.y / Math.max(0.01, scaledHeight), 0, 1);
            const rNorm = THREE.MathUtils.clamp(
              Math.hypot(vLocal.x, vLocal.z) / Math.max(0.01, baseLocalRadius),
              0,
              1.4
            );

            if (sampleTerrainHeight) {
              vDir
                .copy(VOLCANO_CENTER)
                .multiplyScalar(anchorRadius)
                .addScaledVector(tU, vLocal.x)
                .addScaledVector(tV, vLocal.z)
                .normalize();
              const exactR = planetRadius + Math.max(0.05, sampleTerrainHeight(vDir)) * terrainAmp;
              const localGroundY = exactR - anchorRadius;

              const ang = Math.atan2(vLocal.z, vLocal.x);
              const rOrg =
                rNorm * (1.0 + 0.14 * Math.sin(ang * 5.0) + 0.08 * Math.cos(ang * 9.0));
              const skirtW =
                (1.0 - THREE.MathUtils.smoothstep(hNorm, 0.0, 0.42)) *
                THREE.MathUtils.smoothstep(rOrg, 0.22, 0.68);
              const outerTuck =
                (1.0 - THREE.MathUtils.smoothstep(hNorm, 0.0, 0.40)) *
                THREE.MathUtils.smoothstep(rOrg, 0.40, 0.72);
              const edgeSink = (1.0 - THREE.MathUtils.smoothstep(hNorm, 0.0, 0.08)) * 0.28;
              const baseFollow = localGroundY * (1.0 - hNorm * 0.78);
              vLocal.y =
                THREE.MathUtils.lerp(vLocal.y + baseFollow, localGroundY - 0.22, skirtW) -
                outerTuck * 0.65 -
                edgeSink;

              vLocal.applyMatrix4(invMat);
              posAttr.setXYZ(i, vLocal.x, vLocal.y, vLocal.z);
            } else {
              vLocal.applyMatrix4(invMat);
              posAttr.setXYZ(i, vLocal.x, vLocal.y, vLocal.z);
            }

            skirtArr[i] =
              (1.0 - THREE.MathUtils.smoothstep(hNorm, 0.02, 0.38)) *
              THREE.MathUtils.smoothstep(rNorm, 0.20, 0.72);
          }
          posAttr.needsUpdate = true;
          geom.computeVertexNormals();
          geom.setAttribute("aVolcSkirt", new THREE.BufferAttribute(skirtArr, 1));

          glbResources.push(obj.geometry);
          const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
          const clonedMats = srcMats.map((m) => {
            if (!m) return m;
            const cm = m.clone();
            cm.transparent = false;
            cm.depthWrite = true;
            cm.vertexColors = false;
            if (typeof cm.roughness === "number") cm.roughness = Math.max(cm.roughness, 0.92);
            if (typeof cm.metalness === "number") cm.metalness = Math.min(cm.metalness, 0.04);
            if (cm.color) cm.color.multiply(warmRockTint);
            cm.customProgramCacheKey = () => "elden-volcano-skirt-v2";
            cm.onBeforeCompile = (shader) => {
              shader.vertexShader = shader.vertexShader
                .replace(
                  "#include <common>",
                  /* glsl */ `
                  #include <common>
                  attribute float aVolcSkirt;
                  varying float vEldenVolcSkirt;
                  `
                )
                .replace(
                  "#include <begin_vertex>",
                  /* glsl */ `
                  #include <begin_vertex>
                  vEldenVolcSkirt = aVolcSkirt;
                  `
                );

              shader.fragmentShader = shader.fragmentShader
                .replace(
                  "#include <common>",
                  /* glsl */ `
                  #include <common>
                  varying float vEldenVolcSkirt;
                  `
                )
                .replace(
                  "#include <map_fragment>",
                  /* glsl */ `
                  #include <map_fragment>
                  float eldenSkirt = clamp(vEldenVolcSkirt, 0.0, 1.0);
                  float eldenLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                  vec3 eldenBasaltTarget = vec3(0.072, 0.058, 0.052) * (0.55 + 0.90 * smoothstep(0.02, 0.35, eldenLuma));
                  diffuseColor.rgb = mix(diffuseColor.rgb, eldenBasaltTarget, eldenSkirt * 0.48);
                  `
                )
                .replace(
                  "#include <emissivemap_fragment>",
                  /* glsl */ `
                  #include <emissivemap_fragment>
                  totalEmissiveRadiance *= (1.0 - clamp(vEldenVolcSkirt, 0.0, 1.0) * 0.90);
                  `
                );
            };
            cm.needsUpdate = true;
            glbResources.push(cm);
            return cm;
          });
          obj.material = Array.isArray(obj.material) ? clonedMats : clonedMats[0];
        });

        glbRoot = model;
        group.add(model);
        model.updateMatrixWorld(true);
        fallback.mesh.visible = false;

        // Measure actual summit crater height & rim radius via downward raycasts
        const raycaster = new THREE.Raycaster();
        const rayOrigin = new THREE.Vector3();
        const rayDown = new THREE.Vector3(0, -1, 0);
        let maxTopY = scaledHeight * 0.85;
        let centerHitY = maxTopY;

        rayOrigin.set(0, scaledHeight + 2.0, 0);
        raycaster.set(rayOrigin, rayDown);
        const centerHits = raycaster.intersectObject(model, true);
        if (centerHits.length > 0) {
          centerHitY = centerHits[0].point.y;
        }

        // Sample ring around summit to find rim crest
        let rimSamplesSum = 0;
        let rimSamplesCount = 0;
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2;
          let bestR = 0.42;
          let bestY = centerHitY;
          for (let rTest = 0.25; rTest <= 0.85; rTest += 0.12) {
            rayOrigin.set(Math.cos(ang) * rTest, scaledHeight + 2.0, Math.sin(ang) * rTest);
            raycaster.set(rayOrigin, rayDown);
            const hits = raycaster.intersectObject(model, true);
            if (hits.length > 0 && hits[0].point.y > bestY) {
              bestY = hits[0].point.y;
              bestR = rTest;
            }
          }
          if (bestY > maxTopY) maxTopY = bestY;
          rimSamplesSum += bestR;
          rimSamplesCount++;
        }

        craterY = THREE.MathUtils.clamp(
          centerHits.length > 0 ? Math.max(centerHitY + 0.04, maxTopY * 0.94) : scaledHeight * 0.92,
          1.6,
          3.2
        );
        rimRadius = THREE.MathUtils.clamp(
          rimSamplesCount > 0 ? rimSamplesSum / rimSamplesCount : 0.54,
          0.38,
          0.76
        );

        magmaMesh.position.y = craterY - 0.04;
        const magmaScale = rimRadius / 0.48;
        magmaMesh.scale.set(magmaScale, 1, magmaScale);
        craterGlowSprite.position.y = craterY + 0.18;

        // Snap lava ribbon vertices onto the actual Sketchfab volcano flanks (+0.035)
        for (const ch of lavaChannels) {
          const posAttr = ch.geo.attributes.position;
          const reach = 0.66;
          for (let i = 0; i <= ch.segs; i++) {
            const u = i / ch.segs;
            const ang = ch.azimuth + ch.curve * 0.18 * Math.sin(u * Math.PI);
            const r = THREE.MathUtils.lerp(rimRadius * 0.92, baseLocalRadius * 0.72, u * reach);
            const halfW = THREE.MathUtils.lerp(0.055, 0.022, u);
            const cx = Math.cos(ang) * r;
            const cz = Math.sin(ang) * r;
            const tx = -Math.sin(ang) * halfW;
            const tz = Math.cos(ang) * halfW;

            let ySurf = THREE.MathUtils.lerp(craterY - 0.03, craterY * 0.24, Math.pow(u, 0.92)) + 0.035;
            rayOrigin.set(cx, scaledHeight + 2.0, cz);
            raycaster.set(rayOrigin, rayDown);
            const hits = raycaster.intersectObject(model, true);
            if (hits.length > 0) {
              ySurf = hits[0].point.y + 0.035;
            }

            const vBase = i * 6;
            posAttr.setXYZ(i * 2, cx - tx, ySurf, cz - tz);
            posAttr.setXYZ(i * 2 + 1, cx + tx, ySurf, cz + tz);
          }
          posAttr.needsUpdate = true;
          ch.geo.computeVertexNormals();
        }

        // Snap lower-flank fumarole vents onto the volcano piedmont
        for (const v of fumaroleVents) {
          rayOrigin.set(v.x, scaledHeight + 2.0, v.z);
          raycaster.set(rayOrigin, rayDown);
          const hits = raycaster.intersectObject(model, true);
          if (hits.length > 0) {
            v.y = hits[0].point.y + 0.05;
          }
        }
      },
      undefined,
      () => {
        // Keep sculpted basalt fallback silently if GLB is unavailable
      }
    );
  }

  function _spawnSmokeBurst() {
    const count = 3 + Math.floor(Math.random() * 2);
    let spawned = 0;
    for (let i = 0; i < SMOKE_COUNT && spawned < count; i++) {
      const s = smokeSprites[i];
      if (s.active) continue;
      s.active = true;
      s.age = -spawned * 0.22;
      s.maxAge = 3.2 + Math.random() * 1.2;
      s.vx = (Math.random() - 0.4) * 0.24;
      s.vy = 0.62 + Math.random() * 0.28;
      s.vz = (Math.random() - 0.5) * 0.22;
      s.startScale = 0.30 + Math.random() * 0.12;
      s.endScale = 1.15 + Math.random() * 0.35;
      s.peakOpacity = 0.20 + Math.random() * 0.08;
      s.sprite.position.set((Math.random() - 0.5) * 0.18, craterY + 0.06, (Math.random() - 0.5) * 0.18);
      s.sprite.visible = false;
      spawned++;
    }
  }

  function update(dt, time = 0) {
    const safeDt = Math.min(0.1, Math.max(0, Number(dt) || 0));

    // 1. Subtle caldera glow pulse
    const pulse = 0.84 + 0.16 * Math.sin(time * 2.6);
    craterGlowMat.opacity = 0.26 * pulse;
    magmaMat.opacity = 0.82 + 0.12 * Math.sin(time * 3.1);

    // 2. Magma bubbles
    for (let i = 0; i < BUBBLE_COUNT; i++) {
      const b = bubbles[i];
      b.phase = (b.phase + b.speed * safeDt) % 1.0;
      const p = b.phase;
      const r = b.radial * rimRadius * 0.78;
      const sc = Math.sin(p * Math.PI);
      _pScratch.set(
        Math.cos(b.angle) * r,
        craterY - 0.04 + Math.sin(p * Math.PI) * 0.08,
        Math.sin(b.angle) * r
      );
      _sScratch.setScalar(Math.max(0.001, sc * 1.1));
      _mScratch.compose(_pScratch, _qIdentity, _sScratch);
      bubbleMesh.setMatrixAt(i, _mScratch);
    }
    bubbleMesh.instanceMatrix.needsUpdate = true;

    // 3. Slow lava flow along volcano flanks (fades to dark before lower flank)
    for (const ch of lavaChannels) {
      ch.phase = (ch.phase + ch.speed * safeDt) % 1.0;
      const head = ch.phase;
      const tail = head - 0.34;
      const arr = ch.colorAttr.array;

      for (let i = 0; i <= ch.segs; i++) {
        const u = i / ch.segs;
        // Distance behind the creeping lava front (wrapping smoothly)
        let distBehind = head - u;
        if (distBehind < 0) distBehind += 1.0;
        const inPulse = distBehind <= 0.36 ? 1.0 - distBehind / 0.36 : 0.18;
        const slopeFade = Math.max(0, 1.0 - Math.pow(u, 1.4));
        const heat = Math.min(1.0, (0.28 + 0.72 * inPulse) * slopeFade);

        const rCol = 0.98 * heat;
        const gCol = (0.72 - u * 0.52) * heat;
        const bCol = (0.16 - u * 0.14) * heat;

        const base = i * 6;
        arr[base] = rCol;
        arr[base + 1] = Math.max(0, gCol);
        arr[base + 2] = Math.max(0, bCol);
        arr[base + 3] = rCol;
        arr[base + 4] = Math.max(0, gCol);
        arr[base + 5] = Math.max(0, bCol);
      }
      ch.colorAttr.needsUpdate = true;
    }

    // 4. Occasional smoke puffs
    smokeCooldown -= safeDt;
    if (smokeCooldown <= 0) {
      smokeCooldown = 4.2 + Math.random() * 2.4;
      _spawnSmokeBurst();
    }

    for (const s of smokeSprites) {
      if (!s.active) continue;
      s.age += safeDt;
      if (s.age < 0) continue;
      if (s.age >= s.maxAge) {
        s.active = false;
        s.sprite.visible = false;
        continue;
      }
      s.sprite.visible = true;
      const p = s.age / s.maxAge;
      s.sprite.position.x += s.vx * safeDt;
      s.sprite.position.y += s.vy * safeDt;
      s.sprite.position.z += s.vz * safeDt;

      const sc = THREE.MathUtils.lerp(s.startScale, s.endScale, p);
      s.sprite.scale.set(sc, sc, 1);

      const fInRaw = Math.min(1, p / 0.18);
      const fadeIn = fInRaw * fInRaw * (3 - 2 * fInRaw);
      const fadeOut = Math.max(0, 1 - Math.pow(p, 1.35));
      s.mat.opacity = s.peakOpacity * fadeIn * fadeOut;
    }

    // 5. Subtle lower-flank fumarole steam wisps
    for (const w of fumaroleWisps) {
      w.phase = (w.phase + w.speed * safeDt) % 1.0;
      const p = w.phase;
      const v = fumaroleVents[w.ventIdx];
      w.sprite.visible = true;
      w.sprite.position.set(
        v.x + w.driftX * p,
        v.y + p * 0.62,
        v.z + w.driftZ * p
      );
      const sc = THREE.MathUtils.lerp(0.14, 0.56, p);
      w.sprite.scale.set(sc, sc, 1);
      const fInRaw = Math.min(1, p / 0.22);
      const fIn = fInRaw * fInRaw * (3 - 2 * fInRaw);
      const fOut = Math.max(0, 1 - Math.pow(p, 1.3));
      w.mat.opacity = 0.16 * fIn * fOut;
    }
  }

  function dispose() {
    disposed = true;
    if (draco) draco.dispose();
    fallback.geo.dispose();
    fallback.mat.dispose();
    magmaGeo.dispose();
    magmaMat.dispose();
    craterGlowMat.dispose();
    bubbleGeo.dispose();
    bubbleMat.dispose();
    bubbleMesh.dispose();
    lavaMat.dispose();
    for (const ch of lavaChannels) {
      ch.geo.dispose();
    }
    for (const m of smokeMaterials) {
      m.dispose();
    }
    if (magmaTex) magmaTex.dispose();
    if (craterGlowTex) craterGlowTex.dispose();
    if (smokeTex) smokeTex.dispose();
    for (const res of glbResources) {
      if (res && typeof res.dispose === "function") res.dispose();
    }
    if (glbRoot && glbRoot.parent === group) {
      group.remove(glbRoot);
    }
  }

  return {
    group,
    center: VOLCANO_CENTER,
    obstacle: {
      dir: VOLCANO_CENTER.clone(),
      radius: 2.82,
      kind: "volcano",
    },
    update,
    dispose,
  };
}
