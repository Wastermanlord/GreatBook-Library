#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

BEFORE="$(du -sh "$ROOT_DIR" | awk '{print $1}')"
echo "Tamaño actual del proyecto: $BEFORE"

if [[ -x "$ROOT_DIR/rust/gen/android/gradlew" ]]; then
  "$ROOT_DIR/rust/gen/android/gradlew" --stop >/dev/null 2>&1 || true
fi

echo "Limpiando cachés y artefactos regenerables..."
rm -rf -- \
  "$ROOT_DIR/rust/target" \
  "$ROOT_DIR/dist" \
  "$ROOT_DIR/rust/gen/android/.gradle" \
  "$ROOT_DIR/rust/gen/android/build" \
  "$ROOT_DIR/rust/gen/android/app/build" \
  "$ROOT_DIR/rust/gen/android/app/src/main/jniLibs"

AFTER="$(du -sh "$ROOT_DIR" | awk '{print $1}')"
echo "Limpieza completada. Tamaño actual: $AFTER (antes: $BEFORE)"
