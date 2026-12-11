-- Go-live fixes: an office person sees only the colleagues of the office in the dropdown of the responsible people,
-- and a request without a name is called "Заявка №N" (N is the number of the deal) instead of "Клиент".

CREATE OR REPLACE FUNCTION "public"."list_staff_directory"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if (select auth.uid()) is null or private.current_sales_id() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not exists (
    select 1 from public.staff_roles r where r.sales_id = private.current_sales_id()
  ) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'first_name', s.first_name, 'last_name', s.last_name, 'office_id', s.office_id,
      'roles', (select coalesce(jsonb_agg(r.role order by r.role), '[]'::jsonb) from public.staff_roles r where r.sales_id = s.id)
    ) order by s.first_name, s.last_name, s.id)
    from public.sales s
    where not s.disabled and exists (select 1 from public.staff_roles r where r.sales_id = s.id)
      -- a person of one office sees the colleagues of the office only; the people who work for every office see all
      and (private.office_scope() = 0 or s.office_id = private.office_scope())
  ), '[]'::jsonb);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."intake_lead"("p_partner_code" "text", "p_submission_id" "text", "p_name" "text" DEFAULT NULL::"text", "p_contact" "text" DEFAULT NULL::"text", "p_description" "text" DEFAULT NULL::"text", "p_utm" "jsonb" DEFAULT NULL::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_partner public.lead_partners%rowtype;
  v_key text := btrim(coalesce(p_submission_id, ''));
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_contact text := nullif(btrim(coalesce(p_contact, '')), '');
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_utm jsonb;
  v_deal_id bigint;
  v_contact_id bigint;
  v_email jsonb := '[]'::jsonb;
  v_phone jsonb := '[]'::jsonb;
  v_other text;
  v_title text;
  v_k text;
  v_number bigint;
begin
  select * into v_partner from public.lead_partners p where p.code = p_partner_code and p.is_active;
  if not found then
    raise exception 'partner_not_found' using errcode = 'PT404';
  end if;
  if length(v_key) not between 8 and 100 then
    raise exception 'invalid_submission_id' using errcode = 'PT422';
  end if;
  if v_contact is null then
    raise exception 'contact_required' using errcode = 'PT422';
  end if;
  if length(coalesce(v_name, '')) > 120 or length(v_contact) > 200 or length(coalesce(v_desc, '')) > 4000 then
    raise exception 'text_too_long' using errcode = 'PT422';
  end if;

  -- only the usual UTM labels are kept, as short strings
  if p_utm is not null and jsonb_typeof(p_utm) = 'object' then
    v_utm := '{}'::jsonb;
    foreach v_k in array array['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] loop
      if jsonb_typeof(p_utm -> v_k) = 'string' and length(p_utm ->> v_k) between 1 and 200 then
        v_utm := v_utm || jsonb_build_object(v_k, p_utm ->> v_k);
      end if;
    end loop;
    if v_utm = '{}'::jsonb then
      v_utm := null;
    end if;
  end if;

  -- a repeated submission with the same id is the same lead
  perform pg_advisory_xact_lock(hashtextextended('intake:' || v_partner.id || ':' || v_key, 0));
  select d.id into v_deal_id from public.deals d where d.partner_id = v_partner.id and d.intake_key = v_key;
  if found then
    return jsonb_build_object('deal_id', v_deal_id, 'duplicate', true);
  end if;

  if v_contact ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    v_email := jsonb_build_array(jsonb_build_object('email', lower(v_contact), 'type', 'Work'));
  elsif v_contact ~ '^[0-9+()[:space:].-]{6,}$' then
    v_phone := jsonb_build_array(jsonb_build_object('number', v_contact, 'type', 'Work'));
  else
    v_other := v_contact;
  end if;

  -- the number of the deal is known before it is created: a request without a name is called by it
  v_number := nextval(pg_get_serial_sequence('public.deals', 'id'));

  insert into public.contacts (first_name, last_name, email_jsonb, phone_jsonb, background, first_seen, last_seen, status, office_id)
  values (coalesce(v_name, 'Заявка №' || v_number), '', v_email, v_phone,
    case when v_other is null then null else 'Контакт из формы: ' || v_other end, now(), now(), 'cold', v_partner.office_id)
  returning id into v_contact_id;

  v_title := case
    when v_desc is null then 'Заявка №' || v_number
    when length(v_desc) > 60 then left(v_desc, 57) || '...'
    else v_desc end;

  perform set_config('crm.keep_unassigned', 'on', true);
  insert into public.deals (id, name, contact_ids, stage, description, source, received_at, first_response_due_at, sales_id, index, partner_id, intake_key, utm, office_id)
  values (
    v_number,
    v_title,
    array[v_contact_id],
    'opportunity',
    v_desc,
    v_partner.source,
    now(),
    private.compute_first_response_due(now()),
    null,
    (select coalesce(max(d.index), -1) + 1 from public.deals d where d.stage = 'opportunity' and d.archived_at is null),
    v_partner.id,
    v_key,
    v_utm,
    v_partner.office_id
  )
  returning id into v_deal_id;
  perform set_config('crm.keep_unassigned', 'off', true);

  perform private.log_deal_event(v_deal_id, 'created', null, 'opportunity', null, null, null, 'Заявка из формы: ' || v_partner.name);

  return jsonb_build_object('deal_id', v_deal_id, 'contact_id', v_contact_id, 'duplicate', false);
end;
$$;

revoke all on function public.intake_lead(text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.intake_lead(text, text, text, text, text, jsonb) to service_role;
