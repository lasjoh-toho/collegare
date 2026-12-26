'use client';
/**
 * Fenster „Bild einfügen“ / „Bild ersetzen“ (Wunsch Jo, 26. Dezember 2026): alle Wege an einer Stelle statt nur „vom
 * Gerät“: Datei vom Gerät (auch Hineinziehen), Einfügen aus der Zwischenablage, Adresse im Netz, Kamera (Scanner) und
 * Bilder aus dem Material des Projekts. Beim Ersetzen zeigt es oben eine Warnung, wenn das alte Bild bearbeitet wurde
 * oder von der Kamera kommt; das kann nicht aus dem neuen Bild entstehen.
 */
import { useEffect, useRef, useState } from 'react';
import { ApiError, get } from '@/lib/api';
import { clipboardImage, fetchWebImage } from './ImageMenu';
import { fileUrl, type Material } from './Materials';
import { ScanDialog } from './ScanDialog';
import { Icon } from './Icon';
import s from './bildquelle.module.css';

export type BildHerkunft = 'datei' | 'einfuegen' | 'adresse' | 'kamera' | 'material';
export interface BildInfo {
  from: BildHerkunft;
  /** Titel des Materials oder Dateiname */
  title?: string;
  /** Adresse im Netz */
  url?: string;
}

const WEGE: { k: BildHerkunft; icon: string; label: string }[] = [
  { k: 'datei', icon: 'upload', label: 'Vom Gerät' },
  { k: 'einfuegen', icon: 'paste', label: 'Einfügen' },
  { k: 'adresse', icon: 'globe', label: 'Aus dem Netz' },
  { k: 'kamera', icon: 'camera', label: 'Kamera' },
  { k: 'material', icon: 'library', label: 'Aus dem Material' },
];

/** Bild aus einem Einfügen-Ereignis: Bilddaten oder eine kopierte Bildadresse */
async function fromPaste(dt: DataTransfer | null): Promise<{ blob: Blob; url?: string } | null> {
  if (!dt) return null;
  for (const it of Array.from(dt.items)) if (it.kind === 'file' && it.type.startsWith('image/')) {
    const f = it.getAsFile();
    if (f) return { blob: f };
  }
  const txt = dt.getData('text/plain').trim();
  if (/^https?:\/\/\S+$/i.test(txt)) return { blob: await fetchWebImage(txt), url: txt };
  return null;
}

export function BildQuelle({
  projectId,
  replace = false,
  warn,
  camera = true,
  start = 'datei',
  onImage,
  onClose,
}: {
  projectId?: number;
  /** Fenster zum Ersetzen eines vorhandenen Bilds */
  replace?: boolean;
  /** Warnung beim Ersetzen (bearbeitet oder von der Kamera) */
  warn?: string | null;
  camera?: boolean;
  start?: BildHerkunft;
  onImage: (b: Blob, info: BildInfo) => void | Promise<void>;
  onClose: () => void;
}) {
  const [weg, setWeg] = useState<BildHerkunft>(start);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [url, setUrl] = useState('');
  const [over, setOver] = useState(false);
  const [scan, setScan] = useState(false);
  const [mats, setMats] = useState<Material[] | null>(null);
  const [q, setQ] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const pasteBox = useRef<HTMLDivElement>(null);
  const done = useRef(onImage);
  done.current = onImage;

  async function take(get: () => Promise<{ blob: Blob; info: BildInfo } | null>, empty = '') {
    setBusy(true);
    setErr('');
    try {
      const r = await get();
      if (!r) return setErr(empty);
      await done.current(r.blob, r.info);
      onClose();
    } catch (e) {
      setErr(e instanceof Error && e.name !== 'NotAllowedError' ? e.message : 'Der Browser gibt die Zwischenablage nicht frei. Drücke hier Strg+V (am Mac ⌘+V).');
    } finally {
      setBusy(false);
    }
  }

  // Strg+V wirkt im ganzen Fenster, egal welcher Weg gewählt ist; der Editor dahinter bekommt es nicht
  useEffect(() => {
    if (scan) return;
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const dt = e.clipboardData;
      void take(async () => {
        const r = await fromPaste(dt);
        return r && { blob: r.blob, info: { from: 'einfuegen', url: r.url } };
      }, 'In der Zwischenablage liegt kein Bild und keine Bildadresse.');
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('paste', onPaste, true);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('paste', onPaste, true);
      window.removeEventListener('keydown', esc);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scan, onClose]);

  useEffect(() => {
    if (weg === 'einfuegen') pasteBox.current?.focus();
    if (weg === 'material' && mats === null && projectId)
      get<{ materials: Material[] }>(`/api/projects/${projectId}/materials`).then(
        (r) => setMats(r.materials.filter((m) => (m.mime ?? '').startsWith('image/'))),
        (e) => (setMats([]), setErr(e instanceof ApiError ? e.message : String(e))),
      );
  }, [weg, mats, projectId]);

  const wege = WEGE.filter((w) => (w.k !== 'kamera' || camera) && (w.k !== 'material' || projectId));
  const needle = q.trim().toLowerCase();
  const shown = (mats ?? []).filter((m) => !needle || m.title.toLowerCase().includes(needle) || m.tags.some((t) => t.toLowerCase().includes(needle)));

  if (scan) return <ScanDialog onClose={() => setScan(false)} onImage={(f) => void take(async () => ({ blob: f, info: { from: 'kamera', title: f.name } }))} />;

  return (
    <div className="modal-bg" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${s.box}`} role="dialog" aria-label={replace ? 'Bild ersetzen' : 'Bild einfügen'} data-ui>
        <h2>{replace ? 'Bild ersetzen' : 'Bild einfügen'}</h2>
        {warn && <p className={s.warn}>{warn}</p>}
        <div className={s.body}>
          <nav className={s.wege} role="tablist" aria-label="Woher">
            {wege.map((w) => (
              <button key={w.k} type="button" role="tab" aria-selected={weg === w.k} className={`${s.weg} ${weg === w.k ? s.on : ''}`} onClick={() => (setErr(''), setWeg(w.k))}>
                <Icon name={w.icon} size={18} />
                <span>{w.label}</span>
              </button>
            ))}
          </nav>
          <div className={s.pane}>
            {weg === 'datei' && (
              <div
                className={`${s.drop} ${over ? s.over : ''}`}
                onDragOver={(e) => (e.preventDefault(), setOver(true))}
                onDragLeave={() => setOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(false);
                  const f = Array.from(e.dataTransfer.files).find((x) => x.type.startsWith('image/'));
                  if (f) void take(async () => ({ blob: f, info: { from: 'datei', title: f.name } }));
                  else setErr('Das ist keine Bilddatei.');
                }}
              >
                <Icon name="image" size={34} />
                <span>Bilddatei hierher ziehen</span>
                <button type="button" className="btn primary" disabled={busy} onClick={() => file.current?.click()}>
                  Datei wählen …
                </button>
              </div>
            )}
            {weg === 'einfuegen' && (
              <div ref={pasteBox} className={s.drop} tabIndex={0} aria-label="Hier einfügen">
                <Icon name="paste" size={34} />
                <span>
                  Bild oder Bildadresse kopieren, dann hier <kbd>Strg</kbd>+<kbd>V</kbd> drücken (am Mac <kbd>⌘</kbd>+<kbd>V</kbd>)
                </span>
                <button type="button" className="btn" disabled={busy} onClick={() => void take(async () => { const b = await clipboardImage(); return b && { blob: b, info: { from: 'einfuegen' } }; }, 'In der Zwischenablage liegt kein Bild.')}>
                  Zwischenablage lesen
                </button>
              </div>
            )}
            {weg === 'adresse' && (
              <form
                className={s.url}
                onSubmit={(e) => {
                  e.preventDefault();
                  const u = url.trim();
                  void take(async () => ({ blob: await fetchWebImage(u), info: { from: 'adresse', url: u } }));
                }}
              >
                <label className="label" htmlFor="bq-url">
                  Adresse des Bilds
                </label>
                <div className="row">
                  <input id="bq-url" className="input grow" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
                  <button type="submit" className="btn primary" disabled={busy || !url.trim()}>
                    {busy ? 'Lädt …' : 'Holen'}
                  </button>
                </div>
              </form>
            )}
            {weg === 'kamera' && (
              <div className={s.drop}>
                <Icon name="camera" size={34} />
                <span>Blatt, Buchseite oder Gegenstand aufnehmen. Bei Blättern werden die Ecken erkannt und gerade gezogen.</span>
                <button type="button" className="btn primary" onClick={() => setScan(true)}>
                  Kamera öffnen
                </button>
              </div>
            )}
            {weg === 'material' && (
              <div className={s.mat}>
                <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen" aria-label="Material durchsuchen" />
                {mats === null ? (
                  <p className="muted">Lädt …</p>
                ) : shown.length ? (
                  <div className={s.grid}>
                    {shown.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={s.thumb}
                        disabled={busy}
                        title={m.title}
                        onClick={() =>
                          void take(async () => {
                            const res = await fetch(fileUrl(projectId!, m.id), { credentials: 'include' });
                            if (!res.ok) throw new Error('Das Bild ist nicht erreichbar.');
                            return { blob: await res.blob(), info: { from: 'material', title: m.title } };
                          })
                        }
                      >
                        <img src={fileUrl(projectId!, m.id)} alt="" loading="lazy" />
                        <span>{m.title}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="muted">{mats.length ? 'Nichts gefunden.' : 'Im Material dieses Projekts liegen noch keine Bilder.'}</p>
                )}
              </div>
            )}
            {err && <p className={s.err}>{err}</p>}
          </div>
        </div>
        <div className="row">
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
        </div>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void take(async () => ({ blob: f, info: { from: 'datei', title: f.name } }));
          }}
        />
      </div>
    </div>
  );
}

/**
 * Warnung vor dem Ersetzen: was am alten Bild hängt und nicht wiederkommt. Filter, Ausschnitt, Zoom, Helligkeit und
 * Kontrast bleiben als Einstellung stehen und gelten für das neue Bild mit.
 */
export function replaceWarning(o: { cut?: boolean; cam?: boolean; edited?: boolean }): string | null {
  const parts = [o.cam && 'kommt von der Kamera und liegt nur hier', o.cut && 'wurde freigestellt', o.edited && 'wurde zugeschnitten oder gedreht'].filter(Boolean);
  if (!parts.length) return null;
  return `Das bisherige Bild ${parts.join(' und ')}. Das lässt sich aus dem neuen Bild nicht wiederherstellen. Mit Rückgängig (Strg+Z) bekommst du das alte Bild zurück.`;
}
