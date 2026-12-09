/** Text, in dem Adressen anklickbar sind (Quellenangaben, lib/linkify.ts) */
import { linkParts } from '@/lib/linkify';

export function Linked({ text }: { text: string }) {
  return (
    <>
      {linkParts(text).map((p, i) =>
        p.href ? (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" onDoubleClick={(e) => e.stopPropagation()}>
            {p.text}
          </a>
        ) : (
          p.text
        ),
      )}
    </>
  );
}
