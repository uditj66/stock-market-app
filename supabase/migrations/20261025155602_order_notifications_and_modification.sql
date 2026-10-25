begin;
alter table public.paper_orders
 add column order_version integer not null default 0 check(order_version>=0),
 add column match_after_at timestamptz not null default clock_timestamp(),
 add column submitted_quantity integer,
 add column submitted_limit_price_paise bigint;
update public.paper_orders set submitted_quantity=quantity,submitted_limit_price_paise=limit_price_paise,match_after_at=created_at;
alter table public.paper_orders alter column submitted_quantity set not null;

create table public.order_notifications (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users on delete cascade,
 order_id uuid not null references public.paper_orders on delete cascade,
 kind text not null check(kind in ('placed','cancelled','executed','modified','rejected')),
 order_version integer not null,
 details jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 read_at timestamptz,
 unique(order_id,kind,order_version)
);
create index order_notifications_owner on public.order_notifications(user_id,id desc);
create index order_notifications_unread on public.order_notifications(user_id,id desc) where read_at is null;
alter table public.order_notifications enable row level security;
create policy own_order_notifications on public.order_notifications for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.order_notifications from anon,authenticated;
grant select on public.order_notifications to authenticated;
grant all on public.order_notifications to service_role;
grant usage,select on sequence public.order_notifications_id_seq to service_role;
create function public.protect_order_notification() returns trigger language plpgsql set search_path='' as $$
begin
 if (to_jsonb(new)-'read_at') is distinct from (to_jsonb(old)-'read_at') then
  raise exception 'immutable notification event';
 end if;
 return new;
end $$;
create trigger protect_order_notification before update on public.order_notifications for each row execute function public.protect_order_notification();

create table public.paper_order_modifications (
 request_id uuid primary key,
 user_id uuid not null references auth.users on delete cascade,
 order_id uuid not null references public.paper_orders on delete cascade,
 input jsonb not null
);
create index paper_order_modifications_order on public.paper_order_modifications(order_id);
create index paper_order_modifications_owner on public.paper_order_modifications(user_id);
alter table public.paper_order_modifications enable row level security;
revoke all on public.paper_order_modifications from anon,authenticated;
grant all on public.paper_order_modifications to service_role;

create or replace function public.paper_order_json(o public.paper_orders) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('id',o.id,'key',o.instrument_key,'side',o.side,'orderType',o.order_type,
 'quantity',o.quantity,'limitPricePaise',o.limit_price_paise,'status',o.status,'pricePaise',o.price_paise,
 'quoteAt',o.quote_at,'reason',o.reason,'createdAt',o.created_at,'updatedAt',o.updated_at,
 'orderVersion',o.order_version,'matchAfterAt',o.match_after_at)
$$;
create function public.order_notification_json(n public.order_notifications) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('id',n.id::text,'orderId',n.order_id,'kind',n.kind,'details',n.details,'createdAt',n.created_at,'readAt',n.read_at)
$$;
create function public.initialize_paper_order() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.submitted_quantity:=new.quantity; new.submitted_limit_price_paise:=new.limit_price_paise;
 elsif new.submitted_quantity is distinct from old.submitted_quantity or new.submitted_limit_price_paise is distinct from old.submitted_limit_price_paise then
  raise exception 'immutable submission';
 end if;
 return new;
end $$;
create trigger initialize_paper_order before insert or update on public.paper_orders for each row execute function public.initialize_paper_order();

create function public.emit_order_notification(p_order public.paper_orders,p_kind text,p_previous jsonb default null) returns void language sql set search_path='' as $$
 insert into public.order_notifications(user_id,order_id,kind,order_version,details)
 select p_order.user_id,p_order.id,p_kind,p_order.order_version,
 jsonb_build_object('symbol',coalesce(i.symbol,p_order.instrument_key),'name',coalesce(i.name,p_order.instrument_key),
 'exchange',coalesce(i.exchange,split_part(p_order.instrument_key,'_',1)),'order',public.paper_order_json(p_order),'previous',p_previous)
 from (select 1) x left join public.market_instruments i on i.instrument_key=p_order.instrument_key
 on conflict(order_id,kind,order_version) do nothing
$$;
create function public.record_order_notifications() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
  perform public.emit_order_notification(new,'placed');
 else
  if new.quantity is distinct from old.quantity or new.limit_price_paise is distinct from old.limit_price_paise then
   perform public.emit_order_notification(new,'modified',public.paper_order_json(old));
  end if;
 end if;
 if tg_op='INSERT' or new.status is distinct from old.status then
  if new.status='filled' then perform public.emit_order_notification(new,'executed');
  elsif new.status='cancelled' then perform public.emit_order_notification(new,'cancelled');
  elsif new.status='rejected' then perform public.emit_order_notification(new,'rejected'); end if;
 end if;
 return new;
end $$;
create trigger record_order_notifications after insert or update on public.paper_orders for each row execute function public.record_order_notifications();

create or replace function public.paper_order_result(p_user uuid,p_id uuid) returns jsonb language sql set search_path='' as $$
 select jsonb_build_object('ok',true,'data',public.read_paper_account(p_user),'order',
 (select public.paper_order_json(o) from public.paper_orders o where o.id=p_id and o.user_id=p_user),
 'notifications',coalesce((select jsonb_agg(public.order_notification_json(n) order by n.id desc) from public.order_notifications n where n.order_id=p_id and n.user_id=p_user),'[]'::jsonb))
$$;

create function public.list_order_notifications(p_user uuid,p_limit integer default 20,p_before bigint default null,p_unread boolean default false) returns jsonb language plpgsql set search_path='' as $$
declare items jsonb; visible jsonb; size integer:=greatest(1,least(coalesce(p_limit,20),50));
begin
 select coalesce(jsonb_agg(public.order_notification_json(n) order by n.id desc),'[]'::jsonb) into items
 from (select * from public.order_notifications where user_id=p_user and (p_before is null or id<p_before) and (not p_unread or read_at is null) order by id desc limit size+1) n;
 select coalesce(jsonb_agg(value order by ordinality),'[]'::jsonb) into visible from jsonb_array_elements(items) with ordinality where ordinality<=size;
 return jsonb_build_object('data',visible,'nextCursor',case when jsonb_array_length(items)>size then visible->(size-1)->>'id' end,
 'unreadCount',(select count(*) from public.order_notifications where user_id=p_user and read_at is null),
 'throughId',(select max(id)::text from public.order_notifications where user_id=p_user));
end $$;
create function public.mark_order_notifications_read(p_user uuid,p_id bigint default null,p_through bigint default null) returns jsonb language plpgsql set search_path='' as $$
begin
 if (p_id is null)=(p_through is null) then raise exception 'choose a notification or watermark'; end if;
 update public.order_notifications set read_at=clock_timestamp() where user_id=p_user and read_at is null and
 ((p_id is not null and id=p_id) or (p_through is not null and id<=p_through));
 return public.list_order_notifications(p_user,10);
end $$;

create function public.modify_paper_order(p_user uuid,p_id uuid,p_request_id uuid,p_expected_version integer,p_quantity integer,p_limit_price_paise bigint,
 p_price_paise bigint,p_quote_at timestamptz,p_received_at timestamptz,p_session_at timestamptz) returns jsonb language plpgsql set search_path='' as $$
declare o public.paper_orders; a public.paper_accounts; i public.market_instruments; receipt public.paper_order_modifications; request_input jsonb;
 reserved numeric; owned integer; reserved_shares bigint;
begin
 select * into a from public.paper_accounts where user_id=p_user for update;
 select * into o from public.paper_orders where id=p_id and user_id=p_user for update;
 if not found then raise exception 'order not found'; end if;
 request_input:=jsonb_build_object('orderId',p_id,'expectedVersion',p_expected_version,'quantity',p_quantity,'limitPricePaise',p_limit_price_paise);
 select * into receipt from public.paper_order_modifications where request_id=p_request_id;
 if found then
  if receipt.user_id<>p_user or receipt.input<>request_input then raise exception 'idempotency conflict'; end if;
  return public.paper_order_result(p_user,p_id);
 end if;
 if o.status<>'open' or o.order_type<>'limit' then raise exception 'order is no longer open'; end if;
 if p_expected_version is null or o.order_version<>p_expected_version then raise exception 'order version changed'; end if;
 if p_quantity is null or p_quantity not between 1 and 100000 or p_limit_price_paise is null or p_limit_price_paise not between 1 and 1000000000 then raise exception 'invalid order'; end if;
 select * into i from public.market_instruments where instrument_key=o.instrument_key;
 if i.instrument_key is null or i.kind='index' or i.lot_size<>1 or i.status='suspended' or (o.side='buy' and i.status<>'active') then raise exception 'listing is research-only'; end if;
 select coalesce(sum(quantity::numeric*limit_price_paise),0) into reserved from public.paper_orders where user_id=p_user and side='buy' and status='open' and id<>p_id;
 select quantity into owned from public.paper_holdings where user_id=p_user and instrument_key=o.instrument_key;
 select coalesce(sum(quantity),0) into reserved_shares from public.paper_orders where user_id=p_user and instrument_key=o.instrument_key and side='sell' and status='open' and id<>p_id;
 if o.side='buy' and a.cash*100-reserved<p_quantity::numeric*p_limit_price_paise then raise exception 'insufficient cash'; end if;
 if o.side='sell' and coalesce(owned,0)-reserved_shares<p_quantity then raise exception 'insufficient shares'; end if;
 insert into public.paper_order_modifications values(p_request_id,p_user,p_id,request_input);
 if o.quantity=p_quantity and o.limit_price_paise=p_limit_price_paise then return public.paper_order_result(p_user,p_id); end if;
 update public.paper_orders set quantity=p_quantity,limit_price_paise=p_limit_price_paise,order_version=order_version+1,match_after_at=clock_timestamp(),updated_at=clock_timestamp() where id=p_id returning * into o;
 update public.paper_accounts set revision=revision where user_id=p_user;
 if public.valid_paper_observation(p_price_paise,p_quote_at,p_received_at,p_session_at) and p_quote_at>=o.match_after_at and
 ((o.side='buy' and p_price_paise<=p_limit_price_paise) or (o.side='sell' and p_price_paise>=p_limit_price_paise)) then
  perform public.execute_paper_trade_v1(p_user,p_id,o.instrument_key,o.side,p_quantity,p_price_paise::numeric/100,p_quote_at);
  update public.paper_orders set status='filled',price_paise=p_price_paise,quote_at=p_quote_at,updated_at=clock_timestamp() where id=p_id;
 end if;
 return public.paper_order_result(p_user,p_id);
end $$;

create or replace function public.submit_paper_order(p_user uuid,p_id uuid,p_key text,p_side text,p_quantity integer,p_order_type text,p_limit_price_paise bigint,
 p_price_paise bigint,p_quote_at timestamptz,p_received_at timestamptz,p_session_at timestamptz) returns jsonb language plpgsql set search_path='' as $$
declare o public.paper_orders; a public.paper_accounts; i public.market_instruments; reserved numeric; owned integer; reserved_shares bigint; amount numeric; execute_now boolean;
begin
 insert into public.paper_accounts(user_id) values(p_user) on conflict do nothing;
 select * into a from public.paper_accounts where user_id=p_user for update;
 select * into o from public.paper_orders where id=p_id;
 if found then
  if o.user_id<>p_user or o.instrument_key<>p_key or o.side<>p_side or o.submitted_quantity<>p_quantity or o.order_type<>p_order_type or o.submitted_limit_price_paise is distinct from p_limit_price_paise then raise exception 'idempotency conflict'; end if;
  return public.paper_order_result(p_user,p_id);
 end if;
 if p_side is null or p_side not in ('buy','sell') or p_quantity is null or p_quantity not between 1 and 100000 or p_order_type is null or p_order_type not in ('market','limit') or
 (p_order_type='limit' and (p_limit_price_paise is null or p_limit_price_paise not between 1 and 1000000000)) or (p_order_type='market' and p_limit_price_paise is not null) then raise exception 'invalid order'; end if;
 select * into i from public.market_instruments where instrument_key=p_key;
 if i.instrument_key is null or i.kind='index' or i.lot_size<>1 or i.status='suspended' or (p_side='buy' and i.status<>'active') then raise exception 'listing is research-only'; end if;
 if p_order_type='market' and not public.valid_paper_observation(p_price_paise,p_quote_at,p_received_at,p_session_at) then raise exception 'stale quote or session'; end if;
 select coalesce(sum(quantity::numeric*limit_price_paise),0) into reserved from public.paper_orders where user_id=p_user and side='buy' and status='open';
 select quantity into owned from public.paper_holdings where user_id=p_user and instrument_key=p_key;
 select coalesce(sum(quantity),0) into reserved_shares from public.paper_orders where user_id=p_user and instrument_key=p_key and side='sell' and status='open';
 amount := p_quantity::numeric * case when p_order_type='limit' then p_limit_price_paise else p_price_paise end;
 if p_side='buy' and a.cash*100-reserved<amount then raise exception 'insufficient cash'; end if;
 if p_side='sell' and coalesce(owned,0)-reserved_shares<p_quantity then raise exception 'insufficient shares'; end if;
 execute_now := public.valid_paper_observation(p_price_paise,p_quote_at,p_received_at,p_session_at) and (p_order_type='market' or (p_side='buy' and p_price_paise<=p_limit_price_paise) or (p_side='sell' and p_price_paise>=p_limit_price_paise));
 insert into public.paper_orders(id,user_id,instrument_key,side,order_type,quantity,limit_price_paise,status,price_paise,quote_at)
 values(p_id,p_user,p_key,p_side,p_order_type,p_quantity,p_limit_price_paise,case when execute_now then 'filled' else 'open' end,case when execute_now then p_price_paise end,case when execute_now then p_quote_at end);
 if execute_now then
  perform public.execute_paper_trade_v1(p_user,p_id,p_key,p_side,p_quantity,p_price_paise::numeric/100,p_quote_at);
 else update public.paper_accounts set revision=revision where user_id=p_user;
 end if;
 return public.paper_order_result(p_user,p_id);
end $$;

create or replace function public.match_paper_order(p_id uuid,p_price_paise bigint,p_quote_at timestamptz,p_received_at timestamptz,p_session_at timestamptz) returns text language plpgsql set search_path='' as $$
declare o public.paper_orders; owner_id uuid; i public.market_instruments;
begin
 select user_id into owner_id from public.paper_orders where id=p_id;
 if not found then return 'missing'; end if;
 perform 1 from public.paper_accounts where user_id=owner_id for update;
 select * into o from public.paper_orders where id=p_id for update;
 if o.status<>'open' then return o.status; end if;
 select * into i from public.market_instruments where instrument_key=o.instrument_key;
 if i.instrument_key is null or i.kind='index' or i.lot_size<>1 or i.status='suspended' or (o.side='buy' and i.status<>'active') then
  update public.paper_orders set status='rejected',reason='Listing is no longer eligible.',updated_at=clock_timestamp() where id=p_id;
  update public.paper_accounts set revision=revision where user_id=owner_id;
  return 'rejected';
 end if;
 if not public.valid_paper_observation(p_price_paise,p_quote_at,p_received_at,p_session_at) or p_quote_at<o.match_after_at then return 'open'; end if;
 if (o.side='buy' and p_price_paise>o.limit_price_paise) or (o.side='sell' and p_price_paise<o.limit_price_paise) then return 'open'; end if;
 perform public.execute_paper_trade_v1(o.user_id,o.id,o.instrument_key,o.side,o.quantity,p_price_paise::numeric/100,p_quote_at);
 update public.paper_orders set status='filled',price_paise=p_price_paise,quote_at=p_quote_at,updated_at=clock_timestamp() where id=p_id;
 return 'filled';
end $$;

-- Only notification records participate in this publication. No financial tables are added.
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  alter publication supabase_realtime add table public.order_notifications;
 end if;
end $$;
do $$ declare f record; begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in
 ('protect_order_notification','order_notification_json','initialize_paper_order','emit_order_notification','record_order_notifications','paper_order_json','paper_order_result','list_order_notifications','mark_order_notifications_read','modify_paper_order','submit_paper_order','match_paper_order') loop
 execute format('revoke execute on function %s from public,anon,authenticated',f.signature);
 execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end $$;
commit;
