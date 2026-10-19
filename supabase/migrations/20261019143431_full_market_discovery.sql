begin;
create table public.market_instruments (
 instrument_key text primary key, symbol text not null, name text not null, short_name text, exchange text not null check(exchange in ('NSE','BSE')), isin text,
 kind text not null check(kind in ('equity','etf','index')), classification text not null, lot_size integer not null check(lot_size>=0),
 status text not null check(status in ('active','inactive','suspended')), imported_at timestamptz not null, generation uuid not null,
 search_document tsvector generated always as (to_tsvector('simple',symbol||' '||name||' '||coalesce(short_name,'')||' '||coalesce(isin,''))) stored
);
create index instruments_search on public.market_instruments using gin(search_document);
create index instruments_symbol on public.market_instruments(lower(symbol) text_pattern_ops);
create index instruments_listing on public.market_instruments(status,exchange,kind,instrument_key);
create index instruments_isin on public.market_instruments(isin);
create table public.company_fundamentals (
 isin text primary key, description text, sector text, pe numeric, pb numeric, roe numeric, roce numeric,
 ratios_at timestamptz, profile_at timestamptz, ratios_status text not null default 'pending', profile_status text not null default 'pending',
 ratios_retry_at timestamptz, profile_retry_at timestamptz
);
create index fundamentals_refresh on public.company_fundamentals(ratios_at nulls first,profile_at nulls first);
create index fundamentals_sector on public.company_fundamentals(sector);
create index fundamentals_pe on public.company_fundamentals(pe) where pe is not null;
create index fundamentals_roe on public.company_fundamentals(roe) where roe is not null;
create table public.ingestion_runs (id uuid primary key, job text not null, status text not null default 'running', started_at timestamptz not null default now(), completed_at timestamptz, cursor text, expected integer not null default 0, processed integer not null default 0, failed integer not null default 0, error_code text);
create index ingestion_recent on public.ingestion_runs(job,started_at desc);
create table public.ingestion_leases (job text primary key, owner uuid not null, expires_at timestamptz not null);
create table public.catalogue_staging (run_id uuid references public.ingestion_runs on delete cascade, instrument_key text, payload jsonb not null, primary key(run_id,instrument_key));
create table public.market_quotes (instrument_key text primary key references public.market_instruments, payload jsonb not null, received_at timestamptz not null, lease_owner uuid, lease_until timestamptz);
create table public.market_snapshots (id uuid primary key references public.ingestion_runs, started_at timestamptz not null default now(), completed_at timestamptz, expected integer not null, priced integer not null default 0, published boolean not null default false);
create index snapshots_published on public.market_snapshots(completed_at desc) where published;
create table public.snapshot_quotes (snapshot_id uuid references public.market_snapshots on delete cascade, instrument_key text references public.market_instruments, price numeric, change_pct numeric, volume numeric, observed_at timestamptz, fetched boolean not null default false, primary key(snapshot_id,instrument_key));
create index snapshot_price on public.snapshot_quotes(snapshot_id,price);
create index snapshot_change on public.snapshot_quotes(snapshot_id,change_pct desc);
create index snapshot_volume on public.snapshot_quotes(snapshot_id,volume desc);

-- New market tables are backend-only. No anonymous financial writes or client RPC grants.
do $$ declare t text; begin foreach t in array array['market_instruments','company_fundamentals','ingestion_runs','ingestion_leases','catalogue_staging','market_quotes','market_snapshots','snapshot_quotes'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon,authenticated',t);
 execute format('grant all on public.%I to service_role',t);
end loop; end $$;

create function public.instrument_json(i public.market_instruments) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('key',i.instrument_key,'symbol',i.symbol,'name',i.name,'shortName',i.short_name,'exchange',i.exchange,'isin',i.isin,'kind',i.kind,'classification',i.classification,'lotSize',i.lot_size,'status',i.status,'importedAt',i.imported_at,'sector',(select sector from public.company_fundamentals where isin=i.isin))
$$;
create function public.market_coverage() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('catalogueAt',(select max(completed_at) from public.ingestion_runs where job='catalogue' and status='complete'),
 'activeListings',(select count(*) from public.market_instruments where status='active'),
 'snapshotAt',s.completed_at,'snapshotStartedAt',s.started_at,'snapshotId',s.id,'priced',coalesce(s.priced,0),'snapshotListings',coalesce(s.expected,0),
 'fundamentalsCompanies',(select count(*) from public.company_fundamentals),
 'fundamentalsReady',(select count(*) from public.company_fundamentals where ratios_status='ready'),
 'sectors',coalesce((select jsonb_agg(x.sector order by x.sector) from (select distinct sector from public.company_fundamentals where sector is not null) x),'[]'::jsonb))
 from (select 1) one left join lateral (select * from public.market_snapshots where published order by completed_at desc limit 1) s on true
$$;
create function public.publish_catalogue(p_run uuid) returns integer language plpgsql set search_path='' as $$
 declare n integer; old_count integer;
 begin
 perform pg_advisory_xact_lock(hashtextextended('catalogue-publish',0));
 if not exists(select 1 from public.ingestion_runs where id=p_run and job='catalogue' and status='running') then raise exception 'invalid import'; end if;
 if (select count(distinct payload->>'exchange') from public.catalogue_staging where run_id=p_run and payload->>'status'='active')<>2 then raise exception 'incomplete exchange import'; end if;
 select count(*) into n from public.catalogue_staging where run_id=p_run;
 select count(*) into old_count from public.market_instruments where status='active';
 if n < old_count*0.6 then raise exception 'unexpected catalogue shrink'; end if;
 update public.market_instruments set status='inactive' where status<>'inactive';
 insert into public.market_instruments(instrument_key,symbol,name,short_name,exchange,isin,kind,classification,lot_size,status,imported_at,generation)
 select instrument_key,payload->>'symbol',payload->>'name',payload->>'shortName',payload->>'exchange',payload->>'isin',payload->>'kind',payload->>'classification',(payload->>'lotSize')::integer,payload->>'status',(payload->>'importedAt')::timestamptz,p_run from public.catalogue_staging where run_id=p_run
 on conflict(instrument_key) do update set symbol=excluded.symbol,name=excluded.name,short_name=excluded.short_name,exchange=excluded.exchange,isin=excluded.isin,kind=excluded.kind,classification=excluded.classification,lot_size=excluded.lot_size,status=excluded.status,imported_at=excluded.imported_at,generation=excluded.generation;
 insert into public.company_fundamentals(isin) select distinct isin from public.market_instruments where status='active' and kind='equity' and isin is not null on conflict do nothing;
 update public.ingestion_runs set status='complete',completed_at=now(),processed=n where id=p_run;
 delete from public.catalogue_staging where run_id=p_run;
 return n;
 end $$;
create function public.search_market(p_query text default '',p_exchange text default '',p_kind text default '',p_page integer default 1,p_size integer default 20) returns jsonb language sql stable set search_path='' as $$
 with matches as materialized (
 select i.*,case when lower(symbol)=lower(p_query) then 0 when lower(symbol) like lower(p_query)||'%' then 1 else 2 end rank
 from public.market_instruments i where status='active' and (p_exchange='' or exchange=p_exchange) and (p_kind='' or kind=p_kind)
 and (p_query='' or search_document @@ plainto_tsquery('simple',p_query) or lower(symbol||' '||name||' '||coalesce(short_name,'')||' '||coalesce(isin,'')) like '%'||lower(p_query)||'%')
 ), page as (select * from matches order by rank,lower(symbol),exchange,instrument_key limit least(greatest(p_size,1),50) offset (greatest(p_page,1)-1)*least(greatest(p_size,1),50))
 select jsonb_build_object('data',coalesce((select jsonb_agg(public.instrument_json(i) order by p.rank,lower(p.symbol),p.exchange) from page p join public.market_instruments i using(instrument_key)),'[]'::jsonb),'total',(select count(*) from matches),'page',p_page,'pageSize',p_size,'coverage',public.market_coverage())
$$;
create function public.screen_market(p_filters jsonb default '{}',p_page integer default 1,p_size integer default 20) returns jsonb language sql stable set search_path='' as $$
 with latest as (select id from public.market_snapshots where published order by completed_at desc limit 1), filtered as materialized (
 select i.instrument_key,i.symbol,i.exchange,q.price,q.change_pct,q.volume,q.observed_at,c.pe,c.pb,c.roe,c.roce,c.ratios_at
 from public.market_instruments i left join public.snapshot_quotes q on q.instrument_key=i.instrument_key and q.snapshot_id=(select id from latest)
 left join public.company_fundamentals c on c.isin=i.isin
 where i.status='active' and i.kind<>'index'
 and (coalesce(p_filters->>'q','')='' or lower(i.symbol||' '||i.name||' '||coalesce(i.isin,'')) like '%'||lower(p_filters->>'q')||'%')
 and (coalesce(p_filters->>'exchange','')='' or i.exchange=p_filters->>'exchange')
 and (coalesce(p_filters->>'kind','')='' or i.kind=p_filters->>'kind')
 and (coalesce(p_filters->>'sector','')='' or c.sector=p_filters->>'sector')
 and (not p_filters?'priceMin' or q.price >= (p_filters->>'priceMin')::numeric) and (not p_filters?'priceMax' or q.price <= (p_filters->>'priceMax')::numeric)
 and (not p_filters?'changeMin' or q.change_pct >= (p_filters->>'changeMin')::numeric) and (not p_filters?'changeMax' or q.change_pct <= (p_filters->>'changeMax')::numeric)
 and (not p_filters?'volumeMin' or q.volume >= (p_filters->>'volumeMin')::numeric)
 and (not p_filters?'peMin' or c.pe >= (p_filters->>'peMin')::numeric) and (not p_filters?'peMax' or c.pe <= (p_filters->>'peMax')::numeric)
 and (not p_filters?'pbMin' or c.pb >= (p_filters->>'pbMin')::numeric) and (not p_filters?'pbMax' or c.pb <= (p_filters->>'pbMax')::numeric)
 and (not p_filters?'roeMin' or c.roe >= (p_filters->>'roeMin')::numeric) and (not p_filters?'roceMin' or c.roce >= (p_filters->>'roceMin')::numeric)
 ), page as (select * from filtered order by
 case when p_filters->>'sort'='gainers' then change_pct end desc nulls last,
 case when p_filters->>'sort'='losers' then change_pct end asc nulls last,
 case when p_filters->>'sort'='volume' then volume end desc nulls last,
 case when p_filters->>'sort'='price' then price end asc nulls last,
 case when p_filters->>'sort'='pe' then pe end asc nulls last,
 case when p_filters->>'sort'='roe' then roe end desc nulls last,
 lower(symbol),exchange,instrument_key limit least(greatest(p_size,1),50) offset (greatest(p_page,1)-1)*least(greatest(p_size,1),50))
 select jsonb_build_object('data',coalesce((select jsonb_agg(public.instrument_json(i)||jsonb_build_object('price',p.price,'changePct',p.change_pct,'volume',p.volume,'asOf',p.observed_at,'pe',p.pe,'pb',p.pb,'roe',p.roe,'roce',p.roce,'ratiosAt',p.ratios_at)) from page p join public.market_instruments i using(instrument_key)),'[]'::jsonb),'total',(select count(*) from filtered),'page',p_page,'pageSize',p_size,'coverage',public.market_coverage())
$$;
create function public.acquire_ingestion(p_job text,p_owner uuid,p_seconds integer default 600) returns boolean language plpgsql set search_path='' as $$
 begin
 insert into public.ingestion_leases(job,owner,expires_at) values(p_job,p_owner,now()+make_interval(secs=>p_seconds)) on conflict(job) do update set owner=excluded.owner,expires_at=excluded.expires_at where public.ingestion_leases.expires_at<now();
 return found;
 end $$;
create function public.claim_quotes(p_keys text[],p_owner uuid) returns text[] language plpgsql set search_path='' as $$
 declare result text[];
 begin
 if cardinality(p_keys)>100 then raise exception 'quote batch too large'; end if;
 insert into public.market_quotes(instrument_key,payload,received_at) select instrument_key,'{}',to_timestamp(0) from public.market_instruments where instrument_key=any(p_keys) on conflict do nothing;
 with claimed as (update public.market_quotes set lease_owner=p_owner,lease_until=now()+interval '15 seconds' where instrument_key=any(p_keys) and received_at<now()-interval '10 seconds' and (lease_until is null or lease_until<now()) returning instrument_key) select coalesce(array_agg(instrument_key),'{}') into result from claimed;
 return result;
 end $$;
create function public.finish_quotes(p_owner uuid,p_quotes jsonb) returns void language sql set search_path='' as $$
 update public.market_quotes q set payload=v.value,received_at=(v.value->>'receivedAt')::timestamptz,lease_owner=null,lease_until=null from jsonb_each(p_quotes) v where q.instrument_key=v.key and q.lease_owner=p_owner
$$;
create function public.acquire_provider_budget(p_endpoint text,p_background boolean default false) returns boolean language plpgsql set search_path='' as $$
 declare used integer; bg integer;
 begin
 perform pg_advisory_xact_lock(hashtextextended('provider:'||p_endpoint,0));
 select requests into used from public.request_budgets where bucket='api:'||p_endpoint and window_start=date_trunc('minute',now());
 select requests into bg from public.request_budgets where bucket='background:'||p_endpoint and window_start=date_trunc('minute',now());
 if coalesce(used,0)>=50 or (p_background and coalesce(bg,0)>=40) then return false; end if;
 perform public.consume_request_budget('api:'||p_endpoint,50);
 if p_background then perform public.consume_request_budget('background:'||p_endpoint,40); end if;
 return true;
 end $$;
create or replace function public.claim_market_cache(p_key text,p_ttl_seconds integer) returns jsonb language plpgsql security definer set search_path='' as $$
 declare row public.market_cache;
 begin
 insert into public.market_cache(cache_key) values(p_key) on conflict do nothing;
 select * into row from public.market_cache where cache_key=p_key for update;
 if row.updated_at>now()-make_interval(secs=>p_ttl_seconds) or row.leased_until>now() then return jsonb_build_object('claimed',false,'payload',row.payload); end if;
 update public.market_cache set leased_until=now()+interval '15 seconds' where cache_key=p_key;
 return jsonb_build_object('claimed',true,'payload',row.payload);
 end $$;
create function public.begin_snapshot(p_id uuid) returns integer language plpgsql set search_path='' as $$
 declare n integer;
 begin
 select count(*) into n from public.market_instruments where status='active';
 if n=0 then raise exception 'catalogue is empty'; end if;
 insert into public.market_snapshots(id,expected) values(p_id,n);
 insert into public.snapshot_quotes(snapshot_id,instrument_key) select p_id,instrument_key from public.market_instruments where status='active';
 update public.ingestion_runs set expected=n where id=p_id;
 return n;
 end $$;
create function public.publish_snapshot(p_id uuid) returns void language plpgsql set search_path='' as $$
 declare expected_count integer; actual integer;
 begin
 perform pg_advisory_xact_lock(hashtextextended('snapshot-publish',0));
 select expected into expected_count from public.market_snapshots where id=p_id;
 select count(*) into actual from public.snapshot_quotes where snapshot_id=p_id and fetched;
 if actual<>expected_count then raise exception 'incomplete snapshot'; end if;
 update public.market_snapshots set published=true,completed_at=now(),priced=(select count(*) from public.snapshot_quotes where snapshot_id=p_id and price is not null) where id=p_id;
 update public.ingestion_runs set status='complete',completed_at=now(),processed=actual where id=p_id;
 -- Bound storage, while retaining the last published generation during refresh.
 delete from public.market_snapshots where published and id not in(select id from public.market_snapshots where published order by completed_at desc limit 3);
 end $$;
alter function public.execute_paper_trade(uuid,uuid,text,text,integer,numeric,timestamptz) rename to execute_paper_trade_v1;
create function public.execute_paper_trade(p_user uuid,p_id uuid,p_key text,p_side text,p_quantity integer,p_price numeric,p_quote_at timestamptz) returns void language plpgsql set search_path='' as $$
 declare i public.market_instruments;
 begin
 -- Replay an already executed order before examining changed listing eligibility.
 if exists(select 1 from public.paper_trades where id=p_id and user_id=p_user and instrument_key=p_key and side=p_side and quantity=p_quantity) then return; end if;
 select * into i from public.market_instruments where instrument_key=p_key;
 if i.instrument_key is null or i.kind='index' or i.lot_size<>1 or i.status='suspended' or (p_side='buy' and i.status<>'active') then raise exception 'listing is research-only'; end if;
 perform public.execute_paper_trade_v1(p_user,p_id,p_key,p_side,p_quantity,p_price,p_quote_at);
 end $$;
-- Revoke default PUBLIC execution, including the retained v1 function.
do $$ declare f record; begin for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('instrument_json','market_coverage','publish_catalogue','search_market','screen_market','acquire_ingestion','claim_quotes','finish_quotes','acquire_provider_budget','publish_snapshot','begin_snapshot','execute_paper_trade','execute_paper_trade_v1') loop
 execute format('revoke execute on function %s from public,anon,authenticated',f.signature);
 execute format('grant execute on function %s to service_role',f.signature);
 end loop; end $$;
commit;
