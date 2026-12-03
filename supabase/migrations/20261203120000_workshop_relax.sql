-- A file is not required when a part is sent to a workshop, the sending asks nothing about the payment (the
-- manager puts the reminder from the payment block), and the sales people may move the task of a workshop too.

CREATE OR REPLACE FUNCTION "private"."apply_payment_reminder"("p_deal_id" bigint, "p_due_at" timestamp with time zone, "p_actor" bigint) RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_deal public.deals%rowtype;
  v_task bigint;
begin
  select * into v_deal from public.deals where id = p_deal_id;
  select t.id into v_task from public.tasks t where t.deal_id = p_deal_id and t.type = 'payment' and t.done_date is null;
  if v_task is null then
    if v_deal.contact_ids is null or array_length(v_deal.contact_ids, 1) is null then
      raise exception 'contact_required' using errcode = 'PT422';
    end if;
    insert into public.tasks (contact_id, deal_id, type, text, due_date, sales_id)
    values (v_deal.contact_ids[1], p_deal_id, 'payment', 'Получить оплату по заказу «' || v_deal.name || '»',
            p_due_at, coalesce(v_deal.sales_id, p_actor));
    perform private.log_deal_event(p_deal_id, 'payment_due', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, p_actor,
      'Задача «Получить оплату» на ' || to_char(p_due_at at time zone 'Europe/Moscow', 'DD.MM.YYYY HH24:MI'));
  else
    update public.tasks set due_date = p_due_at where id = v_task and due_date is distinct from p_due_at;
    if found then
      perform private.log_deal_event(p_deal_id, 'payment_due', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, p_actor,
        'Срок задачи «Получить оплату» изменён на ' || to_char(p_due_at at time zone 'Europe/Moscow', 'DD.MM.YYYY HH24:MI'));
    end if;
  end if;
end;
$$;

-- The manager asks for a reminder to get the payment, or moves its date; the full payment closes it

CREATE OR REPLACE FUNCTION "public"."send_to_workshop"("p_deal_id" bigint, "p_shop" "text", "p_product_name" "text", "p_instructions" "text" DEFAULT NULL::"text", "p_due_date" "date" DEFAULT NULL::"date", "p_one_c_number" "text" DEFAULT NULL::"text", "p_files" "jsonb" DEFAULT '[]'::"jsonb", "p_links" "jsonb" DEFAULT '[]'::"jsonb", "p_payment_due_at" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_reorder" boolean DEFAULT false, "p_request_key" "text" DEFAULT NULL::"text") RETURNS "jsonb"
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

  insert into public.production_orders (deal_id, shop, sequence, product_name, instructions, due_date, one_c_number, customer_name, files_count, links_count, handed_off_by)
  values (p_deal_id, p_shop, v_seq, v_name, v_instructions, p_due_date,
          case when p_shop = 'typography' then v_one_c end, coalesce(v_customer, ''),
          jsonb_array_length(v_files), jsonb_array_length(v_links), v_me)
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
  v_label := case p_shop when 'typography' then 'Типография' when 'wide-format' then 'Широкоформатная печать' else 'Вывески' end;
  perform private.log_deal_event(p_deal_id, 'handoff', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    v_label || case when v_seq > 1 then ' (дозаказ)' else '' end || ': ' || v_name);

  return private.command_store(v_uid, p_request_key, 'send_to_workshop', p_deal_id, jsonb_build_object(
    'order_id', v_order.id, 'deal_id', p_deal_id, 'shop', v_order.shop, 'sequence', v_order.sequence,
    'stage', v_order.stage, 'replayed', false));
end;
$$;

-- Files and links of the deal itself: they can be added at any stage of the pipeline and are kept apart from
-- the materials of the tasks of the workshops (a workshop reads only the materials of its own task)

CREATE OR REPLACE FUNCTION "public"."transition_production_order"("p_order_id" bigint, "p_expected_version" integer, "p_to_stage" "text", "p_request_key" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_me bigint := private.current_sales_id();
  v_order public.production_orders%rowtype;
  v_res jsonb;
  v_manager bigint;
  v_notified boolean := false;
  v_old_stage text;
begin
  if v_uid is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if p_to_stage is null or p_to_stage not in ('in-progress', 'ready') then
    raise exception 'invalid_stage' using errcode = 'PT422';
  end if;

  v_res := private.command_replay(v_uid, p_request_key, 'transition_production_order');
  if v_res is not null then
    return v_res;
  end if;

  select * into v_order from public.production_orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'PT404';
  end if;
  -- the people of the workshop of the task move it; so do the sales people (the workshop may forget to), the owner holds every role
  if not (private.has_shop_role(v_order.shop) or private.is_sales_staff()) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;

  -- Two people dropped the card on the same column: the second one changes nothing and notifies nobody
  if v_order.stage = p_to_stage then
    return private.command_store(v_uid, p_request_key, 'transition_production_order', null, jsonb_build_object(
      'order_id', v_order.id, 'version', v_order.version, 'stage', v_order.stage, 'notified', false, 'replayed', true));
  end if;
  if p_expected_version is null or v_order.version <> p_expected_version then
    raise exception 'order_version_conflict' using errcode = 'PT409';
  end if;

  v_old_stage := v_order.stage;
  update public.production_orders
    set stage = p_to_stage,
        version = version + 1,
        updated_at = now(),
        ready_cycle = case when p_to_stage = 'ready' then ready_cycle + 1 else ready_cycle end,
        ready_at = case when p_to_stage = 'ready' then now() else ready_at end,
        ready_by = case when p_to_stage = 'ready' then v_me else ready_by end
    where id = p_order_id
    returning * into v_order;

  insert into public.order_stage_history (order_id, event, from_stage, to_stage, changed_by)
  values (p_order_id, 'stage', v_old_stage, p_to_stage, v_me);

  -- The notification is created in the same transaction as the transition
  if p_to_stage = 'ready' then
    select d.sales_id into v_manager from public.deals d where d.id = v_order.deal_id;
    -- a manager who moves the task himself needs no notification about it
    if v_manager is not null and v_manager <> v_me then
      insert into public.notification_events (recipient_sales_id, kind, order_id, deal_id, ready_cycle, payload)
      values (v_manager, 'order_ready', v_order.id, v_order.deal_id, v_order.ready_cycle,
              jsonb_build_object('order_number', v_order.deal_id, 'shop', v_order.shop, 'customer_name', v_order.customer_name, 'product_name', v_order.product_name))
      on conflict (order_id, ready_cycle, kind) do nothing;
      v_notified := true;
    end if;
  end if;

  return private.command_store(v_uid, p_request_key, 'transition_production_order', null, jsonb_build_object(
    'order_id', v_order.id, 'version', v_order.version, 'stage', v_order.stage, 'notified', v_notified, 'replayed', false));
end;
$$;

CREATE OR REPLACE FUNCTION "public"."set_payment_reminder"("p_deal_id" bigint, "p_due_at" timestamp with time zone) RETURNS "jsonb"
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
  if not private.is_sales_staff() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if p_due_at is null then
    raise exception 'payment_due_required' using errcode = 'PT422';
  end if;
  select * into v_deal from public.deals where id = p_deal_id for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  perform private.apply_payment_reminder(p_deal_id, p_due_at, v_me);
  return jsonb_build_object('deal_id', p_deal_id);
end;
$$;

revoke all on function private.apply_payment_reminder(bigint, timestamp with time zone, bigint) from public, anon, authenticated;
revoke all on function public.set_payment_reminder(bigint, timestamp with time zone) from public, anon;
grant execute on function public.set_payment_reminder(bigint, timestamp with time zone) to authenticated, service_role;
