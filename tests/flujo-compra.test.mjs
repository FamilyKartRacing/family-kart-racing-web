// Pruebas del flujo completo de compra y entrega, sin red:
// landing → create-checkout-session → (pago simulado) → webhook firmado → base de datos real (PGlite)
// → aviso a n8n → acceso privado → descarga con enlace firmado → reembolso → panel.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { crearBase, clienteFalso } from './fake-supabase.mjs';
import {
  manejarProducto, manejarCrearSesion, manejarEstado, manejarWebhook, manejarDescarga, manejarAdmin,
} from '../supabase/functions/_shared/tienda.ts';

const WHSEC = 'whsec_prueba_123';
const PRICE = 'price_test_FKR';
const SITE = 'https://tienda.test';
const stripeReal = new Stripe('sk_test_falsa');

// ---------------------------------------------------------------- Stripe simulado (API) + firma real de webhooks
const sesiones = new Map();
let creadas = [];
const precio = { id: PRICE, active: true, type: 'one_time', currency: 'mxn', unit_amount: 39900, livemode: false, product: { id: 'prod_FKR', name: 'Family Kart Racing' } };
const stripeFalso = {
  prices: {
    retrieve: async (id) => { if (id !== precio.id) throw new Error('No such price'); return precio; },
    create: async (p) => ({ id: 'price_test_NUEVO', ...p, livemode: false }),
  },
  checkout: {
    sessions: {
      create: async (p) => { creadas.push(p); const id = `cs_test_${'a'.repeat(10)}${creadas.length}`; return { id, client_secret: `${id}_secret`, url: `https://checkout.stripe.test/${id}`, livemode: false }; },
      retrieve: async (id) => { const s = sesiones.get(id); if (!s) throw new Error('No such session'); return structuredClone(s); },
    },
  },
  webhooks: { constructEventAsync: (...a) => stripeReal.webhooks.constructEventAsync(...a) },
};
function sesion(id, extra = {}) {
  const s = {
    id, object: 'checkout.session', mode: 'payment', status: 'complete', payment_status: 'paid', amount_total: 39900, currency: 'mxn', livemode: false,
    payment_intent: `pi_${id.slice(8)}`, metadata: { product_id: 'fkr-android-v2', consent_ads: '1', a_utm_source: 'facebook', a_utm_campaign: 'navidad', a_fbp: 'fb.1.1.2', origen: 'hero' },
    customer_details: { email: 'Ana.Garcia@Example.com', name: 'Ana García' }, collected_information: { individual_name: 'Ana García' },
    line_items: { data: [{ price: { id: PRICE }, quantity: 1, amount_total: 39900 }] }, ...extra,
  };
  sesiones.set(id, s);
  return s;
}

// ---------------------------------------------------------------- fetch simulado: n8n y APIs de conversiones
let avisos = [], conversiones = [], n8nCaido = false;
const fetchFalso = async (url, init) => {
  if (String(url).startsWith('https://n8n.test/')) {
    if (n8nCaido) return new Response('down', { status: 503 });
    avisos.push({ headers: init.headers, body: JSON.parse(init.body) });
    return new Response('{"ok":true}', { status: 200 });
  }
  conversiones.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
  return new Response('{}', { status: 200 });
};

const ENV = {
  SITE_URL: SITE, STRIPE_PRICE_ID: PRICE, STRIPE_WEBHOOK_SECRET: WHSEC, N8N_WEBHOOK_URL: 'https://n8n.test/webhook/fkr-pedido', N8N_WEBHOOK_SECRET: 'secreto-n8n',
  SUPABASE_URL: 'https://proyecto.supabase.test', TELEGRAM_CHAT_ID: '-100123', META_PIXEL_ID: '111', META_CAPI_TOKEN: 'tok', PRODUCT_ID: 'fkr-android-v2',
};
let pg, db, d;
before(async () => {
  pg = await crearBase();
  db = clienteFalso(pg, { usuarios: { 'jwt-admin': { id: '11111111-1111-1111-1111-111111111111', email: 'admin@x.mx' }, 'jwt-otro': { id: '22222222-2222-2222-2222-222222222222', email: 'otro@x.mx' } } });
  await pg.query(`insert into public.fkr_admins (user_id, email) values ('11111111-1111-1111-1111-111111111111', 'admin@x.mx')`);
  d = { stripe: stripeFalso, db, env: (k) => ENV[k], fetch: fetchFalso, log: process.env.DEBUG ? console.log : () => {} };
});

const evento = (tipo, sid, id = `evt_${Math.random().toString(36).slice(2)}`) => ({ id, object: 'event', type: tipo, livemode: false, data: { object: { id: sid, object: 'checkout.session' } } });
async function enviarWebhook(ev, secreto = WHSEC) {
  const payload = JSON.stringify(ev);
  const firma = stripeReal.webhooks.generateTestHeaderString({ payload, secret: secreto });
  return manejarWebhook(d)(new Request('https://fn.test/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': firma, 'content-type': 'application/json' }, body: payload }));
}
const pedido = async (sid) => (await pg.query('select * from public.orders where stripe_session_id = $1', [sid])).rows[0];

// ================================================================ pruebas
test('product: devuelve el precio del Price de Stripe (no del navegador)', async () => {
  const r = await manejarProducto(d)(new Request('https://fn.test/product'));
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.unit_amount, 39900); assert.equal(j.currency, 'mxn'); assert.equal(j.livemode, false);
});

test('create-checkout-session: modo payment, Price del servidor, embebido y atribución', async () => {
  const req = new Request('https://fn.test/create-checkout-session', { method: 'POST', headers: { origin: SITE, 'content-type': 'application/json' },
    body: JSON.stringify({ modo: 'embedded', atribucion: { utm_source: 'tiktok', utm_campaign: 'dic', malicioso: 'x'.repeat(900) }, consentimiento: true, eventId: 'checkout_abc123', unit_amount: 1 }) });
  const r = await manejarCrearSesion(d)(req);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.match(j.clientSecret, /_secret$/);
  const p = creadas.at(-1);
  assert.equal(p.mode, 'payment');
  assert.deepEqual(p.line_items, [{ price: PRICE, quantity: 1 }]);
  assert.equal(p.ui_mode, 'embedded_page');
  assert.equal(p.return_url, `${SITE}/pago-exitoso/?session_id={CHECKOUT_SESSION_ID}`);
  assert.equal(p.metadata.a_utm_source, 'tiktok');
  assert.equal(p.metadata.malicioso, undefined);
  assert.equal(p.metadata.consent_ads, '1');
  assert.ok(!('unit_amount' in p), 'el importe nunca viene del navegador');
});

test('create-checkout-session: alojado (hosted) con URLs de éxito y cancelación', async () => {
  const r = await manejarCrearSesion(d)(new Request('https://fn.test/x', { method: 'POST', headers: { origin: SITE }, body: JSON.stringify({ modo: 'hosted' }) }));
  const j = await r.json();
  assert.match(j.url, /^https:\/\/checkout\.stripe\.test\//);
  assert.equal(creadas.at(-1).cancel_url, `${SITE}/pago-cancelado/?session_id={CHECKOUT_SESSION_ID}`);
});

test('create-checkout-session: rechaza otros orígenes', async () => {
  const r = await manejarCrearSesion(d)(new Request('https://fn.test/x', { method: 'POST', headers: { origin: 'https://malo.test' }, body: '{}' }));
  assert.equal(r.status, 403);
});

test('webhook: firma inválida → 400 y nada se registra', async () => {
  sesion('cs_test_firmaMALA00001');
  const r = await enviarWebhook(evento('checkout.session.completed', 'cs_test_firmaMALA00001'), 'whsec_otro');
  assert.equal(r.status, 400);
  assert.equal(await pedido('cs_test_firmaMALA00001'), undefined);
});

test('webhook: pago confirmado → pedido pagado, aviso firmado a n8n y Purchase por CAPI (una sola vez)', async () => {
  avisos = []; conversiones = [];
  sesion('cs_test_PAGADO0000001');
  const ev = evento('checkout.session.completed', 'cs_test_PAGADO0000001', 'evt_pagado_1');
  const r = await enviarWebhook(ev);
  assert.equal(r.status, 200);
  const o = await pedido('cs_test_PAGADO0000001');
  assert.equal(o.payment_status, 'paid');
  assert.match(o.order_id, /^FKR-\d{6}-[2-9A-HJ-NP-Z]{5}$/);
  assert.equal(o.customer_email, 'ana.garcia@example.com');
  assert.equal(o.customer_name, 'Ana García');
  assert.equal(o.amount, 39900);
  assert.equal(o.attribution.utm_source, 'facebook');
  assert.ok(o.n8n_notified_at);
  assert.equal(avisos.length, 1);
  const a = avisos[0];
  assert.equal(a.headers['x-fkr-secret'], 'secreto-n8n');
  assert.match(a.headers['x-fkr-signature'], /^[0-9a-f]{64}$/);
  assert.equal(a.body.evento, 'pago_confirmado');
  assert.equal(a.body.pedido.order_id, o.order_id);
  assert.equal(a.body.pedido.importe, '399.00');
  assert.equal(a.body.config.supabase_url, 'https://proyecto.supabase.test');
  const capi = conversiones.find((c) => c.url.includes('graph.facebook.com'));
  assert.equal(capi.body.data[0].event_name, 'Purchase');
  assert.equal(capi.body.data[0].event_id, 'purchase_cs_test_PAGADO0000001');
  assert.match(capi.body.data[0].user_data.em[0], /^[0-9a-f]{64}$/, 'correo con hash SHA-256');

  // el mismo evento repetido por Stripe no hace nada
  const r2 = await enviarWebhook(ev);
  assert.equal((await r2.json()).duplicado, true);
  // otro evento de la misma sesión tampoco duplica pedido ni correo
  await enviarWebhook(evento('checkout.session.completed', 'cs_test_PAGADO0000001'));
  assert.equal(avisos.length, 1);
  assert.equal((await pg.query(`select count(*)::int n from public.orders where stripe_session_id='cs_test_PAGADO0000001'`)).rows[0].n, 1);
});

for (const [nombre, extra, motivo] of [
  ['importe distinto', { amount_total: 100 }, /importe/],
  ['moneda distinta', { currency: 'usd' }, /moneda/],
  ['otro producto', { line_items: { data: [{ price: { id: 'price_otro' }, quantity: 1 }] } }, /price_distinto/],
  ['cantidad 2', { amount_total: 79800, line_items: { data: [{ price: { id: PRICE }, quantity: 2 }] } }, /cantidad/],
  ['suscripción', { mode: 'subscription' }, /modo/],
  ['modo real con clave de prueba', { livemode: true }, /livemode/],
]) {
  test(`webhook: rechaza ${nombre} y no entrega`, async () => {
    avisos = [];
    const sid = `cs_test_RECHAZO${nombre.replace(/\W/g, '').slice(0, 12).padEnd(12, 'x')}`;
    sesion(sid, extra);
    const r = await enviarWebhook(evento('checkout.session.completed', sid));
    assert.equal(r.status, 200);
    assert.match((await r.json()).r, motivo);
    assert.equal(await pedido(sid), undefined);
    assert.ok(avisos.every((a) => a.body.evento === 'alerta'), 'solo una alerta para Telegram, nunca una entrega');
  });
}

test('webhook: pago asíncrono (OXXO) pendiente → sin entrega; al confirmarse → entrega', async () => {
  avisos = [];
  sesion('cs_test_ASINCRONO0001', { payment_status: 'unpaid' });
  await enviarWebhook(evento('checkout.session.completed', 'cs_test_ASINCRONO0001'));
  let o = await pedido('cs_test_ASINCRONO0001');
  assert.equal(o.payment_status, 'pending_payment');
  assert.equal(avisos.length, 0);
  // la página de estado no entrega event_id de Purchase mientras no esté pagado
  let st = await (await manejarEstado(d)(new Request(`https://fn.test/checkout-status?session_id=cs_test_ASINCRONO0001`))).json();
  assert.equal(st.purchase_event_id, null);
  assert.equal(st.order_status, 'pending_payment');
  // Stripe confirma el pago
  sesion('cs_test_ASINCRONO0001', { payment_status: 'paid' });
  await enviarWebhook(evento('checkout.session.async_payment_succeeded', 'cs_test_ASINCRONO0001'));
  o = await pedido('cs_test_ASINCRONO0001');
  assert.equal(o.payment_status, 'paid');
  assert.equal(avisos.length, 1);
  st = await (await manejarEstado(d)(new Request(`https://fn.test/checkout-status?session_id=cs_test_ASINCRONO0001`))).json();
  assert.equal(st.purchase_event_id, 'purchase_cs_test_ASINCRONO0001');
  assert.equal(st.email_masked, 'a******@example.com');
});

test('webhook: pago asíncrono fallido → pedido failed y aviso de reintento', async () => {
  avisos = [];
  sesion('cs_test_FALLIDO000001', { payment_status: 'unpaid' });
  await enviarWebhook(evento('checkout.session.completed', 'cs_test_FALLIDO000001'));
  await enviarWebhook(evento('checkout.session.async_payment_failed', 'cs_test_FALLIDO000001'));
  const o = await pedido('cs_test_FALLIDO000001');
  assert.equal(o.payment_status, 'failed');
  assert.equal(avisos.at(-1).body.evento, 'pago_fallido');
  assert.equal(avisos.at(-1).body.config.reintento_url, `${SITE}/compra/`);
});

test('webhook: si n8n está caído responde 500 (Stripe reintenta) y al reintentar entrega una sola vez', async () => {
  avisos = []; n8nCaido = true;
  sesion('cs_test_N8NCAIDO00001');
  const ev = evento('checkout.session.completed', 'cs_test_N8NCAIDO00001', 'evt_n8n_caido');
  assert.equal((await enviarWebhook(ev)).status, 500);
  let o = await pedido('cs_test_N8NCAIDO00001');
  assert.equal(o.payment_status, 'paid');
  assert.equal(o.n8n_notified_at, null);
  assert.match(o.last_error, /n8n/);
  n8nCaido = false;
  assert.equal((await enviarWebhook(ev)).status, 200);
  o = await pedido('cs_test_N8NCAIDO00001');
  assert.ok(o.n8n_notified_at);
  assert.equal(avisos.length, 1);
});

test('entrega: n8n genera el acceso y la descarga usa enlace firmado con límite y vigencia', async () => {
  const o = await pedido('cs_test_PAGADO0000001');
  const acc = await db.rpc('fkr_issue_access', { p_order_id: o.order_id, p_site_url: SITE, p_days: 30, p_max_downloads: 2 });
  assert.equal(acc.error, null);
  const url = acc.data[0].download_url;
  assert.match(url, /^https:\/\/tienda\.test\/descarga\/\?t=[A-Za-z0-9_-]{32}$/);
  const token = new URL(url).searchParams.get('t');
  const desc = manejarDescarga(d);
  const llamar = (accion, t = token) => desc(new Request('https://fn.test/download', { method: 'POST', body: JSON.stringify({ token: t, accion }) }));
  let r = await llamar('info');
  assert.equal(r.status, 200);
  assert.equal((await r.json()).downloads, 0);
  r = await llamar('descargar');
  const j = await r.json();
  assert.match(j.url, /token=firmado&expira=600&download=Family-Kart-Racing\.apk/);
  assert.equal(j.downloads, 1);
  for (let k = 2; k <= 5; k++) assert.equal((await llamar('descargar')).status, 200); // límite: 5 (el valor por defecto nunca baja)
  r = await llamar('descargar');
  assert.equal(r.status, 429);
  assert.equal((await r.json()).codigo, 'agotado');
  // token inventado
  r = await llamar('info', 'x'.repeat(32));
  assert.equal((await r.json()).codigo, 'invalido');
  // vencido
  await pg.query(`update public.orders set download_expires_at = now() - interval '1 day' where order_id = $1`, [o.order_id]);
  r = await llamar('info');
  assert.equal((await r.json()).codigo, 'vencido');
  // reenvío renueva vigencia y conserva el mismo enlace
  const acc2 = await db.rpc('fkr_issue_access', { p_order_id: o.order_id, p_site_url: SITE, p_days: 30, p_max_downloads: 5 });
  assert.equal(acc2.data[0].download_url, url);
  r = await llamar('descargar');
  assert.equal(r.status, 200);
  // marcar entregado
  const ent = await db.rpc('fkr_set_delivery', { p_order_id: o.order_id, p_status: 'delivered', p_error: null });
  assert.equal(ent.data[0].delivery_status, 'delivered');
  assert.ok(ent.data[0].delivered_at);
});

test('entrega: un pedido sin pago confirmado no recibe acceso', async () => {
  const o = await pedido('cs_test_FALLIDO000001');
  const r = await db.rpc('fkr_issue_access', { p_order_id: o.order_id, p_site_url: SITE, p_days: 30, p_max_downloads: 5 });
  assert.match(r.error.message, /sin pago confirmado/);
});

test('edición con preparación manual: primero confirmación, el acceso se libera desde el panel', async () => {
  ENV.PRODUCT_REQUIRES_MANUAL = 'true';
  sesion('cs_test_MANUAL0000001');
  await enviarWebhook(evento('checkout.session.completed', 'cs_test_MANUAL0000001'));
  delete ENV.PRODUCT_REQUIRES_MANUAL;
  const o = await pedido('cs_test_MANUAL0000001');
  assert.equal(o.requires_manual, true);
  const r = await db.rpc('fkr_issue_access', { p_order_id: o.order_id, p_site_url: SITE, p_days: 30, p_max_downloads: 5 });
  assert.equal(r.data[0].requires_manual, true);
  assert.equal(r.data[0].download_url, null);
  assert.equal((await pedido('cs_test_MANUAL0000001')).delivery_status, 'preparing');
  avisos = [];
  const adm = manejarAdmin(d);
  const res = await adm(new Request('https://fn.test/admin', { method: 'POST', headers: { authorization: 'Bearer jwt-admin' }, body: JSON.stringify({ accion: 'entregar_manual', order_id: o.order_id }) }));
  assert.equal(res.status, 200);
  assert.equal(avisos[0].body.evento, 'reenvio');
  const r2 = await db.rpc('fkr_issue_access', { p_order_id: o.order_id, p_site_url: SITE, p_days: 30, p_max_downloads: 5 });
  assert.ok(r2.data[0].download_url);
});

test('reembolso: charge.refunded marca el pedido como reembolsado y la descarga deja de funcionar', async () => {
  const o = await pedido('cs_test_ASINCRONO0001');
  await db.rpc('fkr_issue_access', { p_order_id: o.order_id, p_site_url: SITE, p_days: 30, p_max_downloads: 5 });
  const tok = (await pedido('cs_test_ASINCRONO0001')).download_token;
  const ev = { id: 'evt_refund_1', type: 'charge.refunded', livemode: false, data: { object: { id: 'ch_1', object: 'charge', refunded: true, payment_intent: o.stripe_payment_id } } };
  assert.equal((await enviarWebhook(ev)).status, 200);
  assert.equal((await pedido('cs_test_ASINCRONO0001')).payment_status, 'refunded');
  const r = await manejarDescarga(d)(new Request('https://fn.test/download', { method: 'POST', body: JSON.stringify({ token: tok, accion: 'info' }) }));
  assert.equal((await r.json()).codigo, 'no_pagado');
  // un completed tardío no "des-reembolsa" el pedido
  await enviarWebhook(evento('checkout.session.completed', 'cs_test_ASINCRONO0001'));
  assert.equal((await pedido('cs_test_ASINCRONO0001')).payment_status, 'refunded');
});

test('checkout-status: valida el formato del session_id', async () => {
  const r = await manejarEstado(d)(new Request('https://fn.test/checkout-status?session_id=../../etc'));
  assert.equal(r.status, 400);
});

test('panel: exige sesión y rol de administrador', async () => {
  const adm = manejarAdmin(d);
  const pedir = (jwt, body) => adm(new Request('https://fn.test/admin', { method: 'POST', headers: jwt ? { authorization: `Bearer ${jwt}` } : {}, body: JSON.stringify(body) }));
  assert.equal((await pedir(null, { accion: 'precio' })).status, 401);
  assert.equal((await pedir('jwt-otro', { accion: 'precio' })).status, 403);
  const p = await (await pedir('jwt-admin', { accion: 'precio' })).json();
  assert.equal(p.unit_amount, 39900);
  assert.equal((await pedir('jwt-admin', { accion: 'cambiar_precio', pesos: 449 })).status, 400, 'pide confirmación escrita');
  const o = await pedido('cs_test_FALLIDO000001');
  assert.equal((await pedir('jwt-admin', { accion: 'reenviar', order_id: o.order_id })).status, 409, 'no reenvía pedidos sin pago');
  assert.equal((await pedir('jwt-admin', { accion: 'activar_apk', ruta: '../../x' })).status, 400);
});

test('RLS: el público (anon) no puede leer pedidos ni ejecutar funciones de entrega', async () => {
  await pg.exec('grant usage on schema public to anon; grant select on all tables in schema public to anon;');
  await pg.exec('set role anon');
  try {
    const r = await pg.query('select count(*)::int n from public.orders');
    assert.equal(r.rows[0].n, 0, 'RLS oculta todas las filas');
    await assert.rejects(pg.query(`select * from public.fkr_issue_access('x', 'y', 1, 1)`), /permission denied/);
    await assert.rejects(pg.query(`select * from public.fkr_consume_download('x', true)`), /permission denied/);
  } finally { await pg.exec('reset role'); }
});

test('resumen del panel: ventas, ingresos y pendientes', async () => {
  const r = (await pg.query('select * from public.fkr_resumen')).rows[0];
  assert.ok(Number(r.ventas_pagadas) >= 3);
  assert.equal(Number(r.ingresos_centavos), Number(r.ventas_pagadas) * 39900);
  assert.equal(Number(r.reembolsadas), 1);
});
