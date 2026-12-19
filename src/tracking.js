// Medición: Meta Pixel, Google Analytics 4 y TikTok Pixel.
// - Nada se carga sin un ID configurado en site.config.js y sin el consentimiento del visitante.
// - Purchase solo se dispara desde /pago-exitoso/ cuando el backend confirma payment_status = paid,
//   una sola vez por compra y con el mismo event_id que la Conversions API del servidor (deduplicación).
import { CFG } from './config.js';
import { aceptoMedicion } from './consent.js';

let activo = false;
const cola = [];

function script(src) {
  const s = document.createElement('script');
  s.async = true; s.src = src;
  document.head.append(s);
}

export function activarMedicion() {
  if (activo || !aceptoMedicion()) return;
  activo = true;
  if (CFG.metaPixelId) {
    /* eslint-disable */
    !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments) }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; }(window, document);
    /* eslint-enable */
    script('https://connect.facebook.net/en_US/fbevents.js');
    window.fbq('init', CFG.metaPixelId);
  }
  if (CFG.ga4Id) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', { ad_storage: 'granted', analytics_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' });
    window.gtag('js', new Date());
    window.gtag('config', CFG.ga4Id, { send_page_view: false });
    script(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(CFG.ga4Id)}`);
  }
  if (CFG.tiktokPixelId) {
    /* eslint-disable */
    !function (w, d, t) { w.TiktokAnalyticsObject = t; var ttq = w[t] = w[t] || []; ttq.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent']; ttq.setAndDefer = function (t, e) { t[e] = function () { t.push([e].concat(Array.prototype.slice.call(arguments, 0))) } }; for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]); ttq.load = function (e, n) { var r = 'https://analytics.tiktok.com/i18n/pixel/events.js'; ttq._i = ttq._i || {}; ttq._i[e] = []; ttq._i[e]._u = r; ttq._t = ttq._t || {}; ttq._t[e] = +new Date; ttq._o = ttq._o || {}; ttq._o[e] = n || {}; var s = d.createElement('script'); s.type = 'text/javascript'; s.async = !0; s.src = r + '?sdkid=' + e + '&lib=' + t; d.head.appendChild(s) }; }(window, document, 'ttq');
    /* eslint-enable */
    window.ttq.load(CFG.tiktokPixelId);
  }
  while (cola.length) cola.shift()();
}

const enCola = (fn) => (activo ? fn() : cola.push(fn));

export function pageView() {
  enCola(() => {
    window.fbq?.('track', 'PageView');
    window.gtag?.('event', 'page_view', { page_location: location.href, page_title: document.title });
    window.ttq?.page();
  });
}

const producto = (valor) => ({ content_ids: [CFG.producto.id], content_type: 'product', content_name: CFG.producto.nombre, currency: 'MXN', ...(valor ? { value: valor } : {}) });

/** ViewContent: una vez por visita, cuando el visitante ve el producto (video o tarjeta de precio). */
let vistoContenido = false;
export function viewContent(valor, origen) {
  if (vistoContenido) return; vistoContenido = true;
  enCola(() => {
    window.fbq?.('track', 'ViewContent', producto(valor));
    window.gtag?.('event', 'view_item', { currency: 'MXN', value: valor || undefined, items: [{ item_id: CFG.producto.id, item_name: CFG.producto.nombre }], origen });
    window.ttq?.track('ViewContent', { contents: [{ content_id: CFG.producto.id, content_name: CFG.producto.nombre }], content_type: 'product', currency: 'MXN', value: valor || undefined });
  });
}

export function initiateCheckout(valor, eventId) {
  enCola(() => {
    window.fbq?.('track', 'InitiateCheckout', producto(valor), { eventID: eventId });
    window.gtag?.('event', 'begin_checkout', { currency: 'MXN', value: valor || undefined, items: [{ item_id: CFG.producto.id, item_name: CFG.producto.nombre }] });
    window.ttq?.track('InitiateCheckout', { contents: [{ content_id: CFG.producto.id }], content_type: 'product', currency: 'MXN', value: valor || undefined }, { event_id: eventId });
  });
}

/**
 * Purchase. Llamar SOLO con un pago confirmado por el servidor (payment_status = paid).
 * `eventId` debe ser el mismo que usa el servidor en la Conversions API: `purchase_<stripe_session_id>`.
 */
export function purchase({ valor, moneda = 'MXN', pedido, eventId }) {
  const clave = `fkr-purchase-${eventId}`;
  try { if (localStorage.getItem(clave)) return false; localStorage.setItem(clave, '1'); } catch { /* sin almacenamiento */ }
  enCola(() => {
    window.fbq?.('track', 'Purchase', { ...producto(valor), currency: moneda.toUpperCase(), value: valor }, { eventID: eventId });
    window.gtag?.('event', 'purchase', { transaction_id: pedido, currency: moneda.toUpperCase(), value: valor, items: [{ item_id: CFG.producto.id, item_name: CFG.producto.nombre, price: valor, quantity: 1 }] });
    window.ttq?.track('CompletePayment', { contents: [{ content_id: CFG.producto.id, quantity: 1, price: valor }], content_type: 'product', currency: moneda.toUpperCase(), value: valor }, { event_id: eventId });
  });
  return true;
}
