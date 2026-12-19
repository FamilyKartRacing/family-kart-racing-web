# Stripe

Se usa **Checkout en modo `payment`** (pago único, nunca `subscription`). Por defecto, **Embedded Checkout** dentro de `/compra/`; con `checkoutMode: 'hosted'` se usa la página de Stripe, y sin backend se puede usar un **Payment Link**.

## 1. Modo de pruebas
Dashboard → activa **Test mode** (o un *sandbox*). Todo lo siguiente se hace ahí.

## 2. Producto y precio
1. Product catalog → **Add product**: nombre `Family Kart Racing`, descripción corta, imagen (`public/og-image.jpg`).
2. Precio: **One-off**, moneda **MXN**, importe = el precio que quieras probar.
3. Copia el **Price ID** (`price_…`) a `STRIPE_PRICE_ID`.

El precio que ve el cliente en la landing se lee de este Price en Stripe (función `product`), así que hay una sola fuente de verdad. El panel puede crear un Price nuevo y activarlo.

## 3. Métodos de pago
Settings → Payment methods: tarjeta ya viene. Para México puedes activar **OXXO** (pago en efectivo: el pedido queda *pendiente* y se entrega solo cuando Stripe confirma con `checkout.session.async_payment_succeeded`). Apple Pay / Google Pay aparecen solos cuando el navegador los admite.

## 4. Webhook
Developers → Webhooks → **Add endpoint**
- URL: `https://TU-PROYECTO.supabase.co/functions/v1/stripe-webhook`
- Eventos: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `charge.refunded`
- Copia el **Signing secret** (`whsec_…`) a `STRIPE_WEBHOOK_SECRET`.

Lo que hace el webhook en cada evento:
1. Verifica la firma con `STRIPE_WEBHOOK_SECRET` (si falla → 400).
2. Ignora eventos ya procesados (`stripe_events`).
3. **Vuelve a pedir la sesión a Stripe** (no confía en el cuerpo del evento) con sus líneas.
4. Exige: `mode = payment`, una sola línea, Price = el esperado, cantidad 1, moneda `mxn`, importe = precio del Price (y `EXPECTED_AMOUNT_CENTS` si lo pones), `product_id` de la sesión = `PRODUCT_ID`, mismo modo (prueba/real).
5. Solo con `payment_status = paid` marca el pedido pagado y avisa a n8n para entregar. Si algo no cuadra, **no entrega** y manda una alerta a Telegram.
6. Si n8n no responde, devuelve 500 para que Stripe reintente (hasta 3 días).

## 5. Claves
- `pk_test_…` → `site.config.js` (`stripePublishableKey`) — es pública.
- `sk_test_…` → solo en secretos de Supabase (`STRIPE_SECRET_KEY`). Nunca en el frontend ni en GitHub.

## 6. Tarjetas de prueba
- Pago correcto: `4242 4242 4242 4242`, cualquier fecha futura y CVC.
- Requiere autenticación 3D Secure: `4000 0025 0000 3155`.
- Rechazada: `4000 0000 0000 0002`.
- Fondos insuficientes: `4000 0000 0000 9995`.

Más: https://docs.stripe.com/testing

## 7. Probar el webhook en tu computadora
```bash
stripe login
stripe listen --forward-to https://TU-PROYECTO.supabase.co/functions/v1/stripe-webhook
stripe trigger checkout.session.completed
```

## 8. Pasar a real
Ver el final de [DESPLIEGUE.md](DESPLIEGUE.md). Sin `ALLOW_LIVE_PAYMENTS=true` el backend rechaza las claves `sk_live_`.
