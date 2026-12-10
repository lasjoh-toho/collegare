'use client';
/**
 * KI-Hilfe in den Editoren (Wunsch Jo, 10. Dezember 2026):
 *   - „KI“ (nur Lehrkräfte): markierten Text überarbeiten (verbessern, kürzen, einfacher, ausführlicher, Aufgaben dazu)
 *     oder mit eigenem Auftrag neu schreiben lassen. Das Ergebnis erscheint erst zur Ansicht und lässt sich ändern;
 *     übernommen wird nur, was die Lehrkraft übernimmt (Rückgängig mit Strg+Z).
 *   - „Sprache“: Rechtschreibung, Zeichensetzung, Grammatik prüfen. Die Stellen stehen als Liste; ein Klick markiert
 *     sie im Text. Lernende sehen die Verbesserung nur, wenn die Lehrkraft es eingestellt hat, sonst Fehlerart und Hinweis.
 * Ohne Freigabe (AiHelpContext) erscheinen die Knöpfe nicht.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, post } from '@/lib/api';
import { insertAt, offsetsOf, rangeAt, SPELL_LABEL, textOf, useAiHelp, type AiTarget } from '@/lib/aiHelp';
import { Icon } from './Icon';
import k from './kihilfe.module.css';

type Mode = 'write' | 'spell';
interface Source {
  range: Range;
  /** etwas markiert (sonst der ganze Text) */
  selected: boolean;
  text: string;
  /** Anfang des Ausschnitts im ganzen Text */
  base: number;
}
interface Match {
  start: number;
  end: number;
  quote: string;
  type: string;
  fix?: string;
  hint: string;
  done?: 'applied' | 'ignored';
}

const ACTIONS: [string, string, string][] = [
  ['verbessern', 'Verbessern', 'klarer und sprachlich richtig, gleiche Länge'],
  ['kuerzen', 'Kürzen', 'etwa auf die Hälfte'],
  ['einfacher', 'Einfacher', 'einfache Sprache, Fachbegriffe erklärt'],
  ['ausfuehrlicher', 'Ausführlicher', 'genauer erklärt, mit Beispiel'],
  ['aufgaben', 'Aufgaben dazu', 'drei Aufgaben mit Operatoren'],
];

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Der KI-Dienst ist gerade nicht erreichbar.');

/** Knöpfe und Fenster für einen Editor. render: eigene Knöpfe (Menüband des Arbeitsblatts), sonst kleine Knöpfe für Leisten */
export function useKiHilfe(target: AiTarget) {
  const ai = useAiHelp();
  const [mode, setMode] = useState<Mode | null>(null);
  const [src, setSrc] = useState<Source | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);

  function open(m: Mode) {
    const el = target.el();
    if (!el) return;
    const map = textOf(el);
    const saved = target.range();
    let range: Range;
    let selected = false;
    let text = map.text;
    let base = 0;
    if (saved && !saved.collapsed && el.contains(saved.commonAncestorContainer)) {
      const off = offsetsOf(map, saved);
      if (off && off[1] > off[0]) {
        range = saved.cloneRange();
        selected = true;
        text = map.text.slice(off[0], off[1]);
        base = off[0];
      } else range = wholeRange(el);
    } else {
      range = wholeRange(el);
      // kein Text markiert, aber Schreibmarke gesetzt: neuer Text kommt dorthin
      if (saved && saved.collapsed && el.contains(saved.startContainer) && !map.text.trim()) range = saved.cloneRange();
    }
    setSrc({ range, selected, text: text.replace(/\n+$/, ''), base });
    // neben das Feld (rechts, sonst links), damit Text und Liste zugleich zu sehen sind; ist kein Platz, darunter
    const r = el.getBoundingClientRect();
    const right = innerWidth - r.right - 16;
    const leftRoom = r.left - 16;
    const room = Math.max(right, leftRoom);
    // daneben ab 320 Bildpunkten Platz, dann so breit wie es geht (höchstens 420)
    const w = room >= 320 ? Math.min(420, room) : Math.min(420, innerWidth - 16);
    const want = Math.min(560, innerHeight * 0.7);
    const side = room < 320 ? null : right >= w ? r.right + 8 : r.left - w - 8;
    let left: number;
    let top: number;
    if (side !== null) {
      left = side;
      top = Math.max(8, Math.min(r.top, innerHeight - want - 8));
    } else {
      const sr = selected ? range.getBoundingClientRect() : null;
      left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8));
      top = (sr && sr.height ? Math.min(sr.bottom, r.bottom) : Math.min(r.bottom, innerHeight - 8)) + 8;
      if (innerHeight - top < Math.min(want, 320)) top = Math.max(8, innerHeight - want - 8);
    }
    setPos({ left, top, width: w, maxHeight: innerHeight - top - 8 });
    setMode(m);
  }

  const close = () => {
    setMode(null);
    setSrc(null);
  };

  const buttons = (cls = 'btn'): ReactNode =>
    ai && (ai.write || ai.spelling) ? (
      <>
        {ai.write && (
          <button
            type="button"
            className={`${cls} ${mode === 'write' ? 'on' : ''}`}
            onClick={() => (mode === 'write' ? close() : open('write'))}
            title="KI-Hilfe: markierten Text überarbeiten oder neu schreiben lassen (ohne Markierung: der ganze Text)"
          >
            <Icon name="spark" size={14} /> KI
          </button>
        )}
        {ai.spelling && (
          <button
            type="button"
            className={`${cls} ${mode === 'spell' ? 'on' : ''}`}
            onClick={() => (mode === 'spell' ? close() : open('spell'))}
            title="Sprachrichtigkeit mit KI prüfen: Rechtschreibung, Zeichensetzung, Grammatik (ohne Markierung: der ganze Text)"
          >
            <Icon name="abc" size={14} /> Sprache
          </button>
        )}
      </>
    ) : null;

  const panel =
    ai && mode && src && pos
      ? createPortal(
          <div
            className={k.panel}
            style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight }}
            role="dialog"
            aria-label={mode === 'write' ? 'KI-Hilfe' : 'Sprache prüfen'}
            onMouseDown={(e) => (e.target as Element).closest('button') && e.preventDefault()}
          >
            {mode === 'write' ? (
              <WritePanel projectId={ai.projectId} target={target} src={src} onClose={close} />
            ) : (
              <SpellPanel projectId={ai.projectId} fixAllowed={ai.fix} teacher={ai.teacher} target={target} src={src} onClose={close} />
            )}
          </div>,
          document.body,
        )
      : null;

  return { available: !!ai && (ai.write || ai.spelling), write: !!ai?.write, spelling: !!ai?.spelling, open, close, mode, buttons, panel };
}

function wholeRange(el: HTMLElement): Range {
  const r = document.createRange();
  r.selectNodeContents(el);
  return r;
}

function Head({ title, sub, onClose }: { title: string; sub: string; onClose: () => void }) {
  return (
    <div className={k.head}>
      <div className="grow">
        <strong>{title}</strong>
        <div className={k.sub}>{sub}</div>
      </div>
      <button type="button" className="btn icon" onClick={onClose} title="Schließen (Esc)" aria-label="Schließen">
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

function useEsc(onClose: () => void) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [onClose]);
}

function WritePanel({ projectId, target, src, onClose }: { projectId: number; target: AiTarget; src: Source; onClose: () => void }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [task, setTask] = useState('');
  const [result, setResult] = useState<string | null>(null);
  useEsc(onClose);
  const empty = !src.text.trim();

  async function run(action: string) {
    setBusy(action);
    setError('');
    try {
      const r = await post<{ text: string }>(`/api/projects/${projectId}/ki/schreiben`, { action, text: src.text.slice(0, 12_000), instruction: task });
      setResult(r.text);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy('');
    }
  }

  function take(how: 'replace' | 'after') {
    if (result === null) return;
    insertAt(target, src.range, result, empty ? 'replace' : how);
    onClose();
  }

  const sub = empty
    ? 'Neuer Text an der Schreibmarke'
    : src.selected
      ? `Markierter Text, ${src.text.length.toLocaleString('de-DE')} Zeichen`
      : `Ganzer Text, ${src.text.length.toLocaleString('de-DE')} Zeichen`;
  return (
    <>
      <Head title="KI-Hilfe" sub={sub} onClose={onClose} />
      {result === null ? (
        <>
          {!empty && (
            <div className={k.actions}>
              {ACTIONS.map(([a, l, h]) => (
                <button key={a} type="button" className="btn" disabled={!!busy} onClick={() => void run(a)} title={h}>
                  {busy === a ? '…' : l}
                </button>
              ))}
            </div>
          )}
          <form
            className={k.ask}
            onSubmit={(e) => {
              e.preventDefault();
              if (task.trim()) void run('frei');
            }}
          >
            <textarea
              rows={2}
              value={task}
              maxLength={1000}
              autoFocus={empty}
              onChange={(e) => setTask(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), task.trim() && void run('frei'))}
              placeholder={
                empty ? 'Was soll hier stehen? z. B. Kurze Einführung in die Hyperinflation 1923 für Klasse 10' : 'Eigener Auftrag, z. B. „als Tabelle der Ursachen und Folgen“ oder „auf Englisch“'
              }
            />
            <button type="submit" className="btn primary" disabled={!task.trim() || !!busy}>
              {busy === 'frei' ? '…' : empty ? 'Schreiben' : 'Los'}
            </button>
          </form>
          {busy && <p className={k.sub}>Die KI schreibt … das kann bei Diensten im Schulnetz eine Weile dauern.</p>}
        </>
      ) : (
        <>
          <textarea className={k.result} value={result} onChange={(e) => setResult(e.target.value)} rows={Math.min(14, Math.max(4, result.split('\n').length + 1))} aria-label="Vorschlag der KI" />
          <p className={k.sub}>Vorschlag der KI: bitte prüfen. Du kannst ihn hier noch ändern; Strg+Z nimmt die Übernahme zurück.</p>
          <div className={k.row}>
            <button type="button" className="btn" onClick={() => setResult(null)}>
              Zurück
            </button>
            <span className="grow" />
            {!empty && (
              <button type="button" className="btn" onClick={() => take('after')}>
                Dahinter einfügen
              </button>
            )}
            <button type="button" className="btn primary" onClick={() => take('replace')}>
              {empty ? 'Einfügen' : 'Ersetzen'}
            </button>
          </div>
        </>
      )}
      {error && <div className="error">{error}</div>}
    </>
  );
}

function SpellPanel({ projectId, fixAllowed, teacher, target, src, onClose }: { projectId: number; fixAllowed: boolean; teacher: boolean; target: AiTarget; src: Source; onClose: () => void }) {
  const [list, setList] = useState<Match[] | null>(null);
  const [error, setError] = useState('');
  const [cur, setCur] = useState(-1);
  const started = useRef(false);
  useEsc(onClose);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!src.text.trim()) {
      setError('Hier steht noch kein Text.');
      return;
    }
    post<{ matches: Match[] }>(`/api/projects/${projectId}/ki/sprache`, { text: src.text.slice(0, 12_000) }).then(
      (r) => setList(r.matches.map((m) => ({ ...m, start: m.start + src.base, end: m.end + src.base }))),
      (e) => setError(errText(e)),
    );
  }, [projectId, src]);

  /** Stelle im aktuellen Text: wo sie war, sonst das nächste Vorkommen des Zitats */
  function locate(m: Match) {
    const el = target.el();
    if (!el) return null;
    const map = textOf(el);
    let s = m.start;
    if (map.text.slice(s, s + m.quote.length) !== m.quote) {
      let best = -1;
      for (let i = map.text.indexOf(m.quote); i >= 0; i = map.text.indexOf(m.quote, i + 1)) if (best < 0 || Math.abs(i - m.start) < Math.abs(best - m.start)) best = i;
      if (best < 0) return null;
      s = best;
    }
    const r = rangeAt(map, s, s + m.quote.length);
    return r ? { range: r, start: s } : null;
  }

  function show(i: number) {
    const m = list?.[i];
    if (!m) return;
    setCur(i);
    const at = locate(m);
    if (!at) return;
    const sel = getSelection();
    sel?.removeAllRanges();
    sel?.addRange(at.range);
    (at.range.startContainer.parentElement ?? target.el())?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function apply(i: number) {
    const m = list?.[i];
    if (!m || m.fix === undefined) return;
    const at = locate(m);
    if (!at) {
      setList((l) => l && l.map((x, j) => (j === i ? { ...x, done: 'ignored' } : x)));
      return;
    }
    insertAt(target, at.range, m.fix, 'replace');
    const delta = m.fix.length - m.quote.length;
    setList((l) => l && l.map((x, j) => (j === i ? { ...x, done: 'applied' } : x.start > at.start ? { ...x, start: x.start + delta, end: x.end + delta } : x)));
  }

  function applyAll() {
    // von hinten nach vorn: die Stellen davor verschieben sich nicht
    const idx = (list ?? []).map((m, i) => [m, i] as const).filter(([m]) => !m.done && m.fix !== undefined);
    for (const [, i] of idx.reverse()) apply(i);
  }

  const open = list?.filter((m) => !m.done) ?? [];
  const sub = src.selected ? 'Markierter Text' : 'Ganzer Text';
  return (
    <>
      <Head title="Sprache prüfen" sub={`${sub} · Rechtschreibung, Zeichensetzung, Grammatik`} onClose={onClose} />
      {list === null && !error && <p className={k.sub}>Die KI liest den Text …</p>}
      {list && list.length === 0 && <p>Keine Fehler gefunden. Die KI findet nicht alles: lies trotzdem selbst noch einmal.</p>}
      {list && list.length > 0 && (
        <>
          <ol className={k.list}>
            {list.map((m, i) => (
              <li key={i} className={`${k.item} ${i === cur ? k.cur : ''} ${m.done ? k.done : ''}`} onClick={() => !m.done && show(i)}>
                <div className={k.itemHead}>
                  <span className={`chip ${k.type}`}>{SPELL_LABEL[m.type] ?? m.type}</span>
                  <span className={k.quote}>{m.quote}</span>
                  {m.fix !== undefined && (
                    <>
                      <span aria-hidden>→</span>
                      <span className={k.fix}>{m.fix || '(weg)'}</span>
                    </>
                  )}
                  {m.done && <span className={k.sub}>{m.done === 'applied' ? 'übernommen' : 'übergangen'}</span>}
                </div>
                {m.hint && m.hint !== SPELL_LABEL[m.type] && <div className={k.hint}>{m.hint}</div>}
                {!m.done && (
                  <div className={k.row}>
                    <button type="button" className="btn" onClick={(e) => (e.stopPropagation(), show(i))}>
                      Zeigen
                    </button>
                    {m.fix !== undefined && (
                      <button type="button" className="btn primary" onClick={(e) => (e.stopPropagation(), apply(i))}>
                        Übernehmen
                      </button>
                    )}
                    <button type="button" className="btn" onClick={(e) => (e.stopPropagation(), setList((l) => l && l.map((x, j) => (j === i ? { ...x, done: 'ignored' } : x))))}>
                      Übergehen
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ol>
          <div className={k.row}>
            <span className={k.sub}>{open.length ? `${open.length} offen` : 'Alles durchgesehen.'}</span>
            <span className="grow" />
            {fixAllowed && open.some((m) => m.fix !== undefined) && (
              <button type="button" className="btn" onClick={applyAll}>
                Alle übernehmen
              </button>
            )}
          </div>
          {!fixAllowed && !teacher && <p className={k.sub}>Die Verbesserung schreibst du selbst: Klick auf einen Eintrag markiert die Stelle im Text.</p>}
        </>
      )}
      {error && <div className="error">{error}</div>}
    </>
  );
}
