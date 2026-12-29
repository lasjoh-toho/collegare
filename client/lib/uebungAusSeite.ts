/**
 * Übungen aus einer Webseite (Wunsch Jo, 29. Dezember 2026): „Übungen erstellen“ öffnet die Webseite mit einem Fenster,
 * das passende Übungstypen vorschlägt. Die Vorschläge kommen aus dem, was die Seite schon hergibt:
 *  - Worterklärungen {Wort|Erklärung} → Paare zuordnen
 *  - fett gesetzte Wörter in Absätzen → Lückentext (die fetten Wörter werden Lücken)
 *  - Bilder mit Bildunterschrift → Paare Bild ↔ Unterschrift
 *  - Überschriften mit Stichpunkten → Gruppen zuordnen
 *  - nummerierte Listen → Reihenfolge
 *  - Sätze mit Jahreszahlen → Zeitstrahl
 * Ohne Server und ohne KI; die Lehrkraft wählt aus und bearbeitet danach im Übungseditor.
 */
import { UEBUNG_FORMAT, uid, type Item, type Task, type UebungDoc } from './uebung';

export interface Suggestion {
  id: string;
  type: Task['type'];
  title: string;
  /** kurze Vorschau, was hineinkommt */
  detail: string;
  count: number;
  make: () => Task;
}

const item = (text: string, img?: string): Item => ({ id: uid(), text, ...(img ? { img } : {}) });

/** Auszeichnung entfernen (für Kärtchen und Sätze) */
export function plain(s: string): string {
  return s
    .replace(/\^\^?\[[^\]]*\]/g, '')
    .replace(/\{([^|}]*)\|[^}]*\}/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\\(.)/g, '$1')
    .replace(/\*\*|==|\+\+|`|(?<![\w*])\*(?!\s)|(?<!\s)\*(?![\w*])/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

type Block = { kind: 'h' | 'p' | 'ul' | 'ol' | 'img' | 'other'; level?: number; text: string; items?: string[]; img?: string };

/** Tufte-Markdown grob in Blöcke */
export function blocks(md: string): Block[] {
  const out: Block[] = [];
  const lines = md.replace(/\r/g, '').split('\n');
  let i = 0;
  while (i < lines.length) {
    const t = lines[i].trim();
    if (!t) {
      i++;
      continue;
    }
    const h = /^(#{1,5}) (.*)$/.exec(t);
    if (h) {
      out.push({ kind: 'h', level: h[1].length, text: plain(h[2]) });
      i++;
      continue;
    }
    const im = /^!\[!?(.*)\]\((.*)\)$/.exec(t);
    if (im) {
      out.push({ kind: 'img', text: plain(im[1]), img: im[2].trim() });
      i++;
      continue;
    }
    if (/^([-*]|\d+[.)]) /.test(t)) {
      const ol = /^\d+[.)] /.test(t);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+[.)]) /.test(lines[i])) {
        let it = lines[i].trim().replace(/^([-*]|\d+[.)]) /, '');
        i++;
        while (i < lines.length && lines[i].trim() && /^\s{2,}/.test(lines[i]) && !/^\s*([-*]|\d+[.)]) /.test(lines[i])) it += ' ' + lines[i++].trim();
        items.push(it);
      }
      out.push({ kind: ol ? 'ol' : 'ul', text: '', items });
      continue;
    }
    if (/^(> ?|```|---$|\|)/.test(t)) {
      out.push({ kind: 'other', text: t });
      i++;
      continue;
    }
    let p = t;
    i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,5} |> ?|[-*] |\d+[.)] |!\[|```|---$|\|)/.test(lines[i].trim())) p += ' ' + lines[i++].trim();
    out.push({ kind: 'p', text: p });
  }
  return out;
}

const cut = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const preview = (xs: string[]) => cut(xs.slice(0, 4).join(' · '), 120);

export function suggest(md: string): Suggestion[] {
  const bs = blocks(md);
  const out: Suggestion[] = [];

  // Worterklärungen → Paare
  const terms = [...md.matchAll(/\{([^|}\n]+)\|([^}\n]+)\}/g)].map((m) => ({ a: plain(m[1]), b: plain(m[2]) })).filter((x) => x.a && x.b);
  const seen = new Set<string>();
  const uniq = terms.filter((x) => !seen.has(x.a.toLowerCase()) && seen.add(x.a.toLowerCase()));
  if (uniq.length >= 2)
    out.push({
      id: 'begriffe',
      type: 'pairs',
      title: 'Begriffe und Erklärungen zuordnen',
      detail: preview(uniq.map((x) => x.a)),
      count: uniq.length,
      make: () => ({ id: uid(), type: 'pairs', prompt: 'Ordne jedem Begriff seine Erklärung zu.', pairs: uniq.slice(0, 10).map((x) => ({ id: uid(), a: item(x.a), b: item(x.b) })) }),
    });

  // fett gesetzte Wörter → Lückentext
  const paras = bs.filter((b) => b.kind === 'p' && /\*\*[^*]+\*\*/.test(b.text)).map((b) => b.text);
  if (paras.length) {
    const gaps = paras.flatMap((p) => [...p.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => plain(m[1])));
    out.push({
      id: 'luecken',
      type: 'cloze',
      title: 'Lückentext aus den fett gesetzten Wörtern',
      detail: preview(gaps),
      count: gaps.length,
      make: () => ({
        id: uid(),
        type: 'cloze',
        prompt: 'Setze die fehlenden Wörter ein.',
        gapMode: gaps.length > 3 ? 'bank' : 'type',
        text: paras
          .slice(0, 6)
          .map((p) => {
            const marked = p.replace(/\*\*([^*]+)\*\*/g, (_m, w: string) => `\u0001${plain(w).replace(/[:,.;]+$/, '')}\u0002`);
            return plain(marked).replace(/\u0001([^\u0002]*)\u0002/g, (_m, w: string) => `[${w.replace(/[[\]|;]/g, '')}]`);
          })
          .join('\n\n'),
      }),
    });
  }

  // Bilder mit Unterschrift → Paare
  const imgs = bs.filter((b) => b.kind === 'img' && b.img && b.text).map((b) => ({ img: b.img!, cap: cut(b.text.split(' · ')[0], 80) }));
  if (imgs.length >= 2)
    out.push({
      id: 'bilder',
      type: 'pairs',
      title: 'Bilder und Bildunterschriften zuordnen',
      detail: preview(imgs.map((x) => x.cap)),
      count: imgs.length,
      make: () => ({ id: uid(), type: 'pairs', prompt: 'Welche Unterschrift gehört zu welchem Bild?', pairs: imgs.slice(0, 8).map((x) => ({ id: uid(), a: item('', x.img), b: item(x.cap) })) }),
    });

  // Überschriften mit Stichpunkten → Gruppen
  const groups: { title: string; items: string[] }[] = [];
  bs.forEach((b, k) => {
    if (b.kind !== 'h') return;
    const list = bs.slice(k + 1).find((x, j, rest) => x.kind === 'ul' && !rest.slice(0, j).some((y) => y.kind === 'h'));
    if (list?.items && list.items.length >= 2) groups.push({ title: b.text, items: list.items.map((x) => cut(plain(x).split(/[:–—]/)[0], 60)) });
  });
  if (groups.length >= 2)
    out.push({
      id: 'gruppen',
      type: 'groups',
      title: 'Stichpunkte ihren Überschriften zuordnen',
      detail: preview(groups.map((g) => g.title)),
      count: groups.reduce((n, g) => n + g.items.length, 0),
      make: () => ({ id: uid(), type: 'groups', prompt: 'Ordne die Kärtchen den richtigen Gruppen zu.', groups: groups.slice(0, 4).map((g) => ({ id: uid(), title: g.title, items: g.items.slice(0, 6).map((x) => item(x)) })) }),
    });

  // nummerierte Listen → Reihenfolge
  const ol = bs.find((b) => b.kind === 'ol' && (b.items?.length ?? 0) >= 3);
  if (ol?.items)
    out.push({
      id: 'reihe',
      type: 'order',
      title: 'Schritte in die richtige Reihenfolge bringen',
      detail: preview(ol.items.map((x) => plain(x))),
      count: ol.items.length,
      make: () => ({ id: uid(), type: 'order', prompt: 'Bring die Schritte in die richtige Reihenfolge.', items: ol.items!.slice(0, 8).map((x) => item(cut(plain(x), 80))) }),
    });

  // Sätze mit Jahreszahlen → Zeitstrahl
  const events: { text: string; year: number }[] = [];
  for (const b of bs) {
    if (b.kind !== 'p' && b.kind !== 'ul' && b.kind !== 'ol') continue;
    const texts = b.kind === 'p' ? plain(b.text).split(/(?<=[.!?])\s+/) : (b.items ?? []).map(plain);
    for (const s of texts) {
      const m = /\b(1[0-9]{3}|20[0-9]{2})\b/.exec(s);
      if (!m) continue;
      const rest = s.replace(/\(?\b(um |im Jahr |seit |ab )?(1[0-9]{3}|20[0-9]{2})( bis (1[0-9]{3}|20[0-9]{2}))?\)?[,:]?\s*/gi, '').replace(/\s+([,.])/g, '$1').trim().replace(/^./, (c) => c.toUpperCase());
      if (rest.length >= 8 && !events.some((e) => e.year === Number(m[1]))) events.push({ text: cut(rest, 70), year: Number(m[1]) });
    }
  }
  if (events.length >= 3)
    out.push({
      id: 'zeit',
      type: 'timeline',
      title: 'Ereignisse auf dem Zeitstrahl einordnen',
      detail: preview(events.map((e) => `${e.year}`)),
      count: events.length,
      make: () => {
        const ev = events.slice(0, 8);
        const ys = ev.map((e) => e.year);
        const span = Math.max(...ys) - Math.min(...ys);
        const step = span > 200 ? 50 : span > 60 ? 10 : span > 15 ? 5 : 1;
        return { id: uid(), type: 'timeline', prompt: 'Ordne die Ereignisse auf dem Zeitstrahl ein.', line: { min: Math.min(...ys), max: Math.max(...ys), step, tol: 0, marks: true, kind: 'year', auto: true }, lineItems: ev.map((e) => ({ ...item(e.text), value: e.year })) };
      },
    });

  return out;
}

/** gewählte Vorschläge zu einer neuen Übung */
export function uebungFrom(title: string, chosen: Suggestion[]): UebungDoc {
  return { format: UEBUNG_FORMAT, intro: title ? `Übungen zu „${title}“` : '', tasks: chosen.map((s) => s.make()), layout: 'list', solution: true };
}
