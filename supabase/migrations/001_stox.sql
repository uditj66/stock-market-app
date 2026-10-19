-- Apply once in the Supabase SQL editor. Backend RPCs are service-role only.
begin;
create table public.profiles (user_id uuid primary key references auth.users on delete cascade, display_name text not null default '', created_at timestamptz not null default now());
create table public.paper_accounts (user_id uuid primary key references auth.users on delete cascade, cash numeric(20,2) not null default 100000 check(cash >= 0), initial_cash numeric(20,2) not null default 100000 check(initial_cash > 0));
create table public.watchlists (user_id uuid references auth.users on delete cascade, instrument_key text not null, created_at timestamptz not null default now(), primary key(user_id,instrument_key));
create table public.paper_holdings (user_id uuid references auth.users on delete cascade, instrument_key text not null, quantity integer not null check(quantity > 0), cost numeric(20,2) not null check(cost >= 0), primary key(user_id,instrument_key));
create table public.paper_trades (id uuid primary key, user_id uuid not null references auth.users on delete cascade, instrument_key text not null, side text not null check(side in ('buy','sell')), quantity integer not null check(quantity > 0), price numeric(20,2) not null check(price > 0), realised numeric(20,2) not null default 0, quote_at timestamptz not null, created_at timestamptz not null default now());
create index paper_trades_user_time on public.paper_trades(user_id,created_at desc);
create table public.portfolio_snapshots (user_id uuid references auth.users on delete cascade, recorded_at timestamptz not null default now(), value numeric(20,2) not null, primary key(user_id,recorded_at));
create table public.market_cache (cache_key text primary key, payload jsonb, updated_at timestamptz, leased_until timestamptz);
create table public.request_budgets (bucket text primary key, window_start timestamptz not null, requests integer not null);

alter table public.profiles enable row level security;
alter table public.paper_accounts enable row level security;
alter table public.watchlists enable row level security;
alter table public.paper_holdings enable row level security;
alter table public.paper_trades enable row level security;
alter table public.portfolio_snapshots enable row level security;
alter table public.market_cache enable row level security;
alter table public.request_budgets enable row level security;
create policy own_profile on public.profiles for select to authenticated using(user_id = (select auth.uid()));
create policy own_account on public.paper_accounts for select to authenticated using(user_id = (select auth.uid()));
create policy own_watchlist on public.watchlists for select to authenticated using(user_id = (select auth.uid()));
create policy own_holdings on public.paper_holdings for select to authenticated using(user_id = (select auth.uid()));
create policy own_trades on public.paper_trades for select to authenticated using(user_id = (select auth.uid()));
create policy own_snapshots on public.portfolio_snapshots for select to authenticated using(user_id = (select auth.uid()));
revoke all on public.profiles,public.paper_accounts,public.watchlists,public.paper_holdings,public.paper_trades,public.portfolio_snapshots,public.market_cache,public.request_budgets from anon,authenticated;
grant select on public.profiles,public.paper_accounts,public.watchlists,public.paper_holdings,public.paper_trades,public.portfolio_snapshots to authenticated;
grant all on public.profiles,public.paper_accounts,public.watchlists,public.paper_holdings,public.paper_trades,public.portfolio_snapshots,public.market_cache,public.request_budgets to service_role;

create function public.read_paper_account(p_user uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  insert into public.profiles(user_id) values(p_user) on conflict do nothing;
  insert into public.paper_accounts(user_id) values(p_user) on conflict do nothing;
  select jsonb_build_object('cashPaise',round(a.cash*100),'initialPaise',round(a.initial_cash*100),
    'holdings',coalesce((select jsonb_agg(jsonb_build_object('key',h.instrument_key,'quantity',h.quantity,'costPaise',round(h.cost*100))) from public.paper_holdings h where h.user_id=p_user),'[]'::jsonb),
    'trades',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'key',t.instrument_key,'side',t.side,'quantity',t.quantity,'pricePaise',round(t.price*100),'realisedPaise',round(t.realised*100),'createdAt',t.created_at) order by t.created_at desc) from public.paper_trades t where t.user_id=p_user),'[]'::jsonb),
    'snapshots',coalesce((select jsonb_agg(jsonb_build_object('time',s.recorded_at,'value',s.value) order by s.recorded_at) from public.portfolio_snapshots s where s.user_id=p_user),'[]'::jsonb),
    'watchlist',coalesce((select jsonb_agg(w.instrument_key order by w.created_at) from public.watchlists w where w.user_id=p_user),'[]'::jsonb)) into result from public.paper_accounts a where a.user_id=p_user;
  return result;
end $$;

create function public.set_watchlist(p_user uuid,p_key text,p_saved boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if length(p_key)>100 then raise exception 'invalid instrument'; end if;
  if p_saved then insert into public.watchlists(user_id,instrument_key) values(p_user,p_key) on conflict do nothing;
  else delete from public.watchlists where user_id=p_user and instrument_key=p_key; end if;
end $$;

create function public.execute_paper_trade(p_user uuid,p_id uuid,p_key text,p_side text,p_quantity integer,p_price numeric,p_quote_at timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare a public.paper_accounts; h public.paper_holdings; previous public.paper_trades; total numeric(20,2); allocated numeric(20,2); execution_price numeric(20,2);
begin
  if p_side not in ('buy','sell') or p_quantity is null or p_quantity<1 or p_quantity>100000 or p_price is null or p_price<=0 or p_price>10000000 or p_price='NaN'::numeric then raise exception 'invalid order'; end if;
  insert into public.paper_accounts(user_id) values(p_user) on conflict do nothing;
  select * into a from public.paper_accounts where user_id=p_user for update;
  select * into previous from public.paper_trades where id=p_id;
  if found then
    if previous.user_id<>p_user or previous.instrument_key<>p_key or previous.side<>p_side or previous.quantity<>p_quantity then raise exception 'idempotency conflict'; end if;
    return;
  end if;
  if p_quote_at is null or p_quote_at < now()-interval '60 seconds' or p_quote_at > now()+interval '10 seconds' then raise exception 'stale quote'; end if;
  select * into h from public.paper_holdings where user_id=p_user and instrument_key=p_key for update;
  execution_price := round(p_price,2);
  total := execution_price*p_quantity;
  if p_side='buy' then
    if a.cash<total then raise exception 'insufficient cash'; end if;
    update public.paper_accounts set cash=cash-total where user_id=p_user;
    insert into public.paper_holdings(user_id,instrument_key,quantity,cost) values(p_user,p_key,p_quantity,total)
    on conflict(user_id,instrument_key) do update set quantity=public.paper_holdings.quantity+excluded.quantity,cost=public.paper_holdings.cost+excluded.cost;
    allocated:=0;
  else
    if h.quantity is null or h.quantity<p_quantity then raise exception 'insufficient shares'; end if;
    allocated:=round(h.cost*p_quantity/h.quantity,2);
    update public.paper_accounts set cash=cash+total where user_id=p_user;
    if h.quantity=p_quantity then delete from public.paper_holdings where user_id=p_user and instrument_key=p_key;
    else update public.paper_holdings set quantity=quantity-p_quantity,cost=cost-allocated where user_id=p_user and instrument_key=p_key; end if;
  end if;
  insert into public.paper_trades(id,user_id,instrument_key,side,quantity,price,realised,quote_at) values(p_id,p_user,p_key,p_side,p_quantity,execution_price,case when p_side='sell' then total-allocated else 0 end,p_quote_at);
end $$;

create function public.record_valuation(p_user uuid,p_value numeric) returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('valuation:'||p_user::text,0));
  if not exists(select 1 from public.portfolio_snapshots where user_id=p_user and recorded_at>now()-interval '5 minutes') then
    insert into public.portfolio_snapshots(user_id,value) values(p_user,p_value);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('time',recorded_at,'value',value) order by recorded_at),'[]'::jsonb) into result from public.portfolio_snapshots where user_id=p_user;
  return result;
end $$;

create function public.consume_request_budget(p_bucket text,p_limit integer) returns boolean language plpgsql security definer set search_path = '' as $$
declare count_now integer;
begin
  insert into public.request_budgets(bucket,window_start,requests) values(p_bucket,date_trunc('minute',now()),1)
  on conflict(bucket) do update set window_start=excluded.window_start,requests=case when public.request_budgets.window_start=excluded.window_start then public.request_budgets.requests+1 else 1 end returning requests into count_now;
  return count_now<=p_limit;
end $$;

create function public.claim_market_cache(p_key text,p_ttl_seconds integer) returns jsonb language plpgsql security definer set search_path = '' as $$
declare row public.market_cache;
begin
  insert into public.market_cache(cache_key) values(p_key) on conflict do nothing;
  select * into row from public.market_cache where cache_key=p_key for update;
  if row.updated_at>now()-make_interval(secs=>p_ttl_seconds) or row.leased_until>now() then return jsonb_build_object('claimed',false,'payload',row.payload); end if;
  if not public.consume_request_budget('upstox-global',40) then return jsonb_build_object('claimed',false,'payload',row.payload); end if;
  update public.market_cache set leased_until=now()+interval '15 seconds' where cache_key=p_key;
  return jsonb_build_object('claimed',true,'payload',row.payload);
end $$;
create function public.finish_market_cache(p_key text,p_payload jsonb) returns void language sql security definer set search_path = '' as $$ update public.market_cache set payload=p_payload,updated_at=now(),leased_until=null where cache_key=p_key $$;
create function public.release_market_cache(p_key text) returns void language sql security definer set search_path = '' as $$ update public.market_cache set leased_until=null where cache_key=p_key $$;

revoke execute on function public.read_paper_account(uuid),public.set_watchlist(uuid,text,boolean),public.execute_paper_trade(uuid,uuid,text,text,integer,numeric,timestamptz),public.record_valuation(uuid,numeric),public.consume_request_budget(text,integer),public.claim_market_cache(text,integer),public.finish_market_cache(text,jsonb),public.release_market_cache(text) from public,anon,authenticated;
grant execute on function public.read_paper_account(uuid),public.set_watchlist(uuid,text,boolean),public.execute_paper_trade(uuid,uuid,text,text,integer,numeric,timestamptz),public.record_valuation(uuid,numeric),public.consume_request_budget(text,integer),public.claim_market_cache(text,integer),public.finish_market_cache(text,jsonb),public.release_market_cache(text) to service_role;
commit;
