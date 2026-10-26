-- Public market aggregates are available only through the server route.
create function public.explore_sector_trends() returns jsonb
language sql stable set search_path = '' as $$
 with latest as (
   select id,completed_at from public.market_snapshots where published
   order by completed_at desc limit 1
 ), companies as (
   select distinct on (coalesce(i.isin,i.instrument_key)) i.instrument_key,c.sector
   from public.market_instruments i
   left join public.company_fundamentals c on c.isin=i.isin
   where i.status='active' and i.kind='equity'
   order by coalesce(i.isin,i.instrument_key),case when i.exchange='NSE' then 0 else 1 end,i.instrument_key
 ), groups as (
   select c.sector,count(*) as total,
     count(q.change_pct) filter(where q.price>0) as priced,
     count(*) filter(where q.price>0 and q.change_pct>0) as gainers,
     count(*) filter(where q.price>0 and q.change_pct<0) as losers,
     count(*) filter(where q.price>0 and q.change_pct=0) as unchanged,
     avg(q.change_pct) filter(where q.price>0) as average_change
   from companies c left join public.snapshot_quotes q
     on q.instrument_key=c.instrument_key and q.snapshot_id=(select id from latest)
   where nullif(btrim(c.sector),'') is not null
     and lower(btrim(c.sector)) not in ('unknown','unavailable','not available','n/a')
   group by c.sector
 )
 select jsonb_build_object('asOf',(select completed_at from latest),'data',coalesce(
   (select jsonb_agg(jsonb_build_object('sector',sector,'total',total,'priced',priced,
     'gainers',gainers,'losers',losers,'unchanged',unchanged,'averageChange',average_change)
     order by abs(average_change) desc nulls last,sector) from groups),'[]'::jsonb))
$$;
revoke all on function public.explore_sector_trends() from public,anon,authenticated;
grant execute on function public.explore_sector_trends() to service_role;
