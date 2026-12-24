import type { NextConfig } from 'next';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Stand der Datendateien in public/ (Karten, Diagramm-Vorschauen): Prüfsumme über ihren Inhalt. Die Oberfläche hängt
 * ihn als ?v= an; der Server lässt solche Adressen ein Jahr im Browser. Neu geladen wird nur, wenn sich eine Datei ändert.
 */
function dataVersion(): string {
  const h = createHash('sha256');
  for (const dir of ['karten', 'diagramme']) {
    const d = join(process.cwd(), 'public', dir);
    for (const f of readdirSync(d).sort()) h.update(f).update(readFileSync(join(d, f)));
  }
  return h.digest('hex').slice(0, 12);
}

/**
 * Statischer Export. Im Betrieb liegt Collegare in einem Unterordner (z. B. /collegare):
 * NEXT_PUBLIC_BASE_PATH=/collegare beim Bauen setzen.
 */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

const config: NextConfig = {
  output: 'export',
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  env: { NEXT_PUBLIC_DATA_V: dataVersion() },
  // paper.js (Pfade verknüpfen): nur der Kern ohne PaperScript; Node-Teile (jsdom, canvas) leer, im Browser unnötig
  turbopack: {
    resolveAlias: {
      paper: 'paper/dist/paper-core.js',
      jsdom: './lib/stub/empty.js',
      'jsdom/lib/jsdom/living/generated/utils': './lib/stub/empty.js',
      canvas: './lib/stub/empty.js',
      'source-map-support': './lib/stub/empty.js',
    },
  },
};

export default config;
