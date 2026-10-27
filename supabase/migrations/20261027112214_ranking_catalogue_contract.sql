-- Older importer versions must not silently remove supported RR constituents.
alter table public.ingestion_runs add column catalogue_contract integer not null default 1;
create or replace function public.publish_catalogue(p_run uuid) returns integer language plpgsql set search_path='' as $$
 declare n integer; old_count integer;
 begin
 perform pg_advisory_xact_lock(hashtextextended('catalogue-publish',0));
 if not exists(select 1 from public.ingestion_runs where id=p_run and catalogue_contract>=2) then raise exception 'CATALOGUE_CLIENT_UPGRADE_REQUIRED';end if;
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
 update public.ranking_control set final_for=null where id=true;
 return n;
 end $$;
