/**
 * Doppelte Ideen erkennen (Wunsch Jo, 7. Dezember 2026): Lernende legen in der gemeinsamen Mindmap oft dieselbe Idee ein
 * zweites Mal an. Vor dem Speichern eines Titels fragen wir nach, wenn es schon einen ähnlichen gibt, auch bei kleinen
 * Abweichungen (Groß/klein, Umlaute, Satzzeichen, Endungen, Tippfehler, andere Wortfolge).
 */
import type { MapCard, MindMap } from './types';

/** Titel vereinfachen: klein, Umlaute ausgeschrieben, ohne Satzzeichen, einfache Endungen weg */
export function normTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(en|er|es|e|n|s)$/, '') : w))
    .join(' ');
}

const STOP = new Set(['der', 'die', 'das', 'ein', 'eine', 'einer', 'eines', 'den', 'dem', 'des', 'und', 'the', 'a', 'an']);

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = t;
    }
  }
  return prev[b.length];
}

/** Sind zwei Titel „dieselbe Idee“? */
export function similarTitles(a: string, b: string): boolean {
  const x = normTitle(a);
  const y = normTitle(b);
  if (!x || !y) return false;
  if (x === y) return true;
  // andere Wortfolge
  if (x.split(' ').sort().join(' ') === y.split(' ').sort().join(' ')) return true;
  const long = Math.max(x.length, y.length);
  if (Math.min(x.length, y.length) < 3) return false;
  // Tippfehler: höchstens etwa jeder fünfte Buchstabe anders
  if (1 - lev(x, y) / long >= 0.8) return true;
  // fast dasselbe mit einem Zusatz („Inflation“ / „Inflation 1923“)
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.length >= 5 && (l.startsWith(s) || l.includes(' ' + s)) && s.length / l.length >= 0.6;
}

/** Erste andere Karte mit ähnlichem Titel, sonst null */
export function findSimilar(map: MindMap, title: string, exceptId?: string): MapCard | null {
  if (!title.trim()) return null;
  return Object.values(map.cards).find((c) => c.id !== exceptId && c.title.trim() && similarTitles(c.title, title)) ?? null;
}
