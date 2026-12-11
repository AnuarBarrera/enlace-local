import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { errMsg } from '../lib/api';
import { useAuth } from './useAuth';

export default function Login() {
  const { session, profile, loading, refresh } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!loading && session) {
    return <Navigate to={profile ? '/catalogo' : '/onboarding'} replace />;
  }

  async function goHome(uid: string) {
    await refresh();
    const { data } = await supabase.from('profiles').select('id').eq('id', uid).maybeSingle();
    navigate(data ? '/catalogo' : '/onboarding', { replace: true });
  }

  async function onSignIn(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const { data, error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (err) throw err;
      if (data.user) await goHome(data.user.id);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  async function onSignUp() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const { data, error: err } = await supabase.auth.signUp({ email: email.trim(), password });
      if (err) throw err;
      if (data.session && data.user) {
        await goHome(data.user.id);
      } else {
        setInfo('Cuenta creada. Si tu proyecto pide confirmación, revisa tu correo y luego inicia sesión.');
      }
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card narrow">
      <h1>Red comercial B2B</h1>
      <p className="muted">Inicia sesión o crea tu cuenta para comprar, vender o transportar.</p>
      <form onSubmit={onSignIn} className="stack">
        <label>
          Correo
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </label>
        <label>
          Contraseña
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </label>
        {error && <div className="alert error">{error}</div>}
        {info && <div className="alert ok">{info}</div>}
        <button type="submit" disabled={busy}>
          {busy ? 'Procesando…' : 'Iniciar sesión'}
        </button>
        <button type="button" className="secondary" disabled={busy || !email || password.length < 6} onClick={onSignUp}>
          Crear cuenta
        </button>
      </form>
    </section>
  );
}
