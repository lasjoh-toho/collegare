#!/usr/bin/env bash
# Verteilt den Freistell-Kern (einzige Quelle: client/public/freistellen/freistellen.js) an Bento und die Pinnwand.
#   scripts/freistellen-verteilen.sh              Bento in ../bento, Pinnwand in ../moodle-mod_pinnwand
#   BENTO_SRC=… PINNWAND_SRC=… scripts/freistellen-verteilen.sh
#   scripts/freistellen-verteilen.sh --pruefen    nur prüfen, ob die Kopien gleich sind (Rückgabe 1, wenn nicht)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/client/public/freistellen/freistellen.js"
BENTO="${BENTO_SRC:-$ROOT/../bento}/slides/src/editor/freistellen.js"
PINNWAND="${PINNWAND_SRC:-$ROOT/../moodle-mod_pinnwand}/js/freistellen.js"
version() { sed -n '1s/.*Freistell-Kern \([0-9.]*\).*/\1/p' "$1"; }
echo "Freistell-Kern $(version "$SRC")"
rc=0
for ziel in "$BENTO" "$PINNWAND"; do
  if [[ ! -d "$(dirname "$ziel")" ]]; then echo "  übersprungen (nicht da): $ziel"; continue; fi
  if [[ "${1:-}" == "--pruefen" ]]; then
    if cmp -s "$SRC" "$ziel"; then echo "  gleich: $ziel"; else echo "  ABWEICHEND: $ziel"; rc=1; fi
  else
    cp "$SRC" "$ziel"
    echo "  kopiert: $ziel"
  fi
done
exit $rc
