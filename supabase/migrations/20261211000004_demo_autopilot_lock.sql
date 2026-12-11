-- Autopilot: serializa pasos concurrentes (varias pestañas) y hace idempotente el pago bot.
do $$
declare src text;
begin
  select pg_get_functiondef('public.demo_autopilot_step(uuid)'::regprocedure) into src;
  src := replace(src, 'select * into o from public.orders where id = p_order_id;',
                      'select * into o from public.orders where id = p_order_id for update;');
  src := replace(src, '''mock-bot-'' || gen_random_uuid()', '''mock-bot-'' || r.id');
  execute src;
end $$;
