/**
 * Ausarbeitung als Broschüre (Wunsch Jo, 24. Dezember 2026): Der Text der Ausarbeitung läuft als verbundene Geschichte
 * durch die Textrahmen des Layout-Editors. Randnotizen, Randbemerkungen, Bildunterschriften und Worterklärungen werden
 * zu **Elementen**, die an ihrer Stelle im Text verankert sind (`span.ly-anc[data-el]`) und wie in der Ausarbeitung
 * neben dem Text in der Randspalte des Rahmens stehen. Seitenweise lässt sich diese Anordnung aufheben; nicht
 * dargestellte Elemente zeigen im Text einen Kreis, an dem man wählt: unsichtbar, Fußnote, Endnote oder als eigenes
 * Element einsetzen.
 *
 * Im Typst-Vokabular (Konzept 8l): Geschichte = Inhaltsbaum, Element = `note`/`figure`-Unterschrift/`term`, Randspalte
 * = Randnotiz-Vorlage, Fuß- und Endnote = `footnote`.
 */
import { renderTufte } from './tufte';
import type { Frame, LayoutDoc, Story } from './layout';

export type LinkElKind = 'side' | 'margin' | 'caption' | 'term';
/** auto = wie vorgesehen (Randspalte), hidden = unsichtbar, foot = Fußnote, end = Endnote, frame = als eigenes Element */
export type LinkElMode = 'auto' | 'hidden' | 'foot' | 'end' | 'frame';
export type LinkEl = { id: string; kind: LinkElKind; html: string; mode?: LinkElMode; /** eingesetzter Rahmen (mode frame) */ fid?: string; /** Begriff (term) */ term?: string };
export type StoryLink = {
  kind: 'ausarbeitung';
  /** Bereich (Gruppe) der Ausarbeitung */
  scope: string | null;
  scopeTitle?: string;
  /** Stand der Texte (größtes textAt) */
  at: number;
  els: Record<string, LinkEl>;
  /** fester Anfang je Rahmen: Schlüssel des ersten Absatzes (data-k) */
  starts?: Record<string, string>;
  /** Seiten anfügen, bis der Text passt */
  grow?: boolean;
};
export type LinkSrcDoc = { id: number; sectionId: string; sectionTitle: string; title: string; body: string | null; textAt: number | null };

export const EL_LABEL: Record<LinkElKind, string> = { side: 'Randnotiz', margin: 'Randbemerkung', caption: 'Bildunterschrift', term: 'Worterklärung' };
export const MODE_LABEL: Record<LinkElMode, string> = { auto: 'Wie vorgesehen (am Rand)', hidden: 'Unsichtbar lassen', foot: 'Als Fußnote', end: 'Als Endnote', frame: 'Als Element einsetzen' };

/**
 * Texte der Ausarbeitung zu einer Geschichte: Abschnitte als Überschriften, Absätze mit Schlüssel (data-k), Elemente
 * herausgelöst und durch Anker ersetzt. Einstellungen eines früheren Stands (Modus, eingesetzter Rahmen) bleiben.
 */
export function buildLinked(docs: LinkSrcDoc[], prev?: StoryLink | null): { html: string; els: Record<string, LinkEl>; at: number } {
  const out: string[] = [];
  const els: Record<string, LinkEl> = {};
  let lastSection = '';
  let at = 0;
  for (const d of docs) {
    at = Math.max(at, d.textAt ?? 0);
    if (d.sectionId !== lastSection && d.sectionTitle) {
      out.push(`<h1 data-k="${d.id}:h">${esc(d.sectionTitle)}</h1>`);
      lastSection = d.sectionId;
    }
    if (d.title && d.title !== d.sectionTitle) out.push(`<h2 data-k="${d.id}:t">${esc(d.title)}</h2>`);
    if (!d.body?.trim()) continue;
    const t = document.createElement('div');
    t.innerHTML = renderTufte(d.body);
    // Abschnitte auflösen, Überschriften der Karte eine Stufe tiefer
    t.querySelectorAll('section').forEach((s) => s.replaceWith(...Array.from(s.childNodes)));
    t.querySelectorAll('h2').forEach((h) => replaceTag(h, 'h2'));
    t.querySelectorAll('iframe').forEach((f) => f.closest('figure')?.remove());
    let n = 0;
    const key = () => `${d.id}:${++n}`;
    // Randnotizen und Randbemerkungen
    t.querySelectorAll('span.sidenote, span.marginnote').forEach((sp) => {
      const fig = sp.closest('figure');
      const kind: LinkElKind = fig ? 'caption' : sp.classList.contains('sidenote') ? 'side' : 'margin';
      const id = key();
      els[id] = { id, kind, html: sp.innerHTML, mode: prev?.els[id]?.kind === kind ? prev.els[id].mode : undefined, fid: prev?.els[id]?.fid };
      const anc = anchor(id, kind);
      if (fig) {
        // Bildunterschrift: Anker hinter dem Bild
        sp.remove();
        fig.appendChild(anc);
      } else sp.replaceWith(anc);
    });
    // Worterklärungen {Wort|Erklärung}
    t.querySelectorAll('label.glossnote').forEach((gn) => {
      const word = gn.previousElementSibling?.previousElementSibling;
      const id = key();
      els[id] = { id, kind: 'term', html: gn.innerHTML, term: word?.textContent ?? '', mode: prev?.els[id]?.mode, fid: prev?.els[id]?.fid };
      if (word?.classList.contains('gloss')) word.replaceWith(...Array.from(word.childNodes), anchor(id, 'term'));
      gn.remove();
    });
    t.querySelectorAll('label.margin-toggle, input.margin-toggle, input.gloss-toggle').forEach((x) => x.remove());
    t.querySelectorAll('mark').forEach((m) => m.replaceWith(...Array.from(m.childNodes)));
    let b = 0;
    for (const c of Array.from(t.children)) c.setAttribute('data-k', `${d.id}:b${++b}`);
    out.push(t.innerHTML);
  }
  return { html: out.join('') || '<p><br></p>', els, at };
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
function replaceTag(el: Element, tag: string) {
  const n = document.createElement(tag === 'h2' ? 'h3' : tag);
  for (const a of Array.from(el.attributes)) n.setAttribute(a.name, a.value);
  while (el.firstChild) n.appendChild(el.firstChild);
  el.replaceWith(n);
}
function anchor(id: string, kind: LinkElKind) {
  const a = document.createElement('span');
  a.className = 'ly-anc';
  a.setAttribute('data-el', id);
  a.setAttribute('data-kind', kind);
  a.setAttribute('contenteditable', 'false');
  return a;
}

/** Nummern der Elemente, die eine Nummer zeigen (Randnotizen, Fuß- und Endnoten), in Textreihenfolge */
export function elNumbers(s: Story): Record<string, number> {
  const out: Record<string, number> = {};
  const link = s.link;
  if (!link) return out;
  let n = 0;
  for (const m of s.html.matchAll(/data-el="([^"]+)"/g)) {
    const el = link.els[m[1]];
    if (!el) continue;
    const mode = el.mode ?? 'auto';
    if (mode === 'foot' || mode === 'end' || (el.kind === 'side' && mode === 'auto')) out[el.id] = ++n;
  }
  return out;
}

/** Endnoten als Abschnitt am Ende der Geschichte */
export function endnotesHtml(s: Story): string {
  const link = s.link;
  if (!link) return '';
  const num = elNumbers(s);
  const items = Object.values(link.els)
    .filter((e) => e.mode === 'end' && num[e.id])
    .sort((a, b) => num[a.id] - num[b.id]);
  if (!items.length) return '';
  return `<h2 data-k="end:h" class="ly-endhead">Anmerkungen</h2>` + items.map((e) => `<p data-k="end:${e.id}" class="ly-small ly-endnote"><sup>${num[e.id]}</sup> ${e.term ? `<b>${esc(e.term)}</b>: ` : ''}${e.html}</p>`).join('');
}

/** Seite einer Randspalte: außen auf Doppelseiten; Seite 1 (Index 0) ist rechts */
export function asideSide(d: LayoutDoc, f: Frame, pi: number): 'l' | 'r' {
  const a = f.aside!;
  if (a.side === 'l' || a.side === 'r') return a.side;
  const right = !d.facing || pi % 2 === 0;
  return (a.side === 'out') === right ? 'r' : 'l';
}

/** Randspalte neben einem Rahmen (rahmenlokale mm) */
export function asideBox(d: LayoutDoc, f: Frame, pi: number): { x: number; w: number } {
  const a = f.aside!;
  return asideSide(d, f, pi) === 'r' ? { x: f.w + a.gap, w: a.w } : { x: -a.gap - a.w, w: a.w };
}

/**
 * Anker der Geschichte in Satzreihenfolge den Rahmen zuordnen (aus dem gemessenen Fluss). Liefert je Rahmen die
 * Elemente, die dort verankert sind.
 */
export function elsByFrame(s: Story, frags: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const fid of s.frames) {
    const ids = [...(frags[fid] ?? []).join('').matchAll(/data-el="([^"]+)"/g)].map((m) => m[1]);
    out[fid] = [...new Set(ids)];
  }
  return out;
}

/** Erster und letzter Absatzschlüssel eines Rahmens (für „Anfang festlegen“) */
export function firstKey(frag: string[] | undefined): string | null {
  const m = /data-k="([^"]+)"/.exec((frag ?? []).join(''));
  return m ? m[1] : null;
}

/**
 * Kettenglied (Wunsch Jo: „ein zum Text hin geschlossenes Kettenglied“): ein offenes Glied auf der Seite des vorigen
 * bzw. nächsten Rahmens, darin ein geschlossenes Glied, das bis an die Textzeilen reicht. start: Text darunter
 * (Anfang festgelegt), end: Text darüber (Ende festgelegt).
 */
export function chainIcon(dir: 'start' | 'end', color = 'currentColor'): string {
  const flip = dir === 'end' ? ' transform="rotate(180 8 8)"' : '';
  return `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke-linecap="round" aria-hidden="true"><g${flip}><path d="M4.4 1.2v4.3a3.6 3.6 0 0 0 7.2 0V1.2" stroke="${color}" stroke-width="1.6"/><rect x="6.5" y="3.6" width="3" height="6.4" rx="1.5" stroke="${color}" stroke-width="1.4"/><path d="M2.5 12.4h11M2.5 15h7.5" stroke="currentColor" stroke-opacity=".55" stroke-width="1.3"/></g></svg>`;
}
