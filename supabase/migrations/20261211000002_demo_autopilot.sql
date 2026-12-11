-- Demo: autopilot de papeles bot, entorno de pago por pedido (live solo para productos marcados) y método QR/push.

alter table public.products add column live_payments boolean not null default false;
alter table public.payment_requests add column method text not null default 'qr' check (method in ('qr','push'));
update public.products set live_payments = true where title = 'Caja muestra (demo en vivo, 1 centavo)';

-- Entorno por pedido: live solo si el pedido incluye un producto marcado live_payments.
create or replace function public.accept_offer(p_offer_id uuid) returns void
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
  v_env := case when exists (select 1 from public.order_items i join public.products p on p.id = i.product_id
                             where i.order_id = o.id and p.live_payments) then 'live' else 'mock' end;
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
  perform public.audit('delivery_offer', f.id, 'accepted', jsonb_build_object('environment', v_env));
end $$;

create function public.set_payment_request_created_m(p_request_id uuid, p_external_request_id text, p_qr_string text,
  p_expires_at timestamptz, p_method text)
returns void language sql security definer set search_path = '' as $$
  update public.payment_requests set status = 'awaiting_payment', external_request_id = p_external_request_id,
    qr_string = p_qr_string, expires_at = p_expires_at, method = p_method, creation_attempted_at = now(), updated_at = now()
  where id = p_request_id and status = 'pending_creation';
$$;

-- ---------- demo ----------
create function public.demo_user(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.users where email = p_email;
$$;

-- Ejecuta una acción como otro usuario demo (solo dentro de funciones demo).
create function public.demo_as(p_uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
end $$;

create function public.demo_start() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_caller uuid := auth.uid(); v_sup uuid := public.demo_user('proveedor@demo.local');
        v_buy uuid := public.demo_user('comprador@demo.local'); v_car uuid := public.demo_user('transportista@demo.local');
        v_prod uuid; v_order uuid;
begin
  if v_caller is null or v_caller not in (v_sup, v_car) then raise exception 'El comprador inicia comprando en el catálogo'; end if;
  select id into v_prod from public.products where supplier_id = v_sup and title = 'Caja de cartón 40x30x30';
  update public.products set stock_qty = greatest(stock_qty, 100) where id = v_prod;
  perform public.demo_as(v_buy);
  v_order := public.create_order(v_prod, 10, 'León Centro', 'Calle Madero 123, Centro, León');
  if v_caller = v_car then
    perform public.demo_as(v_sup);
    perform public.accept_order(v_order);
  end if;
  perform public.demo_as(v_caller);
  return v_order;
end $$;

create function public.demo_autopilot_step(p_order_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_caller uuid := auth.uid(); v_sup uuid := public.demo_user('proveedor@demo.local');
        v_buy uuid := public.demo_user('comprador@demo.local'); v_car uuid := public.demo_user('transportista@demo.local');
        o public.orders; d public.deliveries; f public.delivery_offers; r public.payment_requests; a public.payment_accounts;
        v_live boolean; v_fee bigint; v_msg text := null;
begin
  if v_caller is null or v_caller not in (v_sup, v_buy, v_car) then raise exception 'Solo para usuarios demo'; end if;
  select * into o from public.orders where id = p_order_id;
  if not found or o.buyer_id <> v_buy or o.supplier_id <> v_sup then return null; end if;
  select * into d from public.deliveries where order_id = o.id;
  v_live := exists (select 1 from public.order_items i join public.products p on p.id = i.product_id where i.order_id = o.id and p.live_payments);

  if o.status = 'requested' and v_caller <> v_sup then
    perform public.demo_as(v_sup); perform public.accept_order(o.id);
    v_msg := 'Laura (proveedora) aceptó el pedido y apartó el stock';
  elsif o.status = 'accepted' and d.status = 'open' then
    select * into f from public.delivery_offers where delivery_id = d.id and status = 'pending' order by created_at limit 1;
    if f.id is null and v_caller <> v_car then
      v_fee := case when v_live then 1 else 5000 end;
      perform public.demo_as(v_car); perform public.submit_offer(d.id, v_fee);
      v_msg := 'Juan (transportista) ofertó el flete por $' || to_char(v_fee / 100.0, 'FM999990.00');
    elsif f.id is not null and v_caller <> v_buy then
      perform public.demo_as(v_buy); perform public.accept_offer(f.id);
      v_msg := 'Marco (comprador) eligió la oferta de flete';
    end if;
  elsif o.status = 'awaiting_payment' and v_caller <> v_buy then
    if exists (select 1 from public.payment_requests where order_id = o.id and status = 'pending_creation') then
      v_msg := 'need_charges';
    else
      select * into r from public.payment_requests
       where order_id = o.id and status = 'awaiting_payment' and environment = 'mock' order by kind limit 1;
      if r.id is not null then
        select * into a from public.payment_accounts where id = r.payment_account_id;
        perform public.record_payment_transaction('mock', 'mock', r.external_request_id, 'mock-bot-' || gen_random_uuid(),
                                                  a.external_account_id, r.amount_cents, now());
        v_msg := case r.kind when 'goods' then 'Marco pagó la mercancía a Laura (simulado)' else 'Marco pagó el flete a Juan (simulado)' end;
      end if;
    end if;
  elsif o.status = 'ready_for_pickup' and v_caller <> v_car then
    perform public.demo_as(v_car); perform public.mark_picked_up(d.id);
    v_msg := 'Juan recogió la mercancía y va en camino';
  elsif o.status = 'in_transit' and v_caller <> v_car then
    perform public.demo_as(v_car); perform public.request_delivery_confirmation(d.id);
    v_msg := 'Juan entregó y pidió confirmación';
  elsif o.status = 'delivery_pending_confirmation' and v_caller <> v_buy then
    perform public.demo_as(v_buy); perform public.confirm_delivery(o.id);
    v_msg := 'Marco confirmó que recibió su pedido';
  end if;

  perform public.demo_as(v_caller);
  return v_msg;
end $$;

revoke execute on function public.demo_user(text), public.demo_as(uuid), public.set_payment_request_created_m(uuid,text,text,timestamptz,text)
  from public, anon, authenticated;
grant execute on function public.set_payment_request_created_m(uuid,text,text,timestamptz,text) to service_role;
revoke execute on function public.demo_start(), public.demo_autopilot_step(uuid) from public, anon;
grant execute on function public.demo_start(), public.demo_autopilot_step(uuid) to authenticated;
