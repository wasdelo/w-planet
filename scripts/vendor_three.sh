#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CACHE_DIR="$ROOT_DIR/.npm-cache"
VENDOR_DIR="$ROOT_DIR/web/vendor"
NODE_SHIM_DIR="$ROOT_DIR/node_modules/three"

mkdir -p "$CACHE_DIR" "$VENDOR_DIR/jsm" "$NODE_SHIM_DIR"

TARBALL="$(find "$CACHE_DIR" -maxdepth 1 -name 'three-0.170.0*.tgz' | head -n 1 || true)"
if [[ -z "$TARBALL" ]]; then
  npm pack three@0.170.0 --pack-destination "$CACHE_DIR"
  TARBALL="$(find "$CACHE_DIR" -maxdepth 1 -name 'three-0.170.0*.tgz' | head -n 1)"
fi

TMP_EXTRACT="$CACHE_DIR/extract"
rm -rf "$TMP_EXTRACT"
mkdir -p "$TMP_EXTRACT"
tar -xzf "$TARBALL" -C "$TMP_EXTRACT"

PKG="$TMP_EXTRACT/package"
cp "$PKG/build/three.module.min.js" "$VENDOR_DIR/three.module.min.js"

rm -rf "$VENDOR_DIR/jsm"
mkdir -p "$VENDOR_DIR/jsm"
for sub in controls postprocessing shaders utils lines; do
  if [[ -d "$PKG/examples/jsm/$sub" ]]; then
    cp -R "$PKG/examples/jsm/$sub" "$VENDOR_DIR/jsm/$sub"
  fi
done

mkdir -p "$VENDOR_DIR/jsm/loaders" "$VENDOR_DIR/jsm/libs" "$VENDOR_DIR/draco"
for f in GLTFLoader.js DRACOLoader.js; do
  if [[ -f "$PKG/examples/jsm/loaders/$f" ]]; then
    cp "$PKG/examples/jsm/loaders/$f" "$VENDOR_DIR/jsm/loaders/$f"
  fi
done
if [[ -f "$PKG/examples/jsm/libs/meshopt_decoder.module.js" ]]; then
  cp "$PKG/examples/jsm/libs/meshopt_decoder.module.js" "$VENDOR_DIR/jsm/libs/meshopt_decoder.module.js"
fi
for f in draco_decoder.js draco_decoder.wasm draco_wasm_wrapper.js; do
  if [[ -f "$PKG/examples/jsm/libs/draco/gltf/$f" ]]; then
    cp "$PKG/examples/jsm/libs/draco/gltf/$f" "$VENDOR_DIR/draco/$f"
  fi
done

ln -sfn ../../web/vendor/three.module.min.js "$NODE_SHIM_DIR/three.module.min.js"
ln -sfn ../../web/vendor/jsm "$NODE_SHIM_DIR/jsm"

cat > "$NODE_SHIM_DIR/package.json" <<'JSON'
{
  "name": "three",
  "version": "0.170.0",
  "type": "module",
  "exports": {
    ".": "./three.module.min.js",
    "./addons/*": "./jsm/*"
  }
}
JSON

echo "Vendored three@0.170.0 into $VENDOR_DIR"
