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
  // Kopfzeile (Wunsch Jo, 10. Dezember 2026): Auswahl unter dem Namen, „Einfügen“ oben rechts, Gliederung über das Symbol oben rechts
  const [under, setUnder] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const [lineOn, setLineOn] = useState(false);
  useEffect(() => {
    try {
      const v = localStorage.getItem('collegare-notizen-gliederung');
      setLineOn(v ? v === '1' : window.innerWidth >= 1000);
    } catch {}
  }, []);
  const setLine = (on: boolean) => {
    setLineOn(on);
    try {
      localStorage.setItem('collegare-notizen-gliederung', on ? '1' : '0');
    } catch {}
  };
  useEffect(() => {
    if (me === null) location.replace(href('/'));
  }, [me]);
  useEffect(() => {
    if (Number.isInteger(id)) get<ProjectView>(`/api/projects/${id}`).then(setProject, () => setProject(null));
  }, [id]);
  if (!me || !project) return <Topbar me={me ?? null} />;
  return (
    <ProjectShell
      me={me}
      project={project}
      underName={<span ref={setUnder} style={{ display: 'contents' }} />}
      actions={<span ref={setActions} style={{ display: 'contents' }} />}
      outline={{ on: lineOn, toggle: () => setLine(!lineOn) }}
      info={{ key: 'notizen', title: 'Notizen und Quellen', text: `## Festhalten
Haltet hier fest, was ihr bei der Recherche findet: Gedanken als Notiz, Bücher und Artikel als Quelle mit Fundstelle, Webseiten als Link. [[icon:plusCircle|Einfügen]] oben rechts wählt, was ihr ablegt (Notiz, Foto, Bild, Ton, Video, Link, Quelle, Daten); [[+ Neue Notiz]] unten legt gleich eine Notiz an; Doppelklick auf eine Notiz bearbeitet sie.

## Quellen angeben
- Eingefügter Text fragt nach seiner Herkunft; erst mit Angabe lässt sich die Notiz speichern.
- Eine eingefügte Adresse allein landet im Feld Material: Die Notiz wird ein Link mit Vorschaubild, ein Klick darauf öffnet die Seite.

## Bilder und Texterkennung
- [[icon:camera|Foto]] fotografiert ein Blatt, eine Buchseite oder ein Tafelbild mit dem Dokumentenscanner und rückt es gerade; die Notiz merkt sich, ob Handschrift oder gedruckter Text darauf steht. Welche Medien (Foto, Bild, Ton, Video) gehen, legt die Lehrkraft fest.
- [[Text erkennen]] liest den Text auf dem Bild; vergleicht ihn mit dem Bild, bevor ihr ihn verwendet.

## Weiterverwenden
- Oben links wählt ihr, was ihr seht: mit deinem Namen deine eigenen Notizen samt den privaten, mit dem Namen der Gruppe alles, was die Gruppe sieht, mit dem Projekttitel, was für alle freigegeben ist.
- Jede Notiz lässt sich in die Mindmap ziehen; überarbeitet ihr sie, ändert sich die Karte mit.
- [[icon:outline|Gliederung]]: Notizen auf einen Punkt ziehen hängt sie an, auf die Linie gezogen entsteht ein neuer Punkt.` }} where="Notizen und Quellen" phase="research" fill>
      <NotesPanel me={me} project={project} wanted={wanted} line={{ on: lineOn, set: setLine }} head={{ under, actions }} />
    </ProjectShell>
  );
}
