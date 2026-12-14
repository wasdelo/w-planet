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

export function createEldenShellMaterial(bertin = {}) {
  const baseHex = bertin?.color?.hex || "#38bdf8";
  const rimHex = bertin?.color?.rim_hex || "#f5c85c";
  const mastery = Number.isFinite(bertin?.value?.mastery_score) ? bertin.value.mastery_score : 0.5;
  const grain = Number.isFinite(bertin?.grain?.internal_density) ? bertin.grain.internal_density : 0.4;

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
      uniform float uFocusFade;

      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;

      ${NOISE_GLSL}

      void main() {
        vec3 nWorld = normalize(vNormalWorld);
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = abs(dot(nWorld, viewDir));
        float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), 2.35);
        float crispContour = pow(1.0 - clamp(ndotv, 0.0, 1.0), 4.8);

        // Subtle anatomical relief so sculpted brows, jaws, muscles, and frill scallops read cleanly
        vec3 keyLight = normalize(vec3(0.42, 0.82, 0.38));
        vec3 rimLight = normalize(vec3(-0.55, -0.35, -0.65));
        float keyDiffuse = 0.5 + 0.5 * dot(nWorld, keyLight);
        float contraRim = pow(clamp(dot(nWorld, rimLight) * 0.5 + 0.5, 0.0, 1.0), 2.0);

        // Bertin Grain controls cosmic dust granularity & filament frequency inside body
        float grainScale = mix(1.4, 5.2, clamp(uGrainDensity, 0.0, 1.0));
        vec3 flowPos = vLocalPos * grainScale + vec3(uTime * 0.14, -uTime * 0.11, uTime * 0.09);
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

export function createCoreStarMaterial(hexColor = "#f5c85c") {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uColor: { value: new THREE.Color(hexColor) },
      uIntensity: { value: 1.35 },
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
      varying vec3 vNormalView;

      void main() {
        float glow = pow(max(0.0, vNormalView.z), 1.4);
        float pulse = 0.88 + 0.12 * sin(uTime * 2.8);
        vec3 col = mix(uColor, vec3(1.0, 0.96, 0.78), 0.65) * uIntensity * pulse;
        gl_FragColor = vec4(col, clamp(glow * 0.95 + 0.25, 0.0, 1.0));
      }
    `,
  });
}

export function createOceanMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;

      ${NOISE_GLSL}

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(normalize(vNormalWorld), viewDir)), 3.0);
        float ripples = fbm3D(vLocalPos * 0.22 + vec3(uTime * 0.07, -uTime * 0.05, uTime * 0.04));

        vec3 deepWater = vec3(0.02, 0.08, 0.18);
        vec3 rimCyan = vec3(0.18, 0.56, 0.78);
        vec3 col = mix(deepWater, rimCyan, fresnel * 0.75 + smoothstep(0.55, 0.85, ripples) * 0.22);

        // Translucent so marine Elden-Beast dinosaurs remain clearly visible beneath
        float alpha = clamp(0.24 + fresnel * 0.42 + ripples * 0.08, 0.18, 0.72);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createAtmosphereMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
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
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rim = pow(clamp(0.65 - dot(normalize(vNormalWorld), -viewDir), 0.0, 1.0), 3.2);
        vec3 col = mix(vec3(0.14, 0.35, 0.72), vec3(0.95, 0.78, 0.36), 0.25);
        gl_FragColor = vec4(col * rim * 0.85, rim * 0.55);
      }
    `,
  });
}

export function createPhotorealEldenGlbMaterial(sourceMat = null, bertin = {}, opts = {}) {
  const baseHex = bertin?.color?.hex || "#38bdf8";
  const rimHex = bertin?.color?.rim_hex || "#f5c85c";
  const mastery = Number.isFinite(bertin?.value?.mastery_score) ? bertin.value.mastery_score : 0.6;
  const grain = Number.isFinite(bertin?.grain?.internal_density) ? bertin.grain.internal_density : 0.45;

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
    uFocusFade: { value: 1.0 },
    uSwimWaveAmp: { value: Number.isFinite(opts.swimWaveAmp) ? opts.swimWaveAmp : 0.0 },
    uBodyLen: { value: Number.isFinite(opts.bodyLen) ? opts.bodyLen : 4.0 },
    uGaitSpeed: { value: Number.isFinite(opts.gaitSpeed) ? opts.gaitSpeed : 2.2 },
  };
  mat.userData.eldenUniforms = eldenUniforms;
  mat.customProgramCacheKey = () => "elden-photoreal-glb-v1";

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
        uniform float uFocusFade;
        varying vec3 vEldenLocalPos;
        varying vec3 vEldenWorldPos;
        ${NOISE_GLSL}
        `
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `
        float eldenNdotV = abs(dot(normalize(normal), normalize(vViewPosition)));
        float eldenFresnel = pow(1.0 - clamp(eldenNdotV, 0.0, 1.0), 2.15);
        float eldenMicroEdge = pow(1.0 - clamp(eldenNdotV, 0.0, 1.0), 4.8);

        // Preserve photorealistic scales, folds, teeth, and eyes as crystal micro-relief without opaque mud
        float eldenSkinLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float eldenSkinContrast = smoothstep(0.08, 0.92, eldenSkinLuma);

        float eldenGrainScale = mix(1.4, 5.2, clamp(uGrainDensity, 0.0, 1.0));
        vec3 eldenFlowPos = vEldenLocalPos * eldenGrainScale + vec3(uTime * 0.14, -uTime * 0.11, uTime * 0.09);
        float eldenNebula = fbm3D(eldenFlowPos);
        float eldenVeins = smoothstep(0.56 - uGrainDensity * 0.16, 0.78, eldenNebula);

        float eldenRadiance = mix(0.48, 1.38, clamp(uMasteryValue, 0.0, 1.0));
        vec3 eldenAbyssCore = mix(vec3(0.02, 0.04, 0.09), uBaseColor * 0.42, 0.34 + eldenNebula * 0.42);
        vec3 eldenLitRelief = outgoingLight * mix(vec3(0.65), uBaseColor, 0.62);
        vec3 eldenGoldIridescent = mix(uRimColor, vec3(1.0, 0.85, 0.45), 0.45 + 0.25 * sin(uTime * 0.7 + vEldenLocalPos.x * 2.0));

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
