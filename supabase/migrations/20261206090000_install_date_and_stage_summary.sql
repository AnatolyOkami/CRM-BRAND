-- Installation date and time, the approximate date required by the wide format and signs workshops,
-- and the summary of the open deals by stage for the top of the board.

alter table public.deals add column install_date date;
alter table public.deals add column install_time time without time zone;

-- The signatures grew a parameter: drop the old ones so that a call is never ambiguous
drop function public.set_install_info(bigint, text, text, text, text);
drop function public.send_to_workshop(bigint, text, text, text, date, text, jsonb, jsonb, timestamp with time zone, boolean, text);

CREATE OR REPLACE FUNCTION "public"."deals_guard"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if tg_op = 'UPDATE' then
    -- The version moves only when the business content changes, never on a reorder
    if (to_jsonb(new) - 'version' - 'index' - 'updated_at') is distinct from (to_jsonb(old) - 'version' - 'index' - 'updated_at') then
      new.version := old.version + 1;
    else
      new.version := old.version;
    end if;
  end if;

  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Plain inserts are reserved for the import of past deals made by the sales head
    if not (new.is_historical and private.is_sales_head()) then
      raise exception 'use_create_manual_deal' using errcode = 'PT403';
    end if;
    new.version := 1;
    return new;
  end if;

  if new.stage is distinct from old.stage
     or new.sales_id is distinct from old.sales_id
     or new.index is distinct from old.index
     or new.source is distinct from old.source
     or new.received_at is distinct from old.received_at
     or new.first_response_due_at is distinct from old.first_response_due_at
     or new.first_responded_at is distinct from old.first_responded_at
     or new.sent_to_production_at is distinct from old.sent_to_production_at
     or new.designer_id is distinct from old.designer_id
     or new.install_address is distinct from old.install_address
     or new.install_when is distinct from old.install_when
     or new.install_contact_name is distinct from old.install_contact_name
     or new.install_contact_phone is distinct from old.install_contact_phone
     or new.install_date is distinct from old.install_date
     or new.install_time is distinct from old.install_time
     or new.install_status is distinct from old.install_status
     or new.installer_id is distinct from old.installer_id
     or new.install_planned_at is distinct from old.install_planned_at
     or new.install_urgent is distinct from old.install_urgent
     or new.install_urgent_at is distinct from old.install_urgent_at
     or new.install_urgent_by is distinct from old.install_urgent_by
     or new.partner_id is distinct from old.partner_id
     or new.intake_key is distinct from old.intake_key
     or new.utm is distinct from old.utm
     or new.lost_reason is distinct from old.lost_reason
     or new.is_historical is distinct from old.is_historical then
    raise exception 'deal_system_fields_are_read_only' using errcode = 'PT403',
      hint = 'Use claim_deal, transition_deal or assign_deal';
  end if;

  return new;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."set_install_info"("p_deal_id" bigint, "p_address" "text" DEFAULT NULL::"text", "p_when" "text" DEFAULT NULL::"text", "p_contact_name" "text" DEFAULT NULL::"text", "p_contact_phone" "text" DEFAULT NULL::"text", "p_date" "date" DEFAULT NULL::"date", "p_time" time without time zone DEFAULT NULL::time without time zone) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  select * into v_deal from public.deals where id = p_deal_id for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  if not (private.is_sales_staff()
          or (private.is_designer() and v_deal.stage in ('design-task', 'design-in-progress', 'design-ready', 'approval', 'approved'))) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if p_date is not null and p_date not between '2000-01-01' and '2100-12-31' then
    raise exception 'invalid_date' using errcode = 'PT422';
  end if;
  if length(coalesce(p_address, '')) > 300 or length(coalesce(p_when, '')) > 200
     or length(coalesce(p_contact_name, '')) > 120 or length(coalesce(p_contact_phone, '')) > 60 then
    raise exception 'text_too_long' using errcode = 'PT422';
  end if;
  update public.deals
    set install_address = nullif(btrim(coalesce(p_address, '')), ''),
        install_when = nullif(btrim(coalesce(p_when, '')), ''),
        install_contact_name = nullif(btrim(coalesce(p_contact_name, '')), ''),
        install_contact_phone = nullif(btrim(coalesce(p_contact_phone, '')), ''),
        install_date = p_date,
        install_time = case when p_date is null then null else p_time end,
        updated_at = now()
    where id = p_deal_id;
  perform private.log_deal_event(p_deal_id, 'install_info', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    'Данные монтажа обновлены');
  return jsonb_build_object('deal_id', p_deal_id);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."send_to_workshop"("p_deal_id" bigint, "p_shop" "text", "p_product_name" "text", "p_instructions" "text" DEFAULT NULL::"text", "p_due_date" "date" DEFAULT NULL::"date", "p_one_c_number" "text" DEFAULT NULL::"text", "p_files" "jsonb" DEFAULT '[]'::"jsonb", "p_links" "jsonb" DEFAULT '[]'::"jsonb", "p_payment_due_at" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_reorder" boolean DEFAULT false, "p_request_key" "text" DEFAULT NULL::"text", "p_install_date" "date" DEFAULT NULL::"date") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
  v_order public.production_orders%rowtype;
  v_res jsonb;
  v_name text := nullif(btrim(coalesce(p_product_name, '')), '');
  v_instructions text := nullif(btrim(coalesce(p_instructions, '')), '');
  v_one_c text := nullif(btrim(coalesce(p_one_c_number, '')), '');
  v_files jsonb := coalesce(p_files, '[]'::jsonb);
  v_links jsonb := coalesce(p_links, '[]'::jsonb);
  v_item jsonb;
  v_url text;
  v_path text;
  v_customer text;
  v_seq integer;
  v_label text;
  v_assignee bigint;
begin
  if v_uid is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not private.can_dispatch() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if p_shop is null or p_shop not in ('typography', 'wide-format', 'signs') then
    raise exception 'invalid_shop' using errcode = 'PT422';
  end if;

  v_res := private.command_replay(v_uid, p_request_key, 'send_to_workshop');
  if v_res is not null then
    return v_res;
  end if;

  -- the lock serializes the sendings of one deal: two identical requests give one task
  select * into v_deal from public.deals where id = p_deal_id for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  -- a designer with the permission sends only the deals of the design stages
  if not private.is_sales_staff() and v_deal.stage not in ('design-task', 'design-in-progress', 'design-ready', 'approval', 'approved') then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if v_deal.stage not in ('order', 'design-task', 'design-in-progress', 'design-ready', 'approval', 'approved', 'contract-signed') then
    raise exception 'order_stage_required' using errcode = 'PT422',
      hint = 'Move the deal to "order" before sending it to a workshop';
  end if;

  select * into v_order from public.production_orders o
    where o.deal_id = p_deal_id and o.shop = p_shop order by o.sequence desc limit 1;
  if found and not coalesce(p_reorder, false) then
    return private.command_store(v_uid, p_request_key, 'send_to_workshop', p_deal_id, jsonb_build_object(
      'order_id', v_order.id, 'deal_id', p_deal_id, 'shop', v_order.shop, 'sequence', v_order.sequence,
      'stage', v_order.stage, 'replayed', true));
  end if;
  v_seq := case when found then v_order.sequence + 1 else 1 end;

  if v_name is null then
    raise exception 'product_name_required' using errcode = 'PT422';
  end if;
  if length(coalesce(v_instructions, '')) > 4000 or length(coalesce(v_one_c, '')) > 40 then
    raise exception 'text_too_long' using errcode = 'PT422';
  end if;
  -- What is mounted needs an approximate day: the printing-only typography is picked up and needs none
  if p_shop <> 'typography' and p_install_date is null and v_deal.install_date is null then
    raise exception 'install_date_required' using errcode = 'PT422';
  end if;
  if p_install_date is not null and p_install_date not between '2000-01-01' and '2100-12-31' then
    raise exception 'invalid_date' using errcode = 'PT422';
  end if;
  if jsonb_typeof(v_files) <> 'array' or jsonb_typeof(v_links) <> 'array'
     or jsonb_array_length(v_files) > 30 or jsonb_array_length(v_links) > 30 then
    raise exception 'invalid_materials' using errcode = 'PT422';
  end if;
  -- A file is not required: the workshops get materials from other sources too

  for v_item in select * from jsonb_array_elements(v_links) loop
    v_url := btrim(coalesce(v_item ->> 'url', ''));
    if v_url !~ '^https?://[^[:space:]]+$' then
      raise exception 'invalid_link' using errcode = 'PT422';
    end if;
  end loop;
  for v_item in select * from jsonb_array_elements(v_files) loop
    v_path := coalesce(v_item ->> 'path', '');
    if private.order_file_deal_id(v_path) is distinct from p_deal_id
       or not exists (select 1 from storage.objects so where so.bucket_id = 'order-files' and so.name = v_path) then
      raise exception 'invalid_file' using errcode = 'PT422';
    end if;
  end loop;

  -- The payment is the business of the manager, not of the workshop: the sending asks nothing about it.
  -- A moment given on purpose still puts or moves the task "get the payment" (see set_payment_reminder).
  if p_payment_due_at is not null then
    perform private.apply_payment_reminder(p_deal_id, p_payment_due_at, v_me);
  end if;

  select coalesce(nullif(btrim(co.name), ''), nullif(btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')), ''), '')
    into v_customer
  from (select 1) x
    left join public.companies co on co.id = v_deal.company_id
    left join public.contacts c on c.id = v_deal.contact_ids[1];

  -- The person who works in that workshop is put on the task; when several people work there, the one who takes it
  -- (or the manager from the card) becomes the assignee
  select case when count(*) = 1 then min(r.sales_id) end into v_assignee
  from public.staff_roles r join public.sales s on s.id = r.sales_id
  where r.role = 'shop_' || replace(p_shop, '-', '_') and not s.disabled;

  insert into public.production_orders (deal_id, shop, sequence, product_name, instructions, due_date, one_c_number, customer_name, files_count, links_count, handed_off_by, assignee_id, delivery)
  values (p_deal_id, p_shop, v_seq, v_name, v_instructions, p_due_date,
          case when p_shop = 'typography' then v_one_c end, coalesce(v_customer, ''),
          jsonb_array_length(v_files), jsonb_array_length(v_links), v_me, v_assignee,
          -- the typography is picked up, the wide format and the signs are mounted; the manager may change it
          case when p_shop = 'typography' then 'pickup' else 'install' end)
  returning * into v_order;

  insert into public.production_order_materials (order_id, kind, file_path, file_name, file_size, mime_type)
  select v_order.id, 'file', f ->> 'path', coalesce(nullif(btrim(f ->> 'name'), ''), f ->> 'path'),
         nullif(f ->> 'size', '')::bigint, nullif(f ->> 'type', '')
  from jsonb_array_elements(v_files) f;
  insert into public.production_order_materials (order_id, kind, url, label)
  select v_order.id, 'link', btrim(l ->> 'url'), nullif(btrim(coalesce(l ->> 'label', '')), '')
  from jsonb_array_elements(v_links) l;

  insert into public.order_stage_history (order_id, event, to_stage, changed_by)
  values (v_order.id, 'created', 'in-progress', v_me);

  -- The deal card stays where it is: it only gets the mark "sent to production"
  update public.deals set sent_to_production_at = coalesce(sent_to_production_at, now()), updated_at = now() where id = p_deal_id;
  if p_install_date is not null and p_shop <> 'typography' then
    update public.deals set install_date = p_install_date where id = p_deal_id;
  end if;
  -- A new item to mount after the installation was finished: the job is open again, the rest stays in the same job
  if v_order.delivery = 'install' and v_deal.install_status = 'done' then
    update public.deals set install_status = 'to-plan', installer_id = null, install_planned_at = null where id = p_deal_id;
    perform private.log_deal_event(p_deal_id, 'install_status', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
      'Монтаж: добавлено изделие, задача открыта снова');
  end if;
  v_label := case p_shop when 'typography' then 'Типография' when 'wide-format' then 'Широкоформатная печать' else 'Вывески' end;
  perform private.log_deal_event(p_deal_id, 'handoff', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    v_label || case when v_seq > 1 then ' (дозаказ)' else '' end || ': ' || v_name);

  return private.command_store(v_uid, p_request_key, 'send_to_workshop', p_deal_id, jsonb_build_object(
    'order_id', v_order.id, 'deal_id', p_deal_id, 'shop', v_order.shop, 'sequence', v_order.sequence,
    'stage', v_order.stage, 'replayed', false));
end;
$$;

CREATE OR REPLACE FUNCTION "public"."list_installation_jobs"() RETURNS jsonb
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if (select auth.uid()) is null or private.current_sales_id() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not (private.is_sales_staff() or private.is_installer()) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  -- One job per deal and address: the items to mount (not the pickup ones) with their readiness, the notes meant
  -- for the installer and the partial departures. No money.
  return coalesce((
    select jsonb_agg(job order by sort_key, urgent_key, deal_id)
    from (
      select
        d.id as deal_id,
        case coalesce(d.install_status, 'to-plan') when 'to-plan' then 1 when 'planned' then 2 else 3 end as sort_key,
        case when d.install_urgent then 0 else 1 end as urgent_key,
        jsonb_build_object(
          'deal_id', d.id,
          'name', d.name,
          'install_status', coalesce(d.install_status, 'to-plan'),
          'install_address', d.install_address,
          'install_when', d.install_when,
          'install_date', d.install_date,
          'install_time', d.install_time,
          'install_contact_name', d.install_contact_name,
          'install_contact_phone', d.install_contact_phone,
          'installer_id', d.installer_id,
          'installer_name', nullif(btrim(coalesce(i.first_name, '') || ' ' || coalesce(i.last_name, '')), ''),
          'planned_at', d.install_planned_at,
          'urgent', d.install_urgent,
          'urgent_at', d.install_urgent_at,
          'urgent_by', nullif(btrim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')), ''),
          'orders', (
            select coalesce(jsonb_agg(jsonb_build_object(
              'id', o.id, 'shop', o.shop, 'stage', o.stage, 'product_name', o.product_name) order by o.shop, o.sequence), '[]'::jsonb)
            from public.production_orders o where o.deal_id = d.id and o.delivery = 'install'
          ),
          'departures', (
            select coalesce(jsonb_agg(jsonb_build_object(
              'id', x.id, 'order_ids', x.order_ids, 'reason', x.reason, 'created_at', x.created_at,
              'confirmed_by', nullif(btrim(coalesce(cb.first_name, '') || ' ' || coalesce(cb.last_name, '')), '')) order by x.id), '[]'::jsonb)
            from public.install_departures x left join public.sales cb on cb.id = x.confirmed_by
            where x.deal_id = d.id
          ),
          'notes', (
            select coalesce(jsonb_agg(jsonb_build_object(
              'id', n.id, 'order_id', n.order_id, 'shop', o.shop, 'body', n.body, 'files', n.files,
              'author', nullif(btrim(coalesce(a.first_name, '') || ' ' || coalesce(a.last_name, '')), ''),
              'created_at', n.created_at) order by n.id), '[]'::jsonb)
            from public.production_order_notes n
              join public.production_orders o on o.id = n.order_id
              left join public.sales a on a.id = n.author_id
            where o.deal_id = d.id and n.for_installer
          )
        ) as job
      from public.deals d
        left join public.sales i on i.id = d.installer_id
        left join public.sales u on u.id = d.install_urgent_by
      where d.archived_at is null
        and d.stage <> 'lost'
        and exists (select 1 from public.production_orders o where o.deal_id = d.id and o.delivery = 'install')
        and (d.install_status is distinct from 'done' or d.updated_at > now() - interval '14 days')
    ) jobs
  ), '[]'::jsonb);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."deals_stage_summary"() RETURNS jsonb
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object('stage', s.stage, 'count', s.cnt, 'amount', s.amount) order by s.stage), '[]'::jsonb)
  from (
    select d.stage, count(*)::int as cnt, coalesce(sum(d.amount), 0)::bigint as amount
    from public.deals d
    where d.archived_at is null
    group by d.stage
  ) s
$$;

revoke all on function public.send_to_workshop(bigint, text, text, text, date, text, jsonb, jsonb, timestamp with time zone, boolean, text, date) from public, anon;
grant execute on function public.send_to_workshop(bigint, text, text, text, date, text, jsonb, jsonb, timestamp with time zone, boolean, text, date) to authenticated, service_role;
revoke all on function public.set_install_info(bigint, text, text, text, text, date, time without time zone) from public, anon;
grant execute on function public.set_install_info(bigint, text, text, text, text, date, time without time zone) to authenticated, service_role;
revoke all on function public.deals_stage_summary() from public, anon;
grant execute on function public.deals_stage_summary() to authenticated, service_role;
