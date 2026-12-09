'use client';
/** Notizen und Quellen als eigene Seite (Kachel in der Phase Recherche); dieselbe Leiste lässt sich rechts zuschalten. */
import { useEffect, useState } from 'react';
import { NotesPanel } from '@/components/NotesPanel';
import { ProjectShell } from '@/components/ProjectShell';
import { Topbar } from '@/components/Topbar';
import { get, href } from '@/lib/api';
import type { ProjectView } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';

export default function NotesPage() {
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
    <ProjectShell me={me} project={project} info={{ key: 'notizen', title: 'Notizen und Quellen', text: `## Festhalten
Haltet hier fest, was ihr bei der Recherche findet: Gedanken als Notiz, Bücher und Artikel als Quelle mit Fundstelle, Webseiten als Link. [[+ Neue Notiz]] unten legt etwas an; Doppelklick auf eine Notiz bearbeitet sie.

## Quellen angeben
- Eingefügter Text fragt nach seiner Herkunft; erst mit Angabe lässt sich die Notiz speichern.
- Eine eingefügte Adresse allein landet im Feld Material: Die Notiz wird ein Link mit Vorschaubild, ein Klick darauf öffnet die Seite.

## Bilder und Texterkennung
- [[icon:camera|Foto]] fotografiert ein Blatt, eine Buchseite oder ein Tafelbild mit dem Dokumentenscanner und rückt es gerade; die Notiz merkt sich, ob Handschrift oder gedruckter Text darauf steht. Welche Medien (Foto, Bild, Ton, Video) gehen, legt die Lehrkraft fest.
- [[Text erkennen]] liest den Text auf dem Bild; vergleicht ihn mit dem Bild, bevor ihr ihn verwendet.

## Weiterverwenden
- Das Auswahlfeld oben zeigt eure privaten Notizen, die der Gruppe oder das, was alle für alle freigegeben haben.
- Jede Notiz lässt sich in die Mindmap ziehen; überarbeitet ihr sie, ändert sich die Karte mit.
- [[icon:outline|Gliederung]]: Notizen auf einen Punkt ziehen hängt sie an, auf die Linie gezogen entsteht ein neuer Punkt.` }} where="Notizen und Quellen" phase="research" fill>
      <NotesPanel me={me} project={project} wanted={wanted} />
    </ProjectShell>
  );
}
