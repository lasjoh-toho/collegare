'use client';

/*
 * Übernehmen auf die andere Seite einer Karte (Jo, 27. Dezember 2026): Klick auf den Knubbel klappt die bestehende
 * Seite auf; dort markiert man Stellen (Klick = ganzes Stück, noch ein Klick = weg, Wischen = Teil, Wischen in eine
 * Markierung hinein = sie wächst). Die leere Seite füllt sich dabei von oben nach unten, jede Markierung eine Zeile mit
 * ihrer Formatierung. Erst „Übernehmen“ legt die neue Seite an.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { editToTufte, tufteToEdit } from '@/lib/tufteEdit';
import { LINE_LABEL, type LineKind } from '@/lib/lines';
import r from './richtext.module.css';
import g from './gliederung.module.css';

/** eine Markierung: Stück Nummer block, Zeichen start bis end (end = null: das ganze Stück) */
export interface TakeMark {
  block: number;
  start: number;
  end: number | null;
}

/** Stücke einer Seite: Absätze, Überschriften, Zitate, Bilder; bei Listen jeder Punkt einzeln */
function blocksOf(root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const el of Array.from(root.children) as HTMLElement[]) {
    if (el.tagName === 'UL' || el.tagName === 'OL') out.push(...(Array.from(el.children) as HTMLElement[]));
    else out.push(el);
  }
  return out;
}

/** Zeichenstelle im Stück → Knoten und Versatz */
function pointAt(block: HTMLElement, at: number): [Node, number] {
  const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  let left = at;
  let last: Node | null = null;
  while ((n = walk.nextNode())) {
    const len = n.textContent?.length ?? 0;
    if (left <= len) return [n, left];
    left -= len;
    last = n;
  }
  return last ? [last, last.textContent?.length ?? 0] : [block, block.childNodes.length];
}

const offsetIn = (block: HTMLElement, node: Node, off: number) => {
  const rg = document.createRange();
  rg.setStart(block, 0);
  rg.setEnd(node, off);
  return rg.toString().length;
};

function rangeOf(block: HTMLElement, m: TakeMark): Range {
  const rg = document.createRange();
  if (m.end === null) {
    rg.selectNodeContents(block);
    return rg;
  }
  const [a, ao] = pointAt(block, m.start);
  const [b, bo] = pointAt(block, m.end);
  rg.setStart(a, ao);
  rg.setEnd(b, bo);
  return rg;
}

/** eine Markierung als Text der Karte, mit ihrer Formatierung */
function markText(block: HTMLElement, m: TakeMark): string {
  const box = document.createElement('div');
  const shell = block.cloneNode(m.end === null) as HTMLElement;
  if (m.end !== null) shell.appendChild(rangeOf(block, m).cloneContents());
  if (block.tagName === 'LI') {
    const list = block.parentElement!.cloneNode(false) as HTMLElement;
    list.appendChild(shell);
    box.appendChild(list);
  } else box.appendChild(shell);
  return editToTufte(box).trim();
}

export const takeText = (body: string, marks: TakeMark[]) => {
  const root = document.createElement('div');
  root.innerHTML = tufteToEdit(body);
  const blocks = blocksOf(root);
  return marks
    .filter((m) => blocks[m.block])
    .map((m) => markText(blocks[m.block], m))
    .filter(Boolean)
    .join('\n\n');
};

/** bestehende Seite zum Markieren (nur lesen) */
export function TakeSource({ body, title, marks, onMarks }: { body: string; title: string; marks: TakeMark[]; onMarks: (m: TakeMark[]) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const html = useMemo(() => tufteToEdit(body), [body]);
  const down = useRef<{ x: number; y: number } | null>(null);

  // Markierungen zeigen, ohne den Text anzufassen (CSS Custom Highlight)
  useLayoutEffect(() => {
    const root = box.current;
    const hl = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const H = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (!root || !hl || !H) return;
    const blocks = blocksOf(root);
    hl.set('cg-take', new H(...marks.filter((m) => blocks[m.block]).map((m) => rangeOf(blocks[m.block], m))));
    root.querySelectorAll('[data-take]').forEach((el) => el.removeAttribute('data-take'));
    for (const m of marks) if (m.end === null && blocks[m.block] && !blocks[m.block].textContent?.trim()) blocks[m.block].setAttribute('data-take', '');
    return () => void hl.delete('cg-take');
  }, [marks, html]);

  const pick = (e: React.MouseEvent) => {
    const root = box.current;
    const start = down.current;
    down.current = null;
    if (!root || !start) return;
    const blocks = blocksOf(root);
    const sel = getSelection();
    const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4;
    if (!moved || !sel || sel.isCollapsed || !sel.rangeCount) {
      // Klick: ganzes Stück an oder aus
      const b = blocks.findIndex((el) => el.contains(e.target as Node));
      if (b < 0) return;
      onMarks(marks.some((m) => m.block === b) ? marks.filter((m) => m.block !== b) : [...marks, { block: b, start: 0, end: null }]);
      return;
    }
    // Wischen: Teil je berührtem Stück; reicht es in eine Markierung hinein, wächst diese
    const rg = sel.getRangeAt(0);
    let next = [...marks];
    blocks.forEach((el, b) => {
      if (!rg.intersectsNode(el)) return;
      const len = el.textContent?.length ?? 0;
      const s = el.contains(rg.startContainer) ? offsetIn(el, rg.startContainer, rg.startOffset) : 0;
      const t = el.contains(rg.endContainer) ? offsetIn(el, rg.endContainer, rg.endOffset) : len;
      if (t <= s) return;
      const hit = next.findIndex((m) => m.block === b && (m.end === null || (s <= m.end && t >= m.start)));
      if (hit < 0) return void next.push(s === 0 && t >= len ? { block: b, start: 0, end: null } : { block: b, start: s, end: t });
      const m = next[hit];
      if (m.end === null) return;
      const a = Math.min(m.start, s);
      const z = Math.max(m.end, t);
      next[hit] = a === 0 && z >= len ? { block: b, start: 0, end: null } : { block: b, start: a, end: z };
      // weitere Markierungen, die jetzt darin liegen, gehen in ihr auf
      next = next.filter((o, i) => i === hit || o.block !== b || o.end === null || o.end < next[hit].start || (next[hit].end !== null && o.start > next[hit].end!));
    });
    sel.removeAllRanges();
    onMarks(next);
  };

  return (
    <article className={g.takeCard}>
      {/* Farbe der Markierungen; als Zeichenkette, weil der CSS-Baukasten ::highlight() noch nicht liest */}
      <style>{'::highlight(cg-take){background-color:rgba(255,216,77,.7)}'}</style>
      <h3 className={g.takeTitle}>{title}</h3>
      {body.trim() ? (
        <div
          ref={box}
          className={`${r.box} ${g.takeBox}`}
          onMouseDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
          onMouseUp={pick}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <p className="muted">Diese Seite hat noch keinen Text.</p>
      )}
    </article>
  );
}

/** leere Seite: Vorschau der Übernahme und die Frage, was übernommen wird */
export function TakeTarget({
  kind,
  body,
  marks,
  onMarks,
  allMarks,
  onTake,
  onTitles,
  onCancel,
}: {
  kind: LineKind;
  body: string;
  marks: TakeMark[];
  onMarks: (m: TakeMark[]) => void;
  allMarks: () => TakeMark[];
  onTake: (text: string) => void;
  onTitles: () => void;
  onCancel: () => void;
}) {
  const [html, setHtml] = useState('');
  useEffect(() => setHtml(tufteToEdit(takeText(body, marks))), [body, marks]);
  return (
    <article className={`${g.takeCard} ${g.takeTarget}`}>
      <p className={g.takeAsk}>Was soll in die {LINE_LABEL[kind]}? Markiere drüben die Stellen.</p>
      <div className={g.takeQuick}>
        <button type="button" className="btn" onClick={() => onMarks(allMarks())}>
          Alles
        </button>
        <button type="button" className="btn" onClick={onTitles}>
          Nur Titel und Überschriften
        </button>
        {marks.length > 0 && (
          <button type="button" className="btn" onClick={() => onMarks([])}>
            Markierungen aufheben
          </button>
        )}
      </div>
      {marks.length > 0 && <div className={`${r.box} ${g.takeBox} ${g.takePreview}`} dangerouslySetInnerHTML={{ __html: html }} />}
      <div className={g.takeBtns}>
        <button type="button" className="btn primary" disabled={!marks.length} onClick={() => onTake(takeText(body, marks))}>
          Übernehmen
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Abbrechen
        </button>
      </div>
    </article>
  );
}

/** alle Stücke einer Seite als Markierungen */
export const allOf = (body: string): TakeMark[] => {
  const root = document.createElement('div');
  root.innerHTML = tufteToEdit(body);
  return blocksOf(root).map((_, block) => ({ block, start: 0, end: null }));
};
