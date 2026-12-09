-- 0009_refund_emails.sql
-- Refund e-mails: remember how much has been refunded so far, so each new
-- refund (full or partial) is e-mailed once, even if Stripe repeats the event.
-- Run once in the Supabase SQL Editor. Safe to re-run.

alter table public.orders
  add column if not exists refunded_hkd integer not null default 0;

alter table public.enrollments
  add column if not exists refunded_hkd integer not null default 0;

-- Table-level grants already cover the new columns; repeated so this file
-- also works on its own.
grant select, insert, update on public.orders to service_role;
grant select, insert, update on public.enrollments to service_role;
