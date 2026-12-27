'use client';
/**
 * Textfeld „wie in Word“ (Wunsch Jo, 14. November 2026): fett, kursiv, Listen und Links erscheinen gleich so, wie
 * sie später zu sehen sind. Die Werkzeuge stehen als feste Leiste über dem Text oder schweben über der Markierung;
 * beides lässt sich umschalten (📌). Leise Form (`quiet`, Karten der Gliederung, Wunsch Jo vom 27. Dezember 2026): keine
 * Leiste und kein 📌; Markieren zeigt die Formate über der Markierung, ein Doppelklick die Bausteine zum Einfügen
 * (`insertMenu`) an der Stelle. Gespeichert wird weiter Markdown: für Karten lib/markdown.ts, für Lernseiten
 * lib/tufte.ts (über render/serialize).
 */
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import { htmlToMarkdown, renderMarkdown } from '@/lib/markdown';
import { deferToSource } from '@/lib/sourcePaste';
import { useKiHilfe } from './KiHilfe';
import r from './richtext.module.css';

export type Cmd = 'bold' | 'italic' | 'underline' | 'heading' | 'h2' | 'h3' | 'para' | 'ul' | 'ol' | 'quote' | 'link' | 'source';

/** Für zusätzliche Werkzeuge und Bausteine der Seite, die den Editor einbettet */
export interface EditorApi {
  /** HTML hinter der (gemerkten) Markierung einsetzen; block = als eigener Absatz nach dem aktuellen */
  insertHtml: (html: string, block?: boolean) => void;
  /** markierter Text (leer, wenn nichts markiert) */
  selectedText: () => string;
  /** nach eigener Änderung am Inhalt: Markdown neu erzeugen */
  emit: () => void;
  /** Grundform an der Schreibmarke umschalten (Überschrift, Liste, Zitat, Link …) */
  format: (cmd: Cmd) => void;
}

const exec = (cmd: string, value?: string) => document.execCommand(cmd, false, value);
const LABEL: Record<Cmd, [ReactNode, string]> = {
  bold: [<b key="b">F</b>, 'Fett (Strg+B)'],
  italic: [<i key="i">K</i>, 'Kursiv (Strg+I)'],
  underline: [<u key="u">U</u>, 'Unterstrichen (Strg+U)'],
  h2: ['Überschrift', 'Überschrift'],
  h3: ['Zwischentitel', 'Zwischenüberschrift'],
  para: ['Text', 'Normaler Absatz'],
  heading: ['Überschrift', 'Zwischenüberschrift'],
  ul: ['• Liste', 'Liste mit Punkten'],
  ol: ['1. Liste', 'Nummerierte Liste'],
  quote: ['Zitat', 'Zitat; eine Zeile „— Name“ darin nennt die Quelle'],
  link: ['Link', 'Link setzen'],
  source: ['Quelle', 'Zeile „Quelle:“ anfügen'],
};

export function RichText({
  value,
  onChange,
  onPaste,
  onImagePaste,
  max = 5000,
  label,
  render = renderMarkdown,
  serialize = htmlToMarkdown,
  tools = ['bold', 'italic', 'heading', 'ul', 'ol', 'link', 'source'],
  extraTools,
  headingTag = 'h3',
  pinKey = 'collegare-editor-leiste',
  defaultPinned = false,
  onAtom,
  placeholder = 'Schreib hier. Markiere Text, um ihn fett, kursiv oder als Liste zu setzen.',
  className = '',
  tip = true,
  bar,
  barClass = '',
  ai = true,
  quiet = false,
  insertMenu,
}: {
  value: string;
  onChange: (md: string) => void;
  /** Regeln zum Einsetzen (CardEditor); ein preventDefault dort weist das Einsetzen ab */
  onPaste?: (ev: ClipboardEvent<HTMLDivElement>) => void;
  /** eingefügtes Bild (Strg+V mit Bild in der Zwischenablage); ohne diese Angabe kommen Bilder nicht herein */
  onImagePaste?: (f: Blob, api: EditorApi) => void;
  max?: number;
  label: string;
  render?: (md: string) => string;
  serialize?: (root: Node) => string;
  tools?: Cmd[];
  extraTools?: (api: EditorApi) => ReactNode;
  headingTag?: 'h2' | 'h3';
  /** Merkt sich je Einsatzort, ob die Leiste fest steht */
  pinKey?: string;
  defaultPinned?: boolean;
  /** Antippen eines Bausteins (Randnotiz, Bild, Worterklärung …) */
  onAtom?: (el: HTMLElement, api: EditorApi) => void;
  placeholder?: string;
  className?: string;
  /** Hinweis unter dem Feld; aus, wo die Erklärung im ⓘ der Kopfzeile steht */
  tip?: boolean;
  /** Leiste fest vorgeben (Ausarbeitung: mitlaufender Kopf, solange man im Eintrag schreibt); dann kein 📌 und kein schwebendes Menü */
  bar?: boolean;
  barClass?: string;
  /** KI-Hilfe (Schreiben für Lehrkräfte, Sprachrichtigkeit), soweit im Projekt freigegeben */
  ai?: boolean;
  /** ohne Leiste: Formate nur über der Markierung, kein 📌, kein Hinweis darunter */
  quiet?: boolean;
  /** Inhalt des Menüs, das ein Doppelklick an der Stelle öffnet (Einfügen); close schließt es */
  insertMenu?: (api: EditorApi, close: () => void) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const emitted = useRef<string | null>(null);
  const saved = useRef<Range | null>(null);
  const [pinnedState, setPinned] = useState(defaultPinned);
  const fixed = !quiet && bar !== undefined;
  const pinned = quiet ? false : fixed ? !!bar : pinnedState;
  const [ins, setIns] = useState<{ left: number; top: number; below: boolean } | null>(null);
  const insBox = useRef<HTMLDivElement>(null);
  const [float, setFloat] = useState<{ left: number; top: number; below: boolean } | null>(null);
  const [linkAsk, setLinkAsk] = useState<string | null>(null);
  const floatBox = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<Record<string, boolean>>({});
  const [tooLong, setTooLong] = useState(false);

  useEffect(() => {
    try {
      const v = localStorage.getItem(pinKey);
      if (v !== null) setPinned(v === '1');
    } catch {
      /* ohne Speicher: Voreinstellung */
    }
  }, [pinKey]);

  // Wert von außen (erstes Öffnen, Word-Übernahme, „Zuschreibung anfügen“ …) in das Feld übernehmen
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || value === emitted.current) return;
    const first = emitted.current === null;
    el.innerHTML = render(value);
    emitted.current = value;
    // nur wer gerade in diesem Feld schreibt, bekommt die Schreibmarke ans Ende (neuer Stand von anderen stiehlt keinen Fokus)
    if (!first && document.activeElement === el) caretToEnd(el);
  }, [value, render]);

  function emit() {
    const el = box.current;
    if (!el) return;
    const md = serialize(el);
    setTooLong(md.length > max);
    emitted.current = md.slice(0, max);
    onChange(emitted.current);
  }

  function caretToEnd(el: HTMLElement) {
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }

  // Werkzeuge über der Markierung mitführen
  useEffect(() => {
    const onSel = () => {
      const el = box.current;
      // Eingabe in der Leiste selbst (z. B. Bildadresse im Bild-Menü): Leiste bleibt stehen
      if (floatBox.current?.contains(document.activeElement) || insBox.current?.contains(document.activeElement)) return;
      const sel = getSelection();
      if (!el || !sel || !sel.rangeCount || !el.contains(sel.anchorNode)) {
        if (linkAsk === null) setFloat(null);
        return;
      }
      saved.current = sel.getRangeAt(0).cloneRange();
      setActive({ bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), underline: document.queryCommandState('underline'), ul: document.queryCommandState('insertUnorderedList'), ol: document.queryCommandState('insertOrderedList') });
      if (sel.isCollapsed) {
        if (linkAsk === null) setFloat(null);
        return;
      }
      // wer markiert, will formatieren: das Einfügemenü geht zu
      setIns(null);
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (!rect.width && !rect.height) return;
      // am Handy liegt das Menü des Systems über der Markierung, unseres darunter
      const below = matchMedia('(pointer: coarse)').matches || rect.top < (quiet ? 230 : 110);
      const left = Math.min(Math.max(rect.left + rect.width / 2, 170), innerWidth - 170);
      setFloat({ left, top: below ? rect.bottom + 8 : rect.top - 8, below });
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, [linkAsk, quiet]);

  // Einfügemenü: schließt mit Esc, einem Klick daneben oder wenn man weiterschreibt
  useEffect(() => {
    if (!ins) return;
    const down = (e: PointerEvent) => !insBox.current?.contains(e.target as Node) && setIns(null);
    const key = (e: KeyboardEvent) => {
      if (insBox.current?.contains(document.activeElement)) {
        if (e.key === 'Escape') (setIns(null), restore());
        return;
      }
      if (e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Meta' && e.key !== 'Alt') setIns(null);
    };
    addEventListener('pointerdown', down, true);
    addEventListener('keydown', key, true);
    return () => {
      removeEventListener('pointerdown', down, true);
      removeEventListener('keydown', key, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ins]);

  /** Doppelklick: statt das Wort zu markieren, die Schreibmarke an die Stelle setzen und die Bausteine zeigen */
  function openInsert(ev: React.MouseEvent<HTMLDivElement>) {
    if (!insertMenu || !box.current) return;
    if ((ev.target as HTMLElement).closest('[contenteditable="false"], .ed-gloss')) return;
    const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
    let range: Range | null = null;
    const pos = doc.caretPositionFromPoint?.(ev.clientX, ev.clientY);
    if (pos) {
      range = document.createRange();
      range.setStart(pos.offsetNode, pos.offset);
    } else range = document.caretRangeFromPoint?.(ev.clientX, ev.clientY) ?? null;
    const sel = getSelection();
    if (range && box.current.contains(range.startContainer)) {
      range.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(range);
      saved.current = range.cloneRange();
    } else sel?.collapseToEnd();
    setFloat(null);
    // unter der Stelle, damit sich das Menü nach unten aufklappen kann; nur ganz unten im Fenster darüber
    const below = ev.clientY < innerHeight - 340;
    setIns({ left: Math.min(Math.max(ev.clientX, 190), innerWidth - 190), top: below ? ev.clientY + 14 : ev.clientY - 10, below });
  }

  function restore() {
    const el = box.current;
    if (!el) return;
    el.focus();
    const sel = getSelection();
    if (saved.current && el.contains(saved.current.startContainer)) {
      sel?.removeAllRanges();
      sel?.addRange(saved.current);
    } else caretToEnd(el);
  }

  const ki = useKiHilfe({ el: () => box.current, range: () => saved.current, emit: () => emit() });

  const api: EditorApi = {
    insertHtml: (html, block = false) => {
      const el = box.current;
      if (!el) return;
      restore();
      const sel = getSelection();
      const range = sel?.rangeCount ? sel.getRangeAt(0) : document.createRange();
      if (!el.contains(range.startContainer)) {
        range.selectNodeContents(el);
      }
      // Markiertes bleibt stehen, der Baustein kommt dahinter
      range.collapse(false);
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      const last = tpl.content.lastChild;
      if (!last) return;
      if (block) {
        let top: Node | null = range.startContainer;
        while (top && top.parentNode !== el) top = top.parentNode;
        if (top) el.insertBefore(tpl.content, top.nextSibling);
        else el.appendChild(tpl.content);
        if (!last.nextSibling) el.appendChild(Object.assign(document.createElement('p'), { innerHTML: '<br>' }));
      } else range.insertNode(tpl.content);
      const after = document.createRange();
      after.setStartAfter(last);
      after.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(after);
      emit();
    },
    selectedText: () => (saved.current && !saved.current.collapsed ? saved.current.toString() : ''),
    emit,
    format: (cmd) => run(cmd),
  };

  function blockOf(): HTMLElement | null {
    const n = getSelection()?.anchorNode ?? null;
    const el = n instanceof HTMLElement ? n : (n?.parentElement ?? null);
    return el?.closest('h2,h3,h4,blockquote,p,div,li') as HTMLElement | null;
  }

  function run(cmd: Cmd) {
    const el = box.current;
    if (!el) return;
    if (document.activeElement !== el) restore();
    exec('defaultParagraphSeparator', 'p');
    if (cmd === 'bold' || cmd === 'italic' || cmd === 'underline') exec(cmd);
    else if (cmd === 'h2' || cmd === 'h3') exec('formatBlock', cmd);
    else if (cmd === 'para') exec('formatBlock', 'p');
    else if (cmd === 'ul') exec('insertUnorderedList');
    else if (cmd === 'ol') exec('insertOrderedList');
    else if (cmd === 'heading') exec('formatBlock', /^H[2-4]$/.test(blockOf()?.tagName ?? '') ? 'p' : headingTag);
    else if (cmd === 'quote') exec('formatBlock', blockOf()?.closest('blockquote') ? 'p' : 'blockquote');
    else if (cmd === 'link') {
      setLinkAsk('https://');
      return;
    } else if (cmd === 'source') {
      caretToEnd(el);
      exec('insertHTML', `<p class="md-source">Quelle:&nbsp;</p>`);
    }
    emit();
  }

  function setLink(url: string) {
    restore();
    if (/^https?:\/\/\S+\.\S+/.test(url)) {
      const sel = getSelection();
      if (sel && sel.isCollapsed) exec('insertHTML', `<a href="${url.replace(/"/g, '%22')}">${url.replace(/[<>&]/g, '')}</a>`);
      else exec('createLink', url);
      emit();
    }
    setLinkAsk(null);
  }

  function paste(ev: ClipboardEvent<HTMLDivElement>) {
    const img = onImagePaste ? [...ev.clipboardData.files].find((f) => f.type.startsWith('image/')) : undefined;
    if (img && onImagePaste) {
      ev.preventDefault();
      onImagePaste(img, api);
      return;
    }
    onPaste?.(ev);
    if (ev.defaultPrevented) return;
    // Text von außen: erst die Quelle (lib/sourcePaste.ts), der Wächter setzt danach reinen Text ein
    if (deferToSource(ev.nativeEvent)) return;
    // nur reiner Text: Formatierung und HTML von außen kommen nie herein
    ev.preventDefault();
    const text = ev.clipboardData.getData('text/plain');
    if (text) exec('insertText', text);
    emit();
  }

  function togglePin() {
    const v = !pinned;
    setPinned(v);
    setFloat(null);
    try {
      localStorage.setItem(pinKey, v ? '1' : '0');
    } catch {
      /* egal */
    }
  }

  const buttons = (
    <>
      {tools.map((c) => (
        <button key={c} type="button" className={`btn ${active[c] ? 'on' : ''}`} onClick={() => run(c)} title={LABEL[c][1]} aria-pressed={c in active ? !!active[c] : undefined}>
          {LABEL[c][0]}
        </button>
      ))}
      {extraTools?.(api)}
      {ai && ki.buttons()}
    </>
  );
  const linkForm = linkAsk !== null && (
    <form
      className={r.link}
      onSubmit={(ev) => {
        ev.preventDefault();
        setLink(linkAsk.trim());
      }}
    >
      <input autoFocus value={linkAsk} onChange={(ev) => setLinkAsk(ev.target.value)} aria-label="Adresse des Links" onKeyDown={(ev) => ev.key === 'Escape' && (ev.stopPropagation(), setLinkAsk(null), restore())} />
      <button type="submit" className="btn primary">
        Setzen
      </button>
      <button type="button" className="btn" onClick={() => (setLinkAsk(null), restore())}>
        Abbrechen
      </button>
    </form>
  );
  // Knöpfe nehmen der Markierung nicht den Fokus
  const keepFocus = (ev: React.MouseEvent) => (ev.target as Element).closest('button, label.btn') && ev.preventDefault();

  return (
    <div className={`${r.wrap} ${className}`}>
      {pinned && (
        <div className={`${r.bar} ${barClass}`} role="toolbar" aria-label="Auszeichnen" onMouseDown={keepFocus}>
          {buttons}
          <span className="grow" />
          {!fixed && (
            <button type="button" className="btn on" onClick={togglePin} title="Leiste lösen">
              📌
            </button>
          )}
        </div>
      )}
      {pinned && linkForm}
      <div
        ref={box}
        className={r.box}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-placeholder={placeholder}
        onInput={emit}
        onPaste={paste}
        onDoubleClick={quiet ? openInsert : undefined}
        onFocus={() => exec('defaultParagraphSeparator', 'p')}
        onClick={(ev) => {
          const atom = (ev.target as HTMLElement).closest('[contenteditable="false"], .ed-gloss') as HTMLElement | null;
          if (atom && box.current?.contains(atom) && onAtom) onAtom(atom, api);
        }}
      />
      {tooLong && <div className={r.long}>Der Text ist länger als {max} Zeichen; das Ende wird nicht gespeichert.</div>}
      {!pinned && !fixed && (float || linkAsk !== null) && (
        <div ref={floatBox} className={`${r.float} ${float?.below ? r.below : ''}`} style={float ? { left: float.left, top: float.top } : undefined} role="toolbar" aria-label="Auszeichnen" onMouseDown={keepFocus}>
          {linkAsk !== null ? (
            linkForm
          ) : (
            <>
              {buttons}
              {!quiet && (
                <button type="button" className="btn" onClick={togglePin} title="Leiste anheften">
                  📌
                </button>
              )}
            </>
          )}
        </div>
      )}
      {ins && insertMenu && (
        <div ref={insBox} className={`${r.insert} ${ins.below ? r.below : ''}`} style={{ left: ins.left, top: ins.top }} role="menu" aria-label="Einfügen" onMouseDown={keepFocus}>
          {insertMenu(api, () => setIns(null))}
        </div>
      )}
      {ki.panel}
      {ai && ki.available && !pinned && !fixed && !quiet && <div className={r.kiRow}>{ki.buttons()}</div>}
      {tip && !quiet && !fixed && !pinned && !float && linkAsk === null && <div className={r.tip}>Text markieren, dann erscheinen die Werkzeuge darüber. 📌 heftet sie als Leiste an.</div>}
    </div>
  );
}
