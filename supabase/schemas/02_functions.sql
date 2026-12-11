--
-- Functions
-- This file declares all PL/pgSQL functions in the public schema.
--

CREATE OR REPLACE FUNCTION "public"."cleanup_note_attachments"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
    DECLARE
      payload jsonb;
      request_headers jsonb;
      auth_header text;
    BEGIN
      request_headers := coalesce(
        nullif(current_setting('request.headers', true), '')::jsonb,
        '{}'::jsonb
      );
      auth_header := request_headers ->> 'authorization';

      IF auth_header IS NULL OR auth_header = '' THEN
        IF TG_OP = 'DELETE' THEN
          RETURN OLD;
        END IF;

        RETURN NEW;
      END IF;

      payload := jsonb_build_object(
        'old_record', OLD,
        'record', NEW,
        'type', TG_OP
      );

      PERFORM net.http_post(
        url := public.get_note_attachments_function_url(),
        body := payload,
        params := '{}'::jsonb,
        headers := jsonb_build_object(
          'Content-Type',
          'application/json',
          'Authorization',
          auth_header
        ),
        timeout_milliseconds := 10000
      );

      IF TG_OP = 'DELETE' THEN
        RETURN OLD;
      END IF;

      RETURN NEW;
    END;
    $$;

CREATE OR REPLACE FUNCTION "public"."get_avatar_for_email"("email" "text") RETURNS "text"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare email_hash text;
declare gravatar_url text;
declare gravatar_status int8;
declare email_domain text;
declare favicon_url text;
declare domain_status int8;

begin
    -- Try to fetch a gravatar image
    email_hash = encode(extensions.digest(email, 'sha256'), 'hex');
    gravatar_url = concat('https://www.gravatar.com/avatar/', email_hash, '?d=404');

    select status from extensions.http_get(gravatar_url) into gravatar_status;

    if gravatar_status = 200 then
        return gravatar_url;
    end if;

    -- Fallback to email's domain favicon if not excluded
    email_domain = split_part(email, '@', 2);
    return get_domain_favicon(email_domain);
exception
    when others then
        return 'ERROR';
end;
$$;

CREATE OR REPLACE FUNCTION "public"."get_domain_favicon"("domain_name" "text") RETURNS "text"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare domain_status int8;
declare domain_host text;
declare favicon_url text;

begin
    if exists (select from favicons_excluded_domains as fav where fav.domain = domain_name) then
        return null;
    end if;

    domain_host = (regexp_matches(domain_name, '^(?:https?:\/\/)?(?:[^@\/\n]+@)?(?:www\.)?([^:\/?\n]+)', 'i'))[1];
    if domain_host is null then
        return null;
    end if;

    -- Try the favicon.ico of the domain first
    favicon_url = concat('https://', domain_host, '/favicon.ico');
    begin
        perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '5000');
        select status from extensions.http_get(favicon_url) into domain_status;

        if domain_status = 200 then
            return favicon_url;
        end if;
    exception
        when others then
            null;
    end;

    -- Fallback to favicon.show
    return concat('https://favicon.show/', domain_host);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."get_note_attachments_function_url"() RETURNS "text"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
    DECLARE
      issuer text;
      function_url text;
    BEGIN
      issuer := coalesce(
        nullif(current_setting('request.jwt.claim.iss', true), ''),
        (
          coalesce(
            nullif(current_setting('request.jwt.claims', true), ''),
            '{}'
          )::jsonb ->> 'iss'
        )
      );
      issuer := nullif(issuer, '');
      IF issuer IS NOT NULL THEN
        issuer := rtrim(issuer, '/');
        IF right(issuer, 8) = '/auth/v1' THEN
          function_url :=
            left(issuer, length(issuer) - 8) || '/functions/v1/delete_note_attachments';

          IF function_url LIKE 'http://127.0.0.1:%' THEN
            RETURN replace(
              function_url,
              'http://127.0.0.1:',
              'http://host.docker.internal:'
            );
          END IF;

          IF function_url LIKE 'http://localhost:%' THEN
            RETURN replace(
              function_url,
              'http://localhost:',
              'http://host.docker.internal:'
            );
          END IF;

          RETURN function_url;
        END IF;
      END IF;

      RETURN 'http://host.docker.internal:54321/functions/v1/delete_note_attachments';
    END;
    $$;

CREATE OR REPLACE FUNCTION "public"."get_user_id_by_email"("email" "text") RETURNS TABLE("id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $_$
BEGIN
  RETURN QUERY SELECT au.id FROM auth.users au WHERE au.email = $1;
END;
$_$;

CREATE OR REPLACE FUNCTION "public"."handle_company_saved"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
declare company_logo text;

begin
    if new.logo is not null then
        return new;
    end if;

    company_logo = get_domain_favicon(new.website);
    if company_logo is null then
        return new;
    end if;

    new.logo = concat('{"src":"', company_logo, '","title":"Company favicon"}');
    return new;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."handle_contact_note_created_or_updated"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  update public.contacts set last_seen = new.date where contacts.id = new.contact_id and contacts.last_seen < new.date;
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."handle_contact_saved"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$declare contact_avatar text;
declare emails_length int8;
declare item jsonb;

begin
    if new.avatar is not null then
        return new;
    end if;

    if tg_op = 'UPDATE' and new.email_jsonb is not distinct from old.email_jsonb then
        return new;
    end if;

    select coalesce(jsonb_array_length(new.email_jsonb), 0) into emails_length;

    if emails_length = 0 then
        return new;
    end if;

    for item in select jsonb_array_elements(new.email_jsonb)
    loop
        select public.get_avatar_for_email(item->>'email') into contact_avatar;
        if (contact_avatar is not null) then
            exit;
        end if;
    end loop;

    if contact_avatar is null then
        return new;
    end if;

    new.avatar = concat('{"src":"', contact_avatar, '"}');
    return new;
end;$$;

CREATE OR REPLACE FUNCTION "public"."handle_new_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  sales_count int;
begin
  select count(id) into sales_count
  from public.sales;

  delete from public.user_invitations where user_id = new.id;
  if sales_count > 0 and not found and not new.is_sso_user then
    raise exception 'Sign up is not allowed';
  end if;

  insert into public.sales (first_name, last_name, email, user_id, administrator)
  values (
    coalesce(new.raw_user_meta_data ->> 'first_name', new.raw_user_meta_data -> 'custom_claims' ->> 'first_name', 'Pending'),
    coalesce(new.raw_user_meta_data ->> 'last_name', new.raw_user_meta_data -> 'custom_claims' ->> 'last_name', 'Pending'),
    new.email,
    new.id,
    case when sales_count > 0 then FALSE else TRUE end
  );

  -- The very first account bootstraps the company: it becomes the owner, who holds every role.
  -- Everybody else has no business role until an administrator assigns one.
  if sales_count = 0 then
    insert into public.staff_roles (sales_id, role)
    select s.id, r.role
    from public.sales s, (values ('owner')) as r(role)
    where s.user_id = new.id;
  end if;
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."handle_tag_deleted"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  update public.contacts set tags = array_remove(tags, old.id) where tags @> array[old.id];
  return old;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."handle_update_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  update public.sales
  set
    first_name = coalesce(new.raw_user_meta_data ->> 'first_name', new.raw_user_meta_data -> 'custom_claims' ->> 'first_name', 'Pending'),
    last_name = coalesce(new.raw_user_meta_data ->> 'last_name', new.raw_user_meta_data -> 'custom_claims' ->> 'last_name', 'Pending'),
    email = new.email
  where user_id = new.id;

  return new;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."is_admin"() RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  return exists (
    select 1 from public.sales where user_id = auth.uid() and administrator = true
  );
end;
$$;

CREATE OR REPLACE FUNCTION "public"."merge_contacts"("loser_id" bigint, "winner_id" bigint) RETURNS bigint
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
DECLARE
  winner_contact contacts%ROWTYPE;
  loser_contact contacts%ROWTYPE;
  deal_record RECORD;
  merged_emails jsonb;
  merged_phones jsonb;
  merged_tags bigint[];
  winner_emails jsonb;
  loser_emails jsonb;
  winner_phones jsonb;
  loser_phones jsonb;
  email_map jsonb;
  phone_map jsonb;
BEGIN
  -- Fetch both contacts
  SELECT * INTO winner_contact FROM contacts WHERE id = winner_id;
  SELECT * INTO loser_contact FROM contacts WHERE id = loser_id;

  IF winner_contact IS NULL OR loser_contact IS NULL THEN
    RAISE EXCEPTION 'Contact not found';
  END IF;

  -- 1. Reassign tasks from loser to winner
  UPDATE tasks SET contact_id = winner_id WHERE contact_id = loser_id;

  -- 2. Reassign contact notes from loser to winner
  UPDATE contact_notes SET contact_id = winner_id WHERE contact_id = loser_id;

  -- 3. Update deals - replace loser with winner in contact_ids array
  FOR deal_record IN
    SELECT id, contact_ids
    FROM deals
    WHERE contact_ids @> ARRAY[loser_id]
  LOOP
    UPDATE deals
    SET contact_ids = (
      SELECT ARRAY(
        SELECT DISTINCT unnest(
          array_remove(deal_record.contact_ids, loser_id) || ARRAY[winner_id]
        )
      )
    )
    WHERE id = deal_record.id;
  END LOOP;

  -- 4. Merge contact data

  -- Get email arrays
  winner_emails := COALESCE(winner_contact.email_jsonb, '[]'::jsonb);
  loser_emails := COALESCE(loser_contact.email_jsonb, '[]'::jsonb);

  -- Merge emails with deduplication by email address
  -- Build a map of email -> email object, then convert back to array
  email_map := '{}'::jsonb;

  -- Add winner emails to map
  IF jsonb_array_length(winner_emails) > 0 THEN
    FOR i IN 0..jsonb_array_length(winner_emails)-1 LOOP
      email_map := email_map || jsonb_build_object(
        winner_emails->i->>'email',
        winner_emails->i
      );
    END LOOP;
  END IF;

  -- Add loser emails to map (won't overwrite existing keys)
  IF jsonb_array_length(loser_emails) > 0 THEN
    FOR i IN 0..jsonb_array_length(loser_emails)-1 LOOP
      IF NOT email_map ? (loser_emails->i->>'email') THEN
        email_map := email_map || jsonb_build_object(
          loser_emails->i->>'email',
          loser_emails->i
        );
      END IF;
    END LOOP;
  END IF;

  -- Convert map back to array
  merged_emails := (SELECT jsonb_agg(value) FROM jsonb_each(email_map));
  merged_emails := COALESCE(merged_emails, '[]'::jsonb);

  -- Get phone arrays
  winner_phones := COALESCE(winner_contact.phone_jsonb, '[]'::jsonb);
  loser_phones := COALESCE(loser_contact.phone_jsonb, '[]'::jsonb);

  -- Merge phones with deduplication by number
  phone_map := '{}'::jsonb;

  -- Add winner phones to map
  IF jsonb_array_length(winner_phones) > 0 THEN
    FOR i IN 0..jsonb_array_length(winner_phones)-1 LOOP
      phone_map := phone_map || jsonb_build_object(
        winner_phones->i->>'number',
        winner_phones->i
      );
    END LOOP;
  END IF;

  -- Add loser phones to map (won't overwrite existing keys)
  IF jsonb_array_length(loser_phones) > 0 THEN
    FOR i IN 0..jsonb_array_length(loser_phones)-1 LOOP
      IF NOT phone_map ? (loser_phones->i->>'number') THEN
        phone_map := phone_map || jsonb_build_object(
          loser_phones->i->>'number',
          loser_phones->i
        );
      END IF;
    END LOOP;
  END IF;

  -- Convert map back to array
  merged_phones := (SELECT jsonb_agg(value) FROM jsonb_each(phone_map));
  merged_phones := COALESCE(merged_phones, '[]'::jsonb);

  -- Merge tags (remove duplicates)
  merged_tags := ARRAY(
    SELECT DISTINCT unnest(
      COALESCE(winner_contact.tags, ARRAY[]::bigint[]) ||
      COALESCE(loser_contact.tags, ARRAY[]::bigint[])
    )
  );

  -- 5. Update winner with merged data
  UPDATE contacts SET
    avatar = COALESCE(winner_contact.avatar, loser_contact.avatar),
    gender = COALESCE(winner_contact.gender, loser_contact.gender),
    first_name = COALESCE(winner_contact.first_name, loser_contact.first_name),
    last_name = COALESCE(winner_contact.last_name, loser_contact.last_name),
    title = COALESCE(winner_contact.title, loser_contact.title),
    company_id = COALESCE(winner_contact.company_id, loser_contact.company_id),
    email_jsonb = merged_emails,
    phone_jsonb = merged_phones,
    linkedin_url = COALESCE(winner_contact.linkedin_url, loser_contact.linkedin_url),
    background = COALESCE(winner_contact.background, loser_contact.background),
    has_newsletter = COALESCE(winner_contact.has_newsletter, loser_contact.has_newsletter),
    first_seen = LEAST(COALESCE(winner_contact.first_seen, loser_contact.first_seen), COALESCE(loser_contact.first_seen, winner_contact.first_seen)),
    last_seen = GREATEST(COALESCE(winner_contact.last_seen, loser_contact.last_seen), COALESCE(loser_contact.last_seen, winner_contact.last_seen)),
    sales_id = COALESCE(winner_contact.sales_id, loser_contact.sales_id),
    tags = merged_tags
  WHERE id = winner_id;

  -- 6. Delete loser contact
  DELETE FROM contacts WHERE id = loser_id;

  RETURN winner_id;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."lowercase_email_jsonb"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF NEW.email_jsonb IS NOT NULL THEN
    NEW.email_jsonb = COALESCE((
      SELECT jsonb_agg(
        jsonb_set(elem, '{email}', to_jsonb(LOWER(elem->>'email')))
      )
      FROM jsonb_array_elements(NEW.email_jsonb) AS elem
    ), '[]'::jsonb);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."set_sales_id_default"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
BEGIN
  -- The deal commands set crm.keep_unassigned to create a deal without owner
  IF NEW.sales_id IS NULL AND coalesce(current_setting('crm.keep_unassigned', true), '') <> 'on' THEN
    SELECT id INTO NEW.sales_id FROM sales WHERE user_id = auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

--
-- Roles and deal commands (sales workflow)
--
-- Error contract of the commands: SQLSTATE PT<http status> (PostgREST turns it into that HTTP status)
-- and a machine readable message such as deal_already_assigned, deal_version_conflict, claim_required.
--

CREATE OR REPLACE FUNCTION "private"."current_sales_id"() RETURNS bigint
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select s.id from public.sales s where s.user_id = (select auth.uid()) and not s.disabled
$$;

CREATE OR REPLACE FUNCTION "private"."has_role"("p_role" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select exists (
    select 1
    from public.staff_roles r
    join public.sales s on s.id = r.sales_id
    where s.user_id = (select auth.uid()) and not s.disabled and r.role in (p_role, 'owner')
  )
$$;

CREATE OR REPLACE FUNCTION "private"."is_sales_head"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select private.has_role('office_head')
$$;

CREATE OR REPLACE FUNCTION "private"."is_sales_staff"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select private.has_role('manager') or private.has_role('office_head')
$$;

CREATE OR REPLACE FUNCTION "private"."is_designer"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select private.has_role('designer')
$$;

CREATE OR REPLACE FUNCTION "private"."is_installer"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select private.has_role('installer')
$$;

-- The office of the signed-in person: 0 for somebody who works for every office (the owner, the administrator,
-- the workshops and the installers), the office id for the people of one office, null when nobody is signed in
CREATE OR REPLACE FUNCTION "private"."office_scope"() RETURNS bigint
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(s.office_id, 0) from public.sales s where s.user_id = (select auth.uid()) and not s.disabled
$$;

CREATE OR REPLACE FUNCTION "private"."can_access_office"("p_office_id" bigint) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce((select s.office_id is null or s.office_id = p_office_id
                   from public.sales s where s.user_id = (select auth.uid()) and not s.disabled), false)
$$;

-- A person of one office creates data for that office only; the others (and the service role) name the office
CREATE OR REPLACE FUNCTION "public"."set_office_default"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_scope bigint := private.office_scope();
begin
  if v_scope is not null and v_scope > 0 then
    new.office_id := v_scope;
  end if;
  return new;
end;
$$;

-- Moment of the first reply deadline: first_response_minutes of working time after p_received
CREATE OR REPLACE FUNCTION "private"."compute_first_response_due"("p_received" timestamp with time zone) RETURNS timestamp with time zone
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO ''
    AS $$
declare
  v_tz text := 'Europe/Moscow';
  v_days smallint[] := '{1,2,3,4,5}';
  v_start time := '09:00';
  v_end time := '18:00';
  v_minutes integer := 30;
  v_local timestamp;
  v_remaining interval;
  v_day_start timestamp;
  v_day_end timestamp;
  v_available interval;
  i integer := 0;
begin
  select b.timezone, b.work_days, b.work_start, b.work_end, b.first_response_minutes
    into v_tz, v_days, v_start, v_end, v_minutes
  from public.business_settings b
  where b.id = 1;
  if not found then
    v_tz := 'Europe/Moscow'; v_days := '{1,2,3,4,5}'; v_start := '09:00'; v_end := '18:00'; v_minutes := 30;
  end if;

  v_local := p_received at time zone v_tz;
  v_remaining := make_interval(mins => v_minutes);

  while i < 60 loop
    if extract(isodow from v_local)::smallint = any (v_days) then
      v_day_start := date_trunc('day', v_local) + v_start;
      v_day_end := date_trunc('day', v_local) + v_end;
      if v_local < v_day_start then
        v_local := v_day_start;
      end if;
      if v_local < v_day_end then
        v_available := v_day_end - v_local;
        if v_remaining <= v_available then
          return (v_local + v_remaining) at time zone v_tz;
        end if;
        v_remaining := v_remaining - v_available;
      end if;
    end if;
    v_local := date_trunc('day', v_local) + interval '1 day';
    i := i + 1;
  end loop;

  return p_received + make_interval(mins => v_minutes);
end;
$$;

-- Serializes identical request keys of one user, then returns the stored result of a finished command
CREATE OR REPLACE FUNCTION "private"."command_replay"("p_user" "uuid", "p_key" "text", "p_command" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_row private.deal_commands%rowtype;
begin
  if p_key is null then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_key, 0));
  select * into v_row from private.deal_commands c where c.user_id = p_user and c.request_key = p_key;
  if not found then
    return null;
  end if;
  if v_row.command <> p_command then
    raise exception 'request_key_reused' using errcode = 'PT409';
  end if;
  return v_row.result || jsonb_build_object('replayed', true);
end;
$$;

CREATE OR REPLACE FUNCTION "private"."command_store"("p_user" "uuid", "p_key" "text", "p_command" "text", "p_deal_id" bigint, "p_result" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if p_key is not null then
    insert into private.deal_commands (user_id, request_key, command, deal_id, result)
    values (p_user, p_key, p_command, p_deal_id, p_result)
    on conflict do nothing;
  end if;
  return p_result;
end;
$$;

CREATE OR REPLACE FUNCTION "private"."log_deal_event"("p_deal_id" bigint, "p_event" "text", "p_from_stage" "text", "p_to_stage" "text", "p_from_sales_id" bigint, "p_to_sales_id" bigint, "p_actor" bigint, "p_reason" "text") RETURNS "void"
    LANGUAGE "sql"
    SET "search_path" TO ''
    AS $$
  insert into public.deal_stage_history (deal_id, event, from_stage, to_stage, from_sales_id, to_sales_id, changed_by, reason)
  values (p_deal_id, p_event, p_from_stage, p_to_stage, p_from_sales_id, p_to_sales_id, p_actor, p_reason)
$$;

-- Gives an unassigned deal to p_owner, moves it to "processing" and creates the first-contact task, due in 24 hours
CREATE OR REPLACE FUNCTION "private"."apply_claim"("p_deal_id" bigint, "p_owner" bigint, "p_actor" bigint, "p_event" "text") RETURNS bigint
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_deal public.deals%rowtype;
  v_contact_id bigint;
  v_task_id bigint;
begin
  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id);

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

-- Guards the system columns of deals against direct writes through the Data API.
-- The commands run as the function owner, service_role is used by the server side intake.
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
     or new.office_id is distinct from old.office_id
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

CREATE OR REPLACE FUNCTION "public"."claim_deal"("p_deal_id" bigint, "p_expected_version" integer DEFAULT NULL::integer, "p_request_key" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
  v_res jsonb;
  v_task_id bigint;
begin
  if v_uid is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not private.is_sales_staff() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;

  v_res := private.command_replay(v_uid, p_request_key, 'claim_deal');
  if v_res is not null then
    return v_res;
  end if;

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;

  if v_deal.sales_id = v_me then
    -- the same person pressed the button twice: the answer is the same
    select t.id into v_task_id from public.tasks t where t.deal_id = p_deal_id and t.type = 'first-contact';
    return private.command_store(v_uid, p_request_key, 'claim_deal', p_deal_id, jsonb_build_object(
      'deal_id', v_deal.id, 'version', v_deal.version, 'stage', v_deal.stage, 'sales_id', v_deal.sales_id,
      'task_id', v_task_id, 'replayed', true));
  end if;
  if v_deal.sales_id is not null then
    raise exception 'deal_already_assigned' using errcode = 'PT409', hint = 'Another manager took this deal first';
  end if;
  if p_expected_version is not null and v_deal.version <> p_expected_version then
    raise exception 'deal_version_conflict' using errcode = 'PT409';
  end if;
  if v_deal.stage <> 'opportunity' then
    raise exception 'deal_not_claimable' using errcode = 'PT422';
  end if;

  v_task_id := private.apply_claim(p_deal_id, v_me, v_me, 'claimed');

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id);
  return private.command_store(v_uid, p_request_key, 'claim_deal', p_deal_id, jsonb_build_object(
    'deal_id', v_deal.id, 'version', v_deal.version, 'stage', v_deal.stage, 'sales_id', v_deal.sales_id,
    'task_id', v_task_id, 'replayed', false));
end;
$$;

CREATE OR REPLACE FUNCTION "public"."transition_deal"("p_deal_id" bigint, "p_expected_version" integer, "p_to_stage" "text", "p_before_deal_id" bigint DEFAULT NULL::bigint, "p_reason" "text" DEFAULT NULL::"text", "p_request_key" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_me bigint := private.current_sales_id();
  v_head boolean;
  v_deal public.deals%rowtype;
  v_res jsonb;
  v_ids bigint[];
  v_new_ids bigint[];
  v_pos integer;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_designer boolean;
  v_design text[] := array['design-task', 'design-in-progress', 'design-ready', 'approval', 'approved'];
begin
  if v_uid is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  -- A designer moves a deal inside the design stages and between them and the order; the sales people move it anywhere
  v_designer := not private.is_sales_staff() and private.is_designer();
  if not (private.is_sales_staff() or v_designer) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  v_head := private.is_sales_head();

  -- The retired stages (sent-to-production, proposal-sent, delayed, to-contact, contacted, in-work, in-negociation, contract-signed) are never entered again
  if p_to_stage is null or p_to_stage not in ('opportunity', 'processing', 'order', 'design-task', 'design-in-progress', 'design-ready', 'approval', 'approved', 'won', 'lost') then
    raise exception 'invalid_stage' using errcode = 'PT422';
  end if;

  v_res := private.command_replay(v_uid, p_request_key, 'transition_deal');
  if v_res is not null then
    return v_res;
  end if;

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  if v_designer and not ((v_deal.stage = any (v_design) or v_deal.stage = 'order') and (p_to_stage = any (v_design) or p_to_stage = 'order')) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  -- Every manager works with the deals of colleagues: moving a deal never changes its owner
  if p_expected_version is null or v_deal.version <> p_expected_version then
    raise exception 'deal_version_conflict' using errcode = 'PT409';
  end if;

  -- The handoff to production has its own command and does not move the card.
  -- A deal is finished when the workshops have finished all their tasks
  if p_to_stage = 'won' and v_deal.stage <> 'won' then
    if not exists (select 1 from public.production_orders o where o.deal_id = p_deal_id)
       or exists (select 1 from public.production_orders o where o.deal_id = p_deal_id and o.stage <> 'ready') then
      raise exception 'won_requires_ready_order' using errcode = 'PT422',
        hint = 'A deal becomes won after its production order is ready';
    end if;
    -- The order is paid in full
    if v_deal.amount is null
       or coalesce((select sum(case when dp.kind = 'refund' then - dp.amount else dp.amount end)
                    from public.deal_payments dp where dp.deal_id = p_deal_id), 0) < v_deal.amount then
      raise exception 'won_requires_full_payment' using errcode = 'PT422',
        hint = 'The deal needs an amount and the full payment';
    end if;
    -- What is mounted is mounted, what is picked up is handed over
    if exists (select 1 from public.production_orders o where o.deal_id = p_deal_id and o.delivery = 'install')
       and v_deal.install_status is distinct from 'done' then
      raise exception 'won_requires_installation' using errcode = 'PT422',
        hint = 'The installation is not finished';
    end if;
    if exists (select 1 from public.production_orders o where o.deal_id = p_deal_id and o.delivery = 'pickup' and o.handed_over_at is null) then
      raise exception 'won_requires_handover' using errcode = 'PT422',
        hint = 'A pickup task is not handed over yet';
    end if;
  end if;
  if v_deal.stage = 'won' and p_to_stage <> 'won' then
    raise exception 'won_is_final' using errcode = 'PT422';
  end if;
  if v_deal.stage = 'lost' and p_to_stage <> 'lost' and not v_head then
    raise exception 'only_head_reopens_lost' using errcode = 'PT403';
  end if;
  if p_to_stage = 'lost' and v_deal.stage <> 'lost' and v_reason is null then
    raise exception 'reason_required' using errcode = 'PT422';
  end if;
  if v_deal.sales_id is null and p_to_stage <> 'opportunity' then
    raise exception 'claim_required' using errcode = 'PT422', hint = 'Take the deal with claim_deal first';
  end if;
  if v_deal.sales_id is not null and p_to_stage = 'opportunity' then
    raise exception 'use_release' using errcode = 'PT422', hint = 'Return the deal to the queue with assign_deal';
  end if;

  -- one move at a time per column keeps the order consistent
  perform pg_advisory_xact_lock(hashtextextended('deal_stage:' || p_to_stage, 0));

  update public.deals
    set stage = p_to_stage,
        updated_at = now(),
        -- the designer who takes the design task stays on the card
        designer_id = case when p_to_stage = 'design-in-progress' and v_designer then v_me else designer_id end,
        lost_reason = case
          when p_to_stage = 'lost' and v_deal.stage <> 'lost' then v_reason
          when v_deal.stage = 'lost' and p_to_stage <> 'lost' then null
          else lost_reason end
    where id = p_deal_id;

  select coalesce(array_agg(d.id order by d.index nulls last, d.id), '{}'::bigint[]) into v_ids
  from public.deals d
  where d.stage = p_to_stage and d.archived_at is null and d.id <> p_deal_id;

  v_pos := case when p_before_deal_id is null then null else array_position(v_ids, p_before_deal_id) end;
  if v_pos is null then
    v_new_ids := v_ids || p_deal_id;
  else
    v_new_ids := v_ids[1:v_pos - 1] || p_deal_id || v_ids[v_pos:array_length(v_ids, 1)];
  end if;

  update public.deals d
    set index = o.ord - 1
    from unnest(v_new_ids) with ordinality as o(id, ord)
    where d.id = o.id and d.index is distinct from (o.ord - 1)::smallint;

  if v_deal.stage <> p_to_stage then
    perform private.log_deal_event(p_deal_id, 'stage', v_deal.stage, p_to_stage, v_deal.sales_id, v_deal.sales_id, v_me, v_reason);
    -- The responsible manager sees that the layout is ready
    if p_to_stage = 'design-ready' and v_deal.sales_id is not null and v_deal.sales_id <> v_me then
      insert into public.notification_events (recipient_sales_id, kind, order_id, deal_id, ready_cycle, payload)
      values (v_deal.sales_id, 'design_ready', null, p_deal_id, 0,
              jsonb_build_object('order_number', p_deal_id, 'deal_name', v_deal.name));
    end if;
  end if;

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id);
  return private.command_store(v_uid, p_request_key, 'transition_deal', p_deal_id, jsonb_build_object(
    'deal_id', v_deal.id, 'version', v_deal.version, 'stage', v_deal.stage, 'index', v_deal.index,
    'sales_id', v_deal.sales_id, 'replayed', false));
end;
$$;

CREATE OR REPLACE FUNCTION "public"."assign_deal"("p_deal_id" bigint, "p_expected_version" integer, "p_to_sales_id" bigint, "p_reason" "text" DEFAULT NULL::"text", "p_request_key" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_me bigint := private.current_sales_id();
  v_head boolean;
  v_deal public.deals%rowtype;
  v_res jsonb;
  v_task_id bigint;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_uid is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not private.is_sales_staff() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  v_head := private.is_sales_head();

  v_res := private.command_replay(v_uid, p_request_key, 'assign_deal');
  if v_res is not null then
    return v_res;
  end if;

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  if p_expected_version is null or v_deal.version <> p_expected_version then
    raise exception 'deal_version_conflict' using errcode = 'PT409';
  end if;
  if v_deal.stage in ('won', 'lost') then
    raise exception 'deal_closed' using errcode = 'PT422';
  end if;

  if p_to_sales_id is null then
    -- return to the shared queue: the owner or the sales head, only before real work started
    if not v_head and v_deal.sales_id is distinct from v_me then
      raise exception 'not_your_deal' using errcode = 'PT403';
    end if;
    if v_deal.stage not in ('opportunity', 'processing', 'to-contact') then
      raise exception 'release_not_allowed_in_stage' using errcode = 'PT422';
    end if;
    delete from public.tasks t where t.deal_id = p_deal_id and t.type = 'first-contact' and t.done_date is null;
    update public.deals set sales_id = null, stage = 'opportunity', updated_at = now() where id = p_deal_id;
    perform private.log_deal_event(p_deal_id, 'released', v_deal.stage, 'opportunity', v_deal.sales_id, null, v_me, v_reason);
  else
    if not v_head then
      raise exception 'forbidden' using errcode = 'PT403';
    end if;
    if not exists (
      select 1 from public.sales s join public.staff_roles r on r.sales_id = s.id
      where s.id = p_to_sales_id and not s.disabled and r.role in ('manager', 'office_head', 'owner')
    ) then
      raise exception 'invalid_assignee' using errcode = 'PT422';
    end if;
    if v_deal.stage = 'opportunity' then
      v_task_id := private.apply_claim(p_deal_id, p_to_sales_id, v_me, 'assigned');
    else
      update public.deals set sales_id = p_to_sales_id, updated_at = now() where id = p_deal_id;
      update public.tasks t set sales_id = p_to_sales_id
        where t.deal_id = p_deal_id and t.type = 'first-contact' and t.done_date is null;
      perform private.log_deal_event(p_deal_id, 'assigned', v_deal.stage, v_deal.stage, v_deal.sales_id, p_to_sales_id, v_me, v_reason);
    end if;
  end if;

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id);
  return private.command_store(v_uid, p_request_key, 'assign_deal', p_deal_id, jsonb_build_object(
    'deal_id', v_deal.id, 'version', v_deal.version, 'stage', v_deal.stage, 'sales_id', v_deal.sales_id,
    'task_id', v_task_id, 'replayed', false));
end;
$$;

CREATE OR REPLACE FUNCTION "public"."create_manual_deal"("p_name" "text", "p_contact_id" bigint DEFAULT NULL::bigint, "p_new_contact" "jsonb" DEFAULT NULL::"jsonb", "p_company_id" bigint DEFAULT NULL::bigint, "p_description" "text" DEFAULT NULL::"text", "p_source" "text" DEFAULT 'other'::"text", "p_received_at" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_categories" "text"[] DEFAULT NULL::"text"[], "p_amount" bigint DEFAULT NULL::bigint, "p_assign_to_me" boolean DEFAULT true, "p_request_key" "text" DEFAULT NULL::"text", "p_office_id" bigint DEFAULT NULL::bigint) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_me bigint := private.current_sales_id();
  v_res jsonb;
  v_contact_id bigint := p_contact_id;
  v_received timestamptz := coalesce(p_received_at, now());
  v_deal_id bigint;
  v_task_id bigint;
  v_first text;
  v_last text;
  v_email text;
  v_phone text;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_version integer;
  v_stage text;
  v_owner bigint;
  v_scope bigint := private.office_scope();
  v_office bigint;
begin
  if v_uid is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not private.is_sales_staff() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;

  v_res := private.command_replay(v_uid, p_request_key, 'create_manual_deal');
  if v_res is not null then
    return v_res;
  end if;

  if p_source is null or not exists (select 1 from public.lead_sources ls where ls.code = p_source and ls.is_active) then
    raise exception 'invalid_source' using errcode = 'PT422';
  end if;
  -- a person of one office creates deals of that office; the owner and the administrator name the office
  v_office := case when v_scope > 0 then v_scope else p_office_id end;
  if v_office is null or not exists (select 1 from public.offices o where o.id = v_office and o.is_active) then
    raise exception 'office_required' using errcode = 'PT422';
  end if;
  if v_received > now() + interval '5 minutes' then
    raise exception 'received_at_in_future' using errcode = 'PT422';
  end if;
  if v_name is null then
    raise exception 'name_required' using errcode = 'PT422';
  end if;

  if p_company_id is not null and not exists (select 1 from public.companies co where co.id = p_company_id and co.office_id is not distinct from v_office) then
    raise exception 'company_not_found' using errcode = 'PT404';
  end if;
  if v_contact_id is not null then
    if not exists (select 1 from public.contacts c where c.id = v_contact_id and c.office_id is not distinct from v_office) then
      raise exception 'contact_not_found' using errcode = 'PT404';
    end if;
  elsif p_new_contact is not null then
    v_first := nullif(btrim(coalesce(p_new_contact ->> 'first_name', '')), '');
    v_last := nullif(btrim(coalesce(p_new_contact ->> 'last_name', '')), '');
    v_email := nullif(btrim(coalesce(p_new_contact ->> 'email', '')), '');
    v_phone := nullif(btrim(coalesce(p_new_contact ->> 'phone', '')), '');
    if v_first is null and v_last is null and v_email is null and v_phone is null then
      raise exception 'contact_required' using errcode = 'PT422';
    end if;
    -- A customer without a name gets a technical label instead of an invented one
    insert into public.contacts (first_name, last_name, email_jsonb, phone_jsonb, company_id, sales_id, first_seen, last_seen, status, office_id)
    values (
      coalesce(v_first, case when v_last is null then 'Клиент' end, ''),
      coalesce(v_last, ''),
      case when v_email is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('email', v_email, 'type', 'Work')) end,
      case when v_phone is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('number', v_phone, 'type', 'Work')) end,
      p_company_id,
      v_me,
      now(),
      now(),
      'cold',
      v_office
    )
    returning id into v_contact_id;
  else
    raise exception 'contact_required' using errcode = 'PT422';
  end if;

  perform set_config('crm.keep_unassigned', 'on', true);
  insert into public.deals (name, company_id, contact_ids, categories, stage, description, amount, source, received_at, first_response_due_at, sales_id, index, office_id)
  values (
    v_name,
    p_company_id,
    array[v_contact_id],
    p_categories,
    'opportunity',
    nullif(btrim(coalesce(p_description, '')), ''),
    p_amount,
    p_source,
    v_received,
    private.compute_first_response_due(v_received),
    null,
    (select coalesce(max(d.index), -1) + 1 from public.deals d where d.stage = 'opportunity' and d.archived_at is null),
    v_office
  )
  returning id into v_deal_id;
  perform set_config('crm.keep_unassigned', 'off', true);

  perform private.log_deal_event(v_deal_id, 'created', null, 'opportunity', null, null, v_me, null);

  if coalesce(p_assign_to_me, true) then
    v_task_id := private.apply_claim(v_deal_id, v_me, v_me, 'claimed');
  end if;

  select d.version, d.stage, d.sales_id into v_version, v_stage, v_owner from public.deals d where d.id = v_deal_id;
  return private.command_store(v_uid, p_request_key, 'create_manual_deal', v_deal_id, jsonb_build_object(
    'deal_id', v_deal_id, 'contact_id', v_contact_id, 'version', v_version, 'stage', v_stage,
    'sales_id', v_owner, 'task_id', v_task_id, 'replayed', false));
end;
$$;

-- Whether the signed-in person may manage the account of p_sales_id: the owner and the administrator manage everybody,
-- the head of an office manages the other people of that office (never themselves, never an owner)
CREATE OR REPLACE FUNCTION "private"."can_manage_staff"("p_sales_id" bigint) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select public.is_admin() or private.has_role('owner') or (
    private.has_role('office_head')
    and private.office_scope() > 0
    and p_sales_id is distinct from private.current_sales_id()
    and exists (select 1 from public.sales s where s.id = p_sales_id and s.office_id = private.office_scope())
    and not exists (select 1 from public.staff_roles r where r.sales_id = p_sales_id and r.role = 'owner')
  )
$$;

CREATE OR REPLACE FUNCTION "public"."set_staff_roles"("p_sales_id" bigint, "p_roles" "text"[]) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_global boolean := public.is_admin() or private.has_role('owner');
begin
  if not private.can_manage_staff(p_sales_id) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if not exists (select 1 from public.sales s where s.id = p_sales_id) then
    raise exception 'sales_not_found' using errcode = 'PT404';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_roles, '{}'::text[])) r
    where r not in ('owner', 'office_head', 'manager', 'designer', 'designer_sender', 'shop_typography', 'shop_wide_format', 'shop_signs', 'installer')
  ) then
    raise exception 'invalid_role' using errcode = 'PT422';
  end if;
  -- The head of an office hands out the roles of the office only; the owner, the workshops and the installers are the company's
  if not v_global and exists (
    select 1 from unnest(coalesce(p_roles, '{}'::text[])) r
    where r not in ('office_head', 'manager', 'designer', 'designer_sender')
  ) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;

  delete from public.staff_roles where sales_id = p_sales_id and role <> all (coalesce(p_roles, '{}'::text[]));
  insert into public.staff_roles (sales_id, role)
  select p_sales_id, r from unnest(coalesce(p_roles, '{}'::text[])) r
  on conflict do nothing;

  -- The owner and the office head manage the people of the company, which the server knows as the administrator flag.
  -- The flag is taken away from somebody who holds neither role, unless that would leave the company without an administrator.
  -- Only somebody who works for every office (no office of their own) holds the flag: an office head manages the office.
  if (select s.office_id is null from public.sales s where s.id = p_sales_id)
     and ('owner' = any (coalesce(p_roles, '{}'::text[])) or 'office_head' = any (coalesce(p_roles, '{}'::text[]))) then
    update public.sales set administrator = true where id = p_sales_id and not administrator;
  elsif exists (select 1 from public.sales a where a.administrator and a.id <> p_sales_id and not a.disabled)
        and private.current_sales_id() is distinct from p_sales_id then
    update public.sales set administrator = false where id = p_sales_id and administrator;
  end if;
end;
$$;

--
-- Production handoff, workshop board and notifications
--

-- An administrator puts a person into an office; a person without an office works for every office
CREATE OR REPLACE FUNCTION "public"."set_staff_office"("p_sales_id" bigint, "p_office_id" bigint) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not (public.is_admin() or private.has_role('owner')) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if not exists (select 1 from public.sales s where s.id = p_sales_id) then
    raise exception 'sales_not_found' using errcode = 'PT404';
  end if;
  if p_office_id is not null and not exists (select 1 from public.offices o where o.id = p_office_id) then
    raise exception 'office_not_found' using errcode = 'PT404';
  end if;
  update public.sales set office_id = p_office_id where id = p_sales_id;
  -- the people of one office do not manage the people of the company
  if p_office_id is not null and not exists (select 1 from public.staff_roles r where r.sales_id = p_sales_id and r.role = 'owner') then
    update public.sales set administrator = false where id = p_sales_id and administrator
      and exists (select 1 from public.sales a where a.administrator and a.id <> p_sales_id and not a.disabled);
  end if;
end;
$$;

CREATE OR REPLACE FUNCTION "private"."is_production_staff"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select private.has_role('shop_typography') or private.has_role('shop_wide_format') or private.has_role('shop_signs')
$$;

-- Deal id encoded as the first folder of an order file path, e.g. "12/3f2a-banner.pdf"
CREATE OR REPLACE FUNCTION "private"."order_file_deal_id"("p_name" "text") RETURNS bigint
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  select case when p_name ~ '^[0-9]{1,18}/' then split_part(p_name, '/', 1)::bigint end
$$;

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

  select * into v_order from public.production_orders where id = p_order_id and private.can_access_office(office_id) for update;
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
        ready_by = case when p_to_stage = 'ready' then v_me else ready_by end,
        -- an employee of the workshop who moves a task nobody has taken becomes its assignee
        assignee_id = coalesce(assignee_id, case when exists (
          select 1 from public.staff_roles r where r.sales_id = v_me and r.role = 'shop_' || replace(v_order.shop, '-', '_')
        ) then v_me end)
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

CREATE OR REPLACE FUNCTION "public"."open_notification"("p_id" bigint) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_row public.notification_events%rowtype;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  select * into v_row from public.notification_events where id = p_id for update;
  if not found or v_row.recipient_sales_id <> v_me then
    raise exception 'notification_not_found' using errcode = 'PT404';
  end if;
  update public.notification_events set opened_at = coalesce(opened_at, now()) where id = p_id returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'opened_at', v_row.opened_at, 'acknowledged_at', v_row.acknowledged_at);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."acknowledge_notification"("p_id" bigint) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_row public.notification_events%rowtype;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  select * into v_row from public.notification_events where id = p_id for update;
  if not found then
    raise exception 'notification_not_found' using errcode = 'PT404';
  end if;
  if v_row.recipient_sales_id <> v_me then
    raise exception 'not_your_notification' using errcode = 'PT403';
  end if;
  if v_row.acknowledged_at is null then
    -- Opening the card comes first: the confirmation proves the manager has seen the order
    if v_row.opened_at is null then
      raise exception 'open_first' using errcode = 'PT422';
    end if;
    update public.notification_events
      set acknowledged_at = now(), acknowledged_by = v_me
      where id = p_id
      returning * into v_row;
  end if;
  return jsonb_build_object('id', v_row.id, 'opened_at', v_row.opened_at, 'acknowledged_at', v_row.acknowledged_at);
end;
$$;

--
-- Payments and analytics
--

CREATE OR REPLACE FUNCTION "public"."register_payment"("p_deal_id" bigint, "p_kind" "text", "p_amount" bigint, "p_paid_at" "date" DEFAULT NULL::"date", "p_comment" "text" DEFAULT NULL::"text", "p_request_key" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
  v_res jsonb;
  v_paid bigint;
  v_payment_id bigint;
  v_date date := coalesce(p_paid_at, current_date);
begin
  if v_uid is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not private.is_sales_staff() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;

  v_res := private.command_replay(v_uid, p_request_key, 'register_payment');
  if v_res is not null then
    return v_res;
  end if;

  if p_kind is null or p_kind not in ('payment', 'refund') then
    raise exception 'invalid_kind' using errcode = 'PT422';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000000 then
    raise exception 'invalid_amount' using errcode = 'PT422';
  end if;
  if v_date > current_date then
    raise exception 'payment_in_future' using errcode = 'PT422';
  end if;

  -- The lock serializes the payments of one deal: two refunds cannot both pass the check below
  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;

  select coalesce(sum(case when dp.kind = 'refund' then - dp.amount else dp.amount end), 0)
    into v_paid from public.deal_payments dp where dp.deal_id = p_deal_id;
  if p_kind = 'refund' and p_amount > v_paid then
    raise exception 'refund_exceeds_paid' using errcode = 'PT422';
  end if;

  insert into public.deal_payments (deal_id, kind, amount, paid_at, comment, created_by)
  values (p_deal_id, p_kind, p_amount, v_date, nullif(btrim(coalesce(p_comment, '')), ''), v_me)
  returning id into v_payment_id;

  v_paid := v_paid + case when p_kind = 'refund' then - p_amount else p_amount end;
  -- The full payment closes the reminder "get the payment", with a record in the history
  if v_deal.amount is not null and v_paid >= v_deal.amount then
    update public.tasks set done_date = now()
      where deal_id = p_deal_id and type = 'payment' and done_date is null;
    if found then
      perform private.log_deal_event(p_deal_id, 'payment_due', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
        'Полная оплата: напоминание «Получить оплату» закрыто');
    end if;
  end if;
  return private.command_store(v_uid, p_request_key, 'register_payment', p_deal_id, jsonb_build_object(
    'payment_id', v_payment_id, 'deal_id', p_deal_id, 'paid', v_paid,
    'balance', case when v_deal.amount is null then null else v_deal.amount - v_paid end,
    'replayed', false));
end;
$$;

-- Totals of the analytics screen over the WHOLE selection, not over a page. It reads the view with the
-- rights of the caller, so the numbers follow the same filters and rights as the table.
-- "In work" is every open deal: closed (lost) and finished (won) deals are left out of it.
CREATE OR REPLACE FUNCTION "public"."deals_finance_summary"("p_stages" "text"[] DEFAULT NULL::"text"[], "p_sales_id" bigint DEFAULT NULL::bigint, "p_closing_from" "date" DEFAULT NULL::"date", "p_closing_to" "date" DEFAULT NULL::"date", "p_office_id" bigint DEFAULT NULL::bigint) RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select jsonb_build_object(
    'total_count', count(*),
    'in_work_count', count(*) filter (where f.stage not in ('won', 'lost')),
    'in_work_amount', coalesce(sum(f.amount) filter (where f.stage not in ('won', 'lost')), 0),
    'in_work_without_amount', count(*) filter (where f.stage not in ('won', 'lost') and f.amount is null),
    'paid', coalesce(sum(f.paid) filter (where f.stage not in ('won', 'lost')), 0),
    'remaining', coalesce(sum(greatest(f.balance, 0)) filter (where f.stage not in ('won', 'lost')), 0),
    'overpaid', coalesce(sum(greatest(- f.balance, 0)) filter (where f.stage not in ('won', 'lost')), 0)
  )
  from public.deals_finance f
  where f.archived_at is null
    and (p_stages is null or f.stage = any (p_stages))
    and (p_sales_id is null or f.sales_id = p_sales_id)
    and (p_closing_from is null or f.expected_closing_date >= p_closing_from)
    and (p_closing_to is null or f.expected_closing_date <= p_closing_to)
    and (p_office_id is null or f.office_id = p_office_id)
$$;

-- Who may edit the lead sources and the partner links: administrators and the sales head
CREATE OR REPLACE FUNCTION "private"."can_manage_intake"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select (select public.is_admin()) or private.is_sales_head()
$$;

-- A manager clarifies the source of a deal; the change is kept in the history of the deal
CREATE OR REPLACE FUNCTION "public"."set_deal_source"("p_deal_id" bigint, "p_expected_version" integer, "p_source" "text", "p_request_key" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
  v_res jsonb;
  v_old_label text;
  v_new_label text;
begin
  if v_uid is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not private.is_sales_staff() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;

  v_res := private.command_replay(v_uid, p_request_key, 'set_deal_source');
  if v_res is not null then
    return v_res;
  end if;

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  if p_expected_version is null or v_deal.version <> p_expected_version then
    raise exception 'deal_version_conflict' using errcode = 'PT409';
  end if;

  select ls.label into v_new_label from public.lead_sources ls where ls.code = p_source and ls.is_active;
  if v_new_label is null then
    raise exception 'invalid_source' using errcode = 'PT422';
  end if;

  if v_deal.source <> p_source then
    select ls.label into v_old_label from public.lead_sources ls where ls.code = v_deal.source;
    update public.deals set source = p_source, updated_at = now() where id = p_deal_id;
    perform private.log_deal_event(p_deal_id, 'source', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
      'Источник: ' || coalesce(v_old_label, v_deal.source) || ' → ' || v_new_label);
  end if;

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id);
  return private.command_store(v_uid, p_request_key, 'set_deal_source', p_deal_id, jsonb_build_object(
    'deal_id', v_deal.id, 'version', v_deal.version, 'source', v_deal.source, 'replayed', false));
end;
$$;

-- The manager records how the call went and what was agreed, and may put a call back task on the calendar
CREATE OR REPLACE FUNCTION "public"."log_call_result"("p_deal_id" bigint, "p_result" "text", "p_agreements" "text" DEFAULT NULL::"text", "p_recall_at" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_request_key" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
  v_res jsonb;
  v_result text := nullif(btrim(coalesce(p_result, '')), '');
  v_agreements text := nullif(btrim(coalesce(p_agreements, '')), '');
  v_note_id bigint;
  v_task_id bigint;
  v_text text;
begin
  if v_uid is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not private.is_sales_staff() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if v_result is null then
    raise exception 'result_required' using errcode = 'PT422';
  end if;
  if length(v_result) > 4000 or length(coalesce(v_agreements, '')) > 4000 then
    raise exception 'text_too_long' using errcode = 'PT422';
  end if;
  if p_recall_at is not null and p_recall_at < now() - interval '5 minutes' then
    raise exception 'recall_in_past' using errcode = 'PT422';
  end if;

  v_res := private.command_replay(v_uid, p_request_key, 'log_call_result');
  if v_res is not null then
    return v_res;
  end if;

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  if v_deal.sales_id is null then
    raise exception 'claim_required' using errcode = 'PT422', hint = 'Take the deal with claim_deal first';
  end if;
  if v_deal.contact_ids is null or array_length(v_deal.contact_ids, 1) is null then
    raise exception 'contact_required' using errcode = 'PT422';
  end if;

  v_text := 'Результат звонка: ' || v_result
    || case when v_agreements is null then '' else E'\nДоговорённости: ' || v_agreements end;
  insert into public.deal_notes (deal_id, type, text, sales_id, date)
  values (p_deal_id, 'call', v_text, v_me, now())
  returning id into v_note_id;

  if p_recall_at is not null then
    insert into public.tasks (contact_id, deal_id, type, text, due_date, sales_id)
    values (v_deal.contact_ids[1], p_deal_id, 'call', 'Перезвонить по заявке «' || v_deal.name || '»', p_recall_at, v_me)
    returning id into v_task_id;
  end if;

  -- the first call closes the automatic first contact task
  update public.tasks t set done_date = now()
    where t.deal_id = p_deal_id and t.type = 'first-contact' and t.done_date is null;
  update public.deals set first_responded_at = now(), updated_at = now()
    where id = p_deal_id and first_responded_at is null;

  perform private.log_deal_event(p_deal_id, 'call', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    left(v_result, 200));

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id);
  return private.command_store(v_uid, p_request_key, 'log_call_result', p_deal_id, jsonb_build_object(
    'deal_id', v_deal.id, 'version', v_deal.version, 'note_id', v_note_id, 'task_id', v_task_id, 'replayed', false));
end;
$$;

-- Reads the way in for the intake function (service role only): the kind and the signing secret
CREATE OR REPLACE FUNCTION "public"."get_intake_partner"("p_code" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select jsonb_build_object('id', p.id, 'kind', p.kind, 'is_active', p.is_active, 'secret', s.secret)
  from public.lead_partners p
  left join private.lead_partner_secrets s on s.partner_id = p.id
  where p.code = p_code
$$;

-- Accepts a lead from a partner form or the website (service role only; the intake function checks the request)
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
  v_run text;
  v_digits text;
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
  else
    -- the first run of digits in the text is the phone, even when a word stands around it ("+7 900 123-45-67, Anna")
    v_run := case when v_contact ~ '@' then null else substring(v_contact from '\+?[0-9][0-9 ()[:space:].-]{5,}[0-9]') end;
    v_digits := regexp_replace(coalesce(v_run, ''), '[^0-9]', '', 'g');
    if v_run is not null and length(v_digits) between 7 and 15 then
      -- a Russian number is written the same way whatever the person typed: 8900..., 7900..., 900...
      if length(v_digits) = 10 and left(v_digits, 1) = '9' then
        v_digits := '7' || v_digits;
      elsif length(v_digits) = 11 and left(v_digits, 1) = '8' then
        v_digits := '7' || substr(v_digits, 2);
      end if;
      if length(v_digits) = 11 and left(v_digits, 1) = '7' then
        v_run := '+7 ' || substr(v_digits, 2, 3) || ' ' || substr(v_digits, 5, 3) || '-' || substr(v_digits, 8, 2) || '-' || substr(v_digits, 10, 2);
      end if;
      v_phone := jsonb_build_array(jsonb_build_object('number', v_run, 'type', 'Work'));
      -- the rest of the text (a word, a name, a time to call) is kept as a note of the contact
      if regexp_replace(v_contact, '[0-9+()[:space:].-]', '', 'g') <> '' then
        v_other := v_contact;
      end if;
    else
      v_other := v_contact;
    end if;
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

-- Creates or edits a partner link / website connection. The signing secret of a website is shown once, on creation.
CREATE OR REPLACE FUNCTION "public"."save_lead_partner"("p_id" bigint, "p_name" "text", "p_kind" "text", "p_source" "text", "p_is_active" boolean DEFAULT true, "p_office_id" bigint DEFAULT NULL::bigint) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_partner public.lead_partners%rowtype;
  v_secret text;
  v_scope bigint := private.office_scope();
  v_office bigint;
begin
  if not private.can_manage_intake() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if not exists (select 1 from public.lead_sources ls where ls.code = p_source) then
    raise exception 'invalid_source' using errcode = 'PT422';
  end if;

  if p_id is null then
    if p_kind is null or p_kind not in ('partner', 'website') then
      raise exception 'invalid_kind' using errcode = 'PT422';
    end if;
    -- a partner brings the leads of one office: the office head names his own, the administrator chooses
    v_office := case when v_scope > 0 then v_scope else p_office_id end;
    if v_office is null or not exists (select 1 from public.offices o where o.id = v_office and o.is_active) then
      raise exception 'office_required' using errcode = 'PT422';
    end if;
    insert into public.lead_partners (name, kind, source, is_active, office_id)
    values (btrim(coalesce(p_name, '')), p_kind, p_source, coalesce(p_is_active, true), v_office)
    returning * into v_partner;
    if v_partner.kind = 'website' then
      v_secret := encode(extensions.gen_random_bytes(24), 'hex');
      insert into private.lead_partner_secrets (partner_id, secret) values (v_partner.id, v_secret);
    end if;
  else
    update public.lead_partners
      set name = btrim(coalesce(p_name, '')), source = p_source, is_active = coalesce(p_is_active, true)
      where id = p_id and private.can_access_office(office_id)
      returning * into v_partner;
    if not found then
      raise exception 'partner_not_found' using errcode = 'PT404';
    end if;
  end if;

  return jsonb_build_object('id', v_partner.id, 'code', v_partner.code, 'kind', v_partner.kind, 'secret', v_secret);
end;
$$;

-- Replaces the signing secret of a website connection and shows the new one once
CREATE OR REPLACE FUNCTION "public"."rotate_lead_partner_secret"("p_id" bigint) RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_secret text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not private.can_manage_intake() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if not exists (select 1 from public.lead_partners p where p.id = p_id and p.kind = 'website' and private.can_access_office(p.office_id)) then
    raise exception 'partner_not_found' using errcode = 'PT404';
  end if;
  insert into private.lead_partner_secrets (partner_id, secret) values (p_id, v_secret)
    on conflict (partner_id) do update set secret = excluded.secret;
  return v_secret;
end;
$$;

-- Creates or edits a source of leads: the code is a system code, the label, the order and the activity are editable
CREATE OR REPLACE FUNCTION "public"."save_lead_source"("p_code" "text", "p_label" "text", "p_is_active" boolean DEFAULT true, "p_position" integer DEFAULT 0) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not private.can_manage_intake() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  insert into public.lead_sources (code, label, is_active, position)
  values (p_code, btrim(coalesce(p_label, '')), coalesce(p_is_active, true), coalesce(p_position, 0))
  on conflict (code) do update
    set label = excluded.label, is_active = excluded.is_active, position = excluded.position;
  return jsonb_build_object('code', p_code);
end;
$$;

-- A workshop in the sense of the roles: typography, wide-format, signs
CREATE OR REPLACE FUNCTION "private"."has_shop_role"("p_shop" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select private.has_role(case p_shop
    when 'typography' then 'shop_typography'
    when 'wide-format' then 'shop_wide_format'
    when 'signs' then 'shop_signs'
  end)
$$;

-- Sends a part of the deal to one workshop: a copy of the card with its own task and materials.
-- A repeated request for the same workshop answers with the same task; p_reorder adds a further one.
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
  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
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

  insert into public.production_orders (deal_id, shop, sequence, product_name, instructions, due_date, one_c_number, customer_name, files_count, links_count, handed_off_by, assignee_id, delivery, office_id)
  values (p_deal_id, p_shop, v_seq, v_name, v_instructions, p_due_date,
          case when p_shop = 'typography' then v_one_c end, coalesce(v_customer, ''),
          jsonb_array_length(v_files), jsonb_array_length(v_links), v_me, v_assignee,
          -- the typography is picked up, the wide format and the signs are mounted; the manager may change it
          case when p_shop = 'typography' then 'pickup' else 'install' end,
          v_deal.office_id)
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

-- Files and links of the deal itself: they can be added at any stage of the pipeline and are kept apart from
-- the materials of the tasks of the workshops (a workshop reads only the materials of its own task)
CREATE OR REPLACE FUNCTION "public"."add_deal_material"("p_deal_id" bigint, "p_kind" "text", "p_url" "text" DEFAULT NULL::"text", "p_label" "text" DEFAULT NULL::"text", "p_path" "text" DEFAULT NULL::"text", "p_name" "text" DEFAULT NULL::"text", "p_size" bigint DEFAULT NULL::bigint, "p_mime_type" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
  v_id bigint;
  v_url text := btrim(coalesce(p_url, ''));
  v_name text;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id);
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  -- the sales people work with every deal, the designer with the deals of the design stages
  if not (private.is_sales_staff()
          or (private.is_designer() and v_deal.stage in ('design-task', 'design-in-progress', 'design-ready', 'approval', 'approved'))) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if p_kind is null or p_kind not in ('file', 'link') then
    raise exception 'invalid_kind' using errcode = 'PT422';
  end if;
  if p_kind = 'link' then
    if v_url !~ '^https?://[^[:space:]]+$' then
      raise exception 'invalid_link' using errcode = 'PT422';
    end if;
    v_name := coalesce(nullif(btrim(coalesce(p_label, '')), ''), v_url);
    insert into public.deal_materials (deal_id, kind, url, label, created_by)
    values (p_deal_id, 'link', v_url, nullif(btrim(coalesce(p_label, '')), ''), v_me)
    returning id into v_id;
  else
    if private.order_file_deal_id(coalesce(p_path, '')) is distinct from p_deal_id
       or not exists (select 1 from storage.objects so where so.bucket_id = 'order-files' and so.name = p_path) then
      raise exception 'invalid_file' using errcode = 'PT422';
    end if;
    v_name := coalesce(nullif(btrim(coalesce(p_name, '')), ''), p_path);
    insert into public.deal_materials (deal_id, kind, file_path, file_name, file_size, mime_type, created_by)
    values (p_deal_id, 'file', p_path, v_name, p_size, nullif(p_mime_type, ''), v_me)
    returning id into v_id;
  end if;
  perform private.log_deal_event(p_deal_id, 'material', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me, 'Добавлено: ' || v_name);
  return jsonb_build_object('id', v_id, 'deal_id', p_deal_id);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."remove_deal_material"("p_id" bigint) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_row public.deal_materials%rowtype;
  v_deal public.deals%rowtype;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  select * into v_row from public.deal_materials where id = p_id;
  if not found then
    raise exception 'material_not_found' using errcode = 'PT404';
  end if;
  select * into v_deal from public.deals where id = v_row.deal_id and private.can_access_office(office_id);
  if not (private.is_sales_staff()
          or (private.is_designer() and v_deal.stage in ('design-task', 'design-in-progress', 'design-ready', 'approval', 'approved'))) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  delete from public.deal_materials where id = p_id;
  perform private.log_deal_event(v_row.deal_id, 'material', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    'Удалено: ' || coalesce(v_row.file_name, v_row.label, v_row.url));
  return jsonb_build_object('id', p_id, 'deal_id', v_row.deal_id);
end;
$$;

-- Who may send a part of a deal to a workshop: the sales people and every designer (a designer only for the
-- deals of the design stages)
CREATE OR REPLACE FUNCTION "private"."can_dispatch"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select private.is_sales_staff() or private.is_designer()
$$;

-- Parts of an order that are approved apart from each other: the card shows the marks, an approved part may go on
CREATE OR REPLACE FUNCTION "public"."save_deal_part"("p_deal_id" bigint, "p_id" bigint DEFAULT NULL::bigint, "p_name" "text" DEFAULT NULL::"text", "p_approved" boolean DEFAULT false, "p_client_layout" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
  v_part public.deal_parts%rowtype;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id);
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  if not (private.is_sales_staff()
          or (private.is_designer() and v_deal.stage in ('design-task', 'design-in-progress', 'design-ready', 'approval', 'approved'))) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;

  if p_id is null then
    if v_name is null then
      raise exception 'name_required' using errcode = 'PT422';
    end if;
    insert into public.deal_parts (deal_id, name, client_layout, approved, approved_at, approved_by, created_by)
    values (p_deal_id, v_name, coalesce(p_client_layout, false), coalesce(p_approved, false),
            case when coalesce(p_approved, false) then now() end, case when coalesce(p_approved, false) then v_me end, v_me)
    returning * into v_part;
  else
    select * into v_part from public.deal_parts where id = p_id and deal_id = p_deal_id for update;
    if not found then
      raise exception 'part_not_found' using errcode = 'PT404';
    end if;
    update public.deal_parts
      set name = coalesce(v_name, name),
          client_layout = coalesce(p_client_layout, client_layout),
          approved = coalesce(p_approved, approved),
          approved_at = case when coalesce(p_approved, approved) and not approved then now()
                             when not coalesce(p_approved, approved) then null else approved_at end,
          approved_by = case when coalesce(p_approved, approved) and not approved then v_me
                             when not coalesce(p_approved, approved) then null else approved_by end
      where id = p_id
      returning * into v_part;
  end if;
  perform private.log_deal_event(p_deal_id, 'part', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    'Часть «' || v_part.name || '»: ' || case when v_part.approved then 'согласована' else 'не согласована' end
    || case when v_part.client_layout then ' (макет клиента)' else '' end);
  return jsonb_build_object('id', v_part.id, 'deal_id', p_deal_id, 'approved', v_part.approved);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."delete_deal_part"("p_id" bigint) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_part public.deal_parts%rowtype;
  v_deal public.deals%rowtype;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  select * into v_part from public.deal_parts where id = p_id;
  if not found then
    raise exception 'part_not_found' using errcode = 'PT404';
  end if;
  select * into v_deal from public.deals where id = v_part.deal_id and private.can_access_office(office_id);
  if not (private.is_sales_staff()
          or (private.is_designer() and v_deal.stage in ('design-task', 'design-in-progress', 'design-ready', 'approval', 'approved'))) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  delete from public.deal_parts where id = p_id;
  perform private.log_deal_event(v_part.deal_id, 'part', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    'Часть «' || v_part.name || '» удалена');
  return jsonb_build_object('id', p_id, 'deal_id', v_part.deal_id);
end;
$$;

-- Where, when and with whom the installation is agreed. Every field may stay empty: the installer sees what is missing.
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
  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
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

-- Puts the task "get the payment" of a deal, or moves the date of the one that is open; one task per deal
CREATE OR REPLACE FUNCTION "private"."apply_payment_reminder"("p_deal_id" bigint, "p_due_at" timestamp with time zone, "p_actor" bigint) RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_deal public.deals%rowtype;
  v_task bigint;
begin
  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id);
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
  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  perform private.apply_payment_reminder(p_deal_id, p_due_at, v_me);
  return jsonb_build_object('deal_id', p_deal_id);
end;
$$;

--
-- Responsible people, workshop assignees, workshop notes and the installation board
--

-- The people of the company with their working roles: a name list for the dropdowns. Nobody else reads staff_roles.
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

-- Puts another person on the deal as its responsible: a manager, a designer, the office head or the owner
CREATE OR REPLACE FUNCTION "public"."set_deal_responsible"("p_deal_id" bigint, "p_expected_version" integer, "p_sales_id" bigint, "p_request_key" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
  v_res jsonb;
  v_task_id bigint;
  v_sales_role boolean;
begin
  if v_uid is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not (private.is_sales_staff() or private.is_designer()) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;

  v_res := private.command_replay(v_uid, p_request_key, 'set_deal_responsible');
  if v_res is not null then
    return v_res;
  end if;

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  if p_expected_version is null or v_deal.version <> p_expected_version then
    raise exception 'deal_version_conflict' using errcode = 'PT409';
  end if;
  if v_deal.stage in ('won', 'lost') then
    raise exception 'deal_closed' using errcode = 'PT422';
  end if;
  -- a designer works only with the deals of the design stages
  if not private.is_sales_staff()
     and v_deal.stage not in ('order', 'design-task', 'design-in-progress', 'design-ready', 'approval', 'approved') then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if not exists (
    select 1 from public.sales s join public.staff_roles r on r.sales_id = s.id
    where s.id = p_sales_id and not s.disabled and r.role in ('manager', 'office_head', 'designer', 'owner')
  ) then
    raise exception 'invalid_assignee' using errcode = 'PT422';
  end if;
  v_sales_role := exists (
    select 1 from public.staff_roles r where r.sales_id = p_sales_id and r.role in ('manager', 'office_head', 'owner')
  );

  if v_deal.stage = 'opportunity' then
    -- a deal of the shared queue is taken by a person of sales: the first contact is theirs
    if not v_sales_role then
      raise exception 'invalid_assignee' using errcode = 'PT422';
    end if;
    v_task_id := private.apply_claim(p_deal_id, p_sales_id, v_me, 'assigned');
  elsif v_deal.sales_id is distinct from p_sales_id then
    update public.deals set sales_id = p_sales_id, updated_at = now() where id = p_deal_id;
    update public.tasks t set sales_id = p_sales_id
      where t.deal_id = p_deal_id and t.type = 'first-contact' and t.done_date is null;
    perform private.log_deal_event(p_deal_id, 'assigned', v_deal.stage, v_deal.stage, v_deal.sales_id, p_sales_id, v_me, null);
  end if;

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id);
  return private.command_store(v_uid, p_request_key, 'set_deal_responsible', p_deal_id, jsonb_build_object(
    'deal_id', v_deal.id, 'version', v_deal.version, 'stage', v_deal.stage, 'sales_id', v_deal.sales_id,
    'task_id', v_task_id, 'replayed', false));
end;
$$;

-- Puts an employee of the workshop on a task (or removes the assignee)
CREATE OR REPLACE FUNCTION "public"."set_order_assignee"("p_order_id" bigint, "p_sales_id" bigint) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_order public.production_orders%rowtype;
begin
  if (select auth.uid()) is null or private.current_sales_id() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  select * into v_order from public.production_orders where id = p_order_id and private.can_access_office(office_id) for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'PT404';
  end if;
  if not (private.is_sales_staff() or private.has_shop_role(v_order.shop)) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if p_sales_id is not null and not exists (
    select 1 from public.sales s join public.staff_roles r on r.sales_id = s.id
    where s.id = p_sales_id and not s.disabled and r.role = 'shop_' || replace(v_order.shop, '-', '_')
  ) then
    raise exception 'invalid_assignee' using errcode = 'PT422';
  end if;
  update public.production_orders set assignee_id = p_sales_id, updated_at = now() where id = p_order_id;
  return jsonb_build_object('order_id', p_order_id, 'assignee_id', p_sales_id);
end;
$$;

-- A note of a workshop on its task: a text and files, optionally a message for the installer
CREATE OR REPLACE FUNCTION "public"."add_order_note"("p_order_id" bigint, "p_body" "text" DEFAULT NULL::"text", "p_for_installer" boolean DEFAULT false, "p_files" "jsonb" DEFAULT '[]'::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_order public.production_orders%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  v_files jsonb := coalesce(p_files, '[]'::jsonb);
  v_item jsonb;
  v_path text;
  v_note public.production_order_notes%rowtype;
begin
  if (select auth.uid()) is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  select * into v_order from public.production_orders where id = p_order_id and private.can_access_office(office_id);
  if not found then
    raise exception 'order_not_found' using errcode = 'PT404';
  end if;
  if not (private.is_sales_staff() or private.has_shop_role(v_order.shop)) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if jsonb_typeof(v_files) <> 'array' or jsonb_array_length(v_files) > 10 then
    raise exception 'invalid_materials' using errcode = 'PT422';
  end if;
  if length(v_body) > 2000 then
    raise exception 'text_too_long' using errcode = 'PT422';
  end if;
  if v_body = '' and jsonb_array_length(v_files) = 0 then
    raise exception 'note_empty' using errcode = 'PT422';
  end if;
  for v_item in select * from jsonb_array_elements(v_files) loop
    v_path := coalesce(v_item ->> 'path', '');
    if private.order_file_deal_id(v_path) is distinct from v_order.deal_id
       or not exists (select 1 from storage.objects so where so.bucket_id = 'order-files' and so.name = v_path) then
      raise exception 'invalid_file' using errcode = 'PT422';
    end if;
  end loop;

  insert into public.production_order_notes (order_id, author_id, body, for_installer, files)
  values (p_order_id, v_me, v_body, coalesce(p_for_installer, false), v_files)
  returning * into v_note;
  -- the counter is for the badge on the card; the version of the task is about its stage and does not move
  update public.production_orders set notes_count = notes_count + 1 where id = p_order_id;
  return jsonb_build_object('id', v_note.id, 'order_id', p_order_id);
end;
$$;

-- The jobs of the installers: the deals that went to the workshops, with what is ready and what is agreed about
-- the installation. The installer sees no money and no customer contacts beyond the contact of the site.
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
          'office_id', d.office_id,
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
        and private.can_access_office(d.office_id)
        and d.stage <> 'lost'
        and exists (select 1 from public.production_orders o where o.deal_id = d.id and o.delivery = 'install')
        and (d.install_status is distinct from 'done' or d.updated_at > now() - interval '14 days')
    ) jobs
  ), '[]'::jsonb);
end;
$$;

-- An installer takes a job (needs something ready), finishes it or gives it back; the sales people may do it all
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

  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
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

-- The manager chooses how the customer gets a task: mounted by the installer or picked up
CREATE OR REPLACE FUNCTION "public"."set_order_delivery"("p_order_id" bigint, "p_delivery" "text") RETURNS jsonb
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_order public.production_orders%rowtype;
  v_deal public.deals%rowtype;
begin
  if (select auth.uid()) is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not private.is_sales_staff() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if p_delivery is null or p_delivery not in ('install', 'pickup') then
    raise exception 'invalid_delivery' using errcode = 'PT422';
  end if;
  select * into v_order from public.production_orders where id = p_order_id and private.can_access_office(office_id) for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'PT404';
  end if;
  select * into v_deal from public.deals where id = v_order.deal_id for update;
  if v_order.delivery = p_delivery then
    return jsonb_build_object('order_id', p_order_id, 'delivery', p_delivery, 'replayed', true);
  end if;
  -- A task that was mounted cannot silently turn into a pickup in the middle of the installation
  if v_order.delivery = 'install' and v_deal.install_status = 'done' then
    raise exception 'install_already_done' using errcode = 'PT422';
  end if;

  update public.production_orders
    set delivery = p_delivery,
        handed_over_at = case when p_delivery = 'install' then null else handed_over_at end,
        handed_over_by = case when p_delivery = 'install' then null else handed_over_by end,
        updated_at = now()
    where id = p_order_id;
  -- A new item to mount reopens a finished job; leaving the installer without items resets the job
  if p_delivery = 'install' and v_deal.install_status = 'done' then
    update public.deals set install_status = 'to-plan', installer_id = null, install_planned_at = null where id = v_deal.id;
  elsif p_delivery = 'pickup'
        and not exists (select 1 from public.production_orders o where o.deal_id = v_deal.id and o.delivery = 'install') then
    update public.deals set install_status = null, installer_id = null, install_planned_at = null where id = v_deal.id;
  end if;
  perform private.log_deal_event(v_deal.id, 'delivery', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    v_order.product_name || ': ' || case p_delivery when 'pickup' then 'самовывоз' else 'монтаж' end);
  return jsonb_build_object('order_id', p_order_id, 'delivery', p_delivery, 'replayed', false);
end;
$$;

-- The manager marks the real handing over of a pickup task (the task has to be ready), or takes the mark back
CREATE OR REPLACE FUNCTION "public"."mark_order_handed_over"("p_order_id" bigint, "p_handed_over" boolean DEFAULT true) RETURNS jsonb
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_order public.production_orders%rowtype;
  v_deal public.deals%rowtype;
begin
  if (select auth.uid()) is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not private.is_sales_staff() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  select * into v_order from public.production_orders where id = p_order_id and private.can_access_office(office_id) for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'PT404';
  end if;
  select * into v_deal from public.deals where id = v_order.deal_id for update;
  if v_order.delivery <> 'pickup' then
    raise exception 'not_a_pickup' using errcode = 'PT422';
  end if;
  if coalesce(p_handed_over, true) then
    if v_order.stage <> 'ready' then
      raise exception 'order_not_ready' using errcode = 'PT422';
    end if;
    if v_order.handed_over_at is not null then
      return jsonb_build_object('order_id', p_order_id, 'handed_over', true, 'replayed', true);
    end if;
    update public.production_orders set handed_over_at = now(), handed_over_by = v_me, updated_at = now() where id = p_order_id;
  else
    if v_order.handed_over_at is null then
      return jsonb_build_object('order_id', p_order_id, 'handed_over', false, 'replayed', true);
    end if;
    update public.production_orders set handed_over_at = null, handed_over_by = null, updated_at = now() where id = p_order_id;
  end if;
  perform private.log_deal_event(v_deal.id, 'handover', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    v_order.product_name || ': ' || case when coalesce(p_handed_over, true) then 'выдано клиенту' else 'выдача отменена' end);
  return jsonb_build_object('order_id', p_order_id, 'handed_over', coalesce(p_handed_over, true), 'replayed', false);
end;
$$;

-- Urgency of the installation: the manager or the installer sets or removes it, the history keeps who and when
CREATE OR REPLACE FUNCTION "public"."set_install_urgent"("p_deal_id" bigint, "p_urgent" boolean) RETURNS jsonb
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
begin
  if (select auth.uid()) is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not (private.is_sales_staff() or private.is_installer()) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if p_urgent is null then
    raise exception 'invalid_urgent' using errcode = 'PT422';
  end if;
  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  if not exists (select 1 from public.production_orders o where o.deal_id = p_deal_id and o.delivery = 'install') then
    raise exception 'not_in_production' using errcode = 'PT422';
  end if;
  if v_deal.install_urgent = p_urgent then
    return jsonb_build_object('deal_id', p_deal_id, 'urgent', p_urgent, 'replayed', true);
  end if;
  update public.deals
    set install_urgent = p_urgent, install_urgent_at = now(), install_urgent_by = v_me, updated_at = now()
    where id = p_deal_id;
  perform private.log_deal_event(p_deal_id, 'install_urgent', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    case when p_urgent then 'Монтаж: срочно' else 'Монтаж: срочность снята' end);
  return jsonb_build_object('deal_id', p_deal_id, 'urgent', p_urgent, 'replayed', false);
end;
$$;

-- The exception "partial departure": the manager or the sales head confirms that the installer goes with the ready
-- items only, with a reason; the rest stays in the job and the installation is not finished
CREATE OR REPLACE FUNCTION "public"."confirm_partial_departure"("p_deal_id" bigint, "p_order_ids" bigint[], "p_reason" "text") RETURNS jsonb
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_ids bigint[] := coalesce(p_order_ids, '{}'::bigint[]);
  v_id bigint;
  v_departure bigint;
begin
  if (select auth.uid()) is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not private.is_sales_staff() then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if v_reason is null then
    raise exception 'reason_required' using errcode = 'PT422';
  end if;
  if length(v_reason) > 1000 then
    raise exception 'text_too_long' using errcode = 'PT422';
  end if;
  if cardinality(v_ids) = 0 then
    raise exception 'items_required' using errcode = 'PT422';
  end if;
  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  if v_deal.install_status is distinct from 'planned' then
    raise exception 'install_not_planned' using errcode = 'PT422';
  end if;
  -- The listed items belong to the job and are ready; at least one item stays behind, otherwise it is a full departure
  foreach v_id in array v_ids loop
    if not exists (select 1 from public.production_orders o
                   where o.id = v_id and o.deal_id = p_deal_id and o.delivery = 'install' and o.stage = 'ready') then
      raise exception 'invalid_items' using errcode = 'PT422';
    end if;
  end loop;
  if not exists (select 1 from public.production_orders o
                 where o.deal_id = p_deal_id and o.delivery = 'install' and o.stage <> 'ready') then
    raise exception 'no_remainder' using errcode = 'PT422';
  end if;

  insert into public.install_departures (deal_id, order_ids, reason, confirmed_by)
  values (p_deal_id, v_ids, v_reason, v_me)
  returning id into v_departure;
  perform private.log_deal_event(p_deal_id, 'partial_departure', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    'Частичный выезд: ' || v_reason);
  return jsonb_build_object('departure_id', v_departure, 'deal_id', p_deal_id);
end;
$$;

-- The installer who took the job (or the sales people) changes the date and the time; the history keeps the old and the new one
CREATE OR REPLACE FUNCTION "public"."set_install_date"("p_deal_id" bigint, "p_planned_at" timestamp with time zone) RETURNS jsonb
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_me bigint := private.current_sales_id();
  v_deal public.deals%rowtype;
  v_sales boolean := private.is_sales_staff();
  v_fmt constant text := 'DD.MM.YYYY HH24:MI';
begin
  if (select auth.uid()) is null or v_me is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  if not (v_sales or private.is_installer()) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  select * into v_deal from public.deals where id = p_deal_id and private.can_access_office(office_id) for update;
  if not found or v_deal.archived_at is not null then
    raise exception 'deal_not_found' using errcode = 'PT404';
  end if;
  if v_deal.install_status is distinct from 'planned' then
    raise exception 'install_not_planned' using errcode = 'PT422';
  end if;
  if v_deal.installer_id is distinct from v_me and not v_sales then
    raise exception 'not_your_job' using errcode = 'PT403';
  end if;
  if v_deal.install_planned_at is not distinct from p_planned_at then
    return jsonb_build_object('deal_id', p_deal_id, 'planned_at', p_planned_at, 'replayed', true);
  end if;
  update public.deals set install_planned_at = p_planned_at, updated_at = now() where id = p_deal_id;
  perform private.log_deal_event(p_deal_id, 'install_status', v_deal.stage, v_deal.stage, v_deal.sales_id, v_deal.sales_id, v_me,
    'Монтаж: дата изменена с '
      || coalesce(to_char(v_deal.install_planned_at at time zone 'Europe/Moscow', v_fmt), 'не назначена')
      || ' на '
      || coalesce(to_char(p_planned_at at time zone 'Europe/Moscow', v_fmt), 'не назначена'));
  return jsonb_build_object('deal_id', p_deal_id, 'planned_at', p_planned_at, 'replayed', false);
end;
$$;

-- The numbers over the board: how many open deals sit in every stage and for what amount. It runs with the rights of the
-- caller, so a person sees the numbers of the deals the person may see.
CREATE OR REPLACE FUNCTION "public"."deals_stage_summary"("p_office_id" bigint DEFAULT NULL::bigint) RETURNS jsonb
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object('stage', s.stage, 'count', s.cnt, 'amount', s.amount) order by s.stage), '[]'::jsonb)
  from (
    select d.stage, count(*)::int as cnt, coalesce(sum(d.amount), 0)::bigint as amount
    from public.deals d
    where d.archived_at is null and (p_office_id is null or d.office_id = p_office_id)
    group by d.stage
  ) s
$$;
