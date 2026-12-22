#!/usr/bin/env bash
# Baut das Release-Paket für die VM (ohne Docker): Server, Projektoberfläche, Office-Editoren, Node 22.
#   scripts/build-release.sh <version> [node-version]
# Voraussetzung: pnpm, Node 22, OnlyOffice-Dateien in web/public/v9.3.1-1 (scripts/onlyoffice-assets.sh 9.3.1 1).
set -euo pipefail
VERSION="${1:?Version angeben, z. B. 0.1.0}"
NODE_VERSION="${2:-22.12.0}"
BASE="${COLLEGARE_BASE_PATH:-/collegare}"
OO_ROOT="${COLLEGARE_OO_ROOT:-v9.3.1-1}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist-release"
PKG="collegare-$VERSION"
STAGE="$OUT/$PKG"

rm -rf "$STAGE" && mkdir -p "$STAGE"
[ -d "$ROOT/web/public/$OO_ROOT" ] || { echo "OnlyOffice-Dateien fehlen: scripts/onlyoffice-assets.sh 9.3.1 1" >&2; exit 1; }

echo "== Server"
( cd "$ROOT/server" && pnpm install --frozen-lockfile && pnpm test && pnpm build )
mkdir -p "$STAGE/server"
cp -r "$ROOT/server/dist" "$ROOT/server/package.json" "$ROOT/server/pnpm-lock.yaml" "$STAGE/server/"
cp "$ROOT/server/.env.example" "$STAGE/server/env.example"
# nur Laufzeit-Abhängigkeiten, flach, ohne SQLite (natives Modul, im Betrieb MariaDB)
( cd "$STAGE/server" && pnpm install --prod --frozen-lockfile --no-optional --config.node-linker=hoisted --ignore-scripts )

echo "== Projektoberfläche"
# Pinnwand-Modul (mod_pinnwand, fester Stand aus scripts/pinnwand.ref)
[[ -f "$ROOT/client/public/pinnwand/mod/pinnwand/strings.json" ]] || "$ROOT/scripts/pinnwand-holen.sh"
# Folien-Oberfläche aus Bento (fester Stand aus scripts/bento.ref, braucht npm)
[[ -f "$ROOT/client/public/bento/Bento_Slides.bento.html" ]] || "$ROOT/scripts/bento-holen.sh"
# Eingebettete Apps (GeoGebra, mmmusik, …) aus scripts/eingebettet.list, je in einem Ordner mit ihrem Stand
EMBEDS=()
while read -r name pfad holen; do
  [[ -z "$name" || "$name" == \#* ]] && continue
  st="$ROOT/client/public/$pfad/STAND"
  { [[ -f "$st" ]] && [[ -d "$ROOT/client/public/$pfad/$(cat "$st")" ]]; } || "$ROOT/$holen"
  stand="$(tr -d '[:space:]' < "$st")"
  [[ "$stand" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "Ungültiger Stand für $name: $stand" >&2; exit 1; }
  EMBEDS+=("$name $pfad $stand")
done < "$ROOT/scripts/eingebettet.list"
( cd "$ROOT/client" && pnpm install --frozen-lockfile && NEXT_PUBLIC_BASE_PATH="$BASE" NEXT_PUBLIC_API_URL= npx next build )
cp -r "$ROOT/client/out" "$STAGE/client"
# Liste für den Server (Browser-Cache ein Jahr unter <pfad>/<stand>/) und für `collegare aktualisieren`
printf '%s\n' "${EMBEDS[@]}" > "$STAGE/client/eingebettet.txt"

echo "== Office-Editoren"
( cd "$ROOT/web" && pnpm install --frozen-lockfile && NEXT_PUBLIC_BASE_PATH="$BASE/office" NEXT_PUBLIC_APP_ROOT="$BASE/office/$OO_ROOT" NEXT_PUBLIC_COLLAB_URL= NEXT_PUBLIC_COLLAB_PATH="$BASE/socket.io" npx next build )
cp -r "$ROOT/web/out" "$STAGE/office"

echo "== Node $NODE_VERSION"
curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz" -o "$OUT/node.tar.xz"
mkdir -p "$STAGE/node" && tar -xJf "$OUT/node.tar.xz" -C "$STAGE/node" --strip-components=1 && rm "$OUT/node.tar.xz"
rm -rf "$STAGE/node/include" "$STAGE/node/share"

echo "== Installer"
cp "$ROOT/packaging/install.sh" "$STAGE/install.sh" && chmod +x "$STAGE/install.sh"
cp "$ROOT/packaging/collegare.sh" "$STAGE/collegare.sh" && chmod +x "$STAGE/collegare.sh"
cp "$ROOT/LICENSE" "$ROOT/LIZENZEN.md" "$ROOT/docs/installation.md" "$STAGE/"
echo "$VERSION" > "$STAGE/VERSION"
# Grundlage, die sich selten ändert: gleiche Grundlage = das kleine Update-Paket genügt
printf 'node=%s\noffice=%s\n' "$NODE_VERSION" "$OO_ROOT" > "$STAGE/BASE"

( cd "$OUT" && tar -czf "$PKG-linux-x64.tar.gz" "$PKG" && sha256sum "$PKG-linux-x64.tar.gz" > "$PKG-linux-x64.tar.gz.sha256" )
echo "Fertig: $OUT/$PKG-linux-x64.tar.gz"

# Update-Paket ohne Node und OnlyOffice (Wunsch Jo, 7. Dezember 2026): `collegare aktualisieren` übernimmt beides aus
# der installierten Version, wenn BASE gleich ist, und lädt dann nur wenige MB statt 700 MB
( cd "$OUT" && tar -czf "$PKG-app-linux-x64.tar.gz" --exclude="$PKG/node" --exclude="$PKG/office/$OO_ROOT" "$PKG" \
    && sha256sum "$PKG-app-linux-x64.tar.gz" > "$PKG-app-linux-x64.tar.gz.sha256" && cp "$STAGE/BASE" "$PKG-base.txt" )

# Kern-Paket ohne Node, OnlyOffice und eingebettete Apps (Wunsch Jo, 22. Dezember 2026): jede eingebettete App liegt
# als eigenes Paket bei, `collegare aktualisieren` lädt es nur, wenn die installierte Version diesen Stand nicht hat.
# Das App-Paket oben bleibt für ältere Versionen von `collegare aktualisieren`, die das Kern-Paket nicht kennen.
EXCL=(--exclude="$PKG/node" --exclude="$PKG/office/$OO_ROOT")
for e in "${EMBEDS[@]}"; do
  read -r name pfad stand <<< "$e"
  EXCL+=(--exclude="$PKG/client/$pfad/$stand")
  ( cd "$STAGE" && tar -czf "$OUT/$PKG-eingebettet-$name.tar.gz" "client/$pfad/$stand" )
  ( cd "$OUT" && sha256sum "$PKG-eingebettet-$name.tar.gz" > "$PKG-eingebettet-$name.tar.gz.sha256" )
done
( cd "$OUT" && tar -czf "$PKG-kern-linux-x64.tar.gz" "${EXCL[@]}" "$PKG" \
    && sha256sum "$PKG-kern-linux-x64.tar.gz" > "$PKG-kern-linux-x64.tar.gz.sha256" )
ls -la "$OUT"/*.tar.gz
echo "Update-Paket: $OUT/$PKG-app-linux-x64.tar.gz"
