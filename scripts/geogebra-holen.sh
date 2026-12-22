#!/usr/bin/env bash
# Holt GeoGebra (Math Apps Bundle, frei für nicht-kommerzielle Nutzung, https://www.geogebra.org/license) in einem
# festen Stand nach client/public/geogebra/app/<stand>/ (Muster aus scripts/eingebettet.list), damit Lernende GeoGebra vom eigenen Server laden und nichts an
# geogebra.org geht (Konzept 8a.6). Gebraucht werden nur deployggb.js, die 3D-fähige Oberfläche (web3d) und css.
#   scripts/geogebra-holen.sh                  Stand aus scripts/geogebra.ref
#   GEOGEBRA_ZIP=/pfad/bundle.zip …            aus einer schon geladenen Datei
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REF="$(tr -d '[:space:]' < "$ROOT/scripts/geogebra.ref")"
APP="$ROOT/client/public/geogebra/app"
STAND="$(basename "$REF" | sed 's/^geogebra-math-apps-bundle-//')"
DEST="$APP/$STAND"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

ZIP="${GEOGEBRA_ZIP:-}"
if [[ -z "$ZIP" ]]; then
  ZIP="$TMP/bundle.zip"
  curl -fsSL --retry 3 -o "$ZIP" "https://download.geogebra.org/installers/$REF.zip"
fi
( cd "$TMP" && unzip -q "$ZIP" 'GeoGebra/deployggb.js' 'GeoGebra/HTML5/5.0/web3d/*' 'GeoGebra/HTML5/5.0/css/*' 'README.txt' )
rm -rf "$APP"
mkdir -p "$DEST"
cp -r "$TMP/GeoGebra/deployggb.js" "$TMP/GeoGebra/HTML5" "$DEST/"
cp "$TMP/README.txt" "$DEST/LIZENZ-GEOGEBRA.txt"
echo "$REF" > "$DEST/REF"
echo "$STAND" > "$APP/STAND"
echo "GeoGebra $REF -> $DEST ($(du -sh "$DEST" | cut -f1))"
