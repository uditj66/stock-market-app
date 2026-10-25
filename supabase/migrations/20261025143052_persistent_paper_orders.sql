begin;

alter table public.paper_accounts add column revision bigint not null default 0;
create function public.bump_paper_revision() returns trigger language plpgsql set search_path='' as $$
begin new.revision := old.revision + 1; return new; end $$;
create trigger paper_revision before update on public.paper_accounts for each row execute function public.bump_paper_revision();

create table public.paper_orders (
  id uuid primary key,
  user_id uuid not null references auth.users on delete cascade,
  instrument_key text not null,
  side text not null check(side in ('buy','sell')),
  order_type text not null check(order_type in ('market','limit')),
  quantity integer not null check(quantity between 1 and 100000),
  limit_price_paise bigint,
  status text not null check(status in ('open','filled','cancelled','rejected')),
  price_paise bigint,
  quote_at timestamptz,
  reason text,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check ((order_type='market' and limit_price_paise is null) or
         (order_type='limit' and limit_price_paise between 1 and 1000000000)),
  check (status<>'filled' or (price_paise>0 and quote_at is not null))
);
create index paper_orders_pending on public.paper_orders(instrument_key,created_at,id) where status='open';
create index paper_orders_owner on public.paper_orders(user_id,created_at desc);
alter table public.paper_orders enable row level security;
create policy own_orders on public.paper_orders for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.paper_orders from anon,authenticated;
grant select on public.paper_orders to authenticated;
grant all on public.paper_orders to service_role;

insert into public.paper_orders(id,user_id,instrument_key,side,order_type,quantity,status,price_paise,quote_at,created_at,updated_at)
select id,user_id,instrument_key,side,'market',quantity,'filled',round(price*100)::bigint,quote_at,created_at,created_at from public.paper_trades;

create function public.paper_order_json(o public.paper_orders) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('id',o.id,'key',o.instrument_key,'side',o.side,'orderType',o.order_type,
 'quantity',o.quantity,'limitPricePaise',o.limit_price_paise,'status',o.status,'pricePaise',o.price_paise,
 'quoteAt',o.quote_at,'reason',o.reason,'createdAt',o.created_at,'updatedAt',o.updated_at)
$$;

alter function public.read_paper_account(uuid) rename to read_paper_account_legacy;
create function public.read_paper_account(p_user uuid) returns jsonb language plpgsql set search_path='' as $$
declare result jsonb; reserved numeric; rev bigint;
begin
 insert into public.paper_accounts(user_id) values(p_user) on conflict do nothing;
 select revision into rev from public.paper_accounts where user_id=p_user for update;
 result := public.read_paper_account_legacy(p_user);
 select coalesce(sum(quantity::numeric*limit_price_paise),0) into reserved from public.paper_orders where user_id=p_user and status='open' and side='buy';
 return result || jsonb_build_object('revision',rev,'reservedCashPaise',reserved,
 'execution',(select payload from public.market_cache where cache_key='paper-execution:v1'),
 'availableCashPaise',(result->>'cashPaise')::numeric-reserved,
 'holdings',coalesce((select jsonb_agg(jsonb_build_object('key',h.instrument_key,'quantity',h.quantity,'costPaise',round(h.cost*100),
 'reservedQuantity',coalesce((select sum(o.quantity) from public.paper_orders o where o.user_id=p_user and o.instrument_key=h.instrument_key and o.side='sell' and o.status='open'),0))) from public.paper_holdings h where h.user_id=p_user),'[]'::jsonb),
 'orders',coalesce((select jsonb_agg(public.paper_order_json(o) order by o.created_at desc,o.id) from public.paper_orders o where o.user_id=p_user),'[]'::jsonb));
end $$;

create function public.paper_order_result(p_user uuid,p_id uuid) returns jsonb language sql set search_path='' as $$
 select jsonb_build_object('ok',true,'data',public.read_paper_account(p_user),'order',
 (select public.paper_order_json(o) from public.paper_orders o where o.id=p_id and o.user_id=p_user))
$$;

create or replace function public.set_watchlist(p_user uuid,p_key text,p_saved boolean) returns void language plpgsql set search_path='' as $$
begin
 if p_key is null or length(p_key)>100 then raise exception 'invalid instrument'; end if;
 insert into public.paper_accounts(user_id) values(p_user) on conflict do nothing;
 perform 1 from public.paper_accounts where user_id=p_user for update;
 if p_saved then insert into public.watchlists(user_id,instrument_key) values(p_user,p_key) on conflict do nothing;
 else delete from public.watchlists where user_id=p_user and instrument_key=p_key; end if;
 update public.paper_accounts set revision=revision where user_id=p_user;
end $$;

create function public.update_paper_watchlist(p_user uuid,p_key text,p_saved boolean) returns jsonb language plpgsql set search_path='' as $$
begin
 perform public.set_watchlist(p_user,p_key,p_saved);
 return public.read_paper_account(p_user);
end $$;

create function public.valid_paper_observation(p_price bigint,p_quote_at timestamptz,p_received_at timestamptz,p_session_at timestamptz) returns boolean language sql stable set search_path='' as $$
 select coalesce(p_price between 1 and 1000000000
 and p_quote_at between now()-interval '60 seconds' and now()+interval '10 seconds'
 and p_received_at between now()-interval '15 seconds' and now()+interval '10 seconds'
 and p_session_at between now()-interval '30 seconds' and now()+interval '10 seconds',false)
$$;

create function public.submit_paper_order(p_user uuid,p_id uuid,p_key text,p_side text,p_quantity integer,p_order_type text,p_limit_price_paise bigint,
 p_price_paise bigint,p_quote_at timestamptz,p_received_at timestamptz,p_session_at timestamptz) returns jsonb language plpgsql set search_path='' as $$
declare o public.paper_orders; a public.paper_accounts; i public.market_instruments; reserved numeric; owned integer; reserved_shares bigint; amount numeric; execute_now boolean;
begin
 insert into public.paper_accounts(user_id) values(p_user) on conflict do nothing;
 select * into a from public.paper_accounts where user_id=p_user for update;
 select * into o from public.paper_orders where id=p_id;
 if found then
  if o.user_id<>p_user or o.instrument_key<>p_key or o.side<>p_side or o.quantity<>p_quantity or o.order_type<>p_order_type or o.limit_price_paise is distinct from p_limit_price_paise then raise exception 'idempotency conflict'; end if;
  return public.paper_order_result(p_user,p_id);
 end if;
 if p_side is null or p_side not in ('buy','sell') or p_quantity is null or p_quantity not between 1 and 100000 or p_order_type is null or p_order_type not in ('market','limit') or
 (p_order_type='limit' and (p_limit_price_paise is null or p_limit_price_paise not between 1 and 1000000000)) or (p_order_type='market' and p_limit_price_paise is not null) then raise exception 'invalid order'; end if;
 select * into i from public.market_instruments where instrument_key=p_key;
 if i.instrument_key is null or i.kind='index' or i.lot_size<>1 or i.status='suspended' or (p_side='buy' and i.status<>'active') then raise exception 'listing is research-only'; end if;
 if not public.valid_paper_observation(p_price_paise,p_quote_at,p_received_at,p_session_at) then raise exception 'stale quote or session'; end if;
 select coalesce(sum(quantity::numeric*limit_price_paise),0) into reserved from public.paper_orders where user_id=p_user and side='buy' and status='open';
 select quantity into owned from public.paper_holdings where user_id=p_user and instrument_key=p_key;
 select coalesce(sum(quantity),0) into reserved_shares from public.paper_orders where user_id=p_user and instrument_key=p_key and side='sell' and status='open';
 amount := p_quantity::numeric * case when p_order_type='limit' then p_limit_price_paise else p_price_paise end;
 if p_side='buy' and a.cash*100-reserved<amount then raise exception 'insufficient cash'; end if;
 if p_side='sell' and coalesce(owned,0)-reserved_shares<p_quantity then raise exception 'insufficient shares'; end if;
 execute_now := p_order_type='market' or (p_side='buy' and p_price_paise<=p_limit_price_paise) or (p_side='sell' and p_price_paise>=p_limit_price_paise);
 insert into public.paper_orders(id,user_id,instrument_key,side,order_type,quantity,limit_price_paise,status,price_paise,quote_at)
 values(p_id,p_user,p_key,p_side,p_order_type,p_quantity,p_limit_price_paise,case when execute_now then 'filled' else 'open' end,case when execute_now then p_price_paise end,case when execute_now then p_quote_at end);
 if execute_now then
  perform public.execute_paper_trade_v1(p_user,p_id,p_key,p_side,p_quantity,p_price_paise::numeric/100,p_quote_at);
 else update public.paper_accounts set revision=revision where user_id=p_user;
 end if;
 return public.paper_order_result(p_user,p_id);
end $$;

create function public.cancel_paper_order(p_user uuid,p_id uuid) returns jsonb language plpgsql set search_path='' as $$
declare o public.paper_orders;
begin
 perform 1 from public.paper_accounts where user_id=p_user for update;
 select * into o from public.paper_orders where id=p_id and user_id=p_user for update;
 if not found then raise exception 'order not found'; end if;
 if o.status='open' then
  update public.paper_orders set status='cancelled',updated_at=clock_timestamp() where id=p_id;
  update public.paper_accounts set revision=revision where user_id=p_user;
 end if;
 return public.paper_order_result(p_user,p_id);
end $$;

create function public.match_paper_order(p_id uuid,p_price_paise bigint,p_quote_at timestamptz,p_received_at timestamptz,p_session_at timestamptz) returns text language plpgsql set search_path='' as $$
declare o public.paper_orders; owner_id uuid; i public.market_instruments;
begin
 select user_id into owner_id from public.paper_orders where id=p_id;
 if not found then return 'missing'; end if;
 perform 1 from public.paper_accounts where user_id=owner_id for update;
 select * into o from public.paper_orders where id=p_id for update;
 if o.status<>'open' then return o.status; end if;
 select * into i from public.market_instruments where instrument_key=o.instrument_key;
 if i.instrument_key is null or i.kind='index' or i.lot_size<>1 or i.status='suspended' or (o.side='buy' and i.status<>'active') then
  update public.paper_orders set status='rejected',reason='Listing is no longer eligible.',updated_at=clock_timestamp() where id=p_id;
  update public.paper_accounts set revision=revision where user_id=owner_id;
  return 'rejected';
 end if;
 if not public.valid_paper_observation(p_price_paise,p_quote_at,p_received_at,p_session_at) or p_quote_at<o.created_at then return 'open'; end if;
 if (o.side='buy' and p_price_paise>o.limit_price_paise) or (o.side='sell' and p_price_paise<o.limit_price_paise) then return 'open'; end if;
 perform public.execute_paper_trade_v1(o.user_id,o.id,o.instrument_key,o.side,o.quantity,p_price_paise::numeric/100,p_quote_at);
 update public.paper_orders set status='filled',price_paise=p_price_paise,quote_at=p_quote_at,updated_at=clock_timestamp() where id=p_id;
 return 'filled';
end $$;

-- Trusted feed observations are shared with foreground order requests. Older
-- REST responses cannot replace a newer tick while an old cache lease finishes.
create function public.publish_live_quotes(p_quotes jsonb) returns void language sql set search_path='' as $$
 insert into public.market_quotes(instrument_key,payload,received_at)
 select v.key,v.value,(v.value->>'receivedAt')::timestamptz from jsonb_each(p_quotes) v
 join public.market_instruments i on i.instrument_key=v.key
 where (v.value->>'verifiedTime')::boolean and v.value->>'source'='upstox'
 on conflict(instrument_key) do update set payload=excluded.payload,received_at=excluded.received_at
 where coalesce((public.market_quotes.payload->>'asOf')::timestamptz,to_timestamp(0)) <= (excluded.payload->>'asOf')::timestamptz
 and public.market_quotes.received_at<=excluded.received_at
$$;
create or replace function public.finish_quotes(p_owner uuid,p_quotes jsonb) returns void language sql set search_path='' as $$
 update public.market_quotes q set payload=v.value,received_at=(v.value->>'receivedAt')::timestamptz,lease_owner=null,lease_until=null
 from jsonb_each(p_quotes) v where q.instrument_key=v.key and q.lease_owner=p_owner
 and coalesce((q.payload->>'asOf')::timestamptz,to_timestamp(0)) <= (v.value->>'asOf')::timestamptz
 and q.received_at <= (v.value->>'receivedAt')::timestamptz
$$;

-- Preserve the previous server RPC while routing it through reservation checks.
create or replace function public.execute_paper_trade(p_user uuid,p_id uuid,p_key text,p_side text,p_quantity integer,p_price numeric,p_quote_at timestamptz) returns void language plpgsql set search_path='' as $$
begin
 perform public.submit_paper_order(p_user,p_id,p_key,p_side,p_quantity,'market',null,round(p_price*100)::bigint,p_quote_at,now(),now());
end $$;

do $$ declare f record; begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in
 ('bump_paper_revision','paper_order_json','read_paper_account','read_paper_account_legacy','paper_order_result','set_watchlist','update_paper_watchlist','valid_paper_observation','submit_paper_order','cancel_paper_order','match_paper_order','execute_paper_trade','publish_live_quotes','finish_quotes') loop
 execute format('revoke execute on function %s from public,anon,authenticated',f.signature);
 execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end $$;
commit;
