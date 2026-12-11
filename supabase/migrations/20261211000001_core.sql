-- PoC Red comercial B2B: esquema, RLS, storage, realtime y RPC.
-- Toda transición de estado pasa por funciones SECURITY DEFINER con search_path vacío.

create type public.app_role as enum ('buyer','supplier','carrier');
create type public.order_status as enum ('requested','accepted','awaiting_payment','ready_for_pickup','in_transit','delivery_pending_confirmation','completed','cancelled','manual_review');
create type public.delivery_status as enum ('open','assigned','picked_up','delivery_requested','delivered','cancelled');
create type public.offer_status as enum ('pending','accepted','rejected');
create type public.payment_status as enum ('pending_creation','awaiting_payment','paid','expired','failed','reconciliation_required');
create type public.payment_kind as enum ('goods','freight');
create type public.payment_env as enum ('mock','live');
create type public.import_status as enum ('uploaded','processing','draft_ready','failed','published');
create type public.product_category as enum ('empaques','textiles','no_perecedero');

-- ---------- tablas ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(display_name) between 1 and 80),
  business_name text not null check (length(business_name) between 1 and 120),
  locality text not null check (length(locality) between 1 and 80),
  verification_status text not null default 'unverified' check (verification_status in ('unverified','reviewed')),
  created_at timestamptz not null default now()
);
create table public.profile_contacts (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  phone text check (phone is null or length(phone) <= 30)
);
create table public.profile_roles (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null,
  primary key (profile_id, role)
);
create table public.carrier_profiles (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  zone text not null check (length(zone) between 1 and 80),
  capacity_description text not null default '' check (length(capacity_description) <= 200),
  available boolean not null default true
);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  category public.product_category not null,
  description text not null default '' check (length(description) <= 500),
  unit text not null check (length(unit) between 1 and 30),
  min_qty integer not null default 1 check (min_qty > 0),
  price_cents bigint not null check (price_cents > 0),
  stock_qty integer not null default 0 check (stock_qty >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.products (supplier_id);
create index on public.products (active, category);
create table public.catalog_imports (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null,
  status public.import_status not null default 'uploaded',
  draft_json jsonb,
  error text,
  created_at timestamptz not null default now()
);
create index on public.catalog_imports (supplier_id, created_at);
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.profiles(id),
  supplier_id uuid not null references public.profiles(id),
  status public.order_status not null default 'requested',
  goods_total_cents bigint not null check (goods_total_cents > 0),
  dropoff_zone text not null check (length(dropoff_zone) between 1 and 80),
  stock_reserved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (buyer_id <> supplier_id)
);
create index on public.orders (buyer_id);
create index on public.orders (supplier_id);
create index on public.orders (status);
create table public.order_private (
  order_id uuid primary key references public.orders(id) on delete cascade,
  delivery_address text not null check (length(delivery_address) between 1 and 300)
);
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  title_snapshot text not null,
  unit_snapshot text not null,
  qty integer not null check (qty > 0),
  unit_price_cents bigint not null check (unit_price_cents > 0)
);
create index on public.order_items (order_id);
create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  carrier_id uuid references public.profiles(id),
  pickup_zone text not null,
  dropoff_zone text not null,
  goods_summary text not null default '',
  status public.delivery_status not null default 'open',
  fee_cents bigint check (fee_cents is null or fee_cents > 0),
  created_at timestamptz not null default now()
);
create index on public.deliveries (carrier_id);
create index on public.deliveries (status);
create table public.delivery_offers (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.deliveries(id) on delete cascade,
  carrier_id uuid not null references public.profiles(id),
  fee_cents bigint not null check (fee_cents > 0),
  status public.offer_status not null default 'pending',
  created_at timestamptz not null default now(),
  unique (delivery_id, carrier_id)
);
create index on public.delivery_offers (carrier_id);
create table public.payment_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  external_account_id text not null,
  provider text not null check (provider in ('mock','pey')),
  environment public.payment_env not null,
  status text not null default 'pending' check (status in ('pending','active','error')),
  masked_clabe text not null check (masked_clabe ~ '^\*{4}[0-9]{4}$' or masked_clabe = 'Cuenta CoDi del operador'),
  consent_reference text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (owner_id, provider, environment)
);
create table public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  kind public.payment_kind not null,
  beneficiary_id uuid not null references public.profiles(id),
  payment_account_id uuid not null references public.payment_accounts(id),
  amount_cents bigint not null check (amount_cents > 0),
  status public.payment_status not null default 'pending_creation',
  provider text not null,
  environment public.payment_env not null,
  external_request_id text,
  qr_string text,
  expires_at timestamptz,
  failure_reason text,
  creation_attempted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.payment_requests (order_id);
create unique index payment_requests_active_one on public.payment_requests (order_id, kind)
  where status in ('pending_creation','awaiting_payment','paid','reconciliation_required');
create unique index payment_requests_external on public.payment_requests (provider, environment, external_request_id)
  where external_request_id is not null;
create table public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references public.payment_requests(id),
  provider text not null,
  environment public.payment_env not null,
  external_request_id text,
  external_transaction_id text not null,
  bank_account_external_id text,
  received_cents bigint not null,
  received_at timestamptz not null,
  reconciliation_status text not null,
  created_at timestamptz not null default now(),
  unique (provider, environment, external_transaction_id)
);
create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  environment text not null,
  event_key text not null,
  processed_at timestamptz not null default now(),
  outcome text,
  unique (provider, environment, event_key)
);
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  author_id uuid not null references public.profiles(id),
  target_id uuid not null references public.profiles(id),
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (length(comment) <= 500),
  created_at timestamptz not null default now(),
  unique (order_id, author_id, target_id),
  check (author_id <> target_id)
);
create index on public.reviews (target_id);
create table public.audit_events (
  id bigint generated always as identity primary key,
  actor_id uuid,
  entity_type text not null,
  entity_id uuid,
  action text not null,
  created_at timestamptz not null default now(),
  sanitized_details jsonb not null default '{}'
);
create table public.app_settings (
  key text primary key,
  value text not null
);
insert into public.app_settings values ('payments_environment','mock');

-- ---------- helpers ----------
create function public.has_role(p_role public.app_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profile_roles where profile_id = auth.uid() and role = p_role);
$$;
create function public.is_order_participant(p_order_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.orders o where o.id = p_order_id and (o.buyer_id = auth.uid() or o.supplier_id = auth.uid()))
      or exists (select 1 from public.deliveries d where d.order_id = p_order_id and d.carrier_id = auth.uid());
$$;
create function public.audit(p_entity text, p_id uuid, p_action text, p_details jsonb default '{}') returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_events (actor_id, entity_type, entity_id, action, sanitized_details)
  values (auth.uid(), p_entity, p_id, p_action, coalesce(p_details, '{}'));
$$;

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.profile_contacts enable row level security;
alter table public.profile_roles enable row level security;
alter table public.carrier_profiles enable row level security;
alter table public.products enable row level security;
alter table public.catalog_imports enable row level security;
alter table public.orders enable row level security;
alter table public.order_private enable row level security;
alter table public.order_items enable row level security;
alter table public.deliveries enable row level security;
alter table public.delivery_offers enable row level security;
alter table public.payment_accounts enable row level security;
alter table public.payment_requests enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.webhook_events enable row level security;
alter table public.reviews enable row level security;
alter table public.audit_events enable row level security;
alter table public.app_settings enable row level security;

revoke all on all tables in schema public from anon;
revoke insert, update, delete on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update on public.products to authenticated;
grant insert on public.catalog_imports to authenticated;

create policy profiles_read on public.profiles for select to authenticated using (true);
create policy contacts_own on public.profile_contacts for select to authenticated using (profile_id = auth.uid());
create policy roles_read on public.profile_roles for select to authenticated using (true);
create policy carriers_read on public.carrier_profiles for select to authenticated using (true);
create policy products_read on public.products for select to authenticated using (active or supplier_id = auth.uid());
create policy products_insert on public.products for insert to authenticated
  with check (supplier_id = auth.uid() and public.has_role('supplier'));
create policy products_update on public.products for update to authenticated
  using (supplier_id = auth.uid()) with check (supplier_id = auth.uid());
create policy imports_own on public.catalog_imports for select to authenticated using (supplier_id = auth.uid());
create policy imports_insert on public.catalog_imports for insert to authenticated
  with check (supplier_id = auth.uid() and public.has_role('supplier') and status = 'uploaded' and draft_json is null);
create policy orders_read on public.orders for select to authenticated using (public.is_order_participant(id));
create policy order_private_read on public.order_private for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and o.buyer_id = auth.uid())
  or exists (select 1 from public.deliveries d where d.order_id = order_private.order_id and d.carrier_id = auth.uid()));
create policy order_items_read on public.order_items for select to authenticated using (public.is_order_participant(order_id));
create policy deliveries_read on public.deliveries for select to authenticated using (public.is_order_participant(order_id));
create policy offers_read on public.delivery_offers for select to authenticated using (
  carrier_id = auth.uid()
  or exists (select 1 from public.deliveries d join public.orders o on o.id = d.order_id
             where d.id = delivery_id and o.buyer_id = auth.uid()));
create policy accounts_own on public.payment_accounts for select to authenticated using (owner_id = auth.uid());
create policy payreq_read on public.payment_requests for select to authenticated using (public.is_order_participant(order_id));
create policy reviews_read on public.reviews for select to authenticated using (true);
-- payment_transactions, webhook_events, audit_events, app_settings: sin políticas => sin acceso del cliente.

-- ---------- storage ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalog-imports', 'catalog-imports', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy catalog_imports_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'catalog-imports' and (storage.foldername(name))[1] = auth.uid()::text);
create policy catalog_imports_read on storage.objects for select to authenticated
  using (bucket_id = 'catalog-imports' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- realtime ----------
alter publication supabase_realtime add table public.orders, public.deliveries, public.delivery_offers, public.payment_requests;

-- ---------- RPC ----------
create function public.complete_onboarding(p_display_name text, p_business_name text, p_locality text,
  p_roles public.app_role[], p_phone text, p_zone text default null, p_capacity text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  if p_roles is null or cardinality(p_roles) = 0 then raise exception 'Selecciona al menos un rol'; end if;
  insert into public.profiles (id, display_name, business_name, locality)
  values (v_uid, p_display_name, p_business_name, p_locality)
  on conflict (id) do update set display_name = excluded.display_name, business_name = excluded.business_name, locality = excluded.locality;
  insert into public.profile_contacts (profile_id, phone) values (v_uid, p_phone)
  on conflict (profile_id) do update set phone = excluded.phone;
  delete from public.profile_roles where profile_id = v_uid and role <> all (p_roles);
  insert into public.profile_roles (profile_id, role) select v_uid, r from unnest(p_roles) r on conflict do nothing;
  if 'carrier' = any (p_roles) then
    if coalesce(p_zone, '') = '' then raise exception 'El transportista debe declarar su zona'; end if;
    insert into public.carrier_profiles (profile_id, zone, capacity_description)
    values (v_uid, p_zone, coalesce(p_capacity, ''))
    on conflict (profile_id) do update set zone = excluded.zone, capacity_description = excluded.capacity_description;
  end if;
  perform public.audit('profile', v_uid, 'onboarding');
end $$;

create function public.create_order(p_product_id uuid, p_qty integer, p_dropoff_zone text, p_address text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); p public.products; v_order uuid;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  select * into p from public.products where id = p_product_id and active;
  if not found then raise exception 'Producto no disponible'; end if;
  if p.supplier_id = v_uid then raise exception 'No puedes comprar tu propio producto'; end if;
  if p_qty is null or p_qty < p.min_qty then raise exception 'La cantidad mínima es %', p.min_qty; end if;
  if coalesce(trim(p_address), '') = '' or coalesce(trim(p_dropoff_zone), '') = '' then raise exception 'Dirección y zona son obligatorias'; end if;
  insert into public.orders (buyer_id, supplier_id, goods_total_cents, dropoff_zone)
  values (v_uid, p.supplier_id, p.price_cents * p_qty, trim(p_dropoff_zone)) returning id into v_order;
  insert into public.order_private (order_id, delivery_address) values (v_order, trim(p_address));
  insert into public.order_items (order_id, product_id, title_snapshot, unit_snapshot, qty, unit_price_cents)
  values (v_order, p.id, p.title, p.unit, p_qty, p.price_cents);
  perform public.audit('order', v_order, 'created', jsonb_build_object('qty', p_qty));
  return v_order;
end $$;

create function public.accept_order(p_order_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; it public.order_items; v_stock integer; v_supplier public.profiles;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or o.supplier_id <> auth.uid() then raise exception 'Solo el proveedor puede aceptar este pedido'; end if;
  if o.status <> 'requested' then raise exception 'El pedido ya no está pendiente'; end if;
  for it in select * from public.order_items where order_id = p_order_id loop
    select stock_qty into v_stock from public.products where id = it.product_id for update;
    if v_stock < it.qty then raise exception 'Stock insuficiente'; end if;
    update public.products set stock_qty = stock_qty - it.qty where id = it.product_id;
  end loop;
  update public.orders set status = 'accepted', stock_reserved = true, updated_at = now() where id = p_order_id;
  select * into v_supplier from public.profiles where id = o.supplier_id;
  insert into public.deliveries (order_id, pickup_zone, dropoff_zone, goods_summary)
  select p_order_id, v_supplier.locality, o.dropoff_zone,
         string_agg(i.qty || ' x ' || i.title_snapshot, ', ')
  from public.order_items i where i.order_id = p_order_id;
  perform public.audit('order', p_order_id, 'accepted');
end $$;

create function public.cancel_order(p_order_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; it public.order_items;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or auth.uid() not in (o.buyer_id, o.supplier_id) then raise exception 'No autorizado'; end if;
  if o.status in ('completed','cancelled','manual_review') then raise exception 'El pedido no se puede cancelar'; end if;
  if exists (select 1 from public.payment_transactions t join public.payment_requests r on r.id = t.request_id where r.order_id = p_order_id) then
    update public.orders set status = 'manual_review', updated_at = now() where id = p_order_id;
    perform public.audit('order', p_order_id, 'manual_review_after_payment');
    return;
  end if;
  if o.stock_reserved then
    for it in select * from public.order_items where order_id = p_order_id loop
      update public.products set stock_qty = stock_qty + it.qty where id = it.product_id;
    end loop;
  end if;
  update public.orders set status = 'cancelled', stock_reserved = false, updated_at = now() where id = p_order_id;
  update public.deliveries set status = 'cancelled' where order_id = p_order_id;
  update public.payment_requests set status = 'failed', failure_reason = 'order_cancelled', updated_at = now()
   where order_id = p_order_id and status in ('pending_creation','awaiting_payment');
  perform public.audit('order', p_order_id, 'cancelled');
end $$;

create function public.list_open_deliveries()
returns table (delivery_id uuid, pickup_zone text, dropoff_zone text, goods_summary text, created_at timestamptz, my_offer_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_role('carrier') then raise exception 'Solo transportistas'; end if;
  return query
    select d.id, d.pickup_zone, d.dropoff_zone, d.goods_summary, d.created_at,
           (select f.fee_cents from public.delivery_offers f where f.delivery_id = d.id and f.carrier_id = auth.uid())
    from public.deliveries d join public.orders o on o.id = d.order_id
    where d.status = 'open' and o.status = 'accepted' and o.buyer_id <> auth.uid() and o.supplier_id <> auth.uid()
    order by d.created_at desc;
end $$;

create function public.submit_offer(p_delivery_id uuid, p_fee_cents bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare d public.deliveries; o public.orders; v_id uuid;
begin
  if not public.has_role('carrier') then raise exception 'Solo transportistas'; end if;
  if p_fee_cents is null or p_fee_cents <= 0 then raise exception 'Tarifa inválida'; end if;
  select * into d from public.deliveries where id = p_delivery_id;
  if not found or d.status <> 'open' then raise exception 'La entrega no está abierta'; end if;
  select * into o from public.orders where id = d.order_id;
  if auth.uid() in (o.buyer_id, o.supplier_id) then raise exception 'No puedes ofertar en tu propio pedido'; end if;
  insert into public.delivery_offers (delivery_id, carrier_id, fee_cents) values (p_delivery_id, auth.uid(), p_fee_cents)
  on conflict (delivery_id, carrier_id) do update set fee_cents = excluded.fee_cents
    where public.delivery_offers.status = 'pending'
  returning id into v_id;
  if v_id is null then raise exception 'Tu oferta ya fue resuelta'; end if;
  perform public.audit('delivery_offer', v_id, 'submitted', jsonb_build_object('fee_cents', p_fee_cents));
  return v_id;
end $$;

create function public.accept_offer(p_offer_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.delivery_offers; d public.deliveries; o public.orders; v_env public.payment_env;
        a_sup public.payment_accounts; a_car public.payment_accounts;
begin
  select * into f from public.delivery_offers where id = p_offer_id;
  if not found then raise exception 'Oferta no encontrada'; end if;
  select * into d from public.deliveries where id = f.delivery_id for update;
  select * into o from public.orders where id = d.order_id for update;
  if o.buyer_id <> auth.uid() then raise exception 'Solo el comprador elige la oferta'; end if;
  if d.status <> 'open' or o.status <> 'accepted' or f.status <> 'pending' then raise exception 'La oferta ya no se puede aceptar'; end if;
  select value::public.payment_env into v_env from public.app_settings where key = 'payments_environment';
  select * into a_sup from public.payment_accounts where owner_id = o.supplier_id and environment = v_env and status = 'active' limit 1;
  select * into a_car from public.payment_accounts where owner_id = f.carrier_id and environment = v_env and status = 'active' limit 1;
  if a_sup.id is null then raise exception 'El proveedor no tiene cuenta de cobro activa'; end if;
  if a_car.id is null then raise exception 'El transportista no tiene cuenta de cobro activa'; end if;
  update public.delivery_offers set status = 'accepted' where id = f.id;
  update public.delivery_offers set status = 'rejected' where delivery_id = d.id and id <> f.id;
  update public.deliveries set status = 'assigned', carrier_id = f.carrier_id, fee_cents = f.fee_cents where id = d.id;
  update public.orders set status = 'awaiting_payment', updated_at = now() where id = o.id;
  insert into public.payment_requests (order_id, kind, beneficiary_id, payment_account_id, amount_cents, provider, environment)
  values (o.id, 'goods', o.supplier_id, a_sup.id, o.goods_total_cents, a_sup.provider, v_env),
         (o.id, 'freight', f.carrier_id, a_car.id, f.fee_cents, a_car.provider, v_env);
  perform public.audit('delivery_offer', f.id, 'accepted');
end $$;

create function public.get_order_address(p_order_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  if not (exists (select 1 from public.orders where id = p_order_id and buyer_id = auth.uid())
          or exists (select 1 from public.deliveries where order_id = p_order_id and carrier_id = auth.uid())) then
    raise exception 'Dirección disponible solo para participantes autorizados';
  end if;
  select delivery_address into v from public.order_private where order_id = p_order_id;
  return v;
end $$;

create function public.mark_picked_up(p_delivery_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.deliveries; o public.orders;
begin
  select * into d from public.deliveries where id = p_delivery_id for update;
  if not found or d.carrier_id is distinct from auth.uid() then raise exception 'Solo el transportista asignado'; end if;
  select * into o from public.orders where id = d.order_id for update;
  if o.status <> 'ready_for_pickup' then raise exception 'Aún no se concilian ambos pagos'; end if;
  update public.deliveries set status = 'picked_up' where id = d.id;
  update public.orders set status = 'in_transit', updated_at = now() where id = o.id;
  perform public.audit('delivery', d.id, 'picked_up');
end $$;

create function public.request_delivery_confirmation(p_delivery_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.deliveries;
begin
  select * into d from public.deliveries where id = p_delivery_id for update;
  if not found or d.carrier_id is distinct from auth.uid() then raise exception 'Solo el transportista asignado'; end if;
  if d.status <> 'picked_up' then raise exception 'Primero marca la recogida'; end if;
  update public.deliveries set status = 'delivery_requested' where id = d.id;
  update public.orders set status = 'delivery_pending_confirmation', updated_at = now() where id = d.order_id;
  perform public.audit('delivery', d.id, 'delivery_requested');
end $$;

create function public.confirm_delivery(p_order_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or o.buyer_id <> auth.uid() then raise exception 'Solo el comprador confirma la entrega'; end if;
  if o.status <> 'delivery_pending_confirmation' then raise exception 'El transportista aún no solicita confirmación'; end if;
  update public.deliveries set status = 'delivered' where order_id = p_order_id;
  update public.orders set status = 'completed', updated_at = now() where id = p_order_id;
  perform public.audit('order', p_order_id, 'completed');
end $$;

create function public.create_review(p_order_id uuid, p_target_id uuid, p_rating integer, p_comment text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_carrier uuid; v_parts uuid[];
begin
  select * into o from public.orders where id = p_order_id;
  if not found or o.status <> 'completed' then raise exception 'Solo se reseñan pedidos completados'; end if;
  select carrier_id into v_carrier from public.deliveries where order_id = p_order_id;
  v_parts := array[o.buyer_id, o.supplier_id, v_carrier];
  if not (auth.uid() = any (v_parts)) or not (p_target_id = any (v_parts)) or p_target_id = auth.uid() then
    raise exception 'Reseña no permitida';
  end if;
  insert into public.reviews (order_id, author_id, target_id, rating, comment)
  values (p_order_id, auth.uid(), p_target_id, p_rating, coalesce(p_comment, ''));
exception when unique_violation then raise exception 'Ya reseñaste a este participante';
end $$;

create function public.publish_import(p_import_id uuid, p_items jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare imp public.catalog_imports; it jsonb; n integer := 0;
begin
  select * into imp from public.catalog_imports where id = p_import_id for update;
  if not found or imp.supplier_id <> auth.uid() then raise exception 'No autorizado'; end if;
  if imp.status <> 'draft_ready' then raise exception 'El borrador no está listo'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Sin productos para publicar'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if coalesce(it->>'title','') = '' or (it->>'category') not in ('empaques','textiles','no_perecedero')
       or coalesce(it->>'unit','') = '' or coalesce((it->>'min_qty')::int, 0) <= 0
       or coalesce((it->>'price_cents')::bigint, 0) <= 0 or coalesce((it->>'stock_qty')::int, 0) < 0 then
      raise exception 'Producto inválido: revisa título, categoría, unidad, mínimo, precio y stock';
    end if;
    insert into public.products (supplier_id, title, category, unit, min_qty, price_cents, stock_qty)
    values (auth.uid(), it->>'title', (it->>'category')::public.product_category, it->>'unit',
            (it->>'min_qty')::int, (it->>'price_cents')::bigint, coalesce((it->>'stock_qty')::int, 0));
    n := n + 1;
  end loop;
  update public.catalog_imports set status = 'published' where id = p_import_id;
  perform public.audit('catalog_import', p_import_id, 'published', jsonb_build_object('items', n));
  return n;
end $$;

-- ---------- pagos (solo service_role) ----------
create function public.set_payment_request_created(p_request_id uuid, p_external_request_id text, p_qr_string text, p_expires_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  update public.payment_requests set status = 'awaiting_payment', external_request_id = p_external_request_id,
    qr_string = p_qr_string, expires_at = p_expires_at, creation_attempted_at = now(), updated_at = now()
  where id = p_request_id and status = 'pending_creation';
$$;
create function public.set_payment_request_failed(p_request_id uuid, p_reason text)
returns void language sql security definer set search_path = '' as $$
  update public.payment_requests set status = 'failed', failure_reason = p_reason, creation_attempted_at = now(), updated_at = now()
  where id = p_request_id and status = 'pending_creation';
$$;

create function public.record_payment_transaction(p_provider text, p_environment text, p_external_request_id text,
  p_external_transaction_id text, p_bank_account_external_id text, p_received_cents bigint, p_received_at timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare r public.payment_requests; acct public.payment_accounts; v_tx uuid; v_sum bigint; v_count int; v_result text;
begin
  select * into r from public.payment_requests
   where provider = p_provider and environment = p_environment::public.payment_env and external_request_id = p_external_request_id
   for update;
  insert into public.payment_transactions (request_id, provider, environment, external_request_id, external_transaction_id,
    bank_account_external_id, received_cents, received_at, reconciliation_status)
  values (r.id, p_provider, p_environment::public.payment_env, p_external_request_id, p_external_transaction_id,
    p_bank_account_external_id, p_received_cents, p_received_at, 'pending')
  on conflict (provider, environment, external_transaction_id) do nothing
  returning id into v_tx;
  if v_tx is null then return 'duplicate'; end if;
  if r.id is null then
    update public.payment_transactions set reconciliation_status = 'orphan' where id = v_tx;
    return 'orphan';
  end if;
  select * into acct from public.payment_accounts where id = r.payment_account_id;
  select coalesce(sum(received_cents), 0), count(*) into v_sum, v_count from public.payment_transactions where request_id = r.id;
  if r.status = 'awaiting_payment' and v_count = 1 and v_sum = r.amount_cents
     and (p_bank_account_external_id is null or p_bank_account_external_id = acct.external_account_id)
     and (r.expires_at is null or p_received_at <= r.expires_at) then
    v_result := 'paid';
  else
    v_result := 'reconciliation_required';
  end if;
  update public.payment_transactions set reconciliation_status = v_result where id = v_tx;
  update public.payment_requests set status = v_result::public.payment_status, updated_at = now()
   where id = r.id and status <> 'reconciliation_required';
  if v_result = 'paid' and (select count(*) from public.payment_requests where order_id = r.order_id and status = 'paid') = 2 then
    update public.orders set status = 'ready_for_pickup', updated_at = now() where id = r.order_id and status = 'awaiting_payment';
  end if;
  insert into public.audit_events (actor_id, entity_type, entity_id, action, sanitized_details)
  values (null, 'payment_request', r.id, 'transaction_' || v_result, jsonb_build_object('received_cents', p_received_cents));
  return v_result;
end $$;

-- ---------- permisos de ejecución ----------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.has_role(public.app_role), public.is_order_participant(uuid) to authenticated;
grant execute on function public.complete_onboarding(text,text,text,public.app_role[],text,text,text),
  public.create_order(uuid,integer,text,text), public.accept_order(uuid), public.cancel_order(uuid),
  public.list_open_deliveries(), public.submit_offer(uuid,bigint), public.accept_offer(uuid),
  public.get_order_address(uuid), public.mark_picked_up(uuid), public.request_delivery_confirmation(uuid),
  public.confirm_delivery(uuid), public.create_review(uuid,uuid,integer,text), public.publish_import(uuid,jsonb)
  to authenticated;
grant execute on function public.set_payment_request_created(uuid,text,text,timestamptz),
  public.set_payment_request_failed(uuid,text),
  public.record_payment_transaction(text,text,text,text,text,bigint,timestamptz) to service_role;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
