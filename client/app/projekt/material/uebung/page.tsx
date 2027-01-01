'use client';
/**
 * Übung (Material, Art „uebung“, Wunsch Jo, 7. Dezember 2026): geschlossene Formate wie bei LearningApps, aber
 * einfacher als LearningApps und H5P: kein Formular je Format, sondern alle Aufgaben untereinander auf einer Seite,
 * bearbeitet so, wie Lernende sie sehen (WYSIWYG, Menüband darüber). Format wählen unter „Einfügen“, dann direkt in
 * die Aufgabe schreiben. „Ausprobieren“ zeigt die Lernansicht. Lernende sehen nur die Lernansicht.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioEditor } from '@/components/AudioEditor';
import { freshIds, fromElements, registerObjectClip, type ObjEditor } from '@/lib/objectClip';
import { noteSounds } from '@/lib/noteSounds';
import { Icon } from '@/components/Icon';
import { ImageMenu, fetchWebImage } from '@/components/ImageMenu';
import { ProjectShell } from '@/components/ProjectShell';
import { Topbar } from '@/components/Topbar';
import { AudioChip, TaskPlay, UebungPlayer, type SavedTask, type UebungApi } from '@/components/UebungPlayer';
import { UebungResults } from '@/components/UebungResults';
import { ImportDialog, importFile, importUrl, type ImportDialogState } from '@/components/UebungImport';
import { KarteiPicker, KarteiStamp } from '@/components/Aufgabenkartei';
import { ApiError, del, get, href, patch, post } from '@/lib/api';
import { blobToDataUrl } from '@/lib/audio';
import { bildEinpassen, TASK_MAX, UEBUNG_MAX, uebungEinpassen, taskSize } from '@/lib/uebungBilder';
import type { ProjectView } from '@/lib/types';
import * as U from '@/lib/uebung';
import { useMe, useQuery } from '@/lib/useMe';
import rb from '@/components/ribbon.module.css';
import pl from '@/components/uebung.module.css';
import st from './uebung.module.css';

const TYPES: U.TaskType[] = ['choice', 'pairs', 'groups', 'order', 'timeline', 'cloze', 'hotspot'];

const INFO = `## So entsteht eine Übung
Unter „Einfügen“ wählst du das Format einer Aufgabe. Sie erscheint unter der gewählten Aufgabe und du schreibst direkt hinein: oben die Aufgabenstellung, darunter Antworten, Paare, Gruppen oder Kärtchen. Leere Zeilen zählen nicht, eine neue Zeile kommt mit dem Plus oder mit Enter in der letzten Zeile. „Ausprobieren“ vorn im Menüband zeigt die Übung so, wie Lernende sie sehen, ab der gewählten Aufgabe; das Menü daneben bietet „Von vorn“, „Abspielen“, „Vollbild“ und die Ergebnisse. Das Play-Zeichen oben rechts an einer Aufgabe probiert nur diese an Ort und Stelle aus, der Stift bringt sie zurück in den Editor.

## Formate
**Auswahl**: Haken an jede richtige Antwort. Ist mehr als eine richtig, dürfen Lernende mehrere wählen (Multiple Choice), sonst nur eine (Single Choice, auch Richtig/Falsch).
**Paare zuordnen**: links und rechts, was zusammengehört. Lernende sehen die rechte Seite gemischt.
**Gruppen zuordnen**: Gruppen mit ihren Kärtchen. Lernende bekommen alle Kärtchen gemischt.
**Reihenfolge**: Kärtchen in der richtigen Folge eintragen; Lernende bekommen sie gemischt.
**Lückentext**: Text schreiben, ein Wort markieren und „Lücke“ wählen. In eckigen Klammern geht es auch direkt: [Lösung], weitere richtige mit Semikolon [Rom;rom], falsche Vorschläge mit Strich [Rom|Paris|Athen]. Lernende tippen ein, wählen aus einer Liste oder setzen Wörter aus einer Sammlung ein (Menüband „Lückentext“).
**Zeit- und Zahlenstrahl**: Kärtchen mit ihrem Jahr oder Wert eintragen; Bereich, Striche und Einheit stehen im Menüband. Mit „Stellen vorgeben“ sind die richtigen Stellen auf dem Strahl markiert und Lernende legen die Kärtchen darauf, sonst legen sie frei mit einem Spielraum. Jahre vor Christus als „50 v. Chr.“ oder „-50“.
**Bild markieren**: Bild einfügen, dann auf dem Bild Rahmen um die Stellen ziehen und benennen. Rahmen in der Mitte verschieben, an den Ecken skalieren. Im Menüband wählst du, ob Lernende die Stellen antippen oder Begriffe und Töne auf die Rahmen ziehen.

## Aufgabenkartei
Jede fertige Aufgabe kommt beim Speichern auch einzeln in deine Aufgabenkartei (im Portal unter „Unterrichtsmaterial“). Der Stempel über der Einleitung legt fest, was jede neue Aufgabe mitbekommt: Schlagworte, Fach und Jahrgang oder Lernjahr (z. B. „Spanisch“, „2. Lernjahr“; eine neue Übung übernimmt Fach und Jahrgang aus dem Material) und ob sie für alle Lehrkräfte frei ist (voreingestellt: nur für dich). Änderst du den Stempel, gilt er ab der nächsten Aufgabe. „Aus der Kartei“ unter „Einfügen“ setzt Aufgaben aus der Kartei als Kopie unter der gewählten Aufgabe ein. Lernende sehen die Kartei nie.

## Importieren
„Importieren“ rechts unter „Einfügen“ öffnet ein Fenster: Datei wählen, hineinziehen oder einfügen, oder die Adresse einer Übung eintragen und „Prüfen“. Dateien:  H5P (.h5p), Moodle (GIFT oder Moodle-XML, Export der Fragensammlung), Tabellen (CSV; Quizlet: Export mit Tab) und Übungen aus Collegare. Bei einer Adresse holt Collegare die Seite. Das geht mit LearningApps (Adresse der App, z. B. learningapps.org/1234567 oder der Link zum Teilen) und mit H5P, auch wenn es in eine Seite eingebettet ist (h5p.org, Moodle, WordPress).
Von LearningApps werden Paare, Gruppen, Reihenfolgen, Multiple Choice (auch Millionenspiel und Pferderennen), Lückentexte, Quiz mit Eingabe, Zahlenstrahl und Zuordnung auf Bild übernommen; Kreuzworträtsel und „Tabelle ausfüllen“ werden zu Lückentexten. Spiele wie Wortgitter, Schätzen oder Videos mit Einblendungen gehen nicht.
Vor dem Einfügen zeigt ein Prüfbericht jede Frage: ✓ ganz übernommen, ! mit Abstrichen (z. B. Rückmeldungen oder Tipps fallen weg, Teilpunkte werden zu „richtig“), ✕ nicht übernehmbar (Freitext, Formate, die es hier nicht gibt). Eingefügt wird unter der gewählten Aufgabe; eine leere erste Aufgabe wird ersetzt. Bilder werden verkleinert in die Übung gelegt.
Tabellen: zwei Spalten werden „Paare zuordnen“ (je höchstens 10 Paare), mehr Spalten „Auswahl“ mit der Frage vorne, dann der richtigen, dann falschen Antworten.

## Bild und Ton
Jede Aufgabe und jedes Kärtchen kann ein Bild und einen Ton haben (die kleinen Knöpfe rechts). Bilder kommen vom Gerät, aus der Zwischenablage oder von einer Adresse im Netz; eine kopierte Bildadresse lässt sich auch direkt in ein Kärtchen einfügen. Der Ton öffnet den Audioeditor: aufnehmen, Sounds importieren, schneiden.

## Stapel, Wiederholen und Lernkartei
Unter „Übung“ → „Ablauf“ macht „Stapel zum Wiederholen“ aus den Aufgaben einen Kartenstapel. Was auf Anhieb gelingt, fliegt weg. Wann die anderen Karten wiederkommen, stellst du unter „Wiederholen“ ein: sofort danach (gleich noch einmal, neu gemischt), am Ende des Stapels (wenn die anderen durch sind) oder nach einigen Stunden. Dann verlassen sie den Stapel, und Collegare merkt sich für jede Person, wann sie wieder dran sind; beim nächsten Öffnen liegen nur diese Karten und noch nicht geübte im Stapel.
Mit „Für die Lernkartei sammeln“ (unter „Hilfe für Lernende“, Standard an) legen Lernende einzelne Aufgaben in ihre eigene Lernkartei. Dort üben sie mit fünf Fächern: richtig wandert die Karte ein Fach weiter und kommt nach 1, 2, 4 und 8 Tagen wieder, falsch zurück ins erste Fach. Die Karte ist eine Kopie, sie bleibt auch, wenn du die Übung änderst oder löschst.

## Für alle bedienbar
Lernende brauchen nie zu ziehen: Kärtchen antippen, dann den Platz antippen. Ziehen mit der Maus geht zusätzlich. Mit der Tastatur: Tab und Enter, bei „Bild markieren“ Pfeiltasten.

## Freigeben
Wie jedes Material: unter „Materialien“ in Projekte übernehmen, für alle, Gruppen oder einzelne Lernende.

## Ergebnisse
Jeder Versuch der Lernenden wird gespeichert: beim Prüfen und wenn jemand die Lösung ansieht. Öffnen Lernende die Übung wieder, steht ihr letzter Versuch da. Je Aufgabe gibt es 1 Punkt für ganz richtig, sonst den richtigen Anteil. Es zählt der beste Versuch; nach angesehener Lösung zählt keiner mehr. Was du unter „Ausprobieren“ machst, wird nicht gespeichert.

„Ergebnisse“ oben zeigt die Tabelle: Lernende mal Aufgaben, grün ganz richtig, gelb teilweise, rot falsch, die kleine Zahl sind die Versuche, L heißt Lösung angesehen. Im Kopf jeder Aufgabe steht der Schnitt derer, die sie versucht haben. So siehst du, welche Aufgabe vielen schwerfällt. Filter nach Gruppe, CSV zum Herunterladen, der Papierkorb löscht die Versuche einer Person.

## Punkte an Moodle
Unter „Übung“ im Menüband „Punkte an Moodle senden“ einschalten. Dann bekommt die Übung in den Bewertungen der Moodle-Aktivität eine eigene Spalte (Höchstwert = Zahl der Aufgaben), und jede Verbesserung geht gleich dorthin. In der Ergebnistabelle schickt „An Moodle senden“ geänderte Punkte nach, „Alle erneut senden“ alle. Das geht nur in Projekten, die aus einer Moodle-Aktivität gestartet wurden, und Moodle muss beim Tool den Dienst „IMS LTI Assignment and Grade Services“ anbieten.`;

/** Bild verkleinern: px ≥ 1000 gilt als Hintergrund (über der Aufgabe, „Bild markieren“), sonst als Kärtchenbild */
const shrink = (file: Blob, px = 1000) => bildEinpassen(file, px >= 1000 ? 'hintergrund' : 'objekt');


/** Bildknopf mit Menü: Datei, Zwischenablage oder Adresse im Netz; das Bild wird verkleinert eingebettet */
function ImgBtn({ px, onImg, onError, children, cls, title, right }: { px: number; onImg: (dataUrl: string) => void; onError: (m: string) => void; children: React.ReactNode; cls?: string; title?: string; right?: boolean }) {
  return (
    <ImageMenu
      button={children}
      btnClass={cls}
      right={right}
      title={title ?? 'Bild: Datei, Zwischenablage oder Adresse im Netz'}
      onError={onError}
      onImage={async (b) => {
        try {
          onImg(await shrink(b, px));
        } catch {
          onError('Das Bild ließ sich nicht lesen.');
        }
      }}
    />
  );
}

type Tab = 'insert' | 'uebung' | 'task';
type ImportState = ImportDialogState | null;

/** Aufgabe ohne Inhalt (z. B. die erste einer neuen Übung): beim Import ersetzen statt stehen lassen */
function isBlank(t: U.Task): boolean {
  const texts = [t.prompt, t.text ?? '', t.img ?? '', t.image ?? '', t.audio ?? '', ...(t.options ?? []).map((o) => o.text + (o.img ?? '')), ...(t.pairs ?? []).flatMap((p) => [p.a.text, p.b.text, p.a.img ?? '', p.b.img ?? '']), ...(t.items ?? []).map((x) => x.text + (x.img ?? '')), ...(t.groups ?? []).flatMap((g) => [g.title, ...g.items.map((x) => x.text)]), ...(t.lineItems ?? []).map((x) => x.text), ...(t.spots ?? []).map((x) => x.label)];
  return texts.every((x) => !x.trim());
}
type AudioTarget = { src: string | null; done: (url: string | null) => void } | null;

export default function UebungPage() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const mParam = useQuery('m');
  const tryParam = useQuery('ausprobieren');
  const resParam = useQuery('ergebnisse');
  const id = idParam ? Number(idParam) : NaN;
  const mid = mParam ? Number(mParam) : NaN;
  const [project, setProject] = useState<ProjectView | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [doc, setDoc] = useState<U.UebungDoc | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<'ok' | 'dirty' | 'saving'>('ok');
  const [mode, setMode] = useState<'edit' | 'try' | 'results'>('edit');
  /** gespeicherter Stand der Lernenden (null = noch nicht geladen) */
  const [stand, setStand] = useState<Record<string, SavedTask> | null>(null);
  // Wiederholen nach Stunden und Lernkartei (25. Dezember 2026)
  const [due, setDue] = useState<Record<string, number>>({});
  const [cards, setCards] = useState<string[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [dragTask, setDragTask] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null);
  const [tab, setTab] = useState<Tab>('insert');
  const [audio, setAudio] = useState<AudioTarget>(null);
  const [round, setRound] = useState(0);
  // Play-Menü und Play/Bearbeiten je Karte (Jo, 27. Dezember 2026): Start genau bei einer Aufgabe; Karten, die im
  // Editor gerade gespielt werden, wechseln nicht die Stelle
  const [start, setStart] = useState<{ at?: string; how?: 'try' | 'auto' | 'full' } | undefined>(undefined);
  const [playing, setPlaying] = useState<string[]>([]);
  const backTo = useRef<string | null>(null);
  const [imp, setImp] = useState<ImportState>(null);
  const [picker, setPicker] = useState(false);
  /** Fach und Jahrgang des Materials: Anfang des Stempels, solange die Übung keinen eigenen hat */
  const [mat, setMat] = useState<{ subject: string; grade: string }>({ subject: '', grade: '' });
  const hist = useRef<{ undo: U.UebungDoc[]; redo: U.UebungDoc[]; at: number }>({ undo: [], redo: [], at: 0 });
  const areas = useRef(new Map<string, HTMLTextAreaElement>());

  useEffect(() => {
    if (!Number.isInteger(id) || !Number.isInteger(mid)) return;
    get<ProjectView>(`/api/projects/${id}`).then(setProject, (e) => setError(String(e.message ?? e)));
    get<{ page: { title: string; body: string; subject?: string; grade?: string }; canEdit: boolean }>(`/api/projects/${id}/materials/${mid}`).then(
      (r) => {
        setMat({ subject: r.page.subject ?? '', grade: r.page.grade ?? '' });
        const d = U.parseUebung(r.page.body);
        setDoc(d);
        setTitle(r.page.title);
        setCanEdit(r.canEdit);
        setSel(d.tasks[0]?.id ?? null);
        if (!r.canEdit)
          get<{ tasks: Record<string, SavedTask>; due?: Record<string, number>; cards?: string[] }>(`/api/projects/${id}/materials/${mid}/stand`).then(
            (x) => (setDue(x.due ?? {}), setCards(x.cards ?? []), setStand(x.tasks)),
            () => setStand({}),
          );
      },
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, [id, mid]);
  useEffect(() => {
    if (tryParam) setMode('try');
    if (resParam) setMode('results');
  }, [tryParam, resParam]);

  // Lernende: jeder Versuch geht an den Server
  const playerApi = useMemo<UebungApi | undefined>(
    () =>
      canEdit || !stand
        ? undefined
        : {
            saved: stand,
            record: (taskId, kind, answer) => post(`/api/projects/${id}/materials/${mid}/versuche`, { taskId, kind, answer }),
            due,
            markDue: (taskId, ok) => post(`/api/projects/${id}/materials/${mid}/faellig`, { taskId, ok }),
            clearDue: () => del(`/api/projects/${id}/materials/${mid}/faellig`),
            cards,
            collect: (taskId, on) => (on ? post(`/api/projects/${id}/materials/${mid}/kartei`, { taskId }) : del(`/api/projects/${id}/materials/${mid}/kartei/${encodeURIComponent(taskId)}`)),
            karteiHref: href(`/lernkartei/?id=${id}`),
          },
    [canEdit, stand, due, cards, id, mid],
  );

  /** Änderung mit Rückgängig (Tippen innerhalb einer Sekunde ist ein Schritt) */
  const change = useCallback((f: (d: U.UebungDoc) => U.UebungDoc) => {
    setDoc((d) => {
      if (!d) return d;
      const h = hist.current;
      const now = Date.now();
      if (now - h.at > 1000) {
        h.undo.push(d);
        if (h.undo.length > 80) h.undo.shift();
      }
      h.at = now;
      h.redo = [];
      return f(d);
    });
    setSaved('dirty');
  }, []);
  function undo() {
    const h = hist.current;
    const prev = h.undo.pop();
    if (!prev || !doc) return;
    h.redo.push(doc);
    h.at = 0;
    setDoc(prev);
    setSaved('dirty');
  }
  function redo() {
    const h = hist.current;
    const next = h.redo.pop();
    if (!next || !doc) return;
    h.undo.push(doc);
    h.at = 0;
    setDoc(next);
    setSaved('dirty');
  }
  const setTask = useCallback((tid: string, f: (t: U.Task) => U.Task) => change((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === tid ? f(t) : t)) })), [change]);

  const body = useMemo(() => (doc ? JSON.stringify(doc) : ''), [doc]);
  const save = useCallback(async () => {
    if (!doc || !canEdit) return;
    // Grenzen je Aufgabe (Jo, 26. Dezember 2026): zu große Bilder werden erst selbst verkleinert, dann gespeichert
    if (body.length > UEBUNG_MAX || doc.tasks.some((t) => taskSize(t) > TASK_MAX)) {
      const r = await uebungEinpassen(doc);
      if (r.changed) {
        setDoc(r.doc);
        setSaved('dirty');
        return;
      }
      if (r.tooBig.length) {
        setError(`${r.tooBig.length === 1 ? 'Aufgabe' : 'Aufgaben'} ${r.tooBig.join(', ')} ${r.tooBig.length === 1 ? 'ist' : 'sind'} zu groß (höchstens ${Math.round(TASK_MAX / 1e6 * 10) / 10} MB je Aufgabe samt Bildern und Tönen). Die Bilder sind schon verkleinert; bitte Töne kürzen oder die Aufgabe teilen.`);
        return;
      }
      if (body.length > UEBUNG_MAX) {
        setError(`Die ganze Übung ist zu groß (höchstens ${Math.round(UEBUNG_MAX / 1e6)} MB). Bitte in zwei Übungen teilen oder Töne kürzen.`);
        return;
      }
    }
    setSaved('saving');
    try {
      await patch(`/api/projects/${id}/materials/${mid}`, { title: title.trim() || 'Übung', body });
      setSaved((s) => (s === 'saving' ? 'ok' : s));
      setError('');
    } catch (e) {
      setSaved('dirty');
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }, [doc, canEdit, body, id, mid, title]);
  useEffect(() => {
    if (saved !== 'dirty') return;
    const t = setTimeout(() => void save(), 1200);
    return () => clearTimeout(t);
  }, [saved, body, title, save]);
  useEffect(() => {
    if (saved === 'ok') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [saved]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || mode !== 'edit') return;
      const t = e.target as HTMLElement;
      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      } else if (e.key.toLowerCase() === 'z' && !t.closest('input, textarea')) {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });

  // nach dem Stift in der Lernansicht: im Editor genau zu dieser Aufgabe
  useEffect(() => {
    if (mode !== 'edit' || !backTo.current) return;
    const tid = backTo.current;
    backTo.current = null;
    requestAnimationFrame(() => document.getElementById(`task-${tid}`)?.scrollIntoView({ block: 'start' }));
  }, [mode]);
  // Strg+C/X/V für die gewählte Aufgabe (Wunsch Jo, 1. Januar 2027; lib/objectClip.ts)
  const clipEd = useRef<ObjEditor | null>(null);
  clipEd.current = {
    kind: 'uebung',
    active: () => !!doc && mode === 'edit',
    copy: () => {
      const t = doc?.tasks.find((x) => x.id === sel);
      if (!t) return null;
      const r = fromElements([...document.querySelectorAll(`#task-${CSS.escape(t.id)}`)]);
      return { kind: 'uebung', items: [t], text: r.text, html: r.html, images: r.images, from: title.trim() || 'Übung' };
    },
    cut: () => {
      if (canEdit) void delTask();
    },
    paste: (c) => {
      if (!canEdit || c.kind !== 'uebung') return false;
      const list = (c.items as U.Task[]).filter((t) => t && typeof t === 'object' && 'type' in t).map((t) => freshIds(t, U.uid));
      if (!list.length) return false;
      change((d) => {
        const i = d.tasks.findIndex((t) => t.id === sel);
        const tasks = [...d.tasks];
        tasks.splice(i < 0 ? tasks.length : i + 1, 0, ...list);
        return { ...d, tasks };
      });
      setSel(list[0].id);
      setTimeout(() => document.getElementById(`task-${list[0].id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
      return true;
    },
  };
  useEffect(() => registerObjectClip(() => clipEd.current!), []);
  if (!me || !project) return <Topbar me={me ?? null} />;
  const editing = canEdit && mode === 'edit';
  const task = doc?.tasks.find((t) => t.id === sel) ?? null;

  function addTask(type: U.TaskType) {
    const t = U.blankTask(type);
    change((d) => {
      const i = d.tasks.findIndex((x) => x.id === sel);
      const tasks = [...d.tasks];
      tasks.splice(i < 0 ? tasks.length : i + 1, 0, t);
      return { ...d, tasks };
    });
    setSel(t.id);
    setTab('task');
    setTimeout(() => {
      const el = document.getElementById(`task-${t.id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
    }, 50);
  }
  // Aufgaben in der Liste links per Ziehen sortieren (Wunsch Jo, 26. Dezember 2026)
  function reorderTask(id: string, target: string, after: boolean) {
    if (id === target) return;
    change((x) => {
      const t = x.tasks.find((y) => y.id === id);
      if (!t) return x;
      const rest = x.tasks.filter((y) => y.id !== id);
      const k = rest.findIndex((y) => y.id === target);
      if (k < 0) return x;
      rest.splice(after ? k + 1 : k, 0, t);
      return { ...x, tasks: rest };
    });
    setSel(id);
    setTimeout(() => document.getElementById(`task-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30);
  }
  function moveTask(d: number) {
    if (!task) return;
    change((x) => {
      const i = x.tasks.findIndex((t) => t.id === task.id);
      const j = i + d;
      if (j < 0 || j >= x.tasks.length) return x;
      const tasks = [...x.tasks];
      [tasks[i], tasks[j]] = [tasks[j], tasks[i]];
      return { ...x, tasks };
    });
    setTimeout(() => document.getElementById(`task-${task.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30);
  }
  function dupTask() {
    if (!task) return;
    // neue Kennungen, damit Antworten nicht verwechselt werden
    const json = JSON.stringify(task).replace(/"id":"[^"]+"/g, () => `"id":"${U.uid()}"`);
    const copy = JSON.parse(json) as U.Task;
    change((d) => {
      const i = d.tasks.findIndex((t) => t.id === task.id);
      const tasks = [...d.tasks];
      tasks.splice(i + 1, 0, copy);
      return { ...d, tasks };
    });
    setSel(copy.id);
  }
  /**
   * Verknüpfung lösen (Jo, 26. Dezember 2026): die Aufgabe verlässt nur diese Übung und bleibt in der Aufgabenkartei;
   * gelöscht wird dort. Ungespeicherte Änderungen gehen vorher noch an den Server, damit die Kartei den letzten Stand hat.
   */
  async function delTask() {
    if (!task || !doc) return;
    if (saved !== 'ok' && canEdit && body.length) await patch(`/api/projects/${id}/materials/${mid}`, { body }).catch(() => undefined);
    const i = doc.tasks.findIndex((t) => t.id === task.id);
    change((d) => ({ ...d, tasks: d.tasks.filter((t) => t.id !== task.id) }));
    setSel(doc.tasks[i + 1]?.id ?? doc.tasks[i - 1]?.id ?? null);
  }
  /** Import: Datei oder Adresse aus dem Fenster prüfen, dann den Prüfbericht zeigen */
  async function runImport(src: File | string) {
    setImp({ busy: typeof src === 'string' ? 'Die Adresse wird abgerufen und geprüft …' : `„${src.name}“ wird geprüft …` });
    try {
      const result = typeof src === 'string' ? await importUrl(src) : await importFile(src);
      setImp((s) => (s ? { result } : s));
    } catch (e) {
      setImp((s) => (s ? { error: e instanceof Error ? e.message : String(e) } : s));
    }
  }
  function insertImported(tasks: U.Task[], intro: string) {
    if (!tasks.length) return;
    change((d) => {
      const keep = d.tasks.length === 1 && isBlank(d.tasks[0]) ? [] : d.tasks;
      const i = keep.findIndex((x) => x.id === sel);
      const next = [...keep];
      next.splice(i < 0 ? next.length : i + 1, 0, ...tasks);
      return { ...d, intro: !intro ? d.intro : d.intro.trim() ? `${d.intro.trim()}\n\n${intro}` : intro, tasks: next };
    });
    setImp(null);
    setSel(tasks[0].id);
    setTab('task');
    setTimeout(() => document.getElementById(`task-${tasks[0].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }
  /** Aus der Aufgabenkartei (26. Dezember 2026): Kopien unter der gewählten Aufgabe einsetzen */
  function insertFromKartei(tasks: U.Task[]) {
    setPicker(false);
    insertImported(tasks, '');
  }
  /** Lücke: markiertes Wort im Lückentext in Klammern setzen */
  function makeGap() {
    if (!task || task.type !== 'cloze') return;
    const ta = areas.current.get(task.id);
    const text = task.text ?? '';
    if (!ta) return;
    let s = ta.selectionStart;
    let e = ta.selectionEnd;
    if (s === e) {
      // ohne Markierung: Wort an der Schreibmarke
      while (s > 0 && /[\p{L}\p{N}'-]/u.test(text[s - 1])) s--;
      while (e < text.length && /[\p{L}\p{N}'-]/u.test(text[e])) e++;
    }
    const word = text.slice(s, e).trim();
    if (!word || /[[\]]/.test(word)) return;
    const lead = text.slice(s, e).length - text.slice(s, e).trimStart().length;
    const a = s + lead;
    const b = a + word.length;
    const next = `${text.slice(0, a)}[${word}]${text.slice(b)}`;
    setTask(task.id, (t) => ({ ...t, text: next }));
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(b + 2, b + 2);
    }, 0);
  }
  const editAudio = (src: string | null, done: (url: string | null) => void) => setAudio({ src, done });
  const togglePlay = (tid: string) => (setSel(tid), setPlaying((p) => (p.includes(tid) ? p.filter((x) => x !== tid) : [...p, tid])));
  /** Play-Menü: ab der gewählten Aufgabe oder von vorn, ausprobieren, abspielen oder im Vollbild */
  const play = (how: 'try' | 'auto' | 'full' | 'results', fromStart = false) => {
    if (how === 'results') return setMode('results');
    setStart({ at: fromStart ? undefined : (sel ?? undefined), how });
    setRound((r) => r + 1);
    setMode('try');
  };
  /** Stift in der Lernansicht: zurück in den Editor, genau zu dieser Aufgabe */
  const editAt = (tid: string) => {
    backTo.current = tid;
    setSel(tid);
    setPlaying((p) => p.filter((x) => x !== tid));
    setMode('edit');
  };

  return (
    <ProjectShell
      me={me}
      project={project}
      where="Material"
      fill
      info={{ key: 'uebung', title: 'Übung', text: INFO }}
      quietNarrow={!canEdit || mode === 'try'}
      crumbs={
        canEdit ? (
          <input className={`${st.crumbTitle} ${mode === 'try' ? st.narrowHide : ''}`} value={title} onChange={(e) => (setTitle(e.target.value), setSaved('dirty'))} placeholder="Name der Übung" aria-label="Name der Übung" size={Math.max(12, Math.min(48, title.length + 2))} />
        ) : (
          <span className="muted">{title}</span>
        )
      }
      actions={
        <>
          <a className={`btn ${canEdit && mode === 'try' ? st.narrowHide : ''}`} href={href(project.werkstatt ? '/materialien/' : `/projekt/material/?id=${id}`)}>
            ← {project.werkstatt ? 'Materialien' : 'Material'}
          </a>
          {canEdit && (
            <>
              {mode !== 'edit' && (
                <button className="btn" onClick={() => setMode('edit')} title="Zurück in den Editor">
                  <Icon name="pen" size={14} /> Bearbeiten
                </button>
              )}
              {mode === 'edit' && (
                <>
                  <button className="btn" onClick={undo} disabled={!hist.current.undo.length} title="Rückgängig (Strg+Z)">
                    ↶
                  </button>
                  <button className="btn" onClick={redo} disabled={!hist.current.redo.length} title="Wiederholen (Strg+Umschalt+Z)">
                    ↷
                  </button>
                </>
              )}
              <span className={`muted ${mode === 'try' ? st.narrowHide : ''}`} style={{ fontSize: 12 }}>
                {saved === 'ok' ? 'Gespeichert' : saved === 'saving' ? 'Speichert …' : 'Nicht gespeichert'}
              </span>
            </>
          )}
        </>
      }
    >
      {error && <div className="error">{error}</div>}
      {doc && canEdit && mode === 'results' && (
        <div className={st.scrollArea}>
          <UebungResults projectId={id} materialId={mid} moodleOn={!!doc.moodle} inMoodle={!!project.course?.moodle} />
        </div>
      )}
      {doc && !editing && (!canEdit || mode !== 'results') && (canEdit || stand) && (
        <div className={st.scrollArea}>
          <UebungPlayer key={canEdit ? 'try' : 'learn'} doc={doc} round={round} api={playerApi} teacher={canEdit} start={canEdit ? start : undefined} onEdit={canEdit ? editAt : undefined} />
        </div>
      )}
      {doc && editing && (
        <div className={st.shell}>
          <Ribbon tab={tab} setTab={setTab} doc={doc} task={task} onPlay={play} change={change} setTask={setTask} addTask={addTask} makeGap={makeGap} editAudio={editAudio} onError={setError} onImport={() => setImp({ ask: true })} onKartei={() => setPicker(true)} />
          <div className={st.wrap}>
            <aside className={st.side} aria-label="Aufgaben">
              <div className={st.sideHead}>Aufgaben</div>
              {doc.tasks.map((t, i) => {
                const p = U.problem(t);
                return (
                  <button
                    key={t.id}
                    className={`${st.outItem} ${t.id === sel ? st.outOn : ''} ${dragTask === t.id ? st.outDragging : ''} ${dropAt?.id === t.id ? (dropAt.after ? st.outDropAfter : st.outDropBefore) : ''}`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/x-cg-task', t.id);
                      e.dataTransfer.effectAllowed = 'move';
                      setDragTask(t.id);
                    }}
                    onDragEnd={() => (setDragTask(null), setDropAt(null))}
                    onDragOver={(e) => {
                      if (!dragTask || dragTask === t.id) return;
                      e.preventDefault();
                      const r = e.currentTarget.getBoundingClientRect();
                      const after = e.clientY > r.top + r.height / 2;
                      if (dropAt?.id !== t.id || dropAt.after !== after) setDropAt({ id: t.id, after });
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragTask && dropAt) reorderTask(dragTask, dropAt.id, dropAt.after);
                      setDragTask(null);
                      setDropAt(null);
                    }}
                    onClick={() => {
                      setSel(t.id);
                      document.getElementById(`task-${t.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    title={p ?? undefined}
                  >
                    <span className={st.outNum}>{i + 1}</span>
                    <Icon name={t.type} size={15} />
                    <span className={st.outText}>{t.prompt.trim() || U.TASK_LABEL[t.type]}</span>
                    {p && <span className={st.warn} aria-label="unvollständig" />}
                  </button>
                );
              })}
              {!doc.tasks.length && <p className="muted">Noch keine Aufgabe. Oben unter „Einfügen“ ein Format wählen.</p>}
            </aside>
            <main className={st.main}>
              <div className={pl.player}>
                <KarteiStamp meta={doc.kartei ? U.karteiMeta(doc) : { tags: [], subject: mat.subject, grade: mat.grade, shared: false }} onChange={(kartei) => change((d) => ({ ...d, kartei }))} />
                <textarea
                  className={`${st.introEdit}`}
                  value={doc.intro}
                  onChange={(e) => change((d) => ({ ...d, intro: e.target.value }))}
                  placeholder="Einleitung (optional), z. B. worum es geht oder wie lange man braucht"
                  rows={Math.max(1, doc.intro.split('\n').length)}
                />
                {doc.tasks.map((t, i) =>
                  playing.includes(t.id) ? (
                    <div key={t.id} id={`task-${t.id}`} className={st.taskPlaying} onMouseDown={() => setSel(t.id)}>
                      <TaskPlay t={t} n={i + 1} seed={round + i + 1} allowSolution={doc.solution !== false} onResult={() => undefined} onEdit={() => togglePlay(t.id)} />
                    </div>
                  ) : (
                  <TaskEdit
                    key={t.id}
                    t={t}
                    n={i + 1}
                    on={t.id === sel}
                    select={() => {
                      if (sel !== t.id) {
                        setSel(t.id);
                        if (tab === 'insert') setTab('task');
                      }
                    }}
                    set={(f) => setTask(t.id, f)}
                    editAudio={editAudio}
                    areaRef={(el) => (el ? areas.current.set(t.id, el) : areas.current.delete(t.id))}
                    onError={setError}
                    actions={
                      <span className={st.taskActs}>
                        {t.id === sel && (
                        <>
                          <button className={`btn icon ${st.mini}`} onClick={() => moveTask(-1)} disabled={i === 0} title="Nach oben" aria-label="Nach oben">
                            <Icon name="up" size={15} />
                          </button>
                          <button className={`btn icon ${st.mini}`} onClick={() => moveTask(1)} disabled={i === doc.tasks.length - 1} title="Nach unten" aria-label="Nach unten">
                            <Icon name="down" size={15} />
                          </button>
                          <button className={`btn icon ${st.mini}`} onClick={dupTask} title="Kopie" aria-label="Kopie">
                            <Icon name="copy" size={15} />
                          </button>
                          <button className={`btn icon ${st.mini}`} onClick={() => void delTask()} title="Verknüpfung lösen: Die Aufgabe verlässt diese Übung, bleibt aber in deiner Aufgabenkartei. Löschen kannst du sie dort." aria-label="Verknüpfung lösen">
                            <Icon name="unlink" size={15} />
                          </button>
                        </>
                        )}
                        <button className={`btn icon ${st.mini} ${st.playMini}`} onClick={() => togglePlay(t.id)} disabled={!!U.problem(t)} title={U.problem(t) ? `Noch nicht spielbar: ${U.problem(t)}` : 'Diese Aufgabe hier ausprobieren, ohne den Editor zu verlassen'} aria-label="Aufgabe ausprobieren">
                          <Icon name="play" size={15} />
                        </button>
                      </span>
                    }
                  />
                  ),
                )}
                <div className={st.addRow}>
                  <span className="muted">Neue Aufgabe:</span>
                  {TYPES.map((k) => (
                    <button key={k} className="btn" onClick={() => (setSel(doc.tasks.at(-1)?.id ?? null), addTask(k))} title={U.TASK_HINT[k]}>
                      <Icon name={k} size={15} /> {U.TASK_LABEL[k]}
                    </button>
                  ))}
                </div>
              </div>
            </main>
          </div>
        </div>
      )}
      {picker && <KarteiPicker onInsert={insertFromKartei} onClose={() => setPicker(false)} />}
      {imp && <ImportDialog state={imp} onFile={runImport} onUrl={runImport} onBack={() => setImp({ ask: true })} onInsert={insertImported} onClose={() => setImp(null)} />}
      {audio && (
        <div className={st.modalBg} role="dialog" aria-modal="true" aria-label="Ton bearbeiten">
          <div className={st.modal}>
            <div className={st.modalHead}>
              <strong>Ton</strong>
              <span className="muted">aufnehmen, Sounds importieren, schneiden; gespeichert wird die Mischung</span>
              <span className="grow" />
              {audio.src && (
                <button className="btn danger" onClick={() => (audio.done(null), setAudio(null))}>
                  Ton entfernen
                </button>
              )}
              <button className="btn icon" onClick={() => setAudio(null)} aria-label="Schließen">
                <Icon name="close" size={16} />
              </button>
            </div>
            <AudioEditor
              compact
              src={audio.src}
              saveLabel="Übernehmen"
              maxBytes={2_500_000}
              noteSounds={Number.isInteger(id) ? () => noteSounds(id) : undefined}
              onCancel={() => setAudio(null)}
              onSave={async (wav) => {
                audio.done(await blobToDataUrl(wav));
                setAudio(null);
              }}
            />
          </div>
        </div>
      )}
    </ProjectShell>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Menüband

type RibbonProps = {
  onPlay: (how: 'try' | 'auto' | 'full' | 'results', fromStart?: boolean) => void;
  tab: Tab;
  setTab: (t: Tab) => void;
  doc: U.UebungDoc;
  task: U.Task | null;
  change: (f: (d: U.UebungDoc) => U.UebungDoc) => void;
  setTask: (id: string, f: (t: U.Task) => U.Task) => void;
  addTask: (t: U.TaskType) => void;
  makeGap: () => void;
  editAudio: (src: string | null, done: (url: string | null) => void) => void;
  onError: (m: string) => void;
  onImport: () => void;
  onKartei: () => void;
};

/** vorn im Menüband: großes Play, daneben ein Menü mit den anderen Arten (Jo, 27. Dezember 2026) */
function PlayMenu({ onPlay, task, doc }: { onPlay: RibbonProps['onPlay']; task: U.Task | null; doc: U.UebungDoc }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [open]);
  const n = task ? doc.tasks.indexOf(task) + 1 : 0;
  const go = (how: 'try' | 'auto' | 'full' | 'results', fromStart?: boolean) => (setOpen(false), onPlay(how, fromStart));
  return (
    <div className={rb.group}>
      <div className={`${rb.groupBody} ${st.playGroup}`} ref={box}>
        <button className={`btn ${rb.big} ${st.playBig}`} onClick={() => go('try')} title={n ? `Ab Aufgabe ${n} so ausprobieren, wie Lernende sie sehen` : 'So ausprobieren, wie Lernende die Übung sehen'}>
          <Icon name="play" size={26} />
          Ausprobieren
        </button>
        <button className={`btn ${st.playDrop}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title="Weitere Arten: von vorn, abspielen, Vollbild, Ergebnisse">
          <Icon name="chevronDown" size={13} />
        </button>
        {open && (
          <div className={st.playMenu} role="menu">
            <button role="menuitem" onClick={() => go('try')}>
              <Icon name="play" size={15} /> {n ? `Ab Aufgabe ${n} ausprobieren` : 'Ausprobieren'}
            </button>
            <button role="menuitem" onClick={() => go('try', true)}>
              <Icon name="skipBack" size={15} /> Von vorn ausprobieren
            </button>
            <button role="menuitem" onClick={() => go('auto')}>
              <Icon name="repeat" size={15} /> Abspielen{n ? ` ab Aufgabe ${n}` : ''} (läuft von selbst)
            </button>
            <button role="menuitem" onClick={() => go('full')}>
              <Icon name="fullscreen" size={15} /> Im Vollbild{n ? ` ab Aufgabe ${n}` : ''}
            </button>
            <button role="menuitem" onClick={() => go('results')}>
              <Icon name="chart" size={15} /> Ergebnisse der Lernenden
            </button>
          </div>
        )}
      </div>
      <div className={rb.groupLabel}>Ansehen</div>
    </div>
  );
}

/** Kleine Bilder für die Darstellungs-Menüs (Jo, 28. Dezember 2026: Optionen so, dass man sie findet) */
const PIN = (x: number, y: number, k = 1) => <path d={`M${x} ${y}c-${2.2 * k} 0-${3.4 * k}-${1.6 * k}-${3.4 * k}-${3.4 * k} 0-${2.4 * k} ${3.4 * k}-${5.6 * k} ${3.4 * k}-${5.6 * k}s${3.4 * k} ${3.2 * k} ${3.4 * k} ${5.6 * k}c0 ${1.8 * k}-${1.2 * k} ${3.4 * k}-${3.4 * k} ${3.4 * k}z`} transform={`translate(0 ${-3 * k})`} fill="currentColor" />;
const PICS: Record<string, React.ReactNode> = {
  find: (<><rect x="2" y="3" width="28" height="18" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="18" cy="11" r="4" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M21 14l4 4" stroke="currentColor" strokeWidth="1.5" /></>),
  place: (<><rect x="10" y="3" width="20" height="18" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><rect x="2" y="8" width="9" height="5" rx="1" fill="currentColor" /><path d="M12 10.5h6" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2 1.5" /><rect x="19" y="8" width="7" height="5" rx="1" fill="none" stroke="currentColor" strokeDasharray="1.5 1" /></>),
  drag: (<><rect x="12" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><rect x="2" y="4" width="8" height="5" rx="1" fill="currentColor" /><rect x="2" y="11" width="8" height="5" rx="1" fill="currentColor" opacity=".55" /><rect x="18" y="9" width="8" height="5" rx="1" fill="none" stroke="currentColor" strokeDasharray="1.5 1" /></>),
  pins: (<><rect x="2" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />{PIN(8, 11)}{PIN(15, 17)}<rect x="12" y="6" width="17" height="13" rx="1.5" fill="var(--bg-elev, #fff)" stroke="currentColor" /><path d="M15 9.5h10M15 12.5h8M15 15.5h9" stroke="currentColor" strokeWidth="1.3" /></>),
  step: (<><rect x="2" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />{PIN(11, 13, 1.2)}<rect x="22" y="4" width="8" height="4" rx="1" fill="currentColor" /><rect x="22" y="10" width="8" height="4" rx="1" fill="currentColor" opacity=".55" /><rect x="22" y="16" width="8" height="4" rx="1" fill="currentColor" opacity=".55" /></>),
  seq: (<><rect x="10" y="1" width="12" height="5" rx="1" fill="currentColor" /><rect x="2" y="8" width="28" height="15" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />{PIN(9, 17)}{PIN(16, 21)}{PIN(24, 16)}</>),
  showPins: (<><rect x="2" y="3" width="28" height="18" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />{PIN(10, 13)}{PIN(22, 17)}</>),
  showZones: (<><rect x="2" y="3" width="28" height="18" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><rect x="6" y="7" width="8" height="6" rx="1" fill="currentColor" opacity=".2" stroke="currentColor" strokeDasharray="1.5 1" /><rect x="18" y="12" width="8" height="6" rx="1" fill="currentColor" opacity=".2" stroke="currentColor" strokeDasharray="1.5 1" /></>),
  showNone: (<><rect x="2" y="3" width="28" height="18" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="17" cy="12" r="2" fill="currentColor" /><circle cx="17" cy="12" r="5" fill="none" stroke="currentColor" opacity=".5" /></>),
  list: (<><rect x="4" y="3" width="24" height="5" rx="1" fill="currentColor" /><rect x="4" y="10" width="24" height="5" rx="1" fill="currentColor" opacity=".7" /><rect x="4" y="17" width="24" height="5" rx="1" fill="currentColor" opacity=".45" /></>),
  polaroid: (<><g transform="rotate(-6 8 12)"><rect x="2" y="5" width="11" height="14" fill="var(--bg-elev, #fff)" stroke="currentColor" /><rect x="3.5" y="6.5" width="8" height="8" fill="currentColor" opacity=".6" /></g><g transform="rotate(5 23 12)"><rect x="18" y="5" width="11" height="14" fill="var(--bg-elev, #fff)" stroke="currentColor" /><rect x="19.5" y="6.5" width="8" height="8" fill="currentColor" opacity=".6" /></g></>),
};
const Pic = ({ k, size = 32 }: { k: string; size?: number }) => (
  <svg viewBox="0 0 32 24" width={size} height={(size * 3) / 4} aria-hidden="true">
    {PICS[k]}
  </svg>
);

interface ViewOpt {
  v: string;
  pic: string;
  title: string;
  desc: string;
}
/** Großer Knopf mit Bild der gewählten Darstellung, öffnet eine Liste mit Bildern und kurzer Erklärung */
function ViewMenu({ label, value, opts, onPick }: { label: string; value: string; opts: ViewOpt[]; onPick: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    return () => (document.removeEventListener('mousedown', off), document.removeEventListener('keydown', esc));
  }, [open]);
  const cur = opts.find((o) => o.v === value) ?? opts[0];
  return (
    <div className={st.viewMenu} ref={box}>
      <button className={`btn ${rb.big} ${st.viewBtn}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title={`${label}: ${cur.title}. ${cur.desc}`}>
        <Pic k={cur.pic} />
        <span className={st.viewLabel}>
          {label} <Icon name="chevronDown" size={11} />
        </span>
        <span className={st.viewCur}>{cur.title}</span>
      </button>
      {open && (
        <div className={st.viewList} role="menu" aria-label={label}>
          {opts.map((o) => (
            <button key={o.v} role="menuitemradio" aria-checked={o.v === cur.v} className={o.v === cur.v ? st.viewOn : ''} onClick={() => (onPick(o.v), setOpen(false))}>
              <Pic k={o.pic} size={40} />
              <span>
                <b>{o.title}</b>
                <span className="muted">{o.desc}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function G({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={rb.group}>
      <div className={rb.groupBody}>{children}</div>
      <div className={rb.groupLabel}>{label}</div>
    </div>
  );
}

function Ribbon({ onPlay, tab, setTab, doc, task, change, setTask, addTask, makeGap, editAudio, onError, onImport, onKartei }: RibbonProps) {
  const set = (f: (t: U.Task) => U.Task) => task && setTask(task.id, f);
  return (
    <div className={`${rb.ribbon} ${st.ribbonPaper}`} style={{ '--rb': 'var(--ue-color, #0f7b6c)' } as React.CSSProperties} onMouseDown={(e) => (e.target as Element).closest('button') && e.preventDefault()}>
      <div className={rb.tabs} role="tablist">
        {(
          [
            ['insert', 'Einfügen'],
            ['uebung', 'Übung'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`${rb.tab} ${tab === k ? rb.tabOn : ''}`} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
        {task && (
          <span className={rb.ctxWrap}>
            <button role="tab" aria-selected={tab === 'task'} className={`${rb.tab} ${rb.tabCtx} ${tab === 'task' ? rb.tabOn : ''}`} onClick={() => setTab('task')} title="Einstellungen der gewählten Aufgabe">
              {U.TASK_LABEL[task.type]}
            </button>
          </span>
        )}
      </div>
      <div className={rb.groups}>
        <PlayMenu onPlay={onPlay} task={task} doc={doc} />
        {tab === 'insert' && (
          <>
            <G label="Neue Aufgabe">
              {TYPES.map((k) => (
                <button key={k} data-type={k} className={`btn ${rb.big} ${st.typeBtn}`} onClick={() => addTask(k)} title={U.TASK_HINT[k]}>
                  <Icon name={k} size={20} />
                  {U.TASK_LABEL[k]}
                </button>
              ))}
            </G>
            <G label="Zur Aufgabe">
              {task ? (
                <ImgBtn px={1200} cls={rb.big} onImg={(img) => set((t) => ({ ...t, img }))} onError={onError} title="Bild über der Aufgabe, z. B. eine Quelle oder Karte: Datei, Zwischenablage oder Adresse im Netz">
                  <Icon name="image" size={20} />
                  Bild ▾
                </ImgBtn>
              ) : (
                <button className={`btn ${rb.big}`} disabled>
                  <Icon name="image" size={20} />
                  Bild
                </button>
              )}
              <button className={`btn ${rb.big}`} disabled={!task} onClick={() => task && editAudio(task.audio ?? null, (audio) => set((t) => ({ ...t, audio: audio ?? undefined })))} title="Ton zur Aufgabe: aufnehmen oder Sound importieren, z. B. Hörverstehen">
                <Icon name="mic" size={20} />
                Ton
              </button>
            </G>
            <div className={`${rb.group} ${rb.groupEnd}`}>
              <div className={rb.groupBody}>
                <button className={`btn ${rb.big}`} onClick={onKartei} title="Aufgaben aus deiner Aufgabenkartei und den frei gegebenen anderer Lehrkräfte als Kopie einsetzen">
                  <Icon name="puzzle" size={20} />
                  Aus der Kartei
                </button>
                <button className={`btn ${rb.big}`} onClick={onImport} title="Übung aus einer Datei oder von einer Adresse übernehmen: LearningApps, H5P, Moodle GIFT/XML, CSV, Quizlet">
                  <Icon name="upload" size={20} />
                  Importieren
                </button>
              </div>
            </div>
          </>
        )}
        {tab === 'uebung' && (
          <>
            <G label="Ablauf">
              <select value={doc.layout ?? 'list'} onChange={(e) => change((d) => ({ ...d, layout: e.target.value as 'single' | 'list' | 'stack' }))} aria-label="Ablauf">
                <option value="single">Eine Aufgabe nach der anderen</option>
                <option value="list">Alle Aufgaben untereinander</option>
                <option value="stack">Stapel zum Wiederholen</option>
              </select>
              <label className={rb.check}>
                <input type="checkbox" checked={!!doc.shuffleTasks} onChange={(e) => change((d) => ({ ...d, shuffleTasks: e.target.checked }))} /> Aufgaben mischen
              </label>
            </G>
            {doc.layout === 'stack' && (
              <G label="Wiederholen">
                <div className={rb.col}>
                  <select value={doc.repeat ?? 'end'} onChange={(e) => change((d) => ({ ...d, repeat: e.target.value as U.RepeatMode }))} aria-label="Wann nicht gelöste Karten wiederkommen">
                    {(Object.keys(U.REPEAT_LABEL) as U.RepeatMode[]).map((m) => (
                      <option key={m} value={m}>
                        {U.REPEAT_LABEL[m]}
                      </option>
                    ))}
                  </select>
                  {doc.repeat === 'later' && (
                    <label className={rb.check} title="Karten, die nicht auf Anhieb gelingen, verlassen den Stapel und sind erst nach dieser Zeit wieder dran. Collegare merkt sich das für jede Person.">
                      nach
                      <input type="number" min={1} max={720} value={U.repeatHours(doc)} onChange={(e) => change((d) => ({ ...d, repeatHours: Number(e.target.value) || 24 }))} style={{ width: 64 }} aria-label="Stunden bis zur Wiederholung" />
                      Stunden
                    </label>
                  )}
                </div>
              </G>
            )}
            <G label="Hilfe für Lernende">
              <div className={rb.col}>
                <label className={rb.check} title="Nach dem Prüfen dürfen Lernende sich die richtige Lösung zeigen lassen">
                  <input type="checkbox" checked={doc.solution !== false} onChange={(e) => change((d) => ({ ...d, solution: e.target.checked }))} /> „Lösung zeigen“ erlauben
                </label>
                <label className={rb.check} title={doc.solution === false ? 'Abspielen zeigt die Lösungen, deshalb nur zusammen mit „Lösung zeigen“' : 'Lernende lassen die Aufgaben von selbst ablaufen: Aufgabe, Pause, Lösung, nächste. Zählt nicht als Versuch.'}>
                  <input type="checkbox" disabled={doc.solution === false} checked={doc.solution !== false && doc.autoplay !== false} onChange={(e) => change((d) => ({ ...d, autoplay: e.target.checked }))} /> „Abspielen“ erlauben
                </label>
                <label className={rb.check} title="Lernende legen einzelne Aufgaben in ihre eigene Lernkartei und üben sie dort mit fünf Fächern, bis sie sitzen">
                  <input type="checkbox" checked={doc.collect !== false} onChange={(e) => change((d) => ({ ...d, collect: e.target.checked }))} /> Für die Lernkartei sammeln
                </label>
              </div>
            </G>
            <G label="Bilder">
              <label className={rb.check} title="Bilder lassen sich immer per Klick vergrößern. Mit Galerie blättern Lernende im großen Bild durch alle Bilder der Übung.">
                <input type="checkbox" checked={!!doc.gallery} onChange={(e) => change((d) => ({ ...d, gallery: e.target.checked }))} /> Galerie: durch alle blättern
              </label>
            </G>
            <G label="Ergebnisse">
              <label className={rb.check} title="Der beste Versuch jeder Person geht als eigene Spalte in die Bewertungen der Moodle-Aktivität">
                <input type="checkbox" checked={!!doc.moodle} onChange={(e) => change((d) => ({ ...d, moodle: e.target.checked }))} /> Punkte an Moodle senden
              </label>
            </G>
          </>
        )}
        {tab === 'task' && task && (
          <>
            {task.type === 'cloze' && (
              <G label="Lücken">
                <button className={`btn ${rb.big}`} onClick={makeGap} title="Markiertes Wort (oder das Wort an der Schreibmarke) wird eine Lücke">
                  <Icon name="cloze" size={18} />
                  Lücke
                </button>
                <select value={task.gapMode ?? 'type'} onChange={(e) => set((t) => ({ ...t, gapMode: e.target.value as U.Task['gapMode'] }))} aria-label="Art der Lücken">
                  <option value="type">Eintippen</option>
                  <option value="pick">Aus Liste wählen</option>
                  <option value="bank">Wörter einsetzen</option>
                </select>
                {(task.gapMode ?? 'type') === 'type' && (
                  <label className={rb.check}>
                    <input type="checkbox" checked={!!task.exact} onChange={(e) => set((t) => ({ ...t, exact: e.target.checked }))} /> Groß/klein beachten
                  </label>
                )}
              </G>
            )}
            {task.type === 'timeline' && task.line && (() => {
              const L = task.line;
              // „Auto“: Anfang und Ende 5 % vor und hinter den Ereignissen; die Felder zeigen dann die berechneten Werte
              const R = U.resolvedLine(L, (task.lineItems ?? []).filter((x) => Number.isFinite(x.value)));
              const setL = (q: Partial<U.LineDef>) => set((t) => ({ ...t, line: { ...t.line!, ...q } }));
              const fix = (q: Partial<U.LineDef>) => setL(L.auto ? { min: R.min, max: R.max, step: R.step, ...q, auto: false } : q);
              // breiter, wenn die Werte lang sind (z. B. „13800000000 v. Chr.“)
              const dw = L.kind === 'date' ? 104 : Math.min(160, Math.max(74, Math.max(U.fmtValue(R.min, L.kind).length, U.fmtValue(R.max, L.kind).length) * 7.4 + 30));
              return (
                <>
                  <G label="Strahl">
                    <div className={rb.col}>
                      <select value={L.kind ?? 'number'} onChange={(e) => set((t) => convertLine(t, e.target.value as U.LineKind))} aria-label="Art des Strahls" style={{ width: 150 }}>
                        <option value="year">Zeitstrahl (Jahre)</option>
                        <option value="date">Zeitstrahl (genaue Daten)</option>
                        <option value="number">Zahlenstrahl</option>
                      </select>
                      {L.kind !== 'date' && <input value={L.unit ?? ''} onChange={(e) => setL({ unit: e.target.value })} placeholder="Einheit" aria-label="Einheit" style={{ width: 150 }} />}
                    </div>
                    <div className={rb.col}>
                      <span className={rb.row}>
                        <span className={rb.lab}>von</span>
                        <ValueIn value={R.min} kind={L.kind} width={dw} step={L.kind === 'date' ? undefined : R.step} label="Anfang" onChange={(min) => Number.isFinite(min) && fix({ min })} />
                      </span>
                      <span className={rb.row}>
                        <span className={rb.lab}>bis</span>
                        <ValueIn value={R.max} kind={L.kind} width={dw} step={L.kind === 'date' ? undefined : R.step} label="Ende" onChange={(max) => Number.isFinite(max) && fix({ max })} />
                      </span>
                    </div>
                    <button className={`btn ${st.autoBtn} ${L.auto ? 'on' : ''}`} aria-pressed={!!L.auto} onClick={() => (L.auto ? setL({ auto: false, min: R.min, max: R.max, step: R.step }) : setL({ auto: true }))} title="Anfang und Ende von selbst: 5 % vor dem ersten und hinter dem letzten Ereignis">
                      Auto
                    </button>
                    <div className={rb.col}>
                      {L.kind !== 'date' && (L.scale ?? 'linear') === 'linear' && (
                        <span className={rb.row}>
                          <span className={rb.check}>Striche alle</span>
                          <ValueIn value={R.step} width={56} label="Abstand der Striche" onChange={(step) => step > 0 && fix({ step })} />
                        </span>
                      )}
                      <span className={rb.row}>
                        <label className={rb.check} title="Die richtigen Stellen sind auf dem Strahl markiert; Lernende legen die Kärtchen darauf (wie bei LearningApps). Aus: frei auf den Strahl legen, mit Toleranz.">
                          <input type="checkbox" checked={L.marks} onChange={(e) => setL({ marks: e.target.checked })} /> Stellen vorgeben
                        </label>
                        {!L.marks && (
                          <span className={rb.row} title={L.scale === 'log' ? 'So weit darf ein Kärtchen daneben liegen, in Prozent des Abstands (bei logarithmischer Skala)' : 'So weit darf ein Kärtchen daneben liegen und zählt noch als richtig'}>
                            <span className={rb.check}>Toleranz ±</span>
                            <ValueIn value={L.tol} width={50} label="Toleranz" onChange={(tol) => Number.isFinite(tol) && tol >= 0 && setL({ tol })} />
                            <span className={rb.check}>{L.scale === 'log' ? '%' : L.kind === 'date' ? 'Tage' : L.kind === 'year' ? 'Jahre' : L.unit || ''}</span>
                          </span>
                        )}
                      </span>
                    </div>
                  </G>
                  <G label="Skala">
                    <div className={rb.col}>
                      <select value={L.scale ?? 'linear'} onChange={(e) => {
                          const scale = e.target.value as U.LineScale;
                          // logarithmisch zählt die Toleranz in Prozent: 0 wäre kaum zu treffen
                          setL(scale === 'log' && !L.marks && L.scale !== 'log' ? { scale, tol: 10 } : scale !== 'log' && L.scale === 'log' ? { scale, tol: 0 } : { scale });
                        }} aria-label="Abstände auf dem Strahl" title="Proportional: Abstände wie die Werte. Gleicher Abstand: Ereignisse gleichmäßig verteilt. Logarithmisch: für sich beschleunigende Ereignisse oder Größen über viele Zehnerpotenzen">
                        <option value="linear">Proportional</option>
                        <option value="even">Gleicher Abstand</option>
                        <option value="log">Logarithmisch</option>
                      </select>
                      <select value={L.vertical ?? ''} onChange={(e) => setL({ vertical: (e.target.value || undefined) as U.LineDef['vertical'] })} aria-label="Senkrecht zeigen" title="Kärtchen stehen zusätzlich so hoch wie ihr Wert, z. B. Größen wie bei „Powers of Ten“">
                        <option value="">Senkrecht: aus</option>
                        <option value="lin">Senkrecht: proportional</option>
                        <option value="log">Senkrecht: logarithmisch</option>
                        <option value="imgLin">Bilder wachsen: proportional</option>
                        <option value="imgLog">Bilder wachsen: logarithmisch</option>
                      </select>
                    </div>
                    {L.scale === 'log' && (
                      <label className={`${rb.col} ${st.logK}`} title="Stärke der logarithmischen Skala: links fast proportional, rechts ganz logarithmisch">
                        <span className={rb.check}>Stärke</span>
                        <input type="range" min={0} max={1} step={0.05} value={L.logK ?? 1} onChange={(e) => setL({ logK: +e.target.value })} aria-label="Stärke der logarithmischen Skala" />
                      </label>
                    )}
                  </G>
                </>
              );
            })()}
            {task.type === 'hotspot' &&
              (() => {
                const flow = task.spotView === 'seqFree' ? 'seq' : task.spotView ?? 'drag';
                const show = task.spotView === 'seqFree' ? 'none' : task.spotShow ?? 'pins';
                const setFlow = (f: string) =>
                  set((t) => {
                    const sh = t.spotView === 'seqFree' ? 'none' : t.spotShow;
                    return { ...t, spotView: f === 'drag' ? undefined : (f as 'pins' | 'step' | 'seq'), spotShow: sh === 'none' && f !== 'seq' ? undefined : sh };
                  });
                return (
                  <G label="Lernende">
                    <ViewMenu
                      label="Aufgabe"
                      value={task.spotMode ?? 'find'}
                      onPick={(x) => set((t) => ({ ...t, spotMode: x as 'find' | 'place' }))}
                      opts={[
                        { v: 'find', pic: 'find', title: 'Stellen finden', desc: 'Lernende tippen die gesuchten Stellen auf dem Bild an.' },
                        { v: 'place', pic: 'place', title: 'Begriffe zuordnen', desc: 'Begriffe und Töne kommen an die richtigen Stellen des Bildes.' },
                      ]}
                    />
                    {task.spotMode === 'place' && (
                      <ViewMenu
                        label="Ablauf"
                        value={flow}
                        onPick={setFlow}
                        opts={[
                          { v: 'drag', pic: 'drag', title: 'Kärtchen ziehen', desc: 'Alle Begriffe liegen bereit und werden auf die Felder gezogen oder getippt.' },
                          { v: 'pins', pic: 'pins', title: 'Auswahl an jeder Stelle', desc: 'Antippen einer Stelle öffnet eine Liste mit Begriffen.' },
                          { v: 'step', pic: 'step', title: 'Stelle für Stelle', desc: 'Immer eine Stelle ist zu sehen, daneben die Begriffe zur Wahl. Der Ton spielt beim Zeigen.' },
                          { v: 'seq', pic: 'seq', title: 'Begriff für Begriff', desc: 'Die Begriffe kommen einzeln, mit Ton; dann die passende Stelle antippen.' },
                        ]}
                      />
                    )}
                    {task.spotMode === 'place' && flow !== 'drag' && (
                      <ViewMenu
                        label="Auf dem Bild"
                        value={show}
                        onPick={(x) => set((t) => ({ ...t, spotView: t.spotView === 'seqFree' ? 'seq' : t.spotView, spotShow: x === 'pins' ? undefined : (x as 'zones' | 'none') }))}
                        opts={[
                          { v: 'pins', pic: 'showPins', title: 'Marker', desc: 'Ortsmarken zeigen die Stellen; Größe und Farbe in der Gruppe Marker.' },
                          { v: 'zones', pic: 'showZones', title: 'Felder', desc: 'Die Felder der Stellen sind als Rahmen zu sehen.' },
                          ...(flow === 'seq' ? [{ v: 'none', pic: 'showNone', title: 'Nichts', desc: 'Frei ins Bild tippen; gewertet wird die Stelle darunter oder dicht daneben.' }] : []),
                        ]}
                      />
                    )}
                    {task.spotMode === 'place' && (flow === 'pins' || flow === 'step') && (
                      <label className={`${rb.col} ${st.viewSmall}`}>
                        <span className={rb.check}>Zur Wahl</span>
                        <select value={task.pinChoices === 0 ? 'all' : '6'} onChange={(e) => set((t) => ({ ...t, pinChoices: e.target.value === 'all' ? 0 : undefined }))} aria-label="Begriffe zur Wahl">
                          <option value="6">6 Begriffe</option>
                          <option value="all">alle Begriffe</option>
                        </select>
                      </label>
                    )}
                  </G>
                );
              })()}
            {task.type === 'hotspot' && task.spotMode === 'place' && task.spotView && task.spotView !== 'drag' && task.spotView !== 'seqFree' && (task.spotShow ?? 'pins') === 'pins' && (
              <G label="Marker">
                <div className={rb.col}>
                  <select value={task.pinSize ?? 'm'} onChange={(e) => set((t) => ({ ...t, pinSize: e.target.value === 'm' ? undefined : (e.target.value as 's' | 'l') }))} aria-label="Größe der Marker">
                    <option value="s">Größe: klein</option>
                    <option value="m">Größe: mittel</option>
                    <option value="l">Größe: groß</option>
                  </select>
                  <label className={rb.check} title="Farbe der Marker">
                    <input type="color" value={task.pinColor ?? '#a8336b'} onChange={(e) => set((t) => ({ ...t, pinColor: e.target.value }))} aria-label="Farbe der Marker" /> Farbe
                  </label>
                </div>
              </G>
            )}
            {task.type === 'order' && (
              <G label="Darstellung">
                <ViewMenu
                  label="Darstellung"
                  value={task.orderView ?? 'list'}
                  onPick={(x) => set((t) => ({ ...t, orderView: x === 'polaroid' ? 'polaroid' : undefined }))}
                  opts={[
                    { v: 'list', pic: 'list', title: 'Streifen', desc: 'Kärtchen untereinander, gut für Texte.' },
                    { v: 'polaroid', pic: 'polaroid', title: 'Polaroids', desc: 'Bilder mit Rand und Beschriftung nebeneinander, gut für Bildfolgen.' },
                  ]}
                />
              </G>
            )}
            {(task.type === 'choice' || task.type === 'pairs' || task.type === 'order') && (
              <G label="Anzeige">
                <label className={rb.check} title={task.type === 'order' ? 'Aus bleibt die eingetragene Folge stehen (nur sinnvoll zum Vorführen)' : 'Antworten bzw. linke Seite in zufälliger Folge zeigen'}>
                  <input type="checkbox" checked={task.shuffle !== false} onChange={(e) => set((t) => ({ ...t, shuffle: e.target.checked }))} /> Mischen
                </label>
              </G>
            )}
            <G label="Hintergrund">
              <ImgBtn px={1600} cls={rb.big} onImg={(img) => set((t) => ({ ...t, bg: { ...t.bg, img } }))} onError={onError} title="Hintergrundbild für den Antwortbereich dieser Aufgabe: Datei, Zwischenablage oder Adresse im Netz">
                <Icon name="image" size={20} />
                Bild ▾
              </ImgBtn>
              <div className={rb.col}>
                <label className={rb.row} title="Farbe des Antwortbereichs; mit Bild erscheint sie hinter dem Bild (z. B. bei durchsichtigen Stellen)">
                  <span className={rb.check}>Farbe</span>
                  <input type="color" value={task.bg?.color ?? '#ffffff'} onChange={(e) => set((t) => ({ ...t, bg: { ...t.bg, color: e.target.value } }))} aria-label="Hintergrundfarbe" className={st.bgColor} />
                </label>
                {(task.bg?.img || task.bg?.color) && (
                  <button className={`btn ${st.bgOff}`} onClick={() => set((t) => ({ ...t, bg: undefined }))} title="Hintergrundbild und -farbe entfernen">
                    Entfernen
                  </button>
                )}
              </div>
            </G>
            <G label="Rückmeldung">
              <div className={rb.col}>
                <input value={task.ok ?? ''} onChange={(e) => set((t) => ({ ...t, ok: e.target.value }))} placeholder="wenn richtig: Richtig!" aria-label="Rückmeldung, wenn richtig" style={{ width: 190 }} />
                <input value={task.bad ?? ''} onChange={(e) => set((t) => ({ ...t, bad: e.target.value }))} placeholder="wenn falsch: z. B. ein Tipp" aria-label="Rückmeldung, wenn falsch" style={{ width: 190 }} />
              </div>
            </G>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Aufgaben bearbeiten (sieht aus wie die Lernansicht)

function AutoArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { areaRef?: (el: HTMLTextAreaElement | null) => void }) {
  const { areaRef, ...rest } = props;
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  });
  return (
    <textarea
      rows={1}
      {...rest}
      ref={(el) => {
        ref.current = el;
        areaRef?.(el);
      }}
    />
  );
}

/** Kärtchen bearbeiten: Text, Bild, Ton, Entfernen */
function ItemEdit({
  x,
  set,
  remove,
  placeholder,
  before,
  onEnter,
  editAudio,
  onError,
  stacked,
}: {
  stacked?: boolean;
  x: U.Media & { text: string; id: string };
  set: (p: Partial<U.Item>) => void;
  remove?: () => void;
  placeholder: string;
  before?: React.ReactNode;
  onEnter?: () => void;
  editAudio: RibbonProps['editAudio'];
  onError: (m: string) => void;
}) {
  return (
    <div className={`${st.itemEdit} ${stacked ? st.itemStacked : ''}`} data-item={x.id}>
      {before}
      <div className={st.itemField}>
        {x.img && (
          <span className={st.thumb}>
            <img src={x.img} alt="" />
            <button className={st.thumbX} onClick={() => set({ img: undefined })} aria-label="Bild entfernen">
              ×
            </button>
          </span>
        )}
        <AutoArea
          className={st.itemInput}
          value={x.text}
          placeholder={placeholder}
          onChange={(e) => set({ text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && onEnter) {
              e.preventDefault();
              onEnter();
            }
          }}
          onPaste={(e) => {
            const f = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
            const txt = e.clipboardData.getData('text/plain').trim();
            if (f) {
              e.preventDefault();
              shrink(f, 600).then((img) => set({ img }), () => onError('Bild ließ sich nicht einfügen.'));
            } else if (/^https?:\/\/\S+\.(png|jpe?g|gif|webp|svg|avif)(\?\S*)?$/i.test(txt) || /^https?:\/\/upload\.wikimedia\.org\//i.test(txt)) {
              // eingefügte Bildadresse: das Bild holen statt die Adresse als Text
              e.preventDefault();
              fetchWebImage(txt)
                .then((b) => shrink(b, 600))
                .then((img) => set({ img }), (err) => onError(err instanceof Error ? err.message : 'Bild ließ sich nicht holen.'));
            }
          }}
        />
        {x.audio && <AudioChip src={x.audio} />}
      </div>
      <span className={st.itemBtns}>
      <ImgBtn px={600} cls={`icon ${st.mini}`} right onImg={(img) => set({ img })} onError={onError} title={x.img ? 'Anderes Bild' : 'Bild: Datei, Zwischenablage oder Adresse (oder einfügen mit Strg+V)'}>
        <Icon name="image" size={15} />
      </ImgBtn>
      <button className={`btn icon ${st.mini} ${x.audio ? st.miniOn : ''}`} onClick={() => editAudio(x.audio ?? null, (audio) => set({ audio: audio ?? undefined }))} title={x.audio ? 'Ton ändern' : 'Ton aufnehmen oder importieren'} aria-label="Ton">
        <Icon name="mic" size={15} />
      </button>
      {remove && (
        <button className={`btn icon ${st.mini}`} onClick={remove} title="Entfernen" aria-label="Entfernen">
          <Icon name="close" size={15} />
        </button>
      )}
      </span>
    </div>
  );
}

const focusLast = (sel: string) => setTimeout(() => document.querySelector<HTMLTextAreaElement>(`${sel} [data-item]:last-of-type textarea`)?.focus(), 30);
const focusItem = (id: string) => setTimeout(() => document.querySelector<HTMLTextAreaElement>(`[data-item="${id}"] textarea`)?.focus(), 30);

function TaskEdit({
  t,
  n,
  on,
  select,
  set,
  editAudio,
  areaRef,
  onError,
  actions,
}: {
  actions?: React.ReactNode;
  t: U.Task;
  n: number;
  on: boolean;
  select: () => void;
  set: (f: (t: U.Task) => U.Task) => void;
  editAudio: RibbonProps['editAudio'];
  areaRef: (el: HTMLTextAreaElement | null) => void;
  onError: (m: string) => void;
}) {
  const p = U.problem(t);
  const blank = (): U.Item => ({ id: U.uid(), text: '' });
  const PROMPT: Record<U.TaskType, string> = {
    choice: 'Frage, z. B. Wann begann der Erste Weltkrieg?',
    pairs: 'Aufgabe, z. B. Ordne jedem Begriff die passende Erklärung zu.',
    groups: 'Aufgabe, z. B. Sortiere die Tiere: Säugetier oder Vogel?',
    order: 'Aufgabe, z. B. Bring die Arbeitsschritte in die richtige Reihenfolge.',
    timeline: 'Aufgabe, z. B. Ordne die Ereignisse auf dem Zeitstrahl ein.',
    cloze: 'Aufgabe, z. B. Ergänze die Lücken.',
    hotspot: t.spotMode === 'place' ? 'Aufgabe, z. B. Ziehe die Begriffe an die richtige Stelle.' : 'Aufgabe, z. B. Finde die Teile der Zelle.',
  };
  return (
    <section id={`task-${t.id}`} data-type={t.type} className={`${pl.task} ${st.taskEdit} ${on ? st.taskOn : ''}`} onFocusCapture={select} onMouseDown={select}>
      <header className={pl.taskHead}>
        <span className={pl.num}>{n}</span>
        <div className={pl.prompt}>
          <span className={st.typeChip}>
            <Icon name={t.type} size={13} /> {U.TASK_LABEL[t.type]}
          </span>
          <AutoArea className={st.promptInput} value={t.prompt} placeholder={PROMPT[t.type]} onChange={(e) => set((x) => ({ ...x, prompt: e.target.value }))} />
        </div>
        {actions}
      </header>
      {(t.img || t.audio) && (
        <div className={pl.taskMedia}>
          {t.img && (
            <span className={st.thumbBig}>
              <img src={t.img} alt="" className={pl.promptImg} />
              <button className={st.thumbX} onClick={() => set((x) => ({ ...x, img: undefined }))} aria-label="Bild entfernen">
                ×
              </button>
            </span>
          )}
          {t.audio && (
            <>
              <AudioChip src={t.audio} label="Ton zur Aufgabe" />
              <button className="btn" onClick={() => editAudio(t.audio ?? null, (audio) => set((x) => ({ ...x, audio: audio ?? undefined })))}>
                Ton bearbeiten
              </button>
            </>
          )}
        </div>
      )}
      <div className={pl.taskBody}>
        {t.type === 'choice' && (
          <div className={st.list}>
            {(t.options ?? []).map((o, i) => (
              <ItemEdit
                key={o.id}
                x={o}
                placeholder={i === 0 ? 'Antwort' : 'weitere Antwort'}
                editAudio={editAudio}
                onError={onError}
                set={(q) => set((x) => ({ ...x, options: x.options!.map((y) => (y.id === o.id ? { ...y, ...q } : y)) }))}
                remove={(t.options ?? []).length > 2 ? () => set((x) => ({ ...x, options: x.options!.filter((y) => y.id !== o.id) })) : undefined}
                onEnter={
                  i === (t.options ?? []).length - 1
                    ? () => {
                        const it = { ...blank(), ok: false };
                        set((x) => ({ ...x, options: [...x.options!, it] }));
                        focusItem(it.id);
                      }
                    : undefined
                }
                before={
                  <button
                    className={`${st.okBtn} ${o.ok ? st.okOn : ''}`}
                    onClick={() => set((x) => ({ ...x, options: x.options!.map((y) => (y.id === o.id ? { ...y, ok: !y.ok } : y)) }))}
                    aria-pressed={o.ok}
                    title={o.ok ? 'Richtig (klicken: falsch)' : 'Falsch (klicken: richtig)'}
                  >
                    <Icon name={o.ok ? 'check' : 'close'} size={14} />
                  </button>
                }
              />
            ))}
            <button className={st.addBtn} onClick={() => (set((x) => ({ ...x, options: [...x.options!, { ...blank(), ok: false }] })), focusLast(`#task-${t.id}`))}>
              + Antwort
            </button>
            <p className={st.hint}>{U.isChoiceMulti(t) ? 'Mehrere Antworten sind richtig: Lernende dürfen mehrere wählen.' : 'Eine Antwort ist richtig: Lernende wählen genau eine.'}</p>
          </div>
        )}
        {t.type === 'pairs' && (
          <div className={st.list}>
            {(t.pairs ?? []).map((pr, i) => (
              <div key={pr.id} className={st.pairEdit}>
                <ItemEdit x={pr.a} placeholder="links, z. B. Begriff" editAudio={editAudio} onError={onError} set={(q) => set((x) => ({ ...x, pairs: x.pairs!.map((y) => (y.id === pr.id ? { ...y, a: { ...y.a, ...q } } : y)) }))} />
                <span className={pl.link}>↔</span>
                <ItemEdit
                  x={pr.b}
                  placeholder="rechts, z. B. Erklärung"
                  editAudio={editAudio}
                  onError={onError}
                  set={(q) => set((x) => ({ ...x, pairs: x.pairs!.map((y) => (y.id === pr.id ? { ...y, b: { ...y.b, ...q } } : y)) }))}
                  remove={(t.pairs ?? []).length > 2 ? () => set((x) => ({ ...x, pairs: x.pairs!.filter((y) => y.id !== pr.id) })) : undefined}
                  onEnter={
                    i === (t.pairs ?? []).length - 1
                      ? () => {
                          const np = { id: U.uid(), a: blank(), b: blank() };
                          set((x) => ({ ...x, pairs: [...x.pairs!, np] }));
                          focusItem(np.a.id);
                        }
                      : undefined
                  }
                />
              </div>
            ))}
            <button className={st.addBtn} onClick={() => set((x) => ({ ...x, pairs: [...x.pairs!, { id: U.uid(), a: blank(), b: blank() }] }))}>
              + Paar
            </button>
          </div>
        )}
        {t.type === 'groups' && (
          <div className={st.groupRows}>
            {(t.groups ?? []).map((g, gi) => (
              <div key={g.id} className={`${pl.groupBox} ${st.groupEdit}`} id={`g-${g.id}`}>
                <div className={st.groupHead}>
                  <input className={st.groupTitleIn} value={g.title} placeholder={`Gruppe ${gi + 1}`} onChange={(e) => set((x) => ({ ...x, groups: x.groups!.map((y) => (y.id === g.id ? { ...y, title: e.target.value } : y)) }))} />
                  {(t.groups ?? []).length > 2 && (
                    <button className={`btn icon ${st.mini}`} onClick={() => set((x) => ({ ...x, groups: x.groups!.filter((y) => y.id !== g.id) }))} aria-label="Gruppe entfernen" title="Gruppe entfernen">
                      <Icon name="close" size={14} />
                    </button>
                  )}
                </div>
                <div className={st.groupItemsEdit}>
                {g.items.map((it, ii) => (
                  <ItemEdit
                    key={it.id}
                    x={it}
                    placeholder="Kärtchen"
                    editAudio={editAudio}
                    onError={onError}
                    set={(q) => set((x) => ({ ...x, groups: x.groups!.map((y) => (y.id === g.id ? { ...y, items: y.items.map((z) => (z.id === it.id ? { ...z, ...q } : z)) } : y)) }))}
                    remove={g.items.length > 1 ? () => set((x) => ({ ...x, groups: x.groups!.map((y) => (y.id === g.id ? { ...y, items: y.items.filter((z) => z.id !== it.id) } : y)) })) : undefined}
                    onEnter={
                      ii === g.items.length - 1
                        ? () => {
                            const ni = blank();
                            set((x) => ({ ...x, groups: x.groups!.map((y) => (y.id === g.id ? { ...y, items: [...y.items, ni] } : y)) }));
                            focusItem(ni.id);
                          }
                        : undefined
                    }
                  />
                ))}
                </div>
                <button className={st.addBtn} onClick={() => set((x) => ({ ...x, groups: x.groups!.map((y) => (y.id === g.id ? { ...y, items: [...y.items, blank()] } : y)) }))}>
                  + Kärtchen
                </button>
              </div>
            ))}
            <button className={`${st.addBtn} ${st.addGroup}`} onClick={() => set((x) => ({ ...x, groups: [...x.groups!, { id: U.uid(), title: '', items: [blank()] }] }))}>
              + Gruppe
            </button>
          </div>
        )}
        {t.type === 'order' && (
          <div className={st.list}>
            <p className={st.hint}>In der richtigen Reihenfolge eintragen. Lernende bekommen die Kärtchen gemischt.</p>
            {(t.items ?? []).map((it, i) => (
              <ItemEdit
                key={it.id}
                x={it}
                placeholder={i === 0 ? 'erstes Kärtchen' : 'nächstes Kärtchen'}
                editAudio={editAudio}
                onError={onError}
                set={(q) => set((x) => ({ ...x, items: x.items!.map((y) => (y.id === it.id ? { ...y, ...q } : y)) }))}
                remove={(t.items ?? []).length > 2 ? () => set((x) => ({ ...x, items: x.items!.filter((y) => y.id !== it.id) })) : undefined}
                onEnter={
                  i === (t.items ?? []).length - 1
                    ? () => {
                        const ni = blank();
                        set((x) => ({ ...x, items: [...x.items!, ni] }));
                        focusItem(ni.id);
                      }
                    : undefined
                }
                before={
                  <span className={st.orderTools}>
                    <span className={pl.orderNum}>{i + 1}.</span>
                    <button
                      className={`btn icon ${st.mini}`}
                      disabled={i === 0}
                      aria-label="Nach oben"
                      onClick={() =>
                        set((x) => {
                          const items = [...x.items!];
                          [items[i - 1], items[i]] = [items[i], items[i - 1]];
                          return { ...x, items };
                        })
                      }
                    >
                      <Icon name="up" size={13} />
                    </button>
                  </span>
                }
              />
            ))}
            <button className={st.addBtn} onClick={() => set((x) => ({ ...x, items: [...x.items!, blank()] }))}>
              + Kärtchen
            </button>
          </div>
        )}
        {t.type === 'cloze' && <ClozeEdit t={t} set={set} areaRef={areaRef} />}
        {t.type === 'timeline' && <TimelineEdit t={t} set={set} editAudio={editAudio} onError={onError} />}
        {t.type === 'hotspot' && <HotspotEdit t={t} set={set} editAudio={editAudio} onError={onError} />}
      </div>
      {p && <div className={st.problem}>{p}</div>}
    </section>
  );
}

function ClozeEdit({ t, set, areaRef }: { t: U.Task; set: (f: (t: U.Task) => U.Task) => void; areaRef: (el: HTMLTextAreaElement | null) => void }) {
  const text = t.text ?? '';
  const { gaps } = U.parseCloze(text);
  const back = useRef<HTMLDivElement>(null);
  // Hintergrund mit hervorgehobenen Lücken hinter dem durchsichtigen Textfeld
  const shown: React.ReactNode[] = [];
  let last = 0;
  gaps.forEach((g, i) => {
    shown.push(text.slice(last, g.start));
    shown.push(
      <mark key={i} className={st.gapMark}>
        {text.slice(g.start, g.end)}
      </mark>,
    );
    last = g.end;
  });
  shown.push(text.slice(last) + '\n');
  const setGap = (i: number, p: Partial<U.Gap>) => {
    const g = gaps[i];
    const src = U.gapSource({ ...g, ...p });
    set((x) => ({ ...x, text: text.slice(0, g.start) + src + text.slice(g.end) }));
  };
  const list = (s: string) =>
    s
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  return (
    <div className={st.cloze}>
      <div className={st.clozeBox}>
        <div ref={back} className={st.clozeBack} aria-hidden>
          {shown}
        </div>
        <AutoArea
          areaRef={areaRef}
          className={st.clozeArea}
          value={text}
          placeholder="Text schreiben, dann ein Wort markieren und oben „Lücke“ wählen. Oder direkt: Die Hauptstadt von Italien ist [Rom]."
          onChange={(e) => set((x) => ({ ...x, text: e.target.value }))}
          onScroll={(e) => back.current && (back.current.scrollTop = e.currentTarget.scrollTop)}
          spellCheck
        />
      </div>
      {gaps.length > 0 && (
        <table className={st.gapTable}>
          <thead>
            <tr>
              <th>Lücke</th>
              <th>Lösung</th>
              <th>auch richtig</th>
              {(t.gapMode ?? 'type') !== 'type' && <th>falsche Vorschläge</th>}
            </tr>
          </thead>
          <tbody>
            {gaps.map((g, i) => (
              <tr key={i}>
                <td className={st.gapNo}>{i + 1}</td>
                <td>
                  <input value={g.answers[0]} onChange={(e) => setGap(i, { answers: [e.target.value || '…', ...g.answers.slice(1)] })} aria-label={`Lösung Lücke ${i + 1}`} />
                </td>
                <td>
                  <input defaultValue={g.answers.slice(1).join(', ')} key={g.answers.slice(1).join(',')} onBlur={(e) => setGap(i, { answers: [g.answers[0], ...list(e.target.value)] })} placeholder="mit Komma trennen" aria-label={`Weitere richtige Antworten Lücke ${i + 1}`} />
                </td>
                {(t.gapMode ?? 'type') !== 'type' && (
                  <td>
                    <input defaultValue={g.wrong.join(', ')} key={g.wrong.join(',')} onBlur={(e) => setGap(i, { wrong: list(e.target.value) })} placeholder={t.gapMode === 'pick' ? 'zur Auswahl, mit Komma' : 'zusätzliche Wörter, mit Komma'} aria-label={`Falsche Vorschläge Lücke ${i + 1}`} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {t.gapMode === 'pick' && gaps.some((g) => !g.wrong.length) && <p className={st.hint}>Für „Aus Liste wählen“ braucht jede Lücke falsche Vorschläge, sonst steht nur die Lösung zur Wahl.</p>}
    </div>
  );
}

function HotspotEdit({ t, set, editAudio, onError }: { t: U.Task; set: (f: (t: U.Task) => U.Task) => void; editAudio: RibbonProps['editAudio']; onError: (m: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<U.Spot | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  /** Rahmen während des Ziehens (verschieben oder skalieren), erst beim Loslassen gespeichert */
  const [live, setLive] = useState<U.Spot | null>(null);
  const place = t.spotMode === 'place';
  if (!t.image)
    return (
      <div className={st.hotEmpty}>
        <ImgBtn px={1600} cls="primary" onImg={(image) => set((x) => ({ ...x, image }))} onError={onError}>
          <Icon name="image" size={16} /> Bild wählen ▾
        </ImgBtn>
        <span className="muted">z. B. eine Karte, ein Schaubild oder ein Foto: vom Gerät, aus der Zwischenablage oder von einer Adresse im Netz</span>
      </div>
    );
  const pt = (ev: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(100, ((ev.clientX - r.left) / r.width) * 100)), y: Math.max(0, Math.min(100, ((ev.clientY - r.top) / r.height) * 100)) };
  };
  const save = (sp: U.Spot) => set((x) => ({ ...x, spots: x.spots!.map((y) => (y.id === sp.id ? sp : y)) }));
  /** neuen Rahmen aufziehen */
  function down(e: React.PointerEvent) {
    if ((e.target as Element).closest('[data-spot]')) return;
    const a = pt(e);
    const sid = U.uid();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let cur: U.Spot = { id: sid, x: a.x, y: a.y, w: 0, h: 0, label: '' };
    const move = (ev: PointerEvent) => {
      const b = pt(ev);
      cur = { ...cur, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
      setDraft(cur);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      setDraft(null);
      if (cur.w < 1.5 || cur.h < 1.5) cur = { ...cur, x: Math.max(0, Math.min(90, a.x - 5)), y: Math.max(0, Math.min(90, a.y - 5)), w: 10, h: 10 };
      set((x) => ({ ...x, spots: [...(x.spots ?? []), cur] }));
      setFocus(sid);
      setTimeout(() => document.querySelector<HTMLInputElement>(`[data-spot-label="${sid}"]`)?.focus(), 30);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }
  /** Rahmen verschieben (mode 'move') oder an einer Ecke skalieren */
  function grab(e: React.PointerEvent, sp: U.Spot, mode: 'move' | 'nw' | 'ne' | 'sw' | 'se') {
    e.stopPropagation();
    e.preventDefault();
    setFocus(sp.id);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const a = pt(e);
    let cur = sp;
    const move = (ev: PointerEvent) => {
      const b = pt(ev);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (mode === 'move') cur = { ...sp, x: Math.max(0, Math.min(100 - sp.w, sp.x + dx)), y: Math.max(0, Math.min(100 - sp.h, sp.y + dy)) };
      else {
        let x1 = sp.x;
        let y1 = sp.y;
        let x2 = sp.x + sp.w;
        let y2 = sp.y + sp.h;
        if (mode.includes('w')) x1 = Math.min(x2 - 2, Math.max(0, sp.x + dx));
        if (mode.includes('e')) x2 = Math.max(x1 + 2, Math.min(100, sp.x + sp.w + dx));
        if (mode.includes('n')) y1 = Math.min(y2 - 2, Math.max(0, sp.y + dy));
        if (mode.includes('s')) y2 = Math.max(y1 + 2, Math.min(100, sp.y + sp.h + dy));
        cur = { ...sp, x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
      }
      setLive(cur);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      setLive(null);
      if (cur !== sp) save(cur);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }
  /** Tastatur: Pfeile verschieben, mit Umschalt skalieren */
  function keyMove(e: React.KeyboardEvent, sp: U.Spot) {
    const d = e.altKey ? 0.5 : 2;
    const k = e.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) return;
    e.preventDefault();
    const dx = k === 'ArrowLeft' ? -d : k === 'ArrowRight' ? d : 0;
    const dy = k === 'ArrowUp' ? -d : k === 'ArrowDown' ? d : 0;
    if (e.shiftKey) save({ ...sp, w: Math.max(2, Math.min(100 - sp.x, sp.w + dx)), h: Math.max(2, Math.min(100 - sp.y, sp.h + dy)) });
    else save({ ...sp, x: Math.max(0, Math.min(100 - sp.w, sp.x + dx)), y: Math.max(0, Math.min(100 - sp.h, sp.y + dy)) });
  }
  const spots = (t.spots ?? []).map((sp) => (live?.id === sp.id ? live : sp));
  return (
    <div className={st.hotEdit}>
      <p className={st.hint}>
        {place
          ? 'Rahmen um jede Stelle ziehen (oder antippen) und rechts den Begriff oder Ton eintragen, der dort hingehört. Lernende ziehen die Begriffe und Töne auf die Rahmen.'
          : 'Rahmen um jede gesuchte Stelle ziehen (oder antippen) und rechts benennen. Lernende tippen die Stellen an.'}{' '}
        Rahmen in der Mitte verschieben, an den Ecken größer oder kleiner ziehen; mit der Tastatur Pfeile (mit Umschalt: Größe).
      </p>
      <div className={st.hotRow}>
        <div ref={box} className={pl.hotImg} onPointerDown={down} style={{ touchAction: 'none' }}>
          <img src={t.image} alt="" draggable={false} />
          {[...spots, ...(draft ? [draft] : [])].map((sp, i) => (
            <span
              key={sp.id}
              data-spot
              tabIndex={0}
              role="button"
              aria-label={`Rahmen ${i + 1}${sp.label ? `: ${sp.label}` : ''}. Pfeiltasten verschieben, mit Umschalt Größe ändern.`}
              className={`${st.spotRect} ${focus === sp.id ? st.spotOn : ''}`}
              style={{ left: `${sp.x}%`, top: `${sp.y}%`, width: `${sp.w}%`, height: `${sp.h}%` }}
              onPointerDown={(e) => grab(e, sp, 'move')}
              onKeyDown={(e) => keyMove(e, sp)}
              onFocus={() => setFocus(sp.id)}
            >
              <span className={pl.spotNum}>{i + 1}</span>
              {(['nw', 'ne', 'sw', 'se'] as const).map((c) => (
                <i key={c} className={`${st.handle} ${st[c]}`} onPointerDown={(e) => grab(e, sp, c)} aria-hidden />
              ))}
              {place && sp.label && <span className={st.spotTag}>{sp.label}</span>}
            </span>
          ))}
        </div>
        <div className={st.spotList}>
          {spots.map((sp, i) => (
            <div key={sp.id} className={`${st.spotItem} ${focus === sp.id ? st.spotOn : ''}`}>
              <span className={pl.spotNum}>{i + 1}</span>
              <input data-spot-label={sp.id} value={sp.label} placeholder={place ? 'Begriff, der hierher gehört' : 'Was ist hier?'} onFocus={() => setFocus(sp.id)} onChange={(e) => save({ ...sp, label: e.target.value })} />
              {sp.audio && <AudioChip src={sp.audio} />}
              {place && (
                <button className={`btn icon ${st.mini} ${sp.audio ? st.miniOn : ''}`} onClick={() => editAudio(sp.audio ?? null, (audio) => save({ ...sp, audio: audio ?? undefined }))} title={sp.audio ? 'Ton ändern' : 'Ton statt oder zusätzlich zum Begriff: aufnehmen oder Sound importieren'} aria-label="Ton">
                  <Icon name="mic" size={14} />
                </button>
              )}
              <button className={`btn icon ${st.mini}`} onClick={() => set((x) => ({ ...x, spots: x.spots!.filter((y) => y.id !== sp.id) }))} aria-label="Stelle entfernen">
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
          <ImgBtn px={1600} onImg={(image) => set((x) => ({ ...x, image }))} onError={onError}>
            Anderes Bild ▾
          </ImgBtn>
        </div>
      </div>
    </div>
  );
}

/** Art des Strahls wechseln: Jahre und Daten ineinander umrechnen (1918 ↔ 1.1.1918) */
function convertLine(t: U.Task, kind: U.LineKind): U.Task {
  const from = t.line!.kind ?? 'number';
  if (from === kind) return t;
  const conv = (v: number | undefined, end = false) => {
    if (v === undefined || !Number.isFinite(v)) return v;
    if (kind === 'date' && from !== 'date') return end ? U.dayOf(Math.round(v), 12, 31) : U.dayOf(Math.round(v), 1, 1);
    if (from === 'date' && kind !== 'date') return U.ymdOf(v).y;
    return v;
  };
  const line = { ...t.line!, kind, min: conv(t.line!.min)!, max: conv(t.line!.max, true)!, tol: from === 'date' || kind === 'date' ? 0 : t.line!.tol };
  return { ...t, line, lineItems: (t.lineItems ?? []).map((x) => ({ ...x, value: conv(x.value)!, until: conv(x.until, true) })) };
}

/** Zeit- oder Zahlenstrahl bearbeiten: Kärtchen mit Wert, darunter der Strahl wie bei den Lernenden */
function TimelineEdit({ t, set, editAudio, onError }: { t: U.Task; set: (f: (t: U.Task) => U.Task) => void; editAudio: RibbonProps['editAudio']; onError: (m: string) => void }) {
  const items = t.lineItems ?? [];
  // Vorschau mit dem wirksamen Bereich (Auto) und der gewählten Skala
  const l = U.resolvedLine(t.line!, items.filter((x) => Number.isFinite(x.value)));
  const ok = l.max > l.min;
  const sc = ok ? U.makeScale(l, items.map((x) => x.value)) : null;
  const pct = (x: number) => (sc ? sc.pos(x) * 100 : 0);
  const [pw, setPw] = useState(700);
  const tickList = sc ? U.fitLabels(sc.ticks, sc.pos, pw) : [];
  const shown = items.filter((x) => Number.isFinite(x.value) && x.value >= l.min && x.value <= l.max).sort((a, b) => a.value - b.value);
  const setItem = (id: string, q: Partial<U.LineItem>) => set((x) => ({ ...x, lineItems: x.lineItems!.map((y) => (y.id === id ? { ...y, ...q } : y)) }));
  // Plus und Minus: Jahre einzeln, Zahlen mit vorgegebenen Stellen von Strich zu Strich, sonst in der Größenordnung der Striche
  const valStep = l.kind === 'year' || l.kind === 'date' ? 1 : l.marks ? l.step : l.step >= 1 ? 1 : 10 ** Math.floor(Math.log10(l.step));
  const w = l.kind === 'date' ? 104 : Math.min(180, Math.max(92, ...items.map((x) => U.fmtValue(x.value, l.kind).length * 7.6 + 40)));
  return (
    <div className={st.list}>
      {items.map((it, i) => (
        <ItemEdit
          key={it.id}
          x={it}
          placeholder={l.kind === 'number' || !l.kind ? 'Kärtchen, z. B. ¾' : 'Ereignis, z. B. Mauerfall'}
          editAudio={editAudio}
          onError={onError}
          set={(q) => setItem(it.id, q)}
          remove={items.length > 2 ? () => set((x) => ({ ...x, lineItems: x.lineItems!.filter((y) => y.id !== it.id) })) : undefined}
          onEnter={
            i === items.length - 1
              ? () => {
                  const ni = { id: U.uid(), text: '', value: NaN };
                  set((x) => ({ ...x, lineItems: [...x.lineItems!, ni] }));
                  focusItem(ni.id);
                }
              : undefined
          }
          before={
            <span className={st.rangeIn}>
              <ValueIn value={it.value} kind={l.kind} width={w} step={valStep} from={l.marks ? l.min : Math.round((l.min + l.max) / 2)} label={l.kind === 'year' ? 'Jahreszahl' : l.kind === 'date' ? 'Datum' : 'Wert'} onChange={(value) => setItem(it.id, { value })} />
              {l.kind !== 'number' && (
                <ValueIn value={it.until ?? NaN} kind={l.kind} width={w - 16} label="bis (Zeitraum, freilassen für einen Zeitpunkt)" placeholder="bis …" onChange={(until) => setItem(it.id, { until: Number.isFinite(until) && until > it.value ? until : undefined })} />
              )}
            </span>
          }
        />
      ))}
      <button className={st.addBtn} onClick={() => set((x) => ({ ...x, lineItems: [...x.lineItems!, { id: U.uid(), text: '', value: NaN }] }))}>
        + Kärtchen
      </button>
      {ok && (
        <div className={st.tlPreview} aria-hidden ref={(el) => void (el && Math.abs(el.clientWidth - pw) > 8 && setPw(el.clientWidth))}>
          <span className={st.tlpAxis} />
          {tickList.map((x) => (
            <span key={x.v} className={st.tlpTick} style={{ left: `${pct(x.v)}%` }}>
              {x.label && <span>{x.label}</span>}
            </span>
          ))}
          {shown.map((x) => x.until !== undefined && <span key={'r' + x.id} className={st.tlpRange} style={{ left: `${pct(x.value)}%`, width: `${pct(Math.min(l.max, x.until)) - pct(x.value)}%` }} />)}
          {shown.map((x, k) => (
            <span key={x.id} className={`${st.tlpItem} ${k % 2 ? st.tlpHigh : ''}`} style={{ left: `${pct(x.value)}%` }} title={U.fmtRange(x.value, x.until, l.kind, l.unit)}>
              <span>{x.text || '…'}</span>
            </span>
          ))}
        </div>
      )}
      <p className={st.hint}>So liegen die Kärtchen richtig. Für einen Zeitraum „bis“ ausfüllen: Das Kärtchen rastet am Anfang ein. Bereich, Striche, Einheit und ob die Stellen vorgegeben sind, stellst du oben im Menüband ein.</p>
    </div>
  );
}

/** Zahl oder Jahr eingeben (deutsch, „v. Chr.“ erlaubt); übernommen beim Verlassen */
/**
 * Zahl oder Jahreszahl eingeben; mit step stehen − links und + rechts daneben (Wunsch Jo, 8. Dezember 2026),
 * Gedrückthalten zählt weiter. Ohne Wert beginnt das Zählen bei from.
 */
function ValueIn({ value, kind, onChange, width = 92, label = 'Wert', step, from, placeholder }: { value: number; kind?: U.LineKind; onChange: (v: number) => void; width?: number; label?: string; step?: number; from?: number; placeholder?: string }) {
  const [txt, setTxt] = useState(U.fmtValue(value, kind));
  useEffect(() => setTxt(U.fmtValue(value, kind)), [value, kind]);
  const bad = txt.trim() !== '' && !Number.isFinite(U.parseValue(txt, kind));
  const live = useRef(value);
  live.current = value;
  const timer = useRef<{ t?: ReturnType<typeof setTimeout>; i?: ReturnType<typeof setInterval> }>({});
  const halt = () => {
    clearTimeout(timer.current.t);
    clearInterval(timer.current.i);
    timer.current = {};
  };
  useEffect(() => halt, []);
  const bump = (dir: 1 | -1) => {
    if (!step) return;
    const typed = U.parseValue(txt, kind);
    const base = Number.isFinite(live.current) ? live.current : Number.isFinite(typed) ? typed : from ?? 0;
    // Gleitkomma-Rest vermeiden (0,1 + 0,2)
    const next = Math.round((base + dir * step) * 1e6) / 1e6;
    live.current = next;
    setTxt(U.fmtValue(next, kind));
    onChange(next);
  };
  const press = (dir: 1 | -1) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    bump(dir);
    halt();
    timer.current.t = setTimeout(() => (timer.current.i = setInterval(() => bump(dir), 70)), 420);
  };
  const input = (
    <input
      className={`${st.valueIn} ${bad ? st.valueBad : ''}`}
      style={{ width }}
      value={txt}
      placeholder={placeholder ?? (kind === 'year' ? 'Jahr' : kind === 'date' ? 'T.M.JJJJ' : 'Wert')}
      aria-label={label}
      inputMode="decimal"
      onChange={(e) => setTxt(e.target.value)}
      onBlur={() => onChange(U.parseValue(txt, kind))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
        else if (step && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault();
          bump(e.key === 'ArrowUp' ? 1 : -1);
        }
      }}
    />
  );
  if (!step) return input;
  const what = kind === 'date' ? '1 Tag' : kind === 'year' ? (step === 1 ? '1 Jahr' : `${U.fmtValue(step)} Jahre`) : U.fmtValue(step);
  return (
    <span className={st.stepper}>
      <button type="button" className={st.stepBtn} onPointerDown={press(-1)} onPointerUp={halt} onPointerLeave={halt} onPointerCancel={halt} onClick={(e) => e.detail === 0 && bump(-1)} aria-label={`${label}: ${what} weniger`} title={`${what} weniger (gedrückt halten zählt weiter)`}>
        −
      </button>
      {input}
      <button type="button" className={st.stepBtn} onPointerDown={press(1)} onPointerUp={halt} onPointerLeave={halt} onPointerCancel={halt} onClick={(e) => e.detail === 0 && bump(1)} aria-label={`${label}: ${what} mehr`} title={`${what} mehr (gedrückt halten zählt weiter)`}>
        +
      </button>
    </span>
  );
}
