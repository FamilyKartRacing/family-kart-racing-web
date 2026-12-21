// Family Kart Racing · Mercado Pago (Checkout Pro) sin n8n.
// Una sola Edge Function, pensada para pegarse en el editor de Supabase (sin archivos extra).
//   POST ?accion=crear   → crea la preferencia y devuelve { init_point }
//   POST ?accion=aviso   → webhook de Mercado Pago: verifica el pago, envía correo y Telegram
//   GET  ?accion=estado&payment_id=…  → estado para la página de "Gracias" (sin datos privados)
//
// Secretos (Edge Functions → Secrets). Nunca en la página ni en GitHub:
//   MP_ACCESS_TOKEN      Access Token de producción de Mercado Pago
//   MP_WEBHOOK_SECRET    (opcional) clave secreta de Webhooks de tu app de Mercado Pago
//   BREVO_API_KEY        clave de API de Brevo (envío de correos)
//   REMITENTE_EMAIL      correo verificado en Brevo (el que ve el cliente)
//   TELEGRAM_BOT_TOKEN   token del bot de Telegram
//   TELEGRAM_CHAT_ID     tu número de chat (1299531904)
//   CLAVE_IPHONE         contraseña de la app web para iPhone
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya existen en toda Edge Function.
//
// Importante: al crear la función, APAGA "Verify JWT" (Mercado Pago y la página no mandan sesión).

const CONFIG = {
  precio: 399, // MXN. El precio lo decide el servidor, nunca la página.
  moneda: 'MXN',
  titulo: 'Family Kart Racing 3.2 · Family Edition',
  sitio: 'https://familykartracing.github.io/family-kart-racing-web/',
  origen: 'https://familykartracing.github.io',
  bucket: 'juego',
  rutaApk: 'Family-Kart-Racing-3.2.0-debug.apk',
  rutaZip: 'JUEGO.zip', // '' si no hay ZIP
  horasEnlace: 72,
  whatsapp: '526624133358',
  iphoneUrl: 'https://torreszunigajuliocesar-beep.github.io/family-kart-racing/',
  nombreRemitente: 'Family Kart Racing',
};

const env = (k: string) => Deno.env.get(k) ?? '';
const SB = env('SUPABASE_URL');
const SRK = env('SUPABASE_SERVICE_ROLE_KEY');
const cors = { 'Access-Control-Allow-Origin': CONFIG.origen, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', Vary: 'Origin' };
const json = (d: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors, ...extra } });

async function mp(path: string, init: RequestInit = {}) {
  const r = await fetch(`https://api.mercadopago.com${path}`, {
    ...init,
    headers: { authorization: `Bearer ${env('MP_ACCESS_TOKEN')}`, 'content-type': 'application/json', ...(init.headers || {}) },
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${JSON.stringify(d).slice(0, 300)}`);
  return d;
}

async function sb(path: string, init: RequestInit = {}) {
  return fetch(`${SB}${path}`, { ...init, headers: { apikey: SRK, authorization: `Bearer ${SRK}`, 'content-type': 'application/json', ...(init.headers || {}) } });
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]!));
const emailValido = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 120;

// ---------------------------------------------------------------- crear
async function crear(req: Request) {
  const e = await req.json().catch(() => ({}));
  const correo = String(e.email || '').trim().toLowerCase();
  const email = emailValido(correo) ? correo : '';
  const limpio = (v: unknown, n = 80) => String(v || '').replace(/[^\w .:@/-]/g, '').slice(0, n);
  const ref = `fkr-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
  const funcion = new URL(req.url); funcion.search = '';
  const pref = await mp('/checkout/preferences', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': ref },
    body: JSON.stringify({
      items: [{ id: 'fkr-3', title: CONFIG.titulo, description: 'Videojuego digital para Android y iPhone (app web)', category_id: 'games', quantity: 1, currency_id: CONFIG.moneda, unit_price: CONFIG.precio }],
      external_reference: ref,
      ...(email ? { payer: { email } } : {}),
      back_urls: { success: CONFIG.sitio + 'pago-exitoso/', pending: CONFIG.sitio + 'pago-pendiente/', failure: CONFIG.sitio + 'pago-cancelado/' },
      auto_return: 'approved',
      notification_url: `${SB}/functions/v1/tienda-mp?accion=aviso`,
      statement_descriptor: 'FAMILYKART',
      metadata: { producto: 'family-kart-racing', email, evento: limpio(e.eventId, 64), origen: limpio(e.origen, 120) },
    }),
  });
  return json({ init_point: pref.init_point });
}

// ---------------------------------------------------------------- aviso (webhook)
async function firmaValida(req: Request, url: URL, id: string) {
  const secreto = env('MP_WEBHOOK_SECRET');
  if (!secreto) return true; // sin secreto: la seguridad la da la consulta del pago a la API
  const partes = Object.fromEntries((req.headers.get('x-signature') || '').split(',').map((p) => p.trim().split('=')));
  const manifiesto = `id:${(url.searchParams.get('data.id') || id).toLowerCase()};request-id:${req.headers.get('x-request-id') || ''};ts:${partes.ts || ''};`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const firma = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(manifiesto)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return !!partes.v1 && partes.v1 === firma;
}

async function enlaces() {
  const paths = [CONFIG.rutaApk, CONFIG.rutaZip].filter(Boolean);
  const r = await sb(`/storage/v1/object/sign/${CONFIG.bucket}`, { method: 'POST', body: JSON.stringify({ expiresIn: CONFIG.horasEnlace * 3600, paths }) });
  const lista = await r.json();
  if (!r.ok || !Array.isArray(lista)) throw new Error('Supabase Storage: ' + JSON.stringify(lista).slice(0, 200));
  const url = (ruta: string) => { const f = lista.find((x: any) => x.path === ruta && !x.error); const s = f && (f.signedURL || f.signedUrl); return s ? `${SB}/storage/v1${s}&download=${encodeURIComponent(ruta)}` : ''; };
  const apk = url(CONFIG.rutaApk);
  if (!apk) throw new Error('No se pudo firmar el enlace del APK');
  return { apk, zip: CONFIG.rutaZip ? url(CONFIG.rutaZip) : '' };
}

function correoHtml(d: { nombre: string; pedido: string; apk: string; zip: string; clave: string; wa: string }) {
  const btn = (u: string, t: string, c: string) => `<a href="${esc(u)}" style="display:inline-block;background:${c};color:#10162f;font-weight:800;text-decoration:none;padding:14px 22px;border-radius:12px">${t}</a>`;
  return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>'
    + '<body style="margin:0;background:#0b1030;font-family:Arial,sans-serif;color:#eef1ff"><div style="max-width:560px;margin:0 auto;padding:28px 20px">'
    + '<h1 style="color:#ffd23f;margin:0 0 6px">¡Tu Family Kart Racing está listo!</h1>'
    + `<p>Hola, ${esc(d.nombre)}. Tu pago está confirmado. Pedido <b>${esc(d.pedido)}</b>.</p>`
    + `<h2 style="color:#2de2cf;font-size:18px">Android</h2><p>${btn(d.apk, 'Descargar para Android', '#ffd23f')}</p>`
    + (d.zip ? `<p>${btn(d.zip, 'Descargar paquete completo (ZIP)', '#ffffff')}</p>` : '')
    + `<p style="font-size:13px;color:#b8c0e8">Los enlaces son personales y vencen en ${CONFIG.horasEnlace} horas. Abre el .apk en tu celular y permite instalar apps de origen desconocido si te lo pide.</p>`
    + `<h2 style="color:#2de2cf;font-size:18px">iPhone</h2><p>${btn(CONFIG.iphoneUrl, 'Abrir en Safari', '#2de2cf')}</p>`
    + `<p style="font-size:13px;color:#b8c0e8">Toca Compartir → Agregar a pantalla de inicio → Agregar. Ábrelo desde el icono con internet la primera vez. ${esc(d.clave)}</p>`
    + '<h2 style="color:#2de2cf;font-size:18px">Jugar juntos</h2><p style="font-size:14px">Conecten los teléfonos a la misma red Wi-Fi. En Multijugador, el anfitrión elige <b>Crear sala Wi-Fi → Invitar por QR</b> y cada invitado toca <b>Unirme por QR</b>.</p>'
    + `<p>${btn(d.wa, '¿Dudas? Escríbenos por WhatsApp', '#25d366')}</p>`
    + '<p style="font-size:12px;color:#8a93c4;margin-top:28px">Pagos procesados por Mercado Pago. No guardamos datos de tarjetas.</p></div></body></html>';
}

async function enviarCorreo(para: string, asunto: string, html: string, texto: string) {
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env('BREVO_API_KEY'), 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { name: CONFIG.nombreRemitente, email: env('REMITENTE_EMAIL') }, to: [{ email: para }], subject: asunto, htmlContent: html, textContent: texto }),
  });
  if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 300)}`);
}

async function telegram(texto: string) {
  if (!env('TELEGRAM_BOT_TOKEN') || !env('TELEGRAM_CHAT_ID')) return;
  await fetch(`https://api.telegram.org/bot${env('TELEGRAM_BOT_TOKEN')}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: env('TELEGRAM_CHAT_ID'), text: texto, disable_web_page_preview: true }),
  }).catch(() => {});
}

async function aviso(req: Request, url: URL) {
  const b = await req.json().catch(() => ({}));
  const tipo = b.type || url.searchParams.get('type') || url.searchParams.get('topic') || '';
  const id = String(b?.data?.id || url.searchParams.get('data.id') || url.searchParams.get('id') || '');
  if (tipo !== 'payment' || !/^\d+$/.test(id)) return json({ ok: true, ignorado: true });
  if (!(await firmaValida(req, url, id))) return json({ ok: false }, 401);

  const p = await mp(`/v1/payments/${id}`);
  const ref = String(p.external_reference || '');
  const valido = p.status === 'approved' && p.currency_id === CONFIG.moneda && Number(p.transaction_amount) >= CONFIG.precio && ref.startsWith('fkr-');
  if (!valido) return json({ ok: true, estado: p.status });

  const email = String(p.metadata?.email || p.payer?.email || '').toLowerCase();
  const nombre = String(p.payer?.first_name || p.additional_info?.payer?.first_name || '').trim() || 'piloto';

  // Registro único por pago: si ya existe, no se vuelve a entregar (Mercado Pago repite avisos).
  const ins = await sb('/rest/v1/fkr_ventas_mp', {
    method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=representation' },
    body: JSON.stringify({ payment_id: String(p.id), referencia: ref, email, nombre, importe: p.transaction_amount, moneda: p.currency_id, metodo: p.payment_method_id || '', prueba: p.live_mode === false, estado: 'enviando' }),
  });
  const filas = await ins.json().catch(() => []);
  if (!ins.ok) throw new Error('No se pudo registrar la venta: ' + JSON.stringify(filas).slice(0, 200));
  if (!Array.isArray(filas) || filas.length === 0) return json({ ok: true, repetido: true });

  const marcar = (estado: string, error = '') => sb(`/rest/v1/fkr_ventas_mp?payment_id=eq.${p.id}`, { method: 'PATCH', body: JSON.stringify({ estado, error, actualizado: new Date().toISOString() }) });
  try {
    if (!email) throw new Error('Pago aprobado sin correo');
    const { apk, zip } = await enlaces();
    const wa = `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(`Hola, compré Family Kart Racing (pedido ${p.id}) y necesito ayuda.`)}`;
    const clave = env('CLAVE_IPHONE') ? `Contraseña: ${env('CLAVE_IPHONE')}` : 'La contraseña te la enviamos por WhatsApp si la necesitas.';
    const texto = [`Hola, ${nombre}.`, '', '¡Gracias por tu compra! Tu pago está confirmado.', `Pedido: ${p.id}`, '',
      `ANDROID (el enlace vence en ${CONFIG.horasEnlace} horas):`, apk, ...(zip ? ['', 'Paquete completo (ZIP):', zip] : []), '',
      `IPHONE: abre en Safari ${CONFIG.iphoneUrl} → Compartir → Agregar a pantalla de inicio.`, clave, '',
      'JUGAR JUNTOS: misma red Wi-Fi → Multijugador → Crear sala Wi-Fi → Invitar por QR.', '', `¿Dudas? ${wa}`].join('\n');
    const asunto = `${p.live_mode === false ? '[PRUEBA] ' : ''}¡Tu Family Kart Racing está listo! Pedido ${p.id}`;
    await enviarCorreo(email, asunto, correoHtml({ nombre, pedido: String(p.id), apk, zip, clave, wa }), texto);
    await marcar('entregado');
    await telegram(`${p.live_mode === false ? '🧪 PRUEBA · ' : ''}🏎️ ¡NUEVA VENTA DE FAMILY KART RACING!\n\nCliente: ${nombre} (${email})\nImporte: $${p.transaction_amount} ${p.currency_id}\nMétodo: ${p.payment_method_id || ''}\nPedido MP: ${p.id}\nEntrega: enviada por correo ✅`);
    return json({ ok: true, entregado: true });
  } catch (err) {
    const msg = String((err as Error).message || err).slice(0, 300);
    await marcar('fallido', msg);
    await telegram(`⚠️ VENTA SIN ENTREGAR · Family Kart Racing\n\nPedido MP: ${p.id}\nCliente: ${nombre} (${email || 'sin correo'})\nError: ${msg}\n\nEntrégalo a mano por correo o WhatsApp.`);
    return json({ ok: true, entregado: false }); // 200: el problema es nuestro; ya avisamos por Telegram
  }
}

// ---------------------------------------------------------------- estado
async function estado(url: URL) {
  const id = url.searchParams.get('payment_id') || '';
  if (!/^\d{5,20}$/.test(id)) return json({ status: 'unknown' });
  try {
    const p = await mp(`/v1/payments/${id}`);
    if (!String(p.external_reference || '').startsWith('fkr-')) return json({ status: 'unknown' });
    const mail = String(p.metadata?.email || p.payer?.email || '');
    return json({ status: p.status, order_id: String(p.id), amount_total: p.transaction_amount, currency: String(p.currency_id || 'MXN').toLowerCase(), email_masked: mail.includes('@') ? `${mail[0]}•••@${mail.split('@')[1]}` : '', delivery_status: p.status === 'approved' ? 'delivered' : '' });
  } catch { return json({ status: 'unknown' }); }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const url = new URL(req.url);
  const accion = url.searchParams.get('accion');
  try {
    if (accion === 'crear' && req.method === 'POST') return await crear(req);
    if (accion === 'aviso' && req.method === 'POST') return await aviso(req, url);
    if (accion === 'estado' && req.method === 'GET') return await estado(url);
    return json({ error: 'no encontrado' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'error interno' }, 500); // Mercado Pago reintentará el aviso
  }
});
