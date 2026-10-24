-- Iteration 7: global sorting, optional financial coverage and bounded 100-row pages.
-- CREATE OR REPLACE retains the existing function ACL and invoker security.
create or replace function public.screen_market(p_filters jsonb default '{}',p_page integer default 1,p_size integer default 20) returns jsonb language sql stable set search_path='' as $$
 with latest as (select id from public.market_snapshots where published order by completed_at desc limit 1), filtered as materialized (
 select i.instrument_key,i.symbol,i.name,i.exchange,q.price,q.change_pct,q.volume,q.observed_at,c.pe,c.pb,c.roe,c.roce,c.ratios_at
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
 select jsonb_build_object('data',coalesce((select jsonb_agg(public.instrument_json(i)||jsonb_build_object('price',p.price,'changePct',p.change_pct,'volume',p.volume,'asOf',p.observed_at,'pe',p.pe,'pb',p.pb,'roe',p.roe,'roce',p.roce,'ratiosAt',p.ratios_at) order by p.position) from page p join public.market_instruments i using(instrument_key)),'[]'::jsonb),'total',(select count(*) from filtered),'page',p_page,'pageSize',(select size from options),'coverage',public.market_coverage())
$$;
