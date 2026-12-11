import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/useAuth';
import { personaByEmail } from '../lib/personas';
import { ROLE_LABELS } from '../lib/format';

export default function AppShell() {
  const { session, profile, roles } = useAuth();
  const navigate = useNavigate();
  const persona = personaByEmail(session?.user.email);

  async function signOut() {
    await supabase.auth.signOut();
    navigate('/login', { replace: true });
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-id">
          {persona ? (
            <span className={`role-badge role-${persona.key}`}>
              <span aria-hidden="true">{persona.emoji}</span> {persona.name} · {persona.roleLabel}
            </span>
          ) : (
            <span className="role-badge role-neutral">{roles.map((r) => ROLE_LABELS[r]).join(' · ') || 'Sin rol'}</span>
          )}
          <strong className="brand">{profile?.business_name ?? 'Red Local B2B'}</strong>
        </div>
        <nav className="topnav">
          <NavLink to="/catalogo">Catálogo</NavLink>
          <NavLink to="/pedidos">Mis pedidos</NavLink>
          {roles.includes('supplier') && <NavLink to="/proveedor">Proveedor</NavLink>}
          {roles.includes('carrier') && <NavLink to="/transportista">Entregas</NavLink>}
          <button type="button" className="link" onClick={signOut}>
            Cambiar de papel
          </button>
        </nav>
      </header>
      <main className="page">
        <Outlet />
      </main>
      <footer className="app-footer">PoC hackatón · pagos simulados por defecto · sin custodia de fondos</footer>
    </>
  );
}
