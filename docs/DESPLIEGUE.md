# Despliegue paso a paso

Arquitectura de bajo costo: todo cabe en planes gratuitos para empezar.

| Pieza | Servicio | Costo inicial |
|---|---|---|
| Frontend estático | GitHub Pages, Netlify, Cloudflare Pages o Vercel | gratis |
| Backend (pagos, descargas, panel) | Supabase Edge Functions | gratis (plan Free) |
| Base de datos + almacenamiento privado del APK | Supabase | gratis hasta 500 MB BD / 1 GB archivos |
| Automatización | n8n (n8n Cloud o autoalojado en un VPS) | desde ~US$5/mes autoalojado |
| Correo | SMTP transaccional (Brevo, Resend, Amazon SES, Zoho…) | gratis en volúmenes bajos |
| Pagos | Stripe | comisión por venta |

GitHub Pages es **solo estático**: ahí va la landing. Todo lo que usa claves secretas vive en Supabase.

## 1. Supabase
Sigue [SUPABASE.md](SUPABASE.md): crea el proyecto, aplica la migración, sube el APK al bucket privado `juego`, crea tu usuario administrador.

## 2. Stripe (modo de pruebas)
Sigue [STRIPE.md](STRIPE.md): producto, Price de pago único en MXN, endpoint de webhook.

## 3. Secretos del backend
```bash
cp .env.example supabase/.env      # rellena valores de PRUEBA
supabase secrets set --env-file supabase/.env
supabase functions deploy product create-checkout-session checkout-status stripe-webhook download admin
```
`supabase/config.toml` ya desactiva la verificación JWT de Supabase en estas funciones porque cada una hace su propia validación (firma de Stripe, token de descarga o sesión de administrador).

## 4. n8n
Sigue [N8N.md](N8N.md): importa `n8n/family-kart-racing-entrega.json`, crea las 4 credenciales y actívalo.

## 5. Frontend
Edita `site.config.js`:
```js
siteUrl: 'https://TU-USUARIO.github.io/family-kart-racing-web/',
apiBase: 'https://TU-PROYECTO.supabase.co/functions/v1',
stripePublishableKey: 'pk_test_…',
supabaseUrl: 'https://TU-PROYECTO.supabase.co',
supabaseAnonKey: 'eyJ…',      // clave anon (pública)
correoSoporte: '…',
```
Luego `npm run build` y publica la carpeta `dist/`.

### GitHub Pages
Repositorio → Settings → Pages → Source: **GitHub Actions**, y agrega un workflow que ejecute `npm ci && npm run build` y publique `dist/` con `actions/upload-pages-artifact` + `actions/deploy-pages`. Las rutas son relativas, así que funciona en `usuario.github.io/repo/` y en dominio propio.

> GitHub Pages exige repositorio público en cuentas gratuitas. Este repositorio no contiene secretos, pero si prefieres mantenerlo privado usa Netlify o Cloudflare Pages (gratis con repos privados), con comando `npm run build` y carpeta `dist`.

## 6. Prueba completa
[PRUEBAS.md](PRUEBAS.md).

## 7. Pasar a cobros reales (solo con el precio aprobado)
1. En Stripe (modo real): crea el mismo producto y el Price definitivo en MXN, y el endpoint de webhook real.
2. Cambia en los secretos: `STRIPE_SECRET_KEY=sk_live_…`, `STRIPE_PRICE_ID`, `STRIPE_WEBHOOK_SECRET` del endpoint real y `ALLOW_LIVE_PAYMENTS=true`.
3. En `site.config.js`: `stripePublishableKey: 'pk_live_…'` y `precioMXN`. Vuelve a publicar.
4. Haz una compra real pequeña y reembólsala desde Stripe para verificar todo el ciclo.
