#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [[ ! -t 1 && -z "${GREATBOOK_BUILD_IN_KONSOLE:-}" ]] && command -v konsole >/dev/null 2>&1; then
  exec konsole --workdir "$ROOT_DIR" -e env GREATBOOK_BUILD_IN_KONSOLE=1 bash "$ROOT_DIR/build.android.sh"
fi
cd "$ROOT_DIR"

command -v java >/dev/null || { echo "No se encontró Java/JDK." >&2; exit 1; }
command -v adb >/dev/null || echo "Aviso: adb no está disponible; la compilación puede continuar." 

echo "[1/5] Compilando frontend..."
npm run build:web

if [[ ! -d rust/gen/android ]]; then
  echo "[2/5] Inicializando proyecto Android de Tauri..."
  npx tauri android init --config rust/tauri.conf.json
else
  echo "[2/5] Proyecto Android de Tauri ya inicializado."
fi

# Tauri genera los recursos Android desde el icono de marca. Esto evita que
# una inicialización limpia vuelva a instalar el icono genérico de Android.
npx tauri icon app/logo.png --output rust/icons --ios-color '#000000' >/dev/null

echo "[3/5] Compilando APK..."
ANDROID_TARGET="${ANDROID_TARGET:-aarch64}"
if [[ "$ANDROID_TARGET" == "all" ]]; then
  npx tauri android build --apk --config rust/tauri.conf.json
else
  npx tauri android build --apk --config rust/tauri.conf.json --target "$ANDROID_TARGET"
fi

APK="$(find "$ROOT_DIR/rust/gen/android" -type f -name '*.apk' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-)"
if [[ -z "$APK" || ! -f "$APK" ]]; then
  echo "No se encontró ningún APK generado dentro de rust/gen/android." >&2
  exit 1
fi

DEST="$ROOT_DIR/GreatBook-Library-Android.apk"
ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS_DIR="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d -printf '%f %p\n' 2>/dev/null | sort -V | tail -1 | cut -d' ' -f2-)"
APKSIGNER="$BUILD_TOOLS_DIR/apksigner"
ZIPALIGN="$BUILD_TOOLS_DIR/zipalign"
KEYTOOL="$(command -v keytool || true)"
KEYSTORE="${HOME}/.android/debug.keystore"
ALIGNED="$ROOT_DIR/.GreatBook-Library-aligned.apk"

if [[ ! -x "$APKSIGNER" || ! -x "$ZIPALIGN" ]]; then
  echo "No se encontraron apksigner/zipalign en $ANDROID_HOME/build-tools." >&2
  exit 1
fi
if [[ -z "$KEYTOOL" ]]; then
  echo "No se encontró keytool; instala un JDK para firmar el APK." >&2
  exit 1
fi

mkdir -p "$(dirname "$KEYSTORE")"
if [[ ! -f "$KEYSTORE" ]]; then
  echo "Generando keystore de depuración Android..."
  "$KEYTOOL" -genkeypair -v -keystore "$KEYSTORE" -storepass android \
    -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 \
    -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
fi

echo "[4/5] Alineando y firmando APK..."
rm -f -- "$ALIGNED" "$DEST"
"$ZIPALIGN" -p -f 4 "$APK" "$ALIGNED"
"$APKSIGNER" sign --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --v4-signing-enabled false --out "$DEST" "$ALIGNED"
rm -f -- "$ALIGNED"
"$APKSIGNER" verify --verbose "$DEST" >/dev/null
echo "APK firmado y verificado: $DEST"
