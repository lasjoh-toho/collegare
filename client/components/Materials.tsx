'use client';
/**
 * Bausteine für Material (Wunsch Jo, 11., 14. und 20. November 2026): Liste mit Anzeige von Lernseiten, Webseiten,
 * Videos und Dateien, Formular zum Anlegen, Schlagworte und die Auswahl, für wen ein Material freigegeben ist
 * (alle Lernenden, einzelne Gruppen, einzelne Personen). Gebraucht im Projekt („Material zum Einarbeiten“) und im
 * Portal („Materialien“ der Werkstatt einer Lehrkraft).
 */
import { useEffect, useState } from 'react';
import { API_URL, ApiError, BASE_PATH, get, href, patch, post } from '@/lib/api';
import m from '@/app/projekt/material/material.module.css';
import { Icon } from './Icon';
import { blankDoc } from '@/lib/blatt';
import { newLayout, LY_KIND_LABEL, type LyKind } from '@/lib/layout';
import { blankUebung } from '@/lib/uebung';
import { MoodleImport } from './MoodleImport';
import { deflateText } from '@/lib/layoutAssets';
import { partsToMd, type Staged } from '@/lib/moodleImport';

export interface Audience {
  groups: number[];
  users: number[];
}

export interface Material {
  id: number;
  kind: 'link' | 'video' | 'file' | 'page' | 'blatt' | 'uebung' | 'layout' | 'roh' | 'entwurf';
  title: string;
  url: string | null;
  note: string;
  fileName: string | null;
  mime: string | null;
  size: number | null;
  visible: boolean;
  tags: string[];
  audience: Audience | null;
  sourceId: number | null;
  /** Fach und Jahrgang (Jo, 26. Dezember 2026) */
  subject?: string;
  grade?: string;
  createdAt: number;
}

/** Ziel zum Übernehmen bzw. Projekt, dessen Gruppen und Lernende zur Auswahl stehen */
export interface Target {
  id: number;
  title: string;
  mode: string;
  groups: { id: number; title: string }[];
  members: { id: number; name: string; groupId: number | null }[];
}

/** Einbettbare Adresse für YouTube und Vimeo, sonst null. */
export function embedUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtube.com' && u.searchParams.get('v')) return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(u.searchParams.get('v')!)}`;
    if (host === 'youtube.com' && u.pathname.startsWith('/shorts/')) return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(u.pathname.split('/')[2])}`;
    if (host === 'youtu.be') return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(u.pathname.slice(1))}`;
    if (host === 'vimeo.com' && /^\/\d+/.test(u.pathname)) return `https://player.vimeo.com/video/${u.pathname.split('/')[1]}?dnt=1`;
  } catch {}
  return null;
}

export const fileUrl = (projectId: number, id: number, download = false) => `${API_URL}${BASE_PATH}/api/projects/${projectId}/materials/${id}/datei${download ? '?laden=1' : ''}`;
export const mb = (n: number | null) => (n === null ? '' : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const kindLabel = (x: Material) =>
  x.kind === 'page'
    ? 'Webseite'
    : x.kind === 'blatt'
      ? 'Arbeitsblatt'
      : x.kind === 'uebung'
        ? 'Übung'
        : x.kind === 'layout'
          ? 'Layout'
        : x.kind === 'roh'
          ? 'Rohmaterial'
        : x.kind === 'entwurf'
          ? 'Entwurf'
        : x.kind === 'link'
          ? 'Webseite'
          : x.kind === 'video'
            ? 'Video'
            : x.mime === 'application/pdf'
              ? 'PDF'
              : (x.mime ?? '').startsWith('image/')
                ? 'Bild'
                : (x.mime ?? '').startsWith('audio/')
                  ? 'Ton'
                  : 'Dokument';

/**
 * Art eines Materials als Schlüssel für Farbe und Zeichen (Materialübersicht, Jo 25. Dezember 2026: vorne ein
 * farbcodiertes Zeichen statt Text). Die Bezeichnung steht im Tooltip und in den Typ-Filtern, die so zur Legende werden.
 */
export type KindKey = 'page' | 'blatt' | 'uebung' | 'layout' | 'roh' | 'entwurf' | 'link' | 'video' | 'pdf' | 'image' | 'audio' | 'doc' | 'slides';
export const kindKey = (x: Material): KindKey =>
  x.kind === 'file'
    ? x.mime === 'application/pdf'
      ? 'pdf'
      : (x.mime ?? '').startsWith('image/')
        ? 'image'
        : (x.mime ?? '').startsWith('audio/')
          ? 'audio'
          : (x.mime ?? '').startsWith('video/')
            ? 'video'
            : 'doc'
    : x.kind;
export const KINDS: Record<KindKey, { label: string; icon: string; color: string }> = {
  page: { label: 'Webseite', icon: 'doc', color: '#2b579a' },
  blatt: { label: 'Arbeitsblatt', icon: 'pen', color: '#217346' },
  uebung: { label: 'Übung', icon: 'puzzle', color: '#7a4fb5' },
  layout: { label: 'Layout', icon: 'booklet', color: '#b0407a' },
  roh: { label: 'Rohmaterial', icon: 'download', color: '#8a7a5c' },
  entwurf: { label: 'Entwurf', icon: 'outline', color: '#3f6f73' },
  link: { label: 'Link', icon: 'globe', color: '#2f7f9e' },
  video: { label: 'Video', icon: 'video', color: '#c8551f' },
  pdf: { label: 'PDF', icon: 'clip', color: '#b3261e' },
  image: { label: 'Bild', icon: 'image', color: '#5f8a1e' },
  audio: { label: 'Ton', icon: 'wave', color: '#a87a00' },
  doc: { label: 'Dokument', icon: 'download', color: '#5f6b7a' },
  slides: { label: 'Präsentation', icon: 'slides', color: '#c43e1c' },
};
export function KindIcon({ k, size = 26 }: { k: KindKey; size?: number }) {
  const d = KINDS[k];
  return (
    <span className={m.kindIcon} style={{ background: d.color, width: size, height: size }} title={d.label} aria-label={d.label} role="img">
      <Icon name={d.icon} size={Math.round(size * 0.58)} />
    </span>
  );
}

/** Kurztext, für wen ein Material freigegeben ist */
export function audienceText(a: Audience | null, t: Pick<Target, 'groups' | 'members'> | null): string {
  if (!a) return 'für alle Lernenden';
  const names = [...a.groups.map((g) => t?.groups.find((x) => x.id === g)?.title ?? 'Gruppe'), ...a.users.map((u) => t?.members.find((x) => x.id === u)?.name ?? 'Person')];
  return 'nur für ' + (names.length > 3 ? `${names.slice(0, 3).join(', ')} und ${names.length - 3} weitere` : names.join(', '));
}

/** Anzeige eines Materials: Kopfzeile mit Art, Titel und Knöpfen (von außen), darunter Hinweis und Vorschau. */
export function MaterialBody({ projectId, x, open }: { projectId: number; x: Material; open: boolean }) {
  const embed = x.kind === 'video' && x.url ? embedUrl(x.url) : null;
  const shown = open || x.kind === 'video' || (x.mime ?? '').startsWith('image/');
  return (
    <>
      {x.note && <p className={m.note}>{x.note}</p>}
      {x.kind === 'link' && x.url && <small className="muted">{x.url}</small>}
      {shown && embed && (
        <div className={m.video}>
          <iframe src={embed} title={x.title} allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        </div>
      )}
      {shown && x.kind === 'video' && x.fileName && <video className={m.media} src={fileUrl(projectId, x.id)} controls preload="metadata" />}
      {shown && (x.mime ?? '').startsWith('image/') && <img className={m.media} src={fileUrl(projectId, x.id)} alt={x.title} />}
      {(x.mime ?? '').startsWith('audio/') && <audio className={m.media} src={fileUrl(projectId, x.id)} controls preload="none" />}
      {shown && x.mime === 'application/pdf' && <iframe className={m.pdf} src={fileUrl(projectId, x.id)} title={x.title} />}
    </>
  );
}

/**
 * „Kopieren“ mit Klappmenü an jedem Arbeitsblatt in der Liste (Wunsch Jo, 8. Dezember 2026). Die Kopie entsteht im
 * Blatt-Editor (dort dieselben drei Punkte unter „Datei“), weil er die Verbindung zu Autogra.fi kennt.
 */
function CopyMenu({ projectId, id }: { projectId: number; id: number }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !(e.target as HTMLElement).closest(`.${m.copyMenu}`) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const to = (k: string) => href(`/projekt/material/blatt/?id=${projectId}&m=${id}&kopie=${k}`);
  return (
    <span className={m.copyMenu}>
      <button className={`btn ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title="Kopie des Blatts anlegen">
        <Icon name="copy" size={14} /> Kopieren ▾
      </button>
      {open && (
        <span className={m.copyList} role="menu">
          <a role="menuitem" href={to('blatt')}>
            Arbeitsblatt kopieren<small>gleicher Inhalt, z. B. für Gruppe B</small>
          </a>
          <a role="menuitem" href={to('nachschreiben')}>
            Für Nachschreibeklausur kopieren<small>mit der Ersatzklausur in Autogra.fi verbunden</small>
          </a>
          <a role="menuitem" href={to('klausur')}>
            Für neue Klausur kopieren<small>mit neuer Aufgabe in Autogra.fi</small>
          </a>
        </span>
      )}
    </span>
  );
}

/** Knöpfe zum Öffnen: Lesen/Schreiben, Webseite, Video, PDF, Datei */
export function OpenButtons({ projectId, x, canEdit, open, onToggle }: { projectId: number; x: Material; canEdit: boolean; open: boolean; onToggle: () => void }) {
  const embed = x.kind === 'video' && x.url ? embedUrl(x.url) : null;
  const viewable = x.kind === 'video' || (x.mime ?? '').startsWith('image/') || x.mime === 'application/pdf';
  return (
    <>
      {x.kind === 'page' && (
        <>
          <a className="btn primary" href={href(`/projekt/material/seite/?id=${projectId}&m=${x.id}`)}>
            Lesen
          </a>
          {canEdit && (
            <a className="btn" href={href(`/projekt/material/seite/?id=${projectId}&m=${x.id}&bearbeiten=1`)}>
              Schreiben
            </a>
          )}
        </>
      )}
      {x.kind === 'blatt' && (
        <>
          <a className="btn primary" href={href(`/projekt/material/blatt/?id=${projectId}&m=${x.id}`)}>
            {canEdit ? 'Bearbeiten' : 'Ansehen'}
          </a>
          {canEdit && <CopyMenu projectId={projectId} id={x.id} />}
        </>
      )}
      {canEdit && (x.kind === 'roh' || x.kind === 'entwurf') && (
        <a className="btn primary" href={href(`/projekt/material/roh/?id=${projectId}&m=${x.id}`)}>
          Ordnen
        </a>
      )}
      {x.kind === 'layout' && (
        <a className="btn primary" href={href(`/projekt/material/layout/?id=${projectId}&m=${x.id}`)}>
          {canEdit ? 'Bearbeiten' : 'Ansehen'}
        </a>
      )}
      {x.kind === 'uebung' && (
        <>
          <a className="btn primary" href={href(`/projekt/material/uebung/?id=${projectId}&m=${x.id}${canEdit ? '&ausprobieren=1' : ''}`)}>
            {canEdit ? 'Ausprobieren' : 'Üben'}
          </a>
          {canEdit && (
            <a className="btn" href={href(`/projekt/material/uebung/?id=${projectId}&m=${x.id}`)}>
              Bearbeiten
            </a>
          )}
        </>
      )}
      {canEdit && (x.mime ?? '').startsWith('audio/') && (
        <a className="btn" href={href(`/projekt/material/audio/?id=${projectId}&m=${x.id}`)}>
          Bearbeiten
        </a>
      )}
      {x.kind === 'link' && x.url && (
        <a className="btn primary" href={x.url} target="_blank" rel="noopener noreferrer">
          Öffnen ↗
        </a>
      )}
      {x.kind === 'video' && x.url && !embed && (
        <a className="btn primary" href={x.url} target="_blank" rel="noopener noreferrer">
          Video öffnen ↗
        </a>
      )}
      {x.mime === 'application/pdf' && (
        <button className={`btn ${open ? 'on' : 'primary'}`} onClick={onToggle}>
          {open ? 'Zuklappen' : 'Ansehen'}
        </button>
      )}
      {x.fileName && (
        <a className="btn" href={fileUrl(projectId, x.id, !viewable)} target={viewable ? '_blank' : undefined} rel="noopener">
          {viewable ? 'In neuem Tab' : `Herunterladen (${mb(x.size)})`}
        </a>
      )}
    </>
  );
}

/** Schlagworte: Chips mit ×, neues Schlagwort mit Eingabe und Enter (oder Komma) */
export function TagEditor({ tags, all, onChange, compact = false }: { tags: string[]; all: string[]; onChange: (tags: string[]) => void; compact?: boolean }) {
  const [text, setText] = useState('');
  const add = (value = text) => {
    const more = value.split(',').map((t) => t.trim()).filter(Boolean);
    setText('');
    if (more.length) onChange([...new Set([...tags, ...more])]);
  };
  return (
    <span className={m.tagEdit}>
      {tags.map((t) => (
        <span key={t} className={m.tag}>
          {t}
          <button onClick={() => onChange(tags.filter((x) => x !== t))} aria-label={`Schlagwort ${t} entfernen`} title="Entfernen">
            <Icon name="close" size={10} />
          </button>
        </span>
      ))}
      <input
        className={m.tagInput}
        value={text}
        list="material-schlagworte"
        placeholder={tags.length || compact ? '+ Schlagwort' : '+ Schlagwort, z. B. Einführung'}
        onChange={(e) => (e.target.value.includes(',') ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => e.key === 'Enter' && add()}
        onBlur={() => add()}
      />
      <datalist id="material-schlagworte">
        {all.filter((t) => !tags.includes(t)).map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </span>
  );
}

/** Auswahl, für wen: alle Lernenden, bestimmte Gruppen, bestimmte Personen */
export function AudiencePicker({ target, value, onChange }: { target: Target; value: Audience | null; onChange: (a: Audience | null) => void }) {
  const [mode, setMode] = useState<'all' | 'some'>(value ? 'some' : 'all');
  const a = value ?? { groups: [], users: [] };
  const flip = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const set = (next: Audience) => onChange(next.groups.length || next.users.length ? next : { groups: [], users: [] });
  return (
    <div className={m.audience}>
      <div className="seg" role="group" aria-label="Für wen">
        <button className={`btn ${mode === 'all' ? 'on' : ''}`} onClick={() => (setMode('all'), onChange(null))}>
          Alle Lernenden
        </button>
        <button className={`btn ${mode === 'some' ? 'on' : ''}`} onClick={() => (setMode('some'), onChange(a))}>
          Bestimmte Gruppen oder Lernende
        </button>
      </div>
      {mode === 'some' && (
        <div className={m.pick}>
          {target.mode === 'group' && (
            <div>
              <div className="label">Gruppen</div>
              {target.groups.length === 0 && <p className="muted">Noch keine Gruppen gebildet.</p>}
              {target.groups.map((g) => (
                <label key={g.id} className={m.check}>
                  <input type="checkbox" checked={a.groups.includes(g.id)} onChange={() => set({ ...a, groups: flip(a.groups, g.id) })} /> {g.title}
                </label>
              ))}
            </div>
          )}
          <div>
            <div className="label">Einzelne Lernende</div>
            {target.members.length === 0 && <p className="muted">Noch keine Lernenden im Projekt.</p>}
            {target.members.map((u) => (
              <label key={u.id} className={m.check}>
                <input type="checkbox" checked={a.users.includes(u.id)} onChange={() => set({ ...a, users: flip(a.users, u.id) })} /> {u.name}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Fenster „Für wen?“ für ein Material im Projekt */
export function AudienceDialog({ projectId, x, target, onClose, onSaved, onError }: { projectId: number; x: Material; target: Target; onClose: () => void; onSaved: () => void; onError: (e: unknown) => void }) {
  const [a, setA] = useState<Audience | null>(x.audience);
  // Freigeben gehört mit in dieses Fenster (Jo, 29. Dezember 2026: ein Knopf statt Freigeben/Verbergen daneben)
  const [visible, setVisible] = useState(x.visible);
  const empty = !!a && !a.groups.length && !a.users.length;
  async function save() {
    await patch(`/api/projects/${projectId}/materials/${x.id}`, { visible, audience: a && (a.groups.length || a.users.length) ? a : null }).then(onSaved, onError);
  }
  return (
    <div className="modal-bg" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Für wen">
        <h2>Wer sieht „{x.title}“?</h2>
        <div className="seg" role="radiogroup" aria-label="Freigabe" style={{ marginBottom: 10 }}>
          <button className={`btn ${!visible ? 'on' : ''}`} role="radio" aria-checked={!visible} onClick={() => setVisible(false)}>
            Noch unsichtbar
          </button>
          <button className={`btn ${visible ? 'on' : ''}`} role="radio" aria-checked={visible} onClick={() => setVisible(true)}>
            Freigegeben
          </button>
        </div>
        <AudiencePicker target={target} value={a} onChange={setA} />
        <p className="muted">{visible ? 'Die Gewählten sehen das Material.' : 'Nur Lehrkräfte sehen es; die Auswahl gilt, sobald du es freigibst.'}</p>
        <div className="row">
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={empty} onClick={save}>
            Speichern
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Übernehmen aus den „Materialien“ in ein Projekt (Kopie). Mit fester `to` wählt man das Material (Projektseite),
 * mit festem `item` das Projekt (Materialien-Seite).
 */
export function CopyDialog(props: { werkstatt: number; item?: Material; library?: Material[]; to?: Target; targets: Target[]; onClose: () => void; onDone: (msg: string, projectId: number) => void; onError: (e: unknown) => void }) {
  const [toId, setToId] = useState<number | null>(props.to?.id ?? props.targets[0]?.id ?? null);
  const [picked, setPicked] = useState<Set<number>>(new Set(props.item ? [props.item.id] : []));
  const [a, setA] = useState<Audience | null>(null);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const target = props.to ?? props.targets.find((t) => t.id === toId) ?? null;
  const empty = !!a && !a.groups.length && !a.users.length;
  useEffect(() => setA(null), [toId]);

  async function run() {
    if (!target) return;
    setBusy(true);
    try {
      for (const id of picked) await post(`/api/projects/${props.werkstatt}/materials/${id}/kopieren`, { to: target.id, visible, audience: a && (a.groups.length || a.users.length) ? a : null });
      props.onDone(`${picked.size === 1 ? 'Ein Material' : `${picked.size} Materialien`} in „${target.title}“ übernommen${visible ? ' und freigegeben' : ' (noch unsichtbar)'}.`, target.id);
    } catch (e) {
      props.onError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-bg" onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`modal ${m.copyModal}`} role="dialog" aria-label="Ins Projekt übernehmen">
        <h2>{props.item ? `„${props.item.title}“ in ein Projekt übernehmen` : 'Aus deinen Materialien übernehmen'}</h2>
        {props.library && (
          <div className={m.pickList}>
            {props.library.length === 0 && (
              <p className="muted">
                Unter <a href={href('/materialien/')}>Materialien</a> im Portal ist noch nichts. Dort legst du Material einmal an und übernimmst es in beliebig viele Projekte.
              </p>
            )}
            {props.library.map((x) => (
              <label key={x.id} className={m.check}>
                <input type="checkbox" checked={picked.has(x.id)} onChange={() => setPicked((s) => (s.has(x.id) ? new Set([...s].filter((y) => y !== x.id)) : new Set([...s, x.id])))} />
                <span className={m.kind}>{kindLabel(x)}</span> {x.title}
                {x.tags.map((t) => (
                  <span key={t} className={m.tag}>
                    {t}
                  </span>
                ))}
              </label>
            ))}
          </div>
        )}
        {!props.to && (
          <div className="field">
            <label>Projekt</label>
            {props.targets.length === 0 ? (
              <p className="muted">Du hast noch kein Projekt.</p>
            ) : (
              <select value={toId ?? ''} onChange={(e) => setToId(Number(e.target.value))}>
                {props.targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        {target && <AudiencePicker key={target.id} target={target} value={a} onChange={setA} />}
        <label className={m.check}>
          <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} /> gleich freigeben (sonst zuerst unsichtbar wie neues Material)
        </label>
        <p className="muted">Übernommen wird eine Kopie: Änderungen hier ändern das Material in laufenden Projekten nicht.</p>
        <div className="row">
          <span className="grow" />
          <button className="btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={!target || !picked.size || empty || busy} onClick={run}>
            {busy ? 'Übernimmt …' : 'Übernehmen'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Ziele (eigene Projekte mit Gruppen und Lernenden) für die Auswahl */
export const loadTargets = () => get<{ projects: Target[] }>('/api/werkstatt/ziele').then((r) => r.projects);

export type AddKind = 'page' | 'blatt' | 'layout' | 'uebung' | 'audio' | 'link' | 'video' | 'file';

/** Formular zum Anlegen: Lernseite, Arbeitsblatt, Übung, Ton, Webseite, Video, Datei */
/** die Schritte beim Anlegen (Jo, 29. Dezember 2026) */
const STEPS: { k: AddKind | 'slides' | 'import'; icon: KindKey; title: string; line: string }[] = [
  { k: 'import', icon: 'roh', title: 'Material importieren', line: 'Aus Moodle, einer Webseite oder einem kopierten Ausschnitt, mit Bildquellen' },
  { k: 'page', icon: 'page', title: 'Webseite erstellen', line: 'Text, Bilder, Audios, Videos und Links an einem Ort' },
  { k: 'slides', icon: 'slides', title: 'Digitale Tafel gestalten', line: 'Für den Klassenbildschirm, zum Zeigen im Unterricht' },
  { k: 'layout', icon: 'layout', title: 'Printformate', line: 'Setzen Sie die Inhalte als Heft oder Poster um.' },
  { k: 'uebung', icon: 'uebung', title: 'Übungen erstellen', line: 'Nutzen Sie Ihre Materialien für digitale Übungen.' },
  { k: 'blatt', icon: 'blatt', title: 'Arbeitsblatt oder Klassenarbeit', line: 'Zum Ausdrucken, auf Wunsch mit digitaler Rückmeldung' },
];

export function AddForm({ projectId, maxMb, onAdded, onError, library = false, initial = 'page', initialLayout = 'broschuere', meId }: { projectId: number; maxMb: number; onAdded: () => void; onError: (e: unknown) => void; library?: boolean; initial?: AddKind; initialLayout?: LyKind; meId?: number }) {
  /** Webseiten des Projekts, aus denen ein Ausdruck seinen Inhalt holt */
  const [pages, setPages] = useState<{ id: number; title: string }[]>([]);
  const [fromPage, setFromPage] = useState(0);
  /** Übungen aus der Webseite (Jo, 29. Dezember 2026): gibt es nur eine, öffnet sie sich gleich mit den Vorschlägen */
  function pick(k: AddKind) {
    setKind(k);
    setFile(null);
    if (k === 'uebung' && pages.length === 1 && !library) {
      location.href = href(`/projekt/material/seite/?id=${projectId}&m=${pages[0].id}&uebung=1`);
      return;
    }
    setFromPage(k === 'uebung' && pages.length ? pages[0].id : 0);
  }
  /** Schritt 0 (Jo, 29. Dezember 2026): Material importieren → Rohmaterial ordnen → neue Webseite */
  const [importing, setImporting] = useState(false);
  async function importDone(d: Staged) {
    try {
      const body = await deflateText(partsToMd(d.parts, d.title), projectId);
      const r = await post<{ id: number }>(`/api/projects/${projectId}/materials/page`, { title: d.title || 'Webseite', note: '', visible: false, body });
      location.href = href(`/projekt/material/seite/?id=${projectId}&m=${r.id}&bearbeiten=1`);
    } catch (e) {
      onError(e);
    }
  }
  useEffect(() => {
    get<{ materials: Material[] }>(`/api/projects/${projectId}/materials`).then(
      (r) => setPages(r.materials.filter((x) => x.kind === 'page').map((x) => ({ id: x.id, title: x.title || 'Webseite' }))),
      () => {},
    );
  }, [projectId]);
  const [kind, setKind] = useState<AddKind>(initial);
  /** Fanzine, Broschüre, Poster oder Flyer (Wunsch Jo, 22. Dezember 2026): eigener Layout-Editor */
  const [layout, setLayout] = useState<LyKind>(initialLayout);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  // Hinweis für die Lernenden erst später an der Karte (Jo, 26. Dezember 2026: nicht schon beim Anlegen fragen)
  const note = '';
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [visibleRaw, setVisible] = useState(false);
  // in den Materialien gibt es keine Lernenden; sichtbar wird erst die Kopie im Projekt
  const visible = library ? true : visibleRaw;

  async function add() {
    setBusy(true);
    try {
      if (kind === 'layout') {
        const r = await post<{ id: number }>(`/api/projects/${projectId}/materials/page`, { kind: 'layout', title: title.trim() || LY_KIND_LABEL[layout], note, visible, body: JSON.stringify(newLayout(layout)) });
        location.href = href(`/projekt/material/layout/?id=${projectId}&m=${r.id}${fromPage ? `&seite=${fromPage}` : ''}`);
        return;
      }
      if (kind === 'blatt') {
        const r = await post<{ id: number }>(`/api/projects/${projectId}/materials/page`, { kind: 'blatt', title, note, visible, body: JSON.stringify(blankDoc(title.trim())) });
        location.href = href(`/projekt/material/blatt/?id=${projectId}&m=${r.id}`);
        return;
      }
      if (kind === 'uebung' && fromPage) {
        location.href = href(`/projekt/material/seite/?id=${projectId}&m=${fromPage}&uebung=1`);
        return;
      }
      if (kind === 'uebung') {
        const r = await post<{ id: number }>(`/api/projects/${projectId}/materials/page`, { kind: 'uebung', title: title.trim() || 'Übung', note, visible, body: JSON.stringify(blankUebung()) });
        location.href = href(`/projekt/material/uebung/?id=${projectId}&m=${r.id}`);
        return;
      }
      if (kind === 'audio') {
        location.href = href(`/projekt/material/audio/?id=${projectId}${title.trim() ? `&titel=${encodeURIComponent(title.trim())}` : ''}`);
        return;
      }
      if (kind === 'page') {
        const r = await post<{ id: number }>(`/api/projects/${projectId}/materials/page`, { title, note, visible });
        location.href = href(`/projekt/material/seite/?id=${projectId}&m=${r.id}&bearbeiten=1`);
        return;
      }
      if (kind === 'file' || (kind === 'video' && file)) {
        if (!file) return;
        const res = await fetch(`${API_URL}${BASE_PATH}/api/projects/${projectId}/materials/file?name=${encodeURIComponent(file.name)}&title=${encodeURIComponent(title)}&sichtbar=${visible ? 1 : 0}`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/octet-stream' },
          body: file,
        });
        const j = (await res.json().catch(() => ({}))) as { error?: string; id?: number };
        if (!res.ok) throw new ApiError(j.error ?? `Fehler ${res.status}`, res.status);
        if (note.trim() && j.id) await patch(`/api/projects/${projectId}/materials/${j.id}`, { note });
      } else await post(`/api/projects/${projectId}/materials`, { kind, url: url.trim(), title, note, visible });
      setUrl('');
      setTitle('');
      setFile(null);
      onAdded();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }

  const ready = kind === 'page' || kind === 'blatt' || kind === 'layout' || kind === 'uebung' || kind === 'audio' ? true : kind === 'file' ? !!file : kind === 'video' ? !!file || url.trim().startsWith('http') : url.trim().startsWith('http');
  return (
    <section className={`panel ${m.add}`}>
      {importing && <MoodleImport project={projectId} what="eine neue Webseite" onDone={(d) => void importDone(d)} onClose={() => (setImporting(false), onAdded())} />}
      {/*
        Drei Schritte statt einer Liste von Arten (Jo, 29. Dezember 2026): Webseite als Mitte (Medien und Links gehören
        dort hinein), daraus Präsentation, Ausdruck und Übungen, dann Arbeitsblatt oder Klassenarbeit. Einzelne Dateien
        und Links nur noch klein darunter.
      */}
      <ol className={m.steps} role="radiogroup" aria-label="Was möchtest du erstellen?">
        {STEPS.filter((x) => !(library && x.k === 'slides')).map((x, n) => (
          <li key={x.k}>
            {x.k === 'import' ? (
              <button className={m.step} onClick={() => setImporting(true)}>
                <span className={m.stepNo}>{n}</span>
                <KindIcon k={x.icon} size={30} />
                <strong>{x.title}</strong>
                <span className={m.stepLine}>{x.line}</span>
              </button>
            ) : x.k === 'slides' ? (
              <div className={m.step}>
                <span className={m.stepNo}>{n}</span>
                <KindIcon k={x.icon} size={30} />
                <strong>{x.title}</strong>
                <span className={m.stepLine}>{x.line}</span>
                <span className={m.stepLinks}>
                  <a className="btn" href={href(`/projekt/folien/?id=${projectId}${meId ? `&bereich=t${meId}` : ''}`)}>
                    Folien
                  </a>
                  <a className="btn" href={href(`/projekt/pinnwand/?id=${projectId}${meId ? `&bereich=t${meId}` : ''}`)}>
                    Pinnwand
                  </a>
                </span>
              </div>
            ) : (
              <button role="radio" aria-checked={kind === x.k} className={`${m.step} ${kind === x.k ? m.on : ''}`} onClick={() => pick(x.k as AddKind)}>
                <span className={m.stepNo}>{n}</span>
                <KindIcon k={x.icon} size={30} />
                <strong>{x.title}</strong>
                <span className={m.stepLine}>{x.line}</span>
              </button>
            )}
          </li>
        ))}
      </ol>
      <div className={m.more} role="radiogroup" aria-label="Einzeln hinzufügen">
        <span className="muted">Einzeln hinzufügen:</span>
        {(
          [
            ['file', 'PDF, Dokument, Bild'],
            ['audio', 'Ton'],
            ['video', 'Video'],
            ['link', 'Link'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} role="radio" aria-checked={kind === k} className={`${m.moreBtn} ${kind === k ? m.on : ''}`} onClick={() => (setKind(k), setFile(null))}>
            {l}
          </button>
        ))}
      </div>
      <div className={m.fields}>
        {kind === 'page' && (
          <p className={`muted ${m.span}`}>
            Die Webseite ist die Mitte deines Materials: Text, Bilder, Audios, Videos und Links zu anderen Webseiten an einem Ort, am Handy wie am Bildschirm gut lesbar. Inhalte lassen sich aus Word, Moodle oder dem Netz übernehmen.
          </p>
        )}
        {(kind === 'layout' || kind === 'uebung') && pages.length > 0 && (
          <div className="field">
            <label>{kind === 'uebung' ? 'Übungen aus der Webseite' : 'Inhalt aus der Webseite'}</label>
            <select value={fromPage} onChange={(e) => setFromPage(Number(e.target.value))}>
              <option value={0}>{kind === 'uebung' ? 'ohne Webseite (leere Übung)' : 'leer beginnen'}</option>
              {pages.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          </div>
        )}
        {kind === 'blatt' && (
          <p className={`muted ${m.span}`}>
            Zum Ausdrucken: Material mit Zeilenzählung, Bilder, Aufgaben, Schreiblinien oder Karos, auf Wunsch als Broschüre. Mit dem persönlichen QR-Code aus Autogra.fi geben die Lernenden ihr Blatt ab und bekommen eine digitale Rückmeldung.
          </p>
        )}
        {kind === 'layout' && (
          <div className={m.span}>
            <div className="seg" role="group" aria-label="Was entsteht">
              {(['broschuere', 'poster', 'zine', 'flyer'] as const).map((k) => (
                <button key={k} className={`btn ${layout === k ? 'on' : ''}`} onClick={() => setLayout(k)}>
                  {LY_KIND_LABEL[k]}
                </button>
              ))}
            </div>
            <p className="muted">
              {layout === 'zine'
                ? 'Mini-Zine: acht A7-Seiten, gedruckt auf ein A4-Blatt (längs falten, einmal einschneiden, zum Heft falten).'
                : layout === 'broschuere'
                  ? 'Heft im Format A5 mit Doppelseiten, gedruckt als Broschüre (die erste Seite neben der letzten).'
                  : layout === 'poster'
                    ? 'Poster im Format A1 (A3 bis A0 einstellbar), mit Navigator; druckbar auch in Kacheln auf A4 oder A3 zum Zusammenkleben.'
                    : 'Flyer oder Plakat auf A4 mit drei Spalten.'}{' '}
              Die Seiten sind leer, mit Gestaltungsraster: Rahmen frei setzen, Text durch Rahmen fließen lassen, Bilder filtern.
            </p>
          </div>
        )}
        {kind === 'uebung' && (
          <p className={`muted ${m.span}`}>
            Zum Üben mit sofortiger Rückmeldung: Auswahl, Paare zuordnen, Gruppen zuordnen, Reihenfolge, Lückentext und Bild markieren, mit Bildern und Tönen. Am Handy und mit der Tastatur bedienbar.
          </p>
        )}
        {kind === 'audio' && (
          <p className={`muted ${m.span}`}>
            Im Audioeditor aufnehmen oder Sounds importieren, auf mehreren Spuren schneiden und mischen, z. B. für Hörtexte, Aussprache oder Anweisungen. Gespeichert wird der Ton als Material.
          </p>
        )}
        {kind === 'file' && (
          <p className={`${m.hint} ${m.span}`}>
            Überleg dir, auf welchen Geräten die Lernenden das Material ansehen werden. PDFs und Word-Dateien sind am Handy oft mühsam zu lesen; eine Webseite passt sich
            jedem Bildschirm an.
          </p>
        )}
        {(kind === 'link' || kind === 'video') && (
          <div className="field">
            <label>{kind === 'video' ? 'Adresse (YouTube, Vimeo oder andere Seite)' : 'Adresse der Webseite'}</label>
            <input value={url} onChange={(e) => setUrl(e.target.value)} disabled={!!file} />
          </div>
        )}
        {(kind === 'video' || kind === 'file') && (
          <div className="field">
            <label>{kind === 'video' ? `oder Videodatei (MP4, WebM, bis ${maxMb} MB)` : `Datei (PDF, DOCX, ODT, PPTX, Bild …, bis ${maxMb} MB)`}</label>
            <input
              type="file"
              accept={kind === 'video' ? 'video/mp4,video/webm' : '.pdf,.docx,.odt,.pptx,.odp,.xlsx,.txt,.md,.png,.jpg,.jpeg,.webp,.mp3,.m4a,.wav,.ogg'}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
        )}
        <div className="field">
          <label>Titel (optional)</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
      </div>
      <div className="row">
        {!library && (
          <label className={m.check}>
            <input type="checkbox" checked={visibleRaw} onChange={(e) => setVisible(e.target.checked)} /> gleich für die Lernenden freigeben
          </label>
        )}
        <span className="grow" />
        <button className="btn primary" disabled={!ready || busy} onClick={add}>
          {busy ? 'Lädt …' : kind === 'page' ? 'Seite anlegen' : kind === 'blatt' ? 'Blatt anlegen' : kind === 'layout' ? `${LY_KIND_LABEL[layout]} anlegen` : kind === 'uebung' ? (fromPage ? 'Webseite öffnen' : 'Übung anlegen') : kind === 'audio' ? 'Audioeditor öffnen' : library ? 'Anlegen' : visible ? 'Veröffentlichen' : 'Anlegen (noch unsichtbar)'}
        </button>
      </div>
    </section>
  );
}
