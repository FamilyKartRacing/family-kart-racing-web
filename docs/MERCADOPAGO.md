# Cobro con Mercado Pago (Checkout Pro) + entrega automática con n8n

Workflow: `n8n/family-kart-racing-mercadopago.json` (se regenera con `node n8n/generar-mercadopago.mjs`). No trae credenciales.

## Cómo funciona
1. La página (`/compra/`) hace POST a `…/webhook/fkr-crear-pago`. n8n crea la preferencia con el precio que n8n tiene configurado (la página no decide el precio) y devuelve `init_point`.
2. El cliente paga en Mercado Pago (tarjeta, OXXO, saldo). Vuelve a `pago-exitoso/`, `pago-pendiente/` o `pago-cancelado/`.
3. Mercado Pago avisa a `…/webhook/fkr-aviso-mp`. n8n valida `x-signature` (si hay `secretoWebhook`), **consulta el pago a la API** y solo si está `approved`, en MXN, por el precio y con `external_reference` `fkr-…`:
   crea un enlace firmado de Supabase Storage (72 h) → manda el correo → marca el pago como entregado (no se repite) → avisa por Telegram.
4. `pago-exitoso/` consulta `…/webhook/fkr-estado-pago?payment_id=` para mostrar el estado (sin datos privados).

## Configuración
- Nodos **Config (crear)** y **Config (aviso)**: mismos valores (precio, `n8nUrl`, `supabaseUrl`, `rutaApk`, `remitente`, `telegramChatId`, `claveIphone`, `secretoWebhook`).
- Credenciales en n8n:
  - *Mercado Pago (Access Token)*: Header Auth, nombre `Authorization`, valor `Bearer <ACCESS_TOKEN>`.
  - *Supabase*: URL del proyecto + `service_role` (solo vive en n8n).
  - *SMTP* y *Telegram*.
- Supabase: bucket **privado** `juego` con el APK (nunca público).
- Mercado Pago → tu app → Webhooks: URL de producción de `fkr-aviso-mp`, evento **Pagos**; copia la clave secreta a `secretoWebhook`.
- Página: en `site.config.js` → `mercadoPago.crearPagoUrl` y `estadoPagoUrl` con las URLs de producción de n8n.

## Pruebas
Usa las credenciales y cuentas de prueba de Mercado Pago (comprador de prueba + tarjetas de prueba). El asunto del correo lleva `[PRUEBA]` cuando `live_mode` es falso.
