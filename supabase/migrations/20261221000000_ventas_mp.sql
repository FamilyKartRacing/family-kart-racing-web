-- Ventas de Mercado Pago (una fila por pago; evita entregas duplicadas)
create table if not exists public.fkr_ventas_mp (
  payment_id text primary key,
  referencia text not null,
  email text,
  nombre text,
  importe numeric,
  moneda text,
  metodo text,
  prueba boolean default false,
  estado text not null default 'enviando',
  error text,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
alter table public.fkr_ventas_mp enable row level security; -- solo la service_role (Edge Function) accede
