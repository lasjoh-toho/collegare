'use client';
/**
 * Startseite wie /anmelden in Autogra.fi (Vorbild welcome.php): Kopfbereich im Markenverlauf, darunter ein
 * Anmeldefenster für alle („Name oder Kürzel“, „Code oder Passwort“, Jo 22. Dezember 2026) und Erklärkarten. Collegare trägt den rot-orangen Verlauf
 * (docs/gestaltung.md, Abschnitt 2). Das QR-Geheimnis kommt im URL-Fragment (#k=…) und geht nie in Server-Logs.
 * Code und QR-Code gelten nur mit dem Nachnamen (Jo, 24. Dezember 2026): nach dem Scannen fragt die Seite ihn ab.
 */
import { useEffect, useState } from 'react';
import { ApiError, BASE_PATH, get, href, post } from '@/lib/api';
import { Icon } from './Icon';
import { ThemeSwitch } from './ThemeSwitch';
import w from './welcome.module.css';

export function Welcome({ onLogin, forApp = false }: { onLogin?: () => void; showLogin?: boolean; forApp?: boolean }) {
  const [codeError, setCodeError] = useState('');
  const [hello, setHello] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [openOffice, setOpenOffice] = useState(false);
  /** QR-Geheimnis aus dem Fragment, wartet auf den Nachnamen */
  const [qrSecret, setQrSecret] = useState<string | null>(null);
  const [surname, setSurname] = useState('');

  useEffect(() => {
    get<{ openOffice: boolean }>('/api/public').then((r) => setOpenOffice(r.openOffice), () => {});
  }, []);

  async function redeem(body: { secret: string; name: string }) {
    setBusy(true);
    setCodeError('');
    try {
      const r = await post<{ projectId: number; name: string }>('/api/access/redeem', body);
      setHello(r.name);
      setTimeout(() => location.replace(href(`/projekt/?id=${r.projectId}`)), 700);
    } catch (e) {
      setCodeError(e instanceof ApiError ? e.message : 'Keine Verbindung zum Server');
      setBusy(false);
    }
  }

  useEffect(() => {
    const k = new URLSearchParams(location.hash.slice(1)).get('k');
    if (k) {
      history.replaceState(null, '', location.pathname);
      setQrSecret(k);
    }
  }, []);

  /** Ein Anmeldefenster wie in Autogra.fi: der Server erkennt Kürzel mit Passwort oder Name mit Code vom Zettel. */
  async function submitLogin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setLoginError('');
    try {
      const r = await post<{ kind: 'konto' | 'code'; projectId?: number; name?: string }>('/api/auth/anmelden', { name: login, secret: password });
      if (r.kind === 'code' && r.projectId) {
        setHello(r.name ?? '');
        setTimeout(() => location.replace(href(`/projekt/?id=${r.projectId}`)), 700);
        return;
      }
      if (onLogin) onLogin();
      else location.replace(href('/'));
    } catch (err) {
      setLoginError(err instanceof ApiError ? err.message : 'Keine Verbindung zum Server');
      setPassword('');
      setBusy(false);
    }
  }

  return (
    <div className={w.page}>
      <div className={w.hero}>
        <div className={w.logo}>
          <Icon name="users" size={34} />
        </div>
        <h1>Collegare</h1>
        <p>Gemeinsam forschen, schreiben und präsentieren.</p>
      </div>

      <div className={w.card}>
        {forApp ? (
          <>
            <h2>
              <Icon name="lock" size={18} /> Anmelden mit Collegare
            </h2>
            <p className={w.lead}>Eine angebundene App (zum Beispiel Autogra.fi) möchte dich mit deinem Collegare-Konto anmelden. Danach geht es automatisch zurück.</p>
          </>
        ) : hello ? (
          <div className={w.hello}>
            <span className={w.check}>
              <Icon name="check" size={28} />
            </span>
            Hallo {hello}!
          </div>
        ) : qrSecret ? (
          <>
            <h2>
              <Icon name="lock" size={18} /> QR-Code erkannt
            </h2>
            <form
              className={w.login}
              onSubmit={(e) => {
                e.preventDefault();
                void redeem({ secret: qrSecret, name: surname });
              }}
            >
              <div className="field">
                <label htmlFor="surname">Gib zum Login deinen Nachnamen ein.</label>
                <input id="surname" autoComplete="family-name" autoCapitalize="words" spellCheck={false} value={surname} onChange={(e) => setSurname(e.target.value)} autoFocus />
              </div>
              <button className={w.wide} disabled={busy || !surname.trim()}>
                Anmelden
              </button>
              {codeError && <div className={w.err}>{codeError}</div>}
              <button type="button" className="btn" onClick={() => (setQrSecret(null), setCodeError(''))}>
                Stattdessen mit Code oder Passwort anmelden
              </button>
            </form>
          </>
        ) : (
          <>
            <h2>
              <Icon name="lock" size={18} /> Anmelden
            </h2>
            <p className={w.lead}>Mit deinem Nachnamen und dem Code von deinem Zettel. Oder scanne den QR-Code auf dem Zettel einfach mit der Handykamera. Lehrkräfte melden sich hier mit Kürzel und Passwort an.</p>
            {codeError && <div className={w.err}>{codeError}</div>}
          </>
        )}

        {!hello && !qrSecret && (
          <form onSubmit={submitLogin} autoComplete="on" className={w.login}>
            <div className="field">
              <label htmlFor="login">Name oder Kürzel</label>
              <input id="login" autoComplete="username" autoCapitalize="words" spellCheck={false} placeholder="Nachname oder Kürzel" value={login} onChange={(e) => setLogin(e.target.value)} autoFocus />
            </div>
            <div className="field">
              <label htmlFor="pw">Code oder Passwort</label>
              <div className={w.pwWrap}>
                <input id="pw" type={showPw ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" spellCheck={false} placeholder="z. B. AB3K7X" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" className={w.eye} onClick={() => setShowPw((v) => !v)} title={showPw ? 'Verbergen' : 'Zeigen'}>
                  {showPw ? 'verbergen' : 'zeigen'}
                </button>
              </div>
            </div>
            <button className={w.wide} disabled={busy || !login.trim() || !password.trim()}>
              Anmelden
            </button>
            {loginError && <div className={w.err}>{loginError}</div>}
          </form>
        )}
      </div>

      {openOffice && !hello && !forApp && (
        <section className={w.apps} aria-labelledby="appsTitle">
          <h2 id="appsTitle">Ohne Anmeldung loslegen</h2>
          <p className={w.lead}>Die Office-Programme laufen ganz in deinem Browser. Was du hier schreibst, bleibt auf diesem Gerät, bis du es speicherst oder herunterlädst.</p>
          <div className={w.appGrid}>
            {(
              [
                ['docx', 'Text', 'doc', 'var(--office-word)'],
                ['pptx', 'Präsentation', 'slides', 'var(--office-slide)'],
                ['xlsx', 'Tabelle', 'grid', 'var(--office-cell)'],
              ] as const
            ).map(([type, title, icon, color]) => (
              <a key={type} className={w.app} href={`${BASE_PATH}/office/editor/?new=${type}&lang=de`} style={{ '--app': color } as React.CSSProperties}>
                <span className={w.appIcon}>
                  <Icon name={icon} size={22} />
                </span>
                <strong>{title}</strong>
                <small>Neu anlegen</small>
              </a>
            ))}
            <a className={w.app} href={`${BASE_PATH}/office/`} style={{ '--app': 'var(--ui-muted)' } as React.CSSProperties}>
              <span className={w.appIcon}>
                <Icon name="outline" size={22} />
              </span>
              <strong>Datei öffnen</strong>
              <small>und zuletzt bearbeitete</small>
            </a>
          </div>
        </section>
      )}

      <section className={w.explain} aria-labelledby="explainTitle">
        <h2 id="explainTitle">So funktioniert Collegare</h2>
        <div className={w.features}>
          {[
            ['library', 'Einarbeiten', 'Zum Einstieg arbeitet ihr euch in das Material ein, das eure Lehrkraft bereitstellt. Was euch wichtig ist, haltet ihr in Notizen fest.'],
            ['map', 'Ideen ordnen', 'In der Mindmap sammelt ihr Ideen und Fragen. Die Werkzeuge sind so gebaut, dass daraus die Gliederung eurer Arbeit entsteht.'],
            ['users', 'Gruppen finden', 'Collegare hilft euch, Gruppen zu bilden, und unterstützt danach die Arbeit in der Gruppe. In einem eigenen Chat stimmt ihr euch ab und macht Notizen.'],
            ['doc', 'Gemeinsam schreiben', 'Ihr verteilt die Aufgaben untereinander. Jede Person schreibt ihre Abschnitte, und alle in der Gruppe sehen den aktuellen Stand.'],
            ['present', 'Präsentieren', 'Aus euren Abschnitten entstehen Präsentation und Handout. Eure Lehrkraft gibt euch Rückmeldung.'],
            ['share', 'Publizieren', 'Die gesammelten Informationen könnt ihr zu einer Hausarbeit weiterverarbeiten.'],
          ].map(([icon, title, text]) => (
            <div key={title} className={w.feature}>
              <div className={w.fIcon}>
                <Icon name={icon} size={22} />
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>
      <footer className={w.foot}>
        <span>Collegare · Kooperative Projektarbeit</span>
        <ThemeSwitch compact />
      </footer>
    </div>
  );
}
