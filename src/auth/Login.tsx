import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { errMsg } from '../lib/api';
import { PERSONAS, personaByEmail, type Persona } from '../lib/personas';
import { useAuth } from './useAuth';
import { BRAND, DISCLAIMER } from '../lib/brand';

export function RolePicker() {
  const { session, profile, loading, refresh } = useAuth();
  const navigate = useNavigate();
  const [showEmail, setShowEmail] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (!loading && session) {
    const persona = personaByEmail(session.user.email);
    return <Navigate to={profile ? (persona?.home ?? '/catalogo') : '/onboarding'} replace />;
  }

  async function goHome(uid: string, persona: Persona | null) {
    await refresh();
    const { data } = await supabase.from('profiles').select('id').eq('id', uid).maybeSingle();
    navigate(data ? (persona?.home ?? '/catalogo') : '/onboarding', { replace: true });
  }

  async function signInWith(addr: string, pwd: string, who: string, persona: Persona | null) {
    setBusy(who);
    setError(null);
    setInfo(null);
    try {
      const { data, error: err } = await supabase.auth.signInWithPassword({ email: addr, password: pwd });
      if (err) throw err;
      if (data.user) await goHome(data.user.id, persona);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(null);
    }
  }

  function onPersona(p: Persona) {
    const pwd = import.meta.env.VITE_DEMO_PASSWORD as string | undefined;
    if (!pwd) {
      setError('Falta VITE_DEMO_PASSWORD en el entorno.');
      return;
    }
    void signInWith(p.email, pwd, p.key, p);
  }

  function onSignIn(e: FormEvent) {
    e.preventDefault();
    const addr = email.trim();
    void signInWith(addr, password, 'email', personaByEmail(addr));
  }

  async function onSignUp() {
    setBusy('signup');
    setError(null);
    setInfo(null);
    try {
      const { data, error: err } = await supabase.auth.signUp({ email: email.trim(), password });
      if (err) throw err;
      if (data.session && data.user) {
        await goHome(data.user.id, null);
      } else {
        setInfo('Cuenta creada. Si tu proyecto pide confirmación, revisa tu correo y luego inicia sesión.');
      }
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="picker">
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="persona-grid">
        {PERSONAS.filter((p) => p.key === 'comprador').map((p) => (
          <button
            key={p.key}
            type="button"
            className={`persona persona-${p.key}`}
            disabled={busy !== null}
            onClick={() => onPersona(p)}
          >
            <span className="persona-emoji" aria-hidden="true">
              {p.emoji}
            </span>
            <span className="persona-role">{p.roleLabel}</span>
            <strong className="persona-name">
              {p.name} · {p.business}
            </strong>
            <span className="persona-email">{p.email}</span>
            <span className="persona-cta">{busy === p.key ? 'Entrando…' : `Entrar como ${p.roleLabel.toLowerCase()}`}</span>
          </button>
        ))}
      </div>

      <p className="tip">Tú eres el comprador. La proveedora y el transportista avanzan solos, en vivo.</p>

      {info && <div className="alert ok">{info}</div>}
      {!showEmail ? (
        <button type="button" className="link-quiet" onClick={() => setShowEmail(true)}>
          Entrar con correo
        </button>
      ) : (
        <form onSubmit={onSignIn} className="card stack email-form">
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
          <button type="submit" disabled={busy !== null}>
            {busy === 'email' ? 'Procesando…' : 'Iniciar sesión'}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy !== null || !email || password.length < 6}
            onClick={onSignUp}
          >
            Crear cuenta
          </button>
        </form>
      )}
    </div>
  );
}

export default function Login() {
  return (
    <div className="login-page">
      <a className="logo" href="/">
        <span className="logo-mark" aria-hidden="true" />
        {BRAND}
      </a>
      <h1 className="login-title">Elige tu papel</h1>
      <RolePicker />
      <footer className="app-footer">{DISCLAIMER}</footer>
    </div>
  );
}
