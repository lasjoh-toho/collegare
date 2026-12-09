/**
 * Adressen in Quellenangaben werden Links (Wunsch Jo, 9. Dezember 2026: „eine URL als Quellenverweis soll als Link zur
 * entsprechenden Quelle funktionieren“). Nur http(s), immer in neuem Tab; Satzzeichen am Ende gehören nicht dazu.
 */
const URL_RE = /\bhttps?:\/\/[^\s<>"']+/g;
const TRAIL = /[.,;:!?)\]}»“”'"]+$/;

/** Adresse und abgeschnittene Satzzeichen dahinter */
function split(raw: string): [string, string] {
  const tail = TRAIL.exec(raw)?.[0] ?? '';
  // eine schließende Klammer bleibt, wenn sie in der Adresse geöffnet wurde (Wikipedia)
  let url = raw.slice(0, raw.length - tail.length);
  let rest = tail;
  if (rest.startsWith(')') && url.includes('(') && !url.includes(')')) {
    url += ')';
    rest = rest.slice(1);
  }
  return [url, rest];
}

/** Text in Stücke: Text und Adressen (für React) */
export function linkParts(text: string): { text: string; href?: string }[] {
  const out: { text: string; href?: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const [url, rest] = split(m[0]);
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: url, href: url });
    if (rest) out.push({ text: rest });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/**
 * In schon maskiertem HTML bloße Adressen zu Links machen; Tags und vorhandene Links bleiben unberührt. Im maskierten
 * Text steht &amp; statt &: das bleibt im href so (der Browser liest es als &).
 */
export function linkifyHtml(html: string): string {
  let inLink = 0;
  return html
    .split(/(<[^>]+>)/)
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<a[\s>]/i.test(part)) inLink++;
        else if (/^<\/a>/i.test(part)) inLink = Math.max(0, inLink - 1);
        return part;
      }
      if (inLink) return part;
      return part.replace(/\bhttps?:\/\/[^\s<>"']+/g, (whole) => {
        // maskierte Anführungszeichen und Klammern beenden die Adresse
        const cut = /&(quot|#39|lt|gt);/.exec(whole);
        const raw = cut ? whole.slice(0, cut.index) : whole;
        const [url, rest] = split(raw);
        return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${rest}${cut ? whole.slice(cut.index) : ''}`;
      });
    })
    .join('');
}
