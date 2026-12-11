-- Demo simplificada: un solo cobro por pedido (mercancía + flete) directo al proveedor.
-- El proveedor liquida el flete con el transportista por fuera; la plataforma sigue sin custodiar fondos.
insert into public.app_settings values ('payment_mode', 'single') on conflict (key) do update set value = excluded.value;

do $$
declare src text;
begin
  select pg_get_functiondef('public.accept_offer(uuid)'::regprocedure) into src;
  src := replace(src,
    'if a_car.id is null then raise exception ''El transportista no tiene cuenta de cobro activa''; end if;',
    'if a_car.id is null and v_single is not true then raise exception ''El transportista no tiene cuenta de cobro activa''; end if;');
  src := replace(src,
    'insert into public.payment_requests (order_id, kind, beneficiary_id, payment_account_id, amount_cents, provider, environment)',
    'if v_single then
    insert into public.payment_requests (order_id, kind, beneficiary_id, payment_account_id, amount_cents, provider, environment)
    values (o.id, ''goods'', o.supplier_id, a_sup.id, o.goods_total_cents + f.fee_cents, a_sup.provider, v_env);
  else
  insert into public.payment_requests (order_id, kind, beneficiary_id, payment_account_id, amount_cents, provider, environment)');
  src := replace(src,
    '(o.id, ''freight'', f.carrier_id, a_car.id, f.fee_cents, a_car.provider, v_env);',
    '(o.id, ''freight'', f.carrier_id, a_car.id, f.fee_cents, a_car.provider, v_env);
  end if;');
  src := replace(src, 'a_sup public.payment_accounts; a_car public.payment_accounts;',
    'a_sup public.payment_accounts; a_car public.payment_accounts;
        v_single boolean := coalesce((select value = ''single'' from public.app_settings where key = ''payment_mode''), false);');
  execute src;

  select pg_get_functiondef('public.record_payment_transaction(text,text,text,text,text,bigint,timestamptz)'::regprocedure) into src;
  src := replace(src,
    '(select count(*) from public.payment_requests where order_id = r.order_id and status = ''paid'') = 2',
    'not exists (select 1 from public.payment_requests where order_id = r.order_id and status <> ''paid'')');
  execute src;
end $$;
