create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create schema if not exists stox_internal;
revoke all on schema stox_internal from public,anon,authenticated;

create function stox_internal.invoke_ranking_collector() returns void language plpgsql security definer set search_path='' as $$
declare project_url text; invoke_secret text;
begin
 if not exists(select 1 from public.ranking_control where enabled and (retry_after is null or retry_after<=now())) then return;end if;
 select decrypted_secret into project_url from vault.decrypted_secrets where name='stox_rankings_url';
 select decrypted_secret into invoke_secret from vault.decrypted_secrets where name='stox_rankings_invoke';
 if project_url is null or invoke_secret is null then raise exception 'collector configuration missing';end if;
 perform net.http_post(url:=project_url||'/functions/v1/market-rankings',headers:=jsonb_build_object('Content-Type','application/json','x-ranking-secret',invoke_secret),body:='{}'::jsonb,timeout_milliseconds:=28000);
end $$;
revoke all on function stox_internal.invoke_ranking_collector() from public,anon,authenticated;
select cron.schedule('stox-ranking-collector','30 seconds','select stox_internal.invoke_ranking_collector()');
-- Off until timing and free-tier validation pass. Rollback also clears enabled.
select cron.alter_job((select jobid from cron.job where jobname='stox-ranking-collector'),active:=false);
select cron.schedule('stox-ranking-cleanup','17 20 * * *','select public.ranking_cleanup(); delete from cron.job_run_details where end_time<now()-interval ''7 days''');
