// Genera n8n/family-kart-racing-mercadopago.json (workflow importable, SIN credenciales).
// Uso: node n8n/generar-mercadopago.mjs
import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const SITIO = 'https://familykartracing.github.io/family-kart-racing-web/';
const ORIGEN = 'https://familykartracing.github.io';

const nodes = [];
const connections = {};
const nodo = (name, type, typeVersion, position, parameters, extra = {}) => {
  nodes.push({ parameters, id: randomUUID(), name, type, typeVersion, position, ...extra });
  return name;
};
const une = (de, a, salida = 0) => {
  connections[de] ??= { main: [] };
  while (connections[de].main.length <= salida) connections[de].main.push([]);
  connections[de].main[salida].push({ node: a, type: 'main', index: 0 });
};
const credMP = { httpHeaderAuth: { id: '', name: 'Mercado Pago (Access Token)' } };
const credSB = { supabaseApi: { id: '', name: 'Supabase Family Kart Racing' } };
const credTG = { telegramApi: { id: '', name: 'Bot Telegram ventas' } };
const credSMTP = { smtp: { id: '', name: 'Correo de ventas (SMTP)' } };

// ---------------------------------------------------------------- Configuración (un solo lugar)
const CONFIG_CODE = `// ====== CONFIGURACIÓN · edita SOLO estos valores ======
return [{ json: {
  precio: 399,                       // MXN. El precio lo pone n8n, nunca la página.
  moneda: 'MXN',
  titulo: 'Pack Family · 3 videojuegos',
  sitio: '${SITIO}',
  n8nUrl: 'https://TU-N8N.app.n8n.cloud', // tu dirección de n8n, sin / al final
  supabaseUrl: 'https://TU-PROYECTO.supabase.co',
  bucket: 'juego',
  rutaApk: 'Family-Kart-Racing-3.2.0-debug.apk', // nombre del archivo dentro del bucket privado
  rutaZip: '',                       // opcional: nombre del ZIP en el bucket (se manda como 2.º enlace)
  rutaFighters: 'Family-Fighters.apk', // Family Fighters dentro del bucket privado
  runUrl: '',                        // enlace de Google Drive de Family Run (pesa más de 50 MB)
  horasEnlace: 72,
  remitente: 'Family Kart Racing <ventas@TU-DOMINIO.mx>',
  whatsapp: '526624133358',
  iphoneUrl: 'https://torreszunigajuliocesar-beep.github.io/family-kart-racing/',
  claveIphone: '',                   // la contraseña de la app web para iPhone
  telegramChatId: '',                // tu chat ID de Telegram
  secretoWebhook: '',                // "Clave secreta" de Webhooks en tu app de Mercado Pago
  ...$input.first().json,
} }];`;

// ================================================================ 1) CREAR PAGO
nodo('Página: crear pago', 'n8n-nodes-base.webhook', 2, [0, 0], {
  httpMethod: 'POST', path: 'fkr-crear-pago', responseMode: 'responseNode',
  options: { allowedOrigins: ORIGEN },
}, { webhookId: randomUUID() });
nodo('Config (crear)', 'n8n-nodes-base.code', 2, [220, 0], { jsCode: CONFIG_CODE.replace('...$input.first().json,', 'entrada: $input.first().json.body || {},') });
nodo('Armar preferencia', 'n8n-nodes-base.code', 2, [440, 0], {
  jsCode: `const c = $input.first().json;
const e = c.entrada || {};
const ref = 'fkr-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const limpio = (v, n = 80) => String(v || '').replace(/[^\\w .:@\\/-]/g, '').slice(0, n);
const correo = String(e.email || '').trim().toLowerCase();
const email = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(correo) && correo.length <= 120 ? correo : '';
const preferencia = {
  items: [{ id: 'fkr-3', title: c.titulo, description: 'Videojuego digital para Android y iPhone (app web)', category_id: 'games', quantity: 1, currency_id: c.moneda, unit_price: c.precio }],
  external_reference: ref,
  back_urls: { success: c.sitio + 'pago-exitoso/', pending: c.sitio + 'pago-pendiente/', failure: c.sitio + 'pago-cancelado/' },
  auto_return: 'approved',
  notification_url: c.n8nUrl + '/webhook/fkr-aviso-mp',
  statement_descriptor: 'FAMILYKART',
  ...(email ? { payer: { email } } : {}),
  metadata: { producto: 'family-kart-racing', email, evento: limpio(e.eventId, 64), origen: limpio(e.origen, 120) },
};
return [{ json: { preferencia, ref } }];`,
});
nodo('MP: crear preferencia', 'n8n-nodes-base.httpRequest', 4.2, [660, 0], {
  method: 'POST', url: 'https://api.mercadopago.com/checkout/preferences',
  authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
  sendHeaders: true, headerParameters: { parameters: [{ name: 'X-Idempotency-Key', value: '={{ $json.ref }}' }] },
  sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.preferencia) }}', options: {},
}, { credentials: credMP });
nodo('Responder a la página', 'n8n-nodes-base.respondToWebhook', 1.1, [880, 0], {
  respondWith: 'json', responseBody: '={{ JSON.stringify({ init_point: $json.init_point }) }}',
  options: { responseHeaders: { entries: [{ name: 'Access-Control-Allow-Origin', value: ORIGEN }] } },
});
une('Página: crear pago', 'Config (crear)'); une('Config (crear)', 'Armar preferencia');
une('Armar preferencia', 'MP: crear preferencia'); une('MP: crear preferencia', 'Responder a la página');

// ================================================================ 2) AVISO DE MERCADO PAGO → ENTREGA
nodo('Mercado Pago: aviso', 'n8n-nodes-base.webhook', 2, [0, 300], {
  httpMethod: 'POST', path: 'fkr-aviso-mp', responseMode: 'onReceived', options: {},
}, { webhookId: randomUUID() });
nodo('Config (aviso)', 'n8n-nodes-base.code', 2, [220, 300], { jsCode: CONFIG_CODE.replace('...$input.first().json,', 'aviso: $input.first().json,') });
nodo('Validar aviso', 'n8n-nodes-base.code', 2, [440, 300], {
  jsCode: `// Valida la firma x-signature (si configuraste secretoWebhook) y extrae el ID del pago.
// Aunque la firma sea válida, el pago SIEMPRE se confirma después consultando a Mercado Pago.
const c = $input.first().json;
const a = c.aviso || {};
const q = a.query || {}, b = a.body || {}, h = a.headers || {};
const tipo = b.type || q.type || q.topic || '';
const id = String((b.data && b.data.id) || q['data.id'] || q.id || '');
if (tipo !== 'payment' || !/^\\d+$/.test(id)) return [];   // otros avisos (merchant_order, etc.) se ignoran
if (c.secretoWebhook) {
  const crypto = require('crypto');
  const partes = Object.fromEntries(String(h['x-signature'] || '').split(',').map((p) => p.trim().split('=')));
  const manifiesto = 'id:' + (q['data.id'] || id).toLowerCase() + ';request-id:' + (h['x-request-id'] || '') + ';ts:' + (partes.ts || '') + ';';
  const firma = crypto.createHmac('sha256', c.secretoWebhook).update(manifiesto).digest('hex');
  const ok = partes.v1 && partes.v1.length === firma.length && crypto.timingSafeEqual(Buffer.from(partes.v1), Buffer.from(firma));
  if (!ok) return [];                                      // firma inválida: no se hace nada
}
const { aviso, ...config } = c;
return [{ json: { ...config, paymentId: id } }];`,
});
nodo('MP: consultar pago', 'n8n-nodes-base.httpRequest', 4.2, [660, 300], {
  method: 'GET', url: '=https://api.mercadopago.com/v1/payments/{{ $json.paymentId }}',
  authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: {},
}, { credentials: credMP });
nodo('¿Aprobado y no entregado?', 'n8n-nodes-base.code', 2, [880, 300], {
  jsCode: `const c = $('Validar aviso').first().json;
const p = $input.first().json;
const memoria = $getWorkflowStaticData('global');
memoria.entregados ??= {};
const ref = String(p.external_reference || '');
const valido = p.status === 'approved' && p.currency_id === c.moneda && Number(p.transaction_amount) >= c.precio && ref.startsWith('fkr-');
if (!valido) return [];
if (memoria.entregados[p.id]) return [];                 // aviso repetido: ya se entregó
const email = (p.metadata && p.metadata.email) || (p.payer && p.payer.email) || '';
if (!email) throw new Error('Pago ' + p.id + ' aprobado sin correo: entrégalo a mano');
const nombre = ((p.payer && p.payer.first_name) || (p.additional_info && p.additional_info.payer && p.additional_info.payer.first_name) || '').trim();
return [{ json: { ...c, pedido: String(p.id), ref, email, nombre: nombre || 'piloto', importe: p.transaction_amount, metodo: p.payment_method_id || '', prueba: p.live_mode === false } }];`,
});
nodo('Supabase: enlace temporal', 'n8n-nodes-base.httpRequest', 4.2, [1100, 300], {
  method: 'POST', url: '={{ $json.supabaseUrl }}/storage/v1/object/sign/{{ $json.bucket }}',
  authentication: 'predefinedCredentialType', nodeCredentialType: 'supabaseApi',
  sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ expiresIn: $json.horasEnlace * 3600, paths: [$json.rutaApk, $json.rutaZip, $json.rutaFighters].filter(Boolean) }) }}', options: {},
}, { credentials: credSB });
nodo('Armar correo', 'n8n-nodes-base.code', 2, [1320, 300], {
  jsCode: `const d = $('¿Aprobado y no entregado?').first().json;
const lista = $input.all().map((i) => i.json).flat();
const url = (ruta) => { const f = lista.find((x) => x.path === ruta && !x.error); return f && (f.signedURL || f.signedUrl) ? d.supabaseUrl + '/storage/v1' + (f.signedURL || f.signedUrl) + '&download=' + encodeURIComponent(ruta) : ''; };
const enlace = url(d.rutaApk);
if (!enlace) throw new Error('Supabase no devolvió el enlace firmado de Family Kart');
const enlaceZip = d.rutaZip ? url(d.rutaZip) : '';
const enlaceFF = d.rutaFighters ? url(d.rutaFighters) : '';
if (d.rutaFighters && !enlaceFF) throw new Error('Supabase no devolvió el enlace de Family Fighters (¿subiste ' + d.rutaFighters + ' al bucket?)');
const enlaceRun = d.runUrl || '';
const esc = (s) => String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const wa = 'https://wa.me/' + d.whatsapp + '?text=' + encodeURIComponent('Hola, compré el Pack Family (pedido ' + d.pedido + ') y necesito ayuda.');
const clave = d.claveIphone ? 'Contraseña: ' + d.claveIphone : 'La contraseña te la enviamos por WhatsApp si la necesitas.';
const sinRun = 'Escríbenos por WhatsApp con tu número de pedido y te lo enviamos.';
const texto = ['Hola, ' + d.nombre + '.', '', '¡Gracias por tu compra! Tu pago está confirmado.', 'Pedido: ' + d.pedido, '',
  'Los enlaces de Family Kart y Family Fighters vencen en ' + d.horasEnlace + ' horas. Abre cada archivo .apk en tu celular Android y acepta "Instalar apps de origen desconocido" si te lo pide.', '',
  '1) FAMILY KART RACING · Android:', enlace,
  ...(enlaceZip ? ['Paquete completo (ZIP con Android, iPhone e instrucciones):', enlaceZip] : []),
  'iPhone (los 3 juegos en el mismo enlace): abre en Safari ' + d.iphoneUrl + ' y toca Compartir → Agregar a pantalla de inicio. ' + clave,
  'Jugar juntos: todos en la misma red Wi-Fi. En Multijugador, el anfitrión elige Crear sala Wi-Fi → Invitar por QR.', '',
  '2) FAMILY FIGHTERS · Android:', enlaceFF || sinRun,
  'En iPhone está en el mismo enlace que Family Kart. Personaliza a tu familia en "Personalizar mi familia". Para 2 jugadores: VS local en un celular o Multijugador Wi-Fi en dos celulares Android.', '',
  '3) FAMILY RUN · Android:', enlaceRun || sinRun,
  'Toca rápido y con ritmo para correr. Personaliza en Mi familia. Multijugador por Wi-Fi o sin Wi-Fi (Bluetooth). En iPhone está en el mismo enlace (carreras contra la computadora; la primera vez tarda en abrir).', '',
  'Para jugar juntos, todos deben tener instalada la misma versión del juego.', '',
  '¿Dudas? Escríbenos por WhatsApp: ' + wa, '', '¡A jugar en familia!', 'Equipo Family'].join('\\n');
const btn = (url, txt, color) => '<a href="' + esc(url) + '" style="display:inline-block;background:' + color + ';color:#10162f;font-weight:800;text-decoration:none;padding:14px 22px;border-radius:12px">' + txt + '</a>';
const h2 = (t, c) => '<h2 style="color:' + c + ';font-size:20px;margin:26px 0 8px">' + t + '</h2>';
const nota = (t) => '<p style="font-size:13px;color:#b8c0e8">' + t + '</p>';
const html = '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>'
  + '<body style="margin:0;background:#0b1030;font-family:Arial,sans-serif;color:#eef1ff"><div style="max-width:560px;margin:0 auto;padding:28px 20px">'
  + '<h1 style="color:#ffd23f;margin:0 0 6px">¡Tus 3 videojuegos están listos!</h1>'
  + '<p>Hola, ' + esc(d.nombre) + '. Tu pago está confirmado. Pedido <b>' + esc(d.pedido) + '</b>.</p>'
  + nota('Los enlaces de Family Kart y Family Fighters son personales y vencen en ' + d.horasEnlace + ' horas. Abre cada .apk en tu celular Android y permite instalar apps de origen desconocido si te lo pide.')
  + h2('1 · Family Kart Racing', '#ffd23f') + '<p>' + btn(enlace, 'Descargar para Android', '#ffd23f') + '</p>'
  + (enlaceZip ? '<p>' + btn(enlaceZip, 'Paquete completo (ZIP)', '#ffffff') + '</p>' : '')
  + '<p>' + btn(d.iphoneUrl, 'Abrir en iPhone: los 3 juegos (Safari)', '#2de2cf') + '</p>'
  + nota('iPhone: toca Compartir → Agregar a pantalla de inicio → Agregar. Ábrelo con internet la primera vez. ' + esc(clave) + '<br>Jugar juntos: misma red Wi-Fi → Multijugador → Crear sala Wi-Fi → Invitar por QR.')
  + h2('2 · Family Fighters', '#ff4f8c') + (enlaceFF ? '<p>' + btn(enlaceFF, 'Descargar para Android', '#ff4f8c') + '</p>' : nota(sinRun))
  + nota('Personaliza a tu familia en «Personalizar mi familia». 2 jugadores: VS local en un celular o Multijugador Wi-Fi en dos.')
  + h2('3 · Family Run', '#2de2cf') + (enlaceRun ? '<p>' + btn(enlaceRun, 'Descargar para Android', '#2de2cf') + '</p>' : nota(sinRun))
  + nota('Toca rápido y con ritmo para correr. Multijugador por Wi-Fi o sin Wi-Fi (Bluetooth) en Android. En iPhone está en el mismo enlace: carreras contra la computadora; la primera vez tarda en abrir.')
  + '<p style="margin-top:26px">' + btn(wa, '¿Dudas? Escríbenos por WhatsApp', '#25d366') + '</p>'
  + '<p style="font-size:12px;color:#8a93c4;margin-top:28px">Pagos procesados por Mercado Pago. No guardamos datos de tarjetas.</p></div></body></html>';
const asunto = (d.prueba ? '[PRUEBA] ' : '') + '¡Tus 3 videojuegos están listos! Pedido ' + d.pedido;
return [{ json: { ...d, enlace, enlaceZip, enlaceFF, enlaceRun, texto, html, asunto } }];`,
});
nodo('Correo al cliente', 'n8n-nodes-base.emailSend', 2.1, [1540, 300], {
  fromEmail: '={{ $json.remitente }}', toEmail: '={{ $json.email }}', subject: '={{ $json.asunto }}',
  emailFormat: 'both', text: '={{ $json.texto }}', html: '={{ $json.html }}', options: { appendAttribution: false },
}, { credentials: credSMTP, retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 });
nodo('Marcar entregado', 'n8n-nodes-base.code', 2, [1760, 300], {
  jsCode: `const d = $('Armar correo').first().json;
const memoria = $getWorkflowStaticData('global');
memoria.entregados ??= {};
memoria.entregados[d.pedido] = new Date().toISOString();
return [{ json: d }];`,
});
nodo('Telegram: nueva venta', 'n8n-nodes-base.telegram', 1.2, [1980, 300], {
  chatId: '={{ $json.telegramChatId }}',
  text: "={{ $json.prueba ? '🧪 PRUEBA · ' : '' }}🏎️ ¡NUEVA VENTA DE FAMILY KART RACING!\n\nCliente: {{ $json.nombre }} ({{ $json.email }})\nImporte: ${{ $json.importe }} {{ $json.moneda }}\nMétodo: {{ $json.metodo }}\nPedido MP: {{ $json.pedido }}\nEntrega: enviada por correo ✅",
  additionalFields: { appendAttribution: false },
}, { credentials: credTG });
une('Mercado Pago: aviso', 'Config (aviso)'); une('Config (aviso)', 'Validar aviso');
une('Validar aviso', 'MP: consultar pago'); une('MP: consultar pago', '¿Aprobado y no entregado?');
une('¿Aprobado y no entregado?', 'Supabase: enlace temporal'); une('Supabase: enlace temporal', 'Armar correo');
une('Armar correo', 'Correo al cliente'); une('Correo al cliente', 'Marcar entregado'); une('Marcar entregado', 'Telegram: nueva venta');

// ================================================================ 3) ESTADO DEL PAGO (página de gracias)
nodo('Página: estado del pago', 'n8n-nodes-base.webhook', 2, [0, 600], {
  httpMethod: 'GET', path: 'fkr-estado-pago', responseMode: 'responseNode', options: { allowedOrigins: ORIGEN },
}, { webhookId: randomUUID() });
nodo('ID válido', 'n8n-nodes-base.code', 2, [220, 600], {
  jsCode: `const id = String(($input.first().json.query || {}).payment_id || '');
return [{ json: { paymentId: /^\\d{5,20}$/.test(id) ? id : '0' } }];`,
});
nodo('MP: consultar estado', 'n8n-nodes-base.httpRequest', 4.2, [440, 600], {
  method: 'GET', url: '=https://api.mercadopago.com/v1/payments/{{ $json.paymentId }}',
  authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: {},
}, { credentials: credMP, onError: 'continueRegularOutput' });
nodo('Resumen sin datos privados', 'n8n-nodes-base.code', 2, [660, 600], {
  jsCode: `const p = $input.first().json || {};
const ref = String(p.external_reference || '');
if (!p.status || !ref.startsWith('fkr-')) return [{ json: { status: 'unknown' } }];
const mail = String((p.payer && p.payer.email) || '');
const oculto = mail.includes('@') ? mail[0] + '•••@' + mail.split('@')[1] : '';
return [{ json: { status: p.status, order_id: String(p.id), amount_total: p.transaction_amount, currency: String(p.currency_id || 'MXN').toLowerCase(), email_masked: oculto, delivery_status: p.status === 'approved' ? 'sending' : '' } }];`,
});
nodo('Responder estado', 'n8n-nodes-base.respondToWebhook', 1.1, [880, 600], {
  respondWith: 'json', responseBody: '={{ JSON.stringify($json) }}',
  options: { responseHeaders: { entries: [{ name: 'Access-Control-Allow-Origin', value: ORIGEN }, { name: 'Cache-Control', value: 'no-store' }] } },
});
une('Página: estado del pago', 'ID válido'); une('ID válido', 'MP: consultar estado');
une('MP: consultar estado', 'Resumen sin datos privados'); une('Resumen sin datos privados', 'Responder estado');

nodo('Nota', 'n8n-nodes-base.stickyNote', 1, [0, -260], {
  width: 980, height: 220,
  content: '## Family Kart Racing · Mercado Pago\n1. Edita **Config (crear)** y **Config (aviso)** con los mismos valores (precio, tu dirección de n8n, Supabase, Telegram, secreto de webhook).\n2. Credenciales: **Mercado Pago (Access Token)** = Header Auth, nombre `Authorization`, valor `Bearer TU_ACCESS_TOKEN`; **Supabase** (URL + service_role); **SMTP**; **Telegram**.\n3. Activa el workflow. En tu app de Mercado Pago → Webhooks, pon la URL de producción de *Mercado Pago: aviso* y marca el evento **Pagos**.\nLas claves viven solo en n8n: nunca en la página ni en GitHub.',
});

const wf = {
  name: 'Family Kart Racing · Mercado Pago (cobro y entrega)',
  nodes, connections, pinData: {}, active: false,
  settings: { executionOrder: 'v1', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all', timezone: 'America/Hermosillo' },
  meta: { templateCredsSetupCompleted: false }, tags: [],
};
writeFileSync(new URL('./family-kart-racing-mercadopago.json', import.meta.url), JSON.stringify(wf, null, 2) + '\n');
console.log('ok', nodes.length, 'nodos');
