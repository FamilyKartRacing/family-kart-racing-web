# n8n, correo y Telegram

## Importar
1. n8n → *Workflows* → *Import from file* → `n8n/family-kart-racing-entrega.json`.
2. El archivo **no trae credenciales**. Crea y asigna estas cuatro:

| Credencial | Nodos | Valor |
|---|---|---|
| **Header Auth** | `Webhook Stripe→n8n` | Name: `x-fkr-secret` · Value: el mismo texto que `N8N_WEBHOOK_SECRET` |
| **Supabase API** | nodos HTTP *Registrar entrega…* y *Estado: …* | Host: `https://TU-PROYECTO.supabase.co` · Service Role Secret |
| **SMTP** | nodos *Correo: …* | Datos de tu proveedor transaccional (Brevo, Resend, SES, Zoho…). Configura SPF/DKIM del dominio remitente. |
| **Telegram API** | nodos *Telegram: …* | Token del bot |

3. Nodo **Configuración**: cambia el remitente (`Family Kart Racing <ventas@tu-dominio>`) y el correo de respuesta.
4. Activa el workflow y copia la **Production URL** del webhook a `N8N_WEBHOOK_URL`.

## Qué hace

```
Webhook (Header Auth) → Configuración → Validar aviso (rechaza avisos de más de 10 min) → ¿Qué pasó?
  ├─ pago_confirmado / reenvio → fkr_issue_access (número de pedido ya creado + enlace privado)
  │     └─ ¿Edición manual?
  │          ├─ no → Correo "¡Tu Family Kart Racing está listo!" → estado delivered → Telegram venta
  │          └─ sí → Correo con formulario privado → estado preparing → Telegram "por preparar"
  │       (si el correo falla 3 veces → estado failed → Telegram alerta → error 500 → Stripe reintenta)
  ├─ pago_fallido → correo con enlace para reintentar → Telegram
  ├─ reembolso    → Telegram (el enlace ya quedó desactivado)
  └─ alerta       → Telegram (pago que no coincide con importe/moneda/producto)
```

La entrega solo ocurre si el backend ya verificó el pago. n8n no recibe datos de tarjeta.

## Ediciones con preparación manual
Pon `PRODUCT_REQUIRES_MANUAL=true` y `PERSONALIZATION_FORM_URL` (un formulario privado: Tally, Google Forms con cuenta, etc.). El cliente recibe confirmación + formulario. Cuando su juego esté listo, en el panel pulsa **Marcar listo y enviar**: se manda el correo con su enlace de descarga.

## Telegram
1. En Telegram habla con **@BotFather** → `/newbot` → guarda el token (va en la credencial de n8n, no en el código).
2. Escribe cualquier mensaje a tu bot (o agrégalo a un grupo).
3. Abre `https://api.telegram.org/bot<TOKEN>/getUpdates` y copia `chat.id` → `TELEGRAM_CHAT_ID`.

Mensaje de cada venta:
```
🏎️ ¡NUEVA VENTA DE FAMILY KART RACING!

Cliente: [nombre]
Producto: Family Kart Racing
Importe: $[cantidad] MXN
Estado: Pago confirmado
Pedido: [order_id]
Entrega: [estado]
```
Las ventas de prueba llegan con el prefijo 🧪 PRUEBA.

## Plantillas
`emails/*.html` y `emails/*.txt`. Si las editas, regenera el workflow con `node n8n/generar.mjs` y vuelve a importarlo.
