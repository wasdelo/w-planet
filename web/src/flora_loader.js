import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const UP_Y = new THREE.Vector3(0, 1, 0);

export const FLORA_SPECIES_CONFIG = {
  araucaria: {
    url: "/assets/models/flora/araucaria.glb",
    layer: "tree",
    targetHeight: 1.02,
    embedOffset: -0.12,
    minH: 0.16,
    maxH: 0.62,
  },
  cycad: {
    url: "/assets/models/flora/cycad.glb",
    layer: "tree",
    targetHeight: 0.74,
    embedOffset: -0.12,
    minH: 0.08,
    maxH: 0.36,
  },
  tree_fern: {
    url: "/assets/models/flora/tree_fern.glb",
    layer: "tree",
    targetHeight: 0.82,
    embedOffset: -0.12,
    minH: 0.10,
    maxH: 0.42,
  },
  ancient_conifer: {
    url: "/assets/models/flora/ancient_conifer.glb",
    layer: "tree",
    targetHeight: 1.06,
    embedOffset: -0.13,
    minH: 0.18,
    maxH: 0.62,
  },
  jungle_tree: {
    url: "/assets/models/flora/jungle_tree.glb",
    layer: "tree",
    targetHeight: 0.96,
    embedOffset: -0.12,
    minH: 0.12,
    maxH: 0.62,
  },
  bush_lush: {
    url: "/assets/models/flora/bush_lush.glb",
    layer: "undergrowth",
    targetHeight: 0.50,
    embedOffset: -0.10,
    minH: 0.08,
    maxH: 0.56,
  },
  fern_cluster: {
    url: "/assets/models/flora/fern_cluster.glb",
    layer: "undergrowth",
    targetHeight: 0.42,
    embedOffset: -0.10,
    minH: 0.08,
    maxH: 0.56,
  },
  tropical_shrub: {
    url: "/assets/models/flora/tropical_shrub.glb",
    layer: "undergrowth",
    targetHeight: 0.48,
    embedOffset: -0.10,
    minH: 0.08,
    maxH: 0.58,
  },
  grass_clump: {
    url: "/assets/models/flora/grass_clump.glb",
    layer: "undergrowth",
    targetHeight: 0.38,
    embedOffset: -0.10,
    minH: 0.08,
    maxH: 0.54,
  },
  moss_rock: {
    url: "/assets/models/flora/moss_rock.glb",
    layer: "rock",
    targetHeight: 0.62,
    targetSize: 0.78,
    normalizeByMaxDim: true,
    embedOffset: -0.15,
    minH: 0.08,
    maxH: 0.64,
  },
  boulder_rock: {
    url: "/assets/models/flora/boulder_rock.glb",
    layer: "inland_rock",
    targetHeight: 0.56,
    targetSize: 0.84,
    normalizeByMaxDim: true,
    embedOffset: -0.15,
    minH: 0.10,
    maxH: 0.95,
  },
  cliff_stone: {
    url: "/assets/models/flora/cliff_stone.glb",
    layer: "inland_rock",
    targetHeight: 0.80,
    targetSize: 1.18,
    normalizeByMaxDim: true,
    embedOffset: -0.17,
    minH: 0.14,
    maxH: 0.95,
  },
  rock_outcrop: {
    url: "/assets/models/flora/rock_outcrop.glb",
    layer: "inland_rock_hero",
    targetHeight: 1.15,
    targetSize: 1.55,
    normalizeByMaxDim: true,
    embedOffset: -0.25,
    minH: 0.16,
    maxH: 0.95,
  },
  rock_spire: {
    url: "/assets/models/flora/rock_spire.glb",
    layer: "inland_rock_hero",
    targetHeight: 1.20,
    targetSize: 1.42,
    normalizeByMaxDim: true,
    embedOffset: -0.24,
    minH: 0.22,
    maxH: 0.95,
  },
  desert_boulder: {
    url: "/assets/models/flora/desert_boulder.glb",
    layer: "inland_rock",
    targetHeight: 0.72,
    targetSize: 1.12,
    normalizeByMaxDim: true,
    embedOffset: -0.16,
    minH: 0.13,
    maxH: 0.95,
  },
  scree_stones: {
    url: "/assets/models/flora/scree_stones.glb",
    layer: "inland_rock",
    targetHeight: 0.36,
    targetSize: 0.86,
    normalizeByMaxDim: true,
    embedOffset: -0.13,
    minH: 0.12,
    maxH: 0.95,
  },
  coastal_palm: {
    url: "/assets/models/flora/coastal_palm.glb",
    layer: "coastal_palm",
    targetHeight: 1.15,
    embedOffset: -0.14,
    minH: 0.035,
    maxH: 0.185,
  },
  driftwood: {
    url: "/assets/models/flora/driftwood.glb",
    layer: "driftwood",
    targetHeight: 0.28,
    targetSize: 0.85,
    normalizeByMaxDim: true,
    embedOffset: -0.09,
    minH: 0.008,
    maxH: 0.065,
  },
  coastal_rock: {
    url: "/assets/models/flora/coastal_rock.glb",
    layer: "coastal_rock",
    targetHeight: 0.48,
    targetSize: 0.80,
    normalizeByMaxDim: true,
    embedOffset: -0.14,
    minH: -0.02,
    maxH: 0.075,
  },
  beach_grass: {
    url: "/assets/models/flora/beach_grass.glb",
    layer: "beach_grass",
    targetHeight: 0.42,
    embedOffset: -0.10,
    minH: 0.04,
    maxH: 0.195,
  },
  pine_tree: {
    url: "/assets/models/flora/pine_tree.glb",
    layer: "tree",
    targetHeight: 1.04,
    embedOffset: -0.13,
    minH: 0.24,
    maxH: 0.72,
  },
  fern_low: {
    url: "/assets/models/flora/fern_low.glb",
    layer: "undergrowth",
    targetHeight: 0.36,
    embedOffset: -0.10,
    minH: 0.08,
    maxH: 0.62,
  },
  tropical_plant: {
    url: "/assets/models/flora/tropical_plant.glb",
    layer: "undergrowth",
    targetHeight: 0.44,
    embedOffset: -0.10,
    minH: 0.08,
    maxH: 0.54,
  },
  bush_compact: {
    url: "/assets/models/flora/bush_compact.glb",
    layer: "undergrowth",
    targetHeight: 0.38,
    embedOffset: -0.10,
    minH: 0.08,
    maxH: 0.64,
  },
  basalt_rock: {
    url: "/assets/models/flora/basalt_rock.glb",
    layer: "inland_rock",
    targetHeight: 0.78,
    targetSize: 1.12,
    normalizeByMaxDim: true,
    embedOffset: -0.17,
    minH: 0.14,
    maxH: 1.0,
  },
  canyon_rock: {
    url: "/assets/models/flora/canyon_rock.glb",
    layer: "inland_rock",
    targetHeight: 0.88,
    targetSize: 1.24,
    normalizeByMaxDim: true,
    embedOffset: -0.18,
    minH: 0.18,
    maxH: 1.0,
  },
  mossy_boulder: {
    url: "/assets/models/flora/mossy_boulder.glb",
    layer: "rock",
    targetHeight: 0.64,
    targetSize: 0.84,
    normalizeByMaxDim: true,
    embedOffset: -0.15,
    minH: 0.08,
    maxH: 0.72,
  },
  dead_tree: {
    url: "/assets/models/flora/dead_tree.glb",
    layer: "dead_tree",
    targetHeight: 0.92,
    embedOffset: -0.14,
    minH: 0.14,
    maxH: 1.0,
  },
  fallen_log: {
    url: "/assets/models/flora/fallen_log.glb",
    layer: "fallen_log",
    targetHeight: 0.38,
    targetSize: 1.05,
    normalizeByMaxDim: true,
    embedOffset: -0.12,
    minH: 0.10,
    maxH: 0.70,
  },
  dino_fossil: {
    url: "/assets/models/flora/dino_fossil.glb",
    layer: "dino_fossil",
    targetHeight: 0.85,
    targetSize: 1.65,
    normalizeByMaxDim: true,
    embedOffset: -0.22,
    minH: 0.01,
    maxH: 1.0,
  },
  glow_mushroom: {
    url: "/assets/models/flora/glow_mushroom.glb",
    layer: "glow_mushroom",
    targetHeight: 0.32,
    targetSize: 0.36,
    normalizeByMaxDim: true,
    embedOffset: -0.07,
    minH: 0.10,
    maxH: 0.68,
  },
  coral_reef: {
    url: "/assets/models/flora/coral_reef.glb",
    layer: "coral_reef",
    targetHeight: 0.28,
    targetSize: 0.48,
    normalizeByMaxDim: true,
    embedOffset: -0.08,
    minH: -0.12,
    maxH: -0.005,
  },
};

function _pickLayerSpecies(spot, layer, idx = 0) {
  const { h } = spot;
  const entries = Object.entries(FLORA_SPECIES_CONFIG).filter(([, cfg]) => cfg.layer === layer);
  const candidates = entries.filter(([, cfg]) => h >= cfg.minH && h <= cfg.maxH);
  const pool = (candidates.length > 0 ? candidates : entries).map(([k]) => k);
  // Keep higher-poly grass_clump lighter in count (~1 in 6 undergrowth) vs bushes, ferns & shrubs
  if (layer === "undergrowth") {
    const dense = pool.filter((k) => k !== "grass_clump");
    if (idx % 6 === 0 && pool.includes("grass_clump")) return "grass_clump";
    if (dense.length > 0) return dense[idx % dense.length];
  }
  if (layer === "inland_rock") {
    const order = ["cliff_stone", "basalt_rock", "canyon_rock", "desert_boulder", "boulder_rock", "scree_stones"].filter(
      (k) => pool.includes(k)
    );
    if (order.length > 0) return order[idx % order.length];
  }
  if (layer === "rock") {
    const order = ["moss_rock", "mossy_boulder"].filter((k) => pool.includes(k));
    if (order.length > 0) return order[idx % order.length];
  }
  if (layer === "inland_rock_hero") {
    const order = ["rock_outcrop", "rock_spire"].filter((k) => pool.includes(k));
    if (order.length > 0) return order[idx % order.length];
  }
  return pool[idx % pool.length];
}

function _normalizeFloraMaterial(srcMat, layer, species = "") {
  if (!srcMat) {
    return new THREE.MeshStandardMaterial({
      color: "#3f6e22",
      roughness: 0.84,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
  }
  const mat = srcMat.clone();
  mat.side = THREE.DoubleSide;
  if (mat.transparent || mat.alphaMap) {
    mat.alphaTest = Math.max(mat.alphaTest || 0, 0.35);
    mat.transparent = false;
    mat.depthWrite = true;
  }
  const isRock =
    layer === "rock" ||
    layer === "inland_rock" ||
    layer === "inland_rock_hero" ||
    layer === "coastal_rock" ||
    layer === "dino_fossil";
  const isWood = layer === "driftwood" || layer === "dead_tree" || layer === "fallen_log";
  const isSpecial = layer === "glow_mushroom" || layer === "coral_reef";
  const isRockOrWood = isRock || isWood || isSpecial;
  if (typeof mat.roughness === "number") {
    mat.roughness = Math.max(mat.roughness, isRock ? 0.90 : isWood ? 0.87 : 0.76);
  }
  if (typeof mat.metalness === "number") {
    mat.metalness = 0.0;
  }
  if (mat.color) {
    if (species === "desert_boulder") {
      mat.color.multiply(new THREE.Color("#7a6857"));
    } else if (
      species === "canyon_rock" ||
      species === "cliff_stone" ||
      species === "scree_stones" ||
      species === "boulder_rock" ||
      species === "rock_outcrop"
    ) {
      mat.color.multiply(new THREE.Color("#9e846c"));
    } else if (species === "basalt_rock" || species === "rock_spire") {
      mat.color.multiply(new THREE.Color("#8e7b6e"));
    } else if (species === "moss_rock" || species === "mossy_boulder") {
      mat.color.multiply(new THREE.Color("#9ea682"));
    } else if (species === "coastal_rock") {
      mat.color.multiply(new THREE.Color("#b3a086"));
    } else if (species === "dino_fossil") {
      mat.color.multiply(new THREE.Color("#a68c6a"));
    } else if (species === "driftwood") {
      mat.color.multiply(new THREE.Color("#96836a"));
    } else if (species === "fallen_log" || species === "dead_tree") {
      mat.color.multiply(new THREE.Color("#947f66"));
    } else if (species === "pine_tree") {
      mat.color.multiply(new THREE.Color("#8ea862"));
    } else if (species === "coral_reef") {
      mat.color.multiply(new THREE.Color("#99786c"));
    } else if (species === "glow_mushroom") {
      mat.color.multiply(new THREE.Color("#869682"));
    } else if (!isRockOrWood) {
      if (species === "grass_clump" || species === "tropical_shrub" || species === "jungle_tree") {
        mat.color.multiply(new THREE.Color("#568f24"));
      } else if (!mat.map) {
        mat.color.lerp(new THREE.Color("#4f8622"), 0.72);
      } else {
        const luma = mat.color.r * 0.299 + mat.color.g * 0.587 + mat.color.b * 0.114;
        if (luma < 0.35) {
          mat.color.lerp(new THREE.Color("#88b86a"), 0.55);
        }
      }
    }
  }
  if (!isRockOrWood) {
    mat.emissive = new THREE.Color("#182c0e");
    mat.emissiveIntensity = 0.18;
  } else if (layer === "glow_mushroom") {
    mat.emissive = new THREE.Color("#2dd4bf");
    mat.emissiveIntensity = 0.22;
  } else if (layer === "coral_reef") {
    mat.emissive = new THREE.Color("#0f3b3e");
    mat.emissiveIntensity = 0.06;
  }
  mat.vertexColors = true;
  mat.needsUpdate = true;
  return mat;
}

function _extractNormalizedSubmeshes(root, cfg, species) {
  root.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(root);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const maxDim = Math.max(0.001, rawSize.x, rawSize.y, rawSize.z);
  const height = Math.max(0.001, rawSize.y);
  const scale = cfg.normalizeByMaxDim ? (cfg.targetSize || cfg.targetHeight) / maxDim : cfg.targetHeight / height;
  const embedOffset = typeof cfg.embedOffset === "number" ? cfg.embedOffset : -0.10;
  const bakedHeight = Math.max(0.15, height * scale);

  const centerX = (rawBox.min.x + rawBox.max.x) * 0.5;
  const centerZ = (rawBox.min.z + rawBox.max.z) * 0.5;
  const minY = rawBox.min.y;

  const normMatrix = new THREE.Matrix4()
    .makeTranslation(0, embedOffset, 0)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
    .multiply(new THREE.Matrix4().makeTranslation(-centerX, -minY, -centerZ));

  const parts = [];
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const geom = obj.geometry.clone();
    const baked = normMatrix.clone().multiply(obj.matrixWorld);
    geom.applyMatrix4(baked);
    geom.computeVertexNormals();

    // Contact-AO base darkening so every model roots into the terrain without floating
    const posAttr = geom.attributes.position;
    if (posAttr) {
      const existingCol = geom.attributes.color;
      const colArr = new Float32Array(posAttr.count * 3);
      const aoTop = bakedHeight * 0.28;
      for (let i = 0; i < posAttr.count; i++) {
        const y = posAttr.getY(i);
        const t = THREE.MathUtils.clamp(y / aoTop, 0, 1);
        const ao = 0.62 + 0.38 * (t * t * (3 - 2 * t));
        if (existingCol) {
          colArr[i * 3] = existingCol.getX(i) * ao;
          colArr[i * 3 + 1] = existingCol.getY(i) * ao;
          colArr[i * 3 + 2] = existingCol.getZ(i) * ao;
        } else {
          colArr[i * 3] = ao;
          colArr[i * 3 + 1] = ao;
          colArr[i * 3 + 2] = ao;
        }
      }
      geom.setAttribute("color", new THREE.BufferAttribute(colArr, 3));
    }

    const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const mat = _normalizeFloraMaterial(rawMat, cfg.layer, species);
    parts.push({ geometry: geom, material: mat });
  });
  return parts;
}

export function loadAndPopulatePrehistoricFlora(
  floraGroup,
  spotsInput,
  terrainRadiusAt,
  placeholderMeshes = []
) {
  if (typeof Image === "undefined" || typeof fetch === "undefined") {
    return { dispose() {} };
  }

  let disposed = false;
  const createdResources = [];
  const createdInstanced = [];
  let placeholdersHidden = false;

  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath("/vendor/draco/");
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);

  const buckets = Object.fromEntries(Object.keys(FLORA_SPECIES_CONFIG).map((k) => [k, []]));

  const treeSpots = Array.isArray(spotsInput) ? spotsInput : spotsInput.treeSpots || [];
  const undergrowthSpots = Array.isArray(spotsInput) ? [] : spotsInput.undergrowthSpots || [];
  const mossRockSpots = Array.isArray(spotsInput) ? [] : spotsInput.mossRockSpots || [];
  const coastalPalmSpots = Array.isArray(spotsInput) ? [] : spotsInput.coastalPalmSpots || [];
  const beachGrassSpots = Array.isArray(spotsInput) ? [] : spotsInput.beachGrassSpots || [];
  const driftwoodSpots = Array.isArray(spotsInput) ? [] : spotsInput.driftwoodSpots || [];
  const coastalRockSpots = Array.isArray(spotsInput) ? [] : spotsInput.coastalRockSpots || [];
  const inlandRockSpots = Array.isArray(spotsInput) ? [] : spotsInput.inlandRockSpots || [];
  const heroRockSpots = Array.isArray(spotsInput) ? [] : spotsInput.heroRockSpots || [];
  const deadTreeSpots = Array.isArray(spotsInput) ? [] : spotsInput.deadTreeSpots || [];
  const fallenLogSpots = Array.isArray(spotsInput) ? [] : spotsInput.fallenLogSpots || [];
  const dinoFossilSpots = Array.isArray(spotsInput) ? [] : spotsInput.dinoFossilSpots || [];
  const mushroomSpots = Array.isArray(spotsInput) ? [] : spotsInput.mushroomSpots || [];
  const coralSpots = Array.isArray(spotsInput) ? [] : spotsInput.coralSpots || [];
  const volcanoBasaltSpots = Array.isArray(spotsInput) ? [] : spotsInput.volcanoBasaltSpots || [];

  for (let i = 0; i < treeSpots.length; i++) {
    buckets[_pickLayerSpecies(treeSpots[i], "tree", i)].push(treeSpots[i]);
  }
  for (let i = 0; i < undergrowthSpots.length; i++) {
    buckets[_pickLayerSpecies(undergrowthSpots[i], "undergrowth", i)].push(undergrowthSpots[i]);
  }
  for (let i = 0; i < inlandRockSpots.length; i++) {
    buckets[_pickLayerSpecies(inlandRockSpots[i], "inland_rock", i)].push(inlandRockSpots[i]);
  }
  for (let i = 0; i < heroRockSpots.length; i++) {
    buckets[_pickLayerSpecies(heroRockSpots[i], "inland_rock_hero", i)].push(heroRockSpots[i]);
  }
  for (let i = 0; i < mossRockSpots.length; i++) {
    buckets[_pickLayerSpecies(mossRockSpots[i], "rock", i)].push(mossRockSpots[i]);
  }
  for (const spot of coastalPalmSpots) {
    buckets.coastal_palm.push(spot);
  }
  for (const spot of beachGrassSpots) {
    buckets.beach_grass.push(spot);
  }
  for (const spot of driftwoodSpots) {
    buckets.driftwood.push(spot);
  }
  for (const spot of coastalRockSpots) {
    buckets.coastal_rock.push(spot);
  }
  for (const spot of deadTreeSpots) {
    buckets.dead_tree.push(spot);
  }
  for (const spot of fallenLogSpots) {
    buckets.fallen_log.push(spot);
  }
  for (const spot of dinoFossilSpots) {
    buckets.dino_fossil.push(spot);
  }
  for (const spot of mushroomSpots) {
    buckets.glow_mushroom.push(spot);
  }
  for (const spot of coralSpots) {
    buckets.coral_reef.push(spot);
  }
  for (const spot of volcanoBasaltSpots) {
    buckets.basalt_rock.push(spot);
  }

  const dummy = new THREE.Object3D();
  const qAlign = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const qTilt = new THREE.Quaternion();

  for (const [species, cfg] of Object.entries(FLORA_SPECIES_CONFIG)) {
    const spots = buckets[species];
    if (!spots || spots.length === 0) continue;

    loader.load(
      cfg.url,
      (gltf) => {
        if (disposed) return;
        const parts = _extractNormalizedSubmeshes(gltf.scene, cfg, species);
        if (parts.length === 0) return;

        if (!placeholdersHidden) {
          placeholdersHidden = true;
          for (const pm of placeholderMeshes) {
            if (pm) {
              pm.visible = false;
              floraGroup.remove(pm);
            }
          }
        }

        for (const { geometry, material } of parts) {
          const im = new THREE.InstancedMesh(geometry, material, spots.length);
          im.name = `flora-${species}`;
          im.count = spots.length;

          for (let i = 0; i < spots.length; i++) {
            const { dir, seed, scaleMul = 1.0 } = spots[i];
            const groundR = terrainRadiusAt(dir);
            const baseSc =
              cfg.layer === "undergrowth"
                ? 0.72 + ((seed * 0.6180339887) % 1.0) * 0.65
                : 0.78 + ((seed * 0.6180339887) % 1.0) * 0.57;
            const sc = baseSc * scaleMul;
            const yaw = (seed * 2.39996323) % (Math.PI * 2);
            const tiltAmp =
              cfg.layer === "dino_fossil" || cfg.layer === "fallen_log"
                ? 0.08
                : 0.22;
            const tiltX = (((seed * 0.381966) % 1.0) - 0.5) * tiltAmp;
            const tiltZ = (((seed * 0.754877) % 1.0) - 0.5) * tiltAmp;

            qAlign.setFromUnitVectors(UP_Y, dir);
            qYaw.setFromAxisAngle(UP_Y, yaw);
            qTilt.setFromEuler(new THREE.Euler(tiltX, 0, tiltZ));
            dummy.quaternion.copy(qAlign).multiply(qYaw).multiply(qTilt);
            dummy.position.copy(dir).multiplyScalar(groundR);
            if (
              cfg.layer === "rock" ||
              cfg.layer === "inland_rock" ||
              cfg.layer === "inland_rock_hero" ||
              cfg.layer === "coastal_rock"
            ) {
              const sx = sc * (0.82 + ((seed * 0.414213) % 1.0) * 0.40);
              const sy = sc * (0.68 + ((seed * 0.732050) % 1.0) * 0.44);
              const sz = sc * (0.82 + ((seed * 0.236067) % 1.0) * 0.40);
              dummy.scale.set(sx, sy, sz);
            } else {
              dummy.scale.setScalar(sc);
            }
            dummy.updateMatrix();
            im.setMatrixAt(i, dummy.matrix);
          }
          im.instanceMatrix.needsUpdate = true;
          floraGroup.add(im);
          createdInstanced.push(im);
          createdResources.push(geometry, material);
        }
      },
      undefined,
      (err) => {
        console.warn(`Flora GLB load failed (${species}):`, err);
      }
    );
  }

  return {
    dispose() {
      disposed = true;
      draco.dispose();
      for (const im of createdInstanced) {
        floraGroup.remove(im);
        im.dispose();
      }
      for (const res of createdResources) {
        if (res && typeof res.dispose === "function") res.dispose();
      }
    },
  };
}
