export type AppRole = 'buyer' | 'supplier' | 'carrier';
export type OrderStatus =
  | 'requested'
  | 'accepted'
  | 'awaiting_payment'
  | 'ready_for_pickup'
  | 'in_transit'
  | 'delivery_pending_confirmation'
  | 'completed'
  | 'cancelled'
  | 'manual_review';
export type DeliveryStatus = 'open' | 'assigned' | 'picked_up' | 'delivery_requested' | 'delivered' | 'cancelled';
export type OfferStatus = 'pending' | 'accepted' | 'rejected';
export type PaymentStatus =
  | 'pending_creation'
  | 'awaiting_payment'
  | 'paid'
  | 'expired'
  | 'failed'
  | 'reconciliation_required';
export type PaymentKind = 'goods' | 'freight';
export type ProductCategory = 'empaques' | 'textiles' | 'no_perecedero';

export interface Profile {
  id: string;
  display_name: string;
  business_name: string;
  locality: string;
  verification_status: string;
  created_at: string;
}

export interface Product {
  id: string;
  supplier_id: string;
  title: string;
  category: ProductCategory;
  description: string;
  unit: string;
  min_qty: number;
  price_cents: number;
  stock_qty: number;
  active: boolean;
  created_at: string;
}

export interface ProductWithSupplier extends Product {
  supplier: { business_name: string; locality: string } | null;
}

export interface Order {
  id: string;
  buyer_id: string;
  supplier_id: string;
  status: OrderStatus;
  goods_total_cents: number;
  dropoff_zone: string;
  stock_reserved: boolean;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  title_snapshot: string;
  unit_snapshot: string;
  qty: number;
  unit_price_cents: number;
}

export interface Delivery {
  id: string;
  order_id: string;
  carrier_id: string | null;
  pickup_zone: string;
  dropoff_zone: string;
  goods_summary: string;
  status: DeliveryStatus;
  fee_cents: number | null;
  created_at: string;
}

export interface DeliveryOffer {
  id: string;
  delivery_id: string;
  carrier_id: string;
  fee_cents: number;
  status: OfferStatus;
  created_at: string;
}

export interface PaymentRequest {
  id: string;
  order_id: string;
  kind: PaymentKind;
  beneficiary_id: string;
  amount_cents: number;
  status: PaymentStatus;
  provider: string;
  environment: string;
  method?: string;
  external_request_id: string | null;
  qr_string: string | null;
  expires_at: string | null;
  failure_reason: string | null;
  created_at: string;
}

export interface Review {
  id: string;
  order_id: string;
  author_id: string;
  target_id: string;
  rating: number;
  comment: string;
  created_at: string;
}

export interface CatalogImport {
  id: string;
  supplier_id: string;
  storage_path: string;
  status: string;
  draft_json: DraftJson | null;
  error: string | null;
  created_at: string;
}

export interface DraftItem {
  title: string | null;
  category: string | null;
  unit: string | null;
  min_qty: number | null;
  price_cents: number | null;
  stock_qty: number | null;
  warnings?: string[];
}

export interface DraftJson {
  source: 'claude' | 'fixture';
  items: DraftItem[];
  warnings?: string[];
}

export interface OpenDelivery {
  delivery_id: string;
  pickup_zone: string;
  dropoff_zone: string;
  goods_summary: string;
  created_at: string;
  my_offer_cents: number | null;
}
