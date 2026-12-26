/**
 * Textfluss des Layout-Editors: eine Geschichte läuft durch die Spalten ihrer verketteten Rahmen. Gemessen wird im
 * Browser (unsichtbarer Messbereich in mm, unabhängig vom Zoom). Absätze, die nicht mehr passen, werden an einer
 * Wortgrenze geteilt; der zweite Teil trägt data-cont und setzt im nächsten Feld fort. Rahmen mit Umfluss werden als
 * Floats ausgespart (data-flt, gehören nicht zum Text).
 */
import { col, fontCss, layerOf, spreadOverhang, type Frame, type LayoutDoc, type Story } from './layout';
import { layoutTabs, unwrapTabs, wrapTabs } from './layoutTabs';
import { asideBox, elNumbers, endnotesHtml, EL_LABEL } from './layoutLink';
import { wrapStrips } from './wrapContour';

export const MM = 96 / 25.4;
export type Box = { fid: string; col: number; x: number; y: number; w: number; h: number };
export type FlowOut = {
  /** HTML je Rahmen und Spalte */
  frags: Record<string, string[]>;
  /** Verschiebung nach unten (vertikal zentriert/unten) je Rahmen und Spalte, mm */
  shift: Record<string, number[]>;
  /** Text passt nicht ganz (Übersatz) */
  over: Record<string, boolean>;
  /** verbundene Geschichte: Elemente in der Randspalte je Rahmen (rahmenlokale mm) */
  asides?: Record<string, AsideItem[]>;
  /** Fußnoten je Rahmen (unter dem Rahmen) */
  foots?: Record<string, AsideItem[]>;
  /** Text vor einem festgelegten Anfang passte nicht in die Rahmen davor */
  cutOff?: Record<string, boolean>;
};
export type AsideItem = { id: string; x: number; y: number; w: number; html: string };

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
/** ein Umfluss-Hindernis: Umriss (bbox) und waagrechte Streifen, die der Text meidet (beim Rahmen ein einziger) */
type Obstacle = { box: Rect; strips: Rect[] };
/** Aussparungen (Floats) für die Felder: Umfluss-Rahmen, die das Feld schneiden */
function floatsFor(box: Rect, obs: Obstacle[]): HTMLElement[] {
  const L: Rect[] = [];
  const R: Rect[] = [];
  for (const ob of obs) {
    const o = ob.box;
    const x0 = Math.max(box.x, o.x), x1 = Math.min(box.x + box.w, o.x + o.w);
    const y0 = Math.max(box.y, o.y), y1 = Math.min(box.y + box.h, o.y + o.h);
    if (x1 - x0 < 0.5 || y1 - y0 < 0.5) continue;
    const left = x0 - box.x, right = box.x + box.w - x1;
    // Text auf die breitere Seite; ist keine breit genug, springt er darunter. Bei Umrissen folgt jede Zeile dem Streifen.
    const toLeft = right >= left;
    for (const st of ob.strips) {
      const sx0 = Math.max(box.x, st.x), sx1 = Math.min(box.x + box.w, st.x + st.w);
      const sy0 = Math.max(box.y, st.y), sy1 = Math.min(box.y + box.h, st.y + st.h);
      if (sx1 - sx0 < 0.05 || sy1 - sy0 < 0.05) continue;
      if (toLeft) L.push({ x: 0, y: sy0 - box.y, w: sx1 - box.x, h: sy1 - sy0 });
      else R.push({ x: sx0 - box.x, y: sy0 - box.y, w: box.x + box.w - sx0, h: sy1 - sy0 });
    }
  }
  const out: HTMLElement[] = [];
  for (const [list, side] of [[L, 'left'], [R, 'right']] as const) {
    list.sort((a, b) => a.y - b.y);
    // Streifen gleicher Höhe zusammenlegen: überlappen sie, gilt der breitere
    const merged: Rect[] = [];
    for (const o of list) {
      const m = merged[merged.length - 1];
      if (m && o.y < m.y + m.h - 0.01) {
        // überlappt: Rest unten anhängen, Breite nach dem breiteren
        const end = Math.max(m.y + m.h, o.y + o.h);
        if (o.w > m.w && o.y > m.y + 0.01) {
          m.h = o.y - m.y;
          merged.push({ ...o, h: end - o.y });
        } else {
          m.w = Math.max(m.w, o.w);
          m.h = end - m.y;
        }
      } else merged.push({ ...o });
    }
    let at = 0;
    for (const o of merged) {
      const top = Math.max(o.y, at);
      const h = o.y + o.h - top;
      if (h <= 0) continue;
      if (top - at > 0.001) {
        const sp = document.createElement('span');
        sp.setAttribute('data-flt', '');
        sp.contentEditable = 'false';
        sp.style.cssText = `float:${side};clear:${side};width:0.01mm;height:${top - at}mm`;
        out.push(sp);
      }
      const ob = document.createElement('span');
      ob.setAttribute('data-flt', '');
      ob.contentEditable = 'false';
      ob.style.cssText = `float:${side};clear:${side};width:${o.w}mm;height:${h}mm`;
      out.push(ob);
      at = top + h;
    }
  }
  return out;
}

/** Umfluss-Hindernisse einer Seite in Seiten-mm: Rahmen (ohne Drehung) oder Umriss (Form, Transparenz, Helligkeit) */
function obstacles(frames: Frame[], except: Set<string>): Obstacle[] {
  return frames
    .filter((f) => f.wrap && !f.hidden && !except.has(f.id))
    .map((f) => {
      const g = f.wrapGap ?? 2;
      const strips = wrapStrips(f, g);
      if (strips) {
        if (!strips.length) return null;
        const x0 = Math.min(...strips.map((r) => r.x)), x1 = Math.max(...strips.map((r) => r.x + r.w));
        const y0 = Math.min(...strips.map((r) => r.y)), y1 = Math.max(...strips.map((r) => r.y + r.h));
        return { box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, strips };
      }
      const box = { x: f.x - g, y: f.y - g, w: f.w + 2 * g, h: f.h + 2 * g };
      return { box, strips: [box] };
    })
    .filter((o): o is Obstacle => !!o);
}

/** alle Geschichten setzen */
export function flowAll(d: LayoutDoc, host: HTMLElement): FlowOut {
  const out: FlowOut = { frags: {}, shift: {}, over: {}, asides: {}, foots: {}, cutOff: {} };
  const where = new Map<string, { f: Frame; pi: number }>();
  d.pages.forEach((p, pi) => p.frames.forEach((f) => where.set(f.id, { f, pi })));
  host.innerHTML = '';
  for (const s of Object.values(d.stories)) {
    const chain = s.frames.map((id) => where.get(id)).filter((x): x is { f: Frame; pi: number } => !!x);
    if (!chain.length) continue;
    const { cls, style } = storyStyle(s, d);
    const link = s.link;
    const queue = paragraphs(link ? s.html + endnotesHtml(s) : s.html);
    let qi = 0;
    let carry: HTMLElement | null = null;
    const chainIds = new Set(s.frames);
    const nums = link ? elNumbers(s) : {};
    // feste Anfänge: Index des Absatzes, mit dem ein Rahmen beginnt
    const startAt = (fid: string) => {
      const k = link?.starts?.[fid];
      if (!k) return -1;
      return queue.findIndex((q) => q.getAttribute('data-k') === k);
    };
    for (let ci = 0; ci < chain.length; ci++) {
      const { f, pi } = chain[ci];
      const frags: string[] = [];
      const shifts: number[] = [];
      const st0 = startAt(f.id);
      if (st0 >= 0) {
        if (carry || qi < st0) out.cutOff![chain[ci - 1]?.f.id ?? f.id] = true;
        if (qi <= st0) ((carry = null), (qi = st0));
      }
      const nextStart = ci + 1 < chain.length ? startAt(chain[ci + 1].f.id) : -1;
      const anchors: { id: string; y: number }[] = [];
      const free = !!d.pages[pi].free;
      // Umfluss: auch was von der Nachbarseite der Doppelseite herüberragt; der Hintergrund wird überflossen
      const obs = obstacles([...d.pages[pi].frames, ...spreadOverhang(d, pi)].filter((x) => layerOf(d, x).id !== 'bg'), chainIds);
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
          if (!carry && nextStart >= 0 && qi >= nextStart) break;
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
        if (link)
          c.querySelectorAll<HTMLElement>('.ly-anc').forEach((a) => {
            const el = link.els[a.dataset.el ?? ''];
            if (!el) return a.remove();
            const mode = el.mode ?? 'auto';
            const shown = mode === 'auto' && !free;
            a.dataset.st = mode === 'foot' || mode === 'end' || (shown && el.kind === 'side') ? 'num' : shown || mode === 'frame' ? 'none' : 'circle';
            a.textContent = a.dataset.st === 'num' ? String(nums[el.id] ?? '') : '';
            a.title = a.dataset.st === 'circle' ? `${EL_LABEL[el.kind]} (nicht dargestellt): klicken, um zu wählen` : '';
            if (shown) anchors.push({ id: el.id, y: b.y + (a.getBoundingClientRect().top - top) / MM });
            if (mode === 'foot') anchors.push({ id: '·' + el.id, y: 0 });
          });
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
      if (link) {
        const side = anchors.filter((a) => !a.id.startsWith('·'));
        const foot = anchors.filter((a) => a.id.startsWith('·')).map((a) => a.id.slice(1));
        if (side.length && f.aside) out.asides![f.id] = placeAsides(d, s, f, pi, side, nums, host, cls, style);
        if (foot.length) {
          let y = f.h + 1.5;
          out.foots![f.id] = foot.map((id) => {
            const el = link.els[id];
            const html = `<sup>${nums[id] ?? ''}</sup> ${el.term ? `<b>${el.term}</b>: ` : ''}${el.html}`;
            const h = measure(host, cls, style, f.w, html);
            const it = { id, x: 0, y, w: f.w, html };
            y += h + 0.8;
            return it;
          });
        }
      }
    }
    out.over[s.id] = !!carry || qi < queue.length;
  }
  host.innerHTML = '';
  return out;
}

/** Höhe eines Elements in mm, gesetzt wie die Geschichte, aber kleiner */
function measure(host: HTMLElement, cls: string, style: Record<string, string>, w: number, html: string): number {
  const el = document.createElement('div');
  el.className = `${cls} ly-aside`;
  applyStyle(el, style);
  el.style.width = `${w}mm`;
  el.style.position = 'absolute';
  el.innerHTML = html;
  host.appendChild(el);
  const h = el.getBoundingClientRect().height / MM;
  el.remove();
  return h;
}

/** Elemente in der Randspalte auf Höhe ihres Ankers, ohne Überlappung; was unten nicht passt, rückt nach oben */
function placeAsides(d: LayoutDoc, s: Story, f: Frame, pi: number, anchors: { id: string; y: number }[], nums: Record<string, number>, host: HTMLElement, cls: string, style: Record<string, string>) {
  const box = asideBox(d, f, pi);
  const link = s.link!;
  const items = anchors.map((a) => {
    const el = link.els[a.id];
    const html = `${nums[a.id] ? `<sup>${nums[a.id]}</sup> ` : ''}${el.term ? `<b>${el.term}</b>: ` : ''}${el.html}`;
    return { id: a.id, x: box.x, y: a.y, w: box.w, html, h: measure(host, cls, style, box.w, html) };
  });
  let bottom = -Infinity;
  for (const it of items) {
    it.y = Math.max(it.y, bottom + 1.2);
    bottom = it.y + it.h;
  }
  // unten über den Rahmen hinaus: von unten nach oben zusammenschieben
  let limit = f.h;
  for (let k = items.length - 1; k >= 0; k--) {
    const it = items[k];
    if (it.y + it.h > limit) it.y = Math.max(0, limit - it.h);
    limit = it.y - 1.2;
  }
  return items.map(({ id, x, y, w, html }) => ({ id, x, y, w, html }));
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
