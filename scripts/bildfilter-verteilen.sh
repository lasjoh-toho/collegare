#!/usr/bin/env bash
# Verteilt den Bildfilter-Kern (einzige Quelle: client/public/bildfilter/bildfilter.js) an Bento und die Pinnwand.
#   scripts/bildfilter-verteilen.sh              Bento in ../bento, Pinnwand in ../moodle-mod_pinnwand
#   BENTO_SRC=… PINNWAND_SRC=… scripts/bildfilter-verteilen.sh
#   scripts/bildfilter-verteilen.sh --pruefen    nur prüfen, ob die Kopien gleich sind (Rückgabe 1, wenn nicht)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/client/public/bildfilter/bildfilter.js"
BENTO="${BENTO_SRC:-$ROOT/../bento}/slides/src/editor/bildfilter.js"
PINNWAND="${PINNWAND_SRC:-$ROOT/../moodle-mod_pinnwand}/js/bildfilter.js"
version() { sed -n '1s/.*Bildfilter-Kern \([0-9.]*\).*/\1/p' "$1"; }
echo "Bildfilter-Kern $(version "$SRC")"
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
