import { useEffect, useRef } from 'react';
import { supabase } from './supabase';

export interface RealtimeSpec {
  table: string;
  filter?: string;
}

// Suscribe a cambios de Postgres y ejecuta onChange (recarga) ante cualquier evento.
export function useRealtimeReload(channelName: string, specs: RealtimeSpec[], onChange: () => void) {
  const cb = useRef(onChange);
  useEffect(() => {
    cb.current = onChange;
  }, [onChange]);

  const key = JSON.stringify(specs);
  useEffect(() => {
    const list = JSON.parse(key) as RealtimeSpec[];
    let channel = supabase.channel(channelName);
    for (const s of list) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: s.table, ...(s.filter ? { filter: s.filter } : {}) },
        () => cb.current(),
      );
    }
    channel.subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [channelName, key]);
}
