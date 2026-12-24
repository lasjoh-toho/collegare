'use client';
/**
 * GeoGebra-Ergebnisse in die Folien (Wunsch Jo vom 22. Dezember 2026): die Konstruktionen der Gruppe als Bild einfügen.
 * Bento bekommt das Bild als SVG mit eingebettetem PNG (Nachricht 'inserted', wie WordArt und Formen) und merkt sich
 * in source.data, woher es stammt. Ein Doppelklick darauf öffnet diesen Dialog wieder: neuesten Stand übernehmen
 * oder die Konstruktion in GeoGebra öffnen.
 */
import { useEffect, useState } from 'react';
import { get, href } from '@/lib/api';
import { GGB_APP_TITLE, ggbImageUrl, type GgbItem, type GgbList } from '@/lib/geogebra';
import s from './folien.module.css';

/** Herkunft eines eingefügten Bildes (source.data in Bento) */
export interface GgbSource {
  scope: string;
  id: number;
  version: number;
}

export function parseGgbSource(data: string | undefined): GgbSource | null {
  try {
    const d = JSON.parse(data ?? '') as GgbSource;
    return typeof d.scope === 'string' && Number.isInteger(d.id) ? d : null;
  } catch {
    return null;
  }
}

/** Bild einer Konstruktion als SVG (Bento nimmt Bilder aus Gastgeber-Editoren als SVG) */
export async function ggbSvg(projectId: number, it: Pick<GgbItem, 'scope' | 'id' | 'version'>): Promise<string> {
  const res = await fetch(ggbImageUrl(projectId, it), { credentials: 'include' });
  if (!res.ok) throw new Error('Von dieser Konstruktion gibt es noch kein Bild. Öffne sie einmal in GeoGebra.');
  const blob = await res.blob();
  const url = await new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
  const size = await new Promise<{ w: number; h: number }>((ok) => {
    const img = new Image();
    img.onload = () => ok({ w: img.naturalWidth || 800, h: img.naturalHeight || 600 });
    img.onerror = () => ok({ w: 800, h: 600 });
    img.src = url;
  });
  // das PNG hat doppelte Auflösung: halbe Größe als natürliche Größe des Bildes
  const w = Math.round(size.w / 2);
  const h = Math.round(size.h / 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image width="${w}" height="${h}" href="${url}" xlink:href="${url}"/></svg>`;
}

export function GeogebraInsert({
  projectId,
  scope,
  edit,
  onInsert,
  onClose,
}: {
  projectId: number;
  /** Bereich der Präsentation: dessen Konstruktionen stehen oben */
  scope: string;
  /** Doppelklick auf ein eingefügtes Bild: dessen Herkunft */
  edit: GgbSource | null;
  onInsert: (it: GgbItem) => Promise<void>;
  onClose: () => void;
}) {
  const [list, setList] = useState<GgbList | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    get<GgbList>(`/api/projects/${projectId}/geogebra`).then(setList, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [projectId]);
  const scopes = (list?.scopes ?? []).filter((x) => x.items.length).sort((a, b) => (a.scope === scope ? -1 : b.scope === scope ? 1 : 0));
  const source = edit ? list?.scopes.flatMap((x) => x.items).find((x) => x.id === edit.id && x.scope === edit.scope) : null;
  const open = (it: Pick<GgbItem, 'scope' | 'id'>) => href(`/projekt/geogebra/?id=${projectId}&bereich=${encodeURIComponent(it.scope)}&k=${it.id}`);
  async function take(it: GgbItem) {
    setBusy(true);
    setError('');
    try {
      await onInsert(it);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  return (
    <div className={s.insertBack} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`panel ${s.ggbBox}`} role="dialog" aria-label="GeoGebra einfügen">
        <div className={s.ggbHead}>
          <h2>{edit ? 'Bild aus GeoGebra' : 'GeoGebra einfügen'}</h2>
          <button className="btn icon" onClick={onClose} aria-label="Schließen" title="Schließen">
            ×
          </button>
        </div>
        {error && <p className={s.ggbError}>{error}</p>}
        {edit && list && (
          <div className={s.ggbEdit}>
            {source ? (
              <>
                <p>
                  Das Bild zeigt „{source.title}“{source.version > edit.version ? ', inzwischen gibt es einen neueren Stand.' : ' im neuesten Stand.'}
                </p>
                <div className={s.ggbRow}>
                  <button className="btn primary" disabled={busy} onClick={() => void take(source)}>
                    Neuesten Stand übernehmen
                  </button>
                  <a className="btn" href={open(source)} target="_blank" rel="noopener">
                    In GeoGebra öffnen ↗
                  </a>
                </div>
              </>
            ) : (
              <p className="muted">Die Konstruktion zu diesem Bild gibt es nicht mehr oder du kannst sie nicht sehen.</p>
            )}
            <p className="muted">Oder eine andere Konstruktion an seine Stelle setzen:</p>
          </div>
        )}
        {!list && !error && <p className="muted">Wird geladen …</p>}
        {list && !scopes.length && <p className="muted">Es gibt noch keine GeoGebra-Konstruktion. Legt sie unter „GeoGebra“ in der Projektübersicht an.</p>}
        {scopes.map((sc) => (
          <section key={sc.scope}>
            {scopes.length > 1 && <h3 className={s.ggbScope}>{sc.title}</h3>}
            <div className={s.ggbGrid}>
              {sc.items.map((it) => (
                <button key={it.id} className={s.ggbItem} disabled={busy || !it.hasImage} onClick={() => void take(it)} title={it.hasImage ? 'Als Bild einfügen' : 'Noch kein Bild: einmal in GeoGebra öffnen und ändern'}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {it.hasImage ? <img src={ggbImageUrl(projectId, it)} alt="" /> : <span className={s.ggbEmpty}>noch leer</span>}
                  <b>{it.title}</b>
                  <small>{GGB_APP_TITLE[it.app]}</small>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
