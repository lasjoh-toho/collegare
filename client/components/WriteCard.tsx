'use client';
/**
 * Ein Abschnitt der Ausarbeitung als Karte (Wunsch Jo, 21. November 2026): nur die Überschrift aus der Gliederung,
 * keine eigene Leiste. Seit dem 27. Dezember 2026 (Jo) auch beim Schreiben keine Leiste mehr: Markieren zeigt die Formate
 * und „Referenz“ über der Markierung, ein Doppelklick die Bausteine zum Einfügen. Präsentation und Ausarbeitung sind
 * Vorder- und Rückseite derselben Karte (`flip`). Geschrieben wird links, Randnotizen, Bemerkungen und Bildunterschriften stehen schon beim
 * Schreiben rechts am Rand, so wie später auf der Seite. Werkzeuge erscheinen über der Markierung; im Rand der Karte, in
 * der gerade geschrieben wird, stehen die Bausteine zum Einsetzen an der Schreibmarke.
 *
 * Gespeichert wird Markdown wie bei den Lernseiten (lib/tufte.ts) mit dem Stand `rev`: Wer gleichzeitig mit einem
 * älteren Stand speichert, überschreibt nicht unbemerkt; der andere Text bleibt als frühere Fassung erhalten.
 */
import { clipboardImage, fetchWebImage } from './ImageMenu';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { RichText, type EditorApi } from './RichText';
import { SPLIT_HTML, editToTufte, glossHtml, imageHtml, noteHtml, tufteToEdit, videoHtml } from '@/lib/tufteEdit';
import { videoEmbed } from '@/lib/tufte';
import { API_URL, BASE_PATH, ApiError, get, post } from '@/lib/api';
import { isChatDrag, readChatDrop } from '@/lib/chatDrag';
import w from './writecard.module.css';
import { ScanDialog } from './ScanDialog';

export interface WriteDoc {
  id: number;
  sectionId: string;
  sectionTitle: string;
  cardId: string | null;
  title: string;
  ownerId: number | null;
  doneAt: number | null;
  body: string | null;
  rev: number;
  textBy: number | null;
  textAt: number | null;
  office: boolean;
  /** Kommentare der Lehrkraft (Post-its) */
  comments?: DocComment[];
}

export interface DocComment {
  id: number;
  by: number;
  name: string;
  body: string;
  at: number;
  doneAt: number | null;
}

type Atom = { el: HTMLElement; api: EditorApi; kind: 'note' | 'margin' | 'gloss' | 'img'; text: string; extra: string; full: boolean };

/** Bild verkleinern (längste Seite 1600 px) und als data:-Adresse zurückgeben (wie bei den Lernseiten). */
async function shrink(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function putText(id: number, body: string, rev: number, keepalive = false): Promise<{ ok: true; rev: number } | { ok: false; status: number; error: string; body?: string; rev?: number; by?: number | null }> {
  const res = await fetch(`${API_URL}${BASE_PATH}/api/documents/${id}/text`, {
    method: 'PUT',
    credentials: 'include',
    keepalive: keepalive && body.length < 60_000,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ body, rev }),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok) return { ok: true, rev: Number(json.rev) };
  return { ok: false, status: res.status, error: typeof json.error === 'string' ? json.error : `Fehler ${res.status}`, body: json.body as string | undefined, rev: json.rev as number | undefined, by: json.by as number | null | undefined };
}

/** Markierten Text in ein Element setzen (Hervorheben, Begriff); ist schon eines drumherum, wird es aufgelöst */
function wrapSelection(box: HTMLElement | null, make: () => HTMLElement, sameAs: string): HTMLElement | null {
  const sel = getSelection();
  if (!box || !sel || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  if (!box.contains(range.commonAncestorContainer)) return null;
  const anc = range.commonAncestorContainer;
  const inside = (anc instanceof Element ? anc : anc.parentElement)?.closest(sameAs);
  if (inside && box.contains(inside)) {
    inside.replaceWith(...inside.childNodes);
    return null;
  }
  if (range.collapsed) return null;
  const el = make();
  el.appendChild(range.extractContents());
  range.insertNode(el);
  sel.removeAllRanges();
  const after = document.createRange();
  after.setStartAfter(el);
  after.collapse(true);
  sel.addRange(after);
  return el;
}

export function WriteCard({
  doc,
  meId,
  canEdit,
  owner,
  writer,
  remote,
  mayFinish,
  mayReopen,
  onFinish,
  onReopen,
  onBody,
  onOffice,
  show,
  kind = 'ausarb',
  onNote,
  commentFor = null,
  onComment,
  onCommentState,
  flip,
  onBracket,
  joined,
  local = false,
  head,
}: {
  doc: WriteDoc;
  meId: number;
  canEdit: boolean;
  owner: string | null;
  /** Name, wer zuletzt geschrieben hat */
  writer: (uid: number | null) => string | null;
  /** neuer Stand von jemand anderem (aus dem Socket) */
  remote: { rev: number; by: number } | undefined;
  mayFinish: boolean;
  mayReopen: boolean;
  onFinish: () => void;
  onReopen: () => void;
  onBody: (id: number, body: string) => void;
  onOffice: () => void;
  show: (msg: string) => void;
  /** Linie: Text der Ausarbeitung oder Präsentation (Präsentation: Rand = Notizen für den Vortrag) */
  kind?: 'ausarb' | 'praes';
  /** Notiz wurde in diesen Text gezogen (für die Marke an der Notiz) */
  onNote?: (docId: number, noteId: number, text: string) => void;
  /** Lehrkraft liest nur mit: Klick ins Panel öffnet ein Post-it „Kommentar für die Gruppe …“ (Name der Gruppe) */
  commentFor?: string | null;
  onComment?: (docId: number, body: string) => Promise<boolean>;
  onCommentState?: (docId: number, commentId: number, change: { done?: boolean; remove?: boolean }) => void;
  /** Karte umdrehen: Vorderseite Präsentation, Rückseite Ausarbeitung */
  flip?: FlipCtl;
  /** „Ausklammern“: markierte Stelle (als Markdown) an die Karte geben; cut nimmt sie hier heraus */
  onBracket?: (md: string, cut: () => void) => void;
  /** an den Titel der Gliederung angesetzt: ohne eigenen Titel und obere Kante (Jo, 27. Dezember 2026) */
  joined?: boolean;
  /** nur im Browser (Zwischenansicht „Aus Moodle übernehmen“): nichts speichern, nur onBody melden */
  local?: boolean;
  /** eigener Kopf statt des Titels (Zwischenansicht: Titel, Ebene, Weglassen) */
  head?: ReactNode;
}) {
  const [postit, setPostit] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [body, setBody] = useState(doc.body ?? '');
  const [state, setState] = useState<'' | 'dirty' | 'saving' | 'saved' | 'error'>('');
  const [focused, setFocused] = useState(false);
  const [atom, setAtom] = useState<Atom | null>(null);
  const [menu, setMenu] = useState(false);
  const [revs, setRevs] = useState<{ id: number; at: number; by: number | null; reason: string; length: number }[] | null>(null);
  const [peek, setPeek] = useState<{ id: number; body: string } | null>(null);
  const rev = useRef(doc.rev);
  const latest = useRef(body);
  const savedBody = useRef(doc.body ?? '');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(false);
  const apiRef = useRef<EditorApi | null>(null);
  /** „Bild aufnehmen“ mit dem Scanner aus Autogra.fi (Wunsch Jo, 24. November 2026) */
  const [scan, setScan] = useState(false);
  const [dropY, setDropY] = useState<number | null>(null);
  const card = useRef<HTMLElement>(null);
  const showRef = useRef(show);
  showRef.current = show;

  const save = useCallback(
    async (keepalive = false) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (busy.current || latest.current === savedBody.current) return;
      busy.current = true;
      setState('saving');
      const text = latest.current;
      try {
        let r = await putText(doc.id, text, rev.current, keepalive);
        if (!r.ok && r.status === 409 && typeof r.rev === 'number') {
          // gleichzeitig geschrieben: der eigene Text gilt, der andere bleibt als frühere Fassung im Verlauf
          rev.current = r.rev;
          if (r.body !== text) {
            showRef.current(`${writer(r.by ?? null) ?? 'Jemand'} hatte gleichzeitig in „${doc.title}“ geschrieben. Dein Text gilt; der andere steht unter „Frühere Fassungen“.`);
            r = await putText(doc.id, text, rev.current, keepalive);
          } else r = { ok: true, rev: r.rev };
        }
        if (!r.ok) throw new Error(r.error);
        rev.current = r.rev;
        savedBody.current = text;
        setState(latest.current === text ? 'saved' : 'dirty');
      } catch (e) {
        setState('error');
        showRef.current('Nicht gespeichert: ' + (e instanceof Error ? e.message : String(e)));
      } finally {
        busy.current = false;
        if (latest.current !== savedBody.current) timer.current = setTimeout(() => void save(), 1200);
      }
    },
    [doc.id, doc.title, writer],
  );

  function change(md: string) {
    latest.current = md;
    setBody(md);
    onBody(doc.id, md);
    if (local) return;
    setState('dirty');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1200);
  }

  // beim Verlassen der Seite noch sichern
  useEffect(() => {
    const flush = () => {
      if (!local && latest.current !== savedBody.current) void save(true);
    };
    addEventListener('pagehide', flush);
    return () => {
      removeEventListener('pagehide', flush);
      flush();
    };
  }, [save, local]);

  // neuer Stand von anderen: übernehmen, solange hier nichts Ungespeichertes liegt
  useEffect(() => {
    if (!remote || remote.by === meId || remote.rev <= rev.current) return;
    if (latest.current !== savedBody.current) return;
    get<{ body: string; rev: number }>(`/api/documents/${doc.id}/text`).then((r) => {
      if (latest.current !== savedBody.current || r.rev <= rev.current) return;
      rev.current = r.rev;
      savedBody.current = latest.current = r.body;
      setBody(r.body);
      onBody(doc.id, r.body);
    }, () => {});
  }, [remote, meId, doc.id, onBody]);

  // Stand vom Server, wenn der Abschnitt neu geladen wurde (z. B. nach „Zurück“)
  useEffect(() => {
    if (doc.rev > rev.current && latest.current === savedBody.current) {
      rev.current = doc.rev;
      savedBody.current = latest.current = doc.body ?? '';
      setBody(doc.body ?? '');
    }
  }, [doc.rev, doc.body]);

  const box = () => card.current?.querySelector('[role="textbox"]') as HTMLElement | null;

  function openAtom(el: HTMLElement, api: EditorApi) {
    if (!canEdit) return;
    if (el.classList.contains('ed-note')) setAtom({ el, api, kind: el.dataset.kind === 'margin' ? 'margin' : 'note', text: el.dataset.text ?? '', extra: '', full: false });
    else if (el.classList.contains('ed-gloss')) setAtom({ el, api, kind: 'gloss', text: el.textContent ?? '', extra: el.dataset.explain ?? '', full: false });
    else if (el.classList.contains('ed-img')) setAtom({ el, api, kind: 'img', text: el.dataset.cap ?? '', extra: '', full: !!el.dataset.full });
  }
  function saveAtom(remove = false) {
    if (!atom) return;
    const { el, api, kind, text, extra, full } = atom;
    const tpl = document.createElement('template');
    if (remove) {
      // Begriff entfernen lässt das Wort stehen
      if (kind === 'gloss') el.replaceWith(document.createTextNode(el.textContent ?? ''));
      else el.remove();
    } else if (kind === 'note' || kind === 'margin') tpl.innerHTML = noteHtml(kind, text.trim() || '…');
    else if (kind === 'gloss') tpl.innerHTML = glossHtml(text.trim(), extra.trim());
    else tpl.innerHTML = imageHtml(el.dataset.src ?? '', text.trim(), full);
    if (!remove && tpl.content.firstChild) el.replaceWith(tpl.content.firstChild);
    api.emit();
    setAtom(null);
  }

  /** Abbrechen: ein eben eingesetzter, noch leerer Baustein verschwindet wieder */
  function cancelAtom() {
    if (atom && (atom.kind === 'note' || atom.kind === 'margin') && !atom.el.dataset.text) {
      atom.el.remove();
      atom.api.emit();
    }
    setAtom(null);
  }

  /** neuen Baustein an der Schreibmarke einsetzen und gleich zum Ausfüllen öffnen */
  function insertNote(kind: 'note' | 'margin') {
    const api = apiRef.current;
    if (!api) return;
    api.insertHtml(noteHtml(kind, ''));
    const el = [...(box()?.querySelectorAll<HTMLElement>(`.ed-note.ed-${kind}`) ?? [])].find((x) => !x.dataset.text);
    if (el) setAtom({ el, api, kind, text: '', extra: '', full: false });
  }
  function highlight() {
    const api = apiRef.current;
    wrapSelection(box(), () => document.createElement('mark'), 'mark');
    api?.emit();
  }
  function term() {
    const api = apiRef.current;
    if (!api) return;
    const el = wrapSelection(
      box(),
      () => {
        const s = document.createElement('span');
        s.className = 'ed-gloss';
        s.dataset.explain = '';
        s.title = 'Begriff, antippen zum Ändern';
        return s;
      },
      '.ed-gloss',
    );
    api.emit();
    if (el) setAtom({ el, api, kind: 'gloss', text: el.textContent ?? '', extra: '', full: false });
    else if (!api.selectedText()) show('Erst das Wort markieren, das in die Begriffe soll.');
  }
  /** markierte Stelle als Markdown an die Karte geben; herausgenommen wird erst, wenn im Dialog gewählt */
  function bracket() {
    const sel = getSelection();
    const el = box();
    const api = apiRef.current;
    if (!onBracket || !sel || !sel.rangeCount || !el || !api) return;
    const range = sel.getRangeAt(0).cloneRange();
    if (range.collapsed || !el.contains(range.commonAncestorContainer)) return show('Erst die Stelle markieren, die ausgeklammert werden soll.');
    const div = document.createElement('div');
    div.appendChild(range.cloneContents());
    // einzelne Wörter ohne Absatz: als eigenen Absatz behandeln
    if (![...div.childNodes].some((n) => n instanceof HTMLElement && /^(P|H\d|UL|OL|BLOCKQUOTE|FIGURE|DIV)$/.test(n.tagName))) {
      const p = document.createElement('p');
      p.append(...div.childNodes);
      div.appendChild(p);
    }
    const md = editToTufte(div).trim();
    if (!md) return;
    onBracket(md, () => {
      range.deleteContents();
      api.emit();
    });
  }

  async function image(f: Blob) {
    const api = apiRef.current;
    if (!api) return;
    api.insertHtml(imageHtml(await shrink(f), '', false), true);
  }

  async function openRevs() {
    setMenu(false);
    try {
      setRevs((await get<{ revisions: NonNullable<typeof revs> }>(`/api/documents/${doc.id}/fassungen`)).revisions);
    } catch (e) {
      show(e instanceof ApiError ? e.message : String(e));
    }
  }
  async function restore(revId: number) {
    await save();
    try {
      const r = await post<{ rev: number }>(`/api/documents/${doc.id}/fassungen/${revId}/zurueck`);
      const t = await get<{ body: string; rev: number }>(`/api/documents/${doc.id}/text`);
      rev.current = Math.max(r.rev, t.rev);
      savedBody.current = latest.current = t.body;
      setBody(t.body);
      onBody(doc.id, t.body);
      setRevs(null);
      setPeek(null);
      show('Frühere Fassung wiederhergestellt. Der Stand davor liegt nun selbst unter „Frühere Fassungen“.');
    } catch (e) {
      show(e instanceof ApiError ? e.message : String(e));
    }
  }

  const praes = kind === 'praes';
  /** über der Markierung (Jo, 27. Dezember 2026): F K U · Überschrift ▾ · Link, Zitat, Anmerkung · Begriff, Hervorheben · Ausklammern */
  const tools = (api: EditorApi) => {
    apiRef.current = api;
    return <SelectTools api={api} onHighlight={highlight} onTerm={term} onBracket={onBracket ? bracket : undefined} />;
  };

  /** nach Doppelklick: erst die Arten nebeneinander, darunter klappt der passende Dialog auf */
  const insertMenu = (api: EditorApi, close: () => void) => {
    apiRef.current = api;
    return <InsertPanel api={api} close={close} praes={praes} onImage={image} onScan={() => setScan(true)} onError={show} onNote={(kind) => insertNote(kind)} />;
  };

  /** Fokus nur verlieren, wenn er die Karte wirklich verlässt (nicht beim Dateidialog oder Wechsel in den Kasten) */
  function blurred() {
    setTimeout(() => {
      if (!document.hasFocus()) return;
      setFocused(!!card.current?.contains(document.activeElement));
    }, 0);
  }

  /** Markierung beim Ziehen: Linie zwischen den Absätzen, wo die Notiz landet */
  function dragOverText(e: React.DragEvent) {
    const box = card.current?.querySelector('[role="textbox"]') as HTMLElement | null;
    if (!box || !card.current) return;
    const at = blockAt(box, e.clientY);
    const top = card.current.getBoundingClientRect().top;
    const r = at ? at.el.getBoundingClientRect() : box.getBoundingClientRect();
    setDropY((at ? (at.before ? r.top - 4 : r.bottom + 2) : r.bottom) - top);
  }

  /** Notiz in den Text gezogen: zwischen den Zeilen als Text ausgepackt */
  function dropNote(e: React.DragEvent) {
    const d = readChatDrop(e);
    const api = apiRef.current;
    const box = card.current?.querySelector('[role="textbox"]') as HTMLElement | null;
    if (!d || !api || !box) return;
    e.preventDefault();
    e.stopPropagation();
    const text = (d.note ? d.note.text.trim() || d.note.title.trim() : d.body.trim()).slice(0, 20000);
    if (!text) return;
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const html = text
      .split(/\n\s*\n/)
      .map((para) => `<p>${esc(para.replace(/\s*\n\s*/g, ' ').trim())}</p>`)
      .join('');
    // zwischen die Zeilen: vor oder hinter den Absatz, über dem losgelassen wurde
    const at = blockAt(box, e.clientY);
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const nodes = [...tpl.content.childNodes];
    if (at) box.insertBefore(tpl.content, at.before ? at.el : at.el.nextSibling);
    else box.appendChild(tpl.content);
    const last = nodes[nodes.length - 1];
    if (last) {
      box.focus();
      const r = document.createRange();
      r.selectNodeContents(last);
      r.collapse(false);
      const sel = getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
    setDropY(null);
    api.emit();
    if (d.note) onNote?.(doc.id, d.note.id, text);
  }

  const when = doc.textAt || state === 'saved' ? new Date(doc.textAt ?? Date.now()) : null;
  const status =
    state === 'saving' ? 'speichert …' : state === 'dirty' ? 'ungespeichert' : state === 'error' ? 'nicht gespeichert' : state === 'saved' ? 'gespeichert' : when && writer(doc.textBy) ? `zuletzt ${writer(doc.textBy)}` : '';

  async function sendComment() {
    const text = (postit ?? '').trim();
    if (!text || !onComment) return;
    if (await onComment(doc.id, text)) setPostit(null);
  }

  /** Post-its der Lehrkraft am Panel; erledigte klappen weg */
  function comments(list: DocComment[]) {
    if (!list.length) return null;
    const open = list.filter((c) => !c.doneAt);
    const done = list.filter((c) => c.doneAt);
    const one = (c: DocComment) => (
      <div key={c.id} className={`${w.postit} ${w.postitSmall} ${c.doneAt ? w.postitDone : ''}`}>
        <div className={w.postitHead}>
          <strong>{c.name || 'Lehrkraft'}</strong>
          <span className="muted">{new Date(c.at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}</span>
          <label className={w.postitCheck}>
            <input type="checkbox" checked={!!c.doneAt} onChange={(e) => onCommentState?.(doc.id, c.id, { done: e.target.checked })} /> erledigt
          </label>
          {c.by === meId && (
            <button className="btn icon" onClick={() => onCommentState?.(doc.id, c.id, { remove: true })} aria-label="Kommentar löschen" title="Kommentar löschen">
              ×
            </button>
          )}
        </div>
        <p>{c.body}</p>
      </div>
    );
    return (
      <div className={w.postits}>
        {open.map(one)}
        {done.length > 0 && (
          <button className={`btn ${w.postitToggle}`} onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
            {showDone ? 'Erledigte ausblenden' : `${done.length} erledigt`}
          </button>
        )}
        {showDone && done.map(one)}
      </div>
    );
  }

  return (
    <article ref={card} className={`${w.card} ${joined ? w.joined : ''} ${doc.doneAt ? w.done : ''} ${focused ? w.focus : ''}`} data-doc={doc.id}>
      <header className={w.head}>
        {flip && <FlipDot flip={flip} />}
        {head ?? <h3 className={w.title}>{doc.title}</h3>}
        {!local && <div className={w.meta}>
          {doc.doneAt ? <span className={w.doneChip}>✓ fertig</span> : owner && !joined && <span>{owner}</span>}
          {status && <span className={`${w.state} ${state === 'error' ? w.err : ''}`}>{status}</span>}
          <span className={w.menuWrap}>
            <button className={`btn icon ${w.more}`} onClick={() => setMenu(!menu)} aria-label="Weitere Aktionen" aria-expanded={menu} title="Weitere Aktionen">
              ⋯
            </button>
            {menu && (
              <div className={`panel ${w.menu}`} onMouseLeave={() => setMenu(false)}>
                <button className="btn" onClick={openRevs}>
                  Frühere Fassungen
                </button>
                {doc.office && (
                  <button className="btn" onClick={() => (setMenu(false), onOffice())}>
                    Text aus dem früheren Editor
                  </button>
                )}
                {mayFinish && (
                  <button className="btn" onClick={() => (setMenu(false), void save().then(onFinish))}>
                    Fertig melden
                  </button>
                )}
                {mayReopen && (
                  <button className="btn" onClick={() => (setMenu(false), onReopen())}>
                    Wieder öffnen
                  </button>
                )}
              </div>
            )}
          </span>
        </div>}
      </header>
      {comments(doc.comments ?? [])}
      {postit !== null && (
        <div className={w.postit} role="dialog" aria-label={`Kommentar für die Gruppe ${commentFor ?? ''}`}>
          <h4>Kommentar für die Gruppe {commentFor}</h4>
          <textarea
            autoFocus
            value={postit}
            onChange={(e) => setPostit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setPostit(null);
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void sendComment();
            }}
            rows={4}
            maxLength={4000}
            aria-label="Kommentar"
          />
          <div className={w.postitBtns}>
            <button className="btn" onClick={() => setPostit(null)}>
              Abbrechen
            </button>
            <button className="btn primary" disabled={!postit.trim()} onClick={() => void sendComment()}>
              Für die Gruppe speichern
            </button>
          </div>
        </div>
      )}
      {doc.office && !body && (
        <p className={w.office}>
          Hier liegt noch Text aus dem früheren Office-Editor.{' '}
          <button className="btn" onClick={onOffice}>
            Ansehen und übernehmen
          </button>
        </p>
      )}
      <div
        className={w.write}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={blurred}
        onDragOver={(e) => {
          if (!canEdit || !isChatDrag(e)) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'copy';
          dragOverText(e);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropY(null)}
        onDrop={(e) => canEdit && isChatDrag(e) && dropNote(e)}
      >
        {canEdit ? (
          <RichText
            value={body}
            onChange={change}
            onImagePaste={(f) => void image(f)}
            max={4_000_000}
            label={`Text: ${doc.title}`}
            render={tufteToEdit}
            serialize={editToTufte}
            tools={['bold', 'italic']}
            headingTag="h3"
            extraTools={tools}
            insertMenu={insertMenu}
            quiet
            onAtom={openAtom}
            tip={false}
            placeholder={praes ? 'Kurz und knapp für die Folie …' : 'Hier ausführlich schreiben …'}
          />
        ) : (
          <div
            className={`${w.readonly} ${commentFor ? w.commentable : ''}`}
            onClick={() => commentFor && postit === null && setPostit('')}
            title={commentFor ? `Kommentar für die Gruppe ${commentFor}` : undefined}
            dangerouslySetInnerHTML={{ __html: tufteToEdit(body) || '<p class="muted">Noch kein Text.</p>' }} />
        )}
      </div>
      {dropY !== null && <div className={w.dropLine} style={{ top: dropY }} aria-hidden="true" />}
      {scan && <ScanDialog onClose={() => setScan(false)} onImage={(f) => void image(f)} />}
      {atom && (
        <form
          className={`panel ${w.atom}`}
          style={{ top: Math.max(40, atom.el.getBoundingClientRect().top - (card.current?.getBoundingClientRect().top ?? 0) - 6) }}
          onSubmit={(e) => {
            e.preventDefault();
            saveAtom();
          }}
        >
          <strong>{atom.kind === 'note' ? 'Randnotiz' : atom.kind === 'margin' ? 'Bemerkung am Rand' : atom.kind === 'gloss' ? 'Begriff' : 'Bild'}</strong>
          {atom.kind === 'gloss' && <input value={atom.text} onChange={(e) => setAtom({ ...atom, text: e.target.value })} aria-label="Wort" placeholder="Wort" />}
          <textarea
            autoFocus
            rows={3}
            value={atom.kind === 'gloss' ? atom.extra : atom.text}
            onChange={(e) => setAtom(atom.kind === 'gloss' ? { ...atom, extra: e.target.value } : { ...atom, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') cancelAtom();
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveAtom();
            }}
            placeholder={atom.kind === 'img' ? 'Bildunterschrift (steht am Rand)' : atom.kind === 'gloss' ? 'Erklärung für die Begriffe' : 'Text am Rand'}
            aria-label="Inhalt"
          />
          {atom.kind === 'img' && (
            <label className={w.check}>
              <input type="checkbox" checked={atom.full} onChange={(e) => setAtom({ ...atom, full: e.target.checked })} /> über die ganze Breite
            </label>
          )}
          <div className="row">
            <button type="button" className="btn danger" onClick={() => saveAtom(true)}>
              Entfernen
            </button>
            <span className="grow" />
            <button type="button" className="btn" onClick={cancelAtom}>
              Abbrechen
            </button>
            <button type="submit" className="btn primary">
              Übernehmen
            </button>
          </div>
        </form>
      )}
      {revs && (
        <div className="modal-bg" onPointerDown={(e) => e.target === e.currentTarget && (setRevs(null), setPeek(null))}>
          <div className={`modal ${w.revModal}`} role="dialog" aria-label="Frühere Fassungen">
            <h2>Frühere Fassungen: {doc.title}</h2>
            <div className={w.revBody}>
              <ul className={w.revList}>
                {revs.length === 0 && <li className="muted">Noch keine früheren Fassungen.</li>}
                {revs.map((r) => (
                  <li key={r.id}>
                    <button
                      className={`btn ${peek?.id === r.id ? 'on' : ''}`}
                      onClick={async () => setPeek({ id: r.id, body: (await get<{ body: string }>(`/api/documents/${doc.id}/fassungen/${r.id}`)).body })}
                    >
                      {new Date(r.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}
                      <span className="muted">
                        {' '}
                        · {writer(r.by) ?? 'jemand'}
                        {r.reason === 'mark' ? ' · vor Abgleich' : r.reason === 'undo' ? ' · vor Wiederherstellen' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className={w.revPeek}>{peek ? <div dangerouslySetInnerHTML={{ __html: tufteToEdit(peek.body) }} /> : <p className="muted">Fassung links auswählen.</p>}</div>
            </div>
            <div className="row">
              <span className="grow" />
              <button className="btn" onClick={() => (setRevs(null), setPeek(null))}>
                Schließen
              </button>
              {peek && canEdit && (
                <button className="btn primary" onClick={() => restore(peek.id)}>
                  Diese Fassung wiederherstellen
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

const escHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Werkzeuge über der Markierung; „Anmerkung“ klappt darunter ein Feld für ihren Text auf */
function SelectTools({ api, onHighlight, onTerm, onBracket }: { api: EditorApi; onHighlight: () => void; onTerm: () => void; onBracket?: () => void }) {
  const [note, setNote] = useState<string | null>(null);
  const btn = (label: ReactNode, title: string, run: () => void, on = false) => (
    <button type="button" className={`btn ${on ? 'on' : ''}`} title={title} onClick={run}>
      {label}
    </button>
  );
  return (
    <>
      {btn(<u>U</u>, 'Unterstrichen (Strg+U)', () => api.format('underline'))}
      <span className={w.sep} aria-hidden="true" />
      <select
        className={w.hSelect}
        aria-label="Absatzformat"
        title="Absatzformat"
        value=""
        onChange={(e) => {
          const v = e.target.value as 'h2' | 'h3' | 'para';
          if (v) api.format(v);
        }}
      >
        <option value="" disabled>
          H ▾
        </option>
        <option value="h2">Überschrift</option>
        <option value="h3">Zwischentitel</option>
        <option value="para">Normaler Text</option>
      </select>
      <span className={w.sep} aria-hidden="true" />
      {btn('Link', 'Link setzen', () => api.format('link'))}
      {btn('Zitat', 'Als Zitat setzen', () => api.format('quote'))}
      {btn('Anmerkung', 'Anmerkung zu dieser Stelle; wo sie erscheint (Rand, Endnote), entscheidet später die Ausgabe', () => setNote(note === null ? '' : null), note !== null)}
      <span className={w.sep} aria-hidden="true" />
      {btn('Begriff', 'Markiertes Wort mit Erklärung in die Begriffe (Glossar am Ende) aufnehmen', onTerm)}
      {btn(<span className={w.markIcon}>Hervorheben</span>, 'Hervorheben wie mit dem Textmarker', onHighlight)}
      {onBracket && (
        <>
          <span className={w.sep} aria-hidden="true" />
          {btn('Ausklammern', 'Auf der Folie weglassen, in der Broschüre behalten', onBracket)}
        </>
      )}
      {note !== null && (
        <form
          className={w.noteForm}
          onSubmit={(e) => {
            e.preventDefault();
            if (!note.trim()) return;
            api.insertHtml(noteHtml('note', note.trim()));
            setNote(null);
          }}
        >
          <textarea autoFocus rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Text der Anmerkung" aria-label="Text der Anmerkung" onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) (e.currentTarget.form as HTMLFormElement).requestSubmit();
            if (e.key === 'Escape') setNote(null);
          }} />
          <button type="submit" className="btn primary" disabled={!note.trim()}>
            Setzen
          </button>
        </form>
      )}
    </>
  );
}

type InsTab = 'bild' | 'text' | 'material' | 'link' | 'medien';
const INS_TABS: [InsTab, string][] = [
  ['bild', 'Bild'],
  ['text', 'Text'],
  ['material', 'Material'],
  ['link', 'Link'],
  ['medien', 'Medien'],
];

/** Einfügen nach Doppelklick (Jo, 27. Dezember 2026): Bild, Text, Material, Link, Medien; Kamera erst im Bild-Dialog */
function InsertPanel({ api, close, praes, onImage, onScan, onError, onNote }: { api: EditorApi; close: () => void; praes: boolean; onImage: (f: Blob) => Promise<void>; onScan: () => void; onError: (m: string) => void; onNote: (kind: 'margin') => void }) {
  const [tab, setTab] = useState<InsTab | null>(null);
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const done = (run: () => void) => () => (close(), run());
  async function img(get: () => Promise<Blob | null>, empty: string) {
    setBusy(true);
    try {
      const b = await get();
      if (!b) return onError(empty);
      close();
      await onImage(b);
    } catch (e) {
      onError(e instanceof Error && e.name !== 'NotAllowedError' ? e.message : 'Der Browser gibt die Zwischenablage nicht frei. Klicke in den Text und drücke Strg+V (am Mac ⌘+V).');
    } finally {
      setBusy(false);
    }
  }
  const item = (text: string, title: string, run: () => void) => (
    <button type="button" className={`btn ${w.insItem}`} title={title} onClick={done(run)}>
      {text}
    </button>
  );
  return (
    <>
      <div className={w.insTabs} role="tablist">
        {INS_TABS.map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={`btn ${tab === k ? 'on' : ''}`} onClick={() => (setTab(tab === k ? null : k), setUrl(''), setLabel(''))}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'bild' && (
        <div className={w.insBody}>
          <div className={w.insRow}>
            <button type="button" className="btn" onClick={() => file.current?.click()}>
              Datei wählen …
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void img(clipboardImage, 'In der Zwischenablage liegt kein Bild.')}>
              Aus der Zwischenablage
            </button>
            <button type="button" className="btn" onClick={done(onScan)}>
              Mit der Kamera aufnehmen
            </button>
          </div>
          <form className={w.insRow} onSubmit={(e) => (e.preventDefault(), void img(() => fetchWebImage(url), ''))}>
            <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Bildadresse https://…" aria-label="Bildadresse" />
            <button type="submit" className="btn primary" disabled={busy || !url.trim()}>
              {busy ? '…' : 'Holen'}
            </button>
          </form>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) (close(), void onImage(f));
          }} />
        </div>
      )}
      {tab === 'text' && (
        <div className={`${w.insBody} ${w.insRow}`}>
          {item('Überschrift', 'Diesen Absatz zur Überschrift machen', () => api.format('h2'))}
          {item('Zwischentitel', 'Diesen Absatz zur Zwischenüberschrift machen', () => api.format('h3'))}
          {item('Liste', 'Liste mit Punkten', () => api.format('ul'))}
          {item('Nummeriert', 'Nummerierte Liste', () => api.format('ol'))}
          {item('Zitat', 'Zitat; eine Zeile „— Name“ darin nennt die Quelle', () => api.format('quote'))}
          {item(praes ? 'Vortragsnotiz' : 'Bemerkung', praes ? 'Notiz für den Vortrag: steht nicht auf der Folie' : 'Bemerkung am Rand ohne Nummer', () => onNote('margin'))}
        </div>
      )}
      {tab === 'material' && (
        <div className={`${w.insBody} ${w.insRow}`}>
          <span className={w.insText}>Notiz aus „Notizen und Quellen“ an die Stelle ziehen.</span>
          {item('Notizen öffnen', 'Notizen und Quellen rechts öffnen', () => dispatchEvent(new CustomEvent('collegare:seite', { detail: 'notes' })))}
        </div>
      )}
      {tab === 'link' && (
        <form
          className={`${w.insBody} ${w.insRow}`}
          onSubmit={(e) => {
            e.preventDefault();
            const u = url.trim();
            if (!/^https?:\/\/\S+\.\S+/.test(u)) return onError('Bitte die vollständige Adresse eingeben (beginnt mit https://).');
            close();
            api.insertHtml(`<a href="${escHtml(u)}">${escHtml(label.trim() || u)}</a>`);
          }}
        >
          <input className="input" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Adresse https://…" aria-label="Adresse des Links" />
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Text (sonst die Adresse)" aria-label="Text des Links" />
          <button type="submit" className="btn primary" disabled={!url.trim()}>
            Einsetzen
          </button>
        </form>
      )}
      {tab === 'medien' && (
        <form
          className={`${w.insBody} ${w.insRow}`}
          onSubmit={(e) => {
            e.preventDefault();
            const u = url.trim();
            if (!/^https?:\/\/\S+$/.test(u) || !videoEmbed(u)) return onError('Diese Adresse kenne ich nicht als Video (z. B. YouTube, Vimeo oder eine MP4-Datei).');
            close();
            api.insertHtml(videoHtml(u), true);
          }}
        >
          <input className="input" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Video-Adresse https://…" aria-label="Video-Adresse" />
          <button type="submit" className="btn primary" disabled={!url.trim()}>
            Einsetzen
          </button>
        </form>
      )}
      {/* unten im Einfügen-Menü: Trennmarke (Jo, 27. Dezember 2026) */}
      <div className={w.insFoot}>
        <button type="button" className={`btn ${w.insItem}`} title="Hier teilt sich das Thema, zum Beispiel in zwei Folien" onClick={done(() => api.insertHtml(SPLIT_HTML, true))}>
          ┄ Trennmarke setzen
        </button>
      </div>
    </>
  );
}

export interface FlipCtl {
  /** welche Seite gerade zu sehen ist */
  side: 'praes' | 'ausarb';
  /** gibt es die andere Seite schon (Punkt steht in beiden Linien)? */
  twin: boolean;
  onFlip: () => void;
}

/** farbiger Punkt am Titel: zeigt die Seite und dreht die Karte um (rot Präsentation, blau Ausarbeitung) */
export function FlipDot({ flip }: { flip: FlipCtl }) {
  const other = flip.side === 'praes' ? 'Ausarbeitung' : 'Präsentation';
  return (
    <button
      type="button"
      className={`${w.flipDot} ${flip.side === 'praes' ? w.flipPraes : w.flipAusarb} ${flip.twin ? '' : w.flipLone}`}
      onClick={flip.onFlip}
      title={`Karte umdrehen: ${other}${flip.twin ? '' : ' (noch leer)'}`}
      aria-label={`Karte umdrehen: ${other}`}
    />
  );
}

/** Absatz (oberste Ebene im Feld) unter der Höhe y; before = in der oberen Hälfte */
function blockAt(box: HTMLElement, y: number): { el: Element; before: boolean } | null {
  const blocks = [...box.children];
  if (!blocks.length) return null;
  for (const el of blocks) {
    const r = el.getBoundingClientRect();
    if (y < r.top + r.height / 2) return { el, before: true };
    if (y <= r.bottom) return { el, before: false };
  }
  return { el: blocks[blocks.length - 1], before: false };
}
