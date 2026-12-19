# Supabase: base de datos, almacenamiento y administradores

## Crear y migrar
1. Crea un proyecto en https://supabase.com (región cercana: `us-west` o `us-east`).
2. Aplica `supabase/migrations/20261218000000_tienda.sql` (SQL Editor → pegar y ejecutar, o `supabase link && supabase db push`).

Crea:

| Tabla / función | Para qué |
|---|---|
| `orders` | Pedidos: `order_id`, `customer_name`, `customer_email`, `product_id`, `amount` (centavos), `currency`, `stripe_session_id` (único), `stripe_payment_id`, `payment_status`, `delivery_status`, `download_url`, `created_at`, `delivered_at`, y control de enlace (token, vencimiento, descargas), atribución UTM y consentimiento. |
| `stripe_events` | Un registro por evento de Stripe ya procesado (evita duplicados). |
| `order_log` | Bitácora de cada cambio, descarga y acción administrativa. |
| `fkr_admins` | Usuarios con acceso al panel. |
| `fkr_settings` | Price activo y APK activo (los cambia el panel). |
| `fkr_resumen` | Vista con totales para el panel. |
| `fkr_upsert_order`, `fkr_issue_access`, `fkr_set_delivery`, `fkr_consume_download` | Lógica atómica; solo las ejecuta `service_role`. |

Estados: `payment_status` ∈ `pending_payment, paid, failed, refunded`; `delivery_status` ∈ `pending, preparing, ready, delivered, failed`. (Los siete estados pedidos se reparten entre las dos columnas para no mezclar pago con entrega.)

## Seguridad
- RLS activado en todas las tablas. `anon` no puede leer nada.
- Solo usuarios en `fkr_admins` leen pedidos (panel). Las escrituras las hacen las Edge Functions con `service_role`.
- La tienda no guarda datos de tarjeta: solo IDs de Stripe.
- El enlace del correo apunta a `/descarga/?t=TOKEN` (token aleatorio de 192 bits, caduca en `DOWNLOAD_LINK_DAYS`, máx. `DOWNLOAD_MAX` descargas). Cada descarga genera una URL firmada del bucket privado que dura `SIGNED_URL_MINUTES` minutos. El APK nunca tiene URL pública permanente.

## Subir el APK
Storage → bucket **juego** (privado, lo crea la migración) → sube `family-kart-racing-2.1.apk`, o súbelo después desde el panel (`/admin/`). El nombre debe coincidir con `APK_PATH`.

## Crear tu usuario administrador
1. Authentication → Users → *Add user* (correo + contraseña, marcar *Auto confirm*).
2. SQL Editor:
```sql
insert into public.fkr_admins (user_id, email)
select id, email from auth.users where email = 'TU-CORREO';
```
3. Authentication → Providers → Email: desactiva *Allow new users to sign up* para que nadie más pueda crear cuentas.
