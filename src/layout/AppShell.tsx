import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/useAuth';

export default function AppShell() {
  const { profile, roles } = useAuth();
  const navigate = useNavigate();

  async function signOut() {
    await supabase.auth.signOut();
    navigate('/login', { replace: true });
  }

  return (
    <>
      <header className="topbar">
        <strong className="brand">{profile?.business_name ?? 'Red comercial B2B'}</strong>
        <nav>
          <NavLink to="/catalogo">Catálogo</NavLink>
          <NavLink to="/pedidos">Mis pedidos</NavLink>
          {roles.includes('supplier') && <NavLink to="/proveedor">Proveedor</NavLink>}
          {roles.includes('carrier') && <NavLink to="/transportista">Entregas</NavLink>}
          <button type="button" className="link" onClick={signOut}>
            Salir
          </button>
        </nav>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </>
  );
}
