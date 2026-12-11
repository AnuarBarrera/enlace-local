import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { errMsg, rpcOrThrow } from '../lib/api';
import { ROLE_LABELS } from '../lib/format';
import type { AppRole } from '../lib/types';

const ALL_ROLES: AppRole[] = ['buyer', 'supplier', 'carrier'];

export default function Onboarding() {
  const { profile, refresh } = useAuth();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [locality, setLocality] = useState('');
  const [phone, setPhone] = useState('');
  const [roles, setRoles] = useState<AppRole[]>(['buyer']);
  const [zone, setZone] = useState('');
  const [capacity, setCapacity] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (profile) return <Navigate to="/catalogo" replace />;

  function toggle(role: AppRole) {
    setRoles((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (roles.length === 0) {
      setError('Elige al menos un rol.');
      return;
    }
    if (roles.includes('carrier') && !zone.trim()) {
      setError('Indica la zona de operación del transportista.');
      return;
    }
    setBusy(true);
    try {
      await rpcOrThrow('complete_onboarding', {
        p_display_name: displayName.trim(),
        p_business_name: businessName.trim(),
        p_locality: locality.trim(),
        p_roles: roles,
        p_phone: phone.trim(),
        p_zone: zone.trim(),
        p_capacity: capacity.trim(),
      });
      await refresh();
      navigate('/catalogo', { replace: true });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card narrow">
      <h1>Completa tu perfil</h1>
      <form onSubmit={onSubmit} className="stack">
        <label>
          Nombre
          <input required maxLength={80} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        </label>
        <label>
          Nombre del negocio
          <input required maxLength={120} value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
        </label>
        <label>
          Localidad
          <input required maxLength={80} value={locality} onChange={(e) => setLocality(e.target.value)} />
        </label>
        <label>
          Teléfono (privado)
          <input type="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <fieldset>
          <legend>Roles</legend>
          {ALL_ROLES.map((role) => (
            <label key={role} className="check">
              <input type="checkbox" checked={roles.includes(role)} onChange={() => toggle(role)} />
              {ROLE_LABELS[role]}
            </label>
          ))}
        </fieldset>
        {roles.includes('carrier') && (
          <>
            <label>
              Zona de operación
              <input required value={zone} onChange={(e) => setZone(e.target.value)} />
            </label>
            <label>
              Capacidad
              <input maxLength={200} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
            </label>
          </>
        )}
        {error && <div className="alert error">{error}</div>}
        <button type="submit" disabled={busy}>
          {busy ? 'Guardando…' : 'Guardar y continuar'}
        </button>
      </form>
    </section>
  );
}
