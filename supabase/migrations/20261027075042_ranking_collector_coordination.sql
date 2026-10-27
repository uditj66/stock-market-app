alter table public.market_snapshots add column manifest_bytes bigint;
create or replace function public.ranking_begin(p_id uuid,p_owner uuid) returns jsonb language plpgsql set search_path='' as $$
declare packed jsonb;
begin
 delete from public.market_snapshots where not published and collector_owner is not null and started_at<now()-interval '10 minutes';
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
 update public.market_snapshots set manifest_bytes=octet_length(packed::text) where id=p_id;
 return jsonb_build_object('keys',packed,'expected',(select expected from public.market_snapshots where id=p_id));
end $$;


create or replace function public.ranking_status(p_snapshot uuid default null) returns jsonb language sql stable set search_path='' as $$
 with s as (select * from public.market_snapshots where published and (p_snapshot is null or id=p_snapshot) order by completed_at desc limit 1),
 state as (select case when c.session_checked_at < now()-interval '10 minutes' or c.sessions is null then 'unknown'
 when exists(select 1 from jsonb_array_elements(c.sessions) w where now() between (w->>'start')::timestamptz and (w->>'end')::timestamptz) then 'open' else 'closed' end as session from public.ranking_control c)
 select jsonb_build_object('enabled',c.enabled,'serving',c.serving_enabled,'generationId',s.id,
 'startedAt',s.started_at,'collectedAt',coalesce(s.collection_end,s.completed_at),'publishedAt',s.completed_at,
 'session',state.session,'delayed',state.session='open' and (s.completed_at is null or s.completed_at<now()-interval '60 seconds'),
 'expected',coalesce(s.expected,0),'priced',coalesce(s.priced,0),'lastError',c.last_error,'lastAttempt',c.last_attempt,
 'durationMs',s.duration_ms,'providerBytes',s.provider_bytes,'manifestBytes',s.manifest_bytes,'storageBytes',pg_database_size(current_database()),'refreshSeconds',30)
 from public.ranking_control c cross join state left join s on true
$$;
create or replace function public.acquire_ingestion(p_job text,p_owner uuid,p_seconds integer default 600) returns boolean language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.ranking_control where enabled) then
  if p_job='snapshot' and p_seconds>28 then return false;end if;
  if p_job='fundamentals' and exists(select 1 from public.ranking_control c cross join lateral jsonb_array_elements(coalesce(c.sessions,'[]'::jsonb)) w where now() between (w->>'start')::timestamptz and (w->>'end')::timestamptz) then return false;end if;
 end if;
 insert into public.ingestion_leases(job,owner,expires_at) values(p_job,p_owner,now()+make_interval(secs=>p_seconds)) on conflict(job) do update set owner=excluded.owner,expires_at=excluded.expires_at where public.ingestion_leases.expires_at<now();
 return found;
end $$;
