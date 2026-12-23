/**
 * Textfluss des Layout-Editors: eine Geschichte läuft durch die Spalten ihrer verketteten Rahmen. Gemessen wird im
 * Browser (unsichtbarer Messbereich in mm, unabhängig vom Zoom). Absätze, die nicht mehr passen, werden an einer
 * Wortgrenze geteilt; der zweite Teil trägt data-cont und setzt im nächsten Feld fort. Rahmen mit Umfluss werden als
 * Floats ausgespart (data-flt, gehören nicht zum Text).
 */
import { col, fontCss, type Frame, type LayoutDoc, type Story } from './layout';
import { layoutTabs, unwrapTabs, wrapTabs } from './layoutTabs';

export const MM = 96 / 25.4;
export type Box = { fid: string; col: number; x: number; y: number; w: number; h: number };
export type FlowOut = {
  /** HTML je Rahmen und Spalte */
  frags: Record<string, string[]>;
  /** Verschiebung nach unten (vertikal zentriert/unten) je Rahmen und Spalte, mm */
  shift: Record<string, number[]>;
  /** Text passt nicht ganz (Übersatz) */
  over: Record<string, boolean>;
};

/** Spalten eines Textrahmens als Felder (rahmenlokale mm) */
export function boxesOf(f: Frame): Box[] {
  const n = Math.max(1, f.cols ?? 1);
  const pad = f.pad ?? 0;
  const gap = f.gap ?? 4;
  const w = (f.w - 2 * pad - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, k) => ({ fid: f.id, col: k, x: pad + k * (w + gap), y: pad, w: Math.max(1, w), h: Math.max(1, f.h - 2 * pad) }));
}

/** CSS-Variablen und Klassen einer Geschichte (für Messen, Anzeige und Druck gleich) */
export function storyStyle(s: Story, d: LayoutDoc): { cls: string; style: Record<string, string> } {
  const cls = ['ly-story'];
  if (s.align === 'justify') cls.push('ly-j');
  if (s.cap) cls.push('ly-cap');
  if (s.caps === 'small') cls.push('ly-sc');
  if (s.caps === 'upper') cls.push('ly-up');
  if (s.hyph) cls.push('ly-hy');
  const lead = s.baseline && d.grid.base ? `${d.grid.base * Math.max(1, Math.round((s.size * s.lead) / 2.835 / d.grid.base))}mm` : String(s.lead);
  const style: Record<string, string> = {
    fontFamily: fontCss(s.font),
    fontSize: `${s.size}pt`,
    lineHeight: lead,
    letterSpacing: s.track ? `${s.track / 1000}em` : 'normal',
    wordSpacing: s.word ? `${s.word / 100}em` : 'normal',
    textAlign: s.align,
    color: col(s.color, d.palette) ?? d.palette.ink,
    fontWeight: String(s.weight ?? 400),
    fontStyle: s.italic ? 'italic' : 'normal',
    fontKerning: s.noKern ? 'none' : 'normal',
    fontVariantLigatures: s.noLig ? 'none' : 'normal',
    '--ly-indent': `${s.indent ?? 0}mm`,
    '--ly-space': `${s.space ?? 0}mm`,
    '--ly-cap': String(s.cap ?? 0),
    '--ly-hf': fontCss(s.headFont ?? s.font),
    '--ly-accent': d.palette.accent,
    '--ly-lead': lead,
  };
  return { cls: cls.join(' '), style };
}
const kebab = (k: string) => (k.startsWith('--') ? k : k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()));
export function applyStyle(el: HTMLElement, st: Record<string, string>) {
  for (const [k, v] of Object.entries(st)) el.style.setProperty(kebab(k), v);
}

/** Absätze einer Geschichte (lose Textknoten werden zu p) */
function paragraphs(html: string): HTMLElement[] {
  const t = document.createElement('div');
  t.innerHTML = html;
  const out: HTMLElement[] = [];
  let loose: HTMLElement | null = null;
  for (const n of Array.from(t.childNodes)) {
    if (n.nodeType === 1 && /^(P|H1|H2|H3|H4|BLOCKQUOTE|UL|OL|DIV|FIGURE|HR|PRE)$/.test((n as Element).tagName)) {
      loose = null;
      out.push(n as HTMLElement);
    } else if (n.nodeType === 3 && !n.textContent?.trim()) continue;
    else {
      if (!loose) (loose = document.createElement('p')), out.push(loose);
      loose.appendChild(n);
    }
  }
  if (out[0]) out[0].classList.add('ly-first');
  for (const p of out) wrapTabs(p);
  return out;
}

/** Text-Offsets der Wortgrenzen (nach Leerraum) */
function wordEnds(text: string): number[] {
  const r: number[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) r.push(m.index + m[0].length);
  return r;
}
/** Knoten und Offset zu einem Text-Offset */
function locate(root: Node, off: number): [Node, number] {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  let acc = 0;
  let last: Node | null = null;
  while ((n = w.nextNode())) {
    const l = n.textContent!.length;
    if (acc + l >= off) return [n, off - acc];
    acc += l;
    last = n;
  }
  return last ? [last, last.textContent!.length] : [root, root.childNodes.length];
}
/** Absatz an Text-Offset teilen: [vorderer Teil, hinterer Teil] */
function cut(p: HTMLElement, off: number): [HTMLElement, HTMLElement] {
  const [n, o] = locate(p, off);
  const r = document.createRange();
  r.setStart(p, 0);
  r.setEnd(n, o);
  const a = p.cloneNode(false) as HTMLElement;
  a.appendChild(r.cloneContents());
  const r2 = document.createRange();
  r2.setStart(n, o);
  r2.setEnd(p, p.childNodes.length);
  const b = p.cloneNode(false) as HTMLElement;
  b.appendChild(r2.cloneContents());
  // führenden Leerraum im zweiten Teil weg
  const first = document.createTreeWalker(b, NodeFilter.SHOW_TEXT).nextNode();
  if (first) first.textContent = first.textContent!.replace(/^\s+/, '');
  a.setAttribute('data-brk', '');
  b.setAttribute('data-cont', '');
  b.classList.remove('ly-first');
  if (!b.getAttribute('class')) b.removeAttribute('class');
  return [a, b];
}

type Rect = { x: number; y: number; w: number; h: number };
/** Aussparungen (Floats) für die Felder: Umfluss-Rahmen, die das Feld schneiden */
function floatsFor(box: Rect, obs: Rect[]): HTMLElement[] {
  const L: Rect[] = [];
  const R: Rect[] = [];
  for (const o of obs) {
    const x0 = Math.max(box.x, o.x), x1 = Math.min(box.x + box.w, o.x + o.w);
    const y0 = Math.max(box.y, o.y), y1 = Math.min(box.y + box.h, o.y + o.h);
    if (x1 - x0 < 0.5 || y1 - y0 < 0.5) continue;
    const left = x0 - box.x, right = box.x + box.w - x1;
    // Text auf die breitere Seite; ist keine breit genug, springt er darunter
    if (right >= left) L.push({ x: 0, y: y0 - box.y, w: x1 - box.x, h: y1 - y0 });
    else R.push({ x: x0 - box.x, y: y0 - box.y, w: box.x + box.w - x0, h: y1 - y0 });
  }
  const out: HTMLElement[] = [];
  for (const [list, side] of [[L, 'left'], [R, 'right']] as const) {
    list.sort((a, b) => a.y - b.y);
    let at = 0;
    for (const o of list) {
      const top = Math.max(o.y, at);
      const h = o.y + o.h - top;
      if (h <= 0) continue;
      const sp = document.createElement('span');
      sp.setAttribute('data-flt', '');
      sp.contentEditable = 'false';
      sp.style.cssText = `float:${side};clear:${side};width:0.01mm;height:${top - at}mm`;
      const ob = document.createElement('span');
      ob.setAttribute('data-flt', '');
      ob.contentEditable = 'false';
      ob.style.cssText = `float:${side};clear:${side};width:${o.w}mm;height:${h}mm`;
      out.push(sp, ob);
      at = top + h;
    }
  }
  return out;
}

/** Umfluss-Rechtecke einer Seite in Seiten-mm (ohne gedrehte Rahmen) */
function obstacles(frames: Frame[], except: Set<string>): Rect[] {
  return frames.filter((f) => f.wrap && !f.hidden && !except.has(f.id)).map((f) => {
    const g = f.wrapGap ?? 2;
    return { x: f.x - g, y: f.y - g, w: f.w + 2 * g, h: f.h + 2 * g };
  });
}

/** alle Geschichten setzen */
export function flowAll(d: LayoutDoc, host: HTMLElement): FlowOut {
  const out: FlowOut = { frags: {}, shift: {}, over: {} };
  const where = new Map<string, { f: Frame; pi: number }>();
  d.pages.forEach((p, pi) => p.frames.forEach((f) => where.set(f.id, { f, pi })));
  host.innerHTML = '';
  for (const s of Object.values(d.stories)) {
    const chain = s.frames.map((id) => where.get(id)).filter((x): x is { f: Frame; pi: number } => !!x);
    if (!chain.length) continue;
    const { cls, style } = storyStyle(s, d);
    const queue = paragraphs(s.html);
    let qi = 0;
    let carry: HTMLElement | null = null;
    const chainIds = new Set(s.frames);
    for (const { f, pi } of chain) {
      const frags: string[] = [];
      const shifts: number[] = [];
      const obs = obstacles(d.pages[pi].frames, chainIds);
      for (const b of boxesOf(f)) {
        const el = document.createElement('div');
        el.className = cls;
        applyStyle(el, style);
        el.style.width = `${b.w}mm`;
        el.style.position = 'absolute';
        el.style.left = '0';
        el.style.top = '0';
        const c = document.createElement('div');
        c.style.display = 'flow-root';
        el.appendChild(c);
        host.appendChild(el);
        // Umfluss nur bei ungedrehten Rahmen
        if (!f.rot) for (const fl of floatsFor({ x: f.x + b.x, y: f.y + b.y, w: b.w, h: b.h }, obs)) c.appendChild(fl);
        const limit = b.h * MM + 0.5;
        const top = c.getBoundingClientRect().top;
        const fits = (n: HTMLElement) => n.getBoundingClientRect().bottom - top <= limit;
        let placed = 0;
        while (true) {
          const next: HTMLElement | undefined = carry ?? queue[qi];
          if (!next) break;
          c.appendChild(next);
          if (next.querySelector('.ly-tab')) layoutTabs(c);
          if (fits(next)) {
            placed++;
            if (carry) carry = null;
            else qi++;
            continue;
          }
          c.removeChild(next);
          // teilen: größter Wortanfang, der passt
          const ends = wordEnds(next.textContent ?? '');
          let lo = 0, hi = ends.length - 1, best = -1;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const [a] = cut(next, ends[mid]);
            c.appendChild(a);
            if (a.querySelector('.ly-tab')) layoutTabs(c);
            const ok = fits(a);
            c.removeChild(a);
            if (ok) (best = mid), (lo = mid + 1);
            else hi = mid - 1;
          }
          if (best >= 0 && best < ends.length - 1) {
            const [a, rest] = cut(next, ends[best]);
            c.appendChild(a);
            if (a.querySelector('.ly-tab')) layoutTabs(c);
            placed++;
            if (!carry) qi++;
            carry = rest;
          } else if (best === ends.length - 1) {
            // passt ganz (Messungenauigkeit)
            c.appendChild(next);
            if (next.querySelector('.ly-tab')) layoutTabs(c);
            placed++;
            if (carry) carry = null;
            else qi++;
          } else if (!placed && !next.textContent?.trim() && !next.querySelector('img,hr')) {
            // leerer Absatz, der nicht passt: überspringen
            if (carry) carry = null;
            else qi++;
            continue;
          }
          break;
        }
        frags.push(c.innerHTML);
        // vertikal ausrichten
        let sh = 0;
        if (f.valign && f.valign !== 'top') {
          const kids = Array.from(c.children).filter((k) => !k.hasAttribute('data-flt'));
          const last = kids[kids.length - 1];
          if (last) {
            const used = (last.getBoundingClientRect().bottom - top) / MM;
            const free = Math.max(0, b.h - used);
            sh = f.valign === 'middle' ? free / 2 : free;
          }
        }
        shifts.push(sh);
      }
      out.frags[f.id] = frags;
      out.shift[f.id] = shifts;
    }
    out.over[s.id] = !!carry || qi < queue.length;
  }
  host.innerHTML = '';
  return out;
}

/**
 * Text aus Teilstücken wieder zusammensetzen (beim Schreiben in einem Feld): Aussparungen weg, geteilte Absätze
 * (data-cont) an den vorigen anhängen, Hilfsmarken entfernen.
 */
export function joinFrags(parts: string[]): string {
  const t = document.createElement('div');
  t.innerHTML = parts.join('');
  t.querySelectorAll('[data-flt]').forEach((n) => n.remove());
  unwrapTabs(t);
  for (const el of Array.from(t.children)) {
    if (el.hasAttribute('data-cont')) {
      const prev = el.previousElementSibling;
      if (prev && prev.tagName === el.tagName) {
        // Leerzeichen an der Wortgrenze wiederherstellen
        if (prev.textContent && !/\s$/.test(prev.textContent) && el.textContent && !/^\s/.test(el.textContent)) prev.appendChild(document.createTextNode(' '));
        while (el.firstChild) prev.appendChild(el.firstChild);
        el.remove();
        continue;
      }
    }
  }
  t.querySelectorAll('[data-cont],[data-brk]').forEach((n) => (n.removeAttribute('data-cont'), n.removeAttribute('data-brk')));
  t.querySelectorAll('.ly-first').forEach((n) => (n.classList.remove('ly-first'), !n.getAttribute('class') && n.removeAttribute('class')));
  // gefährliche Dinge entfernen (eingefügtes HTML)
  t.querySelectorAll('script,style,iframe,object,embed,link,meta').forEach((n) => n.remove());
  t.querySelectorAll('*').forEach((n) => {
    for (const a of Array.from(n.attributes)) if (/^on/i.test(a.name) || (a.name === 'href' && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name);
  });
  return t.innerHTML || '<p><br></p>';
}
