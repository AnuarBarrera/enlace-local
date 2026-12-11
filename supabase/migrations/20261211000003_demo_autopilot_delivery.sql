-- Autopilot desde la bolsa del transportista (aún no ve el pedido por RLS hasta ser asignado).
create function public.demo_autopilot_delivery(p_delivery_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_order uuid;
begin
  if not public.has_role('carrier') then raise exception 'Solo transportistas'; end if;
  select order_id into v_order from public.deliveries where id = p_delivery_id;
  if v_order is null then return null; end if;
  return public.demo_autopilot_step(v_order);
end $$;
revoke execute on function public.demo_autopilot_delivery(uuid) from public, anon;
grant execute on function public.demo_autopilot_delivery(uuid) to authenticated;
