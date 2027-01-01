'use client';
/**
 * Notizen und Quellen (Konzept 8d.2, 8e): Recherche-Karten der Gruppe als Seiten-Thread, nach dem Vorbild von
 * NotesThread.svelte in brausa. Eine Notiz ist ein Datensatz; in die Mindmap gezogen wird sie eine Karte, die
 * Überarbeitungen der Notiz übernimmt. Als eigene Seite (Kachel in der Phase Recherche) oder als Leiste rechts.
 *
 * Zweite Fassung (8e): Thread von alt nach neu mit großem „+ Neue Notiz“ darunter; Sichtbarkeit Privat / Gruppe /
 * Allgemein je Karte, dasselbe Select in der Kopfzeile filtert; Melden.
 *
 * Dritte Fassung (Wunsch Jo, 20. November 2026): Bearbeiten an Ort und Stelle per Doppelklick, Klick daneben
 * speichert; Feld „Material“ oben (Adresse, Datei, Foto, Art wird erkannt); Überschrift aus markierten Wörtern;
 * eingefügter Text von außen steht unter „Arbeitsprozess“; Bilder mit Text aus anderen Tabs „auf Notizen verteilen“;
 * Filter „Quellenangabe fehlt“ statt eines Hinweises unter jeder Notiz; Ton und Video nur, wenn erlaubt.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Socket } from 'socket.io-client';
import { get, href, projectSocket } from '@/lib/api';
import { isChatDrag, setChatDrag } from '@/lib/chatDrag';
import { setTextDrag, imageInfo, imagesFrom, looksLikeImage, mayHoldImages, noteFileUrl, proxied, readPage, setImageDrag, takeImages, uploadImage, type ImageNoteInput } from '@/lib/imageDrop';
import { post } from '@/lib/api';
import { clipOrigin, rememberSource } from '@/lib/clip';
import type { PasteRules } from '@/lib/pasteRules';
import { blocksFrom, textLength, type Block } from '@/lib/splitPaste';
import { usePasteGuard, type PasteGuard } from '@/lib/usePasteGuard';
import { Icon } from './Icon';
import { ImageImport } from './ImageImport';
import { NoteSplit, type SplitNoteInput } from './NoteSplit';
import { Linked } from './Linked';
import { PasteNotes } from './PasteNotes';
import { ScanDialog } from './ScanDialog';
import { NoteInsert, type InsertChoice } from './NoteInsert';
import { AudioEditor, type NoteSound } from './AudioEditor';
import { noteSounds } from '@/lib/noteSounds';
import { logRecognised, ocrState, recognizeText, SCRIPT_LABEL, type OcrState, type Script } from '@/lib/ocr';
import type { Me, ProjectView } from '@/lib/types';

/** Wo eine Notiz schon verbaut ist (GET …/notizen-verwendung) */
interface NoteUse {
  kind: 'ausarb' | 'praes';
  where: 'text' | 'line';
  label: string;
  docId: number | null;
  point: string | null;
}
import { GliederungLive } from './GliederungLive';
import c from './notes.module.css';

type Kind = 'note' | 'source' | 'link' | 'image' | 'data' | 'video' | 'audio' | 'hand';
export type Visibility = 'private' | 'group' | 'all';
export interface Note {
  id: number;
  userId: number;
  name: string;
  kind: Kind;
  title: string;
  body: string;
  source: string;
  url: string | null;
  /** Urheber, Lizenz, Ursprungsseite (Bilder) */
  credit?: string;
  license?: string;
  origin?: string | null;
  /** angehängte Datei: GET /api/projects/:id/notizen/:noteId/datei */
  file?: { mime: string; size: number } | null;
  visibility: Visibility;
  rows: string[][] | null;
  /** Text aus einem Scan erkannt: Handschrift oder Druckschrift */
  scan?: Script | null;
  at: number;
  updatedAt: number;
  /** Bereich der Notiz (nur unter „Allgemein“ gesetzt, dort aus verschiedenen Gruppen) */
  scope?: string;
  reported?: boolean;
  reportedByMe?: boolean;
  reports?: { userId: number; name: string; reason: string; at: number }[];
}
interface JoinAck {
  ok: boolean;
  error?: string;
  role?: 'teacher' | 'student';
  scopes?: { scope: string; title: string }[];
  scope?: string | null;
  notes?: Note[];
  /** Ampel gelb: Lernende lesen nur */
  readOnly?: boolean;
}
interface Draft {
  kind: Kind;
  title: string;
  body: string;
  source: string;
  url: string;
  visibility: Visibility;
  rows: string[][];
  /** Bild: Urheber, Lizenz, Ursprungsseite; file = neu hochgeladener Pfad (undefined = Datei bleibt), preview zum Anzeigen */
  credit: string;
  license: string;
  origin: string;
  file?: string;
  preview?: string;
  /** Typ der Datei, damit die Vorschau Bild, Ton oder Video zeigt */
  mime?: string;
  /** zuletzt erkannter Text (Texterkennung); ocrNew: noch nicht ins Einfüge-Protokoll geschrieben */
  ocr?: string;
  ocrNew?: boolean;
  /** Vermerk „Scan – Handschrift/Druckschrift“ (undefined = bleibt wie gespeichert) */
  scan?: Script | null;
}
type Res = { ok: boolean; error?: string; id?: number };

/** „Allgemein (alle Gruppen)“, wie SHARED im Server */
const SHARED = '*';

/** Arten im Editor; Bilder kommen meist über Ziehen und Einfügen (lib/imageDrop.ts), „Bild“ hier für eine Datei vom Gerät */
const KINDS: { kind: Kind; label: string; plural: string; hint: string }[] = [
  { kind: 'note', label: 'Notiz', plural: 'Notizen', hint: 'Gedanke, Frage, Absprache' },
  { kind: 'source', label: 'Quelle', plural: 'Quellen', hint: 'Buch, Artikel, Zitat mit Fundstelle' },
  { kind: 'link', label: 'Link', plural: 'Links', hint: 'Webseite oder Video' },
  { kind: 'data', label: 'Daten', plural: 'Daten', hint: 'Kleine Tabelle, auch aus einer Tabellenkalkulation eingefügt' },
  { kind: 'image', label: 'Bild', plural: 'Bilder', hint: 'Bild mit Urheber, Lizenz und Ursprungsseite. Bilder aus anderen Tabs einfach hierher ziehen oder einfügen.' },
  { kind: 'video', label: 'Video', plural: 'Videos', hint: 'Video aufnehmen, hochladen oder verlinken' },
  { kind: 'audio', label: 'Audio', plural: 'Audio', hint: 'Ton aufnehmen oder hochladen, z. B. ein Interview' },
  { kind: 'hand', label: 'Scan', plural: 'Scans', hint: 'Foto aus dem Dokumentenscanner (Handschrift oder gedruckter Text) mit dem Text dazu' },
];
/** Arten mit Datei und was der Dateiwähler annimmt */
const FILE_KINDS: Partial<Record<Kind, { accept: string; capture?: 'environment' | 'user'; what: string }>> = {
  image: { accept: 'image/*', what: 'Bild' },
  hand: { accept: 'image/*', capture: 'environment', what: 'Foto' },
  video: { accept: 'video/*', what: 'Video' },
  audio: { accept: 'audio/*,.m4a,.mp3,.ogg,.wav,.webm', what: 'Tonaufnahme' },
};
/** Reihenfolge wie im Select gewünscht (Jo): Gruppe in der Mitte */
const VIS: { v: Visibility; label: string; long: string; icon: 'lock' | 'users' | 'globe' }[] = [
  { v: 'private', label: 'Privat', long: 'Privat (nur ich und die Lehrkraft)', icon: 'lock' },
  { v: 'group', label: 'Gruppe', long: 'Gruppe', icon: 'users' },
  { v: 'all', label: 'Allgemein', long: 'Allgemein (alle im Projekt)', icon: 'globe' },
];
/**
 * Neue Notiz aus der Gliederung (Plus an einer aufgeklappten Karte): Die Gliederung öffnet die Notizen und schickt
 * 'collegare:notiz-neu' mit { visibility, attach }. Nach dem Speichern meldet 'collegare:notiz-angelegt' die Notiz samt
 * attach zurück; an den Punkt hängt sie die Gliederung. Das Ereignis wird hier schon beim Laden gemerkt, falls die
 * Notizen erst danach aufgehen.
 */
export interface NoteAttach {
  kind: 'praes' | 'ausarb';
  point: string;
}
type NewNoteAsk = { visibility?: Visibility; attach?: NoteAttach; at: number };
let lastAsk: NewNoteAsk | null = null;
if (typeof window !== 'undefined')
  addEventListener('collegare:notiz-neu', (e) => {
    const d = (e as CustomEvent).detail ?? {};
    lastAsk = { visibility: d.visibility, attach: d.attach, at: Date.now() };
  });

const visOf = (v: Visibility) => VIS.find((x) => x.v === v)!;
const blankRows = () => [
  ['', ''],
  ['', ''],
];
const empty = (kind: Kind = 'note', visibility: Visibility = 'group'): Draft => ({ kind, title: '', body: '', source: '', url: '', visibility, rows: blankRows(), credit: '', license: '', origin: '' });
const when = (ms: number) => new Date(ms).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** wie Notes.cardTitle und Notes.cardText im Server: so sieht die Karte in der Mindmap aus */
function cardTitle(n: Note) {
  const first = n.body.trim().split('\n')[0] ?? '';
  return (n.title || (first.length > 120 ? first.slice(0, 117).trimEnd() + '…' : first) || n.url || 'Notiz').slice(0, 200);
}
function cardText(n: Note) {
  const table = n.rows?.length ? n.rows.map((r) => r.join(' | ')).join('\n') : '';
  const rights = [n.credit, n.license].filter(Boolean).join(', ');
  const parts = [n.title ? n.body.trim() : n.body.trim().split('\n').slice(1).join('\n').trim(), table, n.source && `Fundstelle: ${n.source}`, rights && `Bild: ${rights}`, n.origin ?? n.url ?? ''];
  return parts.filter(Boolean).join('\n\n').slice(0, 5000);
}

/** Tabelle bearbeiten: Zellen, Zeile/Spalte dazu, Einfügen aus der Tabellenkalkulation (Tabs und Zeilenumbrüche) */
function TableEdit({ rows, set }: { rows: string[][]; set: (r: string[][]) => void }) {
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const norm = rows.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? ''));
  const cell = (ri: number, ci: number, v: string) => set(norm.map((r, i) => (i === ri ? r.map((x, j) => (j === ci ? v : x)) : r)));
  function paste(e: React.ClipboardEvent, ri: number, ci: number) {
    const t = e.clipboardData.getData('text/plain');
    if (!t.includes('\t') && !t.includes('\n')) return;
    e.preventDefault();
    const grid = t.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    const out = norm.map((r) => [...r]);
    grid.forEach((line, i) =>
      line.forEach((v, j) => {
        const R = ri + i,
          C = ci + j;
        if (R >= 50 || C >= 12) return;
        while (out.length <= R) out.push(Array(cols).fill(''));
        for (const r of out) while (r.length <= C) r.push('');
        out[R][C] = v.trim();
      }),
    );
    set(out);
  }
  return (
    <div className={c.tableEdit}>
      <table>
        <tbody>
          {norm.map((r, ri) => (
            <tr key={ri}>
              {r.map((v, ci) => (
                <td key={ci}>
                  <input value={v} maxLength={500} placeholder={ri === 0 ? 'Überschrift' : ''} className={ri === 0 ? c.th : ''} onChange={(e) => cell(ri, ci, e.target.value)} onPaste={(e) => paste(e, ri, ci)} aria-label={`Zeile ${ri + 1}, Spalte ${ci + 1}`} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className={c.row}>
        <button type="button" className="btn" disabled={norm.length >= 50} onClick={() => set([...norm, Array(cols).fill('')])}>
          + Zeile
        </button>
        <button type="button" className="btn" disabled={cols >= 12} onClick={() => set(norm.map((r) => [...r, '']))}>
          + Spalte
        </button>
        <span className="muted">Erste Zeile = Überschriften. Aus Excel oder Calc einfügen geht auch.</span>
      </div>
    </div>
  );
}

function VisSelect({ value, onChange, allowed, small = false }: { value: Visibility; onChange: (v: Visibility) => void; allowed?: Visibility[]; small?: boolean }) {
  return (
    <select className={small ? c.visSmall : c.vis} value={value} onChange={(e) => onChange(e.target.value as Visibility)} aria-label="Wer sieht die Notiz?" title="Wer sieht die Notiz?">
      {VIS.map((x) => (
        <option key={x.v} value={x.v} disabled={allowed && !allowed.includes(x.v)}>
          {small ? x.label : x.long}
        </option>
      ))}
    </select>
  );
}

/** Aufnahme mit Mikrofon oder Kamera (MediaRecorder); das Ergebnis geht wie eine gewählte Datei hoch */
function Recorder({ video, onDone, onError, autoStart = false }: { video: boolean; onDone: (f: File) => void; onError: (m: string) => void; autoStart?: boolean }) {
  const [rec, setRec] = useState<{ r: MediaRecorder; stream: MediaStream; t0: number } | null>(null);
  const [secs, setSecs] = useState(0);
  const live = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setSecs(Math.round((Date.now() - rec.t0) / 1000)), 500);
    if (video && live.current) live.current.srcObject = rec.stream;
    return () => clearInterval(t);
  }, [rec, video]);
  useEffect(() => () => rec?.stream.getTracks().forEach((t) => t.stop()), [rec]);
  async function start() {
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return onError('Aufnehmen geht in diesem Browser nicht. Bitte eine Datei wählen.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia(video ? { video: { facingMode: 'environment' }, audio: true } : { audio: true });
      const r = new MediaRecorder(stream);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = r.mimeType || (video ? 'video/webm' : 'audio/webm');
        const ext = type.includes('mp4') ? (video ? 'mp4' : 'm4a') : type.includes('ogg') ? 'ogg' : 'webm';
        const stamp = new Date().toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(/[^0-9]+/g, '-');
        onDone(new File(parts, `${video ? 'video' : 'aufnahme'}-${stamp}.${ext}`, { type }));
        setRec(null);
      };
      r.start(1000);
      setSecs(0);
      setRec({ r, stream, t0: Date.now() });
    } catch {
      onError(video ? 'Kein Zugriff auf Kamera und Mikrofon.' : 'Kein Zugriff auf das Mikrofon.');
    }
  }
  useEffect(() => {
    if (autoStart) void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <span className={c.recorder} data-recording={rec ? '' : undefined}>
      {rec && video && <video ref={live} autoPlay muted playsInline />}
      {rec ? (
        <button type="button" className="btn" onClick={() => rec.r.stop()}>
          <span className={c.recDot} /> Stopp ({Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')})
        </button>
      ) : (
        <button type="button" className="btn" onClick={() => void start()} title={video ? 'Video mit der Kamera aufnehmen' : 'Ton mit dem Mikrofon aufnehmen'}>
          <Icon name={video ? 'video' : 'mic'} size={15} /> {video ? 'Video' : 'Ton'}
        </button>
      )}
    </span>
  );
}

/** Vorschau einer Notizdatei je nach Typ */
function Media({ src, mime, kind, title, className }: { src: string; mime?: string; kind: Kind; title?: string; className?: string }) {
  if (kind === 'audio' || mime?.startsWith('audio/')) return <audio className={c.audio} controls preload="metadata" src={src} />;
  if (kind === 'video' || mime?.startsWith('video/')) return <video className={c.video} controls preload="metadata" playsInline src={src} />;
  return <img className={className} src={src} alt={title ?? ''} loading="lazy" draggable={false} />;
}

/**
 * Medienformate der Notizen (Wunsch Jo, 9. Dezember 2026): Die Lehrkraft gibt frei (ohne Einstellung nur Fotos aus dem
 * Dokumentenscanner), die Administration begrenzt die Größe je Format und den Speicher je Person und Projekt.
 * Kommt vom Server (GET …/notizen/speicher); Lehrkräfte dürfen alles.
 */
export interface MediaRules {
  photo: boolean;
  images: boolean;
  audio: boolean;
  video: boolean;
  mb: { foto: number; bild: number; ton: number; video: number };
  /** Datenmenge je Person und Projekt in MB (0 = ohne Grenze) und schon belegt (Byte) */
  quotaMb: number;
  used: number;
}

export async function mediaRules(projectId: number): Promise<MediaRules> {
  const r = await get<{ formats: { foto: boolean; bild: boolean; ton: boolean; video: boolean }; mb: MediaRules['mb']; quotaMb: number; used: number }>(`/api/projects/${projectId}/notizen/speicher`);
  return { photo: r.formats.foto, images: r.formats.bild, audio: r.formats.ton, video: r.formats.video, mb: r.mb, quotaMb: r.quotaMb, used: r.used };
}

/** Urheber bei einem Foto mit der eigenen Kamera: braucht keine weitere Quellenangabe */
const OWN_PHOTO = 'Eigenes Foto';

/** Adresse im Text einer Notiz: die Notiz wird unter „Link“ verbucht (Wunsch Jo, 27. Dezember 2026) */
const URL_IN_TEXT = /https?:\/\/[^\s<>"')\]]+/i;

const fmtMb = (b: number) => (b < 1024 * 1024 ? `${Math.max(0.1, b / 1024 / 1024).toFixed(1)}` : `${Math.round(b / 1024 / 1024)}`).replace('.', ',');

const minutes = (n: number) => (n < 1 ? 'knapp eine Minute' : n < 1.5 ? 'etwa eine Minute' : `etwa ${Math.round(n)} Minuten`);

/**
 * Hinweis zur gewählten Art im Editor (Wunsch Jo, 10. Dezember 2026: Erklärungen stehen in der Ansicht, nicht auf den
 * Kacheln von „Einfügen“): Formate, Größe, bei Ton und Video die ungefähre Länge.
 * Länge geschätzt: Aufnahme im Browser und MP3 etwa 1 MB je Minute, WAV etwa 10 MB, Video etwa 20 MB je Minute.
 */
function kindInfo(kind: Kind, media: MediaRules): string {
  const mb = media.mb;
  switch (kind) {
    case 'hand':
      return `Foto mit dem Dokumentenscanner: Ecken werden erkannt und entzerrt, die Farben bleiben. Bis ${mb.foto} MB je Foto. Den Text kannst du danach erkennen lassen und überarbeiten.`;
    case 'image':
      return `Bild vom Gerät, von einer Adresse oder einer Webseite: JPEG, PNG, GIF, WebP, AVIF, SVG bis ${mb.bild} MB.`;
    case 'audio':
      return `Ton bis ${mb.ton} MB, das sind ${minutes(mb.ton)} Aufnahme (als WAV ${minutes(mb.ton / 10)}). Formate: MP3, M4A, OGG, WAV, FLAC, WebM.`;
    case 'video':
      return media.video
        ? `Video bis ${mb.video} MB, das sind ${minutes(mb.video / 20)} Aufnahme. Formate: MP4, WebM, MOV. Videos von YouTube oder Vimeo gehen als Adresse.`
        : 'Adresse eines Videos (YouTube, Vimeo …) einfügen.';
    case 'link':
      return 'Adresse einer Webseite einfügen. Ein Video (YouTube, Vimeo …) oder ein Bild wird erkannt.';
    case 'source':
      return 'Buch, Artikel oder Zitat mit Fundstelle.';
    case 'data':
      return 'Tabelle mit Zahlen, auch aus einer Tabellenkalkulation einfügen.';
    default:
      return '';
  }
}

const VIDEO_URL = /(youtube\.com\/|youtu\.be\/|vimeo\.com\/|\.(mp4|webm|mov|m4v)(\?|#|$))/i;
const AUDIO_URL = /\.(mp3|m4a|ogg|oga|wav|flac|opus)(\?|#|$)/i;
const NEEDS_FILE: Kind[] = ['image', 'audio', 'hand'];

/** Welche Art passt zu einer Datei? null = nicht erlaubt */
function kindForFile(f: File, current: Kind): Kind | null {
  if (f.type.startsWith('image/')) return current === 'hand' ? 'hand' : 'image';
  if (f.type.startsWith('audio/')) return 'audio';
  if (f.type.startsWith('video/')) return current === 'audio' ? 'audio' : 'video';
  if (/\.(m4a|mp3|ogg|wav|flac|opus)$/i.test(f.name)) return 'audio';
  if (/\.(mp4|webm|mov|m4v)$/i.test(f.name)) return 'video';
  return null;
}

/**
 * Notiz bearbeiten, an Ort und Stelle (Wunsch Jo, 20. November 2026): Doppelklick öffnet, Klick daneben speichert und
 * schließt, Esc verwirft. Oben das Feld „Material“: Adresse einfügen, Datei wählen oder Foto aufnehmen; die Art der
 * Notiz ergibt sich daraus und lässt sich im kleinen Menü ändern. Wörter im Text markieren macht sie zur Überschrift.
 */
function Editor({
  draft,
  setDraft,
  onSave,
  onCancel,
  busy,
  adding = false,
  pickImage,
  fromUrl,
  guard,
  media,
  ocr,
  recognize,
  sounds,
  pageImages,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  onSave: () => void;
  onCancel: () => void;
  busy: boolean;
  adding?: boolean;
  /** Datei vom Gerät (oder Aufnahme) hochladen; setzt file, preview und mime im Entwurf. art „foto“: aus dem Scanner */
  pickImage: (f: File, d: Draft, art?: 'foto') => void;
  /** Adresse im Feld Material: Bild holen, Seite lesen */
  fromUrl: (url: string, d: Draft) => void;
  guard: PasteGuard;
  media: MediaRules;
  /** Texterkennung im Projekt verfügbar? (null = noch unbekannt) */
  ocr: OcrState | null;
  /** Text im Bild des Entwurfs erkennen */
  recognize: (src: string) => Promise<{ text: string; script: Script }>;
  /** Tonaufnahmen der Notizen für den Tonschnitt */
  sounds?: () => Promise<NoteSound[]>;
  /** Bilder von einer Webseite auswählen (eigener Dialog, legt eigene Notizen an) */
  pageImages?: () => void;
}) {
  const fk = FILE_KINDS[draft.kind];
  const hasFile = !!(draft.file || draft.preview);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState('');
  const [scan, setScan] = useState(false);
  /** Plus unten: Auswahl der erlaubten Möglichkeiten (Wunsch Jo, 27. Dezember 2026) */
  const [extras, setExtras] = useState(false);
  /** Feld für eine Adresse zeigen (Link, Bild von einer Adresse) */
  const [showUrl, setShowUrl] = useState(false);
  /** laufende Aufnahme: Ton oder Video */
  const [rec, setRec] = useState<'audio' | 'video' | null>(null);
  const [reading, setReading] = useState(false);
  /** Tonschnitt der Aufnahme dieser Notiz (Wunsch Jo, 9. Dezember 2026) */
  const [cutting, setCutting] = useState(false);
  const root = useRef<HTMLFormElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const matIn = useRef<HTMLInputElement>(null);
  /** Foto mit der Kamera (ohne Scanner): zählt wie ein Scannerfoto, nicht als Bild vom Gerät */
  const camera = useRef(false);
  function pickFile(accept: string, cam = false) {
    const el = fileIn.current;
    if (!el) return;
    camera.current = cam;
    if (cam) el.setAttribute('capture', 'environment');
    else el.removeAttribute('capture');
    el.accept = accept;
    el.value = '';
    el.click();
  }
  /** Auswahl aus dem Plus unten: die Notiz bekommt Material dazu, der Text bleibt */
  function extra(x: InsertChoice) {
    setExtras(false);
    setErr('');
    if (x.kind === 'hand') return setScan(true);
    if (x.kind === 'image' && x.start === 'page') return pageImages?.();
    if (x.kind === 'image' && x.start === 'file') return pickFile('image/*');
    if (x.kind === 'image' && x.start === 'camera') return pickFile('image/*', true);
    if ((x.kind === 'audio' || x.kind === 'video') && x.start === 'file') return pickFile([media.audio ? 'audio/*,.m4a,.mp3,.ogg,.wav' : '', media.video ? 'video/*' : ''].filter(Boolean).join(','));
    if (x.kind === 'audio' || x.kind === 'video') return setRec(x.kind);
    if (x.kind === 'link' || x.kind === 'image') {
      setDraft({ ...draft, kind: x.kind });
      setShowUrl(true);
      return setTimeout(() => matIn.current?.focus(), 0);
    }
    setDraft({ ...draft, kind: x.kind });
  }
  const ok = NEEDS_FILE.includes(draft.kind)
    ? hasFile
    : draft.kind === 'video'
      ? hasFile || !!draft.url.trim()
      : !!(draft.title.trim() || draft.body.trim() || draft.url.trim() || (draft.kind === 'data' && draft.rows.some((r) => r.some((x) => x.trim()))));
  // aktuelle Werte für den Klick daneben
  // offene Frage nach der Herkunft eines eingefügten Texts: erst beantworten (oder „Später“), dann speichern
  const asking = !!guard.ask?.open;
  // Quelle zum eingefügten Text (lib/sourcePaste.ts) wird Fundstelle der Notiz, wenn dort noch keine steht
  const sourceN = guard.lastSource?.n ?? 0;
  useEffect(() => {
    const src = guard.lastSource;
    if (!src || draft.source.trim()) return;
    const prefix = src.answer === 'ai' ? 'KI: ' : src.answer === 'draft' ? 'Eigener Vorentwurf: ' : '';
    setDraft({ ...draft, source: (prefix + src.note).slice(0, 500), kind: draft.kind === 'note' ? 'source' : draft.kind });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceN]);
  const now = useRef({ ok, busy, onSave, onCancel, asking });
  now.current = { ok, busy, onSave, onCancel, asking };
  useEffect(() => {
    body.current?.focus();
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t || root.current?.contains(t) || t.closest('.modal-bg') || document.querySelector('[data-recording]')) return;
      const n = now.current;
      if (n.busy || n.asking) return;
      if (n.ok) n.onSave();
      else n.onCancel();
    };
    // erst nach dem öffnenden Doppelklick lauschen
    const id = setTimeout(() => document.addEventListener('pointerdown', down, true), 0);
    return () => {
      clearTimeout(id);
      document.removeEventListener('pointerdown', down, true);
    };
  }, []);

  function file(f: File) {
    setErr('');
    const k = kindForFile(f, draft.kind);
    if (!k) return setErr('Als Material gehen Bilder, Ton und Video. Andere Dateien gehören ins Material der Lehrkraft oder in die Ausarbeitung.');
    if (camera.current && f.type.startsWith('image/')) {
      if (f.size > media.mb.foto * 1024 * 1024) return setErr(`Das Foto ist größer als ${media.mb.foto} MB.`);
      return pickImage(f, { ...draft, kind: 'image', credit: draft.credit || OWN_PHOTO }, 'foto');
    }
    if ((k === 'image' || k === 'hand') && !media.images) return setErr('Bilder vom Gerät sind in diesem Projekt ausgeschaltet. Fotos gehen mit „Foto aufnehmen“.');
    if (k === 'audio' && !media.audio) return setErr('Ton ist in diesem Projekt ausgeschaltet.');
    if (k === 'video' && !media.video) return setErr('Videos lassen sich hier nicht hochladen. Ein Link auf ein Video geht.');
    const mb = k === 'audio' ? media.mb.ton : k === 'video' ? media.mb.video : media.mb.bild;
    if (f.size > mb * 1024 * 1024) return setErr(`Die Datei ist größer als ${mb} MB.`);
    pickImage(f, { ...draft, kind: k });
  }

  /** zuletzt ausgewertete Adresse: getippte Adressen werden beim Verlassen des Felds erkannt (Video, Bild, Seite) */
  const parsed = useRef(draft.url.trim());
  function material(raw: string) {
    const url = raw.trim();
    parsed.current = url;
    setErr('');
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) return setErr('Eine Adresse beginnt mit http:// oder https://');
    // Bild schon da: die Adresse ist die Ursprungsseite
    if (draft.kind === 'image' && hasFile) return setDraft({ ...draft, origin: url });
    if (VIDEO_URL.test(url)) return setDraft({ ...draft, kind: 'video', url });
    if (AUDIO_URL.test(url)) return setDraft({ ...draft, kind: draft.kind === 'note' ? 'link' : draft.kind, url });
    fromUrl(url, { ...draft, url });
  }

  /** Nur eine Adresse eingefügt: sie gehört ins Feld Material (Quelle) statt in den Text (Wunsch Jo) */
  function pasteText(e: React.ClipboardEvent<HTMLElement>) {
    const t = e.clipboardData.getData('text/plain').trim();
    if (/^https?:\/\/\S+$/i.test(t) && !(draft.kind === 'image' ? draft.origin : draft.url).trim()) {
      e.preventDefault();
      material(t);
      return;
    }
    guard.onPaste(e);
  }

  /** Text erkennen geht bei Bildern und Handschrift mit Bild (nicht bei SVG) */
  const canRead = (draft.kind === 'hand' || draft.kind === 'image') && !!draft.preview && draft.mime !== 'image/svg+xml';
  /** Bild und erkannter Text nebeneinander zum Überarbeiten */
  const pair = !!draft.ocr && canRead;

  async function read() {
    if (!draft.preview) return;
    setErr('');
    setReading(true);
    try {
      const { text, script } = await recognize(draft.preview);
      if (!text.trim()) return setErr('Auf dem Bild wurde kein Text gefunden.');
      const keep = draft.body.trim() && draft.body !== draft.ocr;
      // eigener Text bleibt stehen, der erkannte kommt darunter; die Notiz vermerkt „Scan – Handschrift/Druckschrift“
      setDraft({ ...draft, body: keep ? draft.body.trimEnd() + '\n\n' + text : text, ocr: text, ocrNew: true, scan: script });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setReading(false);
    }
  }

  function onSelect() {
    const ta = body.current;
    if (!ta) return;
    const s = ta.value.slice(ta.selectionStart, ta.selectionEnd).replace(/\s+/g, ' ').trim();
    setSel(s.length >= 2 && s.length <= 200 && s !== draft.title ? s : '');
  }

  const kindSelect = (
    <select className={c.visSmall} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Kind })} aria-label="Art der Notiz" title="Art der Notiz">
      {KINDS.filter((x) => x.kind === draft.kind || (x.kind === 'audio' ? media.audio : x.kind === 'image' ? media.images : x.kind === 'hand' ? media.photo || media.images : true)).map((x) => (
        <option key={x.kind} value={x.kind} title={x.hint}>
          {x.label}
        </option>
      ))}
    </select>
  );

  const textArea = (
    <textarea
      ref={body}
      rows={draft.kind === 'data' ? 2 : 4}
      value={draft.body}
      maxLength={10_000}
      placeholder={
        draft.kind === 'source'
          ? 'Zitat oder Zusammenfassung …'
          : draft.kind === 'link'
            ? 'Worum geht es auf der Seite?'
            : draft.kind === 'hand'
              ? 'Text der Notiz (abgetippt oder erkannt)'
              : draft.kind === 'audio' || draft.kind === 'video'
                ? 'Worum geht es? Wichtige Stellen mit Zeit, z. B. 1:20 …'
                : draft.kind === 'data'
                  ? 'Erklärung zur Tabelle (freiwillig)'
                  : 'Notiz schreiben …'
      }
      onChange={(e) => setDraft({ ...draft, body: e.target.value })}
      onSelect={onSelect}
      onPaste={pasteText}
      aria-label="Text"
    />
  );

  return (
    <form
      ref={root}
      className={c.editor}
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSave();
      }}
      onKeyDown={(e) => {
        // Esc in einer offenen Auswahl (Plus, Scanner) schließt nur diese
        if (e.key === 'Escape' && !extras && !scan && !cutting) onCancel();
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && ok) {
          e.preventDefault();
          onSave();
        }
      }}
    >
      {(showUrl || !!draft.url || draft.kind === 'link' || (draft.kind === 'video' && !hasFile) || (draft.kind === 'image' && hasFile)) && (
        <div className={c.material}>
          <Icon name="globe" size={15} />
          <input
            ref={matIn}
            type="url"
            value={draft.kind === 'image' && hasFile ? draft.origin : draft.url}
            maxLength={2000}
            placeholder={draft.kind === 'image' ? (hasFile ? 'Ursprungsseite (Adresse)' : 'Adresse des Bildes') : draft.kind === 'video' ? 'Adresse des Videos (YouTube, Vimeo …)' : 'Adresse der Webseite'}
            onChange={(e) => setDraft(draft.kind === 'image' && hasFile ? { ...draft, origin: e.target.value } : { ...draft, url: e.target.value })}
            onPaste={(e) => {
              const t = e.clipboardData.getData('text/plain').trim();
              if (/^https?:\/\/\S+$/i.test(t)) {
                e.preventDefault();
                material(t);
              }
            }}
            onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== parsed.current && !(draft.kind === 'image' && hasFile) && material(e.target.value)}
            aria-label="Adresse"
          />
        </div>
      )}
      <input ref={fileIn} type="file" hidden onChange={(e) => e.target.files?.[0] && file(e.target.files[0])} />
      {rec && !hasFile && (
        <div className={c.material}>
          <Recorder key={rec} video={rec === 'video'} autoStart onDone={(f) => (setRec(null), pickImage(f, { ...draft, kind: rec }))} onError={(m) => (setRec(null), setErr(m))} />
        </div>
      )}
      {scan && (
        <ScanDialog
          onClose={() => setScan(false)}
          onImage={(f) => {
            setErr('');
            // aufgenommenes Blatt: Notiz mit Foto und Text dazu (Art „Scan“), außer es ist schon eine Bildquelle
            pickImage(f, { ...draft, kind: draft.kind === 'image' ? 'image' : 'hand' }, 'foto');
          }}
        />
      )}
      {cutting &&
        // außerhalb des Formulars (Portal): die Knöpfe des Editors würden sonst die Notiz abschicken
        createPortal(
          <div className="modal-bg" data-recording="" role="dialog" aria-modal="true" aria-label="Tonschnitt">
            <div className={`modal ${c.cutModal}`}>
              <div className={c.row}>
                <strong>Tonschnitt</strong>
                <span className="muted">schneiden, kürzen, weitere Aufnahmen aus den Notizen dazulegen; gespeichert wird die Mischung</span>
                <span className="grow" />
                <button type="button" className="btn icon" onClick={() => setCutting(false)} aria-label="Schließen">
                  <Icon name="close" size={16} />
                </button>
              </div>
              <AudioEditor
                compact
                src={draft.preview}
                saveLabel="Übernehmen"
                maxBytes={media.mb.ton * 1024 * 1024}
                noteSounds={sounds}
                onCancel={() => setCutting(false)}
                onSave={(wav) => {
                  setCutting(false);
                  pickImage(new File([wav], `${(draft.title || 'ton').slice(0, 40)}.wav`, { type: 'audio/wav' }), { ...draft, kind: 'audio' });
                }}
              />
            </div>
          </div>,
          document.body,
        )}
      {err && <span className="error">{err}</span>}
      {(NEEDS_FILE.includes(draft.kind) || draft.kind === 'video') && !hasFile && <span className={`muted ${c.quota}`}>{kindInfo(draft.kind, media)}</span>}
      {media.quotaMb > 0 && (media.used > media.quotaMb * 1024 * 1024 * 0.5 || NEEDS_FILE.includes(draft.kind)) && (
        <span className={`muted ${c.quota}`}>
          Dein Speicher in diesem Projekt: {fmtMb(media.used)} von {media.quotaMb} MB belegt
        </span>
      )}
      {(hasFile || (fk && NEEDS_FILE.includes(draft.kind))) && !pair && (
        <div className={c.imageEdit}>
          {draft.preview && draft.kind === 'audio' && (
            <button type="button" className="btn" onClick={() => setCutting(true)} title="Aufnahme schneiden, kürzen, lauter machen oder mit anderen Tonaufnahmen aus den Notizen mischen">
              <Icon name="scissors" size={15} /> Tonschnitt
            </button>
          )}
          {draft.preview ? <Media src={draft.preview} mime={draft.mime} kind={draft.kind} /> : <span className="muted">{draft.kind === 'hand' ? 'Noch kein Foto: mit + unten aufnehmen.' : `Noch kein${draft.kind === 'audio' ? 'e Aufnahme' : ' Bild'}: mit + unten wählen oder aufnehmen.`}</span>}
        </div>
      )}
      {(draft.kind !== 'note' || !!draft.title) && (
      <div className={c.row}>
        <input
          className={c.titleInput}
          value={draft.title}
          maxLength={200}
          placeholder={draft.kind === 'source' ? 'Titel, Autorin oder Autor, Jahr' : draft.kind === 'data' ? 'Was zeigt die Tabelle?' : 'Überschrift (Wörter im Text markieren)'}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          onPaste={pasteText}
          aria-label="Überschrift"
        />
      </div>
      )}
      {draft.kind === 'data' && <TableEdit rows={draft.rows} set={(rows) => setDraft({ ...draft, rows })} />}
      {canRead && (
        <div className={c.row}>
          <button type="button" className="btn" disabled={!ocr?.available || reading} title={ocr?.available ? 'Den Text auf dem Bild von der KI lesen lassen. Danach mit dem Bild vergleichen und verbessern.' : ocr?.reason} onClick={() => void read()}>
            <Icon name="scan" size={15} /> {reading ? 'Text wird erkannt …' : draft.ocr ? 'Noch einmal erkennen' : 'Text erkennen'}
          </button>
          {draft.ocr && draft.body !== draft.ocr && (
            <button type="button" className="btn" onClick={() => setDraft({ ...draft, body: draft.ocr! })} title="Deine Änderungen am Text verwerfen">
              Erkannten Text wiederherstellen
            </button>
          )}
          {(draft.scan || draft.kind === 'hand') && (
            <label className="muted" title="Die Notiz speichert, ob auf dem Foto Handschrift oder gedruckter Text steht. Die Texterkennung schätzt es; stimmt es nicht, hier umstellen.">
              Grundlage:{' '}
              <select value={draft.scan ?? 'hand'} onChange={(e) => setDraft({ ...draft, scan: e.target.value as Script })} aria-label="Grundlage des Texts: Handschrift oder gedruckter Text">
                <option value="hand">Handschrift</option>
                <option value="print">Gedruckter Text</option>
              </select>
            </label>
          )}
          {!ocr?.available && draft.kind === 'hand' && <span className="muted">Den Text unten selbst abtippen.</span>}
        </div>
      )}
      {pair ? (
        <div className={c.ocrPair}>
          <a className={c.ocrImage} href={draft.preview} target="_blank" rel="noreferrer" title="Bild groß öffnen">
            <img src={draft.preview} alt="Aufgenommenes Bild" />
          </a>
          <div className={c.ocrText}>
            <span className="muted">Erkannter Text: mit dem Bild vergleichen und verbessern.</span>
            {textArea}
          </div>
        </div>
      ) : (
        textArea
      )}
      {sel && (
        <div className={c.row}>
          <button
            type="button"
            className={`btn ${c.selTitle}`}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              setDraft({ ...draft, title: sel.slice(0, 200) });
              setSel('');
            }}
          >
            „{sel.length > 60 ? sel.slice(0, 57) + '…' : sel}“ als Überschrift
          </button>
        </div>
      )}
      <PasteNotes strong g={guard} onCite={(src) => setDraft({ ...draft, source: draft.source || src, kind: draft.kind === 'note' ? 'source' : draft.kind })} citeLabel="Angeben und als Fundstelle eintragen" />
      {(draft.kind === 'source' || draft.kind === 'data') && <input value={draft.source} maxLength={500} placeholder={draft.kind === 'data' ? 'Quelle der Daten, z. B. Statistisches Bundesamt 2024' : 'Fundstelle, z. B. S. 42 oder Kapitel 3'} onChange={(e) => setDraft({ ...draft, source: e.target.value })} aria-label="Fundstelle" />}
      {draft.kind === 'image' && (
        <>
          <input value={draft.credit} maxLength={300} placeholder="Urheber: Fotografin, Zeichner, Rechteinhaber" onChange={(e) => setDraft({ ...draft, credit: e.target.value })} aria-label="Urheber" />
          <input value={draft.license} maxLength={200} placeholder="Lizenz, z. B. CC BY-SA 4.0 oder gemeinfrei" onChange={(e) => setDraft({ ...draft, license: e.target.value })} aria-label="Lizenz" />
        </>
      )}
      <div className={c.foot}>
        <button type="button" className={`btn icon ${c.plus} ${extras ? 'on' : ''}`} onClick={() => setExtras(true)} title="Hinzufügen: Foto, Bild, Ton, Video, Link, Quelle, Daten (was im Projekt erlaubt ist)" aria-label="Hinzufügen">
          <Icon name="plus" size={22} />
        </button>
        {draft.kind !== 'note' && kindSelect}
        <span className="grow" />
        <button type="button" className="btn" onClick={onCancel} title="Esc">
          Verwerfen
        </button>
        <button className="btn primary" type="submit" disabled={!ok || busy || asking} title={asking ? 'Erst angeben, woher der eingefügte Text stammt' : 'Speichern (auch Strg+Enter oder Klick daneben)'}>
          {adding ? 'Speichern' : 'Fertig'}
        </button>
      </div>
      {extras && createPortal(<NoteInsert inNote media={media} onPick={extra} onClose={() => setExtras(false)} />, document.body)}
    </form>
  );
}

function Table({ rows }: { rows: string[][] }) {
  const [head, ...body] = rows;
  return (
    <div className={c.tableWrap}>
      <table className={c.table}>
        {head && (
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {body.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Braucht die Notiz eine Quellenangabe? Eigene Gedanken, Aufnahmen und Handschrift nicht */
const needsSource = (n: Note) => n.kind === 'source' || n.kind === 'link' || n.kind === 'image' || n.kind === 'data' || (n.kind === 'video' && !n.file);
/** Hat sie eine? Bilder: Ursprungsseite und Urheber oder Lizenz; sonst Fundstelle oder Link */
const hasSource = (n: Note) => (n.kind === 'image' ? !!(n.origin && (n.credit || n.license)) || n.credit === OWN_PHOTO : !!(n.source.trim() || n.url || n.origin));
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
};

export function NotesPanel({
  me,
  project,
  panel = false,
  onClose,
  wanted = null,
  line,
  head,
}: {
  me: Me;
  project: ProjectView;
  panel?: boolean;
  onClose?: () => void;
  wanted?: string | null;
  /** Gliederung neben den Notizen, geschaltet über das Symbol oben rechts (eigene Seite) */
  line?: { on: boolean; set: (on: boolean) => void };
  /**
   * eigene Seite (Wunsch Jo, 10. Dezember 2026): die Auswahl Privat/Gruppe/Allgemein steht unter dem Namen oben links,
   * „Einfügen“ (+ im Kreis) oben rechts; die Leiste über den Notizen entfällt
   */
  head?: { under: HTMLElement | null; actions: HTMLElement | null };
}) {
  const id = project.id;
  const [join, setJoin] = useState<JoinAck | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [scope, setScope] = useState<string | null>(null);
  // Lernende: Filter Privat / Gruppe / Allgemein (8e.3); Privat und Gruppe zeigen den eigenen Bereich
  const [level, setLevel] = useState<Visibility>('group');
  const [draft, setDraft] = useState<Draft>(empty());
  const [adding, setAdding] = useState(false);
  /** neue Notiz für einen Punkt der Gliederung: Sichtbarkeit von dort, Rückmeldung nach dem Speichern */
  const [ask, setAsk] = useState<NewNoteAsk | null>(null);
  const attachRef = useRef<NoteAttach | null>(null);
  const [edit, setEdit] = useState<{ id: number; d: Draft } | null>(null);
  const [reporting, setReporting] = useState<{ id: number; reason: string } | null>(null);
  const [kind, setKind] = useState<Kind | 'all'>('all');
  // Quellenangabe: alle, mit, fehlt (Wunsch Jo: Filter statt Hinweis unter jeder Notiz)
  const [cited, setCited] = useState<'all' | 'with' | 'missing'>('all');
  // Suche über Überschrift, Text, Fundstelle, Adresse und Namen (Wunsch Jo, 27. Dezember 2026)
  const [query, setQuery] = useState('');
  // Stück einer Webseite mit Text und Bildern: auf Notizen verteilen
  const [split, setSplit] = useState<Block[] | null>(null);
  // Gliederung rechts neben dem Thread (Konzept 8h, früher „Meine Linie“), nur auf der eigenen Seite, nicht in der Leiste
  const [ownLine, setOwnLine] = useState(false);
  useEffect(() => {
    if (line) return;
    try {
      const v = localStorage.getItem('collegare-notizen-gliederung');
      setOwnLine(v ? v === '1' : window.innerWidth >= 1000);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const lineView = line ? line.on : ownLine;
  const toggleLine = (on: boolean) => {
    if (line) return line.set(on);
    setOwnLine(on);
    try {
      localStorage.setItem('collegare-notizen-gliederung', on ? '1' : '0');
    } catch {}
  };
  // Bilder aus dem Netz: Auswahl von einer Seite, Hervorheben beim Ziehen
  const [pageImport, setPageImport] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const sock = useRef<Socket | null>(null);
  const scopeRef = useRef<string | null>(null);
  scopeRef.current = scope;
  const ownScope = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const toBottom = useRef(false);

  const st = project.settings;
  const [media, setMedia] = useState<MediaRules>({
    photo: st.notesPhoto !== false,
    images: !!st.notesImages || project.role === 'teacher',
    audio: !!st.notesAudio,
    video: !!st.notesVideo,
    mb: { foto: 10, bild: 10, ton: 50, video: 100 },
    quotaMb: 0,
    used: 0,
  });
  const loadMedia = () => void mediaRules(id).then(setMedia, () => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(loadMedia, [id, st.notesPhoto, st.notesImages, st.notesAudio, st.notesVideo]);
  const [ocr, setOcr] = useState<OcrState | null>(null);
  useEffect(() => void ocrState(id).then(setOcr, () => setOcr({ available: false, reason: 'Texterkennung gerade nicht erreichbar.' })), [id]);
  const recognize = (src: string) => recognizeText(id, src);
  const rules: PasteRules | null = scope ? { projectId: id, scope, outside: st.pasteOutside, threshold: st.pasteThreshold, logAll: st.pasteLogAll !== false } : null;
  const placeOf = (d: Draft) => `Notiz „${(d.title || d.body.split('\n')[0] || 'Ohne Titel').slice(0, 120)}“`;
  // Notizen fragen bei eingefügtem Text sofort nach der Quelle (Wunsch Jo)
  const addGuard = usePasteGuard(rules, null, () => placeOf(draft), true);
  const editGuard = usePasteGuard(rules, edit ? `note:${edit.id}` : null, () => (edit ? placeOf(edit.d) : 'Notiz'), true);

  const show = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  // Wo stecken die Notizen schon (Gliederung, Text der Ausarbeitung)? Marken blau/orange, Klick springt hin
  const [uses, setUses] = useState<Record<number, NoteUse[]>>({});
  useEffect(() => {
    if (!scope || scope === SHARED) return setUses({});
    let live = true;
    const load = () =>
      get<{ uses: Record<number, NoteUse[]> }>(`/api/projects/${id}/notizen-verwendung?bereich=${encodeURIComponent(scope)}`).then(
        (r) => live && setUses(r.uses),
        () => {},
      );
    void load();
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 20_000);
    addEventListener('collegare:notiz-verbaut', load);
    addEventListener('focus', load);
    return () => {
      live = false;
      clearInterval(t);
      removeEventListener('collegare:notiz-verbaut', load);
      removeEventListener('focus', load);
    };
  }, [id, scope]);
  const goUse = (u: NoteUse) => {
    const q = `id=${id}${u.kind === 'praes' ? '&linie=praes' : ''}${u.docId ? `&abschnitt=${u.docId}` : ''}`;
    location.assign(href(u.docId ? `/projekt/ausarbeitung/?${q}` : `/projekt/gliederung/?id=${id}${u.point ? `&punkt=${encodeURIComponent(u.point)}` : ''}`));
  };

  const doJoin = useCallback(
    (sc: string | null) => {
      sock.current?.emit('notes:join', { projectId: id, scope: sc ?? undefined }, (r: JoinAck) => {
        if (!r.ok) return show(r.error ?? 'Kein Zugriff');
        setJoin(r);
        setScope(r.scope ?? null);
        if (r.role === 'student' && r.scope !== SHARED) ownScope.current = r.scope ?? null;
        setNotes(r.notes ?? []);
        setEdit(null);
        toBottom.current = true;
      });
    },
    [id],
  );

  useEffect(() => {
    const so = projectSocket();
    sock.current = so;
    so.on('connect', () => doJoin(scopeRef.current ?? wanted));
    so.on('note', (m: { projectId: number; scope: string; note: Note }) => {
      if (m.projectId !== id || m.scope !== scopeRef.current) return;
      setNotes((l) => {
        if (l.some((x) => x.id === m.note.id)) return l.map((x) => (x.id === m.note.id ? m.note : x));
        toBottom.current = true;
        return [m.note, ...l];
      });
    });
    so.on('note:gone', (m: { projectId: number; scope: string; id: number }) => {
      if (m.projectId === id && m.scope === scopeRef.current) setNotes((l) => l.filter((x) => x.id !== m.id));
    });
    so.on('connect_error', (e) => show('Verbindung: ' + e.message));
    return () => {
      so.disconnect();
      sock.current = null;
    };
  }, [id, doJoin, wanted]);

  // wie ein Chat: beim Öffnen und bei neuen Notizen ans Ende
  useLayoutEffect(() => {
    if (!toBottom.current || !listRef.current) return;
    toBottom.current = false;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  });

  const teacher = join?.role === 'teacher';
  const shared = scope === SHARED;
  const readOnly = !!join?.readOnly;

  function chooseLevel(v: Visibility) {
    setLevel(v);
    const target = v === 'all' ? SHARED : ownScope.current;
    if (target && target !== scope) doJoin(target);
  }

  const payload = (d: Draft) => ({
    kind: d.kind,
    title: d.title,
    body: d.body,
    source: d.kind === 'source' || d.kind === 'data' ? d.source : '',
    url: d.kind === 'note' ? '' : d.url.trim(),
    rows: d.kind === 'data' ? d.rows : undefined,
    visibility: shared ? 'all' : d.visibility,
    ...(d.kind === 'image' ? { credit: d.credit, license: d.license, origin: d.origin.trim(), url: d.url.trim() } : {}),
    // Link und Quelle: Vorschaubild der Seite
    ...((FILE_KINDS[d.kind] || ((d.kind === 'link' || d.kind === 'source') && d.mime?.startsWith('image/'))) && d.file ? { file: d.file } : {}),
    ...(d.scan !== undefined ? { scan: d.scan } : {}),
  });

  /** neue Notizen (auch aus Bildern und verteiltem Text) sind erst privat (Wunsch Jo, 27. Dezember 2026) */
  const levelNow = (): Visibility => (shared ? 'all' : 'private');

  function addImageNote(n: ImageNoteInput): Promise<Res> {
    return new Promise((resolve) => {
      if (!scope || !sock.current?.connected) return resolve({ ok: false, error: 'Keine Verbindung zum Server. Bitte kurz warten.' });
      sock.current.emit('notes:add', { projectId: id, scope, note: { ...n, visibility: levelNow() } }, (r: Res) => resolve(r));
    });
  }

  /** Bilder aus anderen Tabs, Bildschirmfotos, Dateien: ablegen oder einfügen (lib/imageDrop.ts) */
  async function takeDropped(dt: DataTransfer) {
    if (!scope || readOnly) return;
    // Stück einer Seite mit Text (und vielleicht Bildern): verteilen statt nur Bilder übernehmen
    const html = dt.getData('text/html');
    const plain = dt.getData('text/plain');
    if (html || plain) {
      const blocks = blocksFrom(html, html ? '' : plain);
      const fromProject = !!clipOrigin(dt, id, plain);
      if (!fromProject && textLength(blocks) >= 30) return setSplit(blocks);
    }
    const { images, pageLink } = imagesFrom(dt);
    if (!images.length) {
      if (pageLink) setPageImport(pageLink);
      return;
    }
    if (!media.images) return show('Bilder aus anderen Seiten oder vom Gerät sind in diesem Projekt ausgeschaltet. Fotos gehen mit „Foto aufnehmen“.');
    const r = await takeImages(id, scope, images, addImageNote, (d, all) => all > 1 && d < all && show(`Bild ${d + 1} von ${all} …`));
    if (r.page) return setPageImport(r.page);
    if (!r.added) return show(r.error ?? 'Kein Bild übernommen');
    show(`${r.added === 1 ? 'Bild' : r.added + ' Bilder'} übernommen${r.error ? ` (${r.error})` : ''}. Prüf Urheber, Lizenz und Ursprungsseite.`);
  }

  async function pickImage(f: File, d: Draft, put: (d: Draft) => void, art?: 'foto') {
    if (!scope) return;
    try {
      if (d.kind === 'audio' || d.kind === 'video') show('Wird hochgeladen …');
      const up = await uploadImage(id, scope, { file: f, art: d.kind === 'audio' ? 'audio' : art });
      // Scan: die Notiz speichert, ob Handschrift oder gedruckter Text die Grundlage ist (Wunsch Jo, 9. Dezember 2026)
      put({ ...d, ocr: undefined, ocrNew: false, scan: d.kind === 'hand' ? 'hand' : null, file: up.file, mime: up.mime, preview: URL.createObjectURL(f), title: d.title || (d.kind === 'image' ? f.name.replace(/\.[a-z0-9]+$/i, '') : '') });
    } catch (e) {
      show(e instanceof Error ? e.message : 'Hochladen fehlgeschlagen');
    }
  }

  /** Adresse im Feld Material: Bild über den Server holen, sonst Seite lesen (Titel, Autor) und als Link bzw. Quelle */
  async function fromUrl(url: string, d: Draft, put: (d: Draft) => void) {
    if (!scope) return;
    if (looksLikeImage(url)) {
      try {
        show('Bild wird geholt …');
        const info = await imageInfo(url, null).catch(() => null);
        const up = await uploadImage(id, scope, { url: info?.imageUrl ?? url });
        put({ ...d, kind: 'image', url, file: up.file, mime: up.mime, preview: proxied(url), title: d.title || info?.title || '', credit: d.credit || info?.credit || '', license: d.license || info?.license || '', origin: d.origin || info?.origin || '' });
        return;
      } catch (e) {
        const x = e as Error & { page?: boolean };
        if (!x.page) return show(x.message);
      }
    }
    put({ ...d, kind: d.kind === 'note' ? 'link' : d.kind });
    try {
      const pg = await readPage(url);
      const next: Draft = { ...d, kind: d.kind === 'note' ? 'link' : d.kind, title: d.title || pg.title.slice(0, 200), source: d.source || (d.kind === 'source' ? [pg.author, pg.site].filter(Boolean).join(', ').slice(0, 500) : '') };
      put(next);
      // Vorschaubild der Seite (og:image bzw. erstes Bild) als Datei der Notiz: bleibt, auch wenn die Seite sich ändert
      const thumb = pg.images[0]?.url;
      if (thumb && !d.file && (next.kind === 'link' || next.kind === 'source')) {
        const up = await uploadImage(id, scope, { url: thumb, art: 'vorschau' }).catch(() => null);
        if (up) put({ ...next, file: up.file, mime: up.mime, preview: proxied(thumb) });
      }
    } catch {
      /* Seite nicht lesbar: Link bleibt */
    }
  }

  /**
   * Plus: gleich eine leere Notiz zum Schreiben (Wunsch Jo, 27. Dezember 2026). Neue Notizen sind erst privat und werden
   * danach an der Karte freigegeben; unter „Allgemein“ angelegte gehören allen.
   */
  function openAdd(vis?: Visibility, attach?: NoteAttach) {
    setDraft(empty('note', shared ? 'all' : (vis ?? 'private')));
    attachRef.current = attach ?? null;
    setEdit(null);
    setAdding(true);
    toBottom.current = true;
  }

  // Wunsch aus der Gliederung: frisch (bis 5 s alt) beim Öffnen, sonst sobald das Ereignis kommt
  useEffect(() => {
    const take = () => {
      if (lastAsk && Date.now() - lastAsk.at < 5000) setAsk(lastAsk);
      lastAsk = null;
    };
    take();
    const on = () => setTimeout(take, 0);
    addEventListener('collegare:notiz-neu', on);
    return () => removeEventListener('collegare:notiz-neu', on);
  }, []);
  useEffect(() => {
    if (!ask || !scope || readOnly) return;
    // unter „Allgemein“ erst in den eigenen Bereich wechseln
    if (shared) {
      if (!teacher && ownScope.current) chooseLevel('group');
      return;
    }
    setAsk(null);
    openAdd(ask.visibility, ask.attach);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask, scope, shared, readOnly]);

  /** Adresse im Text: Notiz wird ein Link, die Adresse kommt ins Feld der Notiz */
  const withLink = (d: Draft): Draft => {
    if (d.kind !== 'note' || d.url.trim()) return d;
    const m = (d.body + ' ' + d.title).match(URL_IN_TEXT);
    if (!m) return d;
    const url = m[0].replace(/[.,;:!?]+$/, '');
    // steht die Adresse am Ende des Texts, zeigt die Notiz sie nur einmal (darunter); mitten im Satz bleibt sie stehen
    const body = d.body.trimEnd();
    return { ...d, kind: 'link', url, body: body.endsWith(url) ? body.slice(0, -url.length).trimEnd() : d.body };
  };

  function add() {
    if (!scope) return;
    if (!sock.current?.connected) return show('Keine Verbindung zum Server. Bitte kurz warten.');
    setBusy(true);
    sock.current.emit('notes:add', { projectId: id, scope, note: payload(withLink(draft)) }, (r: Res) => {
      setBusy(false);
      if (r.ok) {
        if (draft.file) loadMedia();
        if (r.id) addGuard.flush(`note:${r.id}`);
        if (r.id && draft.ocrNew && draft.ocr) void logRecognised(id, r.id, draft.ocr, draft.scan ?? 'hand');
        if (r.id && attachRef.current) {
          const d = withLink(draft);
          const title = d.title || d.body.trim().split('\n')[0]?.slice(0, 120) || d.url || 'Notiz';
          dispatchEvent(new CustomEvent('collegare:notiz-angelegt', { detail: { note: { id: r.id, title, kind: d.kind }, attach: attachRef.current } }));
        }
        attachRef.current = null;
        setDraft(empty('note', shared ? 'all' : 'private'));
        setAdding(false);
      } else show(r.error ?? 'Speichern fehlgeschlagen');
    });
  }

  function update(n: Note, d: Draft, done?: () => void) {
    setBusy(true);
    sock.current?.emit('notes:update', { projectId: id, id: n.id, note: { ...payload(d), visibility: d.visibility } }, (r: Res) => {
      setBusy(false);
      if (r.ok && d.ocrNew && d.ocr) void logRecognised(id, n.id, d.ocr, d.scan ?? 'hand');
      if (r.ok) done?.();
      else show(r.error ?? 'Speichern fehlgeschlagen');
    });
  }

  const toDraft = (n: Note): Draft => ({
    kind: n.kind,
    title: n.title,
    body: n.body,
    source: n.source,
    url: n.url ?? '',
    visibility: n.visibility,
    rows: n.rows?.length ? n.rows : blankRows(),
    credit: n.credit ?? '',
    license: n.license ?? '',
    origin: n.origin ?? '',
    preview: n.file ? noteFileUrl(id, n.id, n.updatedAt) : undefined,
    mime: n.file?.mime,
    scan: n.scan ?? null,
  });

  function save() {
    const n = edit && notes.find((x) => x.id === edit.id);
    if (n && edit) update(n, withLink(edit.d), () => setEdit(null));
  }

  function remove(n: Note) {
    if (!confirm('Diese Notiz löschen? Karten in der Mindmap bleiben stehen.')) return;
    sock.current?.emit('notes:delete', { projectId: id, id: n.id }, (r: Res) => !r.ok && show(r.error ?? 'Löschen fehlgeschlagen'));
  }

  function report() {
    if (!reporting) return;
    sock.current?.emit('notes:report', { projectId: id, id: reporting.id, reason: reporting.reason }, (r: Res) => {
      if (r.ok) {
        setReporting(null);
        show('Gemeldet. Die Karte sehen jetzt nur noch die Lehrkraft, wer sie geschrieben hat, und du.');
      } else show(r.error ?? 'Melden fehlgeschlagen');
    });
  }

  function unreport(n: Note) {
    sock.current?.emit('notes:unreport', { projectId: id, id: n.id }, (r: Res) => !r.ok && show(r.error ?? 'Aufheben fehlgeschlagen'));
  }

  /** Welche Stufen darf ich bei dieser Notiz wählen? Erstellerin alle, Lehrkraft nur zurück auf Privat */
  const allowedFor = (n: Note): Visibility[] => (n.userId === me.id ? ['private', 'group', 'all'] : teacher ? [n.visibility, 'private'] : [n.visibility]);

  const scopes = join?.scopes ?? [];
  const title = scopes.find((x) => x.scope === scope)?.title ?? '';
  const groupTitle = scopes.find((x) => x.scope === ownScope.current)?.title ?? '';
  // Thread wie ein Chat: alt oben, neu unten (Server liefert neu zuerst)
  const ordered = [...notes].reverse();
  // mit dem eigenen Namen: alle eigenen Notizen samt den privaten (Jo, 10. Dezember 2026)
  const byLevel = !teacher && !shared && level === 'private' ? ordered.filter((n) => n.userId === me.id) : ordered;
  const q = query.trim().toLocaleLowerCase('de');
  const bySearch = q ? byLevel.filter((n) => [n.title, n.body, n.source, n.url, n.origin, n.credit, n.name].some((x) => x?.toLocaleLowerCase('de').includes(q))) : byLevel;
  const byKind = kind === 'all' ? bySearch : bySearch.filter((n) => n.kind === kind);
  const missingCount = bySearch.filter((n) => needsSource(n) && !hasSource(n)).length;
  const shown = cited === 'all' ? byKind : cited === 'with' ? byKind.filter(hasSource) : byKind.filter((n) => needsSource(n) && !hasSource(n));
  /** Auswahl oben: Art oder Quellenangabe, in einem Menü statt Reitern (Wunsch Jo, 27. Dezember 2026) */
  const filterValue = cited !== 'all' ? `c:${cited}` : `k:${kind}`;
  const setFilter = (v: string) => {
    const [t, x] = v.split(':');
    if (t === 'c') {
      setKind('all');
      setCited(x as 'with' | 'missing');
    } else {
      setCited('all');
      setKind(x as Kind | 'all');
    }
  };
  const kindsThere = new Set(byLevel.map((n) => n.kind));

  const putEdit = (n: Note) => (nd: Draft) => setEdit((cur) => (cur?.id === n.id ? { id: n.id, d: nd } : cur));
  const editorFor = (n: Note) =>
    edit && (
      <Editor
        key={n.id}
        draft={edit.d}
        setDraft={(d) => setEdit({ id: n.id, d })}
        onSave={save}
        onCancel={() => setEdit(null)}
        busy={busy}
        pageImages={() => setPageImport('')}
        pickImage={(f, d, art) => void pickImage(f, d, putEdit(n), art)}
        sounds={() => noteSounds(id)}
        fromUrl={(u, d) => void fromUrl(u, d, putEdit(n))}
        guard={editGuard}
        media={media}
        ocr={ocr}
        recognize={recognize}
      />
    );

  const addEditor = (
    <Editor
      draft={draft}
      setDraft={setDraft}
      onSave={add}
      onCancel={() => {
        attachRef.current = null;
        setAdding(false);
      }}
      busy={busy}
      adding
      pageImages={() => setPageImport('')}
      pickImage={(f, d, art) => void pickImage(f, d, setDraft, art)}
      sounds={() => noteSounds(id)}
      fromUrl={(u, d) => void fromUrl(u, d, setDraft)}
      guard={addGuard}
      media={media}
      ocr={ocr}
      recognize={recognize}
    />
  );

  /** Notiz aus „Auf Notizen verteilen“ */
  function addSplitNote(x: SplitNoteInput): Promise<Res> {
    return new Promise((resolve) => {
      if (!scope || !sock.current?.connected) return resolve({ ok: false, error: 'Keine Verbindung zum Server. Bitte kurz warten.' });
      sock.current.emit('notes:add', { projectId: id, scope, note: { ...x, visibility: levelNow() } }, (r: Res) => resolve(r));
    });
  }
  /** Text von außen, der über „Auf Notizen verteilen“ kam, ins Protokoll */
  function logSplit(text: string, noteId: number, title: string, source: string) {
    if (!rules || shared) return;
    rememberSource(id, text, { answer: 'quote', note: source });
    void post(`/api/projects/${id}/einfuegen`, { scope: rules.scope, place: `Notiz „${(title || text.split('\n')[0]).slice(0, 120)}“`, text, target: `note:${noteId}`, answer: source ? 'quote' : null, note: source.slice(0, 1000) }).catch(() => {});
  }


  // Ablegen nur für Bilder und Links von außen, nicht für eigene Karten (die gehen in die Mindmap)
  const canDrop = (e: React.DragEvent) => !!scope && !isChatDrag(e) && mayHoldImages(e.dataTransfer);


  // Auswahl der Notizen: Lehrkraft wählt die Gruppe, Lernende Privat/Gruppe/Allgemein; auf der eigenen Seite steht sie statt des Namens
  // oben links und zeigt nur den Namen, die Gruppe oder das Projekt (Jo, 10. Dezember 2026)
  const scopeSelect = teacher ? (
    <select value={scope ?? ''} onChange={(e) => doJoin(e.target.value)} aria-label="Welche Gruppe?" title="Welche Gruppe?">
      {scopes.map((x) => (
        <option key={x.scope} value={x.scope}>
          {x.title}
        </option>
      ))}
      <option value={SHARED}>{head ? project.title : 'Allgemein (alle Gruppen)'}</option>
    </select>
  ) : join && ownScope.current ? (
    <select className={head ? undefined : c.vis} value={level} onChange={(e) => chooseLevel(e.target.value as Visibility)} aria-label="Welche Notizen zeigen?" title={head ? 'Dein Name: deine eigenen Notizen, auch die privaten. Gruppe: was deine Gruppe sieht. Projekt: was für alle freigegeben ist.' : 'Privat: nur deine eigenen. Gruppe: alles deiner Gruppe. Allgemein: was die Gruppen für alle freigegeben haben.'}>
      {VIS.map((x) => (
        <option key={x.v} value={x.v}>
          {!head ? x.label : x.v === 'private' ? me.name : x.v === 'group' ? groupTitle || 'Gruppe' : project.title}
        </option>
      ))}
    </select>
  ) : null;
  // Plus oben (Wunsch Jo, 27. Dezember 2026): öffnet gleich eine neue Notiz; Foto, Bild, Ton … kommen über das Plus in der Notiz
  const insertBtn = readOnly ? null : (
    <button className={`btn icon ${adding ? 'on' : ''}`} onClick={() => openAdd()} title="Neue Notiz" aria-label="Neue Notiz">
      <Icon name="plusCircle" size={18} />
    </button>
  );

  return (
    <div
      className={`${c.wrap} ${panel ? c.panel : ''} ${dropping ? c.dropping : ''}`}
      onDragOver={(e) => {
        if (!canDrop(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        setDropping(false);
        if (!canDrop(e)) return;
        e.preventDefault();
        void takeDropped(e.dataTransfer);
      }}
      onPaste={(e) => {
        // in Eingabefeldern bleibt Einfügen Text; sonst Bilder (Bildschirmfoto, kopiertes Bild) übernehmen
        const t = e.target as HTMLElement;
        if (!scope || t.closest('input, textarea, [contenteditable="true"]')) return;
        const { images, pageLink } = imagesFrom(e.clipboardData);
        if (!images.length && !pageLink && textLength(blocksFrom(e.clipboardData.getData('text/html'), e.clipboardData.getData('text/plain'))) < 30) return;
        e.preventDefault();
        void takeDropped(e.clipboardData);
      }}
      tabIndex={-1}
    >
      {head ? (
        <>
          {head.under && scopeSelect && createPortal(scopeSelect, head.under)}
          {head.actions && scope && createPortal(insertBtn, head.actions)}
        </>
      ) : (
        <div className={c.bar}>
          {panel && <strong className={c.barTitle}>Notizen und Quellen</strong>}
          {scopeSelect}
          {!panel && title && !teacher && <span className={`muted ${c.barScope}`}>{title}</span>}
          {!panel && scope && !shared && (
            <button className={`btn ${lineView ? 'on' : ''}`} aria-pressed={lineView} onClick={() => toggleLine(!lineView)} title="Gliederung als U-Bahn-Linie rechts neben den Notizen: Notizen auf die Punkte ziehen">
              <Icon name="outline" size={14} /> Gliederung
            </button>
          )}
          <span className="grow" />
          {scope && insertBtn}
          {onClose && (
            <button className={`btn icon ${c.close}`} onClick={onClose} title="Schließen" aria-label="Notizen schließen">
              <Icon name="close" />
            </button>
          )}
        </div>
      )}
      {join && !scope ? (
        <div className={`panel ${c.notice}`}>{teacher ? 'Noch keine Gruppen.' : 'Du bist noch keiner Gruppe zugeordnet.'}</div>
      ) : (
        <div className={lineView && !panel && !shared ? c.split : c.single}>
        <div className={c.list} ref={listRef}>
          <div className={c.inner}>
            {/* Filter oben: Suche und ein Menü statt Reitern (Wunsch Jo, 27. Dezember 2026) */}
            {notes.length > 0 && (
              <div className={c.filterBar}>
                <label className={c.search}>
                  <Icon name="search" size={15} />
                  <input type="search" value={query} placeholder="Suchen" onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} aria-label="Notizen durchsuchen" />
                </label>
                <select className={`${c.filterSelect} ${filterValue !== 'k:all' ? c.filterOn : ''}`} value={filterValue} onChange={(e) => setFilter(e.target.value)} aria-label="Welche Notizen zeigen?">
                  <option value="k:all">Alle</option>
                  <optgroup label="Art">
                    {KINDS.filter((k) => kindsThere.has(k.kind) || kind === k.kind).map((k) => (
                      <option key={k.kind} value={`k:${k.kind}`}>
                        {k.plural}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Quellenangabe">
                    <option value="c:with">Mit Quellenangabe</option>
                    <option value="c:missing">Quellenangabe fehlt{missingCount ? ` (${missingCount})` : ''}</option>
                  </optgroup>
                </select>
              </div>
            )}
            {join && shown.length === 0 && (
              <p className={`muted ${c.empty}`}>
                {notes.length ? (q ? `Nichts gefunden zu „${query.trim()}“.` : 'Nichts in dieser Auswahl.') : shared ? 'Noch hat niemand etwas für alle freigegeben.' : readOnly ? 'Noch keine Notizen.' : 'Noch keine Notizen. Mit „Neue Notiz“ unten haltet ihr fest, was ihr gefunden habt.'}
              </p>
            )}
            {shown.map((n) => {
              const mine = n.userId === me.id;
              const canEdit = (teacher || mine) && !readOnly;
              if (edit?.id === n.id) return <div key={n.id} className={`${c.note} ${c.editing}`}>{editorFor(n)}</div>;
              const startEdit = () => {
                setAdding(false);
                setEdit({ id: n.id, d: toDraft(n) });
              };
              return (
                <article
                  key={n.id}
                  // Herkunft und Fundstelle wandern beim Kopieren aus der Notiz mit (lib/clip.ts)
                  data-clip={`Notiz „${(n.title || n.body.split('\n')[0] || 'Ohne Titel').slice(0, 80)}“`}
                  data-clip-source={n.source?.trim() || (n.kind === 'image' ? [n.credit, n.license, n.origin].filter(Boolean).join(', ') : n.kind === 'link' ? n.url : '') || undefined}
                  className={`${c.note} ${c[n.kind]} ${n.visibility === 'all' && !shared ? c.released : ''} ${n.visibility === 'private' ? c.private : ''} ${n.reported ? c.reported : ''}`}
                  draggable={!n.reported}
                  onDoubleClick={(e) => {
                    if (!canEdit || shared || (e.target as Element).closest('a, audio, video, select, button, input')) return;
                    window.getSelection()?.removeAllRanges();
                    startEdit();
                  }}
                  onDragStart={(e) => {
                    setChatDrag(e, { name: n.name, body: [n.title, n.body].filter(Boolean).join('\n'), note: { id: n.id, title: cardTitle(n), text: cardText(n) } });
                    // Text und Links auf Folien und ins Layout (Wunsch Jo, 1. Januar 2027), mit Quellenangabe
                    if (n.kind !== 'image') {
                      const src = n.source?.trim() || '';
                      const link = n.url || n.origin || '';
                      setTextDrag(e.dataTransfer, {
                        text: [n.title && n.body.trim() ? n.title : '', n.body.trim() || (link ? '' : n.title)].filter(Boolean).join('\n'),
                        title: n.title || undefined,
                        url: link || undefined,
                        citation: src || link ? { author: src || undefined, title: n.title || undefined, sourceUrl: link, retrievedAt: new Date(n.at).toISOString().slice(0, 10) } : undefined,
                      });
                    }
                    // Bilder auch auf Folien (Bento übernimmt Bild und Quellenangabe)
                    if (n.file && n.kind === 'image')
                      setImageDrag(e.dataTransfer, {
                        url: noteFileUrl(id, n.id, n.updatedAt),
                        alt: n.title,
                        citation: { author: [n.credit, n.license].filter(Boolean).join(', ') || undefined, title: n.title || undefined, sourceUrl: n.origin || n.url || '', retrievedAt: new Date(n.at).toISOString().slice(0, 10) },
                      });
                  }}
                  title={n.reported ? undefined : `${canEdit && !shared ? 'Doppelklick zum Bearbeiten. ' : ''}${n.kind === 'image' ? 'In die Mindmap oder auf eine Folie ziehen' : 'In die Mindmap ziehen'}`}
                >
                  <header className={c.head}>
                    <span className={c.kind}>{KINDS.find((k) => k.kind === n.kind)?.label ?? (n.kind === 'image' ? 'Bild' : n.kind)}</span>
                    {(uses[n.id] ?? []).map((u, k) => (
                      <button
                        key={k}
                        className={`${c.usePill} ${u.kind === 'praes' ? c.usePraes : c.useAusarb}`}
                        onClick={(e) => (e.stopPropagation(), goUse(u))}
                        onDoubleClick={(e) => e.stopPropagation()}
                        title={`${u.kind === 'praes' ? 'In der Präsentation' : 'In der Ausarbeitung'} ${u.where === 'text' ? 'im Text von' : 'am Punkt'} „${u.label}“. Klick springt hin.`}
                      >
                        {u.kind === 'praes' ? 'Präsentation' : 'Ausarbeitung'}
                      </button>
                    ))}
                    <span className={c.who}>
                      {n.name} · {when(n.updatedAt)}
                      {n.updatedAt > n.at + 1000 ? ' (überarbeitet)' : ''}
                    </span>
                    {canEdit && !shared ? (
                      <VisSelect small value={n.visibility} allowed={allowedFor(n)} onChange={(v) => update(n, { ...toDraft(n), visibility: v })} />
                    ) : (
                      <span className={c.visTag} title={visOf(n.visibility).long} aria-label={visOf(n.visibility).long}>
                        <Icon name={visOf(n.visibility).icon} size={14} />
                      </span>
                    )}
                    <span className={c.tools}>
                      {canEdit && !shared && (
                        <button className="btn icon" onClick={startEdit} title="Überarbeiten (oder Doppelklick auf die Notiz)" aria-label="Überarbeiten">
                          <Icon name="pen" size={15} />
                        </button>
                      )}
                      {!mine && !n.reportedByMe && (
                        <button className="btn icon" onClick={() => setReporting({ id: n.id, reason: '' })} title="Melden: Die Karte sehen dann nur noch die Lehrkraft, wer sie geschrieben hat, und du." aria-label="Melden">
                          <Icon name="flag" size={15} />
                        </button>
                      )}
                      {canEdit && (
                        <button className="btn icon" onClick={() => remove(n)} title="Löschen" aria-label="Löschen">
                          <Icon name="trash" size={15} />
                        </button>
                      )}
                    </span>
                  </header>
                  {n.reported && (
                    <div className={c.reportBox}>
                      <strong>Gemeldet.</strong>{' '}
                      {teacher ? (
                        <>
                          {n.reports?.map((r) => `${r.name}${r.reason ? ': „' + r.reason + '“' : ''}`).join('; ')}{' '}
                          <button className="btn" onClick={() => unreport(n)}>
                            Meldung aufheben
                          </button>
                        </>
                      ) : n.reportedByMe ? (
                        'Du hast diese Karte gemeldet. Die Lehrkraft schaut sie sich an.'
                      ) : (
                        'Diese Karte wurde gemeldet. Bis die Lehrkraft sie ansieht, sehen sie nur du und die Lehrkraft.'
                      )}
                    </div>
                  )}
                  {reporting?.id === n.id && (
                    <form
                      className={c.reportForm}
                      onSubmit={(e) => {
                        e.preventDefault();
                        report();
                      }}
                    >
                      <input autoFocus value={reporting.reason} maxLength={300} placeholder="Grund (freiwillig)" onChange={(e) => setReporting({ id: n.id, reason: e.target.value })} aria-label="Grund" />
                      <button type="button" className="btn" onClick={() => setReporting(null)}>
                        Abbrechen
                      </button>
                      <button className="btn primary">Melden</button>
                    </form>
                  )}
                  {n.file && (n.kind === 'link' || n.kind === 'source') && n.url && n.file.mime.startsWith('image/') ? (
                    // Vorschaubild der Seite: Klick öffnet den Link
                    <a className={c.thumbLink} href={n.url} target="_blank" rel="noopener noreferrer" title={`Seite öffnen: ${n.url}`}>
                      <img className={c.thumb} src={noteFileUrl(id, n.id, n.updatedAt)} alt="" loading="lazy" draggable={false} />
                    </a>
                  ) : (
                    n.file && n.kind !== 'image' && <Media className={c.picture} src={noteFileUrl(id, n.id, n.updatedAt)} mime={n.file.mime} kind={n.kind} title={n.title} />
                  )}
                  {n.kind === 'image' && n.file && <img className={c.picture} src={noteFileUrl(id, n.id, n.updatedAt)} alt={n.title} loading="lazy" draggable={false} />}
                  {n.title && <h3 className={c.title}>{n.title}</h3>}
                  {n.kind === 'image' && (n.credit || n.license || n.origin) && (
                    <p className={c.place}>
                      {[n.credit && `Urheber: ${n.credit}`, n.license && `Lizenz: ${n.license}`].filter(Boolean).join(' · ')}
                      {n.origin && (
                        <>
                          {n.credit || n.license ? ' · ' : ''}
                          <a href={n.origin} target="_blank" rel="noopener noreferrer">
                            {host(n.origin)}
                          </a>
                        </>
                      )}
                    </p>
                  )}
                  {n.rows && n.rows.length > 0 && <Table rows={n.rows} />}
                  {n.scan && (n.body || n.kind === 'hand') && (
                    <p className={c.scanMark} title={n.body ? 'Foto aus dem Dokumentenscanner; der Text dazu wurde abgetippt oder mit der Texterkennung gelesen und überarbeitet.' : 'Foto aus dem Dokumentenscanner'}>
                      <Icon name="scan" size={13} /> Scan – {SCRIPT_LABEL[n.scan]}
                    </p>
                  )}
                  {n.body && <p className={c.body}>{n.body}</p>}
                  {n.source && <p className={c.place}>{n.kind === 'data' ? 'Quelle' : 'Fundstelle'}: <Linked text={n.source} /></p>}
                  {n.url && n.kind !== 'image' && (
                    <a className={c.url} href={n.url} target="_blank" rel="noopener noreferrer">
                      {n.url.replace(/^https?:\/\//, '')}
                    </a>
                  )}
                </article>
              );
            })}
            {join && scope && readOnly && <p className={`muted ${c.readOnlyNote}`}>Notizen und Quellen kannst du hier nur lesen.</p>}
            {join && scope && !readOnly &&
              (adding ? (
                <div className={`${c.note} ${c.editing}`}>{addEditor}</div>
              ) : (
                <button className={`${c.addBig} ${c.addSticky}`} onClick={() => openAdd()}>
                  <span aria-hidden>+</span> Neue Notiz
                </button>
              ))}
          </div>
        </div>
        {lineView && !panel && !shared && scope && (
          <div className={c.lineCol}>
            <GliederungLive sock={sock.current} project={project} scope={scope} meId={me.id} noteInfo={(nid) => { const n = notes.find((x) => x.id === nid); return n ? { label: n.title || n.body.split('\n')[0].slice(0, 90), kind: n.kind } : undefined; }} show={show} onClose={() => toggleLine(false)} />
          </div>
        )}
        </div>
      )}
      {split && scope && (
        <NoteSplit
          projectId={id}
          scope={scope}
          blocks={split}
          limit={!shared && st.pasteOutside === 'limit' ? st.pasteThreshold : null}
          addNote={addSplitNote}
          logPaste={logSplit}
          onClose={() => setSplit(null)}
          onDone={show}
        />
      )}
      {pageImport !== null && scope && <ImageImport projectId={id} scope={scope} start={pageImport} addNote={addImageNote} onClose={() => setPageImport(null)} onDone={show} />}
      {dropping && <div className={c.dropHint}>Hier ablegen: Bilder kommen mit Urheber, Lizenz und Ursprungsseite in die Notizen, Text mit Bildern lässt sich auf mehrere Notizen verteilen.</div>}
      {toast && <div className={c.toast}>{toast}</div>}
    </div>
  );
}
