/**
 * Tabulatoren im Layout-Editor (Wunsch Jo, 23. Dezember 2026: das Lineal für Tabs nutzen).
 *
 * In der Geschichte steht ein Tabulator als Zeichen „\t“. Beim Setzen wird daraus ein leerer
 * `<span class="ly-tab">`, dessen Breite bis zum nächsten Tabstopp reicht. Tabstopps gehören zum Absatz:
 * `data-tabs="20;45r;60c"` (mm ab linkem Rand der Spalte; ohne Zusatz links, c zentriert, r rechts).
 * Ohne eigene Stopps gilt alle 12,5 mm ein linker Stopp.
 */
import { MM } from './layoutFlow';

export type TabStop = { mm: number; t: 'l' | 'c' | 'r' };
export const TAB_DEFAULT = 12.5;

export function parseTabs(v: string | null | undefined): TabStop[] {
  if (!v) return [];
  return v
    .split(';')
    .map((x) => {
      const m = /^([\d.]+)([lcr]?)$/.exec(x.trim());
      return m ? { mm: Number(m[1]), t: ((m[2] || 'l') as TabStop['t']) } : null;
    })
    .filter((x): x is TabStop => !!x && Number.isFinite(x.mm))
    .sort((a, b) => a.mm - b.mm);
}

export function formatTabs(stops: TabStop[]): string {
  return [...stops]
    .sort((a, b) => a.mm - b.mm)
    .map((s) => `${Math.round(s.mm * 10) / 10}${s.t === 'l' ? '' : s.t}`)
    .join(';');
}

/** Tabulatorzeichen in Textknoten durch leere Platzhalter ersetzen */
export function wrapTabs(root: HTMLElement) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const hits: Text[] = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue?.includes('\t')) hits.push(n as Text);
  for (const t of hits) {
    const parts = (t.nodeValue ?? '').split('\t');
    const frag = document.createDocumentFragment();
    parts.forEach((p, i) => {
      if (i) frag.appendChild(tabSpan());
      if (p) frag.appendChild(document.createTextNode(p));
    });
    t.replaceWith(frag);
  }
}

export function tabSpan(): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = 'ly-tab';
  s.contentEditable = 'false';
  return s;
}

/** Platzhalter wieder zu Tabulatorzeichen (für die gespeicherte Geschichte) */
export function unwrapTabs(root: HTMLElement) {
  root.querySelectorAll('span.ly-tab').forEach((s) => s.replaceWith(document.createTextNode('\t')));
}

/** Absatz, zu dem ein Knoten gehört (direktes Kind der Spalte) */
export function blockOf(root: HTMLElement, n: Node | null): HTMLElement | null {
  let x: Node | null = n;
  while (x && x.parentNode !== root) x = x.parentNode;
  return x && x.nodeType === 1 ? (x as HTMLElement) : null;
}

/** Breiten aller Tabulatoren in root setzen (der Reihe nach, damit jeder die vorigen schon sieht) */
export function layoutTabs(root: HTMLElement) {
  const spans = Array.from(root.querySelectorAll<HTMLElement>('span.ly-tab'));
  if (!spans.length) return;
  const byBlock = new Map<HTMLElement, HTMLElement[]>();
  for (const s of spans) {
    const b = blockOf(root, s) ?? root;
    (byBlock.get(b) ?? byBlock.set(b, []).get(b)!).push(s);
  }
  // Stopps zählen ab dem linken Rand der Spalte (wie das Lineal), nicht ab einem eingerückten Absatz
  const rb = root.getBoundingClientRect();
  const scale = root.offsetWidth ? rb.width / root.offsetWidth : 1;
  const k = MM * scale;
  const rcs = getComputedStyle(root);
  const left = rb.left + (parseFloat(rcs.paddingLeft) || 0) * scale;
  const width = (rb.width - ((parseFloat(rcs.paddingLeft) || 0) + (parseFloat(rcs.paddingRight) || 0)) * scale) / k;
  for (const [b, list] of byBlock) {
    const stops = parseTabs(b.getAttribute('data-tabs'));
    for (const s of list) s.style.width = '0';
    list.forEach((s) => {
      const x = (s.getBoundingClientRect().left - left) / k;
      let stop = stops.find((t) => t.mm > x + 0.2);
      if (!stop) {
        const last = stops.length ? stops[stops.length - 1].mm : 0;
        stop = { mm: Math.max(last, Math.floor(x / TAB_DEFAULT) * TAB_DEFAULT) + TAB_DEFAULT, t: 'l' };
        while (stop.mm <= x + 0.2) stop.mm += TAB_DEFAULT;
      }
      let w = stop.mm - x;
      if (stop.t !== 'l') {
        // Text bis zum nächsten Tabulator oder Absatzende
        // Text bis zum nächsten Tabulator, Zeilenumbruch oder Absatzende
        const r = document.createRange();
        r.setStartAfter(s);
        const w2 = document.createTreeWalker(b, NodeFilter.SHOW_ELEMENT);
        w2.currentNode = s;
        let end: Node | null = w2.nextNode();
        while (end && (end as Element).tagName !== 'BR' && !(end as Element).classList.contains('ly-tab')) end = w2.nextNode();
        if (end) r.setEndBefore(end);
        else r.setEnd(b, b.childNodes.length);
        const seg = r.getBoundingClientRect().width / k;
        w -= stop.t === 'r' ? seg : seg / 2;
      }
      w = Math.max(0.3, Math.min(w, Math.max(0.3, width - x)));
      s.style.width = `${Math.round(w * 100) / 100}mm`;
    });
  }
}
