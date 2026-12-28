// Lernseite: Tabellen und tiefere Überschriften (client/lib/tufte.ts, tufteEdit.ts), Jo 28. Dezember 2026
import { describe, expect, it } from 'vitest';
import { readTable, renderTufte } from '../../client/lib/tufte';
import { tufteToEdit } from '../../client/lib/tufteEdit';

const md = `## Imperialismus

| Macht | Kolonien |
| --- | --- |
| **Großbritannien** | Indien, Ägypten |
| Deutschland | Togo \\| Kamerun |

#### Ziele
Text danach.
`;

describe('Lernseite: Tabellen', () => {
  it('liest Kopfzeile und Zeilen, \\| bleibt im Text', () => {
    const t = readTable(md.split('\n'), 2)!;
    expect(t.rows).toEqual([['Macht', 'Kolonien'], ['**Großbritannien**', 'Indien, Ägypten'], ['Deutschland', 'Togo \\| Kamerun']]);
    expect(t.next).toBe(6);
  });
  it('zeigt eine Tabelle mit Kopf und tiefe Überschriften', () => {
    const h = renderTufte(md);
    expect(h).toContain('<thead><tr><th>Macht</th><th>Kolonien</th></tr></thead>');
    expect(h).toContain('<td><strong>Großbritannien</strong></td>');
    expect(h).toContain('<td>Togo | Kamerun</td>');
    expect(h).toContain('<h4>Ziele</h4>');
    expect(h).toContain('<p>Text danach.</p>');
  });
  it('Editor: Tabelle als bearbeitbare Zellen', () => {
    const e = tufteToEdit(md);
    expect(e).toContain('<table class="ed-table"><tbody><tr><th>Macht</th><th>Kolonien</th></tr>');
    expect(e).toContain('<h4>Ziele</h4>');
  });
});
