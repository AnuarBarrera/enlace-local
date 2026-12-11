import { useCallback, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { invokeOrThrow } from '../lib/api';
import { useToast } from '../ui/toastContext';

/** Avanza los papeles bot del pedido: llama a demo_autopilot_step 1.8 s después de cada cambio. */
export function useDemoAutopilot(orderId: string, tick: unknown) {
  const { show } = useToast();
  const running = useRef(false);
  const timer = useRef<number | null>(null);
  const alive = useRef(true);

  const run = useCallback(async () => {
    if (running.current || !alive.current) return;
    running.current = true;
    try {
      for (let i = 0; i < 20 && alive.current; i++) {
        await new Promise((r) => setTimeout(r, 1800));
        if (!alive.current) break;
        const { data, error } = await supabase.rpc('demo_autopilot_step', { p_order_id: orderId });
        if (error || data == null) break;
        if (data === 'need_charges') {
          await invokeOrThrow('payments', { action: 'create-charges', order_id: orderId });
        } else if (typeof data === 'string') {
          show(`🤖 ${data}`);
        }
      }
    } catch {
      // El autopilot es best-effort.
    } finally {
      running.current = false;
    }
  }, [orderId, show]);

  useEffect(() => {
    alive.current = true;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void run(), 0);
    return () => {
      alive.current = false;
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [run, tick]);
}
