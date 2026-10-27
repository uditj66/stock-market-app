create or replace function public.ranking_fail(p_id uuid,p_owner uuid,p_code text,p_retry_after timestamptz default null) returns void language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.market_snapshots where id=p_id and collector_owner=p_owner and not published) then
 update public.ingestion_runs set status='failed',completed_at=now(),failed=1,error_code=left(p_code,60) where id=p_id;
 end if;
 if exists(select 1 from public.ingestion_leases where job='snapshot' and owner=p_owner) then
 update public.ranking_control set last_error=left(p_code,60),retry_after=p_retry_after where id=true;
 delete from public.ingestion_leases where job='snapshot' and owner=p_owner;
 end if;
end $$;
