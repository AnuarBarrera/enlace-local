export const ORDER_STATUS_LABELS: Record<string, string> = {
  requested: 'Solicitado',
  accepted: 'Aceptado por proveedor',
  awaiting_payment: 'Esperando pagos',
  ready_for_pickup: 'Listo para recoger',
  in_transit: 'En camino',
  delivery_pending_confirmation: 'Entrega por confirmar',
  completed: 'Completado',
  cancelled: 'Cancelado',
  manual_review: 'Revisión manual',
};

export const ORDER_TIMELINE = [
  'requested',
  'accepted',
  'awaiting_payment',
  'ready_for_pickup',
  'in_transit',
  'delivery_pending_confirmation',
  'completed',
];

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending_creation: 'Pendiente de crear',
  awaiting_payment: 'Esperando pago',
  paid: 'Pagado',
  expired: 'Expirado',
  failed: 'Falló',
  reconciliation_required: 'Requiere revisión',
};

export const PAYMENT_KIND_LABELS: Record<string, string> = {
  goods: 'Mercancía → proveedor',
  freight: 'Flete → transportista',
};

export const DELIVERY_STATUS_LABELS: Record<string, string> = {
  open: 'Abierta',
  assigned: 'Asignada',
  picked_up: 'Recogida',
  delivery_requested: 'Confirmación solicitada',
  delivered: 'Entregada',
  cancelled: 'Cancelada',
};

export const CATEGORY_LABELS: Record<string, string> = {
  empaques: 'Empaques',
  textiles: 'Textiles',
  no_perecedero: 'No perecedero',
};

export const ROLE_LABELS: Record<string, string> = {
  buyer: 'Comprador',
  supplier: 'Proveedor',
  carrier: 'Transportista',
};

export function centsToMXN(c: number): string {
  return (c / 100).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
}

// Devuelve centavos, o null si el texto está vacío o no es un número válido.
export function pesosToCents(input: string): number | null {
  const t = input.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}
