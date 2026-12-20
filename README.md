# Family Kart Racing · Tienda web

Landing page de venta + pago con Stripe + entrega automática con n8n para el videojuego **Family Kart Racing 3.0 Family Edition** (Android).

> Estado: **modo de pruebas**. No se cobra dinero real. El backend se niega a usar claves `sk_live_` hasta que pongas `ALLOW_LIVE_PAYMENTS=true`, y eso solo debe hacerse cuando el precio definitivo esté aprobado.

## Qué incluye

| Parte | Dónde |
|---|---|
| Landing (Vite, HTML/CSS/JS sin frameworks, móvil primero) | `index.html`, `src/` |
| Configuración pública (precio de respaldo, claves públicas, píxeles) | `site.config.js` |
| Páginas de compra, éxito, pendiente, cancelado/reintento, descarga, legales | `compra/`, `pago-*/`, `descarga/`, `legal/` |
| Panel privado (ventas, pedidos, reenvíos, precio, APK) | `admin/`, `src/admin.js` |
| Backend seguro (Supabase Edge Functions, Deno) | `supabase/functions/` |
| Base de datos, RLS, almacenamiento privado | `supabase/migrations/20261218000000_tienda.sql` |
| Workflow de n8n importable (sin credenciales) | `n8n/family-kart-racing-entrega.json` |
| Plantillas de correo (HTML + texto) | `emails/` |
| Variables de entorno | `.env.example` |
| Pruebas | `tests/` |
| Imágenes y video (grabados del juego real) | `public/media/` |

## Arranque rápido

```bash
npm install
npm run dev          # http://localhost:5300
npm test             # 23 pruebas del flujo de compra (Postgres real en memoria + firmas reales de Stripe)
npm run build        # genera dist/
npm run test:landing # prueba en Chrome móvil y escritorio (requiere Chrome)
```

## Guías

1. [Despliegue](docs/DESPLIEGUE.md) — orden de pasos completo.
2. [Supabase](docs/SUPABASE.md) — base de datos, almacenamiento privado del APK y administradores.
3. [Stripe](docs/STRIPE.md) — producto, precio, webhook, pruebas y paso a producción.
4. [n8n, correo y Telegram](docs/N8N.md).
5. [Marketing y medición](docs/MARKETING.md) — Meta Pixel + CAPI, GA4, TikTok, UTM, consentimiento.
6. [Pruebas de compra y entrega](docs/PRUEBAS.md).

## Flujo

```
Landing ─▶ /compra (Stripe Embedded Checkout) ─▶ Stripe
                                                   │ checkout.session.completed / async_payment_*
                                                   ▼
                          Edge Function stripe-webhook (verifica firma, consulta la sesión,
                          valida importe+moneda+Price+producto, evita duplicados)
                                                   │ registra pedido en Supabase
                                                   ▼ POST autenticado (x-fkr-secret)
                                                  n8n ─▶ crea enlace privado ─▶ correo ─▶ Telegram
                                                   │
Cliente ─▶ /descarga/?t=… ─▶ Edge Function download ─▶ URL firmada de 10 min del bucket privado
```

La página de éxito **no** se usa como prueba de pago: solo consulta el estado real en el servidor.

## Lo que falta decidir (no inventado)

- Precio definitivo (`precioMXN` en `site.config.js` y el Price de Stripe).
- Correo/WhatsApp de soporte, datos del responsable en el aviso de privacidad y la política de reembolsos (`legal/`, marcados con `[COMPLETAR]`).
- Dominio final.
