-- Preserve pre-catalogue account references without inventing market data.
begin;
with recorded as (
 select instrument_key from public.paper_holdings
 union select instrument_key from public.paper_trades
 union select instrument_key from public.watchlists
), missing as (
 select r.instrument_key from recorded r left join public.market_instruments i using(instrument_key)
 where i.instrument_key is null and r.instrument_key ~ '^(NSE|BSE)_(EQ|INDEX)[|].+$'
)
insert into public.market_instruments(instrument_key,symbol,name,short_name,exchange,isin,kind,classification,lot_size,status,imported_at,generation)
select instrument_key,split_part(instrument_key,'|',2),'Archived listing: '||instrument_key,null,split_part(instrument_key,'_',1),
 case when instrument_key like '%_EQ|%' then split_part(instrument_key,'|',2) else null end,
 case when instrument_key like '%_INDEX|%' then 'index' else 'equity' end,'ARCHIVED',0,'inactive',now(),gen_random_uuid()
from missing on conflict do nothing;
commit;
