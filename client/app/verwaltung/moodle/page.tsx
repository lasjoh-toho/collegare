'use client';
/** Seite „Moodle-Verbindung“ wie in Autogra.fi: Werte für Moodle anzeigen, Plattform aus Moodle eintragen. */
import { useEffect, useState } from 'react';
import { PortalHead, PortalShell } from '@/components/PortalShell';
import { ApiError, del, get, post, put } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import s from '../../start.module.css';
import m from './moodle.module.css';

interface Tool {
  toolUrl: string;
  loginUrl: string;
  redirectUris: string[];
  jwksUrl: string;
  keyType: string;
  services: string[];
  privacy: string;
  launchContainer: string;
}
interface Platform {
  id: number;
  title: string;
  issuer: string;
  client_id: string;
  deployment_id: string;
  auth_url: string;
  jwks_url: string;
  token_url: string | null;
}

const EMPTY = { title: '', issuer: '', client_id: '', deployment_id: '', auth_url: '', jwks_url: '', token_url: '' };

export default function MoodlePage() {
  const [me] = useMe();
  const [tool, setTool] = useState<Tool | null>(null);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  // Webdienst-Schlüssel je Moodle (Aus Moodle übernehmen, 28. Dezember 2026)
  const [keys, setKeys] = useState<Record<number, { site: string; user: string; at: number }>>({});
  const [keyIn, setKeyIn] = useState<Record<number, string>>({});
  const [keyMsg, setKeyMsg] = useState<Record<number, string>>({});
  const load = () =>
    Promise.all([get<{ tool: Tool; platforms: Platform[] }>('/api/admin/lti'), get<typeof keys>('/api/admin/lti/schluessel')])
      .then(([r, k]) => (setTool(r.tool), setPlatforms(r.platforms), setKeys(k)))
      .catch((e) => setError(e instanceof ApiError ? e.message : String(e)));
  async function saveKey(p: Platform, token: string) {
    setKeyMsg({ ...keyMsg, [p.id]: 'Wird geprüft …' });
    try {
      const r = await put<{ ok: boolean; user?: string; missing?: string[] }>(`/api/admin/lti/platforms/${p.id}/schluessel`, { token });
      setKeyIn({ ...keyIn, [p.id]: '' });
      setKeyMsg({ ...keyMsg, [p.id]: !token ? 'Schlüssel entfernt.' : r.missing?.length ? `Gespeichert, aber dem Dienst fehlen Funktionen: ${r.missing.join(', ')}` : `Gespeichert. Moodle antwortet als „${r.user}“.` });
      await load();
    } catch (e) {
      setKeyMsg({ ...keyMsg, [p.id]: e instanceof ApiError ? e.message : String(e) });
    }
  }
  useEffect(() => void load(), []);

  // Aus der Moodle-Plattform-URL die üblichen Endpunkte ableiten
  function fromMoodle(url: string) {
    const u = url.trim().replace(/\/$/, '');
    setForm((f) => ({ ...f, issuer: u, auth_url: `${u}/mod/lti/auth.php`, jwks_url: `${u}/mod/lti/certs.php`, token_url: `${u}/mod/lti/token.php` }));
  }

  async function add() {
    setError('');
    try {
      await post('/api/admin/lti/platforms', { ...form, token_url: form.token_url || null });
      setForm(EMPTY);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }

  const copy = (v: string) => void navigator.clipboard?.writeText(v);
  const Row = ({ label, value }: { label: string; value: string }) => (
    <div className={m.kv}>
      <span className="label">{label}</span>
      <code>{value}</code>
      <button className="btn icon" title="Kopieren" onClick={() => copy(value)}>
        ⧉
      </button>
    </div>
  );
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  if (!me) return null;
  return (
    <PortalShell me={me} active="moodle">
      <div style={{ maxWidth: 900 }}>
        <PortalHead title="Moodle-Verbindung" />
        {error && <div className="error">{error}</div>}
        {tool && (
          <section className={`panel ${m.box}`}>
            <h2>1. In Moodle eintragen</h2>
            <p className="muted">Website-Administration › Plugins › Aktivitäten › Externes Tool › Tools verwalten › „Tool manuell konfigurieren“, LTI-Version 1.3.</p>
            <Row label="Tool-URL" value={tool.toolUrl} />
            <Row label="Login-URL (Initiierung)" value={tool.loginUrl} />
            <Row label="Weiterleitungs-URI(s)" value={tool.redirectUris.join('\n')} />
            <Row label="Öffentlicher Schlüsseltyp" value={tool.keyType} />
            <Row label="Schlüsselsatz-URL" value={tool.jwksUrl} />
            <ul className={m.list}>
              {tool.services.map((x) => (
                <li key={x}>{x}</li>
              ))}
              <li>{tool.privacy}</li>
              <li>Standard-Startcontainer: {tool.launchContainer}</li>
            </ul>
          </section>
        )}
        <section className={`panel ${m.box}`}>
          <h2>2. Werte aus Moodle hier eintragen</h2>
          <p className="muted">Nach dem Speichern zeigt Moodle beim Tool „Konfigurationsdetails“ (Lupe in der Tool-Liste). Daraus kommen Client-ID und Deployment-ID.</p>
          <div className="field">
            <label>Adresse des Moodle (füllt die übrigen Adressen aus)</label>
            <input placeholder="https://moodle.schule.de" onBlur={(e) => e.target.value && fromMoodle(e.target.value)} />
          </div>
          <div className={m.grid}>
            <div className="field"><label>Name</label><input value={form.title} onChange={set('title')} placeholder="Schul-Moodle" /></div>
            <div className="field"><label>Plattform-ID (Aussteller)</label><input value={form.issuer} onChange={set('issuer')} /></div>
            <div className="field"><label>Client-ID</label><input value={form.client_id} onChange={set('client_id')} /></div>
            <div className="field"><label>Deployment-ID</label><input value={form.deployment_id} onChange={set('deployment_id')} /></div>
            <div className="field"><label>Authentifizierungs-URL</label><input value={form.auth_url} onChange={set('auth_url')} /></div>
            <div className="field"><label>Schlüsselsatz-URL (Moodle)</label><input value={form.jwks_url} onChange={set('jwks_url')} /></div>
            <div className="field"><label>Zugriffstoken-URL</label><input value={form.token_url} onChange={set('token_url')} /></div>
          </div>
          <div className="row">
            <span className="grow" />
            <button className="btn primary" disabled={!form.title || !form.issuer || !form.client_id || !form.deployment_id || !form.auth_url || !form.jwks_url} onClick={add}>
              Plattform speichern
            </button>
          </div>
        </section>
        <section className={`panel ${m.box}`}>
          <h2>3. Inhalte aus Moodle übernehmen (freiwillig)</h2>
          <p className="muted">
            Lehrkräfte können Textseiten, Bücher und Textfelder aus Moodle als Lernseite oder Broschüre übernehmen. Die Inhalte liegen hinter der Anmeldung, deshalb fragt
            Collegare Moodle über dessen Webdienst. Collegare gibt nur Kurse heraus, in denen die Lehrkraft in Moodle eingeschrieben ist.
          </p>
          <ol className={`muted ${m.steps}`}>
            <li>Website-Administration › Server › Webservices › Übersicht: Webservices und das REST-Protokoll aktivieren (für die Moodle-App meist schon an).</li>
            <li>Website-Administration › Server › Webservices › Tokens verwalten › „Token erstellen“: als Nutzer ein Konto mit Administrationsrechten (es muss alle Kurse und Einschreibungen sehen), Dienst „Moodle mobile web service“.</li>
            <li>Den Schlüssel unten bei der Plattform eintragen. Collegare prüft ihn sofort.</li>
          </ol>
        </section>
        <section className={`panel ${m.box}`}>
          <h2>Eingetragene Plattformen</h2>
          {platforms.length === 0 && <p className="muted">Noch keine.</p>}
          {platforms.map((p) => (
            <div key={p.id} className={m.platform}>
              <div className="grow">
                <strong>{p.title}</strong>
                <div className="muted">
                  {p.issuer} · Client {p.client_id} · Deployment {p.deployment_id}
                </div>
              </div>
              <button className="btn danger" onClick={() => confirm(`${p.title} entfernen? Starts aus diesem Moodle gehen dann nicht mehr.`) && del(`/api/admin/lti/platforms/${p.id}`).then(load)}>
                Entfernen
              </button>
              <div className={m.key}>
                <span className="label">Inhalte übernehmen</span>
                {keys[p.id] ? (
                  <span className="muted">
                    Schlüssel eingetragen (Moodle antwortet als „{keys[p.id].user}“).{' '}
                    <button className="btn" onClick={() => confirm('Schlüssel entfernen? Dann lassen sich nur noch Seiten mit Gastzugang übernehmen.') && void saveKey(p, '')}>
                      Entfernen
                    </button>
                  </span>
                ) : (
                  <span className="row">
                    <input value={keyIn[p.id] ?? ''} onChange={(e) => setKeyIn({ ...keyIn, [p.id]: e.target.value })} placeholder="Schlüssel für den Moodle-Webdienst" aria-label="Schlüssel für den Moodle-Webdienst" />
                    <button className="btn primary" disabled={!(keyIn[p.id] ?? '').trim()} onClick={() => void saveKey(p, (keyIn[p.id] ?? '').trim())}>
                      Prüfen und speichern
                    </button>
                  </span>
                )}
                {keyMsg[p.id] && <span className="muted">{keyMsg[p.id]}</span>}
              </div>
            </div>
          ))}
        </section>
      </div>
    </PortalShell>
  );
}
