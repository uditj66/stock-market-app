create or replace function public.ranking_status(p_snapshot uuid default null) returns jsonb language sql stable set search_path='' as $$
 with s as (select * from public.market_snapshots where published and (p_snapshot is null or id=p_snapshot) order by completed_at desc limit 1),
 state as (select case when (c.session_checked_at at time zone 'Asia/Kolkata')::date<>(now() at time zone 'Asia/Kolkata')::date or c.sessions is null then 'unknown'
 when exists(select 1 from jsonb_array_elements(c.sessions) w where now() between (w->>'start')::timestamptz and (w->>'end')::timestamptz) then 'open' else 'closed' end as session from public.ranking_control c)
 select jsonb_build_object('enabled',c.enabled,'serving',c.serving_enabled,'generationId',s.id,
 'startedAt',s.started_at,'collectedAt',coalesce(s.collection_end,s.completed_at),'publishedAt',s.completed_at,
 'session',state.session,'delayed',state.session='open' and (s.completed_at is null or s.completed_at<now()-interval '60 seconds'),
 'expected',coalesce(s.expected,0),'priced',coalesce(s.priced,0),'lastError',c.last_error,'lastAttempt',c.last_attempt,
 'durationMs',s.duration_ms,'providerBytes',s.provider_bytes,'manifestBytes',s.manifest_bytes,'storageBytes',pg_database_size(current_database()),'refreshSeconds',30)
 from public.ranking_control c cross join state left join s on true
$$;
