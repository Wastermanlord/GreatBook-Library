#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [[ ! -t 1 && -z "${GREATBOOK_BUILD_IN_KONSOLE:-}" ]] && command -v konsole >/dev/null 2>&1; then
  exec konsole --workdir "$ROOT_DIR" -e env GREATBOOK_BUILD_IN_KONSOLE=1 bash "$ROOT_DIR/build-linux.sh"
fi
cd "$ROOT_DIR"

echo "[1/3] Compilando frontend..."
npm run build:web
echo "[2/3] Compilando Tauri (AppImage) para Linux..."
npx tauri build --config rust/tauri.conf.json --bundles appimage

SOURCE_BIN="$ROOT_DIR/rust/target/release/greatbook_library"
if [[ -f "$SOURCE_BIN" ]]; then
  cp -- "$SOURCE_BIN" "$ROOT_DIR/GreatBook-Library-Linux"
  chmod +x "$ROOT_DIR/GreatBook-Library-Linux"
fi

APPIMAGE="$(find "$ROOT_DIR/rust/target/release/bundle/appimage" -maxdepth 1 -type f -name '*.AppImage' 2>/dev/null | head -n 1)"
if [[ -z "$APPIMAGE" || ! -f "$APPIMAGE" ]]; then
  echo "No se encontró el .AppImage generado en rust/target/release/bundle/appimage." >&2
  exit 1
fi

DEST="$ROOT_DIR/GreatBook-Library-Linux.AppImage"
cp -- "$APPIMAGE" "$DEST"
chmod +x "$DEST"
echo "[3/3] AppImage creado en la raíz: $DEST"
