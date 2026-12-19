// Manejadores HTTP de la tienda. Reciben sus dependencias (Stripe, base de datos, fetch, variables)
// para poder probarlos sin red. Cada Edge Function (index.ts) solo los conecta con los clientes reales.
import {
  validarSesion, estadoPedido, EVENTOS_CHECKOUT, nombreCliente, correoCliente, idPago, enmascararCorreo,
  SESION_VALIDA, TOKEN_VALIDO, limpiarAtribucion, metadataSesion, atribucionDeMetadata, firmar, sha256, avisoN8n,
  type Esperado, type SesionStripe,
} from './logica.ts';

// ---------------------------------------------------------------- tipos mínimos de las dependencias
type Res<T> = { data: T | null; error: { message: string; code?: string } | null };
export interface Db {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Res<any>>;
  from(tabla: string): any;
  storage: { from(bucket: string): { createSignedUrl(path: string, s: number, o?: Record<string, unknown>): Promise<Res<{ signedUrl: string }>>; createSignedUploadUrl(path: string, o?: Record<string, unknown>): Promise<Res<{ signedUrl: string; token: string; path: string }>> } };
  auth: { getUser(jwt: string): Promise<Res<{ user: { id: string; email?: string } }>> };
}
export interface Deps {
  stripe: any;
  db: Db;
  env: (k: string) => string | undefined;
  fetch: typeof fetch;
  cryptoProvider?: unknown;
  log?: (...a: unknown[]) => void;
}

// ---------------------------------------------------------------- utilidades HTTP
function cors(d: Deps, req: Request): Record<string, string> {
  const permitidos = [d.env('SITE_URL') || '', ...(d.env('ALLOWED_ORIGINS') || '').split(',')]
    .map((x) => x.trim().replace(/\/$/, '')).filter(Boolean).map((u) => { try { return new URL(u).origin; } catch { return ''; } });
  const origen = req.headers.get('origin') || '';
  const ok = permitidos.includes(origen) || (!permitidos.length && origen);
  return {
    'access-control-allow-origin': ok ? origen : (permitidos[0] || 'null'),
    'access-control-allow-headers': 'authorization, content-type, x-client-info, apikey',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}
const json = (d: Deps, req: Request, cuerpo: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors(d, req), ...extra } });
const sitio = (d: Deps) => (d.env('SITE_URL') || '').replace(/\/$/, '');
const log = (d: Deps, ...a: unknown[]) => (d.log || console.log)('[fkr]', ...a);

/** Price activo: el que fijó el panel (fkr_settings) o STRIPE_PRICE_ID. */
async function priceIdActivo(d: Deps): Promise<string> {
  const r = await d.db.from('fkr_settings').select('value').eq('key', 'stripe_price_id').maybeSingle();
  const v = r?.data?.value;
  return (typeof v === 'string' && v.startsWith('price_')) ? v : (d.env('STRIPE_PRICE_ID') || '');
}

let cachePrecio: { t: number; id: string; p: any } | null = null;
/** Lee el Price en Stripe y comprueba que sea un pago único en MXN y activo. */
export async function precioEsperado(d: Deps, forzar = false): Promise<Esperado & { productName?: string }> {
  const id = await priceIdActivo(d);
  if (!id) throw new Error('Falta STRIPE_PRICE_ID');
  if (forzar || !cachePrecio || cachePrecio.id !== id || Date.now() - cachePrecio.t > 300_000) {
    cachePrecio = { t: Date.now(), id, p: await d.stripe.prices.retrieve(id, { expand: ['product'] }) };
  }
  const p = cachePrecio.p;
  if (!p.active) throw new Error('El Price de Stripe está inactivo');
  if (p.type !== 'one_time') throw new Error('El Price debe ser de pago único (one_time), no recurrente');
  const moneda = (d.env('STORE_CURRENCY') || 'mxn').toLowerCase();
  if (p.currency !== moneda) throw new Error(`El Price está en ${p.currency}, se esperaba ${moneda}`);
  if (!Number.isInteger(p.unit_amount) || p.unit_amount <= 0) throw new Error('El Price no tiene importe fijo');
  const fijo = d.env('EXPECTED_AMOUNT_CENTS');
  if (fijo && Number(fijo) !== p.unit_amount) throw new Error(`El Price cobra ${p.unit_amount} y EXPECTED_AMOUNT_CENTS dice ${fijo}`);
  return {
    priceId: p.id, unitAmount: p.unit_amount, currency: p.currency, livemode: !!p.livemode,
    productId: d.env('PRODUCT_ID') || 'fkr-android-v2', productName: typeof p.product === 'object' ? p.product?.name : undefined,
  };
}

// ================================================================ GET /product
export function manejarProducto(d: Deps) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(d, req) });
    try {
      const e = await precioEsperado(d);
      return json(d, req, { unit_amount: e.unitAmount, currency: e.currency, livemode: e.livemode, product_id: e.productId, name: e.productName || 'Family Kart Racing' }, 200, { 'cache-control': 'public, max-age=120' });
    } catch (err) {
      log(d, 'product', (err as Error).message);
      return json(d, req, { error: 'Precio no disponible' }, 503);
    }
  };
}

// ================================================================ POST /create-checkout-session
export function manejarCrearSesion(d: Deps) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(d, req) });
    if (req.method !== 'POST') return json(d, req, { error: 'Método no permitido' }, 405);
    const permitidoOrigen = cors(d, req)['access-control-allow-origin'] === req.headers.get('origin');
    if (d.env('SITE_URL') && req.headers.get('origin') && !permitidoOrigen) return json(d, req, { error: 'Origen no permitido' }, 403);
    let b: any = {};
    try { b = await req.json(); } catch { /* cuerpo vacío */ }
    const modo = b.modo === 'hosted' ? 'hosted' : 'embedded';
    const S = sitio(d);
    if (!S) return json(d, req, { error: 'Falta SITE_URL' }, 500);
    try {
      const e = await precioEsperado(d);
      const atrib = limpiarAtribucion(b.atribucion);
      const meta = metadataSesion(e.productId, atrib, !!b.consentimiento, typeof b.origen === 'string' ? b.origen : '');
      if (typeof b.eventId === 'string' && /^[\w-]{6,80}$/.test(b.eventId)) meta.checkout_event_id = b.eventId;
      const params: Record<string, unknown> = {
        mode: 'payment',
        line_items: [{ price: e.priceId, quantity: 1 }],
        locale: 'es-419',
        name_collection: { individual: { enabled: true, optional: false } },
        billing_address_collection: 'auto',
        allow_promotion_codes: false,
        submit_type: 'pay',
        metadata: meta,
        payment_intent_data: { metadata: { product_id: e.productId }, description: 'Family Kart Racing (videojuego digital para Android)' },
        custom_text: { submit: { message: 'Recibirás tu enlace privado de descarga en este correo electrónico.' } },
      };
      if (modo === 'embedded') {
        params.ui_mode = d.env('STRIPE_EMBEDDED_UI_MODE') || 'embedded_page';
        params.return_url = `${S}/pago-exitoso/?session_id={CHECKOUT_SESSION_ID}`;
      } else {
        params.success_url = `${S}/pago-exitoso/?session_id={CHECKOUT_SESSION_ID}`;
        params.cancel_url = `${S}/pago-cancelado/?session_id={CHECKOUT_SESSION_ID}`;
      }
      const s = await d.stripe.checkout.sessions.create(params);
      return json(d, req, modo === 'embedded'
        ? { clientSecret: s.client_secret, sessionId: s.id, livemode: !!s.livemode }
        : { url: s.url, sessionId: s.id, livemode: !!s.livemode });
    } catch (err) {
      log(d, 'create-checkout-session', (err as Error).message);
      return json(d, req, { error: 'No se pudo iniciar el pago' }, 500);
    }
  };
}

// ================================================================ GET /checkout-status?session_id=
export function manejarEstado(d: Deps) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(d, req) });
    const sid = new URL(req.url).searchParams.get('session_id') || '';
    if (!SESION_VALIDA.test(sid)) return json(d, req, { error: 'Sesión inválida' }, 400);
    try {
      const s: SesionStripe = await d.stripe.checkout.sessions.retrieve(sid);
      const r = await d.db.from('orders').select('order_id, delivery_status, payment_status, purchase_event_id').eq('stripe_session_id', sid).maybeSingle();
      const o = r?.data;
      const pagado = s.status === 'complete' && s.payment_status === 'paid';
      return json(d, req, {
        status: s.status,
        payment_status: s.payment_status,
        amount_total: s.amount_total,
        currency: s.currency,
        livemode: !!s.livemode,
        email_masked: enmascararCorreo(correoCliente(s)),
        order_id: o?.order_id || null,
        order_status: o?.payment_status || null,
        delivery_status: o?.delivery_status || null,
        // el navegador solo recibe el event_id de Purchase cuando Stripe confirma el pago
        purchase_event_id: pagado ? (o?.purchase_event_id || `purchase_${sid}`) : null,
      });
    } catch (err) {
      log(d, 'checkout-status', (err as Error).message);
      return json(d, req, { error: 'No se pudo consultar el pago' }, 502);
    }
  };
}

// ================================================================ POST /stripe-webhook
async function avisarN8n(d: Deps, cuerpo: unknown): Promise<void> {
  const url = d.env('N8N_WEBHOOK_URL');
  if (!url) throw new Error('Falta N8N_WEBHOOK_URL');
  const texto = JSON.stringify(cuerpo);
  const ts = Math.floor(Date.now() / 1000);
  const secreto = d.env('N8N_WEBHOOK_SECRET') || '';
  const r = await d.fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-fkr-secret': secreto,                                         // autenticación del Webhook de n8n (Header Auth)
      'x-fkr-timestamp': String(ts),
      'x-fkr-signature': secreto ? await firmar(secreto, ts, texto) : '', // HMAC opcional para verificación extra
    },
    body: texto,
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`n8n respondió ${r.status}`);
}

function extrasAviso(d: Deps, motivo = '') {
  return {
    siteUrl: sitio(d), supabaseUrl: d.env('SUPABASE_URL') || '', telegramChatId: d.env('TELEGRAM_CHAT_ID') || '',
    personalizacionUrl: d.env('PERSONALIZATION_FORM_URL') || '', diasEnlace: Number(d.env('DOWNLOAD_LINK_DAYS') || 30),
    maxDescargas: Number(d.env('DOWNLOAD_MAX') || 5), motivo,
  };
}

/** Conversions API (Meta) y Events API (TikTok): Purchase del lado del servidor, solo con consentimiento. */
async function conversionesServidor(d: Deps, o: any, s: SesionStripe) {
  if (!o.consent_ads) return;
  const tareas: Promise<unknown>[] = [];
  const email = o.customer_email ? await sha256(o.customer_email) : undefined;
  const valor = o.amount / 100;
  const at = o.attribution || {};
  const t = Math.floor(Date.now() / 1000);
  const pixel = d.env('META_PIXEL_ID'), token = d.env('META_CAPI_TOKEN');
  if (pixel && token) {
    const ev: Record<string, unknown> = {
      event_name: 'Purchase', event_time: t, event_id: o.purchase_event_id, action_source: 'website',
      event_source_url: `${sitio(d)}/pago-exitoso/`,
      user_data: { em: email ? [email] : undefined, fbp: at.fbp, fbc: at.fbc },
      custom_data: { currency: o.currency.toUpperCase(), value: valor, content_ids: [o.product_id], content_type: 'product', order_id: o.order_id },
    };
    const body: Record<string, unknown> = { data: [ev] };
    if (d.env('META_TEST_EVENT_CODE')) body.test_event_code = d.env('META_TEST_EVENT_CODE');
    tareas.push(d.fetch(`https://graph.facebook.com/v23.0/${pixel}/events?access_token=${encodeURIComponent(token)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    }));
  }
  const tkPixel = d.env('TIKTOK_PIXEL_ID'), tkToken = d.env('TIKTOK_ACCESS_TOKEN');
  if (tkPixel && tkToken) {
    tareas.push(d.fetch('https://business-api.tiktok.com/open_api/v1.3/event/track/', {
      method: 'POST', headers: { 'content-type': 'application/json', 'Access-Token': tkToken }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ event_source: 'web', event_source_id: tkPixel, data: [{
        event: 'CompletePayment', event_time: t, event_id: o.purchase_event_id,
        user: { email, ttclid: at.ttclid, ttp: at.ttp },
        page: { url: `${sitio(d)}/pago-exitoso/` },
        properties: { currency: o.currency.toUpperCase(), value: valor, content_type: 'product', contents: [{ content_id: o.product_id, quantity: 1, price: valor }], order_id: o.order_id },
      }] }),
    }));
  }
  const ga = d.env('GA4_MEASUREMENT_ID'), gaSecret = d.env('GA4_API_SECRET');
  if (ga && gaSecret) {
    tareas.push(d.fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(ga)}&api_secret=${encodeURIComponent(gaSecret)}`, {
      method: 'POST', signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ client_id: `${o.order_id}.server`, events: [{ name: 'purchase', params: { transaction_id: o.order_id, currency: o.currency.toUpperCase(), value: valor, items: [{ item_id: o.product_id, item_name: 'Family Kart Racing', price: valor, quantity: 1 }] } }] }),
    }));
  }
  const r = await Promise.allSettled(tareas);
  r.forEach((x) => { if (x.status === 'rejected') log(d, 'conversiones', String(x.reason)); });
  void s;
}

export function manejarWebhook(d: Deps) {
  return async (req: Request) => {
    if (req.method !== 'POST') return new Response('Método no permitido', { status: 405 });
    const firma = req.headers.get('stripe-signature');
    const crudo = await req.text(); // la firma se verifica sobre el cuerpo SIN modificar
    let ev: any;
    try {
      ev = await d.stripe.webhooks.constructEventAsync(crudo, firma, d.env('STRIPE_WEBHOOK_SECRET'), undefined, d.cryptoProvider);
    } catch (err) {
      log(d, 'firma inválida', (err as Error).message);
      return new Response('Firma inválida', { status: 400 });
    }

    // Idempotencia por evento: si ya se procesó, no se repite nada.
    const previo = await d.db.from('stripe_events').select('event_id, processed_at').eq('event_id', ev.id).maybeSingle();
    if (previo?.data?.processed_at) return new Response(JSON.stringify({ ok: true, duplicado: true }), { status: 200 });
    if (!previo?.data) {
      const ins = await d.db.from('stripe_events').insert({ event_id: ev.id, type: ev.type, session_id: ev.data?.object?.id || null, livemode: !!ev.livemode });
      if (ins?.error && ins.error.code !== '23505') { log(d, 'stripe_events', ins.error.message); return new Response('db', { status: 500 }); }
    }
    const terminar = (result: string) => d.db.from('stripe_events').update({ processed_at: new Date().toISOString(), result }).eq('event_id', ev.id);

    try {
      if (EVENTOS_CHECKOUT.has(ev.type)) {
        const r = await procesarSesion(d, ev.type, ev.data.object.id);
        await terminar(r);
        return new Response(JSON.stringify({ ok: true, r }), { status: 200 });
      }
      if (ev.type === 'charge.refunded') {
        const pi = ev.data.object.payment_intent;
        const ch = ev.data.object;
        if (pi && ch.refunded) {
          const u = await d.db.from('orders').update({ payment_status: 'refunded' }).eq('stripe_payment_id', pi).select().maybeSingle();
          if (u?.data) {
            await d.db.from('order_log').insert({ order_id: u.data.order_id, evento: 'pago:refunded', detalle: { charge: ch.id } });
            await avisarN8n(d, avisoN8n('reembolso', u.data, extrasAviso(d)));
          }
        }
        await terminar('reembolso');
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      await terminar('ignorado');
      return new Response(JSON.stringify({ ok: true, ignorado: ev.type }), { status: 200 });
    } catch (err) {
      // 500 → Stripe reintenta. Todo lo anterior es idempotente, así que reintentar es seguro.
      log(d, 'webhook', ev.type, (err as Error).message);
      await d.db.from('stripe_events').update({ result: `error: ${(err as Error).message}`.slice(0, 300) }).eq('event_id', ev.id);
      return new Response('Error procesando', { status: 500 });
    }
  };
}

/** Consulta la sesión REAL en Stripe, la valida y registra/entrega. Devuelve un resumen del resultado. */
export async function procesarSesion(d: Deps, tipo: string, sessionId: string): Promise<string> {
  const s: SesionStripe = await d.stripe.checkout.sessions.retrieve(sessionId, { expand: ['line_items', 'line_items.data.price'] });
  const esperado = await precioEsperado(d);
  const v = validarSesion(s, esperado);
  if (!v.ok) {
    log(d, 'sesión rechazada', sessionId, v.motivo);
    // Avisamos a Telegram vía n8n para revisión manual, pero NO se entrega nada.
    await avisarN8n(d, { evento: 'alerta', ts: Math.floor(Date.now() / 1000), motivo: `Sesión ${sessionId} rechazada: ${v.motivo}`, config: { telegram_chat_id: d.env('TELEGRAM_CHAT_ID') || '' } }).catch(() => {});
    return `rechazada:${v.motivo}`;
  }
  const estado = estadoPedido(tipo, s);
  if (!estado) return `sin_cambio:${s.status}/${s.payment_status}`;

  const r = await d.db.rpc('fkr_upsert_order', {
    p_session_id: s.id, p_payment_id: idPago(s), p_name: nombreCliente(s), p_email: correoCliente(s),
    p_product_id: esperado.productId, p_price_id: esperado.priceId, p_amount: s.amount_total, p_currency: s.currency,
    p_livemode: !!s.livemode, p_payment_status: estado, p_requires_manual: d.env('PRODUCT_REQUIRES_MANUAL') === 'true',
    p_attribution: atribucionDeMetadata(s.metadata), p_consent: s.metadata?.consent_ads === '1',
  });
  if (r.error) throw new Error(`fkr_upsert_order: ${r.error.message}`);
  const o = Array.isArray(r.data) ? r.data[0] : r.data;

  if (o.payment_status === 'paid' && !o.n8n_notified_at) {
    await d.db.from('orders').update({ n8n_attempts: (o.n8n_attempts || 0) + 1 }).eq('order_id', o.order_id);
    try {
      await avisarN8n(d, avisoN8n('pago_confirmado', o, extrasAviso(d)));
    } catch (err) {
      await d.db.from('orders').update({ last_error: `n8n: ${(err as Error).message}`.slice(0, 300) }).eq('order_id', o.order_id);
      throw err; // Stripe reintentará el evento
    }
    await d.db.from('orders').update({ n8n_notified_at: new Date().toISOString(), last_error: null }).eq('order_id', o.order_id);
    await conversionesServidor(d, o, s);
    return `pagado:${o.order_id}`;
  }
  if (o.payment_status === 'failed' && tipo === 'checkout.session.async_payment_failed') {
    await avisarN8n(d, avisoN8n('pago_fallido', o, extrasAviso(d)));
    return `fallido:${o.order_id}`;
  }
  return `${o.payment_status}:${o.order_id}`;
}

// ================================================================ POST /download  { token, accion: 'info' | 'descargar' }
export function manejarDescarga(d: Deps) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(d, req) });
    if (req.method !== 'POST') return json(d, req, { error: 'Método no permitido' }, 405);
    let b: any = {};
    try { b = await req.json(); } catch { /* vacío */ }
    const token = String(b.token || '');
    if (!TOKEN_VALIDO.test(token)) return json(d, req, { error: 'Enlace inválido', codigo: 'invalido' }, 400);
    const consumir = b.accion === 'descargar';
    const r = await d.db.rpc('fkr_consume_download', { p_token: token, p_consume: consumir });
    if (r.error) { log(d, 'download', r.error.message); return json(d, req, { error: 'Error', codigo: 'error' }, 500); }
    const x = Array.isArray(r.data) ? r.data[0] : r.data;
    const http = { ok: 200, invalido: 404, vencido: 410, agotado: 429, no_pagado: 402 }[x.codigo as string] || 400;
    if (x.codigo !== 'ok') return json(d, req, { error: 'No disponible', codigo: x.codigo }, http);
    const base = { order_id: x.order_id, downloads: x.downloads, max_downloads: x.max_downloads, expires_at: x.expires_at };
    if (!consumir) return json(d, req, base);
    const ajuste = await d.db.from('fkr_settings').select('value').eq('key', 'apk_path').maybeSingle();
    const ruta = (typeof ajuste?.data?.value === 'string' && ajuste.data.value) || d.env('APK_PATH') || 'family-kart-racing.apk';
    const minutos = Number(d.env('SIGNED_URL_MINUTES') || 10);
    const f = await d.db.storage.from(d.env('APK_BUCKET') || 'juego').createSignedUrl(ruta, minutos * 60, { download: 'Family-Kart-Racing.apk' });
    if (f.error || !f.data) { log(d, 'signed url', f.error?.message); return json(d, req, { error: 'Archivo no disponible', codigo: 'archivo' }, 503); }
    return json(d, req, { ...base, url: f.data.signedUrl });
  };
}

// ================================================================ POST /admin  (requiere sesión de administrador)
export function manejarAdmin(d: Deps) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(d, req) });
    if (req.method !== 'POST') return json(d, req, { error: 'Método no permitido' }, 405);
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const u = jwt ? await d.db.auth.getUser(jwt) : null;
    const user = u?.data?.user;
    if (!user) return json(d, req, { error: 'Inicia sesión' }, 401);
    const adm = await d.db.from('fkr_admins').select('user_id').eq('user_id', user.id).maybeSingle();
    if (!adm?.data) return json(d, req, { error: 'Sin permiso' }, 403);
    let b: any = {};
    try { b = await req.json(); } catch { /* vacío */ }
    const quien = user.email || user.id;
    const bitacora = (order_id: string, evento: string, detalle: unknown = {}) => d.db.from('order_log').insert({ order_id, evento, detalle, creado_por: quien });
    try {
      switch (b.accion) {
        case 'reenviar': { // reenvía el correo de entrega (renueva vigencia del enlace)
          const r = await d.db.from('orders').select('*').eq('order_id', String(b.order_id)).maybeSingle();
          if (!r?.data) return json(d, req, { error: 'Pedido no encontrado' }, 404);
          if (r.data.payment_status !== 'paid') return json(d, req, { error: 'El pedido no está pagado' }, 409);
          await avisarN8n(d, avisoN8n('reenvio', r.data, extrasAviso(d)));
          await bitacora(r.data.order_id, 'admin:reenvio');
          return json(d, req, { ok: true });
        }
        case 'entregar_manual': { // edición personalizada lista: libera el acceso y manda el correo
          const r = await d.db.from('orders').update({ requires_manual: false }).eq('order_id', String(b.order_id)).select().maybeSingle();
          if (!r?.data) return json(d, req, { error: 'Pedido no encontrado' }, 404);
          await avisarN8n(d, avisoN8n('reenvio', r.data, extrasAviso(d)));
          await bitacora(r.data.order_id, 'admin:entrega_manual');
          return json(d, req, { ok: true });
        }
        case 'subir_apk': { // URL firmada para subir una versión nueva del APK al bucket privado
          const version = String(b.version || '').replace(/[^0-9A-Za-z._-]/g, '').slice(0, 20) || 'nueva';
          const ruta = `family-kart-racing-${version}.apk`;
          const r = await d.db.storage.from(d.env('APK_BUCKET') || 'juego').createSignedUploadUrl(ruta, { upsert: true });
          if (r.error) throw new Error(r.error.message);
          return json(d, req, { ok: true, ruta, ...r.data });
        }
        case 'activar_apk': { // a partir de ahora las descargas entregan este archivo
          const ruta = String(b.ruta || '');
          if (!/^[\w.-]+\.apk$/.test(ruta)) return json(d, req, { error: 'Ruta inválida' }, 400);
          await d.db.from('fkr_settings').upsert({ key: 'apk_path', value: ruta, updated_by: quien, updated_at: new Date().toISOString() });
          return json(d, req, { ok: true, ruta });
        }
        case 'precio': { // consulta el precio vigente en Stripe
          const e = await precioEsperado(d, true);
          return json(d, req, { ok: true, price_id: e.priceId, unit_amount: e.unitAmount, currency: e.currency, livemode: e.livemode });
        }
        case 'cambiar_precio': { // crea un Price nuevo en Stripe (los Price no se editan) y lo activa
          const pesos = Number(b.pesos);
          if (!Number.isFinite(pesos) || pesos < 10 || pesos > 100000) return json(d, req, { error: 'Precio fuera de rango' }, 400);
          if (b.confirmar !== `${pesos} MXN`) return json(d, req, { error: 'Falta confirmación' }, 400);
          const actual = await precioEsperado(d, true);
          const p0 = await d.stripe.prices.retrieve(actual.priceId);
          const nuevo = await d.stripe.prices.create({ product: typeof p0.product === 'string' ? p0.product : p0.product.id, currency: 'mxn', unit_amount: Math.round(pesos * 100), nickname: `Pago único ${pesos} MXN` });
          await d.db.from('fkr_settings').upsert({ key: 'stripe_price_id', value: nuevo.id, updated_by: quien, updated_at: new Date().toISOString() });
          cachePrecio = null;
          return json(d, req, { ok: true, price_id: nuevo.id, unit_amount: nuevo.unit_amount, livemode: !!nuevo.livemode });
        }
        default:
          return json(d, req, { error: 'Acción desconocida' }, 400);
      }
    } catch (err) {
      log(d, 'admin', b.accion, (err as Error).message);
      return json(d, req, { error: (err as Error).message }, 500);
    }
  };
}
