# Lizenzen in diesem Repository

| Teil | Lizenz | Warum |
|---|---|---|
| Collegare-Kern: `server/`, `client/` (Projektoberfläche: Kanban, Mindmap, Notizen, Einstellungen), `docs/`, `scripts/` | nicht-kommerziell, siehe [`LICENSE`](LICENSE) | eigener Code, gleiche Lizenz wie mod_pinnwand und mod_bento |
| Office-Teil: `web/` | AGPL-3.0, siehe [`web/LICENSE.txt`](web/LICENSE.txt) | Fork von office-website mit den OnlyOffice-Editoren (sdkjs, web-apps, x2t), die unter AGPL-3.0 stehen |
| OnlyOffice-Dateien in `web/public/v*/` (nicht im Repository, per Skript geholt) | AGPL-3.0 mit den Zusatzbedingungen von Ascensio System SIA | Hinweise und Logos von OnlyOffice bleiben unverändert erhalten |
| Folien-Oberfläche aus [Bento](https://github.com/lasjoh-toho/bento) in `client/public/bento/` (nicht im Repository, per `scripts/bento-holen.sh` gebaut) | MIT, siehe `LICENSE-bento` dort | eigenständige Ein-Datei-App; der Kern lädt sie im iframe und spricht sie nur per `postMessage` und über `/api/documents/:id/bento` an |
| GeoGebra (Math Apps Bundle) in `client/public/geogebra/app/` (nicht im Repository, per `scripts/geogebra-holen.sh` geholt) | GeoGebra-Lizenz: frei für nicht-kommerzielle Nutzung, siehe `LIZENZ-GEOGEBRA.txt` dort und https://www.geogebra.org/license | wird vom eigenen Server geladen; der Kern spricht es nur über `client/public/geogebra/editor.html` per `postMessage` an |
| [mmmusik](https://github.com/lasjoh-toho/mmmusik) in `client/public/mmmusik/` (nicht im Repository, per `scripts/mmmusik-holen.sh` geholt) | Bildungslizenz von mmmusik (`LICENSE.md` dort), Aufnahmen CC BY 3.0, VexFlow MIT, Schriften SIL OFL | eigenständige Seite, nur verlinkt |
| PowerPoint-Import `bentoconvert.js` aus mod_bento (ebenda, nur der Umwandlungsteil) | nicht-kommerziell wie der Kern, siehe `LICENSE-bentoconvert.md` | gleicher Rechteinhaber |
| Dokumentenscanner aus Autogra.fi in `client/public/scanner/` (Eckenerkennung, Entzerren, Unschärfe-Warnung) | nicht-kommerziell wie der Kern (Lizenz von Autogra.fi), Sortable.js MIT (`vendor/Sortable.LICENSE`) | gleicher Rechteinhaber; Dateien unverändert bis auf `options.js` (Schalter `dokumentfilter`) und `collegare.js` statt `device.js` |
| Freistell-Kern in `client/public/freistellen/freistellen.js` (Freistellen direkt auf dem Bild, Kontrollrahmen, Fenster mit Abbild der Umgebung) | MIT (Kopf der Datei) | gleicher Rechteinhaber; bewusst MIT, damit Bento (MIT) und die Pinnwand dieselbe Datei nutzen. Einzige Quelle ist diese Datei, `scripts/freistellen-verteilen.sh` kopiert sie in die beiden anderen Repositories |
| Bildfilter-Kern in `client/public/bildfilter/bildfilter.js` (Filter des Layout-Editors für Bento und Pinnwand: Tonwerte, Dither, Raster, Xerox) | MIT (Kopf der Datei) | gleicher Rechteinhaber; bewusst MIT wie der Freistell-Kern. Einzige Quelle ist diese Datei, `scripts/bildfilter-verteilen.sh` kopiert sie in die beiden anderen Repositories |
| Schriften für Fanzine, Broschüre und Poster (`@fontsource/…`: Inter, Atkinson Hyperlegible, Source Serif 4, IBM Plex Mono, Space Grotesk, Playfair Display, Bebas Neue, Abril Fatface, Archivo Black, Permanent Marker, Special Elite) | SIL Open Font License 1.1, Permanent Marker und Special Elite Apache-2.0 | über npm, im Paket der Oberfläche mitgeliefert (nur lateinische Zeichen); die Schriften selbst werden nicht verändert |
| Weitere Schriften im Layout-Editor (`@fontsource/…`: EB Garamond, Fraunces, Oswald, Anton, Space Mono, DM Serif Display, Work Sans, Rubik Mono One, Syne, Cormorant Garamond, Libre Franklin, Courier Prime, Staatliches, Bungee, Caveat, VT323, UnifrakturMaguntia, IBM Plex Sans, IBM Plex Serif, Lora, Barlow Condensed, Rock Salt, Alfa Slab One; seit 24. Dezember 2026 auch Merriweather, Crimson Pro, Libre Baskerville, Literata, PT Serif, Spectral, Bitter, Source Sans 3, Fira Sans, PT Sans, Lato, Noto Sans) | SIL Open Font License 1.1, Rock Salt Apache-2.0 | über npm, im Paket der Oberfläche mitgeliefert (nur lateinische Zeichen); die Schriften selbst werden nicht verändert |
| imagetracerjs (Vektorisieren im Layout-Editor) | Unlicense (gemeinfrei) | über npm, im Paket der Oberfläche mitgeliefert |
| Bibliotheken über npm (Fastify, socket.io, Kysely, zod, KaTeX, JSZip …) | jeweils eigene, freie Lizenz (MIT, Apache-2.0, BSD) | in `package.json` aufgeführt |

## Installation auf Servern

| Wo Collegare läuft | Genehmigung nötig? |
|---|---|
| Auf eigenen Servern einer Schule | nein |
| Auf Servern eines Unternehmens, das ein Schulträger beauftragt hat (Hosting- oder IT-Dienstleister) | ja, vorherige schriftliche Genehmigung von `lasjoh-toho` |

Die Genehmigung ist auch dann nötig, wenn der Einsatz an der Schule selbst nicht kommerziell ist. Anfragen über GitHub-Issues oder direkt an den Repository-Inhaber.

## Trennung von Kern und Office-Teil

Der Kern enthält keinen Code aus OnlyOffice oder office-website. Er bindet die Editoren nur als eigenständiges Programm ein:

- im Browser über ein **iframe** auf den statischen Export von `web/` und Nachrichten per `postMessage`;
- auf dem Server über das **Kollaborationsprotokoll** (socket.io, Namespace `/collab`). `server/src/collab/` ist eine eigene Umsetzung des Nachrichtenformats, nicht aus dem OnlyOffice-Server übernommen.

Änderungen an `web/` (z. B. die Weiterleitung des Protokolls in `web/utils/editor/server.ts`) bleiben AGPL und werden mit veröffentlicht. Kein Code aus `web/` wird in `client/` oder `server/` kopiert oder importiert; umgekehrt ebenso.

Die Menüband-Icons in `client/lib/colibre.ts` sind das Colibre-Icon-Thema von LibreOffice (Andreas Kainz) unter CC0;
sie stehen frei und behalten den Hinweis auf ihre Herkunft im Dateikopf.

## Beiträge

Wer zum Kern beiträgt, erklärt sich damit einverstanden, dass der Beitrag unter der Lizenz in `LICENSE` steht und dass der Rechteinhaber (`lasjoh-toho`) ihn auch unter anderen Bedingungen lizenzieren darf (z. B. später eine freie Lizenz oder eine Genehmigung für kommerzielle Nutzung). Beiträge zu `web/` stehen unter AGPL-3.0.

Ältere Stände dieses Repositorys bis einschließlich Commit `36910cb` wurden unter AGPL-3.0 veröffentlicht; für diese Stände gilt die AGPL weiter.

Dies ist keine Rechtsberatung.

## Kartendaten (Fenster Infografik)

`client/public/karten/*.json` sind aus Natural Earth (https://www.naturalearthdata.com) erzeugt, gemeinfrei
(public domain). Das Skript `scripts/karten.py` projiziert und vereinfacht sie.

## opentype.js und woff2-encoder (Schrift in Formen umwandeln)

Für „In Formen umwandeln“ und den SVG-Export mit Text als Formen liest der Layout-Editor die Umrisse der Buchstaben aus
der Schriftdatei: opentype.js 2.0.2 (https://github.com/opentypejs/opentype.js, MIT) und für WOFF2-Dateien
`woff2-encoder/decompress` 2.0.0 (https://github.com/itskyedo/woff2-encoder, MIT, Googles WOFF2-Bibliothek als
WebAssembly). Geprüft am 24. Dezember 2026: Lizenz MIT, keine Verbindungen nach außen (kein fetch, keine Adressen im
Code; die Schriftdatei holt Collegare selbst vom eigenen Server oder aus der WordArt), Größe rund 250 KB und 290 KB
(verkleinert), beide werden erst beim Umwandeln nachgeladen; Test im Browser (Textrahmen, SVG mit Text auf einem Pfad,
eingebettete WOFF2-Schrift). Stand fest über `client/pnpm-lock.yaml`.

## paper.js und paperjs-offset (Pfade verknüpfen)

Vereinigen, Abziehen, Schnittmenge, Aussparen und „Strich in Fläche“ im Reiter Form des Layout-Editors rechnet
paper.js 0.12.18 (https://github.com/paperjs/paper.js, MIT, Jürg Lehni und Jonathan Puckey), davon nur der Kern
`paper-core` ohne PaperScript; „Strich in Fläche“ nutzt dazu paperjs-offset 1.0.8 (https://github.com/luz-alphacode/paperjs-offset,
MIT). Bewusst ältere, lange unveränderte Stände: paper.js 0.12.18 ist seit 2024 der stabile Stand (spätere Fassungen
erschienen rasch hintereinander), paperjs-offset 1.0.8 stammt von 2020; die Fassungen 2.x von 2026 kommen von einem
anderen npm-Konto und wurden nicht übernommen. Geprüft am 25. Dezember 2026: Lizenz MIT; keine Verbindungen nach außen
(paper.js enthält ein XMLHttpRequest nur für SVG-Import von Adressen, den Collegare nicht aufruft; paperjs-offset hat
keines); Größe rund 208 KB verkleinert (70 KB gepackt) und 17 KB, beide werden erst beim ersten Verknüpfen nachgeladen;
Test im Browser (Abziehen, Vereinigen, Strich in Fläche, Verbinden). Die Node-Teile von paper.js (jsdom, canvas) zeigen
in `client/next.config.ts` auf ein leeres Modul. Stand fest über `client/pnpm-lock.yaml`.

## Apache ECharts (Diagramme im Kern)

Die zusätzlichen Diagrammformen im Fenster Infografik und im Layout-Editor zeichnet Apache ECharts
(https://echarts.apache.org), Apache License 2.0, als npm-Abhängigkeit von `client/`. Der Lizenztext und die NOTICE-Datei
liegen im Paket (`node_modules/echarts/LICENSE`, `NOTICE`). ECharts wird nur bei Bedarf nachgeladen.
