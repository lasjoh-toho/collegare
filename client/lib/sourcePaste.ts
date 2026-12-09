/**
 * Text von außen nur mit Quellenangabe (Wunsch Jo, 9. Dezember 2026): „Text in alle Editoren nur mit Quellenangabe
 * einfügen, es sei denn, er wurde vorher aus Collegare kopiert; Texte mit Quellenangabe behalten diese auch beim
 * Kopieren.“
 *
 * Ein Wächter für alle Eingabefelder der Projektseiten (ProjectShell): Einsetzen und Hineinziehen von Text, der keine
 * Herkunftsmarke aus diesem Projekt trägt (lib/clip.ts), hält er an und fragt nach der Quelle (SourceAsk). Erst mit
 * Angabe kommt der Text an die Stelle, an der die Schreibmarke stand; Text und Quelle gehen ins Protokoll
 * „Arbeitsprozess“ und wandern beim Weiterkopieren mit. Text aus dem Projekt geht ohne Frage hinein; trägt er eine
 * Quelle, hält ein Eintrag (origin carry) sie auch beim neuen Ziel fest.
 *
 * Felder mit eigenem Wächter (lib/usePasteGuard.ts: Karten, Notizen) hängen Ziel und Ort an das Ereignis
 * (GUARD_KEY); dann schreibt der eigene Wächter das Protokoll. Frei bleiben einzelne Wörter und Adressen, Felder für
 * Adressen, Zahlen, Passwörter und alles in [data-paste-free] (etwa das Feld für die Quelle selbst).
 */
import { post } from './api';
import { clipOrigin, rememberSource, type ClipSource } from './clip';

export const GUARD_KEY = '__collegarePaste';

/** was ein eigener Wächter an das Ereignis hängt */
export interface GuardHook {
  place: string;
  target: string;
  /** Text kam mit Quelle hinein (von außen nach der Frage oder aus dem Projekt mit Quelle) */
  sourced: (text: string, source: ClipSource, carried: boolean) => void;
}

export interface SourceRequest {
  text: string;
  place: string;
}

export interface SourceWatch {
  projectId: number;
  /** Bereich fürs Protokoll (Gruppe, eigene Seite, Test der Lehrkraft); null = nur fragen, nicht protokollieren */
  scope: string | null;
  /** Frage zeigen; null = abgebrochen */
  ask: (r: SourceRequest) => Promise<ClipSource | null>;
  /** Hinweis, wenn der Text nicht mehr an seine Stelle kann */
  notify: (msg: string) => void;
}

type Editable = HTMLInputElement | HTMLTextAreaElement | HTMLElement;
const TEXT_INPUTS = new Set(['', 'text', 'search']);

/** Eingabefeld oder bearbeitbarer Bereich, in den eingesetzt wird; null = kein Text-Editor */
function editableOf(t: EventTarget | null): Editable | null {
  const el = t instanceof Element ? t : t instanceof Node ? t.parentElement : null;
  if (!el || el.closest('[data-paste-free]')) return null;
  const f = el.closest('input, textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]') as Editable | null;
  if (!f) return null;
  if (f instanceof HTMLInputElement && !TEXT_INPUTS.has(f.type)) return null;
  if ((f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement) && (f.readOnly || f.disabled)) return null;
  return f;
}

/** ein Wort, ein Name, eine Adresse: braucht keine Quelle */
export const isTrivial = (text: string) => {
  const t = text.trim();
  return !/\s/.test(t) && (t.length <= 40 || /^https?:\/\/\S+$/i.test(t));
};

/** Stelle merken, an der eingesetzt werden soll */
function caretOf(el: Editable): () => boolean {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const a = el.selectionStart ?? el.value.length;
    const b = el.selectionEnd ?? a;
    return () => {
      el.focus();
      el.setSelectionRange(a, b);
      return true;
    };
  }
  const sel = getSelection();
  const range = sel && sel.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer) ? sel.getRangeAt(0).cloneRange() : null;
  return () => {
    el.focus();
    const s = getSelection();
    if (!s) return false;
    s.removeAllRanges();
    if (range) s.addRange(range);
    else {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      s.addRange(r);
    }
    return true;
  };
}

/** Text an der gemerkten Stelle einsetzen, so dass React und Rückgängig ihn sehen */
function insertAt(el: Editable, restore: () => boolean, text: string): boolean {
  if (!el.isConnected || !restore()) return false;
  if (document.execCommand('insertText', false, text)) return true;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.setRangeText(text, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  return false;
}

function placeOf(el: Editable): string {
  const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
  const host = el.closest('[data-clip]')?.getAttribute('data-clip') || '';
  return [host, label].filter(Boolean).join(' · ').slice(0, 300) || document.title.slice(0, 300) || 'Collegare';
}

/** Projekt des eingeschalteten Wächters (null = keiner, z. B. außerhalb der Projektseiten) */
let active: number | null = null;

/** Ist der Wächter eingeschaltet? Sonst fragen die eigenen Wächter wie früher selbst. */
export const sourceWatchOn = () => active !== null;

/**
 * Für Editoren, die das Einsetzen selbst übernehmen (RichText setzt nur reinen Text ein): Braucht dieser Text eine
 * Quelle, lässt der Editor das Ereignis los und der Wächter fragt (true). Ohne Wächter oder bei Text aus dem Projekt
 * false.
 */
export function deferToSource(ev: ClipboardEvent): boolean {
  if (active === null || !ev.clipboardData || !editableOf(ev.target)) return false;
  const text = ev.clipboardData.getData('text/plain');
  if (!text.trim() || isTrivial(text)) return false;
  return !clipOrigin(ev.clipboardData, active, text);
}

/** Wächter einschalten; gibt die Aufräumfunktion zurück */
export function watchPaste(w: SourceWatch): () => void {
  active = w.projectId;
  function log(text: string, source: ClipSource, carried: boolean, place: string) {
    if (!w.scope) return;
    void post(`/api/projects/${w.projectId}/einfuegen`, { scope: w.scope, place: place.slice(0, 300), text, target: '', answer: source.answer, note: source.note.slice(0, 1000), carried }).catch(() => {});
  }

  function handle(ev: ClipboardEvent | DragEvent, data: DataTransfer | null) {
    if (ev.defaultPrevented || !data) return;
    const el = editableOf(ev.target);
    if (!el) return;
    const text = data.getData('text/plain');
    if (!text.trim() || isTrivial(text)) return;
    const hook = (ev as unknown as Record<string, GuardHook | undefined>)[GUARD_KEY];
    const mark = clipOrigin(data, w.projectId, text);
    if (mark) {
      // aus dem Projekt: geht hinein; eine Quelle wandert mit
      if (mark.source) {
        rememberSource(w.projectId, text, mark.source);
        // erst nachdem der Browser den Text eingesetzt hat (der Editor hat ihn dann schon in seinem Zustand)
        const src = mark.source;
        if (hook) setTimeout(() => hook.sourced(text, src, true), 0);
        else log(text, mark.source, true, placeOf(el));
      }
      return;
    }
    ev.preventDefault();
    const restore = caretOf(el);
    const place = hook?.place || placeOf(el);
    void w.ask({ text, place }).then((source) => {
      if (!source) return;
      rememberSource(w.projectId, text, source);
      const done = insertAt(el, restore, text);
      if (hook) setTimeout(() => hook.sourced(text, source, false), 0);
      else log(text, source, false, place);
      if (!done) {
        // Feld ist inzwischen zu (z. B. Titel direkt in der Mindmap): Text mit Marke in die Zwischenablage
        localStorage.setItem('collegare-clip', JSON.stringify({ projectId: w.projectId, text, from: 'Quellenangabe', by: '', at: Date.now(), source }));
        void navigator.clipboard?.writeText(text).catch(() => {});
        w.notify('Das Feld war schon zu. Der Text liegt mit Quelle in der Zwischenablage: Feld öffnen und noch einmal einfügen.');
      }
    });
  }

  const onPaste = (e: ClipboardEvent) => handle(e, e.clipboardData);
  // Text aus einem anderen Fenster hineinziehen ist auch Einsetzen; Ziehen innerhalb der Seite nicht
  let inside = false;
  const onStart = () => (inside = true);
  const onEnd = () => (inside = false);
  const onDrop = (e: DragEvent) => {
    if (inside || [...(e.dataTransfer?.types ?? [])].includes('Files')) return;
    handle(e, e.dataTransfer);
  };
  document.addEventListener('paste', onPaste);
  document.addEventListener('drop', onDrop);
  document.addEventListener('dragstart', onStart, true);
  document.addEventListener('dragend', onEnd, true);
  return () => {
    if (active === w.projectId) active = null;
    document.removeEventListener('paste', onPaste);
    document.removeEventListener('drop', onDrop);
    document.removeEventListener('dragstart', onStart, true);
    document.removeEventListener('dragend', onEnd, true);
  };
}
