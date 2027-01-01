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
import { clipOrigin, rememberSource, watchCopyIn, type ClipSource } from './clip';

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

const isField = (el: Element): el is HTMLInputElement | HTMLTextAreaElement => el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';

/** Eingabefeld oder bearbeitbarer Bereich, in den eingesetzt wird; null = kein Text-Editor. Ohne instanceof, weil
 * die Felder auch in eingebetteten Werkzeugen (eigenes Fenster) liegen. */
function editableOf(t: EventTarget | null): Editable | null {
  const n = t as Node | null;
  const el = !n || typeof n.nodeType !== 'number' ? null : n.nodeType === 1 ? (n as Element) : n.parentElement;
  if (!el || el.closest('[data-paste-free]')) return null;
  const f = el.closest('input, textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]') as Editable | null;
  if (!f) return null;
  if (f.tagName === 'INPUT' && !TEXT_INPUTS.has((f as HTMLInputElement).type)) return null;
  if (isField(f) && (f.readOnly || f.disabled)) return null;
  return f;
}

/** ein Wort, ein Name, eine Adresse: braucht keine Quelle */
export const isTrivial = (text: string) => {
  const t = text.trim();
  return !/\s/.test(t) && (t.length <= 40 || /^https?:\/\/\S+$/i.test(t));
};

/** Stelle merken, an der eingesetzt werden soll */
function caretOf(el: Editable): () => boolean {
  if (isField(el)) {
    const a = el.selectionStart ?? el.value.length;
    const b = el.selectionEnd ?? a;
    return () => {
      el.focus();
      el.setSelectionRange(a, b);
      return true;
    };
  }
  const doc = el.ownerDocument;
  const sel = doc.getSelection();
  const range = sel && sel.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer) ? sel.getRangeAt(0).cloneRange() : null;
  return () => {
    el.focus();
    const s = doc.getSelection();
    if (!s) return false;
    s.removeAllRanges();
    if (range) s.addRange(range);
    else {
      const r = doc.createRange();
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
  if (el.ownerDocument.execCommand('insertText', false, text)) return true;
  if (isField(el)) {
    el.setRangeText(text, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  return false;
}

function placeOf(el: Editable): string {
  const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
  const host = el.closest('[data-clip]')?.getAttribute('data-clip') || '';
  return [host, label].filter(Boolean).join(' · ').slice(0, 300) || el.ownerDocument.title.slice(0, 300) || document.title.slice(0, 300) || 'Collegare';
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

  /** gerade weitergereichtes Einsetzen (nach der Frage): nicht noch einmal anhalten */
  let passing = false;

  /**
   * tool = Ereignis aus einem eingebetteten Werkzeug (Folien, Pinnwand). Dort fragt der Wächter auch, wenn kein
   * Textfeld den Text bekommt (das Werkzeug legt dann selbst ein Objekt an), und reicht das Einsetzen danach an das
   * Werkzeug weiter.
   */
  function handle(ev: ClipboardEvent | DragEvent, data: DataTransfer | null, tool = false) {
    if (passing || ev.defaultPrevented || !data) return;
    const el = editableOf(ev.target);
    // ohne Textfeld nur, wenn das Werkzeug selbst ein Objekt anlegt; ein kopiertes Bild nimmt es mit eigener Herkunft
    if (!el && (!tool || [...data.types].includes('Files'))) return;
    const text = data.getData('text/plain');
    if (!text.trim() || isTrivial(text)) return;
    // eigene Objekte der Werkzeuge (Bento kopiert Folien und Elemente als JSON)
    if (tool && /^\s*\{[\s\S]*"__bento"\s*:/.test(text)) return;
    const hook = (ev as unknown as Record<string, GuardHook | undefined>)[GUARD_KEY];
    const mark = clipOrigin(data, w.projectId, text);
    const where = el ? placeOf(el) : (ev.target as Node | null)?.ownerDocument?.title || 'Werkzeug';
    if (mark) {
      // aus dem Projekt: geht hinein; eine Quelle wandert mit
      if (mark.source) {
        rememberSource(w.projectId, text, mark.source);
        // erst nachdem der Browser den Text eingesetzt hat (der Editor hat ihn dann schon in seinem Zustand)
        const src = mark.source;
        if (hook) setTimeout(() => hook.sourced(text, src, true), 0);
        else log(text, mark.source, true, where);
      }
      return;
    }
    ev.preventDefault();
    if (tool) ev.stopImmediatePropagation();
    const restore = el ? caretOf(el) : null;
    const place = hook?.place || where;
    // für das Weiterreichen an das Werkzeug: Inhalt jetzt sichern (die Zwischenablage des Ereignisses verfällt)
    const kept: [string, string][] = [];
    for (const type of data.types) if (type !== 'Files') kept.push([type, data.getData(type)]);
    const target = ev.target as EventTarget;
    const kind = ev.type;
    const pos = 'clientX' in ev ? { clientX: ev.clientX, clientY: ev.clientY, screenX: ev.screenX, screenY: ev.screenY } : {};
    void w.ask({ text, place }).then((source) => {
      if (!source) return;
      rememberSource(w.projectId, text, source);
      let done = false;
      if (el && restore) done = insertAt(el, restore, text);
      else if (tool) done = handOn(target, kind, kept, pos);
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

  /** Einsetzen an das Werkzeug weiterreichen, mit demselben Inhalt wie vorher */
  function handOn(target: EventTarget, kind: string, kept: [string, string][], pos: object): boolean {
    const node = target as Node;
    if (!node.isConnected) return false;
    const win = node.ownerDocument?.defaultView as (Window & typeof globalThis) | null;
    if (!win) return false;
    try {
      const dt = new win.DataTransfer();
      for (const [type, v] of kept) dt.setData(type, v);
      passing = true;
      const ev =
        kind === 'drop'
          ? new win.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, ...pos })
          : new win.ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
      target.dispatchEvent(ev);
      return true;
    } catch {
      return false;
    } finally {
      passing = false;
    }
  }

  const onPaste = (e: ClipboardEvent) => handle(e, e.clipboardData);
  // Text aus einem anderen Fenster hineinziehen ist auch Einsetzen; Ziehen innerhalb der Seite nicht
  let inside = false;
  const onStart = () => (inside = true);
  const onEnd = () => (inside = false);
  const dropOk = (e: DragEvent) => !inside && ![...(e.dataTransfer?.types ?? [])].some((t) => t === 'Files' || t.startsWith('application/x-bento') || t === 'application/x-collegare');
  const onDrop = (e: DragEvent) => {
    if (dropOk(e)) handle(e, e.dataTransfer);
  };
  document.addEventListener('paste', onPaste);
  document.addEventListener('drop', onDrop);
  document.addEventListener('dragstart', onStart, true);
  document.addEventListener('dragend', onEnd, true);

  // eingebettete Werkzeuge derselben Herkunft (Wunsch Jo, 1. Januar 2027: „in allen Werkzeugen, also Pinnwand,
  // Folien, Layout …“). Layout und die übrigen Editoren liegen schon in der Seite; Folien (Bento) und Pinnwand in
  // einem iframe. Dort hört der Wächter vor dem Werkzeug zu (Einfangphase am Fenster).
  const hooked = new WeakSet<Document>();
  const cleanups: (() => void)[] = [];
  function hookDoc(doc: Document, objects: boolean) {
    if (hooked.has(doc) || !doc.defaultView) return;
    hooked.add(doc);
    const win = doc.defaultView;
    // objects: das Werkzeug macht aus eingesetztem Text ohne Textfeld ein eigenes Objekt (Folien)
    const p = (e: ClipboardEvent) => handle(e, e.clipboardData, objects);
    const d = (e: DragEvent) => {
      if (dropOk(e)) handle(e, e.dataTransfer, false);
    };
    win.addEventListener('paste', p, true);
    win.addEventListener('drop', d, true);
    win.addEventListener('dragstart', onStart, true);
    win.addEventListener('dragend', onEnd, true);
    const unCopy = watchCopyIn(doc);
    const mo = watchFrames(doc);
    cleanups.push(() => {
      win.removeEventListener('paste', p, true);
      win.removeEventListener('drop', d, true);
      win.removeEventListener('dragstart', onStart, true);
      win.removeEventListener('dragend', onEnd, true);
      unCopy();
      mo?.disconnect();
    });
  }
  // Folien kommen von /api/documents/<id>/bento, die Pinnwand von /pinnwand/
  const TOOLS = /\/(bento|pinnwand)(\/|$)/;
  function hookFrame(f: HTMLIFrameElement) {
    const tryHook = () => {
      try {
        const doc = f.contentDocument;
        const m = doc?.defaultView ? TOOLS.exec(doc.defaultView.location.pathname) : null;
        if (doc && m) hookDoc(doc, m[1] === 'bento');
      } catch {
        /* andere Herkunft */
      }
    };
    f.addEventListener('load', tryHook);
    tryHook();
  }
  function watchFrames(doc: Document): MutationObserver | null {
    doc.querySelectorAll('iframe').forEach((f) => hookFrame(f as HTMLIFrameElement));
    if (!doc.body) return null;
    const mo = new MutationObserver((list) => {
      for (const m of list)
        m.addedNodes.forEach((n) => {
          if (n.nodeType !== 1) return;
          const el = n as Element;
          if (el.tagName === 'IFRAME') hookFrame(el as HTMLIFrameElement);
          else el.querySelectorAll?.('iframe').forEach((f) => hookFrame(f as HTMLIFrameElement));
        });
    });
    mo.observe(doc.body, { childList: true, subtree: true });
    return mo;
  }
  const topMo = watchFrames(document);

  return () => {
    if (active === w.projectId) active = null;
    document.removeEventListener('paste', onPaste);
    document.removeEventListener('drop', onDrop);
    document.removeEventListener('dragstart', onStart, true);
    document.removeEventListener('dragend', onEnd, true);
    topMo?.disconnect();
    cleanups.forEach((c) => c());
  };
}
