'use client';
/**
 * Rohmaterial und Entwurf ordnen (Jo, 28. Dezember 2026): Übernommenes (bisher aus Moodle) liegt als eigener Eintrag
 * in der Materialübersicht. Hier werden Abschnitte verbunden, geteilt und eingestuft wie in der Ausarbeitung; daraus
 * entsteht eine neue Lernseite oder Broschüre. „Entwurf“ heißt derselbe Eintrag, wenn er als eigene Arbeit gilt.
 */
import { useEffect, useState } from 'react';
import { ProjectShell } from '@/components/ProjectShell';
import { MoodleStaging } from '@/components/MoodleStaging';
import { ApiError, get, href, patch, post } from '@/lib/api';
import { deflateText, inflateAbs } from '@/lib/layoutAssets';
import { newLayout } from '@/lib/layout';
import { RAW_LABEL, parseRaw, partsToMd, rawBody, type RawKind, type Staged } from '@/lib/moodleImport';
import type { ProjectView } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';

export default function RohPage() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const mParam = useQuery('m');
  const id = idParam ? Number(idParam) : NaN;
  const mid = mParam ? Number(mParam) : NaN;
  const [project, setProject] = useState<ProjectView | null>(null);
  const [staged, setStaged] = useState<Staged | null>(null);
  const [kind, setKind] = useState<RawKind>('roh');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!Number.isInteger(id) || !Number.isInteger(mid)) return;
    get<ProjectView>(`/api/projects/${id}`).then(setProject, (e) => setError(String(e.message ?? e)));
    get<{ page: { title: string; body: string; kind: string } }>(`/api/projects/${id}/materials/${mid}`).then(
      (r) => {
        const s = parseRaw(inflateAbs(r.page.body, id));
        if (!s) return setError('Dieses Material lässt sich hier nicht ordnen.');
        setKind(r.page.kind === 'entwurf' ? 'entwurf' : 'roh');
        setStaged({ ...s, title: r.page.title || s.title });
      },
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, [id, mid]);

  const fail = (e: unknown) => setStatus(`Nicht gespeichert: ${e instanceof ApiError ? e.message : String(e)}`);
  async function store(s: Staged) {
    try {
      await patch(`/api/projects/${id}/materials/${mid}`, { title: s.title, body: await deflateText(rawBody(s), id) });
      setStatus(`Gespeichert als ${RAW_LABEL[kind]}`);
    } catch (e) {
      fail(e);
    }
  }
  async function reclass(k: RawKind) {
    try {
      await patch(`/api/projects/${id}/materials/${mid}`, { kind: k });
      setKind(k);
      setStatus(`Jetzt ${RAW_LABEL[k]}`);
    } catch (e) {
      fail(e);
    }
  }
  /** neue Lernseite (unsichtbar, bis man sie freigibt) und gleich zum Schreiben öffnen */
  async function toPage(s: Staged) {
    try {
      const body = await deflateText(partsToMd(s.parts, s.title), id);
      const r = await post<{ id: number }>(`/api/projects/${id}/materials/page`, { kind: 'page', title: s.title, visible: false, body });
      location.href = href(`/projekt/material/seite/?id=${id}&m=${r.id}&bearbeiten=1`);
    } catch (e) {
      fail(e);
    }
  }
  /** neue Broschüre; der Layout-Editor setzt das Rohmaterial beim Öffnen ein */
  async function toLayout(s: Staged) {
    try {
      await store(s);
      const r = await post<{ id: number }>(`/api/projects/${id}/materials/page`, { kind: 'layout', title: s.title, visible: false, body: JSON.stringify(newLayout('broschuere')) });
      location.href = href(`/projekt/material/layout/?id=${id}&m=${r.id}&roh=${mid}`);
    } catch (e) {
      fail(e);
    }
  }

  if (!project || !staged || !me) return <main style={{ padding: 24 }}>{error || 'Lädt …'}</main>;
  return (
    <ProjectShell me={me} project={project} where="Material" fill actions={<a className="btn" href={href(project.werkstatt ? '/materialien/' : `/projekt/material/?id=${id}`)}>← {project.werkstatt ? 'Materialien' : 'Material'}</a>}>
      <MoodleStaging
        page
        staged={staged}
        meId={me.id}
        takes={[
          { label: 'Neue Broschüre daraus', run: (s) => void toLayout(s) },
          { label: 'Neue Lernseite daraus', run: (s) => void toPage(s) },
        ]}
        onChange={(s) => void store(s)}
        kind={kind}
        onKind={(k) => void reclass(k)}
        status={status}
      />
    </ProjectShell>
  );
}
