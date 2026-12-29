import * as THREE from "three";

const NOISE_GLSL = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);

  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float fbm3D(vec3 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amp * noise3D(p);
    p = p * 2.07 + vec3(1.7, 9.2, 4.3);
    amp *= 0.5;
  }
  return value;
}
`;

const SAFE_MATH_GLSL = /* glsl */ `
float eldenSafePow(float x, float y) {
  return pow(max(x, 1e-5), y);
}
vec3 eldenSafePow3(vec3 v, vec3 e) {
  return pow(max(v, vec3(1e-5)), e);
}
vec3 eldenSafeNormalize(vec3 v) {
  float l = length(v);
  return l > 1e-5 ? (v / l) : vec3(0.0, 1.0, 0.0);
}
`;

export function createEldenShellMaterial(bertin = {}) {
  const baseHex = bertin?.color?.hex || "#38bdf8";
  const rimHex = bertin?.color?.rim_hex || "#f5c85c";
  const mastery = Number.isFinite(bertin?.value?.mastery_score) ? bertin.value.mastery_score : 0.5;
  const grain = Number.isFinite(bertin?.grain?.internal_density) ? bertin.grain.internal_density : 0.4;
  const flowAngleDeg = Number.isFinite(bertin?.orientation?.flow_angle_deg) ? bertin.orientation.flow_angle_deg : 52.5;
  const flowAngleRad = THREE.MathUtils.degToRad(flowAngleDeg);

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uBaseColor: { value: new THREE.Color(baseHex) },
      uRimColor: { value: new THREE.Color(rimHex) },
      uMasteryValue: { value: mastery },
      uGrainDensity: { value: grain },
      uFlowAngle: { value: flowAngleRad },
      uFocusFade: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uBaseColor;
      uniform vec3 uRimColor;
      uniform float uMasteryValue;
      uniform float uGrainDensity;
      uniform float uFlowAngle;
      uniform float uFocusFade;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;

      ${NOISE_GLSL}
      ${SAFE_MATH_GLSL}

      void main() {
        vec3 nWorld = eldenSafeNormalize(vNormalWorld);
        vec3 viewDir = eldenSafeNormalize(cameraPosition - vWorldPos);
        float ndotv = abs(dot(nWorld, viewDir));
        float fresnel = eldenSafePow(1.0 - clamp(ndotv, 0.0, 1.0), 2.35);
        float crispContour = eldenSafePow(1.0 - clamp(ndotv, 0.0, 1.0), 4.8);

        // Subtle anatomical relief so sculpted brows, jaws, muscles, and frill scallops read cleanly
        vec3 keyLight = normalize(vec3(0.42, 0.82, 0.38));
        vec3 rimLight = normalize(vec3(-0.55, -0.35, -0.65));
        float keyDiffuse = 0.5 + 0.5 * dot(nWorld, keyLight);
        float contraRim = eldenSafePow(clamp(dot(nWorld, rimLight) * 0.5 + 0.5, 0.0, 1.0), 2.0);

        // Bertin Grain controls cosmic dust granularity; Bertin Orientation (uFlowAngle) tilts internal nebula streams
        float grainScale = mix(1.4, 5.2, clamp(uGrainDensity, 0.0, 1.0));
        float fc = cos(uFlowAngle);
        float fs = sin(uFlowAngle);
        vec2 rotXY = mat2(fc, -fs, fs, fc) * vLocalPos.xy;
        rotXY.x *= 0.55;
        rotXY.y *= 1.45;
        vec3 orientedLocal = vec3(rotXY, vLocalPos.z);
        vec3 flowDir = vec3(fc * 0.16, fs * 0.16, 0.08);
        vec3 flowPos = orientedLocal * grainScale + flowDir * uTime;
        float nebula = fbm3D(flowPos);
        float veins = smoothstep(0.56 - uGrainDensity * 0.16, 0.78, nebula);

        // Bertin Value controls radiance and clarity of the translucent vessel
        float radiance = mix(0.45, 1.35, clamp(uMasteryValue, 0.0, 1.0));
        vec3 abyssCore = mix(vec3(0.02, 0.04, 0.09), uBaseColor * 0.42, 0.34 + nebula * 0.42);
        vec3 goldIridescent = mix(uRimColor, vec3(1.0, 0.85, 0.45), 0.45 + 0.25 * sin(uTime * 0.7 + vLocalPos.x * 2.0));

        vec3 col = abyssCore * radiance * (0.78 + 0.36 * keyDiffuse);
        col += uBaseColor * (veins * (0.45 + 0.55 * uGrainDensity) + contraRim * 0.16) * radiance;
        col += goldIridescent * (fresnel * 0.88 + crispContour * 0.65) * (0.85 + 0.75 * uMasteryValue);

        float alpha = clamp((0.12 + 0.22 * nebula + 0.52 * fresnel + 0.22 * crispContour) * uFocusFade, 0.04, 0.88);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createDorsalFilamentsMaterial(bertin = {}) {
  const rimHex = bertin?.color?.rim_hex || "#f5c85c";
  const mastery = Number.isFinite(bertin?.value?.mastery_score) ? bertin.value.mastery_score : 0.6;

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uRimColor: { value: new THREE.Color(rimHex) },
      uMasteryValue: { value: mastery },
      uFocusFade: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uRimColor;
      uniform float uMasteryValue;
      uniform float uFocusFade;
      varying vec2 vUv;

      void main() {
        float pulse = 0.72 + 0.28 * sin(uTime * 2.1 - vUv.y * 5.0);
        float tipFade = smoothstep(1.0, 0.15, vUv.y);
        vec3 col = mix(uRimColor, vec3(1.0, 0.88, 0.52), 0.55) * (0.8 + 0.7 * uMasteryValue) * pulse;
        float alpha = tipFade * (0.42 + 0.45 * uMasteryValue) * mix(0.35, 1.0, uFocusFade);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createCoreStarMaterial(hexColor = "#f5c85c", opts = {}) {
  const intensity = Number.isFinite(opts.intensity) ? opts.intensity : 1.45;
  const spikeStrength = Number.isFinite(opts.spikeStrength) ? opts.spikeStrength : 0.48;
  const twinkleSpeed = Number.isFinite(opts.twinkleSpeed) ? opts.twinkleSpeed : 2.4;
  const twinklePhase = Number.isFinite(opts.twinklePhase) ? opts.twinklePhase : 0.0;

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uColor: { value: new THREE.Color(hexColor) },
      uIntensity: { value: intensity },
      uSpikeStrength: { value: spikeStrength },
      uTwinkleSpeed: { value: twinkleSpeed },
      uTwinklePhase: { value: twinklePhase },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      void main() {
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uSpikeStrength;
      uniform float uTwinkleSpeed;
      uniform float uTwinklePhase;
      varying vec3 vNormalView;
      ${SAFE_MATH_GLSL}

      void main() {
        float d = length(vNormalView.xy);
        if (d >= 0.995 || vNormalView.z <= 0.0) discard;

        float core = smoothstep(1.0, 0.0, d);
        float pinpoint = eldenSafePow(core, 9.0);
        float innerGlow = eldenSafePow(core, 3.2);
        float outerHalo = eldenSafePow(core, 1.9) * 0.34;

        vec2 p = abs(vNormalView.xy);
        float edgeFade = smoothstep(0.98, 0.22, d);
        float spikeH = exp(-p.y * 22.0) * exp(-p.x * 3.4);
        float spikeV = exp(-p.x * 22.0) * exp(-p.y * 3.4);
        float spikes = (spikeH + spikeV) * edgeFade * uSpikeStrength;

        float pulse = 0.90 + 0.10 * sin(uTime * uTwinkleSpeed + uTwinklePhase);
        float lum = (pinpoint * 1.35 + innerGlow * 0.65 + outerHalo + spikes) * pulse;
        vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), clamp(pinpoint * 0.92 + spikes * 0.55 + innerGlow * 0.35, 0.0, 1.0));
        float alpha = clamp(lum * uIntensity, 0.0, 1.0) * smoothstep(0.98, 0.72, d);
        gl_FragColor = vec4(col * uIntensity, alpha);
      }
    `,
  });
}

export function createTriplanarPlanetMaterial(albedoTex = null, normalTex = null) {
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.84,
    metalness: 0.04,
    vertexColors: !albedoTex,
  });

  if (!albedoTex) return mat;

  albedoTex.wrapS = THREE.RepeatWrapping;
  albedoTex.wrapT = THREE.RepeatWrapping;
  if (normalTex) {
    normalTex.wrapS = THREE.RepeatWrapping;
    normalTex.wrapT = THREE.RepeatWrapping;
  }

  const sporeUniforms = {
    uSporeAlbedo: { value: albedoTex },
    uSporeNormal: { value: normalTex },
    uSporeHasNormal: { value: normalTex ? 1.0 : 0.0 },
    uSporeScale: { value: 0.055 },
  };
  mat.userData.sporeUniforms = sporeUniforms;
  mat.customProgramCacheKey = () => "spore-triplanar-planet-v6";

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sporeUniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        attribute float aLush;
        attribute float aHeight;
        attribute float aBeach;
        attribute float aVolcano;
        varying vec3 vSporeLocalPos;
        varying vec3 vSporeLocalNormal;
        varying float vSporeLush;
        varying float vSporeHeight;
        varying float vSporeBeach;
        varying float vSporeVolcano;
        `
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `
        #include <begin_vertex>
        vSporeLocalPos = position;
        vSporeLocalNormal = normal;
        vSporeLush = aLush;
        vSporeHeight = aHeight;
        vSporeBeach = aBeach;
        vSporeVolcano = aVolcano;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform sampler2D uSporeAlbedo;
        uniform sampler2D uSporeNormal;
        uniform float uSporeHasNormal;
        uniform float uSporeScale;
        varying vec3 vSporeLocalPos;
        varying vec3 vSporeLocalNormal;
        varying float vSporeLush;
        varying float vSporeHeight;
        varying float vSporeBeach;
        varying float vSporeVolcano;
        ${SAFE_MATH_GLSL}
        `
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        #include <map_fragment>
        vec3 sporeBlend = eldenSafePow3(abs(eldenSafeNormalize(vSporeLocalNormal)), vec3(4.0));
        sporeBlend /= max(0.0001, sporeBlend.x + sporeBlend.y + sporeBlend.z);
        vec2 sporeUvX = vSporeLocalPos.zy * uSporeScale;
        vec2 sporeUvY = vSporeLocalPos.xz * uSporeScale;
        vec2 sporeUvZ = vSporeLocalPos.xy * uSporeScale;
        vec3 sporeColX = texture2D(uSporeAlbedo, sporeUvX).rgb;
        vec3 sporeColY = texture2D(uSporeAlbedo, sporeUvY).rgb;
        vec3 sporeColZ = texture2D(uSporeAlbedo, sporeUvZ).rgb;
        vec3 sporeTriAlbedoBase = sporeColX * sporeBlend.x + sporeColY * sporeBlend.y + sporeColZ * sporeBlend.z;

        // Secondary fine-grain triplanar detail layer for close-up terrain richness
        float sporeDetailScale = uSporeScale * 2.7;
        vec3 sporeDetX = texture2D(uSporeAlbedo, vSporeLocalPos.zy * sporeDetailScale).rgb;
        vec3 sporeDetY = texture2D(uSporeAlbedo, vSporeLocalPos.xz * sporeDetailScale).rgb;
        vec3 sporeDetZ = texture2D(uSporeAlbedo, vSporeLocalPos.xy * sporeDetailScale).rgb;
        vec3 sporeDetAlbedo = sporeDetX * sporeBlend.x + sporeDetY * sporeBlend.y + sporeDetZ * sporeBlend.z;
        float sporeDetLuma = dot(sporeDetAlbedo, vec3(0.299, 0.587, 0.114));
        vec3 sporeTriAlbedo = sporeTriAlbedoBase * (0.86 + 0.28 * sporeDetLuma);

        // Blend realistic verdant mossy/meadow zones (~50%) while keeping rocky amber zones crisp
        float sporeLuma = dot(sporeTriAlbedo, vec3(0.299, 0.587, 0.114));
        float sporeTone = smoothstep(0.08, 0.65, sporeLuma);
        vec3 sporeLushDeep = vec3(0.06, 0.18, 0.04);
        vec3 sporeLushMid = vec3(0.16, 0.38, 0.09);
        vec3 sporeLushSun = vec3(0.32, 0.52, 0.14);
        vec3 sporeLushCol = mix(
          mix(sporeLushDeep, sporeLushMid, smoothstep(0.0, 0.55, sporeTone)),
          sporeLushSun,
          smoothstep(0.50, 1.0, sporeTone)
        );
        vec3 sporeInlandCol = mix(sporeTriAlbedo, sporeLushCol, smoothstep(0.18, 0.82, vSporeLush));
        vec3 eldenVolcanoAsh = mix(vec3(0.16, 0.115, 0.088), vec3(0.27, 0.195, 0.145), sporeTone);
        sporeInlandCol = mix(sporeInlandCol, eldenVolcanoAsh, smoothstep(0.02, 0.58, vSporeVolcano) * 0.78);
        vec3 eldenVolcanoBasalt = mix(vec3(0.055, 0.046, 0.042), vec3(0.125, 0.102, 0.090), sporeTone);
        sporeInlandCol = mix(sporeInlandCol, eldenVolcanoBasalt, smoothstep(0.46, 0.92, vSporeVolcano) * 0.90);

        // Coastal beach shading: dry sunlit sand, wet tidal sand, and submerged sandy shoal
        float sporeSandGrain = 0.88 + 0.22 * sporeTone;
        vec3 sporeDrySand = mix(vec3(0.78, 0.63, 0.36), vec3(0.90, 0.76, 0.48), sporeTone) * sporeSandGrain;
        vec3 sporeWetSand = vec3(0.46, 0.35, 0.20) * sporeSandGrain;
        vec3 sporeShoalSand = vec3(0.58, 0.47, 0.29) * sporeSandGrain;
        float sporeWetMask = smoothstep(-0.04, 0.005, vSporeHeight)
          * (1.0 - smoothstep(0.012, 0.042, vSporeHeight))
          * smoothstep(0.10, 0.45, vSporeBeach);
        float sporeSubmergedMask = 1.0 - smoothstep(-0.04, 0.005, vSporeHeight);
        vec3 sporeBeachCol = mix(sporeDrySand, sporeWetSand, sporeWetMask);
        sporeBeachCol = mix(sporeBeachCol, sporeShoalSand, sporeSubmergedMask * 0.85);
        vec3 sporeFinalAlbedo = mix(sporeInlandCol, sporeBeachCol, smoothstep(0.08, 0.62, vSporeBeach));

        diffuseColor.rgb *= sporeFinalAlbedo;
        `
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        #include <roughnessmap_fragment>
        float sporeWetRoughMask = smoothstep(-0.04, 0.005, vSporeHeight)
          * (1.0 - smoothstep(0.012, 0.042, vSporeHeight))
          * smoothstep(0.10, 0.45, vSporeBeach);
        roughnessFactor = mix(roughnessFactor, 0.30, sporeWetRoughMask * 0.85);
        roughnessFactor = mix(roughnessFactor, 0.94, smoothstep(0.25, 0.85, vSporeVolcano) * 0.65);
        `
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        #include <normal_fragment_maps>
        if (uSporeHasNormal > 0.5) {
          vec3 sporeNBlend = eldenSafePow3(abs(eldenSafeNormalize(vSporeLocalNormal)), vec3(4.0));
          sporeNBlend /= max(0.0001, sporeNBlend.x + sporeNBlend.y + sporeNBlend.z);
          vec3 sporeNX = texture2D(uSporeNormal, vSporeLocalPos.zy * uSporeScale).xyz * 2.0 - 1.0;
          vec3 sporeNY = texture2D(uSporeNormal, vSporeLocalPos.xz * uSporeScale).xyz * 2.0 - 1.0;
          vec3 sporeNZ = texture2D(uSporeNormal, vSporeLocalPos.xy * uSporeScale).xyz * 2.0 - 1.0;
          vec3 sporeWorldBump = vec3(
            sporeNY.x * sporeNBlend.y + sporeNZ.x * sporeNBlend.z,
            sporeNX.y * sporeNBlend.x + sporeNZ.y * sporeNBlend.z,
            sporeNX.x * sporeNBlend.x + sporeNY.y * sporeNBlend.y
          );
          float sporeFineNScale = uSporeScale * 2.7;
          vec3 sporeFNX = texture2D(uSporeNormal, vSporeLocalPos.zy * sporeFineNScale).xyz * 2.0 - 1.0;
          vec3 sporeFNY = texture2D(uSporeNormal, vSporeLocalPos.xz * sporeFineNScale).xyz * 2.0 - 1.0;
          vec3 sporeFNZ = texture2D(uSporeNormal, vSporeLocalPos.xy * sporeFineNScale).xyz * 2.0 - 1.0;
          vec3 sporeFineBump = vec3(
            sporeFNY.x * sporeNBlend.y + sporeFNZ.x * sporeNBlend.z,
            sporeFNX.y * sporeNBlend.x + sporeFNZ.y * sporeNBlend.z,
            sporeFNX.x * sporeNBlend.x + sporeFNY.y * sporeNBlend.y
          );
          vec3 sporeCombinedBump = sporeWorldBump + sporeFineBump * 0.55;
          vec3 sporeViewRaw = (viewMatrix * vec4(sporeCombinedBump, 0.0)).xyz;
          float sporeViewLen = length(sporeViewRaw);
          if (sporeViewLen > 1e-4) {
            normal = eldenSafeNormalize(normal + (sporeViewRaw / sporeViewLen) * 0.44);
          }
        }
        `
      );
  };

  return mat;
}

export function createOceanMaterial() {
  const swimmerPos = Array.from({ length: 8 }, () => new THREE.Vector4(0, 1, 0, 0));
  const swimmerFwd = Array.from({ length: 8 }, () => new THREE.Vector4(1, 0, 0, 1));
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.62, 0.52, 0.58).normalize() },
      uSwimmerPos: { value: swimmerPos },
      uSwimmerFwd: { value: swimmerFwd },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec4 uSwimmerPos[8];
      uniform vec4 uSwimmerFwd[8];
      attribute float aDepth;
      attribute float aShoreH;
      attribute float aSurfMask;
      attribute float aSurfPhase;
      varying float vDepth;
      varying float vShoreH;
      varying float vSurfMask;
      varying float vSurfPhase;
      varying float vWaveHeight;
      varying float vWakeHeight;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;
      ${SAFE_MATH_GLSL}
      void main() {
        vDepth = aDepth;
        vShoreH = aShoreH;
        vSurfMask = aSurfMask;
        vSurfPhase = aSurfPhase;
        vec3 dir = eldenSafeNormalize(position);
        vec3 wDir = normalize(
          dir +
            0.09 *
              vec3(
                sin(dir.y * 5.2 + dir.z * 4.7 + uTime * 0.14),
                sin(dir.z * 5.4 - dir.x * 4.5 - uTime * 0.12),
                cos(dir.x * 4.9 + dir.y * 5.1 + uTime * 0.15)
              )
        );
        float w1 = sin(dot(wDir, vec3(0.76, 0.38, 0.52)) * 18.0 + uTime * 0.36) * 0.048;
        float w2 = sin(dot(wDir, vec3(-0.48, 0.72, 0.50)) * 31.0 - uTime * 0.48) * 0.032;
        float w3 = sin(dot(wDir, vec3(0.32, -0.64, 0.70)) * 48.0 + uTime * 0.64) * 0.020;
        float w4 = sin(dot(wDir, vec3(-0.82, -0.24, 0.52)) * 68.0 - uTime * 0.82) * 0.012;
        float coastDamp = smoothstep(0.0, 0.10, aDepth);

        float wakeH = 0.0;
        for (int i = 0; i < 8; i++) {
          float strength = uSwimmerPos[i].w;
          if (strength <= 0.01) continue;
          vec3 sDir = eldenSafeNormalize(uSwimmerPos[i].xyz);
          float cosA = dot(dir, sDir);
          if (cosA < 0.95) continue;

          vec3 sFwd = uSwimmerFwd[i].xyz;
          sFwd = eldenSafeNormalize(sFwd - sDir * dot(sFwd, sDir));
          vec3 sRight = eldenSafeNormalize(cross(sDir, sFwd));
          vec3 rel = (dir - sDir * cosA) * 28.0;
          float along = dot(rel, sFwd);
          float across = dot(rel, sRight);
          float sz = max(0.65, uSwimmerFwd[i].w);

          // 1. Outward waterline ripples hugging the elongated dinosaur hull
          float halfL = 1.65 * sz;
          float u = clamp(along / max(0.5, halfL), -1.0, 1.0);
          float taper = sqrt(max(0.0, 1.0 - u * u));
          float bulgeDx = (u - 0.12) * 2.4;
          float torsoBulge = 0.85 + 0.30 * exp(-(bulgeDx * bulgeDx));
          float hullW = 0.28 * sz * taper * torsoBulge;
          float dLong = max(0.0, abs(along) - halfL);
          float dLat = max(0.0, abs(across) - hullW);
          float hullDist = length(vec2(dLong, dLat));
          float hullEnv = smoothstep(0.0, 0.10, hullDist) * exp(-hullDist * 2.15);
          float bodyRipple = hullEnv * sin(hullDist * 10.5 - uTime * 3.0);

          // 2. Narrow trailing V-wake behind the rear torso
          float behind = -along - halfL * 0.40;
          float wakeWidth = 0.18 * sz + max(0.0, behind) * 0.11;
          float armDist = abs(abs(across) - wakeWidth);
          float armRidge = exp(-armDist * armDist * 24.0);
          float behindFade = smoothstep(-0.15 * sz, 0.35 * sz, behind) * exp(-max(0.0, behind) * 0.55);

          // 3. Fine tail-fin ripples along the narrow wake core
          float coreMask = exp(-(across * across) / (0.10 * sz * sz));
          float tailRipple = sin(behind * 7.2 - uTime * 3.4) * 0.30 * coreMask * behindFade;

          wakeH += (bodyRipple * 0.036 + (armRidge * behindFade + tailRipple) * 0.028) * strength;
        }

        float dampedWake = wakeH * coastDamp;
        float surfH = 0.0;
        if (aSurfMask > 0.005) {
          float dShoreV = -aShoreH;
          float surfBandV = smoothstep(-0.015, 0.010, dShoreV) * (1.0 - smoothstep(0.055, 0.115, dShoreV));
          float surfPhaseV = dShoreV * 44.0 + uTime * 1.45 + aSurfPhase;
          float surfRollerV = eldenSafePow(0.5 + 0.5 * sin(surfPhaseV), 2.4);
          float runupV = smoothstep(0.025, -0.008, dShoreV) * smoothstep(-0.025, -0.002, dShoreV) * (0.5 + 0.5 * sin(surfPhaseV - 0.6));
          surfH = aSurfMask * (surfBandV * surfRollerV * 0.048 + runupV * 0.022);
        }
        float waveH = (w1 + w2 + w3 + w4) * coastDamp + dampedWake + surfH;
        vWaveHeight = waveH;
        vWakeHeight = dampedWake;
        vec3 displaced = position + normal * waveH;
        vLocalPos = displaced;
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec4 uSwimmerPos[8];
      uniform vec4 uSwimmerFwd[8];
      varying float vDepth;
      varying float vShoreH;
      varying float vSurfMask;
      varying float vSurfPhase;
      varying float vWaveHeight;
      varying float vWakeHeight;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;

      ${NOISE_GLSL}
      ${SAFE_MATH_GLSL}

      float oceanWaveField(vec3 p, float t) {
        float wBroad = fbm3D(p * 0.24 + vec3(t * 0.018, -t * 0.012, t * 0.016));
        vec3 pWarp = p + vec3(wBroad - 0.5) * 1.4;
        float wMed = fbm3D(pWarp * 0.58 + vec3(-t * 0.026, t * 0.020, -t * 0.022));
        float wFine = fbm3D(pWarp * 1.30 + vec3(t * 0.038, t * 0.030, -t * 0.034));
        return wBroad * 0.48 + wMed * 0.34 + wFine * 0.18;
      }

      void main() {
        vec3 nWorld = eldenSafeNormalize(vNormalWorld);
        vec3 dir = eldenSafeNormalize(vLocalPos);
        vec3 viewDir = eldenSafeNormalize(cameraPosition - vWorldPos);
        vec3 sunDir = eldenSafeNormalize(uSunDir);

        float eps = 0.18;
        float ripples = oceanWaveField(vLocalPos, uTime);
        float rx = oceanWaveField(vLocalPos + vec3(eps, 0.0, 0.0), uTime) - ripples;
        float ry = oceanWaveField(vLocalPos + vec3(0.0, eps, 0.0), uTime) - ripples;
        float rz = oceanWaveField(vLocalPos + vec3(0.0, 0.0, eps), uTime) - ripples;
        vec3 grad = vec3(rx, ry, rz) / eps;
        grad -= nWorld * dot(grad, nWorld);

        float wakeFoam = 0.0;
        vec3 wakeNormalOffset = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          float strength = uSwimmerPos[i].w;
          if (strength <= 0.01) continue;
          vec3 sDir = eldenSafeNormalize(uSwimmerPos[i].xyz);
          float cosA = dot(dir, sDir);
          if (cosA < 0.95) continue;

          vec3 sFwd = uSwimmerFwd[i].xyz;
          sFwd = eldenSafeNormalize(sFwd - sDir * dot(sFwd, sDir));
          vec3 sRight = eldenSafeNormalize(cross(sDir, sFwd));
          vec3 rel = (dir - sDir * cosA) * 28.0;
          float along = dot(rel, sFwd);
          float across = dot(rel, sRight);
          float sz = max(0.65, uSwimmerFwd[i].w);

          float halfL = 1.65 * sz;
          float u = clamp(along / max(0.5, halfL), -1.0, 1.0);
          float taper = sqrt(max(0.0, 1.0 - u * u));
          float bulgeDx = (u - 0.12) * 2.4;
          float torsoBulge = 0.85 + 0.30 * exp(-(bulgeDx * bulgeDx));
          float hullW = 0.28 * sz * taper * torsoBulge;
          float dLong = max(0.0, abs(along) - halfL);
          float dLat = max(0.0, abs(across) - hullW);
          float hullDist = length(vec2(dLong, dLat));
          float hullEnv = smoothstep(0.0, 0.10, hullDist) * exp(-hullDist * 2.15);
          float bodyRing = hullEnv * (0.5 + 0.5 * sin(hullDist * 11.5 - uTime * 3.0));
          float bodySlope = hullEnv * cos(hullDist * 11.5 - uTime * 3.0) * 0.18 * strength;

          float behind = -along - halfL * 0.40;
          float wakeWidth = 0.18 * sz + max(0.0, behind) * 0.11;
          float armDist = abs(abs(across) - wakeWidth);
          float armMask = exp(-armDist * armDist * 30.0);
          float behindFade = smoothstep(-0.15 * sz, 0.35 * sz, behind) * exp(-max(0.0, behind) * 0.55);

          float coreMask = exp(-(across * across) / (0.10 * sz * sz));
          float tailChurn = (0.5 + 0.5 * sin(behind * 7.2 - uTime * 3.4)) * coreMask * behindFade;

          float localFoam = (bodyRing * 0.58 + armMask * behindFade * 0.65 + tailChurn * 0.42) * strength;
          wakeFoam += localFoam * smoothstep(0.32, 0.72, ripples + 0.20);

          float sideSign = across >= 0.0 ? 1.0 : -1.0;
          float armSlope = (across - sideSign * wakeWidth) * armMask * behindFade * strength;
          vec2 outDir2 = hullDist > 1e-4 ? vec2(sign(along) * dLong, sign(across) * dLat) / hullDist : vec2(0.0, sideSign);
          wakeNormalOffset += sRight * (armSlope * 0.15 + outDir2.y * bodySlope) + sFwd * (outDir2.x * bodySlope - tailChurn * 0.12 * strength);
        }

        vec3 waveNormal = eldenSafeNormalize(nWorld - grad * 0.18 - wakeNormalOffset);

        float fresnel = eldenSafePow(1.0 - clamp(dot(waveNormal, viewDir), 0.0, 1.0), 2.6);
        float sunLight = smoothstep(-0.35, 0.75, dot(waveNormal, sunDir));
        vec3 halfVec = eldenSafeNormalize(sunDir + viewDir);
        float spec = eldenSafePow(max(0.0, dot(waveNormal, halfVec)), 40.0) * 0.28 * sunLight;

        float shallowMask = 1.0 - smoothstep(0.02, 0.22, vDepth);
        vec3 abyssWater = vec3(0.004, 0.018, 0.072);
        vec3 sunlitDeep = vec3(0.012, 0.052, 0.165);
        vec3 shallowCoast = vec3(0.028, 0.105, 0.265);
        vec3 skyRim = vec3(0.05, 0.16, 0.36);

        float crestTint =
          smoothstep(0.04, 0.13, vWaveHeight) * smoothstep(0.38, 0.78, ripples) * 0.045 +
          smoothstep(0.56, 0.86, ripples) * 0.055 +
          clamp(vWakeHeight * 0.35, 0.0, 0.05);
        vec3 baseBlue = mix(mix(abyssWater, sunlitDeep, 0.30 + 0.70 * sunLight), shallowCoast, shallowMask * 0.75);
        vec3 col = mix(baseBlue, skyRim, fresnel * 0.45 + crestTint);
        col *= (0.58 + 0.50 * sunLight);
        col += vec3(0.68, 0.82, 1.0) * spec;

        float shoreFoam = smoothstep(0.032, 0.004, vDepth) * smoothstep(0.45, 0.78, ripples) * 0.14;
        col = mix(col, vec3(0.84, 0.93, 0.98), shoreFoam);

        float breakFoam = 0.0;
        if (vSurfMask > 0.005 && vShoreH > -0.12 && vShoreH < 0.04) {
          float dShore = -vShoreH + (ripples - 0.5) * 0.014;
          float wPhase = dShore * 46.0 + uTime * 1.45 + vSurfPhase;
          float primaryEnv = smoothstep(-0.004, 0.014, dShore) * (1.0 - smoothstep(0.042, 0.090, dShore));
          float primaryCrest = eldenSafePow(max(0.0, sin(wPhase)), 5.0) * primaryEnv;
          float innerEnv = smoothstep(-0.006, 0.008, dShore) * (1.0 - smoothstep(0.024, 0.058, dShore));
          float innerCrest = eldenSafePow(max(0.0, sin(wPhase + 2.35)), 6.0) * innerEnv * 0.72;
          float swashZone = smoothstep(-0.016, 0.002, dShore) * (1.0 - smoothstep(0.010, 0.028, dShore));
          float swashPulse = smoothstep(0.20, 0.92, 0.5 + 0.5 * sin(wPhase - 0.75));
          float lacyNoise = smoothstep(0.32, 0.76, ripples);
          float swashFoam = swashZone * swashPulse * lacyNoise * 0.65;
          breakFoam = vSurfMask * clamp(primaryCrest * 0.95 + innerCrest + swashFoam, 0.0, 1.0);
        }
        vec3 surfFoamCol = vec3(0.88, 0.95, 0.99) * (0.42 + 0.58 * sunLight);
        col = mix(col, surfFoamCol, breakFoam * 0.88);

        float wakeFoamAmt = clamp(wakeFoam * 0.22, 0.0, 0.24);
        col = mix(col, vec3(0.16, 0.36, 0.56), wakeFoamAmt);

        // Visible seabed crust ONLY near coastlines; deep open ocean is dark and opaque
        float depthAlpha = mix(0.95, 0.28, shallowMask);
        float alpha = clamp(depthAlpha + fresnel * 0.08 + ripples * 0.02 + shoreFoam * 0.18 + breakFoam * 0.42 + wakeFoamAmt * 0.04, 0.24, 0.98);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createOpenOceanWaveMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.62, 0.52, 0.58).normalize() },
    },
    vertexShader: /* glsl */ `
      attribute float aWaveAlpha;
      attribute float aWaveThin;
      varying vec2 vUv;
      varying float vWaveAlpha;
      varying float vWaveThin;
      varying vec3 vWorldNormal;
      void main() {
        vUv = uv;
        vWaveAlpha = aWaveAlpha;
        vWaveThin = aWaveThin;

        vec3 localPos = position;
        float crestDy = (uv.y - 0.52) / 0.25;
        float crestLift = sin(clamp(uv.x, 0.0, 1.0) * 3.14159265) * exp(-(crestDy * crestDy)) * 0.035 * aWaveAlpha;
        localPos.y += crestLift - 0.014 * dot(localPos.xz, localPos.xz);

        vec4 instPos = instanceMatrix * vec4(localPos, 1.0);
        vec4 worldPos = modelMatrix * instPos;
        vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      varying vec2 vUv;
      varying float vWaveAlpha;
      varying float vWaveThin;
      varying vec3 vWorldNormal;
      ${SAFE_MATH_GLSL}
      void main() {
        if (vWaveAlpha <= 0.005) discard;
        float uvxBias = vUv.x * 2.0 - 1.0;
        float centerY = 0.50 + (1.0 - uvxBias * uvxBias) * 0.12 + sin(vUv.x * 6.283 + uTime * 1.1) * 0.04;
        float halfH = mix(0.05, 0.20, clamp(vWaveThin, 0.0, 1.0));
        float coreDy = (vUv.y - centerY) / halfH;
        float core = exp(-(coreDy * coreDy));
        float lenTaper = eldenSafePow(max(0.0, sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265)), 1.35);
        float shimmer = 0.82 + 0.18 * sin(vUv.x * 10.0 - uTime * 1.8);
        float shape = core * lenTaper * shimmer;
        if (shape <= 0.01) discard;

        vec3 nW = eldenSafeNormalize(vWorldNormal);
        float sunLight = smoothstep(-0.35, 0.75, dot(nW, eldenSafeNormalize(uSunDir)));
        vec3 col = mix(vec3(0.10, 0.28, 0.48), vec3(0.44, 0.70, 0.88), core) * (0.38 + 0.62 * sunLight);
        float alpha = clamp(shape * vWaveAlpha * 0.58, 0.0, 0.66);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createCraterLakeMaterial() {
  const microbePos = Array.from({ length: 12 }, () => new THREE.Vector4(0, 1, 0, 0));
  const microbeFwd = Array.from({ length: 12 }, () => new THREE.Vector4(1, 0, 0, 0.28));
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.62, 0.52, 0.58).normalize() },
      uMicrobePos: { value: microbePos },
      uMicrobeFwd: { value: microbeFwd },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec4 uMicrobePos[12];
      uniform vec4 uMicrobeFwd[12];
      attribute float aLakeDepth;
      varying float vLakeDepth;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;
      ${SAFE_MATH_GLSL}
      void main() {
        vLakeDepth = aLakeDepth;
        vec3 dir = eldenSafeNormalize(position);
        float edgeDamp = smoothstep(0.0, 0.14, aLakeDepth);
        float ripple =
          (sin(dot(dir, vec3(0.6, 0.5, 0.6)) * 55.0 + uTime * 1.4) * 0.008 +
            cos(dot(dir, vec3(-0.7, 0.4, 0.5)) * 78.0 - uTime * 1.8) * 0.005 +
            sin(dot(dir, vec3(0.25, -0.82, 0.51)) * 96.0 + uTime * 2.4) * 0.005) *
          edgeDamp;

        float shoreBob =
          sin(dot(dir, vec3(0.58, -0.52, 0.63)) * 34.0 + uTime * 1.25) *
          0.004 *
          smoothstep(0.02, 0.10, aLakeDepth) *
          (1.0 - smoothstep(0.14, 0.34, aLakeDepth));

        float wakeH = 0.0;
        for (int i = 0; i < 12; i++) {
          float strength = uMicrobePos[i].w;
          if (strength <= 0.01) continue;
          vec3 sDir = eldenSafeNormalize(uMicrobePos[i].xyz);
          float cosA = dot(dir, sDir);
          if (cosA < 0.996) continue;

          vec3 sFwd = uMicrobeFwd[i].xyz;
          sFwd = eldenSafeNormalize(sFwd - sDir * dot(sFwd, sDir));
          vec3 sRight = eldenSafeNormalize(cross(sDir, sFwd));
          vec3 rel = (dir - sDir * cosA) * 29.23;
          float along = dot(rel, sFwd);
          float across = dot(rel, sRight);
          float sz = max(0.18, uMicrobeFwd[i].w);

          float halfL = 0.55 * sz;
          float u = clamp(along / max(0.10, halfL), -1.0, 1.0);
          float taper = sqrt(max(0.0, 1.0 - u * u));
          float bulgeDx = (u - 0.12) * 2.4;
          float torsoBulge = 0.85 + 0.30 * exp(-(bulgeDx * bulgeDx));
          float hullW = 0.14 * sz * taper * torsoBulge;
          float dLong = max(0.0, abs(along) - halfL);
          float dLat = max(0.0, abs(across) - hullW);
          float hullDist = length(vec2(dLong, dLat));
          float hullEnv = smoothstep(0.0, 0.02, hullDist) * exp(-hullDist * 14.0);
          float bodyRipple = hullEnv * sin(hullDist * 42.0 - uTime * 3.8);

          wakeH += bodyRipple * 0.006 * strength * edgeDamp;
        }

        vec3 displaced = position + normal * (ripple + shoreBob + wakeH);
        vLocalPos = displaced;
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec4 uMicrobePos[12];
      uniform vec4 uMicrobeFwd[12];
      varying float vLakeDepth;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;

      ${NOISE_GLSL}
      ${SAFE_MATH_GLSL}

      float lakeWaveField(vec3 p, float t) {
        float w1 = fbm3D(p * 0.55 + vec3(t * 0.04, -t * 0.03, t * 0.035));
        float w2 = fbm3D(p * 1.35 + vec3(-t * 0.06, t * 0.045, -t * 0.05));
        return w1 * 0.62 + w2 * 0.38;
      }

      void main() {
        if (vLakeDepth <= 0.002) discard;
        vec3 nWorld = eldenSafeNormalize(vNormalWorld);
        vec3 dir = eldenSafeNormalize(vLocalPos);
        vec3 viewDir = eldenSafeNormalize(cameraPosition - vWorldPos);
        vec3 sunDir = eldenSafeNormalize(uSunDir);

        float eps = 0.14;
        float ripples = lakeWaveField(vLocalPos, uTime);
        float rx = lakeWaveField(vLocalPos + vec3(eps, 0.0, 0.0), uTime) - ripples;
        float ry = lakeWaveField(vLocalPos + vec3(0.0, eps, 0.0), uTime) - ripples;
        float rz = lakeWaveField(vLocalPos + vec3(0.0, 0.0, eps), uTime) - ripples;
        vec3 grad = vec3(rx, ry, rz) / eps;
        grad -= nWorld * dot(grad, nWorld);

        float wakeTint = 0.0;
        vec3 wakeNormalOffset = vec3(0.0);
        for (int i = 0; i < 12; i++) {
          float strength = uMicrobePos[i].w;
          if (strength <= 0.01) continue;
          vec3 sDir = eldenSafeNormalize(uMicrobePos[i].xyz);
          float cosA = dot(dir, sDir);
          if (cosA < 0.996) continue;

          vec3 sFwd = uMicrobeFwd[i].xyz;
          sFwd = eldenSafeNormalize(sFwd - sDir * dot(sFwd, sDir));
          vec3 sRight = eldenSafeNormalize(cross(sDir, sFwd));
          vec3 rel = (dir - sDir * cosA) * 29.23;
          float along = dot(rel, sFwd);
          float across = dot(rel, sRight);
          float sz = max(0.18, uMicrobeFwd[i].w);

          float halfL = 0.55 * sz;
          float u = clamp(along / max(0.10, halfL), -1.0, 1.0);
          float taper = sqrt(max(0.0, 1.0 - u * u));
          float bulgeDx = (u - 0.12) * 2.4;
          float torsoBulge = 0.85 + 0.30 * exp(-(bulgeDx * bulgeDx));
          float hullW = 0.14 * sz * taper * torsoBulge;
          float dLong = max(0.0, abs(along) - halfL);
          float dLat = max(0.0, abs(across) - hullW);
          float hullDist = length(vec2(dLong, dLat));
          float hullEnv = smoothstep(0.0, 0.02, hullDist) * exp(-hullDist * 14.0);
          float bodyRing = hullEnv * (0.5 + 0.5 * sin(hullDist * 42.0 - uTime * 3.8));
          float bodySlope = hullEnv * cos(hullDist * 42.0 - uTime * 3.8) * 0.10 * strength;

          wakeTint += bodyRing * strength * smoothstep(0.28, 0.72, ripples + 0.24);

          float sideSign = across >= 0.0 ? 1.0 : -1.0;
          vec2 outDir2 = hullDist > 1e-4 ? vec2(sign(along) * dLong, sign(across) * dLat) / hullDist : vec2(0.0, sideSign);
          wakeNormalOffset += sRight * (outDir2.y * bodySlope) + sFwd * (outDir2.x * bodySlope);
        }

        vec3 waveNormal = eldenSafeNormalize(nWorld - grad * 0.28 - wakeNormalOffset);

        float fresnel = eldenSafePow(1.0 - clamp(dot(waveNormal, viewDir), 0.0, 1.0), 2.5);
        float sunLight = smoothstep(-0.35, 0.75, dot(waveNormal, sunDir));
        vec3 halfVec = eldenSafeNormalize(sunDir + viewDir);
        float spec = eldenSafePow(max(0.0, dot(waveNormal, halfVec)), 36.0) * 0.26 * sunLight;

        float shallow = 1.0 - smoothstep(0.05, 0.60, vLakeDepth);
        vec3 deepGreen = vec3(0.015, 0.095, 0.068);
        vec3 midJade = vec3(0.045, 0.19, 0.12);
        vec3 shallowAlgae = vec3(0.10, 0.25, 0.145);
        vec3 skySheen = vec3(0.045, 0.17, 0.18);

        float colorSwirl = fbm3D(vLocalPos * 0.42 + vec3(-uTime * 0.018, uTime * 0.015, -uTime * 0.02));
        vec3 baseGreen = mix(mix(deepGreen, midJade, 0.35 + 0.65 * sunLight), shallowAlgae, shallow * 0.72);
        baseGreen = mix(baseGreen, vec3(0.06, 0.09, 0.24), (1.0 - shallow) * smoothstep(0.38, 0.78, colorSwirl) * 0.42);
        vec3 col = mix(baseGreen, skySheen, fresnel * 0.34 + smoothstep(0.45, 0.80, ripples) * 0.16);
        col *= (0.58 + 0.36 * sunLight);
        col += vec3(0.58, 0.90, 0.86) * spec;

        float edgeScum = smoothstep(0.16, 0.01, vLakeDepth) * smoothstep(0.42, 0.76, ripples) * 0.28;
        col = mix(col, vec3(0.13, 0.27, 0.17), edgeScum);
        float wakeAmt = clamp(wakeTint * 0.18, 0.0, 0.16);
        col = mix(col, vec3(0.20, 0.62, 0.58), wakeAmt);

        float shoreWave1 = sin(dot(dir, vec3(0.62, 0.48, -0.62)) * 28.0 + uTime * 1.15);
        float shoreWave2 = cos(dot(dir, vec3(-0.54, 0.68, 0.49)) * 39.0 - uTime * 0.90);
        float shoreWave3 = sin(ripples * 10.5 - uTime * 1.35);
        float shoreLap = (shoreWave1 * 0.45 + shoreWave2 * 0.35 + shoreWave3 * 0.20) * 0.022;
        float lapDepth = vLakeDepth + shoreLap * smoothstep(0.32, 0.04, vLakeDepth);
        float edgeFade = smoothstep(0.026, 0.25, lapDepth);

        float edgeBand = smoothstep(0.03, 0.13, lapDepth) * (1.0 - smoothstep(0.13, 0.30, lapDepth));
        float shoreRipple = 0.5 + 0.5 * sin(vLakeDepth * 52.0 - uTime * 1.45 + ripples * 5.0);
        float edgeShimmer = edgeBand * smoothstep(0.55, 0.92, shoreRipple) * 0.16;
        col = mix(col, vec3(0.20, 0.54, 0.52), edgeShimmer);
        float bioFlow = fbm3D(vLocalPos * 0.85 + vec3(uTime * 0.025, -uTime * 0.02, uTime * 0.03));
        float bioVeins = smoothstep(0.36, 0.78, bioFlow * 0.65 + ripples * 0.35);
        float nightMask = 1.0 - smoothstep(-0.28, 0.24, dot(nWorld, sunDir));
        float bioActivity = mix(0.36, 1.0, nightMask);
        float biolumPulse = 0.80 + 0.20 * sin(uTime * 1.25 + vLakeDepth * 5.5 + bioFlow * 4.0);
        vec3 bioColor = mix(vec3(0.06, 0.66, 0.56), vec3(0.10, 0.62, 0.78), smoothstep(0.35, 0.72, bioFlow));
        bioColor = mix(bioColor, vec3(0.28, 0.32, 0.78), (1.0 - shallow) * smoothstep(0.58, 0.86, colorSwirl) * 0.35);
        float biolumMask = bioActivity * (0.16 + 0.34 * bioVeins + 0.26 * shallow * smoothstep(0.35, 0.75, ripples) + wakeAmt * 2.6);
        col += bioColor * biolumMask * biolumPulse * 0.48;

        float depthAlpha = mix(0.95, 0.72, shallow);
        float alpha = clamp((depthAlpha + fresnel * 0.05 + wakeAmt * 0.03) * edgeFade, 0.0, 0.985);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createAtmosphereMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.62, 0.52, 0.58).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      ${SAFE_MATH_GLSL}
      void main() {
        vec3 nWorld = eldenSafeNormalize(vNormalWorld);
        vec3 viewDir = eldenSafeNormalize(cameraPosition - vWorldPos);
        float fresnel = eldenSafePow(1.0 - clamp(dot(nWorld, viewDir), 0.0, 1.0), 2.8);
        float sunDot = dot(nWorld, eldenSafeNormalize(uSunDir));
        float sunMix = smoothstep(-0.35, 0.65, sunDot);
        vec3 dayAir = vec3(0.20, 0.45, 0.78);
        vec3 nightAir = vec3(0.05, 0.12, 0.26);
        vec3 col = mix(nightAir, dayAir, sunMix);

        float twX = (sunDot + 0.04) / 0.28;
        float twilight = exp(-twX * twX);
        vec3 twilightAir = vec3(0.95, 0.48, 0.24);
        col = mix(col, twilightAir, twilight * 0.58 * (0.35 + 0.65 * fresnel));

        float nightSide = 1.0 - smoothstep(-0.32, 0.14, sunDot);
        float absY = abs(nWorld.y);
        float polarBand = smoothstep(0.64, 0.82, absY) * (1.0 - smoothstep(0.86, 0.98, absY));
        float lon = atan(nWorld.z, nWorld.x);
        float curtain = 0.5 + 0.5 * sin(lon * 5.0 + uTime * 0.45 + sin(lon * 2.0 - uTime * 0.25) * 1.4);
        float curtain2 = 0.5 + 0.5 * sin(lon * 9.0 - uTime * 0.32 + absY * 12.0);
        float auroraMask = nightSide * polarBand * smoothstep(0.28, 0.92, curtain * 0.65 + curtain2 * 0.35) * (0.45 + 0.55 * fresnel);
        vec3 auroraCol = mix(vec3(0.14, 0.92, 0.62), vec3(0.45, 0.42, 0.98), curtain2);
        col += auroraCol * auroraMask * 0.85;

        float alpha = clamp((0.025 + 0.24 * fresnel) * (0.45 + 0.55 * sunMix + 0.28 * twilight) + auroraMask * 0.26, 0.015, 0.42);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createSporeCloudMaterial(cloudMap = null) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.62, 0.52, 0.58).normalize() },
      uCloudMap: { value: cloudMap },
      uHasMap: { value: cloudMap ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalDir;

      void main() {
        vUv = uv;
        mat4 instMat = mat4(1.0);
        #ifdef USE_INSTANCING
          instMat = instanceMatrix;
        #endif
        vec3 cloudCenter = (modelMatrix * instMat * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float sx = length(instMat[0].xyz);
        float sy = length(instMat[1].xyz);

        // Camera-facing billboard with deterministic per-puff rotation
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float seedAng = fract(sin(dot(cloudCenter, vec3(12.9898, 78.233, 37.719))) * 43758.5453) * 6.2831853 + uTime * 0.015;
        float ca = cos(seedAng);
        float sa = sin(seedAng);
        vec2 rotPos = vec2(position.x * ca - position.y * sa, position.x * sa + position.y * ca);

        vec3 wp = cloudCenter + camRight * (rotPos.x * sx) + camUp * (rotPos.y * sy);
        vWorldPos = wp;
        vNormalDir = normalize(cloudCenter);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform sampler2D uCloudMap;
      uniform float uHasMap;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalDir;

      ${NOISE_GLSL}
      ${SAFE_MATH_GLSL}

      void main() {
        float distToCam = length(cameraPosition - vWorldPos);
        float camFade = smoothstep(5.5, 13.0, distToCam);
        if (camFade < 0.02) discard;

        float puffAlpha = 0.0;
        vec3 puffShade = vec3(1.0);
        if (uHasMap > 0.5) {
          vec4 tex = texture2D(uCloudMap, vUv);
          puffAlpha = tex.a;
          puffShade = tex.rgb;
        } else {
          float r = length(vUv - vec2(0.5)) * 2.0;
          float n = fbm3D(vec3(vUv * 5.0, 1.2));
          puffAlpha = smoothstep(0.95, 0.25, r + (n - 0.5) * 0.35);
        }

        if (puffAlpha < 0.02) discard;

        float planetLight = smoothstep(-0.35, 0.65, dot(eldenSafeNormalize(vNormalDir), eldenSafeNormalize(uSunDir)));
        vec3 shadowCol = vec3(0.55, 0.68, 0.86);
        vec3 litWhite = vec3(0.99, 0.99, 0.98);
        vec3 col = mix(shadowCol, litWhite, planetLight) * puffShade;

        float alpha = puffAlpha * 0.58 * camFade;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createGalacticNebulaMaterial(galaxyMap = null) {
  return new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: false,
    side: THREE.BackSide,
    uniforms: {
      uTime: { value: 0.0 },
      uGalaxyMap: { value: galaxyMap },
      uHasMap: { value: galaxyMap ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vDir;
      void main() {
        vUv = uv;
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uGalaxyMap;
      uniform float uHasMap;
      varying vec2 vUv;
      varying vec3 vDir;

      ${NOISE_GLSL}
      ${SAFE_MATH_GLSL}

      void main() {
        if (uHasMap > 0.5) {
          vec3 texCol = texture2D(uGalaxyMap, vUv).rgb;
          float shimmer = 0.96 + 0.04 * sin(uTime * 0.4 + vDir.x * 8.0);
          gl_FragColor = vec4(texCol * shimmer, 1.0);
          return;
        }
        vec3 dir = eldenSafeNormalize(vDir);
        vec3 galNormal = normalize(vec3(-0.52, 0.78, 0.34));
        float planeDist = abs(dot(dir, galNormal));
        float band = exp(-eldenSafePow(planeDist / 0.16, 1.75));
        float wideGlow = exp(-eldenSafePow(planeDist / 0.34, 1.5)) * 0.32;

        float clouds = fbm3D(dir * 4.2 + vec3(0.0, uTime * 0.002, 1.3));
        float dustRift = smoothstep(0.32, 0.70, fbm3D(dir * 9.5 + vec3(2.1, -1.4, 0.8)));

        vec3 amberDust = vec3(0.56, 0.38, 0.21);
        vec3 roseMist = vec3(0.40, 0.25, 0.29);
        vec3 outerSlate = vec3(0.02, 0.02, 0.05);

        vec3 col = mix(outerSlate, mix(roseMist, amberDust, clouds), clamp(band * 1.4, 0.0, 1.0));
        float density = (band * (0.45 + 0.75 * clouds) * (0.45 + 0.55 * dustRift) + wideGlow * clouds);
        gl_FragColor = vec4(mix(vec3(0.01, 0.01, 0.02), col * density * 0.72, clamp(density, 0.0, 1.0)), 1.0);
      }
    `,
  });
}

export function createGalacticStarMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 aColor;
      varying vec3 vColor;
      void main() {
        vColor = aColor;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * (290.0 / max(1.0, -mvPosition.z)), 1.4, 18.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      ${SAFE_MATH_GLSL}
      void main() {
        float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
        if (d > 1.0) discard;
        float core = smoothstep(1.0, 0.0, d);
        float halo = eldenSafePow(core, 2.2);
        vec3 col = mix(vColor, vec3(1.0, 0.97, 0.90), eldenSafePow(core, 5.0) * 0.65);
        gl_FragColor = vec4(col, halo * 0.92);
      }
    `,
  });
}

export function createPhotorealEldenGlbMaterial(sourceMat = null, bertin = {}, opts = {}) {
  const baseHex = bertin?.color?.hex || "#38bdf8";
  const rimHex = bertin?.color?.rim_hex || "#f5c85c";
  const mastery = Number.isFinite(bertin?.value?.mastery_score) ? bertin.value.mastery_score : 0.6;
  const grain = Number.isFinite(bertin?.grain?.internal_density) ? bertin.grain.internal_density : 0.45;
  const flowAngleDeg = Number.isFinite(bertin?.orientation?.flow_angle_deg) ? bertin.orientation.flow_angle_deg : 52.5;
  const flowAngleRad = THREE.MathUtils.degToRad(flowAngleDeg);

  const isStandard = Boolean(sourceMat && (sourceMat.isMeshStandardMaterial || sourceMat.isMeshPhysicalMaterial));
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#ffffff"),
    map: isStandard || sourceMat?.map ? sourceMat.map : null,
    normalMap: sourceMat?.normalMap || null,
    normalScale: sourceMat?.normalScale ? sourceMat.normalScale.clone() : new THREE.Vector2(1.15, 1.15),
    roughnessMap: sourceMat?.roughnessMap || null,
    aoMap: sourceMat?.aoMap || null,
    vertexColors: Boolean(sourceMat?.vertexColors),
    roughness: 0.24,
    metalness: 0.08,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const eldenUniforms = {
    uTime: { value: 0.0 },
    uBaseColor: { value: new THREE.Color(baseHex) },
    uRimColor: { value: new THREE.Color(rimHex) },
    uMasteryValue: { value: mastery },
    uGrainDensity: { value: grain },
    uFlowAngle: { value: flowAngleRad },
    uFocusFade: { value: 1.0 },
    uSwimWaveAmp: { value: Number.isFinite(opts.swimWaveAmp) ? opts.swimWaveAmp : 0.0 },
    uBodyLen: { value: Number.isFinite(opts.bodyLen) ? opts.bodyLen : 4.0 },
    uGaitSpeed: { value: Number.isFinite(opts.gaitSpeed) ? opts.gaitSpeed : 2.2 },
    uWalkGaitAmp: { value: Number.isFinite(opts.walkGaitAmp) ? opts.walkGaitAmp : 0.0 },
    uWalkGaitSpeed: { value: Number.isFinite(opts.walkGaitSpeed) ? opts.walkGaitSpeed : 2.3 },
    uBodyHeight: { value: Number.isFinite(opts.bodyHeight) ? opts.bodyHeight : 3.0 },
    uMeshToNormMat: { value: opts.meshToNormMat ? opts.meshToNormMat.clone() : new THREE.Matrix4() },
    uNormToMeshMat: { value: opts.normToMeshMat ? opts.normToMeshMat.clone() : new THREE.Matrix4() },
  };
  mat.userData.eldenUniforms = eldenUniforms;
  mat.customProgramCacheKey = () => "elden-photoreal-glb-v4";

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, eldenUniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform float uSwimWaveAmp;
        uniform float uBodyLen;
        uniform float uGaitSpeed;
        uniform float uWalkGaitAmp;
        uniform float uWalkGaitSpeed;
        uniform float uBodyHeight;
        uniform mat4 uMeshToNormMat;
        uniform mat4 uNormToMeshMat;
        varying vec3 vEldenLocalPos;
        varying vec3 vEldenWorldPos;
        `
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `
        #include <begin_vertex>
        vEldenLocalPos = transformed;
        `
      )
      .replace(
        "#include <project_vertex>",
        /* glsl */ `
        if (uWalkGaitAmp > 0.0005) {
          vec3 eldenNormPos = (uMeshToNormMat * vec4(transformed, 1.0)).xyz;
          float eldenNormY = clamp(eldenNormPos.y / max(0.5, uBodyHeight), 0.0, 1.0);
          float eldenLegMask = 1.0 - smoothstep(0.06, 0.44, eldenNormY);
          float eldenSideSign = eldenNormPos.x >= 0.0 ? 1.0 : -1.0;
          float eldenFrontSign = eldenNormPos.z >= 0.0 ? 1.0 : -1.0;
          float eldenPairSign = eldenSideSign * eldenFrontSign;
          float eldenWalkPhase = uTime * uWalkGaitSpeed + (eldenPairSign > 0.0 ? 0.0 : 3.14159265);
          float eldenStrideZ = sin(eldenWalkPhase) * uWalkGaitAmp * eldenLegMask;
          float eldenLiftY = max(0.0, cos(eldenWalkPhase)) * uWalkGaitAmp * 0.42 * eldenLegMask;
          float eldenBodyBob = sin(uTime * uWalkGaitSpeed * 2.0) * uWalkGaitAmp * 0.14 * (1.0 - eldenLegMask);
          vec3 eldenDispNorm = vec3(0.0, eldenLiftY + eldenBodyBob, eldenStrideZ);
          vec3 eldenDispLocal = (uNormToMeshMat * vec4(eldenDispNorm, 0.0)).xyz;
          transformed += eldenDispLocal;
        }
        if (uSwimWaveAmp > 0.0005) {
          float eldenSpineFrac = clamp(0.5 - transformed.z / max(0.5, uBodyLen), 0.0, 1.0);
          float eldenSway = sin(uTime * uGaitSpeed - eldenSpineFrac * 4.6) * uSwimWaveAmp * (0.12 + 0.88 * eldenSpineFrac);
          transformed.x += eldenSway;
          transformed.y += sin(uTime * 1.6 + eldenSpineFrac * 2.0) * 0.018;
        }
        #include <project_vertex>
        vEldenWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform vec3 uBaseColor;
        uniform vec3 uRimColor;
        uniform float uMasteryValue;
        uniform float uGrainDensity;
        uniform float uFlowAngle;
        uniform float uFocusFade;
        varying vec3 vEldenLocalPos;
        varying vec3 vEldenWorldPos;
        ${NOISE_GLSL}
        ${SAFE_MATH_GLSL}
        `
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `
        float eldenNdotV = abs(dot(eldenSafeNormalize(normal), eldenSafeNormalize(vViewPosition)));
        float eldenFresnel = eldenSafePow(1.0 - clamp(eldenNdotV, 0.0, 1.0), 2.15);
        float eldenMicroEdge = eldenSafePow(1.0 - clamp(eldenNdotV, 0.0, 1.0), 4.8);

        // Preserve photorealistic scales, folds, teeth, and eyes as crystal micro-relief without opaque mud
        float eldenSkinLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float eldenSkinContrast = smoothstep(0.08, 0.92, eldenSkinLuma);

        float eldenGrainScale = mix(1.4, 5.2, clamp(uGrainDensity, 0.0, 1.0));
        float eldenFc = cos(uFlowAngle);
        float eldenFs = sin(uFlowAngle);
        vec2 eldenRotXY = mat2(eldenFc, -eldenFs, eldenFs, eldenFc) * vEldenLocalPos.xy;
        eldenRotXY.x *= 0.55;
        eldenRotXY.y *= 1.45;
        vec3 eldenOrientedLocal = vec3(eldenRotXY, vEldenLocalPos.z);
        vec3 eldenFlowDir = vec3(eldenFc * 0.16, eldenFs * 0.16, 0.08);
        vec3 eldenFlowPos = eldenOrientedLocal * eldenGrainScale + eldenFlowDir * uTime;
        float eldenNebula = fbm3D(eldenFlowPos);
        float eldenVeins = smoothstep(0.56 - uGrainDensity * 0.16, 0.78, eldenNebula);

        float eldenRadiance = mix(0.48, 1.38, clamp(uMasteryValue, 0.0, 1.0));
        vec3 eldenAbyssCore = mix(vec3(0.02, 0.04, 0.09), uBaseColor * 0.58, 0.42 + eldenNebula * 0.42);
        vec3 eldenLitRelief = min(outgoingLight * mix(vec3(0.55), uBaseColor * 1.15, 0.74), vec3(1.15));
        vec3 eldenGoldIridescent = mix(uRimColor, uBaseColor * 1.28 + vec3(0.12), 0.28 + 0.16 * sin(uTime * 0.7 + vEldenLocalPos.x * 2.0));

        vec3 eldenCol = eldenAbyssCore * eldenRadiance;
        eldenCol += eldenLitRelief * (0.55 + 0.65 * eldenRadiance);
        eldenCol += uBaseColor * eldenVeins * (0.40 + 0.55 * uGrainDensity) * eldenRadiance;
        eldenCol += eldenGoldIridescent * (eldenFresnel * 0.90 + eldenMicroEdge * 0.68) * (0.85 + 0.75 * uMasteryValue);

        float eldenAlpha = clamp((0.12 + 0.16 * eldenNebula + 0.14 * eldenSkinContrast + 0.46 * eldenFresnel + 0.24 * eldenMicroEdge) * uFocusFade, 0.03, 0.88);
        gl_FragColor = vec4(eldenCol, eldenAlpha);
        `
      );
  };

  return mat;
}

export function createMulticolorEggMaterial(sourceMat = null) {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#ffffff"),
    map: sourceMat?.map || null,
    normalMap: sourceMat?.normalMap || null,
    roughness: 0.18,
    metalness: 0.12,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const eggUniforms = {
    uTime: { value: 0.0 },
    uCrackProgress: { value: 0.0 },
    uOpacity: { value: 1.0 },
  };
  mat.userData.eldenUniforms = eggUniforms;
  mat.customProgramCacheKey = () => "elden-multicolor-egg-v1";

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, eggUniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        varying vec3 vEggLocalPos;
        `
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `
        #include <begin_vertex>
        vEggLocalPos = transformed;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform float uCrackProgress;
        uniform float uOpacity;
        varying vec3 vEggLocalPos;
        ${NOISE_GLSL}
        ${SAFE_MATH_GLSL}
        `
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `
        float eggNdotV = abs(dot(eldenSafeNormalize(normal), eldenSafeNormalize(vViewPosition)));
        float eggFresnel = eldenSafePow(1.0 - clamp(eggNdotV, 0.0, 1.0), 2.1);
        float eggRim = eldenSafePow(1.0 - clamp(eggNdotV, 0.0, 1.0), 4.6);

        float swirl = fbm3D(vEggLocalPos * 2.4 + vec3(uTime * 0.14, -uTime * 0.11, uTime * 0.09));
        float veins = smoothstep(0.50, 0.78, fbm3D(vEggLocalPos * 4.2 - vec3(uTime * 0.18, uTime * 0.12, 0.0)));
        float huePhase = swirl * 1.15 + vEggLocalPos.y * 0.35 + uTime * 0.12;
        vec3 prismCol = 0.54 + 0.46 * cos(6.28318 * (huePhase + vec3(0.0, 0.33, 0.67)));
        vec3 iridRim = 0.56 + 0.44 * cos(6.28318 * (huePhase + 0.22 + vec3(0.0, 0.33, 0.67)));

        float crackField = abs(fbm3D(vEggLocalPos * 7.5 + vec3(1.7, -0.9, 2.3)) - 0.5);
        float crackThreshold = mix(0.0, 0.11, clamp(uCrackProgress, 0.0, 1.0));
        float crackLine = smoothstep(crackThreshold, crackThreshold * 0.18 + 0.001, crackField) * smoothstep(0.04, 0.25, uCrackProgress);

        vec3 col = mix(vec3(0.04, 0.05, 0.12), prismCol * 0.82, 0.48 + swirl * 0.45);
        col += min(outgoingLight * prismCol * 0.75, vec3(0.95));
        col += prismCol * veins * 0.48;
        col += iridRim * (eggFresnel * 0.95 + eggRim * 0.75);
        col += vec3(1.25, 1.08, 0.72) * crackLine * (0.85 + 1.1 * uCrackProgress);

        float alpha = clamp((0.14 + 0.18 * swirl + 0.48 * eggFresnel + 0.24 * eggRim + crackLine * 0.35) * uOpacity, 0.0, 0.94);
        gl_FragColor = vec4(col, alpha);
        `
      );
  };

  return mat;
}

export function createWaterVeilMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      ${NOISE_GLSL}
      ${SAFE_MATH_GLSL}
      void main() {
        float across = abs(vUv.y - 0.5) * 2.0;
        float sideFade = 1.0 - smoothstep(0.32, 1.0, across);
        float lenFade = smoothstep(0.0, 0.16, vUv.x) * (1.0 - smoothstep(0.84, 1.0, vUv.x));

        float flow1 = fbm3D(vec3(vUv.x * 7.0 - uTime * 1.15, vUv.y * 4.0, uTime * 0.18));
        float flow2 = sin(vUv.x * 24.0 - uTime * 4.2 + vUv.y * 5.0) * 0.5 + 0.5;
        float foam = smoothstep(0.46, 0.80, flow1 * 0.65 + flow2 * 0.35);

        vec3 deepAqua = vec3(0.10, 0.48, 0.72);
        vec3 brightAqua = vec3(0.38, 0.84, 0.96);
        vec3 col = mix(deepAqua, brightAqua, foam);
        col += vec3(0.82, 0.96, 1.0) * smoothstep(0.66, 0.95, foam) * 0.55;

        float alpha = sideFade * lenFade * (0.34 + 0.46 * foam) * clamp(uOpacity, 0.0, 1.0);
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createPolarAuroraMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.62, 0.52, 0.58).normalize() },
      uRarity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      ${SAFE_MATH_GLSL}
      void main() {
        vUv = uv;
        float sway =
          sin(uv.x * 18.8495 + uTime * 0.45) * 0.16 * uv.y +
          cos(uv.x * 31.4159 - uTime * 0.35) * 0.09 * uv.y;
        vec3 displaced = position + normal * sway;
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = eldenSafeNormalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform float uRarity;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      ${NOISE_GLSL}
      ${SAFE_MATH_GLSL}
      void main() {
        vec3 nWorld = eldenSafeNormalize(vNormalWorld);
        vec3 sunDir = eldenSafeNormalize(uSunDir);
        float nightMask = 1.0 - smoothstep(-0.22, 0.16, dot(nWorld, sunDir));
        if (uRarity <= 0.005 || nightMask <= 0.005) discard;

        float curtain = smoothstep(0.0, 0.22, vUv.y) * eldenSafePow(1.0 - vUv.y, 1.85);
        float rayNoise = fbm3D(vec3(vWorldPos.x * 0.24, vWorldPos.z * 0.24, uTime * 0.08));
        float arcPatch = smoothstep(0.28, 0.74, fbm3D(vWorldPos * 0.11 + vec3(uTime * 0.03, -uTime * 0.02, 0.0)));
        float rays = 0.52 + 0.48 * sin(vUv.x * 44.0 + rayNoise * 6.5 - uTime * 0.55);

        vec3 viewDir = eldenSafeNormalize(cameraPosition - vWorldPos);
        float edgeSoft = 0.28 + 0.72 * abs(dot(nWorld, viewDir));

        vec3 lowEmerald = vec3(0.10, 0.88, 0.62);
        vec3 midCyan = vec3(0.14, 0.72, 0.92);
        vec3 highViolet = vec3(0.56, 0.24, 0.88);
        vec3 col = mix(lowEmerald, midCyan, smoothstep(0.12, 0.55, vUv.y));
        col = mix(col, highViolet, smoothstep(0.45, 0.92, vUv.y));

        float alpha = curtain * arcPatch * (0.45 + 0.55 * rays) * edgeSoft * nightMask * uRarity * 0.46;
        if (alpha <= 0.004) discard;
        gl_FragColor = vec4(col * (0.85 + 0.35 * rays), clamp(alpha, 0.0, 0.65));
      }
    `,
  });
}

export function createForestFireflyMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.62, 0.52, 0.58).normalize() },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform float uPixelRatio;
      attribute vec3 aNormal;
      attribute vec3 aSeed;
      varying float vAlpha;
      varying float vTint;
      ${SAFE_MATH_GLSL}
      void main() {
        vec3 nDir = eldenSafeNormalize(aNormal);
        vec3 refAxis = abs(nDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 t1 = eldenSafeNormalize(cross(refAxis, nDir));
        vec3 t2 = eldenSafeNormalize(cross(nDir, t1));

        float t = uTime * (0.35 + aSeed.y * 0.45) + aSeed.x * 6.2831;
        vec3 hover =
          t1 * (sin(t * 1.1) * 0.28) +
          t2 * (cos(t * 0.85 + 1.3) * 0.28) +
          nDir * (sin(t * 1.45 + 2.1) * 0.16);

        vec3 displaced = position + hover;
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vec3 nWorld = eldenSafeNormalize(mat3(modelMatrix) * nDir);
        vec3 sunDir = eldenSafeNormalize(uSunDir);
        float nightMask = 1.0 - smoothstep(-0.20, 0.14, dot(nWorld, sunDir));

        float blink = smoothstep(0.32, 0.96, 0.5 + 0.5 * sin(uTime * (0.9 + aSeed.y * 1.3) + aSeed.x * 6.2831));
        vAlpha = nightMask * blink * 0.85;
        vTint = fract(aSeed.x * 3.7);

        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = nightMask < 0.01
          ? 0.0
          : clamp((115.0 * aSeed.z * uPixelRatio) / max(8.0, -mvPosition.z), 1.5, 6.8);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vTint;
      void main() {
        if (vAlpha <= 0.01) discard;
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = exp(-d * d * 24.0) + exp(-d * d * 6.5) * 0.42;
        vec3 col = mix(vec3(1.0, 0.86, 0.36), vec3(0.84, 1.0, 0.48), vTint);
        gl_FragColor = vec4(col, clamp(glow * vAlpha, 0.0, 0.95));
      }
    `,
  });
}

export function updateEldenMaterialUniforms(material, time, focusFade = undefined) {
  if (!material) return;
  if (Array.isArray(material)) {
    for (const m of material) updateEldenMaterialUniforms(m, time, focusFade);
    return;
  }
  const uniforms = material.uniforms || material.userData?.eldenUniforms;
  if (!uniforms) return;
  if (uniforms.uTime) {
    uniforms.uTime.value = time;
  }
  if (focusFade !== undefined && uniforms.uFocusFade) {
    uniforms.uFocusFade.value = focusFade;
  }
}

export function createHdrSanitizeShader() {
  return {
    uniforms: {
      tDiffuse: { value: null },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        vec3 safeRgb = vec3(
          (c.r >= -1e10 && c.r <= 1e10) ? clamp(c.r, 0.0, 8.0) : 0.0,
          (c.g >= -1e10 && c.g <= 1e10) ? clamp(c.g, 0.0, 8.0) : 0.0,
          (c.b >= -1e10 && c.b <= 1e10) ? clamp(c.b, 0.0, 8.0) : 0.0
        );
        float safeA = (c.a >= 0.0 && c.a <= 1.0) ? c.a : 1.0;
        gl_FragColor = vec4(safeRgb, safeA);
      }
    `,
  };
}
