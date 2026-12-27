import './styles.css';
import { CFG, api, tieneBackend, pintarPrecio, obtenerPrecio, marcarModoPrueba, botonWhatsapp } from './config.js';
botonWhatsapp();
import { iniciarConsent, aceptoMedicion } from './consent.js';
import { capturarAtribucion, datosAtribucion } from './atribucion.js';
import { activarMedicion, pageView, initiateCheckout } from './tracking.js';

const $ = (s) => document.querySelector(s);
const caja = $('#checkout');
const msg = $('[data-msg]');

capturarAtribucion();
iniciarConsent((ok) => { if (ok) activarMedicion(); });
pageView();
pintarPrecio();

const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
// Navegadores internos de Facebook, Instagram y TikTok: el checkout embebido funciona, pero si algo falla se usa la página de Stripe.
const navegadorInterno = /FBAN|FBAV|Instagram|musical_ly|Bytedance|TikTok/i.test(navigator.userAgent);

function error(texto, reintentar = true) {
  caja.innerHTML = '';
  caja.style.minHeight = '0';
  msg.innerHTML = `<div class="aviso error">${texto}</div>${reintentar ? '<button class="btn" type="button" data-otra><span>Intentar de nuevo</span></button>' : ''}`;
  msg.querySelector('[data-otra]')?.addEventListener('click', () => location.reload());
}

async function crearSesion(modo, eventId) {
  const r = await fetch(api('create-checkout-session'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      modo, // 'embedded' | 'hosted'
      productId: CFG.producto.id,
      atribucion: datosAtribucion(),
      consentimiento: aceptoMedicion(),
      eventId,
      origen: sessionStorage.getItem('fkr-origen') || '',
      pagina: location.href.slice(0, 500),
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Error ${r.status}`);
  if (d.livemode === false) marcarModoPrueba();
  return d;
}

function cargarStripeJs() {
  if (window.Stripe) return Promise.resolve(window.Stripe);
  return new Promise((ok, mal) => {
    const s = document.createElement('script');
    // Stripe.js debe cargarse siempre desde js.stripe.com (requisito PCI); nunca se empaqueta.
    s.src = 'https://js.stripe.com/endive/stripe.js';
    s.onload = () => ok(window.Stripe);
    s.onerror = () => mal(new Error('No se pudo cargar Stripe.js'));
    document.head.append(s);
  });
}

async function embebido(eventId) {
  if (!CFG.stripePublishableKey) throw new Error('Falta stripePublishableKey en site.config.js');
  const Stripe = await cargarStripeJs();
  const stripe = Stripe(CFG.stripePublishableKey);
  const fetchClientSecret = async () => (await crearSesion('embedded', eventId)).clientSecret;
  const crear = stripe.createEmbeddedCheckoutPage || stripe.initEmbeddedCheckout; // nombre nuevo y anterior
  const checkout = await crear.call(stripe, { fetchClientSecret });
  caja.innerHTML = '';
  checkout.mount('#checkout');
}

async function alojado(eventId) {
  const d = await crearSesion('hosted', eventId);
  location.assign(d.url);
}

// ------------------------------------------------------------ Mercado Pago (Checkout Pro)
// n8n crea la preferencia con el Access Token (secreto, solo en n8n) y devuelve el init_point.
// El cliente paga en la página de Mercado Pago y regresa a /pago-exitoso/, /pago-pendiente/ o /pago-cancelado/.
// La entrega la decide n8n al recibir el aviso (webhook) y consultar el pago aprobado, nunca el regreso del cliente.
async function mercadoPago(eventId, email = '') {
  const mp = CFG.mercadoPago || {};
  const abrir = (url) => {
    caja.innerHTML = '<div class="cargando"><div><div class="ruedita"></div>Abriendo el pago seguro de Mercado Pago…</div></div>';
    location.assign(url);
  };
  if (mp.crearPagoUrl) {
    const r = await fetch(mp.crearPagoUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        productId: CFG.producto.id,
        eventId,
        email,
        atribucion: datosAtribucion(),
        consentimiento: aceptoMedicion(),
        origen: sessionStorage.getItem('fkr-origen') || '',
        volver: new URL('.', location.href.replace(/compra\/.*$/, '')).href,
      }),
    });
    const d = await r.json().catch(() => ({}));
    const url = d.init_point || d.sandbox_init_point || d.url;
    if (!r.ok || !/^https:\/\/([a-z0-9-]+\.)*mercadopago\.com(\.mx)?\//i.test(url || '')) throw new Error(d.error || `Error ${r.status}`);
    abrir(url);
    return true;
  }
  if (mp.linkPagoUrl) { abrir(mp.linkPagoUrl); return true; }
  return false;
}

// Pide el correo de entrega ANTES de ir a Mercado Pago (ahí se envía el juego).
function pedirCorreo() {
  return new Promise((listo) => {
    caja.style.minHeight = '0';
    caja.innerHTML = `<form class="form-correo" novalidate>
      <label for="fkr-email">¿A qué correo te enviamos el juego?</label>
      <input id="fkr-email" name="email" type="email" inputmode="email" autocomplete="email" required placeholder="tucorreo@gmail.com">
      <label for="fkr-email2">Confírmalo</label>
      <input id="fkr-email2" name="email2" type="email" inputmode="email" autocomplete="email" required placeholder="Escríbelo otra vez">
      <p class="nota">Ahí te llegan el enlace de descarga y las instrucciones. Revisa que esté bien escrito.</p>
      <p class="aviso error" data-err hidden></p>
      <button class="btn btn-grande" type="submit"><span>Continuar al pago seguro</span></button>
    </form>`;
    const f = caja.querySelector('form');
    const err = f.querySelector('[data-err]');
    const guardado = localStorage.getItem('fkr-email') || '';
    if (guardado) { f.email.value = guardado; f.email2.value = guardado; }
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const a = f.email.value.trim().toLowerCase(), b = f.email2.value.trim().toLowerCase();
      const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(a);
      if (!ok) { err.textContent = 'Escribe un correo válido, por ejemplo nombre@gmail.com.'; err.hidden = false; f.email.focus(); return; }
      if (a !== b) { err.textContent = 'Los dos correos no coinciden. Revísalos.'; err.hidden = false; f.email2.focus(); return; }
      try { localStorage.setItem('fkr-email', a); } catch {}
      listo(a);
    });
  });
}

async function iniciar() {
  const p = await obtenerPrecio();
  const eventId = `checkout_${nuevoId()}`;
  initiateCheckout(p ? p.centavos / 100 : undefined, eventId);

  if (CFG.pasarela === 'mercadopago') {
    const mp = CFG.mercadoPago || {};
    let email = '';
    if (mp.crearPagoUrl) email = await pedirCorreo();
    try {
      if (!(await mercadoPago(eventId, email))) {
        const wa = CFG.whatsappSoporte ? ` Mientras tanto, puedes comprarlo por <a href="https://wa.me/${CFG.whatsappSoporte.replace(/\D/g, '')}?text=${encodeURIComponent('Hola, quiero comprar el Pack Family de 3 videojuegos')}" rel="noopener">WhatsApp</a>.` : '';
        error(`Estamos terminando de activar el pago en línea.${wa}`, false);
      }
    } catch (e) {
      console.warn('[mercado pago]', e);
      error(navegadorInterno
        ? 'No pudimos abrir el pago dentro de esta app. Toca ⋯ y elige «Abrir en el navegador», o inténtalo de nuevo.'
        : 'No pudimos abrir el pago en este momento. No se hizo ningún cobro. Inténtalo de nuevo en unos segundos.');
    }
    return;
  }

  // Sin backend: Stripe Payment Link (sitio 100 % estático)
  if (!tieneBackend()) {
    if (!CFG.paymentLinkUrl) { error('La tienda aún no está configurada para cobrar. Vuelve pronto.', false); return; }
    const u = new URL(CFG.paymentLinkUrl);
    u.searchParams.set('client_reference_id', nuevoId().replace(/[^a-zA-Z0-9_-]/g, ''));
    caja.innerHTML = '<div class="cargando"><div><div class="ruedita"></div>Abriendo el pago seguro de Stripe…</div></div>';
    location.assign(u.toString());
    return;
  }
  try {
    if (CFG.checkoutMode === 'hosted') await alojado(eventId);
    else await embebido(eventId);
  } catch (e) {
    console.warn('[checkout]', e);
    if (CFG.checkoutMode !== 'hosted') {
      try { await alojado(eventId); return; } catch (e2) { console.warn('[checkout alojado]', e2); }
    }
    error(navegadorInterno
      ? 'No pudimos abrir el pago dentro de esta app. Toca ⋯ y elige «Abrir en el navegador», o inténtalo de nuevo.'
      : 'No pudimos abrir el pago en este momento. No se hizo ningún cobro. Inténtalo de nuevo en unos segundos.');
  }
}
iniciar();

document.querySelectorAll('a[data-wa-compra]').forEach((a) => a.addEventListener('click', () => { window.fbq?.('track', 'Contact', { content_name: CFG.producto.nombre, origen: 'compra' }); }));
