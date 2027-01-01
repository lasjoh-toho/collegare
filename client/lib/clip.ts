/**
 * Herkunftsmarke in der Zwischenablage (Konzept 6.1, 8d.3): Was innerhalb von Collegare kopiert wird, trägt eine Marke
 * mit Projekt, Herkunft (z. B. Karte „Ursachen“), Person und Zeit. Beim Einsetzen erkennt der Karten-Editor daran, dass
 * der Text aus dem Projekt stammt, und bietet die Zuschreibung an. Die Marke steht zusätzlich in localStorage, weil
 * manche Browser (besonders mobil) eigene Formate in der Zwischenablage verwerfen.
 *
 * Quellen wandern mit (Wunsch Jo, 9. Dezember 2026): Text von außen geht nur mit Quellenangabe hinein
 * (lib/sourcePaste.ts). Wer solchen Text in Collegare weiterkopiert, nimmt die Quelle in der Marke mit. Die Quelle
 * kommt aus dem Element (data-clip-source, z. B. Fundstelle einer Notiz) oder aus der Liste der Texte, die im Projekt
 * mit Quellenangabe eingesetzt wurden (Server: /einfuegen/quellen, dazu was in dieser Sitzung dazukam).
 */
export const CLIP_MIME = 'application/x-collegare';
const KEY = 'collegare-clip';

export interface ClipMark {
  projectId: number;
  text: string;
  /** Herkunft, z. B. Karte „Ursachen“ */
  from: string;
  by: string;
  at: number;
  /** Quellenangabe, die mit dem Text wandert */
  source?: ClipSource;
}

export type SourceAnswer = 'quote' | 'draft' | 'ai' | 'other';
export interface ClipSource {
  answer: SourceAnswer;
  note: string;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Kopierter Text aus Eingabefeldern oder aus der Seite */
function selectedText(target: EventTarget | null): string {
  const el = target as HTMLInputElement | HTMLTextAreaElement | null;
  if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') && typeof el.selectionStart === 'number') {
    return el.value.slice(el.selectionStart, el.selectionEnd ?? el.selectionStart);
  }
  return window.getSelection()?.toString() ?? '';
}

/** Texte, die in diesem Projekt mit Quellenangabe eingesetzt wurden (je Projekt, neueste zuerst) */
const cited = new Map<number, { text: string; source: ClipSource }[]>();
const MIN_MATCH = 12;

/** Liste vom Server holen (beim Öffnen einer Projektseite) */
export async function loadSources(projectId: number, fetchItems: () => Promise<{ items: { text: string; answer: SourceAnswer; note: string }[] }>) {
  try {
    const r = await fetchItems();
    const mine = cited.get(projectId) ?? [];
    const known = new Set(mine.map((x) => norm(x.text)));
    cited.set(projectId, [...mine, ...r.items.filter((x) => !known.has(norm(x.text))).map((x) => ({ text: norm(x.text), source: { answer: x.answer, note: x.note } }))]);
  } catch {
    /* ohne Liste wandern nur Quellen aus dieser Sitzung mit */
  }
}

/** eingesetzten Text mit seiner Quelle merken, damit sie beim Weiterkopieren mitgeht */
export function rememberSource(projectId: number, text: string, source: ClipSource) {
  const t = norm(text);
  if (t.length < MIN_MATCH || !source.note.trim()) return;
  const list = (cited.get(projectId) ?? []).filter((x) => x.text !== t);
  list.unshift({ text: t, source });
  cited.set(projectId, list.slice(0, 500));
}

/** Quelle zu kopiertem Text: Teil eines Texts mit Quellenangabe oder ein solcher Text ganz darin */
export function sourceOf(projectId: number, text: string): ClipSource | null {
  const t = norm(text);
  if (t.length < MIN_MATCH) return null;
  for (const x of cited.get(projectId) ?? []) if (x.text.includes(t) || (x.text.length >= 40 && t.includes(x.text))) return x.source;
  return null;
}

/** data-clip-source: reine Angabe („Schulbuch S. 42“) oder JSON {answer, note} */
function hostSource(el: Element | null): ClipSource | null {
  const raw = el?.closest?.('[data-clip-source]')?.getAttribute('data-clip-source')?.trim();
  if (!raw) return null;
  if (raw.startsWith('{')) {
    try {
      const s = JSON.parse(raw) as ClipSource;
      if (s.note?.trim()) return { answer: s.answer || 'quote', note: s.note };
    } catch {
      /* dann als Text */
    }
  }
  return { answer: 'quote', note: raw };
}

/** Projekt und Person der offenen Projektseite (für Objekte, die lib/objectClip.ts kopiert) */
let current: { projectId: number; by: string } | null = null;

/** Text, den ein Editor als Objekt kopiert, als Collegare-Text markieren (dann fragt das Einsetzen nicht nach der Quelle) */
export function markCopied(text: string, from: string) {
  if (!current) return;
  const source = sourceOf(current.projectId, text);
  const mark: ClipMark = { projectId: current.projectId, text, from, by: current.by, at: Date.now(), ...(source ? { source } : {}) };
  try {
    localStorage.setItem(KEY, JSON.stringify(mark));
  } catch {
    /* privates Fenster */
  }
}

/** Kopieren in der Projektoberfläche mit Marke versehen; gibt die Aufräumfunktion zurück. */
export function watchCopy(projectId: number, by: string): () => void {
  current = { projectId, by };
  const onCopy = (e: ClipboardEvent) => {
    const text = selectedText(e.target);
    if (!text.trim()) return;
    const el = e.target as Element | null;
    // Auswahl im Text der Seite: das Ereignis kommt vom body, die Auswahl sagt, woher
    const node = el?.closest?.('input, textarea') ? el : (window.getSelection()?.anchorNode ?? null);
    const at = (node && (node.nodeType === 1 ? (node as Element) : node.parentElement)) || el;
    const host = at?.closest?.('[data-clip]') ?? el?.closest?.('[data-clip]');
    const source = sourceOf(projectId, text) ?? hostSource(at);
    const mark: ClipMark = { projectId, text, from: host?.getAttribute('data-clip') || 'Collegare', by, at: Date.now(), ...(source ? { source } : {}) };
    try {
      e.clipboardData?.setData(CLIP_MIME, JSON.stringify(mark));
    } catch {
      /* Format nicht erlaubt: localStorage genügt */
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(mark));
    } catch {
      /* privates Fenster */
    }
  };
  document.addEventListener('copy', onCopy, true);
  document.addEventListener('cut', onCopy, true);
  return () => {
    document.removeEventListener('copy', onCopy, true);
    document.removeEventListener('cut', onCopy, true);
  };
}

/**
 * Kopieren in einem eingebetteten Werkzeug derselben Herkunft (Folien, Pinnwand) markieren (Wunsch Jo, 1. Januar
 * 2027): Die Werkzeuge füllen die Zwischenablage oft selbst; gelesen wird danach, auf der Ebene des Fensters.
 */
export function watchCopyIn(doc: Document): () => void {
  const win = doc.defaultView;
  if (!win) return () => {};
  const on = (e: ClipboardEvent) => {
    if (!current) return;
    let text = '';
    try {
      text = e.clipboardData?.getData('text/plain') ?? '';
    } catch {
      /* nicht lesbar */
    }
    if (!text) {
      const a = doc.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
      text = a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT') && typeof a.selectionStart === 'number' ? a.value.slice(a.selectionStart, a.selectionEnd ?? a.selectionStart) : (doc.getSelection()?.toString() ?? '');
    }
    if (text.trim()) markCopied(text, doc.title || 'Werkzeug');
  };
  win.addEventListener('copy', on);
  win.addEventListener('cut', on);
  return () => {
    win.removeEventListener('copy', on);
    win.removeEventListener('cut', on);
  };
}

/** Stammt der eingesetzte Text aus diesem Projekt? Dann die Marke, sonst null. */
export function clipOrigin(data: DataTransfer | null, projectId: number, text: string): ClipMark | null {
  const candidates: string[] = [];
  try {
    const raw = data?.getData(CLIP_MIME);
    if (raw) candidates.push(raw);
  } catch {
    /* ignorieren */
  }
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) candidates.push(raw);
  } catch {
    /* ignorieren */
  }
  for (const raw of candidates) {
    try {
      const m = JSON.parse(raw) as ClipMark;
      if (m.projectId === projectId && norm(m.text) === norm(text)) return m;
    } catch {
      /* kaputte Marke */
    }
  }
  return null;
}
