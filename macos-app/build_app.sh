#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BUILD_DIR="$SCRIPT_DIR/build"
APP_BUNDLE="$BUILD_DIR/w planet.app"
CONTENTS_DIR="$APP_BUNDLE/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RES_DIR="$CONTENTS_DIR/Resources"
APP_RES_DIR="$RES_DIR/app"
ICONSET_DIR="$BUILD_DIR/AppIcon.iconset"
MAKE_ICON_BIN="$BUILD_DIR/make_icon"

INSTALL_DESKTOP=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --install-desktop)
      INSTALL_DESKTOP=true
      shift
      ;;
    *)
      echo "Uso: $(basename "$0") [--install-desktop]" >&2
      exit 2
      ;;
  esac
done

rm -rf "$APP_BUNDLE" "$ICONSET_DIR" "$MAKE_ICON_BIN"
mkdir -p "$MACOS_DIR" "$RES_DIR" "$APP_RES_DIR" "$ICONSET_DIR"

echo "1/5 Generazione icona AppIcon.icns..."
clang -O2 -fobjc-arc -target arm64-apple-macosx14.0 -framework Cocoa \
  "$SCRIPT_DIR/make_icon.m" -o "$MAKE_ICON_BIN"
if [[ -f "$SCRIPT_DIR/AppIcon_1024.png" ]]; then
  "$MAKE_ICON_BIN" "$ICONSET_DIR" "$SCRIPT_DIR/AppIcon_1024.png"
else
  "$MAKE_ICON_BIN" "$ICONSET_DIR"
fi

if ! (command -v iconutil >/dev/null 2>&1 && iconutil -c icns "$ICONSET_DIR" -o "$RES_DIR/AppIcon.icns" 2>/dev/null); then
  PYTHON_BIN="$HOME/.local/bin/python3"
  [[ -x "$PYTHON_BIN" ]] || PYTHON_BIN="$(command -v python3)"
  "$PYTHON_BIN" - "$ICONSET_DIR" "$RES_DIR/AppIcon.icns" <<'PYEOF'
import pathlib, struct, sys

iconset_dir = pathlib.Path(sys.argv[1])
out_icns = pathlib.Path(sys.argv[2])
mapping = [
    ("icp4", "icon_16x16.png"),
    ("ic11", "icon_16x16@2x.png"),
    ("icp5", "icon_32x32.png"),
    ("ic12", "icon_32x32@2x.png"),
    ("ic07", "icon_128x128.png"),
    ("ic13", "icon_128x128@2x.png"),
    ("ic08", "icon_256x256.png"),
    ("ic14", "icon_256x256@2x.png"),
    ("ic09", "icon_512x512.png"),
    ("ic10", "icon_512x512@2x.png"),
]
chunks = bytearray()
for ostype, filename in mapping:
    data = (iconset_dir / filename).read_bytes()
    chunks.extend(ostype.encode("ascii"))
    chunks.extend(struct.pack(">I", 8 + len(data)))
    chunks.extend(data)
out_icns.write_bytes(b"icns" + struct.pack(">I", 8 + len(chunks)) + bytes(chunks))
PYEOF
fi

echo "2/5 Copia risorse Python e frontend Three.js offline..."
cp -R "$ROOT_DIR/server" "$APP_RES_DIR/server"
cp -R "$ROOT_DIR/web" "$APP_RES_DIR/web"
find "$APP_RES_DIR" -name "__pycache__" -type d -exec rm -rf {} +
rm -rf "$APP_RES_DIR/server/tests" "$APP_RES_DIR/web/tests"

echo "3/5 Compilazione binario nativo arm64..."
clang -O2 -fobjc-arc \
  -target arm64-apple-macosx14.0 \
  -framework Cocoa \
  -framework WebKit \
  "$SCRIPT_DIR/main.m" \
  -o "$MACOS_DIR/primordial-planet"

echo "4/5 Configurazione Info.plist..."
cp "$SCRIPT_DIR/Info.plist" "$CONTENTS_DIR/Info.plist"
chmod +x "$MACOS_DIR/primordial-planet"

echo "5/5 Firma ad-hoc bundle..."
codesign --force --deep --sign - "$APP_BUNDLE"
echo "Build completata: $APP_BUNDLE"

if [[ "$INSTALL_DESKTOP" == "true" ]]; then
  DEST_APP="$HOME/Desktop/w planet.app"
  PRESERVED_ICON=""
  if [[ -f "$DEST_APP/Contents/Resources/AppIcon.icns" ]]; then
    PRESERVED_ICON="$(mktemp -t wplanet_appicon.XXXXXX)"
    cp "$DEST_APP/Contents/Resources/AppIcon.icns" "$PRESERVED_ICON"
  fi
  rm -rf "$DEST_APP"
  cp -R "$APP_BUNDLE" "$DEST_APP"
  if [[ -n "$PRESERVED_ICON" && -f "$PRESERVED_ICON" ]]; then
    cp "$PRESERVED_ICON" "$DEST_APP/Contents/Resources/AppIcon.icns"
    rm -f "$PRESERVED_ICON"
  fi
  codesign --force --deep --sign - "$DEST_APP"
  touch "$DEST_APP" "$DEST_APP/Contents/Info.plist"
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST_APP" >/dev/null 2>&1 || true
  echo "Installata sulla Scrivania: $DEST_APP"
fi
