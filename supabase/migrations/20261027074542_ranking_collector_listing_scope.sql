create or replace function public.ranking_begin(p_id uuid,p_owner uuid) returns jsonb language plpgsql set search_path='' as $$
declare packed jsonb;
begin
 if pg_database_size(current_database())>400*1024*1024 then
 update public.ranking_control set enabled=false,last_error='STORAGE_BUDGET' where id=true;return null;
 end if;
 if exists(select 1 from public.ranking_control where retry_after>now()) then return null; end if;
 if not public.acquire_ingestion('snapshot',p_owner,28) then return null; end if;
 insert into public.ingestion_runs(id,job) values(p_id,'snapshot');
 -- Discovery excludes research indices: some master indices reject the quote API.
 insert into public.market_snapshots(id,expected) select p_id,count(*) from public.market_instruments where status='active' and kind<>'index';
 insert into public.snapshot_quotes(snapshot_id,instrument_key) select p_id,instrument_key from public.market_instruments where status='active' and kind<>'index';
 update public.ingestion_runs set expected=(select expected from public.market_snapshots where id=p_id) where id=p_id;
 update public.market_snapshots set collector_owner=p_owner where id=p_id;
 update public.ranking_control set last_attempt=now() where id=true;
 -- A compact key manifest avoids repeating metadata in each worker invocation.
 select jsonb_object_agg(prefix,ids) into packed from (
 select split_part(instrument_key,'|',1) prefix,string_agg(split_part(instrument_key,'|',2),E'\n' order by instrument_key) ids
 from public.snapshot_quotes where snapshot_id=p_id group by 1) k;
 return jsonb_build_object('keys',packed,'expected',(select expected from public.market_snapshots where id=p_id));
end $$;
