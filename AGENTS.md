# Primordial Planet — Repository Rules

- **No auto-install Desktop app**: do NOT run `./macos-app/build_app.sh --install-desktop` or overwrite `/Users/luigisorace/Desktop/Primordial Planet.app` unless **wasdelo** explicitly requests updating the Desktop app. Iterate and test inside this repo and via `:4325`.
- **Second Brain strictly read-only**: never create, modify, or delete files inside `/Users/luigisorace/Desktop/Second Brain`.
- **Custom GLB override & offline bundle**: `/Users/luigisorace/Desktop/Dinosauri GLB` overrides bundled `web/assets/models/*.glb` (which are git-ignored) via `GET /api/models`. Keep frontend dependencies 100% offline in `web/vendor/`.
- **Three.js `0.170.0` GLB & GLSL invariants**:
  - Prefix all GLSL variables injected into `MeshStandardMaterial.onBeforeCompile` with `elden` (e.g., `eldenRadiance`) so they never shadow Three.js built-ins (`vec3 radiance`).
  - Clone `.glb` scenes with `SkeletonUtils.clone`, strip horizontal root drift on root tracks, and run `mesh.skeleton.update()` + `mesh.applyBoneTransform()` before measuring bounds or medial spine frames.
- **Verification**: run `node --test web/tests/*.mjs` and `python3 -m unittest discover -t . -s server/tests -v` after changes.
