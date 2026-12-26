#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
PORT="${PORT:-4321}"
URL="http://127.0.0.1:${PORT}"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js no está instalado o no se encuentra en el PATH."
  exit 1
fi

CURRENT_SIG="$(
  node -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const dir = process.argv[1];
    console.log(["server.ts","library.ts","writer.ts","release.ts"].map(f => {
      try { return String(Math.floor(fs.statSync(path.join(dir, f)).mtimeMs)); } catch { return "0"; }
    }).join(":"));
  ' "$SCRIPT_DIR"
)"

if command -v curl >/dev/null 2>&1 && curl -fsS --max-time 1 "${URL}/api/library" >/dev/null 2>&1; then
  HEALTH_JSON="$(curl -fsS --max-time 1 "${URL}/api/health" 2>/dev/null || true)"
  RUNNING_SIG="$(printf '%s' "$HEALTH_JSON" | node -e 'try{const j=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(j.signature||"")}catch{console.log("")}')"
  RUNNING_PID="$(printf '%s' "$HEALTH_JSON" | node -e 'try{const j=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(j.pid||"")}catch{console.log("")}')"

  if [[ -n "$RUNNING_SIG" && "$RUNNING_SIG" == "$CURRENT_SIG" ]]; then
    echo "GreatBook Estudio de Autor ya está activo y actualizado en ${URL}"
    if command -v xdg-open >/dev/null 2>&1; then
      xdg-open "${URL}" >/dev/null 2>&1 &
    fi
    exit 0
  fi

  echo "Actualizando servidor de Estudio de Autor en puerto ${PORT}..."
  if [[ -n "$RUNNING_PID" ]]; then
    kill "$RUNNING_PID" >/dev/null 2>&1 || true
  elif command -v fuser >/dev/null 2>&1; then
    fuser -k "${PORT}/tcp" >/dev/null 2>&1 || true
  else
    pkill -f "tools/server\\.ts" >/dev/null 2>&1 || true
  fi
  sleep 0.5
fi

cd "$ROOT_DIR"
exec node --experimental-strip-types "$SCRIPT_DIR/server.ts" "$@"
