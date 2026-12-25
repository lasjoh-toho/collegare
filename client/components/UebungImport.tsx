'use client';
/**
 * Übung importieren (Wunsch Jo, 25. Dezember 2026): Datei oder Adresse prüfen, Ergebnis zeigen (ganz, mit
 * Abstrichen, nicht übernehmbar), dann die übernehmbaren Aufgaben einfügen. Umwandlung in lib/uebungImport.ts,
 * Abruf von Adressen über den Server (/api/uebung-holen).
 */
import { useRef, useState } from 'react';
import { href } from '@/lib/api';
import { fromH5p, fromH5pPackage, fromLearningApp, importText, type LearningAppData, type ImportNote, type ImportResult } from '@/lib/uebungImport';
import type { Task } from '@/lib/uebung';
import { readZip } from '@/lib/zip';
import { fetchWebImage } from './ImageMenu';
import { Icon } from './Icon';
import st from './uebungImport.module.css';

export const IMPORT_ACCEPT = '.h5p,.gift,.txt,.xml,.csv,.tsv,.json';

/** Bild verkleinern (längste Seite px) und als data:-Adresse */
async function shrinkBlob(file: Blob, px = 1000): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const k = Math.min(1, px / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));

/** Bilder aus dem Netz holen und alle Bilder verkleinert einbetten, damit die Übung unter 4 MB bleibt */
async function embedImages(r: ImportResult): Promise<ImportResult> {
  let lost = 0;
  const todo: Promise<void>[] = [];
  const visit = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach(visit);
    const rec = o as Record<string, unknown>;
    for (const key of ['img', 'image']) {
      const v = rec[key];
      if (typeof v !== 'string' || !v) continue;
      const remote = /^https?:\/\//.test(v);
      if (!remote && !(v.startsWith('data:image/') && v.length > 200_000)) continue;
      todo.push(
        (async () => {
          try {
            const blob = remote ? await fetchWebImage(v) : await (await fetch(v)).blob();
            rec[key] = await shrinkBlob(blob, key === 'image' ? 1200 : 1000);
          } catch {
            delete rec[key];
            lost++;
          }
        })(),
      );
    }
    for (const [k, v] of Object.entries(rec)) if (k !== 'img' && k !== 'image') visit(v);
  };
  visit(r.tasks);
  await Promise.all(todo);
  if (lost) r.notes.push({ level: 'part', what: `${lost} ${lost === 1 ? 'Bild' : 'Bilder'}`, why: 'ließen sich nicht holen und fehlen' });
  return r;
}

async function fromZipBytes(bytes: Uint8Array): Promise<ImportResult> {
  const files = await readZip(bytes);
  if (!files.has('h5p.json')) {
    if ([...files.keys()].some((n) => n === 'imsmanifest.xml')) throw new Error('Das ist ein SCORM-Paket. Daraus lassen sich die Aufgaben nicht lesen; bitte die Übung als H5P, GIFT oder Moodle-XML exportieren.');
    throw new Error('In diesem ZIP liegt keine H5P-Übung (h5p.json fehlt).');
  }
  return fromH5pPackage(files, (b, mime) => `data:${mime};base64,${base64(b)}`);
}

const UNKNOWN = 'Das Format kenne ich nicht. Es gehen H5P (.h5p), Moodle GIFT, Moodle-XML, Tabellen (CSV, Quizlet mit Tab) und Übungen aus Collegare.';

export async function importFile(file: File): Promise<ImportResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let r: ImportResult | null;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) r = await fromZipBytes(bytes);
  else r = importText(file.name, new TextDecoder().decode(bytes));
  if (!r) throw new Error(UNKNOWN);
  return embedImages(r);
}

type Fetched =
  | { kind: 'text'; name: string; text: string; url: string }
  | { kind: 'zip'; name: string; data: string; url: string }
  | { kind: 'h5p'; title: string; url: string; items: { library: string; params: Record<string, unknown>; title: string; base: string }[] }
  | { kind: 'learningapps'; id: string; url: string; title: string; app: LearningAppData | null }
  | { kind: 'none'; title: string; url: string; found: string[] };

export async function importUrl(url: string): Promise<ImportResult> {
  const u = url.trim();
  if (!/^https?:\/\/\S+$/i.test(u)) throw new Error('Bitte die vollständige Adresse eingeben (beginnt mit https://).');
  const res = await fetch(href(`/api/uebung-holen?url=${encodeURIComponent(u)}`), { credentials: 'include' });
  const j = (await res.json().catch(() => ({}))) as Fetched & { error?: string };
  if (!res.ok) throw new Error(j.error ?? `Fehler ${res.status}`);
  let r: ImportResult | null = null;
  if (j.kind === 'zip') r = await fromZipBytes(fromBase64(j.data));
  else if (j.kind === 'text') r = importText(j.name, j.text);
  else if (j.kind === 'h5p') {
    r = { source: 'H5P', title: j.items[0]?.title || j.title, tasks: [], notes: [] };
    for (const it of j.items) {
      const part = fromH5p(it.library, it.params, (path) => new URL(path, it.base).href, it.title);
      r.tasks.push(...part.tasks);
      r.notes.push(...part.notes);
      r.intro = r.intro || part.intro;
    }
  } else if (j.kind === 'learningapps' && j.app) {
    r = fromLearningApp(j.app);
  } else if (j.kind === 'learningapps') {
    r = {
      source: 'LearningApps',
      title: j.title,
      tasks: [],
      notes: [{ level: 'skip', what: `LearningApp${j.title ? ` „${j.title}“` : ''}`, why: 'erkannt, aber LearningApps hat den Inhalt nicht herausgegeben (App privat oder gelöscht?)' }],
    };
  } else if (j.kind === 'none') {
    const found = j.found.length ? ` Die Seite bettet ${j.found.join(', ')} ein; daraus lässt sich nichts übernehmen.` : '';
    throw new Error(`Auf dieser Seite habe ich keine Übung gefunden.${found}`);
  }
  if (!r) throw new Error(UNKNOWN);
  return embedImages(r);
}

const MARK: Record<ImportNote['level'], { icon: string; label: string }> = {
  ok: { icon: '✓', label: 'übernommen' },
  part: { icon: '!', label: 'mit Abstrichen' },
  skip: { icon: '✕', label: 'nicht übernehmbar' },
};

/** Prüfbericht und Einfügen */
export type ImportDialogState = { ask: true } | { busy: string } | { error: string } | { result: ImportResult };

export function ImportDialog({
  state,
  onFile,
  onUrl,
  onBack,
  onInsert,
  onClose,
}: {
  state: ImportDialogState;
  onFile: (file: File) => void;
  onUrl: (url: string) => void;
  onBack: () => void;
  onInsert: (tasks: Task[], intro: string) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState('');
  const [over, setOver] = useState(false);
  const fileIn = useRef<HTMLInputElement>(null);
  const [withIntro, setWithIntro] = useState(true);
  const r = 'result' in state ? state.result : null;
  const count = (l: ImportNote['level']) => r?.notes.filter((n) => n.level === l).length ?? 0;
  return (
    <div className={st.bg} role="dialog" aria-modal="true" aria-label="Übung importieren" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={st.box}>
        <div className={st.head}>
          <Icon name="upload" size={18} />
          <strong>Übung importieren</strong>
          {r && <span className="muted">{r.source}{r.title ? ` · ${r.title}` : ''}</span>}
          <span className="grow" />
          <button className="btn icon" onClick={onClose} aria-label="Schließen">
            <Icon name="close" size={16} />
          </button>
        </div>
        <div
          className={st.body}
          onPaste={(e) => {
            if (!('ask' in state)) return;
            const f = e.clipboardData.files[0];
            if (f) {
              e.preventDefault();
              onFile(f);
            }
          }}
        >
          {'ask' in state && (
            <>
              <form
                className={st.urlRow}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (url.trim()) onUrl(url.trim());
                }}
              >
                <input type="url" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Adresse einer Übung, z. B. https://learningapps.org/…" aria-label="Adresse einer Übung" />
                <button className="btn primary" type="submit" disabled={!url.trim()}>
                  Prüfen
                </button>
              </form>
              <div
                className={`${st.drop} ${over ? st.dropOver : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(false);
                  const f = e.dataTransfer.files[0];
                  if (f) onFile(f);
                  else {
                    const u = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
                    if (/^https?:\/\//.test(u.trim())) onUrl(u.trim().split(/\s/)[0]);
                  }
                }}
              >
                <Icon name="upload" size={22} />
                <span>Datei hierher ziehen oder</span>
                <button className="btn" type="button" onClick={() => fileIn.current?.click()}>
                  Datei wählen
                </button>
                <input
                  ref={fileIn}
                  type="file"
                  hidden
                  accept={IMPORT_ACCEPT}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) onFile(f);
                  }}
                />
              </div>
              <p className={st.formats}>LearningApps, H5P (Datei oder Seite), Moodle GIFT und Moodle-XML, CSV, Quizlet-Export. Collegare prüft vor dem Einfügen, was sich übernehmen lässt.</p>
            </>
          )}
          {'busy' in state && <p className={st.busy}>{state.busy}</p>}
          {'error' in state && <p className={st.error}>{state.error}</p>}
          {r && (
            <>
              <p className={st.sum}>
                {r.tasks.length
                  ? `${r.tasks.length} ${r.tasks.length === 1 ? 'Aufgabe lässt' : 'Aufgaben lassen'} sich übernehmen`
                  : 'Nichts lässt sich übernehmen'}
                {count('part') ? `, ${count('part')} davon mit Abstrichen` : ''}
                {count('skip') ? `; ${count('skip')} ${count('skip') === 1 ? 'Teil geht' : 'Teile gehen'} nicht` : ''}.
              </p>
              <ul className={st.list}>
                {r.notes.map((n, i) => (
                  <li key={i} data-level={n.level}>
                    <span className={st.mark} aria-label={MARK[n.level].label} title={MARK[n.level].label}>
                      {MARK[n.level].icon}
                    </span>
                    <span>
                      {n.what}
                      {n.why && <span className="muted"> · {n.why}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              {r.intro && (
                <label className={st.check}>
                  <input type="checkbox" checked={withIntro} onChange={(e) => setWithIntro(e.target.checked)} /> Einleitung übernehmen: „{r.intro.length > 80 ? r.intro.slice(0, 79) + '…' : r.intro}“
                </label>
              )}
            </>
          )}
        </div>
        <div className={st.foot}>
          {('error' in state || r) && (
            <button className="btn" onClick={onBack}>
              Andere Datei oder Adresse
            </button>
          )}
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            {r?.tasks.length ? 'Abbrechen' : 'Schließen'}
          </button>
          {r && r.tasks.length > 0 && (
            <button className="btn primary" onClick={() => onInsert(r.tasks, withIntro ? (r.intro ?? '') : '')}>
              {r.tasks.length === 1 ? 'Aufgabe einfügen' : `${r.tasks.length} Aufgaben einfügen`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
