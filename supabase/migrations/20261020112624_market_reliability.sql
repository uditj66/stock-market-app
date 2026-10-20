-- Additive owned-cache interface. Legacy callers remain compatible during rollout.
alter table public.market_cache add column lease_owner uuid;
create function public.claim_market_cache_owned(p_key text,p_owner uuid,p_ttl_seconds integer) returns jsonb language plpgsql set search_path='' as $$
declare cached public.market_cache;
begin
 if p_owner is null or p_ttl_seconds<1 or p_ttl_seconds>86400 then raise exception 'invalid cache claim'; end if;
 insert into public.market_cache(cache_key) values(p_key) on conflict do nothing;
 select * into cached from public.market_cache where cache_key=p_key for update;
 if cached.updated_at>now()-make_interval(secs=>p_ttl_seconds) or cached.leased_until>now() then return jsonb_build_object('claimed',false,'payload',cached.payload);end if;
 update public.market_cache set leased_until=now()+interval '30 seconds',lease_owner=p_owner where cache_key=p_key;
 return jsonb_build_object('claimed',true,'payload',cached.payload);
end $$;
create function public.finish_market_cache_owned(p_key text,p_owner uuid,p_payload jsonb) returns boolean language plpgsql set search_path='' as $$
begin
 update public.market_cache set payload=p_payload,updated_at=now(),leased_until=null,lease_owner=null where cache_key=p_key and lease_owner=p_owner and leased_until>now();return found;
end $$;
create function public.release_market_cache_owned(p_key text,p_owner uuid) returns void language sql set search_path='' as $$
 update public.market_cache set leased_until=null,lease_owner=null where cache_key=p_key and lease_owner=p_owner
$$;
revoke all on function public.claim_market_cache_owned(text,uuid,integer),public.finish_market_cache_owned(text,uuid,jsonb),public.release_market_cache_owned(text,uuid) from public,anon,authenticated;
grant execute on function public.claim_market_cache_owned(text,uuid,integer),public.finish_market_cache_owned(text,uuid,jsonb),public.release_market_cache_owned(text,uuid) to service_role;
-- One conservative standard-API budget shared by all routes and workers.
create or replace function public.acquire_provider_budget(p_endpoint text,p_background boolean default false) returns boolean language plpgsql set search_path='' as $$
declare used integer; bg integer; second_used integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('provider:standard',0));
 select requests into used from public.request_budgets where bucket='api:standard' and window_start=date_trunc('minute',now());
 select requests into bg from public.request_budgets where bucket='background:standard' and window_start=date_trunc('minute',now());
 select requests into second_used from public.request_budgets where bucket='api:standard:second' and window_start=date_trunc('second',now());
 if coalesce(used,0)>=50 or coalesce(second_used,0)>=50 or (p_background and coalesce(bg,0)>=40) then return false;end if;
 perform public.consume_request_budget('api:standard',50);
 if p_background then perform public.consume_request_budget('background:standard',40);end if;
 insert into public.request_budgets(bucket,window_start,requests) values('api:standard:second',date_trunc('second',now()),1) on conflict(bucket) do update set window_start=excluded.window_start,requests=case when public.request_budgets.window_start=excluded.window_start then public.request_budgets.requests+1 else 1 end;
 return true;
end $$;
