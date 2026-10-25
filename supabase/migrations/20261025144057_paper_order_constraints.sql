-- CHECK expressions permit SQL NULL unless it is rejected explicitly. The
-- submission RPC already validates these fields; enforce the same durable shape.
alter table public.paper_orders
  add constraint paper_limit_price_required check (order_type <> 'limit' or limit_price_paise is not null),
  add constraint paper_fill_price_required check (status <> 'filled' or price_paise is not null);
