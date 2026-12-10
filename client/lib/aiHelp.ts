/**
 * KI-Hilfe beim Schreiben (Wunsch Jo, 10. Dezember 2026): Die Projektseite (ProjectShell) fragt einmal, was hier
 * geht, und stellt es den Editoren bereit. Lehrkräfte: Texte erstellen und überarbeiten, wenn eine Karte „Texte“
 * eingerichtet ist und die Administration es erlaubt. Sprachrichtigkeit: für Lernende nur mit Erlaubnis von
 * Administration und Lehrkraft.
 *
 * Dazu die Brücke zwischen Text im Editor und Zeichenpositionen: Der Server bekommt reinen Text und nennt Stellen
 * als Positionen darin; textOf() baut den Text aus dem Editor und merkt sich, welcher Textknoten wohin gehört.
 */
import { createContext, useContext } from 'react';

export interface AiHelp {
  projectId: number;
  /** Lehrkraft: mit KI schreiben und überarbeiten */
  write: boolean;
  /** Sprachrichtigkeit prüfen */
  spelling: boolean;
  /** Verbesserung zeigen (Lehrkräfte immer, Lernende nach Einstellung) */
  fix: boolean;
  teacher: boolean;
}

export const AiHelpContext = createContext<AiHelp | null>(null);
export const useAiHelp = () => useContext(AiHelpContext);

/** Ein Editor, auf dem die KI-Hilfe arbeitet */
export interface AiTarget {
  el: () => HTMLElement | null;
  /** zuletzt gemerkte Markierung im Editor */
  range: () => Range | null;
  /** nach einer Änderung: Inhalt speichern */
  emit: () => void;
  /** mehrere Absätze erlaubt (einzeilige Felder bekommen Leerzeichen statt Umbrüchen) */
  multiline?: boolean;
}

export const SPELL_LABEL: Record<string, string> = { R: 'Rechtschreibung', Z: 'Zeichensetzung', Gr: 'Grammatik' };

const BLOCK = /^(P|DIV|H[1-6]|LI|BLOCKQUOTE|UL|OL|TR|FIGURE|SECTION|PRE)$/;

export interface TextMap {
  text: string;
  /** Textknoten mit ihrem Anfang im Text */
  nodes: { node: Text; at: number }[];
}

/** Text des Editors wie gelesen: Absätze mit Zeilenumbruch, Bausteine (Randnotizen, Bilder) bleiben draußen */
export function textOf(root: HTMLElement): TextMap {
  if (root instanceof HTMLTextAreaElement || root instanceof HTMLInputElement) return { text: root.value, nodes: [] };
  let text = '';
  const nodes: TextMap['nodes'] = [];
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n as Text;
      nodes.push({ node: t, at: text.length });
      text += t.data;
      return;
    }
    if (!(n instanceof HTMLElement)) return;
    if (n !== root && n.getAttribute('contenteditable') === 'false') return;
    if (n.tagName === 'BR') {
      text += '\n';
      return;
    }
    const block = n !== root && BLOCK.test(n.tagName);
    if (block && text && !text.endsWith('\n')) text += '\n';
    n.childNodes.forEach(walk);
    if (block && text && !text.endsWith('\n')) text += '\n';
  };
  walk(root);
  return { text, nodes };
}

/** Position im Text → Stelle im Editor */
function pointAt(map: TextMap, pos: number, end: boolean): [Text, number] | null {
  let best: TextMap['nodes'][number] | null = null;
  for (const x of map.nodes) {
    const len = x.node.data.length;
    if (pos >= x.at && (end ? pos <= x.at + len : pos < x.at + len)) return [x.node, pos - x.at];
    if (x.at <= pos) best = x;
  }
  return best ? [best.node, best.node.data.length] : null;
}

export function rangeAt(map: TextMap, start: number, end: number): Range | null {
  const a = pointAt(map, start, false);
  const b = pointAt(map, end, true);
  if (!a || !b) return null;
  const r = document.createRange();
  r.setStart(a[0], a[1]);
  r.setEnd(b[0], b[1]);
  return r;
}

/** Markierung (Range) → Positionen im Text */
export function offsetsOf(map: TextMap, range: Range): [number, number] | null {
  const pos = (node: Node, off: number) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const x = map.nodes.find((n) => n.node === node);
      return x ? x.at + off : null;
    }
    // Element: erster Textknoten ab dieser Stelle
    const at = document.createRange();
    at.setStart(node, off);
    at.collapse(true);
    for (const x of map.nodes) if (at.comparePoint(x.node, 0) >= 0) return x.at;
    return map.text.length;
  };
  const a = pos(range.startContainer, range.startOffset);
  const b = pos(range.endContainer, range.endOffset);
  return a === null || b === null ? null : [a, b];
}

/** Text in den Editor setzen: an der Markierung (ersetzen) oder dahinter; Absätze im formatierten Editor als <p> */
export function insertAt(target: AiTarget, range: Range, text: string, mode: 'replace' | 'after') {
  const el = target.el();
  if (!el) return;
  el.focus();
  const sel = getSelection();
  const r = range.cloneRange();
  if (mode === 'after') r.collapse(false);
  sel?.removeAllRanges();
  sel?.addRange(r);
  const t = target.multiline === false ? text.replace(/\s*\n+\s*/g, ' ') : text;
  const paras = t.split(/\n{2,}/);
  if (el.isContentEditable && paras.length > 1) {
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
    document.execCommand('insertHTML', false, paras.map((p) => `<p>${esc(p)}</p>`).join(''));
  } else {
    document.execCommand('insertText', false, mode === 'after' && el.isContentEditable ? ' ' + t : t);
  }
  target.emit();
}
