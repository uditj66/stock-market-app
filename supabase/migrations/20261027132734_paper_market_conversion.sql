begin;
alter table public.paper_orders add column submitted_order_type text;
update public.paper_orders set submitted_order_type=order_type;
alter table public.paper_orders alter column submitted_order_type set not null;
alter table public.paper_orders add constraint submitted_order_type_valid check(submitted_order_type in ('market','limit'));
create or replace function public.initialize_paper_order() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.submitted_quantity:=new.quantity; new.submitted_limit_price_paise:=new.limit_price_paise; new.submitted_order_type:=new.order_type;
 elsif new.submitted_quantity is distinct from old.submitted_quantity or new.submitted_limit_price_paise is distinct from old.submitted_limit_price_paise or new.submitted_order_type is distinct from old.submitted_order_type then
  raise exception 'immutable submission';
 end if;
 return new;
end $$;
create table public.paper_order_conversions (
 request_id uuid primary key,
 user_id uuid not null references auth.users on delete cascade,
 order_id uuid not null references public.paper_orders on delete cascade,
 expected_version integer not null check(expected_version>=0)
);
create index paper_order_conversions_owner on public.paper_order_conversions(user_id);
create index paper_order_conversions_order on public.paper_order_conversions(order_id);
alter table public.paper_order_conversions enable row level security;
revoke all on public.paper_order_conversions from public,anon,authenticated;
grant all on public.paper_order_conversions to service_role;
create function public.replay_paper_conversion(p_user uuid,p_id uuid,p_request_id uuid,p_expected_version integer) returns jsonb language plpgsql set search_path='' as $$
declare receipt public.paper_order_conversions;
begin
 select * into receipt from public.paper_order_conversions where request_id=p_request_id;
 if not found then return null; end if;
 if receipt.user_id<>p_user or receipt.order_id<>p_id or receipt.expected_version is distinct from p_expected_version then raise exception 'idempotency conflict'; end if;
 return public.paper_order_result(p_user,p_id);
end $$;
create function public.convert_paper_order_to_market(p_user uuid,p_id uuid,p_request_id uuid,p_expected_version integer,
 p_price_paise bigint,p_quote_at timestamptz,p_received_at timestamptz,p_session_at timestamptz) returns jsonb language plpgsql set search_path='' as $$
declare o public.paper_orders; a public.paper_accounts; i public.market_instruments; replay jsonb; reserved numeric; owned integer; reserved_shares bigint;
begin
 select * into a from public.paper_accounts where user_id=p_user for update;
 select * into o from public.paper_orders where id=p_id and user_id=p_user for update;
 if not found then raise exception 'order not found'; end if;
 replay:=public.replay_paper_conversion(p_user,p_id,p_request_id,p_expected_version);
 if replay is not null then return replay; end if;
 if p_request_id is null then raise exception 'invalid request'; end if;
 if o.status<>'open' or o.order_type<>'limit' then raise exception 'order is no longer open'; end if;
 if p_expected_version is null or o.order_version<>p_expected_version then raise exception 'order version changed'; end if;
 select * into i from public.market_instruments where instrument_key=o.instrument_key;
 if i.instrument_key is null or i.kind in ('index','reit') or i.lot_size<>1 or i.status='suspended' or (o.side='buy' and i.status<>'active') then raise exception 'listing is research-only'; end if;
 if not public.valid_paper_observation(p_price_paise,p_quote_at,p_received_at,p_session_at) or p_quote_at<o.match_after_at then raise exception 'stale quote or session'; end if;
 select coalesce(sum(quantity::numeric*limit_price_paise),0) into reserved from public.paper_orders where user_id=p_user and side='buy' and status='open' and id<>p_id;
 select quantity into owned from public.paper_holdings where user_id=p_user and instrument_key=o.instrument_key;
 select coalesce(sum(quantity),0) into reserved_shares from public.paper_orders where user_id=p_user and instrument_key=o.instrument_key and side='sell' and status='open' and id<>p_id;
 if o.side='buy' and a.cash*100-reserved<o.quantity::numeric*p_price_paise then raise exception 'insufficient cash'; end if;
 if o.side='sell' and coalesce(owned,0)-reserved_shares<o.quantity then raise exception 'insufficient shares'; end if;
 insert into public.paper_order_conversions values(p_request_id,p_user,p_id,p_expected_version);
 perform public.execute_paper_trade_v1(p_user,p_id,o.instrument_key,o.side,o.quantity,p_price_paise::numeric/100,p_quote_at);
 update public.paper_orders set order_type='market',limit_price_paise=null,status='filled',price_paise=p_price_paise,quote_at=p_quote_at,order_version=order_version+1,updated_at=clock_timestamp() where id=p_id;
 return public.paper_order_result(p_user,p_id);
end $$;
-- Preserve original placement retry semantics after conversion changes order_type.
do $$ declare definition text; begin
 select pg_get_functiondef('public.submit_paper_order(uuid,uuid,text,text,integer,text,bigint,bigint,timestamptz,timestamptz,timestamptz)'::regprocedure) into definition;
 if position('o.order_type<>p_order_type' in definition)=0 then raise exception 'unexpected submission function'; end if;
 execute replace(definition,'o.order_type<>p_order_type','o.submitted_order_type<>p_order_type');
end $$;
do $$ declare f record; begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('replay_paper_conversion','convert_paper_order_to_market') loop
 execute format('revoke execute on function %s from public,anon,authenticated',f.signature);
 execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end $$;
commit;
