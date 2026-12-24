import { describe, expect, it } from 'vitest';
import { surnameMatches, surnameOf } from '../src/identity/nameMatch.js';

describe('Nachname zum Anmelden mit Zettel', () => {
  it('findet den Nachnamen', () => {
    expect(surnameOf('Max Mustermann')).toBe('Mustermann');
    expect(surnameOf('Anna Maria von Müller')).toBe('Maria von Müller');
    expect(surnameOf('Müller, Anna')).toBe('Müller');
    expect(surnameOf('Anna')).toBe('Anna');
  });
  it('prüft nur den Nachnamen, fehlertolerant', () => {
    expect(surnameMatches('Max Mustermann', 'Mustermann')).toBe(true);
    expect(surnameMatches('Max Mustermann', 'mustermnn')).toBe(true);
    expect(surnameMatches('Max Mustermann', 'Max')).toBe(false);
    expect(surnameMatches('Lea Müller', 'Mueller')).toBe(true);
    expect(surnameMatches('Lea von Müller', 'Müller')).toBe(true);
    expect(surnameMatches('Müller, Lea', 'Lea')).toBe(false);
  });
});
