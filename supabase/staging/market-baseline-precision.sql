-- Match the released notification baseline precision without rounding staging records.
lock table public.market_notification_baselines in access exclusive mode;
do $$
begin
  if exists (
    select from public.market_notification_baselines
    where abs(baseline_price) >= 1000000000000 or baseline_price <> round(baseline_price, 6)
  ) then
    raise exception 'Staging baseline contains prices that require rounding or exceed production precision';
  end if;
end $$;
alter table public.market_notification_baselines
  alter column baseline_price type numeric(18,6);
