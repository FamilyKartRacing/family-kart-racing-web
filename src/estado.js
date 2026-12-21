// Páginas de resultado: pago exitoso, pendiente y cancelado.
// La redirección NO es prueba de pago: siempre se consulta el estado real al backend (que pregunta a Stripe).
import './styles.css';
import { BASE, CFG, api, tieneBackend, formatoPrecio, pintarSoporte, marcarModoPrueba } from './config.js';
import { iniciarConsent } from './consent.js';
import { activarMedicion, pageView, purchase } from './tracking.js';

const $ = (s) => document.querySelector(s);
const estado = $('[data-estado]').dataset.estado;
const sid = new URLSearchParams(location.search).get('session_id');

iniciarConsent((ok) => { if (ok) activarMedicion(); });
pageView();
pintarSoporte();

const mostrar = (sel) => { const el = $(sel); if (el) el.hidden = false; $('[data-cargando]')?.remove(); };
function fallo(t) { const e = $('[data-error]'); if (e) { e.hidden = false; e.textContent = t; } $('[data-cargando]')?.remove(); }

async function consultar() {
  const r = await fetch(api(`checkout-status?session_id=${encodeURIComponent(sid)}`), { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`Estado ${r.status}`);
  return r.json();
}

const ENTREGA = { paid: 'en preparación', preparing: 'en preparación', ready: 'lista, enviando correo', delivered: 'entregado a tu correo electrónico', failed: 'con problema, te contactaremos' };

function pintarExito(d) {
  $('[data-pedido]').textContent = d.order_id || 'se asignará en unos segundos';
  $('[data-importe]').textContent = d.amount_total != null ? `${formatoPrecio(d.amount_total)} ${String(d.currency || '').toUpperCase()}` : '—';
  $('[data-email]').textContent = d.email_masked || 'tu correo';
  $('[data-entrega]').textContent = ENTREGA[d.delivery_status] || 'en preparación';
  mostrar('[data-ok]');
  // Purchase solo con pago confirmado y una sola vez (mismo event_id que la Conversions API del servidor)
  if (d.payment_status === 'paid' && d.purchase_event_id) {
    purchase({ valor: d.amount_total / 100, moneda: d.currency, pedido: d.order_id || sid, eventId: d.purchase_event_id });
  }
}

async function exito() {
  if (!tieneBackend() || !sid) { mostrar('[data-sin-verificar]'); return; }
  for (let i = 0; i < 6; i++) {
    try {
      const d = await consultar();
      if (d.livemode === false) marcarModoPrueba();
      if (d.status === 'complete' && d.payment_status === 'paid') { pintarExito(d); if (d.delivery_status !== 'delivered' && i < 5) { setTimeout(() => consultar().then((x) => { $('[data-pedido]').textContent = x.order_id || $('[data-pedido]').textContent; $('[data-entrega]').textContent = ENTREGA[x.delivery_status] || 'en preparación'; }).catch(() => {}), 6000); } return; }
      if (d.status === 'complete') { location.replace(`${BASE}pago-pendiente/?session_id=${encodeURIComponent(sid)}`); return; }
      if (d.status === 'open' || d.status === 'expired') { location.replace(`${BASE}pago-cancelado/?session_id=${encodeURIComponent(sid)}`); return; }
    } catch (e) { console.warn(e); }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  mostrar('[data-sin-verificar]');
}

async function pendiente() {
  if (!tieneBackend() || !sid) return;
  $('[data-ref]').textContent = sid.slice(-10);
  let n = 0;
  const tic = async () => {
    try {
      const d = await consultar();
      if (d.livemode === false) marcarModoPrueba();
      if (d.payment_status === 'paid') { location.replace(`${BASE}pago-exitoso/?session_id=${encodeURIComponent(sid)}`); return; }
      if (d.order_status === 'failed') { $('[data-est]').textContent = 'el pago no se completó'; fallo('El pago no se completó. Puedes intentarlo de nuevo desde la página de compra.'); return; }
    } catch (e) { console.warn(e); }
    if (++n < 60) setTimeout(tic, Math.min(30000, 5000 + n * 1000));
  };
  tic();
}

// ------------------------------------------------------------ regreso desde Mercado Pago
// Mercado Pago agrega ?payment_id=…&status=…&external_reference=… al regresar. Esos datos NO prueban el pago:
// si hay estadoPagoUrl (n8n) se confirma ahí; si no, solo se informa que el correo llegará al aprobarse.
const qp = new URLSearchParams(location.search);
const mpId = qp.get('payment_id') || qp.get('collection_id');
async function mercadoPago() {
  const mp = CFG.mercadoPago || {};
  const ref = (mpId || '').replace(/[^0-9]/g, '').slice(-12);
  const r = $('[data-ref]'); if (r && ref) r.textContent = ref;
  if (estado !== 'exito') return;
  if (!mp.estadoPagoUrl || !mpId) { mostrar('[data-sin-verificar]'); return; }
  for (let i = 0; i < 6; i++) {
    try {
      const res = await fetch(`${mp.estadoPagoUrl}${mp.estadoPagoUrl.includes('?') ? '&' : '?'}payment_id=${encodeURIComponent(mpId)}`, { headers: { accept: 'application/json' } });
      const d = await res.json();
      if (d.status === 'approved') { let correo = ''; try { correo = localStorage.getItem('fkr-email') || ''; } catch {} pintarExito({ order_id: d.order_id || ref, amount_total: d.amount_total != null ? Math.round(Number(d.amount_total) * 100) : null, currency: d.currency || 'mxn', email_masked: correo || d.email_masked, delivery_status: 'delivered', payment_status: 'paid', purchase_event_id: d.purchase_event_id || `mp_${d.order_id || ref}` }); return; }
      if (d.status === 'pending' || d.status === 'in_process') { location.replace(`${BASE}pago-pendiente/?payment_id=${encodeURIComponent(mpId)}`); return; }
      if (d.status === 'rejected' || d.status === 'cancelled') { location.replace(`${BASE}pago-cancelado/?payment_id=${encodeURIComponent(mpId)}`); return; }
    } catch (e) { console.warn(e); }
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
  mostrar('[data-sin-verificar]');
}

if (CFG.pasarela === 'mercadopago') mercadoPago();
else if (estado === 'exito') exito();
else if (estado === 'pendiente') pendiente();
else if (estado === 'cancelado') {
  const a = $('[data-reintentar]');
  if (a) a.search = ''; // reintento limpio: se crea una sesión nueva de Checkout
}
