-- 0008_order_emails.sql
-- Follow-up e-mails: order confirmation, "shipped" notice (with optional
-- tracking details), new-order notice to the studio, course confirmation.
-- The *_email_at columns make sure each e-mail is sent only once.
-- Run once in the Supabase SQL Editor. Safe to re-run.

alter table public.orders
  add column if not exists tracking_info         text not null default '',  -- shown to the customer
  add column if not exists confirmation_email_at timestamptz,
  add column if not exists admin_email_at        timestamptz,
  add column if not exists shipped_email_at      timestamptz;

alter table public.enrollments
  add column if not exists confirmation_email_at timestamptz;

-- Grants already cover these columns (table-level):
--   orders: authenticated select/update (RLS: own rows / admins),
--           service_role select/insert/update
--   enrollments: service_role select/insert/update
-- Repeated here so this file also works on its own.
grant select, update on public.orders to authenticated;
grant select, insert, update on public.orders to service_role;
grant select, insert, update on public.enrollments to service_role;
grant select on public.admins to service_role;
