-- 0007_shop.sql
-- 樂器商店: products (brands / categories), sizes with price + stock,
-- orders paid through Stripe, shop settings, product photos, and an admin
-- role (admin.html) that only the accounts in public.admins have.
-- Run once in the Supabase SQL Editor. Safe to re-run.

-- ------------------------------------------------------------------
-- Admins
-- ------------------------------------------------------------------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  created_at timestamptz not null default now()
);

-- true when the logged-in user is an admin (used by the policies below)
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

-- Studio super-admin account (must have logged in to the site once)
insert into public.admins (user_id, email)
select id, email from auth.users where lower(email) = 'tomleeviolin@gmail.com'
on conflict (user_id) do nothing;

alter table public.admins enable row level security;
drop policy if exists "admins: see own row" on public.admins;
create policy "admins: see own row" on public.admins
  for select to authenticated using (user_id = auth.uid());

-- ------------------------------------------------------------------
-- Products and their sizes / options
-- ------------------------------------------------------------------
create table if not exists public.products (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]+$'),
  brand       text not null default '',
  name        text not null,
  category    text not null default 'violin' check (category in ('violin', 'accessory')),
  summary     text not null default '',            -- one line on the shop card
  description text not null default '',            -- product page, line breaks kept
  images      jsonb not null default '[]'::jsonb,  -- ["https://…/product-images/…", …]
  status      text not null default 'draft' check (status in ('draft', 'published')),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.product_variants (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  label      text not null,                         -- e.g. 1/4、4/4、黑色
  price_hkd  integer not null check (price_hkd > 0),
  stock      integer not null default 0 check (stock >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists product_variants_product_idx on public.product_variants(product_id, sort_order);

drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();
drop trigger if exists product_variants_touch on public.product_variants;
create trigger product_variants_touch before update on public.product_variants
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------------------
-- Shop settings (one row)
-- ------------------------------------------------------------------
create table if not exists public.shop_settings (
  id                     integer primary key default 1 check (id = 1),
  pickup_enabled         boolean not null default true,
  pickup_address         text not null default '[自取地址待補充]',
  pickup_hours           text not null default '[自取時間待補充]',
  delivery_enabled       boolean not null default true,
  delivery_fee_hkd       integer not null default 80 check (delivery_fee_hkd >= 0),
  free_delivery_over_hkd integer check (free_delivery_over_hkd is null or free_delivery_over_hkd > 0),
  delivery_note          text not null default '付款後約 3–5 個工作天送達（只限香港）。',
  updated_at             timestamptz not null default now()
);
insert into public.shop_settings (id) values (1) on conflict (id) do nothing;

drop trigger if exists shop_settings_touch on public.shop_settings;
create trigger shop_settings_touch before update on public.shop_settings
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------------------
-- Orders (written only by the Stripe webhook)
-- ------------------------------------------------------------------
create table if not exists public.orders (
  id                         uuid primary key default gen_random_uuid(),
  order_no                   bigint generated always as identity (start with 1001) unique,
  user_id                    uuid not null references auth.users(id) on delete restrict,
  product_id                 uuid references public.products(id) on delete set null,
  variant_id                 uuid references public.product_variants(id) on delete set null,
  product_name               text not null,          -- copy at time of purchase
  variant_label              text not null,
  quantity                   integer not null check (quantity > 0),
  unit_price_hkd             integer not null,
  shipping_hkd               integer not null default 0,
  amount_hkd                 integer not null,
  fulfilment                 text not null check (fulfilment in ('pickup', 'delivery')),
  customer_name              text not null default '',
  customer_whatsapp          text not null default '',
  customer_email             text not null default '',
  shipping_name              text,
  shipping_phone             text,
  shipping_address           text,
  status                     text not null default 'paid'
                             check (status in ('paid', 'ready', 'shipped', 'completed', 'refunded', 'cancelled')),
  admin_note                 text not null default '',
  stripe_checkout_session_id text not null unique,
  stripe_payment_intent_id   text,
  paid_at                    timestamptz not null default now(),
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);
create index if not exists orders_user_idx on public.orders(user_id, created_at desc);
create index if not exists orders_status_idx on public.orders(status, created_at desc);
create index if not exists orders_payment_intent_idx on public.orders(stripe_payment_intent_id);

drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

-- Take stock after a paid order (webhook only). Never below zero.
create or replace function public.shop_take_stock(p_variant uuid, p_qty integer) returns void
language sql security definer set search_path = public as $$
  update public.product_variants set stock = greatest(stock - p_qty, 0) where id = p_variant;
$$;
revoke all on function public.shop_take_stock(uuid, integer) from public, anon, authenticated;
grant execute on function public.shop_take_stock(uuid, integer) to service_role;

-- ------------------------------------------------------------------
-- API access (this project does not auto-grant tables)
-- ------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

grant select on public.admins to authenticated;
grant select on public.products, public.product_variants, public.shop_settings to anon, authenticated;
grant insert, update, delete on public.products, public.product_variants to authenticated;   -- admins only (RLS)
grant update on public.shop_settings to authenticated;                                         -- admins only (RLS)
grant select, update on public.orders to authenticated;                                        -- own / admins (RLS)

grant select on public.admins, public.products, public.product_variants, public.shop_settings to service_role;
grant select, insert, update on public.orders to service_role;
grant update on public.product_variants to service_role;

-- ------------------------------------------------------------------
-- Row level security
-- ------------------------------------------------------------------
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.shop_settings enable row level security;
alter table public.orders enable row level security;

drop policy if exists "shop: read published products" on public.products;
create policy "shop: read published products" on public.products
  for select to anon, authenticated using (status = 'published' or public.is_admin());
drop policy if exists "shop: admins add products" on public.products;
create policy "shop: admins add products" on public.products
  for insert to authenticated with check (public.is_admin());
drop policy if exists "shop: admins change products" on public.products;
create policy "shop: admins change products" on public.products
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "shop: admins remove products" on public.products;
create policy "shop: admins remove products" on public.products
  for delete to authenticated using (public.is_admin());

drop policy if exists "shop: read variants" on public.product_variants;
create policy "shop: read variants" on public.product_variants
  for select to anon, authenticated using (
    public.is_admin() or exists (
      select 1 from public.products p where p.id = product_variants.product_id and p.status = 'published'));
drop policy if exists "shop: admins add variants" on public.product_variants;
create policy "shop: admins add variants" on public.product_variants
  for insert to authenticated with check (public.is_admin());
drop policy if exists "shop: admins change variants" on public.product_variants;
create policy "shop: admins change variants" on public.product_variants
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "shop: admins remove variants" on public.product_variants;
create policy "shop: admins remove variants" on public.product_variants
  for delete to authenticated using (public.is_admin());

drop policy if exists "shop: read settings" on public.shop_settings;
create policy "shop: read settings" on public.shop_settings
  for select to anon, authenticated using (true);
drop policy if exists "shop: admins change settings" on public.shop_settings;
create policy "shop: admins change settings" on public.shop_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "orders: own or admin" on public.orders;
create policy "orders: own or admin" on public.orders
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "orders: admins update" on public.orders;
create policy "orders: admins update" on public.orders
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ------------------------------------------------------------------
-- Product photos: public bucket, only admins can upload / delete
-- ------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "product images: admins upload" on storage.objects;
create policy "product images: admins upload" on storage.objects
  for insert to authenticated with check (bucket_id = 'product-images' and public.is_admin());
drop policy if exists "product images: admins change" on storage.objects;
create policy "product images: admins change" on storage.objects
  for update to authenticated using (bucket_id = 'product-images' and public.is_admin());
drop policy if exists "product images: admins remove" on storage.objects;
create policy "product images: admins remove" on storage.objects
  for delete to authenticated using (bucket_id = 'product-images' and public.is_admin());

-- ------------------------------------------------------------------
-- Sample product (edit or replace it in admin.html)
-- ------------------------------------------------------------------
insert into public.products (slug, brand, name, category, summary, description, status, sort_order)
values ('starter-violin-set', '[品牌待定]', '入門小提琴套裝', 'violin',
        '琴、弓、琴盒及松香，適合初學兒童。',
        '[待 Tom sir 補充：型號、物料、套裝內容及特點]' || E'\n\n' || '套裝包括：小提琴、琴弓、琴盒、松香。',
        'published', 10)
on conflict (slug) do nothing;

insert into public.product_variants (product_id, label, price_hkd, stock, sort_order)
select p.id, v.label, v.price, v.stock, v.sort
from public.products p
join (values ('1/16', 1200, 3, 1), ('1/10', 1200, 3, 2), ('1/8', 1200, 3, 3), ('1/4', 1300, 3, 4),
             ('1/2', 1400, 3, 5), ('3/4', 1500, 3, 6), ('4/4', 1600, 3, 7)) as v(label, price, stock, sort) on true
where p.slug = 'starter-violin-set'
  and not exists (select 1 from public.product_variants pv where pv.product_id = p.id);
