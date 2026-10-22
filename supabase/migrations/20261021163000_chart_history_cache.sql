-- History-only stale-while-revalidate claim. Other owned-cache users retain their interface.
create function public.claim_chart_history(p_key text, p_owner uuid, p_ttl_seconds integer)
returns jsonb language plpgsql set search_path = '' as $$
declare cached public.market_cache; fresh boolean;
begin
 if p_owner is null or p_ttl_seconds < 1 or p_ttl_seconds > 86400 or p_key not like 'history:v6:%' then raise exception 'invalid chart claim'; end if;
 insert into public.market_cache(cache_key) values(p_key) on conflict do nothing;
 select * into cached from public.market_cache where cache_key=p_key for update;
 fresh := cached.payload is not null and cached.updated_at > now()-make_interval(secs=>p_ttl_seconds);
 if fresh or cached.leased_until > now() then
  return jsonb_build_object('claimed',false,'fresh',coalesce(fresh,false),'payload',case when cached.updated_at > now()-interval '7 days' then cached.payload else null end,'updated_at',cached.updated_at);
 end if;
 update public.market_cache set leased_until=now()+interval '60 seconds',lease_owner=p_owner where cache_key=p_key;
 return jsonb_build_object('claimed',true,'fresh',false,'payload',case when cached.updated_at > now()-interval '7 days' then cached.payload else null end,'updated_at',cached.updated_at);
end $$;
revoke all on function public.claim_chart_history(text,uuid,integer) from public,anon,authenticated;
grant execute on function public.claim_chart_history(text,uuid,integer) to service_role;
