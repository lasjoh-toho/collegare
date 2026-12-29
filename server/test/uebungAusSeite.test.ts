import { describe, expect, test } from 'vitest';
import { suggest } from '../../client/lib/uebungAusSeite';

const md = `## Ziele

**Großbritannien** suchte Rohstoffe, **Frankreich** Prestige. {Kolonie|abhängiges Gebiet} und {Protektorat|Schutzgebiet}.

1884 begann die Berliner Konferenz. 1914 brach der Erste Weltkrieg aus. Im Jahr 1960 wurden viele Staaten unabhängig.

![Karte der Kolonien · Bild: A](https://x/k.png)

![Hafen von Dakar](https://x/d.png)

## Großbritannien

- Indien
- Ägypten

## Frankreich

- Algerien
- Senegal

1. Konferenz einberufen
2. Grenzen ziehen
3. Verträge unterschreiben
`;

describe('Übungen aus einer Webseite', () => {
  const s = suggest(md);
  test('schlägt alle passenden Typen vor', () => {
    expect(s.map((x) => x.id)).toEqual(['begriffe', 'luecken', 'bilder', 'gruppen', 'reihe', 'zeit']);
  });
  test('Lückentext aus fetten Wörtern', () => {
    expect(s.find((x) => x.id === 'luecken')!.make().text).toBe('[Großbritannien] suchte Rohstoffe, [Frankreich] Prestige. Kolonie und Protektorat.');
  });
  test('Bilder, Gruppen, Zeitstrahl', () => {
    const b = s.find((x) => x.id === 'bilder')!.make();
    expect(b.pairs!.map((p) => [p.a.img, p.b.text])).toEqual([['https://x/k.png', 'Karte der Kolonien'], ['https://x/d.png', 'Hafen von Dakar']]);
    const g = s.find((x) => x.id === 'gruppen')!.make();
    expect(g.groups!.map((x) => [x.title, x.items.map((i) => i.text)])).toEqual([['Großbritannien', ['Indien', 'Ägypten']], ['Frankreich', ['Algerien', 'Senegal']]]);
    const z = s.find((x) => x.id === 'zeit')!.make();
    expect(z.lineItems!.map((x) => x.value)).toEqual([1884, 1914, 1960]);
    expect(z.lineItems![2].text).toBe('Wurden viele Staaten unabhängig.');
  });
});
