--
-- Row Level Security
-- This file declares RLS policies for all tables.
--
-- Access model: the working role (public.staff_roles) decides what a signed-in person sees.
-- Managers see unassigned deals and their own deals, the sales head sees every deal.
-- A person without a sales role (shop floor, delivery, nobody yet) sees no sales data at all.
-- Helper functions live in the private schema and wrap auth.uid() in a select for a single evaluation.
--

-- Enable RLS on all tables
alter table public.companies enable row level security;
alter table public.contacts enable row level security;
alter table public.contact_notes enable row level security;
alter table public.deals enable row level security;
alter table public.deal_notes enable row level security;
alter table public.sales enable row level security;
alter table public.tags enable row level security;
alter table public.tasks enable row level security;
alter table public.configuration enable row level security;
alter table public.favicons_excluded_domains enable row level security;
alter table public.user_invitations enable row level security;
alter table public.staff_roles enable row level security;
alter table public.business_settings enable row level security;
alter table public.deal_stage_history enable row level security;

-- Companies
create policy "Sales staff can read companies" on public.companies for select to authenticated using ((select private.is_sales_staff()));
create policy "Sales staff can insert companies" on public.companies for insert to authenticated with check ((select private.is_sales_staff()));
create policy "Sales staff can update companies" on public.companies for update to authenticated using ((select private.is_sales_staff())) with check ((select private.is_sales_staff()));
create policy "Sales head can delete companies" on public.companies for delete to authenticated using ((select private.is_sales_head()));

-- Contacts
create policy "Sales staff can read contacts" on public.contacts for select to authenticated using ((select private.is_sales_staff()));
create policy "Sales staff can insert contacts" on public.contacts for insert to authenticated with check ((select private.is_sales_staff()));
create policy "Sales staff can update contacts" on public.contacts for update to authenticated using ((select private.is_sales_staff())) with check ((select private.is_sales_staff()));
create policy "Sales head can delete contacts" on public.contacts for delete to authenticated using ((select private.is_sales_head()));

-- Contact Notes
create policy "Sales staff can read contact notes" on public.contact_notes for select to authenticated using ((select private.is_sales_staff()));
create policy "Sales staff can insert contact notes" on public.contact_notes for insert to authenticated with check ((select private.is_sales_staff()));
create policy "Sales staff can update contact notes" on public.contact_notes for update to authenticated using ((select private.is_sales_staff())) with check ((select private.is_sales_staff()));
create policy "Sales staff can delete contact notes" on public.contact_notes for delete to authenticated using ((select private.is_sales_staff()));

-- Deals: every sales person sees and edits every deal, colleagues included; a designer sees the deals of the design stages; owners and stages move only through the commands
create policy "Deals are visible by role" on public.deals for select to authenticated using (
    (select private.is_sales_staff())
    or ((select private.is_designer()) and stage in ('design-task', 'design-in-progress', 'design-ready', 'approval', 'approved'))
);
create policy "Deals can be updated by role" on public.deals for update to authenticated using ((select private.is_sales_staff())) with check ((select private.is_sales_staff()));
-- Inserts are limited by the deals_guard trigger to the import of past deals made by the sales head
create policy "Sales head can insert deals" on public.deals for insert to authenticated with check ((select private.is_sales_head()));
create policy "Sales head can delete deals" on public.deals for delete to authenticated using ((select private.is_sales_head()));

-- Deal Notes: follow the visibility of the deal
create policy "Deal notes follow deal visibility" on public.deal_notes for select to authenticated using (
    exists (select 1 from public.deals d where d.id = deal_notes.deal_id)
);
create policy "Deal notes can be added to visible deals" on public.deal_notes for insert to authenticated with check (
    (select private.is_sales_staff()) and exists (select 1 from public.deals d where d.id = deal_notes.deal_id)
);
create policy "Deal notes can be updated on visible deals" on public.deal_notes for update to authenticated using (
    (select private.is_sales_staff()) and exists (select 1 from public.deals d where d.id = deal_notes.deal_id)
) with check (
    (select private.is_sales_staff()) and exists (select 1 from public.deals d where d.id = deal_notes.deal_id)
);
create policy "Deal notes can be deleted on visible deals" on public.deal_notes for delete to authenticated using (
    (select private.is_sales_staff()) and exists (select 1 from public.deals d where d.id = deal_notes.deal_id)
);

-- Deal stage history: follows the visibility of the deal, written only by the deal commands
create policy "History follows deal visibility" on public.deal_stage_history for select to authenticated using (
    exists (select 1 from public.deals d where d.id = deal_stage_history.deal_id)
);

-- Sales (people): names are needed everywhere to show owners
create policy "Enable read access for authenticated users" on public.sales for select to authenticated using (true);

-- Working roles: everybody reads own roles, the sales head and administrators read all, writes only through set_staff_roles
create policy "Read own roles or all as head" on public.staff_roles for select to authenticated using (
    sales_id = (select private.current_sales_id()) or (select private.is_sales_head()) or (select public.is_admin())
);

-- Business calendar: everybody reads, only administrators write
create policy "Enable read for authenticated" on public.business_settings for select to authenticated using (true);
create policy "Enable update for admins" on public.business_settings for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "Enable insert for admins" on public.business_settings for insert to authenticated with check ((select public.is_admin()));

-- Tags
create policy "Sales staff can read tags" on public.tags for select to authenticated using ((select private.is_sales_staff()));
create policy "Sales staff can insert tags" on public.tags for insert to authenticated with check ((select private.is_sales_staff()));
create policy "Sales staff can update tags" on public.tags for update to authenticated using ((select private.is_sales_staff()));
create policy "Sales staff can delete tags" on public.tags for delete to authenticated using ((select private.is_sales_staff()));

-- Tasks: own and unowned tasks, tasks of visible deals, everything for the sales head
create policy "Tasks are visible by role" on public.tasks for select to authenticated using (
    (select private.is_sales_head())
    or ((select private.has_role('manager')) and (
        sales_id is null
        or sales_id = (select private.current_sales_id())
        or (deal_id is not null and exists (select 1 from public.deals d where d.id = tasks.deal_id))
    ))
);
create policy "Sales staff can insert tasks" on public.tasks for insert to authenticated with check (
    (select private.is_sales_staff())
    and (deal_id is null or exists (select 1 from public.deals d where d.id = tasks.deal_id))
);
create policy "Tasks can be updated by role" on public.tasks for update to authenticated using (
    (select private.is_sales_head())
    or ((select private.has_role('manager')) and (
        sales_id is null
        or sales_id = (select private.current_sales_id())
        or (deal_id is not null and exists (select 1 from public.deals d where d.id = tasks.deal_id))
    ))
) with check (
    (select private.is_sales_staff())
    and (deal_id is null or exists (select 1 from public.deals d where d.id = tasks.deal_id))
);
create policy "Tasks can be deleted by role" on public.tasks for delete to authenticated using (
    (select private.is_sales_head())
    or ((select private.has_role('manager')) and (
        sales_id is null
        or sales_id = (select private.current_sales_id())
        or (deal_id is not null and exists (select 1 from public.deals d where d.id = tasks.deal_id))
    ))
);

-- Configuration (admin-only for writes)
create policy "Enable read for authenticated" on public.configuration for select to authenticated using (true);
create policy "Enable insert for admins" on public.configuration for insert to authenticated with check (public.is_admin());
create policy "Enable update for admins" on public.configuration for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Favicons excluded domains
create policy "Enable access for authenticated users only" on public.favicons_excluded_domains to authenticated using (true) with check (true);

-- Production orders: the workshop sees every order handed over, a manager the orders of visible deals
alter table public.production_orders enable row level security;
alter table public.production_order_materials enable row level security;
alter table public.order_stage_history enable row level security;
alter table public.notification_events enable row level security;

-- The sales people see the tasks of every workshop, a workshop employee only the tasks of the own workshop
create policy "Orders are visible by role" on public.production_orders for select to authenticated using (
    (select private.is_sales_staff())
    or (select private.has_shop_role(shop))
    -- a designer who may send to the workshops sees the tasks of the deals of the design stages
    or ((select private.can_dispatch()) and exists (select 1 from public.deals d where d.id = production_orders.deal_id))
);
create policy "Materials follow order visibility" on public.production_order_materials for select to authenticated using (
    exists (select 1 from public.production_orders o where o.id = production_order_materials.order_id)
);
create policy "Order history follows order visibility" on public.order_stage_history for select to authenticated using (
    exists (select 1 from public.production_orders o where o.id = order_stage_history.order_id)
);
create policy "Notifications belong to their recipient" on public.notification_events for select to authenticated using (
    recipient_sales_id = (select private.current_sales_id())
);

-- Payments follow the visibility of the deal and are written only by register_payment
alter table public.deal_payments enable row level security;
create policy "Payments follow deal visibility" on public.deal_payments for select to authenticated using (
    (select private.is_sales_staff()) and exists (select 1 from public.deals d where d.id = deal_payments.deal_id)
);

-- Sources of leads and partner links: read by the sales staff, written only by the RPCs of the administrators and the sales head
alter table public.lead_sources enable row level security;
alter table public.lead_partners enable row level security;
create policy "Sales staff can read lead sources" on public.lead_sources for select to authenticated using ((select private.is_sales_staff()) or (select private.can_manage_intake()));
create policy "Sales staff can read lead partners" on public.lead_partners for select to authenticated using ((select private.is_sales_staff()) or (select private.can_manage_intake()));

-- Files and links of the deal: follow the visibility of the deal (the designer sees the deals of the design stages)
alter table public.deal_materials enable row level security;
create policy "Deal materials follow deal visibility" on public.deal_materials for select to authenticated using (
    exists (select 1 from public.deals d where d.id = deal_materials.deal_id)
);

-- Parts of the order: follow the visibility of the deal
alter table public.deal_parts enable row level security;
create policy "Deal parts follow deal visibility" on public.deal_parts for select to authenticated using (
    exists (select 1 from public.deals d where d.id = deal_parts.deal_id)
);

-- Notes of the workshops: the sales people and the workshop of the task read them, the installer reads the ones meant for the installer
alter table public.production_order_notes enable row level security;
create policy "Order notes follow the workshop" on public.production_order_notes for select to authenticated using (
    (select private.is_sales_staff())
    or exists (select 1 from public.production_orders o where o.id = production_order_notes.order_id and (select private.has_shop_role(o.shop)))
);

-- Partial departures are read by the sales people and the installers; they are written by the command only
alter table public.install_departures enable row level security;
create policy "Departures are visible to sales and installers" on public.install_departures for select to authenticated using (
  (select private.is_sales_staff()) or (select private.is_installer())
);

-- Offices: the office decides which deals, customers and tasks a person sees, on top of the working role.
-- The restrictive policies are combined with the policies above: both must allow the row.
-- A person without an office (the owner, the administrator, the workshops, the installers) sees every office.
alter table public.offices enable row level security;
create policy "Offices are visible to everyone who works" on public.offices for select to authenticated using (true);

create policy "Office scope" on public.companies as restrictive for all to authenticated
    using ((select private.office_scope()) = 0 or office_id = (select private.office_scope()))
    with check ((select private.office_scope()) = 0 or office_id = (select private.office_scope()));
create policy "Office scope" on public.contacts as restrictive for all to authenticated
    using ((select private.office_scope()) = 0 or office_id = (select private.office_scope()))
    with check ((select private.office_scope()) = 0 or office_id = (select private.office_scope()));
create policy "Office scope" on public.deals as restrictive for all to authenticated
    using ((select private.office_scope()) = 0 or office_id = (select private.office_scope()))
    with check ((select private.office_scope()) = 0 or office_id = (select private.office_scope()));
create policy "Office scope" on public.lead_partners as restrictive for all to authenticated
    using ((select private.office_scope()) = 0 or office_id = (select private.office_scope()))
    with check ((select private.office_scope()) = 0 or office_id = (select private.office_scope()));
create policy "Office scope" on public.production_orders as restrictive for all to authenticated
    using ((select private.office_scope()) = 0 or office_id = (select private.office_scope()))
    with check ((select private.office_scope()) = 0 or office_id = (select private.office_scope()));
-- Notes of a customer follow the customer
create policy "Office scope" on public.contact_notes as restrictive for all to authenticated
    using ((select private.office_scope()) = 0 or exists (select 1 from public.contacts c where c.id = contact_notes.contact_id))
    with check ((select private.office_scope()) = 0 or exists (select 1 from public.contacts c where c.id = contact_notes.contact_id));
-- Tasks follow their deal, else their customer; a task of nobody's deal stays with its person
create policy "Office scope" on public.tasks as restrictive for all to authenticated
    using ((select private.office_scope()) = 0 or (
        case
            when deal_id is not null then exists (select 1 from public.deals d where d.id = tasks.deal_id)
            when contact_id is not null then exists (select 1 from public.contacts c where c.id = tasks.contact_id)
            else sales_id is null or sales_id = (select private.current_sales_id())
        end))
    with check ((select private.office_scope()) = 0 or (
        case
            when deal_id is not null then exists (select 1 from public.deals d where d.id = tasks.deal_id)
            when contact_id is not null then exists (select 1 from public.contacts c where c.id = tasks.contact_id)
            else sales_id is null or sales_id = (select private.current_sales_id())
        end));
-- Notes of the workshops and departures follow the task of the workshop / the deal
create policy "Office scope" on public.production_order_notes as restrictive for select to authenticated
    using ((select private.office_scope()) = 0 or exists (select 1 from public.production_orders o where o.id = production_order_notes.order_id));
create policy "Office scope" on public.install_departures as restrictive for select to authenticated
    using ((select private.office_scope()) = 0 or exists (select 1 from public.deals d where d.id = install_departures.deal_id));

-- A person with an office sees the people of that office and the people who work for every office
create policy "Office scope" on public.sales as restrictive for select to authenticated
    using ((select private.office_scope()) = 0 or office_id is null or office_id = (select private.office_scope()) or user_id = (select auth.uid()));
