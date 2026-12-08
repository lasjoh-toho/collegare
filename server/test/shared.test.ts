import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('gemeinsamer Code', () => {
  it('Prüflogik der Übungen ist im Server dieselbe wie in der Lernansicht', () => {
    // server/src/shared/uebung.ts ist eine Kopie von client/lib/uebung.ts: nach Änderungen dort wieder kopieren
    const a = readFileSync(new URL('../../client/lib/uebung.ts', import.meta.url), 'utf8');
    const b = readFileSync(new URL('../src/shared/uebung.ts', import.meta.url), 'utf8');
    expect(b).toBe(a);
  });
});
