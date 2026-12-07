'use client';
/**
 * Erklärungen mit Gliederung und Bildern der Knöpfe (Wunsch Jo, 7. Dezember 2026). Kleine Schreibweise, auch für
 * eigene Texte der Lehrkraft:
 *   ## Überschrift        Abschnitt
 *   - Punkt               Liste
 *   **fett**
 *   [[+ Idee]]            Knopf mit Aufschrift
 *   [[icon:search]]       Knopf mit Symbol, [[icon:search|Lupe]] mit Symbol und Wort
 * Leerzeilen trennen Absätze. Ohne diese Zeichen bleibt ein Text wie bisher.
 */
import { Fragment, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import st from './info.module.css';

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\[\[(icon:([a-zA-Z]+)(?:\|([^\]]+))?|[^\]]+)\]\]|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[4] !== undefined) out.push(<strong key={k}>{m[4]}</strong>);
    else if (m[2])
      out.push(
        <span key={k} className={st.chip} aria-label={m[3] ?? m[2]}>
          <Icon name={m[2] as IconName} size={13} />
          {m[3] && <span>{m[3]}</span>}
        </span>,
      );
    else out.push(<span key={k} className={st.chip}>{m[1]}</span>);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function InfoText({ text }: { text: string }) {
  // Abschnitte an „## “
  const parts = text.split(/\n(?=## )/);
  return (
    <>
      {parts.map((part, si) => {
        const head = /^## (.+)\n?/.exec(part);
        const body = head ? part.slice(head[0].length) : part;
        const blocks = body.split(/\n{2,}/).filter((b) => b.trim());
        // Absatz und Liste dürfen sich in einem Block abwechseln: Zeilen mit „- “ bilden zusammen eine Liste
        const content = blocks.flatMap((b, bi) => {
          const runs: { list: boolean; lines: string[] }[] = [];
          for (const l of b.split('\n').filter((x) => x.trim())) {
            const list = /^\s*- /.test(l);
            const last = runs[runs.length - 1];
            if (last && last.list === list) last.lines.push(l);
            else runs.push({ list, lines: [l] });
          }
          return runs.map((r, ri) =>
            r.list ? (
              <ul key={`${bi}-${ri}`} className={st.list}>
                {r.lines.map((l, li) => (
                  <li key={li}>{inline(l.replace(/^\s*- /, ''), `${si}-${bi}-${ri}-${li}`)}</li>
                ))}
              </ul>
            ) : (
              <p key={`${bi}-${ri}`} className={st.text}>
                {inline(r.lines.join('\n'), `${si}-${bi}-${ri}`)}
              </p>
            ),
          );
        });
        return head ? (
          <section key={si} className={st.sec}>
            <h4 className={st.secHead}>{inline(head[1], `h${si}`)}</h4>
            {content}
          </section>
        ) : (
          <Fragment key={si}>{content}</Fragment>
        );
      })}
    </>
  );
}
