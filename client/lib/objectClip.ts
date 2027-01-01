/**
 * Kopieren, Ausschneiden und Einfügen von Objekten in den eigenen Editoren (Wunsch Jo, 1. Januar 2027: „Strg+C sollte
 * das jeweils aktive Objekt oder den jeweils markierten Text (im Zweifelsfall mit Bildern u. a. Materialien) in die
 * Zwischenablage kopieren, auch Strg+X und Strg+V sollten funktionieren“).
 *
 * Regel: Ist Text markiert oder steht die Schreibmarke in einem Feld, kopiert der Browser wie gewohnt (Text, beim
 * Markieren auf der Seite mit Bildern). Sonst kopiert Strg+C das gewählte Objekt des Editors (Baustein, Rahmen, Karte,
 * Aufgabe …). In die Zwischenablage gehen dann drei Fassungen:
 * - das Objekt selbst (eigenes Format, zusätzlich in localStorage, weil manche Browser eigene Formate verwerfen),
 * - lesbarer Text,
 * - HTML mit Bildern, damit Einfügen in Word, E-Mail oder andere Programme Text und Bilder bringt.
 * Strg+V setzt Objekte aus Collegare wieder ein, im selben Editor genau so, in einem anderen so gut es geht (Text und
 * Bilder). Text von außen bleibt Sache der Felder und der Quellenangabe (lib/sourcePaste.ts).
 *
 * Es gilt immer der zuletzt geöffnete Editor (z. B. die Infografik über dem Arbeitsblatt).
 */
import { markCopied } from './clip';

export const OBJ_MIME = 'application/x-collegare-objekte';
const KEY = 'collegare-objekte';

export interface ObjImage {
  src: string;
  /** Höhe durch Breite */
  ar?: number;
}
export interface ObjPayload {
  /** Editor, aus dem die Objekte stammen: 'blatt', 'layout', 'mindmap', 'uebung', 'infografik' */
  kind: string;
  items: unknown[];
  /** lesbarer Text für andere Programme und für Editoren anderer Art */
  text: string;
  /** HTML für andere Programme (mit Bildern) */
  html?: string;
  images?: ObjImage[];
  /** Herkunft für die Herkunftsmarke, z. B. „Arbeitsblatt“ */
  from?: string;
}
export interface ObjClip extends ObjPayload {
  app: 'collegare';
  at: number;
}

export interface ObjEditor {
  kind: string;
  /** darf der Editor gerade kopieren/einsetzen (Schreibrecht für Ausschneiden/Einfügen prüft der Editor selbst) */
  active?: () => boolean;
  /** gewähltes Objekt als Inhalt, null: nichts gewählt */
  copy: () => ObjPayload | null;
  /** gewähltes Objekt entfernen (Ausschneiden); fehlt: kein Ausschneiden */
  cut?: () => void;
  /** Objekte einsetzen; true: erledigt */
  paste?: (c: ObjClip) => boolean;
  /**
   * Gehört das Feld mit der Schreibmarke zum gewählten Objekt (z. B. Text eines Bausteins, direkt auf der Seite
   * bearbeitet)? Dann gelten Strg+C/X für das ganze Objekt, solange nichts markiert ist, und Strg+V setzt kopierte
   * Objekte dahinter ein.
   */
  owns?: (el: Element) => boolean;
}

// ---------------------------------------------------------------- Zwischenablage schreiben und lesen

let pending: ObjClip | null = null;

function store(c: ObjClip) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    // zu groß (Bilder) oder privates Fenster: ohne Bilder versuchen
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...c, html: undefined }));
    } catch {
      /* dann nur die Zwischenablage */
    }
  }
}

function fill(data: DataTransfer, c: ObjClip) {
  data.setData('text/plain', c.text);
  if (c.html) data.setData('text/html', c.html);
  try {
    data.setData(OBJ_MIME, JSON.stringify(c));
  } catch {
    /* eigenes Format nicht erlaubt: localStorage genügt */
  }
}

const onCopyEvent = (e: ClipboardEvent) => {
  if (!pending || !e.clipboardData) return;
  fill(e.clipboardData, pending);
  e.preventDefault();
  e.stopImmediatePropagation();
  pending = null;
};

/** Objekte in die Zwischenablage legen (aus einem Tastendruck oder Klick heraus) */
export function writeObjects(p: ObjPayload): void {
  const c: ObjClip = { ...p, app: 'collegare', at: Date.now() };
  store(c);
  if (c.text.trim()) markCopied(c.text, p.from ?? 'Collegare');
  pending = c;
  let ok = false;
  try {
    document.addEventListener('copy', onCopyEvent, true);
    ok = document.execCommand('copy') && !pending;
  } catch {
    ok = false;
  } finally {
    document.removeEventListener('copy', onCopyEvent, true);
  }
  pending = null;
  if (ok) return;
  // ohne Kopierbefehl: Text und HTML über die neue Schnittstelle, das Objekt bleibt in localStorage
  try {
    const parts: Record<string, Blob> = { 'text/plain': new Blob([c.text], { type: 'text/plain' }) };
    if (c.html) parts['text/html'] = new Blob([c.html], { type: 'text/html' });
    void navigator.clipboard?.write([new ClipboardItem(parts)]).catch(() => navigator.clipboard?.writeText(c.text).catch(() => {}));
  } catch {
    void navigator.clipboard?.writeText(c.text).catch(() => {});
  }
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Objekte aus der Zwischenablage (eigenes Format, sonst localStorage, wenn der Text noch derselbe ist) */
export function readObjects(data: DataTransfer | null): ObjClip | null {
  let raw = '';
  try {
    raw = data?.getData(OBJ_MIME) ?? '';
  } catch {
    raw = '';
  }
  if (raw) {
    try {
      const c = JSON.parse(raw) as ObjClip;
      if (c?.app === 'collegare') return c;
    } catch {
      /* kaputt */
    }
  }
  const local = readLocal();
  if (!local) return null;
  // Der Browser hat das eigene Format verworfen: nur nehmen, wenn nichts anderes kopiert wurde
  const text = data?.getData('text/plain') ?? '';
  const files = data?.files?.length ?? 0;
  if (files || (text && norm(text) !== norm(local.text))) return null;
  return local;
}

function readLocal(): ObjClip | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ObjClip | null;
    return c?.app === 'collegare' ? c : null;
  } catch {
    return null;
  }
}

/** Liegen Objekte aus Collegare in der Zwischenablage? (für andere Einsetz-Handler, die dann schweigen) */
export const hasObjects = (data: DataTransfer | null) => !!readObjects(data);

// ---------------------------------------------------------------- Editoren anmelden

const stack: { ed: () => ObjEditor }[] = [];

const FIELD = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';

/**
 * Kopiert der Browser selbst? Ja, wenn Text markiert ist oder die Schreibmarke in einem Feld steht, das nicht zum
 * gewählten Objekt gehört.
 */
function nativeText(t: EventTarget | null, ed: ObjEditor | null): boolean {
  const el = t as HTMLElement | null;
  const field = el?.closest?.(FIELD) as HTMLElement | null;
  if (field && (field.tagName === 'INPUT' || field.tagName === 'TEXTAREA')) {
    const f = field as HTMLInputElement;
    if (typeof f.selectionStart === 'number' && f.selectionStart !== f.selectionEnd) return true;
  }
  const s = getSelection();
  if (s && !s.isCollapsed && s.toString().trim()) return true;
  if (!field) return false;
  return !ed?.owns?.(field);
}
/** Schreibmarke in einem Feld (auch einem, das zum Objekt gehört) */
const inField = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.(FIELD);

function top(): ObjEditor | null {
  const e = stack[stack.length - 1]?.ed();
  if (!e || (e.active && !e.active())) return null;
  return e;
}

let waitPaste: ReturnType<typeof setTimeout> | null = null;

function onKey(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.defaultPrevented) return;
  const k = e.key.toLowerCase();
  if (k !== 'c' && k !== 'x' && k !== 'v') return;
  const ed = top();
  if (!ed || nativeText(e.target, ed)) return;
  if (k === 'v') {
    // Einsetzen kommt über das paste-Ereignis; bleibt es aus (Safari ohne Eingabefeld), aus localStorage
    if (!ed.paste || inField(e.target)) return;
    if (waitPaste) clearTimeout(waitPaste);
    waitPaste = setTimeout(() => {
      waitPaste = null;
      const c = readLocal();
      if (c && Date.now() - c.at < 3600_000) ed.paste?.(c);
    }, 250);
    return;
  }
  if (k === 'x' && !ed.cut) return;
  const p = ed.copy();
  if (!p) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  writeObjects(p);
  if (k === 'x') ed.cut?.();
}

function onPaste(e: ClipboardEvent) {
  if (waitPaste) (clearTimeout(waitPaste), (waitPaste = null));
  const ed = top();
  if (!ed?.paste || nativeText(e.target, ed)) return;
  const c = readObjects(e.clipboardData);
  if (!c) return;
  if (ed.paste(c)) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}

let installed = false;
function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  // Erfassungsphase: vor den Tastenkürzeln und Einsetz-Handlern der Editoren
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('paste', onPaste, true);
}

/** Editor anmelden; gibt die Abmeldung zurück. ed wird bei jedem Tastendruck neu gelesen (aktueller Zustand). */
export function registerObjectClip(ed: () => ObjEditor): () => void {
  install();
  const entry = { ed };
  stack.push(entry);
  return () => {
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
  };
}

// ---------------------------------------------------------------- Hilfen für die Inhalte

/**
 * HTML und Text aus den gezeichneten Elementen eines Objekts: Bilder mit voller Adresse, Bedienknöpfe und
 * Markierungen des Editors fallen weg. Bilder aus data:-Adressen bleiben, wie sie sind.
 */
export function fromElements(els: Element[], drop = ''): { html: string; text: string; images: ObjImage[] } {
  const box = document.createElement('div');
  const images: ObjImage[] = [];
  const texts: string[] = [];
  for (const el of els) {
    const c = el.cloneNode(true) as HTMLElement;
    c.querySelectorAll(`button, input, select, textarea, [data-ui], [aria-hidden="true"]${drop ? ', ' + drop : ''}`).forEach((x) => x.remove());
    c.querySelectorAll('[contenteditable]').forEach((x) => x.removeAttribute('contenteditable'));
    const live = [...el.querySelectorAll('img')];
    c.querySelectorAll('img').forEach((im, i) => {
      const src = live[i]?.currentSrc || live[i]?.src || im.getAttribute('src') || '';
      if (!src) return;
      im.setAttribute('src', src);
      const w = live[i]?.naturalWidth;
      images.push({ src, ...(w ? { ar: live[i].naturalHeight / w } : {}) });
    });
    box.appendChild(c);
  }
  // Text aus der bereinigten Kopie; innerText braucht ein Element im Dokument (unsichtbar, ohne Einfluss auf die Seite)
  box.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;white-space:normal';
  document.body.appendChild(box);
  for (const c of box.children) texts.push(((c as HTMLElement).innerText ?? c.textContent ?? '').trim());
  box.remove();
  box.removeAttribute('style');
  return { html: `<div>${box.innerHTML}</div>`, text: texts.filter(Boolean).join('\n\n'), images };
}

/** Text in Absätze als einfaches HTML */
export function textHtml(text: string, images: ObjImage[] = []): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const paras = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`);
  const imgs = images.map((im) => `<p><img src="${im.src.replace(/"/g, '%22')}" alt=""></p>`);
  return `<div>${[...paras, ...imgs].join('')}</div>`;
}

/** alle Kennungen in einem kopierten Objekt neu vergeben (gleiche alte Kennung → gleiche neue) */
export function freshIds<T>(x: T, mk: () => string, keys: string[] = ['id']): T {
  const map = new Map<string, string>();
  return JSON.parse(JSON.stringify(x), (k, v) => {
    if (keys.includes(k) && typeof v === 'string') {
      if (!map.has(v)) map.set(v, mk());
      return map.get(v);
    }
    return v;
  }) as T;
}

// ---------------------------------------------------------------- Kontextmenü (components/ContextMenu.tsx)

/** Ist gerade Text markiert (auf der Seite oder in einem Feld)? */
export function textMarked(): boolean {
  const a = document.activeElement as HTMLInputElement | null;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && typeof a.selectionStart === 'number' && a.selectionStart !== a.selectionEnd) return true;
  const s = getSelection();
  return !!s && !s.isCollapsed && !!s.toString().trim();
}

/** Kopieren/Ausschneiden aus dem Menü: markierter Text wie mit Strg+C, sonst das gewählte Objekt des Editors */
export function menuCopy(cut: boolean): boolean {
  if (textMarked()) {
    try {
      return document.execCommand(cut ? 'cut' : 'copy');
    } catch {
      return false;
    }
  }
  const ed = top();
  const p = ed?.copy();
  if (!ed || !p) return false;
  writeObjects(p);
  if (cut) ed.cut?.();
  return true;
}

/** Kann der Editor gerade etwas aus dem Menü einsetzen? (kopierte Objekte aus Collegare in dieser Sitzung des Browsers) */
export const menuCanPaste = () => !!top()?.paste && !!readLocal();

/**
 * Einsetzen aus dem Menü: Objekte aus Collegare. Liest die Zwischenablage, wenn der Browser es erlaubt, damit nach
 * einem Kopieren anderswo nichts Altes hereinkommt; ohne Erlaubnis das zuletzt in Collegare Kopierte.
 */
export async function menuPaste(): Promise<'ok' | 'none' | 'text'> {
  const ed = top();
  const local = readLocal();
  if (!ed?.paste || !local) return 'none';
  try {
    const text = await navigator.clipboard.readText();
    if (text && norm(text) !== norm(local.text)) return 'text';
  } catch {
    /* keine Erlaubnis: zuletzt Kopiertes nehmen */
  }
  return ed.paste(local) ? 'ok' : 'none';
}

/** zuletzt angemeldeter Editor, z. B. für Einträge des Menüs */
export const activeEditor = () => top();
