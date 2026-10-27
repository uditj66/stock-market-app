-- Explicit singleton predicates are required by the hosted safe-update extension.
create or replace function public.ranking_begin(p_id uuid,p_owner uuid) returns jsonb language plpgsql set search_path='' as $$
declare packed jsonb;
begin
 if pg_database_size(current_database())>400*1024*1024 then
 update public.ranking_control set enabled=false,last_error='STORAGE_BUDGET' where id=true;return null;
 end if;
 if exists(select 1 from public.ranking_control where retry_after>now()) then return null; end if;
 if not public.acquire_ingestion('snapshot',p_owner,28) then return null; end if;
 insert into public.ingestion_runs(id,job) values(p_id,'snapshot');
 perform public.begin_snapshot(p_id);
 update public.market_snapshots set collector_owner=p_owner where id=p_id;
 update public.ranking_control set last_attempt=now() where id=true;
 -- A compact key manifest avoids repeating metadata in each worker invocation.
 select jsonb_object_agg(prefix,ids) into packed from (
 select split_part(instrument_key,'|',1) prefix,string_agg(split_part(instrument_key,'|',2),E'\n' order by instrument_key) ids
 from public.snapshot_quotes where snapshot_id=p_id group by 1) k;
 return jsonb_build_object('keys',packed,'expected',(select expected from public.market_snapshots where id=p_id));
end $$;

create or replace function public.ranking_publish(p_id uuid,p_owner uuid,p_collected_at timestamptz,p_bytes bigint,p_final_for timestamptz default null) returns jsonb language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('snapshot-publish',0));
 if not exists(select 1 from public.market_snapshots s join public.ingestion_leases l on l.job='snapshot' and l.owner=p_owner and l.expires_at>clock_timestamp()
 where s.id=p_id and s.collector_owner=p_owner and not s.published) then raise exception 'ranking lease expired'; end if;
 if exists(select 1 from public.market_snapshots newer join public.market_snapshots ours on ours.id=p_id where newer.published and newer.started_at>ours.started_at) then raise exception 'newer generation exists'; end if;
 perform public.publish_snapshot(p_id);
 update public.market_snapshots set collection_end=p_collected_at,provider_bytes=p_bytes,duration_ms=ceil(extract(epoch from(clock_timestamp()-started_at))*1000) where id=p_id;
 update public.ranking_control set last_error=null,retry_after=null,final_for=coalesce(p_final_for,final_for) where id=true;
 delete from public.ingestion_leases where job='snapshot' and owner=p_owner;
 return public.ranking_status();
end $$;

create or replace function public.ranking_session(p_windows jsonb) returns void language sql set search_path='' as $$
 update public.ranking_control set sessions=p_windows,session_checked_at=now() where id=true
$$;
