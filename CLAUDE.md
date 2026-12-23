# Collegare – Hinweise für die Arbeit an diesem Repository

Collegare ist ein prozessorientiertes Werkzeug für kooperative Projektarbeit in der Oberstufe: eigenständige Webapp
und LTI-1.3-Werkzeug für Moodle, später mit Autogra.fi kombinierbar. Maßgeblich ist `docs/konzept.md`,
besonders Abschnitt 10 (Entscheidungen). Ergebnisse des ersten Tests: `docs/m0-spike.md`.

## Sprache und Stil

- Oberfläche, Doku, Commit-Nachrichten und Code-Kommentare auf Deutsch; Bezeichner im Code auf Englisch.
- Oberfläche folgt office-website (`web/`); Kanban, Mindmap und Notiz-Thread folgen der Gestaltung von
  [brausa](https://github.com/lasjoh-toho/brausa) (`src/lib/components/ProjectMap.svelte`, `CardKanban.svelte`,
  `NotesThread.svelte`, Farben in `src/app.css`), in React nachgebaut. Teile aus Autogra.fi (Scanner, QR-Kopplung)
  behalten ihre Bedienung. Abweichungen im README begründen.
- Gemeinsame Gestaltung mit Autogra.fi (Farben, Tag/Nacht, Seitenmenü, Office-Streifen, Kacheln, Verwaltung,
  Korrektur): `docs/gestaltung.md`. Sie geht den Farben aus brausa vor.

## Festgelegte Entscheidungen (nicht ohne Rücksprache ändern)

- Backend Node.js 22 + TypeScript (`server/`), Fastify, socket.io; Frontend Next.js, statischer Export: Projektoberfläche in `client/`, Office-Editoren in `web/`.
- Betrieb ohne Docker direkt auf einer VM (systemd, Reverse-Proxy, Unterordner `/collegare`), MariaDB.
- Moodle-Grundlage nur LTI 1.3 mit AGS und NRPS (Moodle ab 3.7); kein Moodle-Plugin voraussetzen.
- Gruppen entstehen im Kanban von Collegare. „Fertig“-Sperre je Karte/Abschnitt einer Person und je Folie,
  nicht je Absatz.
- Tippfluss-Analyse nur mit Freischaltung durch Administration und Lehrkraft; nur Hinweise, nie Bewertung.
- Lizenzen getrennt (Jo, 1. November 2026, siehe `LIZENZEN.md`): Kern (`server/`, `client/`, `docs/`, `scripts/`)
  nicht-kommerziell wie mod_pinnwand; Office-Teil `web/` AGPL-3.0. Kein Code aus `web/` in den Kern kopieren oder
  importieren und umgekehrt; der Kern spricht die Editoren nur per iframe/`postMessage` und über `/collab` an.
  Hinweise und Logos von OnlyOffice bleiben unverändert.

## Arbeiten

```bash
scripts/onlyoffice-assets.sh 9.3.1 1      # OnlyOffice-Dateien (Docker nur zum Holen)
cd server && pnpm install && pnpm test     # Protokolltests müssen grün sein
cd web && pnpm install && npx tsc --noEmit
```

- Vor jedem Push: `pnpm test` in `server/` und `npx tsc --noEmit` in `web/`.
- Mehrere Personen arbeiten mit: größere Arbeiten auf einem eigenen Branch mit Pull Request, nicht direkt auf `main`.
  Aufgaben und Zuständigkeiten stehen in den GitHub-Issues.
- Eingebettete Apps (GeoGebra, mmmusik, künftig alle weiteren) nach dem Muster in `scripts/eingebettet.list`: Ordner
  mit Stand, Eintrag in der Liste. Dann behalten Browser sie und `collegare aktualisieren` lädt sie nur bei neuem Stand.
- Keine Zugangsdaten, Tokens oder Schülerdaten ins Repository.
- Fremde Teile werden bewusst übernommen (Jo, 23. Dezember 2026): GeoGebra, OnlyOffice, npm-Bibliotheken, Karten-
  und Schriftdaten nur auf einem festen, geprüften Stand (`scripts/*.ref` mit Prüfsumme, `pnpm-lock.yaml`). Ein neuer
  Stand kommt als eigener Commit oder Pull Request mit kurzer Prüfung: Lizenz, Verbindungen nach außen, Größe, Test im
  Browser. Ausgenommen sind Jos eigene Teile mmmusik, Bento, Pinnwand und Formeleditor.
- Beiträge zum Kern stehen unter `LICENSE`; der Rechteinhaber darf sie auch anders lizenzieren (`LIZENZEN.md`, „Beiträge“).
  Im Pull Request bitte bestätigen.
