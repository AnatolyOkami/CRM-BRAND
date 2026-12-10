-- The head of an office manages the people of that office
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

-- A person with an office sees the people of that office and the people who work for every office
create policy "Office scope" on public.sales as restrictive for select to authenticated
    using ((select private.office_scope()) = 0 or office_id is null or office_id = (select private.office_scope()) or user_id = (select auth.uid()));

revoke all on function private.can_manage_staff(bigint) from public, anon;
grant execute on function private.can_manage_staff(bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
