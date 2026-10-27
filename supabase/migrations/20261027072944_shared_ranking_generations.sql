-- Shared ranking generations. Existing snapshot APIs remain compatible.
alter table public.market_instruments drop constraint market_instruments_kind_check;
alter table public.market_instruments add constraint market_instruments_kind_check check(kind in ('equity','etf','index','reit'));
alter table public.snapshot_quotes add column change_amount numeric;
alter table public.market_snapshots add column collector_owner uuid;
alter table public.market_snapshots add column collection_end timestamptz;
alter table public.market_snapshots add column duration_ms integer;
alter table public.market_snapshots add column provider_bytes bigint;

create table public.ranking_control (
 id boolean primary key default true check(id), enabled boolean not null default false,
 serving_enabled boolean not null default false, last_attempt timestamptz, last_error text,
 retry_after timestamptz, sessions jsonb, session_checked_at timestamptz,
 final_for timestamptz
);
insert into public.ranking_control(id) values(true);
alter table public.ranking_control enable row level security;
revoke all on public.ranking_control from public,anon,authenticated;
grant all on public.ranking_control to service_role;

create function public.ranking_status(p_snapshot uuid default null) returns jsonb language sql stable set search_path='' as $$
 with s as (select * from public.market_snapshots where published and (p_snapshot is null or id=p_snapshot) order by completed_at desc limit 1),
 state as (select case when c.session_checked_at < now()-interval '10 minutes' or c.sessions is null then 'unknown'
 when exists(select 1 from jsonb_array_elements(c.sessions) w where now() between (w->>'start')::timestamptz and (w->>'end')::timestamptz) then 'open' else 'closed' end as session from public.ranking_control c)
 select jsonb_build_object('enabled',c.enabled,'serving',c.serving_enabled,'generationId',s.id,
 'startedAt',s.started_at,'collectedAt',coalesce(s.collection_end,s.completed_at),'publishedAt',s.completed_at,
 'session',state.session,'delayed',state.session='open' and (s.completed_at is null or s.completed_at<now()-interval '60 seconds'),
 'expected',coalesce(s.expected,0),'priced',coalesce(s.priced,0),'lastError',c.last_error,'lastAttempt',c.last_attempt,
 'durationMs',s.duration_ms,'providerBytes',s.provider_bytes,'storageBytes',pg_database_size(current_database()),'refreshSeconds',30)
 from public.ranking_control c cross join state left join s on true
$$;

create function public.ranking_begin(p_id uuid,p_owner uuid) returns jsonb language plpgsql set search_path='' as $$
declare packed jsonb;
begin
 if pg_database_size(current_database())>400*1024*1024 then
 update public.ranking_control set enabled=false,last_error='STORAGE_BUDGET';return null;
 end if;
 if exists(select 1 from public.ranking_control where retry_after>now()) then return null; end if;
 if not public.acquire_ingestion('snapshot',p_owner,28) then return null; end if;
 insert into public.ingestion_runs(id,job) values(p_id,'snapshot');
 perform public.begin_snapshot(p_id);
 update public.market_snapshots set collector_owner=p_owner where id=p_id;
 update public.ranking_control set last_attempt=now();
 -- A compact key manifest avoids repeating metadata in each worker invocation.
 select jsonb_object_agg(prefix,ids) into packed from (
 select split_part(instrument_key,'|',1) prefix,string_agg(split_part(instrument_key,'|',2),E'\n' order by instrument_key) ids
 from public.snapshot_quotes where snapshot_id=p_id group by 1) k;
 return jsonb_build_object('keys',packed,'expected',(select expected from public.market_snapshots where id=p_id));
end $$;

create function public.ranking_stage(p_id uuid,p_owner uuid,p_quotes jsonb) returns void language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from public.market_snapshots s join public.ingestion_leases l on l.job='snapshot' and l.owner=p_owner and l.expires_at>clock_timestamp()
 where s.id=p_id and s.collector_owner=p_owner and not s.published) then raise exception 'ranking lease expired'; end if;
 if jsonb_array_length(p_quotes)>500 then raise exception 'batch too large'; end if;
 update public.snapshot_quotes q set price=r.price,change_amount=r.change,change_pct=r."changePct",volume=r.volume,observed_at=r."asOf",fetched=true
 from jsonb_to_recordset(p_quotes) as r(key text,price numeric,change numeric,"changePct" numeric,volume numeric,"asOf" timestamptz)
 where q.snapshot_id=p_id and q.instrument_key=r.key;
end $$;

create function public.ranking_publish(p_id uuid,p_owner uuid,p_collected_at timestamptz,p_bytes bigint,p_final_for timestamptz default null) returns jsonb language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('snapshot-publish',0));
 if not exists(select 1 from public.market_snapshots s join public.ingestion_leases l on l.job='snapshot' and l.owner=p_owner and l.expires_at>clock_timestamp()
 where s.id=p_id and s.collector_owner=p_owner and not s.published) then raise exception 'ranking lease expired'; end if;
 if exists(select 1 from public.market_snapshots newer join public.market_snapshots ours on ours.id=p_id where newer.published and newer.started_at>ours.started_at) then raise exception 'newer generation exists'; end if;
 perform public.publish_snapshot(p_id);
 update public.market_snapshots set collection_end=p_collected_at,provider_bytes=p_bytes,duration_ms=ceil(extract(epoch from(clock_timestamp()-started_at))*1000) where id=p_id;
 update public.ranking_control set last_error=null,retry_after=null,final_for=coalesce(p_final_for,final_for);
 delete from public.ingestion_leases where job='snapshot' and owner=p_owner;
 return public.ranking_status();
end $$;

create function public.ranking_fail(p_id uuid,p_owner uuid,p_code text,p_retry_after timestamptz default null) returns void language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.market_snapshots where id=p_id and collector_owner=p_owner and not published) then
 update public.ingestion_runs set status='failed',completed_at=now(),failed=1,error_code=left(p_code,60) where id=p_id;
 end if;
 if exists(select 1 from public.ingestion_leases where job='snapshot' and owner=p_owner) then
 update public.ranking_control set last_error=left(p_code,60),retry_after=p_retry_after;
 delete from public.ingestion_leases where job='snapshot' and owner=p_owner;
 end if;
end $$;

create function public.ranking_session(p_windows jsonb) returns void language sql set search_path='' as $$
 update public.ranking_control set sessions=p_windows,session_checked_at=now()
$$;

create function public.ranking_report_failure(p_code text,p_retry_after timestamptz,p_at timestamptz) returns void language sql set search_path='' as $$
 update public.ranking_control set last_error=left(p_code,60),retry_after=p_retry_after,last_attempt=p_at where last_attempt is null or last_attempt<=p_at
$$;

create function public.ranking_worker_config() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 return (select to_jsonb(c)||jsonb_build_object(
 'token',(select decrypted_secret from vault.decrypted_secrets where name='stox_rankings_token'),
 'expiry',(select decrypted_secret from vault.decrypted_secrets where name='stox_rankings_expiry'),
 'secret',(select decrypted_secret from vault.decrypted_secrets where name='stox_rankings_invoke')
 ) from public.ranking_control c);
end $$;

create function public.configure_ranking_collector(p_url text,p_token text,p_expiry text default '') returns void language plpgsql security definer set search_path='' as $$
declare item record; secret_id uuid;
begin
 if p_url !~ '^https://[a-z0-9]+\.supabase\.co$' or length(p_token)<20 then raise exception 'invalid collector configuration';end if;
 for item in select * from (values ('stox_rankings_url',p_url),('stox_rankings_token',p_token),('stox_rankings_expiry',p_expiry)) v(name,value) loop
 select id into secret_id from vault.secrets where name=item.name;
 if secret_id is null then perform vault.create_secret(item.value,item.name);else perform vault.update_secret(secret_id,item.value);end if;
 end loop;
 if not exists(select 1 from vault.secrets where name='stox_rankings_invoke') then perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'stox_rankings_invoke');end if;
end $$;

create function public.ranking_cleanup() returns void language plpgsql set search_path='' as $$
begin
 delete from public.market_snapshots where not published and collector_owner is not null and started_at<now()-interval '10 minutes';
 delete from public.ingestion_runs r where r.job='snapshot' and r.started_at<now()-interval '7 days' and not exists(select 1 from public.market_snapshots s where s.id=r.id);
end $$;

-- New research instruments must be rejected even through direct service RPCs.
create function public.reject_reit_paper_order() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.market_instruments where instrument_key=new.instrument_key and kind='reit') then raise exception 'listing is research-only';end if;
 return new;
end $$;
create trigger reject_reit_order before insert or update on public.paper_orders for each row execute function public.reject_reit_paper_order();
create trigger reject_reit_trade before insert on public.paper_trades for each row execute function public.reject_reit_paper_order();

do $$ declare f record;begin
 for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (p.proname like 'ranking_%' or p.proname in ('configure_ranking_collector','reject_reit_paper_order')) loop
 execute format('revoke all on function %s from public,anon,authenticated',f.sig);
 execute format('grant execute on function %s to service_role',f.sig);
 end loop;
end $$;

create function public.ranking_universe_coverage(p_universe text,p_snapshot uuid) returns jsonb language sql stable set search_path='' as $$
 with official as (select isin from public.market_universe_members where universe=p_universe),
 resolved as (select distinct i.isin from public.market_instruments i where i.status='active' and i.kind in ('equity','reit') and (p_universe='all' or exists(select 1 from official o where o.isin=i.isin))),
 priced as (select distinct i.isin from public.market_instruments i join public.snapshot_quotes q on q.instrument_key=i.instrument_key and q.snapshot_id=p_snapshot and q.price is not null where i.status='active' and exists(select 1 from resolved r where r.isin=i.isin))
 select jsonb_build_object('officialCount',case when p_universe='all' then null else (select count(*) from official) end,'resolvedCount',(select count(*) from resolved),'pricedCount',(select count(*) from priced),'missingISINs',coalesce((select jsonb_agg(isin order by isin) from official o where not exists(select 1 from resolved r where r.isin=o.isin)),'[]'::jsonb))
$$;
create function public.screen_market_generation(p_snapshot uuid,p_filters jsonb default '{}',p_page integer default 1,p_size integer default 20) returns jsonb language plpgsql stable set search_path='' as $$
begin
 if p_snapshot is not null and not exists(select 1 from public.market_snapshots where id=p_snapshot and published) then raise exception 'generation expired' using errcode='P0002';end if;
 return (
 with latest as (select id from public.market_snapshots where published and (p_snapshot is null or id=p_snapshot) order by completed_at desc limit 1), filtered as materialized (
 select i.instrument_key,i.symbol,i.name,i.exchange,q.price,q.change_amount,q.change_pct,q.volume,q.observed_at,c.pe,c.pb,c.roe,c.roce,c.ratios_at
 from public.market_instruments i left join public.snapshot_quotes q on q.instrument_key=i.instrument_key and q.snapshot_id=(select id from latest)
 left join public.company_fundamentals c on c.isin=i.isin
 where i.status='active' and i.kind<>'index'
 and (coalesce(p_filters->>'universe','all')='all' or exists(select 1 from public.market_universe_members u where u.universe=p_filters->>'universe' and u.isin=i.isin))
 and (coalesce(p_filters->>'companies','')<>'true' or (i.kind in ('equity','reit') and
   (case when p_filters->>'universe'='sensex' then i.exchange='BSE' else
    i.exchange='NSE' or not exists(select 1 from public.market_instruments preferred where preferred.isin=i.isin and preferred.exchange='NSE' and preferred.status='active' and preferred.kind in ('equity','reit')) end)))
 and (coalesce(p_filters->>'q','')='' or lower(i.symbol||' '||i.name||' '||coalesce(i.isin,'')) like '%'||lower(p_filters->>'q')||'%')
 and (coalesce(p_filters->>'exchange','')='' or i.exchange=p_filters->>'exchange')
 and (coalesce(p_filters->>'kind','')='' or i.kind=p_filters->>'kind')
 and (coalesce(p_filters->>'sector','')='' or c.sector=p_filters->>'sector')
 and (coalesce(p_filters->>'hasFinancialData','false')<>'true' or c.pe is not null or c.pb is not null or c.roe is not null or c.roce is not null)
 and (not p_filters?'priceMin' or q.price >= (p_filters->>'priceMin')::numeric) and (not p_filters?'priceMax' or q.price <= (p_filters->>'priceMax')::numeric)
 and (not p_filters?'changeMin' or q.change_pct >= (p_filters->>'changeMin')::numeric) and (not p_filters?'changeMax' or q.change_pct <= (p_filters->>'changeMax')::numeric)
 and (not p_filters?'volumeMin' or q.volume >= (p_filters->>'volumeMin')::numeric)
 and (not p_filters?'peMin' or c.pe >= (p_filters->>'peMin')::numeric) and (not p_filters?'peMax' or c.pe <= (p_filters->>'peMax')::numeric)
 and (not p_filters?'pbMin' or c.pb >= (p_filters->>'pbMin')::numeric) and (not p_filters?'pbMax' or c.pb <= (p_filters->>'pbMax')::numeric)
 and (not p_filters?'roeMin' or c.roe >= (p_filters->>'roeMin')::numeric) and (not p_filters?'roceMin' or c.roce >= (p_filters->>'roceMin')::numeric)
 ), options as (select coalesce(nullif(p_filters->>'sort',''),'name') as sort,
 coalesce(nullif(p_filters->>'direction',''),case when p_filters->>'sort' in ('gainers','volume','roe') then 'desc' else 'asc' end) as direction,
 least(greatest(p_size,1),100) as size), ranked as (
 select f.*,row_number() over (order by case when o.sort in ('price') and o.direction='asc' then price end asc nulls last,
 case when o.sort in ('price') and o.direction='desc' then price end desc nulls last,
 case when o.sort in ('change','gainers','losers') and o.direction='asc' then change_pct end asc nulls last,
 case when o.sort in ('change','gainers','losers') and o.direction='desc' then change_pct end desc nulls last,
 case when o.sort in ('volume') and o.direction='asc' then volume end asc nulls last,
 case when o.sort in ('volume') and o.direction='desc' then volume end desc nulls last,
 case when o.sort in ('pe') and o.direction='asc' then pe end asc nulls last,
 case when o.sort in ('pe') and o.direction='desc' then pe end desc nulls last,
 case when o.sort in ('pb') and o.direction='asc' then pb end asc nulls last,
 case when o.sort in ('pb') and o.direction='desc' then pb end desc nulls last,
 case when o.sort in ('roe') and o.direction='asc' then roe end asc nulls last,
 case when o.sort in ('roe') and o.direction='desc' then roe end desc nulls last,
 case when o.sort in ('roce') and o.direction='asc' then roce end asc nulls last,
 case when o.sort in ('roce') and o.direction='desc' then roce end desc nulls last,
 case when o.sort in ('name') and o.direction='asc' then lower(name) end asc nulls last,
 case when o.sort in ('name') and o.direction='desc' then lower(name) end desc nulls last,lower(name),exchange,instrument_key) as position
 from filtered f cross join options o
 ), page as (select * from ranked order by position limit (select size from options) offset (greatest(p_page,1)-1)::bigint*(select size from options))
 select jsonb_build_object('data',coalesce((select jsonb_agg(public.instrument_json(i)||jsonb_build_object('price',p.price,'change',p.change_amount,'changePct',p.change_pct,'volume',p.volume,'asOf',p.observed_at,'pe',p.pe,'pb',p.pb,'roe',p.roe,'roce',p.roce,'ratiosAt',p.ratios_at) order by p.position) from page p join public.market_instruments i using(instrument_key)),'[]'::jsonb),'total',(select count(*) from filtered),'page',p_page,'pageSize',(select size from options),'coverage',public.market_coverage()||(select jsonb_build_object('snapshotId',s.id,'snapshotAt',s.completed_at,'snapshotStartedAt',s.started_at,'priced',s.priced,'snapshotListings',s.expected) from public.market_snapshots s where s.id=(select id from latest)),
 'ranking',jsonb_build_object('mode','snapshot','asOf',(select completed_at from public.market_snapshots where id=(select id from latest)),'universe',coalesce(p_filters->>'universe','all'),
 'coverage',public.ranking_universe_coverage(coalesce(p_filters->>'universe','all'),(select id from latest)))));
end $$;

revoke all on function public.ranking_universe_coverage(text,uuid),public.screen_market_generation(uuid,jsonb,integer,integer) from public,anon,authenticated;
grant execute on function public.ranking_universe_coverage(text,uuid),public.screen_market_generation(uuid,jsonb,integer,integer) to service_role;

-- Existing callers also see RR members and absolute changes, without changing signatures.
create or replace function public.screen_market(p_filters jsonb default '{}',p_page integer default 1,p_size integer default 20) returns jsonb language sql stable set search_path='' as $$
 select public.screen_market_generation(null,p_filters,p_page,p_size)
$$;
