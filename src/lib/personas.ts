export type PersonaKey = 'proveedor' | 'comprador' | 'transportista';

export interface Persona {
  key: PersonaKey;
  name: string;
  business: string;
  emoji: string;
  email: string;
  roleLabel: string;
  home: string;
}

export const PERSONAS: Persona[] = [
  {
    key: 'proveedor',
    name: 'Laura',
    business: 'Cajas del Bajío',
    emoji: '🏭',
    email: 'proveedor@demo.local',
    roleLabel: 'Proveedor',
    home: '/proveedor',
  },
  {
    key: 'comprador',
    name: 'Marco',
    business: 'Abarrotes La Esquina',
    emoji: '🏪',
    email: 'comprador@demo.local',
    roleLabel: 'Comprador',
    home: '/catalogo',
  },
  {
    key: 'transportista',
    name: 'Juan',
    business: 'Fletes Rápidos Juan',
    emoji: '🚚',
    email: 'transportista@demo.local',
    roleLabel: 'Transportista',
    home: '/transportista',
  },
];

export function personaByEmail(email?: string | null): Persona | null {
  return PERSONAS.find((p) => p.email === email) ?? null;
}
