'use client';
import { useEffect, useState, type FormEvent } from 'react';
import Dashboard from './dashboard';

type Visitor = { login: string; operators: string[] };
type SessionResponse = Visitor & { error?: string };

export default function Page() {
  const [visitor, setVisitor] = useState<Visitor | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    const expired = () => { setVisitor(null); setError('Sua sessão terminou. Entre novamente.'); };
    window.addEventListener('foco-session-expired', expired);
    fetch('/api/session', { signal: abort.signal, cache: 'no-store' })
      .then(async response => {
        if (response.status === 401) return;
        const body = await response.json() as SessionResponse;
        if (!response.ok) throw new Error(body.error || 'Não foi possível verificar o acesso.');
        setVisitor(body);
      })
      .catch(e => { if (!abort.signal.aborted) setError(e.message); })
      .finally(() => { if (!abort.signal.aborted) setChecking(false); });
    return () => { abort.abort(); window.removeEventListener('foco-session-expired', expired); };
  }, []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/session', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: String(fields.get('login')).trim(), password: fields.get('password') }),
      });
      const body = await response.json() as SessionResponse;
      if (!response.ok) throw new Error(body.error || 'Não foi possível entrar.');
      form.reset(); setVisitor(body);
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao entrar.'); }
    finally { setBusy(false); }
  }

  async function logout() {
    setError('');
    try {
      const response = await fetch('/api/session', { method: 'DELETE' });
      if (!response.ok && response.status !== 401) throw new Error('Não foi possível encerrar a sessão. Tente novamente.');
      setVisitor(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao sair.'); }
  }

  if (checking) return <main className="auth-screen"><p role="status">Verificando acesso…</p></main>;
  if (visitor) return <>{error && <p className="auth-alert" role="alert">{error}</p>}<Dashboard key={visitor.login} {...visitor} onLogout={logout}/></>;
  return <main className="auth-screen"><section className="auth-card">
    <span className="auth-brand">foco.</span><h1>Entre no seu espaço</h1>
    <p>Acompanhe os chamados e apontamentos dos operadores autorizados para sua conta.</p>
    <form onSubmit={login}>
      <label>Login<input name="login" autoComplete="username" maxLength={100} required autoFocus/></label>
      <label>Senha<input name="password" type="password" autoComplete="current-password" maxLength={256} required/></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy} type="submit">{busy ? 'Entrando…' : 'Entrar'}</button>
    </form>
  </section></main>;
}
