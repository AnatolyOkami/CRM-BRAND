--
-- Storage
-- This file declares storage bucket policies.
--

create policy "Attachments 1mt4rzk_0" on storage.objects for select to authenticated using (bucket_id = 'attachments');
create policy "Attachments 1mt4rzk_1" on storage.objects for insert to authenticated with check (bucket_id = 'attachments');
create policy "Attachments 1mt4rzk_3" on storage.objects for delete to authenticated using (bucket_id = 'attachments');

-- Order files live in a private bucket: no public URL, every read passes these policies.
-- The first folder of a path is the deal id.
insert into storage.buckets (id, name, public)
values ('order-files', 'order-files', false)
on conflict (id) do nothing;

create policy "Order files can be read by the people who work on the order" on storage.objects for select to authenticated using (
    bucket_id = 'order-files'
    and (
        -- the sales people and the designer read the files of the deals they see (the deals follow their own rules)
        (((select private.is_sales_staff()) or (select private.is_designer()))
            and exists (select 1 from public.deals d where d.id = private.order_file_deal_id(storage.objects.name)))
        -- a workshop employee reads only the materials of the tasks of the own workshop
        or exists (
            select 1
            from public.production_order_materials m
            join public.production_orders o on o.id = m.order_id
            where m.file_path = storage.objects.name and (select private.has_shop_role(o.shop))
        )
        -- the files of the notes of the own workshop, and the ones meant for the installer
        or exists (
            select 1
            from public.production_order_notes n
            join public.production_orders o on o.id = n.order_id
            cross join lateral jsonb_array_elements(n.files) f
            where f ->> 'path' = storage.objects.name
              and ((select private.has_shop_role(o.shop)) or (n.for_installer and (select private.is_installer())))
        )
    )
);
create policy "Order files can be uploaded for visible deals" on storage.objects for insert to authenticated with check (
    bucket_id = 'order-files'
    and (
        (((select private.is_sales_staff()) or (select private.is_designer()))
            and exists (select 1 from public.deals d where d.id = private.order_file_deal_id(storage.objects.name)))
        -- a workshop employee attaches files to a note of a task of the own workshop
        or exists (
            select 1 from public.production_orders o
            where o.deal_id = private.order_file_deal_id(storage.objects.name) and (select private.has_shop_role(o.shop))
        )
    )
);
