#!/usr/bin/env bash
# Build a branded macOS DMG (background + Applications link, QymCAD-style).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="Gerber Expose"
VERSION="$(node -p "require('$ROOT/package.json').version")"
ARCH="$(uname -m)"
case "$ARCH" in
  arm64) ARCH_LABEL="aarch64" ;;
  x86_64) ARCH_LABEL="x64" ;;
  *) ARCH_LABEL="$ARCH" ;;
esac

OUT_DIR="$ROOT/dist-install"
APP_SRC="$ROOT/src-tauri/target/release/bundle/macos/${APP_NAME}.app"
BG="$ROOT/installer/dmg-background.png"
SETTINGS="$ROOT/installer/dmgbuild-settings.py"
VENV_PY="$ROOT/.venv-dmg/bin/python"
DMG_FINAL="$OUT_DIR/${APP_NAME}_${VERSION}_${ARCH_LABEL}.dmg"

if [[ ! -d "$APP_SRC" ]]; then
  echo "Missing $APP_SRC — run: npm run build:app" >&2
  exit 1
fi
if [[ ! -f "$BG" ]]; then
  echo "Missing $BG" >&2
  exit 1
fi
if [[ ! -x "$VENV_PY" ]]; then
  python3 -m venv "$ROOT/.venv-dmg"
  "$ROOT/.venv-dmg/bin/pip" install -q dmgbuild pyobjc-framework-Quartz
fi
# Ensure Quartz is present so badge_icon can run (otherwise volume icon is skipped).
"$VENV_PY" -c "from dmgbuild import badge" 2>/dev/null \
  || "$ROOT/.venv-dmg/bin/pip" install -q pyobjc-framework-Quartz

# Match QymCAD: CFBundleIconFile without .icns extension.
/usr/libexec/PlistBuddy -c 'Set :CFBundleIconFile icon' \
  "$APP_SRC/Contents/Info.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c 'Add :CFBundleIconFile string icon' \
  "$APP_SRC/Contents/Info.plist"

mkdir -p "$OUT_DIR"
rm -f "$OUT_DIR/${APP_NAME}.dmg" "$DMG_FINAL"
# Keep a fresh .app copy next to the DMG for quick launches.
rm -rf "$OUT_DIR/${APP_NAME}.app"
cp -R "$APP_SRC" "$OUT_DIR/${APP_NAME}.app"

# Detach any previous mounts so we can overwrite cleanly.
for vol in "/Volumes/${APP_NAME}" "/Volumes/${APP_NAME} 1"; do
  [[ -d "$vol" ]] && hdiutil detach "$vol" -quiet 2>/dev/null || true
done

"$VENV_PY" -m dmgbuild -s "$SETTINGS" "$APP_NAME" "$OUT_DIR/${APP_NAME}.dmg"
mv "$OUT_DIR/${APP_NAME}.dmg" "$DMG_FINAL"

# Custom icon on the .dmg file itself (otherwise Finder shows the generic disk).
ICNS="$ROOT/src-tauri/icons/icon.icns"
if [[ -f "$ICNS" ]]; then
  swift -e "
import AppKit
let dmg = \"$DMG_FINAL\"
let icns = \"$ICNS\"
guard let image = NSImage(contentsOfFile: icns) else { fatalError(\"no icns\") }
NSWorkspace.shared.setIcon(image, forFile: dmg, options: [])
"
fi

echo "DMG ready: $DMG_FINAL"
open -R "$DMG_FINAL"
