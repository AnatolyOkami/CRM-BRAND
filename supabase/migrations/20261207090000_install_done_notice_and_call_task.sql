-- The responsible manager gets a message on the screen when the installer finishes the installation, and the
-- automatic first call task comes due a day after the deal was taken to work.

alter table public.notification_events drop constraint notification_events_kind_check;
alter table public.notification_events
    add constraint notification_events_kind_check check (kind in ('order_ready', 'design_ready', 'install_done'));

CREATE OR REPLACE FUNCTION "private"."apply_claim"("p_deal_id" bigint, "p_owner" bigint, "p_actor" bigint, "p_event" "text") RETURNS bigint
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_deal public.deals%rowtype;
  v_contact_id bigint;
  v_task_id bigint;
begin
  select * into v_deal from public.deals where id = p_deal_id;

  update public.deals
    set sales_id = p_owner,
        stage = 'processing',
        updated_at = now(),
        index = (select coalesce(max(d.index), -1) + 1 from public.deals d where d.stage = 'processing' and d.archived_at is null)
    where id = p_deal_id;

  perform private.log_deal_event(p_deal_id, p_event, v_deal.stage, 'processing', v_deal.sales_id, p_owner, p_actor, null);

  v_contact_id := v_deal.contact_ids[1];
  if v_contact_id is null then
    return null;
  end if;

  insert into public.tasks (contact_id, deal_id, type, text, due_date, sales_id)
  values (
    v_contact_id,
    p_deal_id,
    'first-contact',
    'Первый контакт по заявке «' || v_deal.name || '»',
    -- the automatic call comes due a day after the deal was taken; the first-response mark of the deal is separate
    now() + interval '24 hours',
    p_owner
  )
  on conflict (deal_id) where type = 'first-contact' and deal_id is not null
  do update set sales_id = excluded.sales_id where public.tasks.done_date is null
  returning id into v_task_id;

  return v_task_id;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."set_install_status"("p_deal_id" bigint, "p_status" "text", "p_planned_at" timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS jsonb
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
  v_sales boolean := private.is_sales_staff();
  v_current text;
begin
  if (select auth.uid()) is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not (v_sales or private.is_installer()) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if p_status is null or p_status not in ('to-plan', 'planned', 'done') then
    raise exception 'invalid_status' using errcode = 'PT422';
  end if;

  select * into v_deal from public.deals where id = p_deal_id for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  -- Only the items to mount make a job: the pickup tasks never reach the installer
  if not exists (select 1 from public.production_orders o where o.deal_id = p_deal_id and o.delivery = 'install') then
    raise exception 'not_in_production' using errcode = 'PT422';
  end if;
  v_current := coalesce(v_deal.install_status, 'to-plan');
  if v_current = p_status then
    return jsonb_build_object('deal_id', p_deal_id, 'install_status', v_current, 'replayed', true);
  end if;

  if p_status = 'planned' then
    if v_current = 'planned' and v_deal.installer_id is distinct from v_me and not v_sales then
      raise exception 'already_taken' using errcode = 'PT409';
    end if;
    -- The date may be planned in advance, but the job is taken when the first item is ready
    if not exists (select 1 from public.production_orders o where o.deal_id = p_deal_id and o.delivery = 'install' and o.stage = 'ready') then
      raise exception 'nothing_ready_for_install' using errcode = 'PT422';
    end if;
    update public.deals
      set install_status = 'planned',
          installer_id = case when private.is_installer() then v_me else installer_id end,
          install_planned_at = coalesce(p_planned_at, install_planned_at),
          updated_at = now()
      where id = p_deal_id;
  elsif p_status = 'done' then
    if v_current <> 'planned' then
      raise exception 'install_not_planned' using errcode = 'PT422';
    end if;
    if v_deal.installer_id is distinct from v_me and not v_sales then
      raise exception 'not_your_job' using errcode = 'PT403';
    end if;
    -- The full installation is done when every item of the kit is ready; a partial departure never finishes the job
    if exists (select 1 from public.production_orders o where o.deal_id = p_deal_id and o.delivery = 'install' and o.stage <> 'ready') then
      raise exception 'install_items_not_ready' using errcode = 'PT422';
    end if;
    update public.deals set install_status = 'done', updated_at = now() where id = p_deal_id;
    -- The responsible manager sees on the screen that the installation is done
    if v_deal.sales_id is not null and v_deal.sales_id <> v_me then
      insert into public.notification_events (recipient_sales_id, kind, order_id, deal_id, ready_cycle, payload)
      values (v_deal.sales_id, 'install_done', null, p_deal_id, 0,
              jsonb_build_object('order_number', p_deal_id, 'deal_name', v_deal.name));
    end if;
  else
    -- back to "to plan": the installer who took it or the sales people
    if v_deal.installer_id is distinct from v_me and not v_sales then
      raise exception 'not_your_job' using errcode = 'PT403';
    end if;
    update public.deals
      set install_status = 'to-plan', installer_id = null, install_planned_at = null, updated_at = now()
      where id = p_deal_id;
  end if;

  perform private.log_deal_event(p_deal_id, 'install_status', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    case p_status
      when 'planned' then 'Монтаж: взят в работу' || coalesce(' на ' || to_char(p_planned_at at time zone 'Europe/Moscow', 'DD.MM.YYYY HH24:MI'), '')
      when 'done' then 'Монтаж: выполнен'
      else 'Монтаж: к планированию' end);
  return jsonb_build_object('deal_id', p_deal_id, 'install_status', p_status, 'replayed', false);
end;
$$;
