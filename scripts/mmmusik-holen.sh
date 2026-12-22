#!/usr/bin/env bash
# Holt mmmusik (lasjoh-toho/mmmusik, Bildungslizenz wie in LICENSE.md, Aufnahmen CC BY 3.0) in einem festen Stand nach
# client/public/mmmusik/<stand>/ (Muster aus scripts/eingebettet.list), damit es vom Collegare-Server läuft statt von GitHub Pages (Wunsch Jo vom 22. Dezember 2026).
# Schriften (Google Fonts) und VexFlow (jsDelivr) holt das Skript dazu und biegt die Verweise auf den eigenen Server um,
# damit beim Spielen nichts an fremde Server geht. Klappt das nicht, bleiben die alten Verweise (mit Warnung).
#   scripts/mmmusik-holen.sh                  Stand aus scripts/mmmusik.ref
#   scripts/mmmusik-holen.sh <commit>         anderer Stand
#   MMMUSIK_SRC=/pfad/zum/repo …              aus einem vorhandenen Ordner statt von GitHub
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REF="${1:-$(tr -d '[:space:]' < "$ROOT/scripts/mmmusik.ref")}"
APP="$ROOT/client/public/mmmusik"
STAND="${REF:0:12}"
DEST="$APP/$STAND"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

if [[ -n "${MMMUSIK_SRC:-}" ]]; then
  SRC="$MMMUSIK_SRC"
else
  git -C "$TMP" init -q src
  git -C "$TMP/src" fetch -q --depth 1 https://github.com/lasjoh-toho/mmmusik "$REF"
  git -C "$TMP/src" checkout -q FETCH_HEAD
  SRC="$TMP/src"
fi

rm -rf "$APP"
mkdir -p "$DEST"
for f in index.html Midi.html LICENSE.md README.md samples songs vendor; do
  [[ -e "$SRC/$f" ]] && cp -r "$SRC/$f" "$DEST/"
done

# VexFlow (Notensatz, MIT) aus dem npm-Verzeichnis statt von jsDelivr
VEX_URL="$(grep -oE 'https://cdn\.jsdelivr\.net/npm/vexflow@[0-9.]+/build/cjs/vexflow\.js' "$DEST/index.html" | head -1 || true)"
if [[ -n "$VEX_URL" ]]; then
  VER="$(sed -E 's#.*vexflow@([0-9.]+)/.*#\1#' <<< "$VEX_URL")"
  if curl -fsSL --retry 3 -o "$TMP/vexflow.tgz" "https://registry.npmjs.org/vexflow/-/vexflow-$VER.tgz" && tar -xzf "$TMP/vexflow.tgz" -C "$TMP" package/build/cjs/vexflow.js; then
    mkdir -p "$DEST/vendor/vexflow"
    cp "$TMP/package/build/cjs/vexflow.js" "$DEST/vendor/vexflow/vexflow.js"
    sed -i "s#$VEX_URL#vendor/vexflow/vexflow.js#g" "$DEST/index.html"
  else
    echo "Warnung: VexFlow nicht geholt, die Notenansicht lädt es weiter von jsDelivr" >&2
  fi
fi

# Google Fonts: CSS mit woff2 holen, Dateien ablegen, Verweise umschreiben
FONT_URL="$(grep -oE 'https://fonts\.googleapis\.com/css2\?[^"]+' "$DEST/index.html" | head -1 || true)"
if [[ -n "$FONT_URL" ]]; then
  UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
  if curl -fsSL --retry 3 -A "$UA" -o "$TMP/fonts.css" "${FONT_URL//&amp;/&}"; then
    mkdir -p "$DEST/vendor/fonts"
    ok=1
    while read -r u; do
      n="$(basename "$u")"
      curl -fsSL --retry 3 -o "$DEST/vendor/fonts/$n" "$u" || { ok=0; break; }
      sed -i "s#$u#$n#g" "$TMP/fonts.css"
    done < <(grep -oE 'https://fonts\.gstatic\.com/[^)]+' "$TMP/fonts.css" | sort -u)
    if [[ $ok == 1 ]]; then
      cp "$TMP/fonts.css" "$DEST/vendor/fonts/fonts.css"
      python3 - "$DEST/index.html" "$FONT_URL" <<'PY'
import sys
p, url = sys.argv[1], sys.argv[2]
s = open(p, encoding='utf-8').read()
s = s.replace('<link rel="preconnect" href="https://fonts.googleapis.com">', '')
s = s.replace('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>', '')
s = s.replace(url, 'vendor/fonts/fonts.css')
open(p, 'w', encoding='utf-8').write(s)
PY
    else
      echo "Warnung: Schriften nicht vollständig geholt, mmmusik lädt sie weiter von Google Fonts" >&2
      rm -rf "$DEST/vendor/fonts"
    fi
  else
    echo "Warnung: Google Fonts nicht erreichbar, mmmusik lädt die Schriften weiter von dort" >&2
  fi
fi
echo "$REF" > "$DEST/REF"
echo "$STAND" > "$APP/STAND"
# /mmmusik/ leitet auf den aktuellen Stand weiter; nur diese kleine Seite fragt der Browser jedes Mal nach
cat > "$APP/index.html" <<HTML
<!doctype html>
<meta charset="utf-8">
<title>mmmusik</title>
<meta http-equiv="refresh" content="0; url=./$STAND/">
<script>location.replace('./$STAND/' + location.search + location.hash);</script>
<a href="./$STAND/">mmmusik öffnen</a>
HTML
echo "mmmusik $REF -> $DEST ($(du -sh "$DEST" | cut -f1))"
