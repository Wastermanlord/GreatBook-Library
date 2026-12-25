#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [[ ! -t 1 && -z "${GREATBOOK_BUILD_IN_KONSOLE:-}" ]] && command -v konsole >/dev/null 2>&1; then
  exec konsole --workdir "$ROOT_DIR" -e env GREATBOOK_BUILD_IN_KONSOLE=1 bash "$ROOT_DIR/build-windows.sh"
fi
cd "$ROOT_DIR"

HOST_TARGET="$(rustc -vV | awk '/^host: / {print $2}')"
if [[ "$HOST_TARGET" == *windows* ]]; then
  TARGET="$HOST_TARGET"
else
  TARGET="${TAURI_WINDOWS_TARGET:-x86_64-pc-windows-gnu}"
fi

if ! rustup target list --installed | grep -Fxq "$TARGET"; then
  echo "Falta el target de Rust: $TARGET"
  echo "Instálalo con: rustup target add $TARGET"
  exit 1
fi

echo "[1/3] Compilando frontend..."
npm run build:web
echo "[2/3] Compilando Tauri para $TARGET..."
npx tauri build --config rust/tauri.conf.json --target "$TARGET" --no-bundle

SOURCE="rust/target/$TARGET/release/greatbook_library"
[[ "$TARGET" == *windows* ]] && SOURCE+=".exe"
if [[ ! -f "$SOURCE" ]]; then
  echo "No se encontró el ejecutable generado: $SOURCE" >&2
  exit 1
fi

DEST="$ROOT_DIR/GreatBook-Library-Windows-Portable.exe"
cp -- "$SOURCE" "$DEST"
echo "[3/3] Ejecutable portable creado en la raíz: $DEST"
