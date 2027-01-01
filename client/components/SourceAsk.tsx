'use client';
/**
 * Frage nach der Quelle beim Einsetzen von Text von außen (lib/sourcePaste.ts, Wunsch Jo 9. Dezember 2026). Ohne
 * Angabe kommt der Text nicht hinein; die Quelle wandert danach beim Weiterkopieren in Collegare mit.
 *
 * Zwei Wege (Wunsch Jo, 1. Januar 2027): „Neu anlegen“ oder „Quelle schon angelegt“. Beim zweiten filtert ein
 * Suchfeld die Quellen aus den Notizen und früheren Einfügungen; Seitenzahl oder Prompt lassen sich dazuschreiben.
 */
import { useEffect, useMemo, useState } from 'react';
import { get } from '@/lib/api';
import type { ClipSource } from '@/lib/clip';
import { CITE_RULE, PASTE_ANSWERS } from '@/lib/pasteRules';
import type { SourceRequest } from '@/lib/sourcePaste';
import e from './cardeditor.module.css';

export interface KnownSource {
  label: string;
  detail: string;
  url: string;
  from: 'notiz' | 'einfuegen';
}

/** Liste einmal je Projekt laden; neue Angaben dieser Sitzung kommen vorne dazu */
const cache = new Map<number, KnownSource[]>();
function remember(projectId: number, s: KnownSource) {
  const list = (cache.get(projectId) ?? []).filter((x) => x.label.toLowerCase() !== s.label.toLowerCase());
  cache.set(projectId, [s, ...list]);
}

/** „12“ wird „S. 12“, alles andere hängt so an, wie es dasteht */
export function withDetail(label: string, extra: string): string {
  const x = extra.trim();
  if (!x) return label;
  return `${label}, ${/^\d+([–-]\d+)?\s*f{0,2}\.?$/.test(x) ? 'S. ' + x : x}`;
}

export function SourceAsk({ req, projectId, onDone }: { req: SourceRequest; projectId: number; onDone: (s: ClipSource | null) => void }) {
  const [known, setKnown] = useState<KnownSource[] | null>(cache.get(projectId) ?? null);
  const [way, setWay] = useState<'new' | 'known'>(known?.length ? 'known' : 'new');
  const [answer, setAnswer] = useState<ClipSource['answer']>('quote');
  const [note, setNote] = useState('');
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<KnownSource | null>(null);
  const [extra, setExtra] = useState('');
  useEffect(() => {
    if (cache.has(projectId)) return;
    get<{ items: KnownSource[] }>(`/api/projects/${projectId}/einfuegen/quellenliste`).then(
      (r) => {
        cache.set(projectId, r.items);
        setKnown(r.items);
        if (r.items.length) setWay((w) => (note ? w : 'known'));
      },
      () => setKnown([]),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (known ?? []).filter((s) => words.every((w) => (s.label + ' ' + s.detail + ' ' + s.url).toLowerCase().includes(w))).slice(0, 60);
  }, [known, q]);
  const ok = way === 'new' ? note.trim().length >= 2 : !!pick;
  const preview = req.text.trim().replace(/\s+/g, ' ');
  const chars = [...req.text].length;
  const submit = () => {
    if (!ok) return;
    if (way === 'new') {
      const n = note.trim().slice(0, 1000);
      if (answer !== 'draft') remember(projectId, { label: n, detail: '', url: '', from: 'einfuegen' });
      return onDone({ answer, note: n });
    }
    const p = pick!;
    const base = p.url && !p.label.includes(p.url) ? `${p.label} (${p.url})` : p.label;
    onDone({ answer: 'quote', note: withDetail(base, extra).slice(0, 1000) });
  };
  return (
    <div className="modal-bg" style={{ zIndex: 70 }} data-paste-free onPointerDown={(ev) => ev.target === ev.currentTarget && onDone(null)}>
      <form
        className="modal"
        role="dialog"
        aria-label="Quelle angeben"
        onSubmit={(ev) => {
          ev.preventDefault();
          submit();
        }}
        onKeyDown={(ev) => {
          if (ev.key !== 'Escape') return;
          // Esc schließt nur die Frage, nicht den Editor darunter
          ev.stopPropagation();
          ev.nativeEvent.stopImmediatePropagation();
          onDone(null);
        }}
      >
        <h2>Quelle angeben</h2>
        <p style={{ margin: 0 }}>{CITE_RULE} Was von außen kommt, lässt sich deshalb nur mit Quellenangabe einfügen.</p>
        <blockquote className="muted" style={{ margin: 0, padding: '6px 10px', borderLeft: '3px solid var(--line)', fontSize: 13, maxHeight: 96, overflow: 'auto' }}>
          {preview.length > 400 ? preview.slice(0, 400) + ' …' : preview}
          <br />
          <small>
            {chars} Zeichen · {req.place}
          </small>
        </blockquote>
        <div className="seg" role="tablist" style={{ alignSelf: 'start' }}>
          <button type="button" role="tab" aria-selected={way === 'new'} className={`btn ${way === 'new' ? 'on' : ''}`} onClick={() => setWay('new')}>
            Neu anlegen
          </button>
          <button type="button" role="tab" aria-selected={way === 'known'} className={`btn ${way === 'known' ? 'on' : ''}`} onClick={() => setWay('known')}>
            Quelle schon angelegt
          </button>
        </div>
        {way === 'new' ? (
          <fieldset className={e.ask}>
            <legend>Woher stammt der Text?</legend>
            {PASTE_ANSWERS.map((o) => (
              <label key={o.key} className={e.opt}>
                <input type="radio" name="quelle-art" checked={answer === o.key} onChange={() => setAnswer(o.key)} /> {o.label}
              </label>
            ))}
            <input autoFocus value={note} onChange={(ev) => setNote(ev.target.value)} maxLength={1000} placeholder={PASTE_ANSWERS.find((o) => o.key === answer)?.hint} aria-label="Quellenangabe" />
          </fieldset>
        ) : (
          <fieldset className={e.ask}>
            <legend>Welche Quelle?</legend>
            <input autoFocus type="search" value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Suchen" aria-label="Quellen durchsuchen" />
            <div role="listbox" aria-label="Angelegte Quellen" style={{ maxHeight: 190, overflow: 'auto', display: 'grid', gap: 2, margin: '2px 0' }}>
              {known === null && <span className="muted">Quellen werden geladen …</span>}
              {known !== null && !shown.length && (
                <span className="muted">
                  {known.length ? 'Keine passende Quelle.' : 'Noch keine Quelle angelegt.'}{' '}
                  <button type="button" className="btn" style={{ height: 24 }} onClick={() => setWay('new')}>
                    Neu anlegen
                  </button>
                </span>
              )}
              {shown.map((s, i) => {
                const on = pick === s;
                return (
                  <button
                    key={i}
                    type="button"
                    role="option"
                    aria-selected={on}
                    onClick={() => setPick(s)}
                    onDoubleClick={() => {
                      setPick(s);
                      setTimeout(() => (document.getElementById('quelle-extra') as HTMLInputElement | null)?.focus(), 0);
                    }}
                    style={{
                      textAlign: 'left',
                      border: '1px solid ' + (on ? 'var(--accent)' : 'transparent'),
                      background: on ? 'color-mix(in srgb, var(--accent) 10%, transparent)' : 'transparent',
                      borderRadius: 6,
                      padding: '4px 8px',
                      cursor: 'pointer',
                      color: 'inherit',
                      font: 'inherit',
                    }}
                  >
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.label}</div>
                    {(s.detail || s.url) && (
                      <small className="muted" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {[s.detail, s.url].filter(Boolean).join(' · ')}
                      </small>
                    )}
                  </button>
                );
              })}
            </div>
            <input id="quelle-extra" value={extra} onChange={(ev) => setExtra(ev.target.value)} maxLength={300} placeholder="Seitenzahl oder Prompt (freiwillig)" aria-label="Seitenzahl oder Prompt" />
          </fieldset>
        )}
        <div className="row">
          <span className="muted">Die Quelle bleibt beim Text, auch wenn er in Collegare weiterkopiert wird.</span>
          <span className="grow" />
          <button type="button" className="btn" onClick={() => onDone(null)}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary" disabled={!ok}>
            Mit Quelle einfügen
          </button>
        </div>
      </form>
    </div>
  );
}
