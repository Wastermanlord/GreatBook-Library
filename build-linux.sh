#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [[ ! -t 1 && -z "${GREATBOOK_BUILD_IN_KONSOLE:-}" ]] && command -v konsole >/dev/null 2>&1; then
  exec konsole --workdir "$ROOT_DIR" -e env GREATBOOK_BUILD_IN_KONSOLE=1 bash "$ROOT_DIR/build-linux.sh"
fi
cd "$ROOT_DIR"

echo "[1/3] Compilando frontend..."
npm run build:web
echo "[2/3] Compilando Tauri para Linux..."
npx tauri build --config rust/tauri.conf.json --no-bundle

SOURCE="$ROOT_DIR/rust/target/release/greatbook_library"
if [[ ! -f "$SOURCE" ]]; then
  echo "No se encontró el ejecutable generado: $SOURCE" >&2
  exit 1
fi

DEST="$ROOT_DIR/GreatBook-Library-Linux"
cp -- "$SOURCE" "$DEST"
chmod +x "$DEST"
echo "[3/3] Ejecutable creado: $DEST"
