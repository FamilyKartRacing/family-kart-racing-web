# Pruebas de compra y entrega

## Automáticas
```bash
npm test               # flujo de compra completo (23 pruebas)
npm run build && npm run test:landing   # landing en Chrome móvil (con agente de Facebook) y escritorio
```
`npm test` usa una base Postgres real en memoria (PGlite) con la migración de `supabase/migrations`, y la librería oficial de Stripe para firmar los webhooks. Cubre:
- Producto y precio leídos del Price de Stripe; sesión embedded y hosted; rechazo de orígenes ajenos.
- Firma inválida → 400. Pago pagado → pedido, enlace y aviso a n8n; evento duplicado → no se entrega dos veces.
- Rechazo y alerta si no coinciden importe, moneda, Price, cantidad, producto o modo prueba/real.
- OXXO: pendiente → pagado (async_payment_succeeded); pago fallido.
- n8n caído → 500 para que Stripe reintente, y luego se entrega una sola vez.
- Descarga: límite de descargas, vencimiento, reemisión; sin pago no hay acceso.
- Edición manual, reembolso (desactiva la descarga), página de estado.
- Panel: requiere sesión y estar en `fkr_admins`; `anon` no lee pedidos (RLS).

`npm run test:landing` comprueba en las 9 páginas: sin errores de JavaScript, sin archivos 404, imágenes cargadas, 5 circuitos, CTA fijo en móvil, sin desbordamiento horizontal y que el video abre. Guarda capturas en `tests/capturas/`.

## Manual de punta a punta (modo de pruebas, tras desplegar)
1. Abre la landing con `?utm_source=prueba&utm_campaign=qa`.
2. *¡Quiero mi videojuego!* → paga con `4242 4242 4242 4242`.
3. Debes ver *Pago exitoso* con tu número de pedido (consultado al servidor).
4. Llega el correo "¡Tu Family Kart Racing está listo! [PRUEBA]" y el mensaje 🧪 en Telegram.
5. Abre el enlace del correo → *Descargar* → baja el APK. Repite hasta superar el límite: debe bloquearse.
6. En `/admin/` el pedido aparece *Pagado · Entregado*; prueba *Reenviar correo*.
7. Reembolsa el pago en Stripe → el pedido pasa a *Reembolsado* y el enlace deja de funcionar.
8. Repite con `4000 0000 0000 0002` (rechazada) y con *Cancelar* → página de cancelado con botón para reintentar.
