/**
 * Passt der eingetippte Vor- oder Nachname zur Person? Fehlertolerant wie in Autogra.fi (AccessCodes::nameMatches):
 * Umlaute wie ae/oe/ue, ab vier Buchstaben Anfang oder ein Tippfehler, ab acht zwei.
 */
export function normName(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{Mn}+/gu, '')
    .replace(/[^\p{L}\p{N}\s,;-]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

export function nameMatches(full: string, typed: string): boolean {
  const split = (x: string) => normName(x).split(/[\s,;-]+/u).filter(Boolean);
  const parts = split(full);
  if (!parts.length) return true;
  for (const w of split(typed)) {
    for (const p of parts) {
      if (w === p) return true;
      const n = w.length;
      if (n >= 4 && p.startsWith(w)) return true;
      const tol = n >= 8 ? 2 : n >= 4 ? 1 : 0;
      if (tol && levenshtein(w, p) <= tol) return true;
    }
  }
  return false;
}
