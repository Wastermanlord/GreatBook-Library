#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

SKIP_ANDROID=0
SKIP_LINUX=0
SKIP_WINDOWS=0
DRY_RUN=0

for arg in "$@"; do
  case "$arg" in
    --skip-android) SKIP_ANDROID=1 ;;
    --skip-linux) SKIP_LINUX=1 ;;
    --skip-windows) SKIP_WINDOWS=1 ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help)
      echo "Uso: $(basename "$0") [--skip-android] [--skip-linux] [--skip-windows] [--dry-run]"
      echo "Ejecuta en secuencia estricta: Android (.apk) -> Linux (binario + .AppImage) -> Windows (.exe portable)."
      exit 0
      ;;
    *)
      echo "Opción no reconocida: $arg" >&2
      exit 1
      ;;
  esac
done

if [[ ! -t 1 && -z "${GREATBOOK_BUILD_IN_KONSOLE:-}" ]] && command -v konsole >/dev/null 2>&1; then
  exec konsole --hold --workdir "$ROOT_DIR" -e env GREATBOOK_BUILD_IN_KONSOLE=1 bash "$SCRIPT_DIR/build-all.sh" "$@"
fi

export GREATBOOK_BUILD_IN_KONSOLE=1
cd "$ROOT_DIR"

START_EPOCH="$(date +%s)"

verify_artifact() {
  local path="$1"
  local label="$2"
  local started_at="$3"
  if [[ ! -f "$path" || ! -s "$path" ]]; then
    echo "Error: no se encontró el artefacto esperado ($label): $path" >&2
    exit 1
  fi
  local mtime
  mtime="$(stat -c %Y "$path" 2>/dev/null || echo 0)"
  if [[ "$mtime" -lt "$started_at" ]]; then
    echo "Aviso: $label ($path) tiene fecha anterior a este paso; verifica la salida de compilación." >&2
  fi
  local size_h
  size_h="$(du -h "$path" | awk '{print $1}')"
  echo "OK -> $label ($size_h): $path"
}

run_stage() {
  local label="$1"
  local script_path="$2"
  shift 2
  local step_start
  step_start="$(date +%s)"

  echo ""
  echo "============================================================"
  echo "Iniciando etapa: $label"
  echo "Script: $script_path"
  echo "============================================================"

  if [[ ! -f "$script_path" ]]; then
    echo "Error: no existe el script $script_path" >&2
    exit 1
  fi

  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] bash \"$script_path\""
  else
    bash "$script_path"
  fi

  if [[ "$DRY_RUN" -eq 0 ]]; then
    while [[ $# -ge 2 ]]; do
      verify_artifact "$1" "$2" "$step_start"
      shift 2
    done
  fi

  local elapsed=$(( $(date +%s) - step_start ))
  echo "Etapa completada en ${elapsed}s: $label"
}

if [[ "$SKIP_ANDROID" -eq 0 ]]; then
  run_stage \
    "1/3 Android (APK firmado)" \
    "$ROOT_DIR/build.android.sh" \
    "$ROOT_DIR/GreatBook-Library-Android.apk" "APK Android"
fi

if [[ "$SKIP_LINUX" -eq 0 ]]; then
  run_stage \
    "2/3 Linux (Binario + AppImage)" \
    "$ROOT_DIR/build-linux.sh" \
    "$ROOT_DIR/GreatBook-Library-Linux" "Binario Linux" \
    "$ROOT_DIR/GreatBook-Library-Linux.AppImage" "AppImage Linux"
fi

if [[ "$SKIP_WINDOWS" -eq 0 ]]; then
  run_stage \
    "3/3 Windows (.exe portable)" \
    "$ROOT_DIR/build-windows.sh" \
    "$ROOT_DIR/GreatBook-Library-Windows-Portable.exe" "Portable Windows (.exe)"
fi

TOTAL_ELAPSED=$(( $(date +%s) - START_EPOCH ))
echo ""
echo "============================================================"
echo "Build global finalizado correctamente en ${TOTAL_ELAPSED}s."
echo "Artefactos disponibles en $ROOT_DIR:"
for artifact in \
  "$ROOT_DIR/GreatBook-Library-Android.apk" \
  "$ROOT_DIR/GreatBook-Library-Linux" \
  "$ROOT_DIR/GreatBook-Library-Linux.AppImage" \
  "$ROOT_DIR/GreatBook-Library-Windows-Portable.exe"; do
  if [[ -f "$artifact" ]]; then
    echo " - $(basename "$artifact") ($(du -h "$artifact" | awk '{print $1}'))"
  fi
done
echo "============================================================"
