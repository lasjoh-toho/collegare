'use client';
/**
 * Ton als Material (Wunsch Jo, 7. Dezember 2026): Lehrkräfte nehmen Hörtexte, Aussprache oder Anweisungen auf,
 * öffnen eine Tondatei und schneiden sie zurecht. Gespeichert wird eine WAV-Datei als Material; ohne „m“ entsteht
 * sie beim ersten Speichern. Lernende sehen nur den Spieler.
 */
import { useEffect, useState } from 'react';
import { AudioEditor } from '@/components/AudioEditor';
import { noteSounds } from '@/lib/noteSounds';
import { fileUrl } from '@/components/Materials';
import { ProjectShell } from '@/components/ProjectShell';
import { Topbar } from '@/components/Topbar';
import { API_URL, ApiError, BASE_PATH, get, href, patch } from '@/lib/api';
import type { ProjectView } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';

const INFO = `## Spuren
Jede Aufnahme und jeder importierte Sound liegt auf einer eigenen Spur. Abgespielt und gespeichert wird die Mischung aller Spuren. Links an jeder Spur: Name, M (stumm), S (nur diese Spur hören) und die Lautstärke. Die farbige Leiste über dem Ton ziehst du, um die Spur zeitlich zu verschieben; unter „Spuren“ geht das auch mit Knöpfen, dazu Teilen, Doppeln, Reihenfolge und Zusammenmischen.

## Aufnehmen und Sounds importieren
„Aufnehmen“ nimmt in die gewählte Spur an der Schreibmarke auf, „In neue Spur“ in eine neue, z. B. Sprache über Musik. Die anderen Spuren laufen beim Aufnehmen mit. „Importieren“ legt Tondateien (MP3, WAV, M4A, OGG, WebM, auch mehrere) als neue Spuren an die Schreibmarke; Dateien lassen sich auch einfach auf die Spuren ziehen. „Aus Notizen“ holt Tonaufnahmen aus „Notizen und Quellen“ dieses Projekts als neue Spur.

## Markieren und schneiden
Klick in eine Spur wählt sie und setzt die Schreibmarke, Ziehen markiert, Umschalt+Klick erweitert die Markierung. Schneiden, Effekte und Lautstärke wirken auf die gewählte Spur: auf die Markierung oder ohne Markierung auf die ganze Spur.

## Tastatur
Leertaste spielt ab oder stoppt, Pfeile links und rechts bewegen die Schreibmarke um 0,1 s (mit Alt um 1 s), mit Umschalt markieren sie, Pfeile hoch und runter wechseln die Spur. Entf löscht die Markierung, Strg+X, C, V, A und Z wie gewohnt. + und − zoomen, Strg+Mausrad auch.

## Speichern
„Sprache“ speichert die Mischung klein in Mono, „Musik“ in CD-Qualität. Der Ton liegt danach als Material vor und lässt sich wie jedes Material in Projekte übernehmen. Die einzelnen Spuren werden mitgespeichert: Beim nächsten Öffnen sind alle Spuren mit Lage, Lautstärke, stumm und solo wieder da. Lernende hören nur die Mischung.

## Übersicht
Über den Spuren zeigt die Übersicht die ganze Aufnahme. Der helle Rahmen ist der sichtbare Ausschnitt: Rahmen ziehen verschiebt ihn, die Griffe links und rechts machen ihn größer oder kleiner, ein Klick daneben springt dorthin. Doppelklick zeigt wieder alles.`;

export default function AudioPage() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const mParam = useQuery('m');
  const titleParam = useQuery('titel');
  const id = idParam ? Number(idParam) : NaN;
  const [mid, setMid] = useState<number | null>(null);
  const [project, setProject] = useState<ProjectView | null>(null);
  const [title, setTitle] = useState('');
  const [savedTitle, setSavedTitle] = useState('');
  const [canEdit, setCanEdit] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const [tracksSrc, setTracksSrc] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [ok, setOk] = useState('');

  useEffect(() => setMid(mParam ? Number(mParam) : null), [mParam]);
  useEffect(() => {
    if (titleParam && !mParam) setTitle(titleParam);
  }, [titleParam, mParam]);
  useEffect(() => {
    if (!Number.isInteger(id)) return;
    get<ProjectView>(`/api/projects/${id}`).then(setProject, (e) => setError(String(e.message ?? e)));
    get<{ materials: { id: number; title: string; mime: string | null }[]; canEdit: boolean }>(`/api/projects/${id}/materials`).then(
      (r) => {
        setCanEdit(r.canEdit);
        const m = mParam ? r.materials.find((x) => x.id === Number(mParam)) : null;
        if (mParam && !m) setError('Ton nicht gefunden');
        if (m) {
          setTitle(m.title);
          setSavedTitle(m.title);
          setSrc(fileUrl(id, m.id));
          setTracksSrc(`${API_URL}${BASE_PATH}/api/projects/${id}/materials/${m.id}/spuren`);
        }
      },
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, [id, mParam]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function save(wav: Blob, info: { tracks: () => Blob }) {
    let at = mid;
    const name = `${(title.trim() || 'Ton').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80)}.wav`;
    if (mid === null) {
      const res = await fetch(`${API_URL}${BASE_PATH}/api/projects/${id}/materials/file?name=${encodeURIComponent(name)}&title=${encodeURIComponent(title.trim() || 'Ton')}&sichtbar=0`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/octet-stream' },
        body: wav,
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string; id?: number };
      if (!res.ok || !j.id) throw new ApiError(j.error ?? `Fehler ${res.status}`, res.status);
      setMid(j.id);
      at = j.id;
      history.replaceState(null, '', href(`/projekt/material/audio/?id=${id}&m=${j.id}`));
    } else {
      const res = await fetch(`${API_URL}${BASE_PATH}/api/projects/${id}/materials/${mid}/datei?name=${encodeURIComponent(name)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/octet-stream' },
        body: wav,
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new ApiError(j.error ?? `Fehler ${res.status}`, res.status);
      if (title.trim() && title !== savedTitle) await patch(`/api/projects/${id}/materials/${mid}`, { title: title.trim() });
    }
    // Einzelspuren neben der Mischung ablegen, damit sie sich wieder bearbeiten lassen
    const tr = await fetch(`${API_URL}${BASE_PATH}/api/projects/${id}/materials/${at}/spuren`, { method: 'PUT', credentials: 'include', headers: { 'content-type': 'application/octet-stream' }, body: info.tracks() });
    if (!tr.ok) {
      const j = (await tr.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(`Die Mischung ist gespeichert, die Einzelspuren nicht: ${j.error ?? `Fehler ${tr.status}`}`, tr.status);
    }
    setSavedTitle(title);
    setOk('Gespeichert');
    setTimeout(() => setOk(''), 2500);
  }

  if (!me || !project) return <Topbar me={me ?? null} />;
  const back = project.werkstatt ? '/materialien/' : `/projekt/material/?id=${id}`;
  return (
    <ProjectShell
      me={me}
      project={project}
      where="Material"
      fill
      info={{ key: 'audio', title: 'Ton aufnehmen und bearbeiten', text: INFO }}
      crumbs={
        canEdit ? (
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => mid !== null && title.trim() && title !== savedTitle && void patch(`/api/projects/${id}/materials/${mid}`, { title: title.trim() }).then(() => setSavedTitle(title))}
            placeholder="Titel"
            aria-label="Titel"
            style={{ font: 'inherit', fontWeight: 600, border: '1px solid transparent', borderRadius: 6, background: 'transparent', color: 'inherit', padding: '2px 6px' }}
            size={Math.max(12, Math.min(40, title.length + 2))}
          />
        ) : (
          <span className="muted">{title}</span>
        )
      }
      actions={
        <>
          {ok && <span className="muted">{ok}</span>}
          <a className="btn" href={href(back)}>
            ← {project.werkstatt ? 'Materialien' : 'Material'}
          </a>
        </>
      }
    >
      {error && <div className="error">{error}</div>}
      {canEdit ? (
        <AudioEditor src={src} tracksSrc={tracksSrc} onSave={save} saveLabel="Speichern" maxBytes={(project.settings.maxFileMb ?? 50) * 1024 * 1024} onDirty={setDirty} noteSounds={() => noteSounds(id)} />
      ) : (
        src && (
          <div style={{ padding: 24 }}>
            <audio src={src} controls style={{ width: '100%', maxWidth: 640 }} />
          </div>
        )
      )}
    </ProjectShell>
  );
}
