-- =====================================================================
--  FAMILY KART RACING · TIENDA DIGITAL · esquema de Supabase (Postgres)
--  Ejecutar con `supabase db push` o pegarlo en SQL Editor.
--  Acceso: solo el backend (service_role) escribe. Los administradores
--  (tabla fkr_admins) pueden leer desde el panel. El público no ve nada.
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- pedidos
create table if not exists public.orders (
  id                  bigint generated always as identity primary key,
  order_id            text not null unique,                       -- FKR-261218-7KQ2M
  customer_name       text,
  customer_email      text,
  product_id          text not null,
  amount              integer not null check (amount >= 0),       -- en centavos (39900 = $399.00)
  currency            text not null default 'mxn',
  stripe_session_id   text not null unique,                       -- una sesión de Checkout = un pedido
  stripe_payment_id   text unique,                                -- PaymentIntent (pi_…)
  stripe_price_id     text,
  livemode            boolean not null default false,
  payment_status      text not null default 'pending_payment'
                      check (payment_status in ('pending_payment','paid','failed','refunded')),
  delivery_status     text not null default 'pending'
                      check (delivery_status in ('pending','preparing','ready','delivered','failed')),
  requires_manual     boolean not null default false,             -- edición que necesita preparación manual
  download_url        text,                                       -- página privada /descarga/?t=…
  download_token      text unique,
  download_expires_at timestamptz,
  downloads           integer not null default 0,
  max_downloads       integer not null default 5,
  attribution         jsonb not null default '{}'::jsonb,         -- utm_*, fbclid, gclid, ttclid…
  consent_ads         boolean not null default false,             -- aceptó cookies de medición
  purchase_event_id   text,                                       -- deduplicación Pixel / Conversions API
  n8n_notified_at     timestamptz,
  n8n_attempts        integer not null default 0,
  last_error          text,
  created_at          timestamptz not null default now(),
  paid_at             timestamptz,
  delivered_at        timestamptz,
  updated_at          timestamptz not null default now(),
  constraint email_valido check (customer_email is null or customer_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);
create index if not exists orders_created_idx on public.orders (created_at desc);
create index if not exists orders_estado_idx on public.orders (payment_status, delivery_status);
create index if not exists orders_email_idx on public.orders (lower(customer_email));

-- ---------------------------------------------------------------- eventos de Stripe (idempotencia)
create table if not exists public.stripe_events (
  event_id     text primary key,                                  -- evt_… : un evento se procesa una sola vez
  type         text not null,
  session_id   text,
  livemode     boolean not null default false,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  result       text
);

-- ---------------------------------------------------------------- bitácora
create table if not exists public.order_log (
  id         bigint generated always as identity primary key,
  order_id   text not null references public.orders(order_id) on delete cascade,
  evento     text not null,
  detalle    jsonb not null default '{}'::jsonb,
  creado_por text not null default 'sistema',
  created_at timestamptz not null default now()
);
create index if not exists order_log_order_idx on public.order_log (order_id, created_at);

-- ---------------------------------------------------------------- administradores del panel
create table if not exists public.fkr_admins (
  user_id    uuid primary key,                                    -- auth.users.id
  email      text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- ajustes que cambia el panel (precio activo, archivo del juego)
create table if not exists public.fkr_settings (
  key        text primary key,          -- 'stripe_price_id' | 'apk_path' | 'apk_version'
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- ---------------------------------------------------------------- utilidades
create or replace function public.fkr_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders for each row execute function public.fkr_touch();

-- Número de pedido legible: FKR-AAMMDD-XXXXX (alfabeto sin 0/O/1/I)
create or replace function public.fkr_new_order_id() returns text language plpgsql volatile as $$
declare
  alfabeto constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  b bytea := gen_random_bytes(5);
  s text := '';
  i int;
begin
  for i in 0..4 loop s := s || substr(alfabeto, (get_byte(b, i) % 32) + 1, 1); end loop;
  return 'FKR-' || to_char(now() at time zone 'America/Mexico_City', 'YYMMDD') || '-' || s;
end $$;

create or replace function public.fkr_is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.fkr_admins where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------- registrar un pago (lo llama el webhook)
-- Idempotente: la misma sesión de Checkout nunca crea dos pedidos.
create or replace function public.fkr_upsert_order(
  p_session_id text, p_payment_id text, p_name text, p_email text, p_product_id text, p_price_id text,
  p_amount integer, p_currency text, p_livemode boolean, p_payment_status text,
  p_requires_manual boolean, p_attribution jsonb, p_consent boolean
) returns public.orders language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  insert into public.orders as t (order_id, customer_name, customer_email, product_id, stripe_price_id, amount, currency,
                                  stripe_session_id, stripe_payment_id, livemode, payment_status, requires_manual,
                                  attribution, consent_ads, purchase_event_id, paid_at)
  values (public.fkr_new_order_id(), left(p_name, 120), lower(left(p_email, 254)), p_product_id, p_price_id, p_amount, lower(p_currency),
          p_session_id, p_payment_id, coalesce(p_livemode, false), p_payment_status, coalesce(p_requires_manual, false),
          coalesce(p_attribution, '{}'::jsonb), coalesce(p_consent, false), 'purchase_' || p_session_id,
          case when p_payment_status = 'paid' then now() end)
  on conflict (stripe_session_id) do update set
    stripe_payment_id = coalesce(excluded.stripe_payment_id, t.stripe_payment_id),
    customer_name     = coalesce(t.customer_name, excluded.customer_name),
    customer_email    = coalesce(t.customer_email, excluded.customer_email),
    -- un pedido pagado o reembolsado no retrocede a pendiente/fallido
    payment_status    = case
                          when t.payment_status = 'refunded' then 'refunded'
                          when t.payment_status = 'paid' and excluded.payment_status in ('pending_payment','failed') then 'paid'
                          else excluded.payment_status end,
    paid_at           = coalesce(t.paid_at, case when excluded.payment_status = 'paid' then now() end)
  returning * into o;
  insert into public.order_log (order_id, evento, detalle)
  values (o.order_id, 'pago:' || o.payment_status, jsonb_build_object('session', p_session_id, 'payment', p_payment_id));
  return o;
end $$;

-- ---------------------------------------------------------------- crear el acceso de descarga (lo llama n8n)
-- Genera un token individual (no adivinable) y la URL de la página privada de descarga.
create or replace function public.fkr_issue_access(
  p_order_id text, p_site_url text, p_days integer default 30, p_max_downloads integer default 5
) returns table (order_id text, download_url text, expires_at timestamptz, requires_manual boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare o public.orders; tok text;
begin
  select * into o from public.orders where orders.order_id = p_order_id for update;
  if not found then raise exception 'pedido % no existe', p_order_id; end if;
  if o.payment_status <> 'paid' then raise exception 'pedido % sin pago confirmado (%)', p_order_id, o.payment_status; end if;
  if o.requires_manual and o.delivery_status in ('pending','preparing') then
    update public.orders set delivery_status = 'preparing' where id = o.id;
    insert into public.order_log (order_id, evento) values (o.order_id, 'entrega:preparando');
    return query select o.order_id, null::text, null::timestamptz, true;
    return;
  end if;
  tok := coalesce(o.download_token, translate(encode(gen_random_bytes(24), 'base64'), '+/=', '-_'));
  update public.orders set
    download_token      = tok,
    download_url        = rtrim(p_site_url, '/') || '/descarga/?t=' || tok,
    download_expires_at = greatest(coalesce(download_expires_at, now()), now() + make_interval(days => p_days)),
    max_downloads       = greatest(max_downloads, downloads + p_max_downloads),  -- cada reenvío da descargas nuevas
    delivery_status     = case when delivery_status = 'delivered' then 'delivered' else 'ready' end
  where id = o.id
  returning orders.download_url, orders.download_expires_at into o.download_url, o.download_expires_at;
  insert into public.order_log (order_id, evento, detalle) values (o.order_id, 'entrega:acceso', jsonb_build_object('vence', o.download_expires_at));
  return query select o.order_id, o.download_url, o.download_expires_at, false;
end $$;

-- ---------------------------------------------------------------- marcar entregado / fallido (lo llama n8n)
create or replace function public.fkr_set_delivery(p_order_id text, p_status text, p_error text default null)
returns public.orders language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if p_status not in ('preparing','ready','delivered','failed') then raise exception 'estado de entrega inválido: %', p_status; end if;
  update public.orders set
    delivery_status = p_status,
    delivered_at    = case when p_status = 'delivered' then coalesce(delivered_at, now()) else delivered_at end,
    last_error      = case when p_status = 'failed' then left(p_error, 500) else null end
  where order_id = p_order_id returning * into o;
  if not found then raise exception 'pedido % no existe', p_order_id; end if;
  insert into public.order_log (order_id, evento, detalle) values (p_order_id, 'entrega:' || p_status, jsonb_build_object('error', p_error));
  return o;
end $$;

-- ---------------------------------------------------------------- consumir una descarga (lo llama la función download)
-- Atómico: valida token, pago, vigencia y límite, y suma 1 descarga.
create or replace function public.fkr_consume_download(p_token text, p_consume boolean default true)
returns table (codigo text, order_id text, downloads integer, max_downloads integer, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare o public.orders;
begin
  select * into o from public.orders where download_token = p_token for update;
  if not found then return query select 'invalido', null::text, 0, 0, null::timestamptz; return; end if;
  if o.payment_status <> 'paid' then return query select 'no_pagado', o.order_id, o.downloads, o.max_downloads, o.download_expires_at; return; end if;
  if o.download_expires_at is null or o.download_expires_at < now() then return query select 'vencido', o.order_id, o.downloads, o.max_downloads, o.download_expires_at; return; end if;
  if p_consume then
    if o.downloads >= o.max_downloads then return query select 'agotado', o.order_id, o.downloads, o.max_downloads, o.download_expires_at; return; end if;
    update public.orders set downloads = downloads + 1 where id = o.id returning orders.downloads into o.downloads;
    insert into public.order_log (order_id, evento, detalle) values (o.order_id, 'descarga', jsonb_build_object('n', o.downloads));
  end if;
  return query select 'ok', o.order_id, o.downloads, o.max_downloads, o.download_expires_at;
end $$;

-- ---------------------------------------------------------------- resumen para el panel
create or replace view public.fkr_resumen with (security_invoker = true) as
select
  count(*) filter (where payment_status = 'paid')                                  as ventas_pagadas,
  coalesce(sum(amount) filter (where payment_status = 'paid'), 0)                  as ingresos_centavos,
  count(*) filter (where payment_status = 'paid' and delivery_status = 'delivered') as entregadas,
  count(*) filter (where payment_status = 'paid' and delivery_status <> 'delivered') as pendientes_entrega,
  count(*) filter (where payment_status = 'pending_payment')                       as pagos_pendientes,
  count(*) filter (where payment_status = 'refunded')                              as reembolsadas,
  count(*) filter (where payment_status = 'paid' and livemode)                     as ventas_reales
from public.orders;

-- ---------------------------------------------------------------- seguridad (RLS)
alter table public.orders        enable row level security;
alter table public.stripe_events enable row level security;
alter table public.order_log     enable row level security;
alter table public.fkr_admins    enable row level security;
alter table public.fkr_settings  enable row level security;

drop policy if exists "admins leen pedidos" on public.orders;
create policy "admins leen pedidos" on public.orders for select to authenticated using (public.fkr_is_admin());
drop policy if exists "admins leen bitacora" on public.order_log;
create policy "admins leen bitacora" on public.order_log for select to authenticated using (public.fkr_is_admin());
drop policy if exists "admins se ven" on public.fkr_admins;
create policy "admins se ven" on public.fkr_admins for select to authenticated using (user_id = auth.uid());
drop policy if exists "admins leen ajustes" on public.fkr_settings;
create policy "admins leen ajustes" on public.fkr_settings for select to authenticated using (public.fkr_is_admin());
-- stripe_events: sin políticas = solo service_role. Los cambios de ajustes pasan por la función admin.

-- Las funciones que escriben solo las puede ejecutar el backend.
revoke all on function public.fkr_upsert_order(text,text,text,text,text,text,integer,text,boolean,text,boolean,jsonb,boolean) from public, anon, authenticated;
revoke all on function public.fkr_issue_access(text,text,integer,integer) from public, anon, authenticated;
revoke all on function public.fkr_set_delivery(text,text,text) from public, anon, authenticated;
revoke all on function public.fkr_consume_download(text,boolean) from public, anon, authenticated;
revoke all on function public.fkr_new_order_id() from public, anon, authenticated;
grant execute on function public.fkr_upsert_order(text,text,text,text,text,text,integer,text,boolean,text,boolean,jsonb,boolean) to service_role;
grant execute on function public.fkr_issue_access(text,text,integer,integer) to service_role;
grant execute on function public.fkr_set_delivery(text,text,text) to service_role;
grant execute on function public.fkr_consume_download(text,boolean) to service_role;
grant execute on function public.fkr_new_order_id() to service_role;
revoke all on public.fkr_resumen from anon;
grant select on public.fkr_resumen to authenticated;

-- ---------------------------------------------------------------- almacenamiento privado del APK
-- Bucket privado: el archivo nunca tiene URL pública; solo enlaces firmados de pocos minutos.
do $$ begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('juego', 'juego', false, 209715200)
    on conflict (id) do update set public = false;
  end if;
end $$;
