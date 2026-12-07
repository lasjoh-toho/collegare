'use client';
/**
 * Text in Übungen (Aufgabenstellung, Einleitung): Absätze, Zeilenumbrüche, **fett** und *kursiv*. Kein HTML, damit
 * nichts aus dem Text als Code läuft.
 */
import { Fragment } from 'react';

function inline(s: string, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let last = 0;
  let k = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > last) out.push(s.slice(last, m.index));
    out.push(m[1] ? <strong key={`${key}-${k++}`}>{m[1]}</strong> : <em key={`${key}-${k++}`}>{m[2]}</em>);
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

export function UebungText({ text }: { text: string }) {
  const paras = text.trim().split(/\n{2,}/);
  return (
    <>
      {paras.map((p, i) => (
        <p key={i} style={{ margin: i ? '0.5em 0 0' : 0 }}>
          {p.split('\n').map((line, j) => (
            <Fragment key={j}>
              {j > 0 && <br />}
              {inline(line, `${i}-${j}`)}
            </Fragment>
          ))}
        </p>
      ))}
    </>
  );
}
