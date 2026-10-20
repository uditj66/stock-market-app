
create table public.market_universe_sources(universe text primary key, source_url text not null, effective_date date not null, imported_at timestamptz not null default now(), member_count integer not null);
create table public.market_universe_members(universe text not null references public.market_universe_sources(universe), isin text not null, primary key(universe,isin));
create index universe_isin on public.market_universe_members(isin);
alter table public.market_universe_sources enable row level security;
alter table public.market_universe_members enable row level security;
revoke all on public.market_universe_sources,public.market_universe_members from anon,authenticated;
grant all on public.market_universe_sources,public.market_universe_members to service_role;
create function public.publish_universe(p_universe text,p_source text,p_effective date,p_isins text[]) returns void language plpgsql set search_path='' as $$
begin
 if cardinality(p_isins)<1 or exists(select 1 from unnest(p_isins) v where v !~ '^IN[A-Z0-9]{10}$') then raise exception 'Invalid membership'; end if;
 insert into public.market_universe_sources values(p_universe,p_source,p_effective,now(),cardinality(p_isins)) on conflict(universe) do update set source_url=excluded.source_url,effective_date=excluded.effective_date,imported_at=excluded.imported_at,member_count=excluded.member_count;
 delete from public.market_universe_members where universe=p_universe;
 insert into public.market_universe_members select p_universe,v from (select distinct unnest(p_isins) v) s;
end $$;
revoke all on function public.publish_universe(text,text,date,text[]) from public;
grant execute on function public.publish_universe(text,text,date,text[]) to service_role;
create or replace function public.screen_market(p_filters jsonb default '{}',p_page integer default 1,p_size integer default 20) returns jsonb language sql stable set search_path='' as $$
 with latest as (select id from public.market_snapshots where published order by completed_at desc limit 1), filtered as materialized (
 select i.instrument_key,i.symbol,i.exchange,q.price,q.change_pct,q.volume,q.observed_at,c.pe,c.pb,c.roe,c.roce,c.ratios_at
 from public.market_instruments i left join public.snapshot_quotes q on q.instrument_key=i.instrument_key and q.snapshot_id=(select id from latest)
 left join public.company_fundamentals c on c.isin=i.isin
 where i.status='active' and i.kind<>'index'
 and (coalesce(p_filters->>'universe','all')='all' or exists(select 1 from public.market_universe_members u where u.universe=p_filters->>'universe' and u.isin=i.isin))
 and (coalesce(p_filters->>'companies','')<>'true' or (i.kind='equity' and
   (case when p_filters->>'universe'='sensex' then i.exchange='BSE' else
    i.exchange='NSE' or not exists(select 1 from public.market_instruments preferred where preferred.isin=i.isin and preferred.exchange='NSE' and preferred.status='active' and preferred.kind='equity') end)))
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
