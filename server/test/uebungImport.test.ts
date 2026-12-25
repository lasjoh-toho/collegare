// Umwandlung beim Übungsimport (client/lib/uebungImport.ts); Moodle-XML braucht einen DOMParser und läuft hier nicht
import { describe, expect, it } from 'vitest';
import { fromGift, fromH5p, fromTable, importText } from '../../client/lib/uebungImport';

const brief = (t: any) => ({ type: t.type, prompt: t.prompt, text: t.text, gapMode: t.gapMode, options: t.options?.map((o: any) => [o.text, o.ok]), pairs: t.pairs?.map((p: any) => [p.a.text, p.b.text]) });

describe('Übungen importieren', () => {
  it('GIFT: Auswahl, Richtig/Falsch, Zuordnung, Lückenwort, Kurzantwort, Freitext', () => {
    const r = fromGift(`// Kommentar
::Stadt::Hauptstadt von Frankreich? {=Paris ~Rom#nein}

Die Erde ist rund. {T}

Ordne zu. {=Hund -> bellt =Katze -> miaut}

Der Rhein fließt in die {~Ostsee =Nordsee}.

Wer schrieb Faust? {=Goethe =J. W. von Goethe}

Pi ist ungefähr {#3.14:0.01}.

Erzähle. {}`);
    expect(r.tasks.map(brief)).toMatchObject([
      { type: 'choice', prompt: 'Hauptstadt von Frankreich?', options: [['Paris', true], ['Rom', false]] },
      { type: 'choice', options: [['Richtig', true], ['Falsch', false]] },
      { type: 'pairs', pairs: [['Hund', 'bellt'], ['Katze', 'miaut']] },
      { type: 'cloze', text: 'Der Rhein fließt in die [Nordsee|Ostsee].', gapMode: 'pick' },
      { type: 'cloze', text: '[Goethe;J. W. von Goethe]', gapMode: 'type' },
      { type: 'cloze', text: '[3.14;3,14]' },
    ]);
    expect(r.notes.map((n) => n.level)).toEqual(['part', 'ok', 'ok', 'ok', 'ok', 'part', 'skip']);
  });

  it('Tabellen: zwei Spalten Paare (Quizlet), mehr Spalten Auswahl; Kopfzeile fällt weg', () => {
    expect(fromTable('Begriff\tDefinition\nHund\tdog\nKatze\tcat').tasks.map(brief)).toMatchObject([{ type: 'pairs', pairs: [['Hund', 'dog'], ['Katze', 'cat']] }]);
    expect(fromTable('"Stadt; DE?";Berlin;Bonn').tasks.map(brief)).toMatchObject([{ type: 'choice', prompt: 'Stadt; DE?', options: [['Berlin', true], ['Bonn', false]] }]);
    expect(importText('x.csv', 'a,b\nc,d')?.tasks[0].type).toBe('pairs');
  });

  it('H5P: Fragensammlung mit Auswahl, Lücken, Wörter ziehen; nicht übernehmbare Teile werden genannt', () => {
    const r = fromH5p('H5P.QuestionSet 1.20', {
      introPage: { showIntroPage: true, introduction: '<p>Los &amp; gut</p>' },
      questions: [
        { library: 'H5P.MultiChoice 1.16', params: { question: '<p>2+2?</p>', answers: [{ text: '<div>4</div>', correct: true }, { text: '5', correct: false }], media: { type: { params: { file: { path: 'images/a.png' } } } } } },
        { library: 'H5P.Blanks 1.14', params: { text: 'Fülle', questions: ['<p>Rom ist *Hauptstadt/hauptstadt:Tipp* von [Italien].</p>'] } },
        { library: 'H5P.DragText 1.10', params: { taskDescription: 'Ziehe', textField: 'Der *Hund* bellt.', distractors: '*Katze*' } },
        { library: 'H5P.SingleChoiceSet 1.11', params: { choices: [{ question: 'A?', answers: ['ja', 'nein'] }] } },
        { library: 'H5P.Essay 1.5', params: {} },
      ],
    }, (p) => `https://x.example/${p}`);
    expect(r.intro).toBe('Los & gut');
    expect(r.tasks[0].img).toBe('https://x.example/images/a.png');
    expect(r.tasks.map(brief)).toMatchObject([
      { type: 'choice', options: [['4', true], ['5', false]] },
      { type: 'cloze', prompt: 'Fülle', text: 'Rom ist [Hauptstadt;hauptstadt] von \\[Italien].', gapMode: 'type' },
      { type: 'cloze', text: 'Der [Hund|Katze] bellt.', gapMode: 'bank' },
      { type: 'choice', prompt: 'A?', options: [['ja', true], ['nein', false]] },
    ]);
    expect(r.notes.map((n) => [n.level, n.what])).toEqual([
      ['ok', 'Frage 1 (Auswahl)'],
      ['part', 'Frage 2 (Lückentext)'],
      ['ok', 'Frage 3 (Wörter in Lücken ziehen)'],
      ['ok', 'Frage 4, Frage 1 (Auswahl)'],
      ['skip', 'Frage 5 (Freitext)'],
    ]);
  });
});
