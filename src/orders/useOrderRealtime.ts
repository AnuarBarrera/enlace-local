import { useRealtimeReload } from '../lib/useRealtimeReload';

// Recarga el detalle del pedido ante cambios en sus tablas relacionadas.
export function useOrderRealtime(orderId: string, onChange: () => void) {
  useRealtimeReload(
    `order-${orderId}`,
    [
      { table: 'orders', filter: `id=eq.${orderId}` },
      { table: 'deliveries', filter: `order_id=eq.${orderId}` },
      { table: 'payment_requests', filter: `order_id=eq.${orderId}` },
      { table: 'delivery_offers' },
    ],
    onChange,
  );
}
