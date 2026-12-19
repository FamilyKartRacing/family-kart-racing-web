# Marketing y medición

## Activar
En `site.config.js`: `metaPixelId`, `ga4Id`, `tiktokPixelId`. Vacíos = desactivados.
Del lado del servidor (secretos de Supabase): `META_PIXEL_ID` + `META_CAPI_TOKEN`, `TIKTOK_PIXEL_ID` + `TIKTOK_ACCESS_TOKEN`, `GA4_MEASUREMENT_ID` + `GA4_API_SECRET`.

## Consentimiento
Si hay algún ID configurado aparece un aviso de cookies. **Ningún píxel se carga hasta que el visitante acepta.** Si rechaza, se borran `_fbp`, `_ga`, `_ttp`. El pie de página tiene "Preferencias de cookies" para cambiar de opinión. La decisión viaja con la compra: el servidor solo manda conversiones si hubo consentimiento.

## Eventos
| Evento | Cuándo | Dónde |
|---|---|---|
| PageView | Al cargar cada página | Navegador |
| ViewContent | Al abrir el video o ver la sección de precio (una vez) | Navegador |
| InitiateCheckout | Al iniciar el pago en `/compra/` | Navegador |
| Purchase | **Solo con pago confirmado** | Servidor (CAPI / TikTok Events API / GA4 MP) desde el webhook + navegador en la página de éxito *después* de que el servidor confirma `paid` |

Deduplicación: ambos Purchase usan el mismo `event_id = purchase_<session_id>`; Meta y TikTok descartan el repetido. En el navegador además se guarda una marca local para no repetirlo al recargar.

## UTM
La landing guarda durante 30 días `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `fbclid`, `gclid`, `ttclid`. Viajan como metadata de la sesión de Stripe y quedan en `orders.attribution` → puedes ver en Supabase qué campaña generó cada venta.

Ejemplo para anuncios:
```
https://TU-SITIO/?utm_source=facebook&utm_medium=paid&utm_campaign=lanzamiento&utm_content=video-carreras
```

## Navegador de Facebook / Instagram
La página está probada con el agente de usuario del navegador interno de Facebook. Embedded Checkout funciona dentro; si algún método (por ejemplo Google Pay) no aparece ahí, `/compra/` muestra un aviso con la opción de abrir en el navegador.

## Material
`public/media/promo.mp4` (23 s, 960×540, gameplay real) sirve también como base para anuncios. Para Reels/TikTok conviene una versión vertical 9:16.
