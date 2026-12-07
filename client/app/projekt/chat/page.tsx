'use client';
/** Chat als eigene Seite (Kachel „Chat“); dieselbe Leiste lässt sich auf jeder Projektseite rechts zuschalten. */
import { useEffect, useState } from 'react';
import { ChatPanel } from '@/components/ChatPanel';
import { ProjectShell } from '@/components/ProjectShell';
import { Topbar } from '@/components/Topbar';
import { get, href } from '@/lib/api';
import type { ProjectView } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';

export default function ChatPage() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const id = idParam ? Number(idParam) : NaN;
  const wanted = useQuery('bereich');
  const [project, setProject] = useState<ProjectView | null>(null);
  useEffect(() => {
    if (me === null) location.replace(href('/'));
  }, [me]);
  useEffect(() => {
    if (Number.isInteger(id)) get<ProjectView>(`/api/projects/${id}`).then(setProject, () => setProject(null));
  }, [id]);
  if (!me || !project) return <Topbar me={me ?? null} />;
  return (
    <ProjectShell me={me} project={project} info={{ key: 'chat', title: 'Chat', text: `## Absprechen
Hier sprecht ihr euch ab. Beiträge lassen sich in die Mindmap ziehen.

## Bilder
- [[icon:camera]] neben dem Eingabefeld nimmt ein Bild auf (Ecken werden erkannt und gerade gezogen); es geht mit der nächsten Nachricht mit.
- [[Text erkennen]] an einem Bild legt den gelesenen Text ins Eingabefeld, sofern die Texterkennung eingerichtet ist.` }} where="Chat" fill>
      <ChatPanel me={me} project={project} wanted={wanted} />
    </ProjectShell>
  );
}
