import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!url || !publishableKey) {
  throw new Error('Faltan VITE_SUPABASE_URL o VITE_SUPABASE_PUBLISHABLE_KEY en el entorno.');
}

// sessionStorage: cada pestaña mantiene su propia sesión (3 pestañas = 3 papeles distintos).
export const supabase = createClient(url, publishableKey, {
  auth: { storage: window.sessionStorage },
});
