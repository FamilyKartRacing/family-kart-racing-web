// Genera n8n/family-kart-racing-entrega.json a partir de las plantillas de /emails.
// Uso: node n8n/generar.mjs   (no contiene credenciales: se eligen al importar en n8n)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const leer = (f) => readFileSync(raiz + 'emails/' + f, 'utf8');
const asuntos = JSON.parse(leer('asuntos.json'));
// {{campo}} de las plantillas -> expresión n8n sobre $json (el nodo anterior al correo)
const expr = (t, html) => '=' + t.replace(/\{\{(\w+)\}\}/g, (_, k) => `{{ $json.${html && k === 'nombre' ? 'nombre_html' : html && k === 'aviso_prueba' ? 'aviso_prueba_html' : k} }}`);

const nodos = [];
const conexiones = {};
let y = 0;
function nodo(name, type, typeVersion, parameters, pos, extra = {}) {
  nodos.push({ parameters, id: crypto.randomUUID(), name, type, typeVersion, position: pos, ...extra });
  return name;
}
function unir(de, a, salida = 0) {
  conexiones[de] ??= { main: [] };
  while (conexiones[de].main.length <= salida) conexiones[de].main.push([]);
  conexiones[de].main[salida].push({ node: a, type: 'main', index: 0 });
}

// ---------------------------------------------------------------- entrada
const WEBHOOK = nodo('Webhook Stripe→n8n', 'n8n-nodes-base.webhook', 2, {
  httpMethod: 'POST', path: 'family-kart-racing', authentication: 'headerAuth', responseMode: 'lastNode', options: {},
}, [0, 300], { webhookId: crypto.randomUUID() });

const CONFIG = nodo('Configuración', 'n8n-nodes-base.set', 3.4, {
  mode: 'manual', includeOtherFields: true,
  assignments: { assignments: [
    { id: crypto.randomUUID(), name: 'remitente', value: 'Family Kart Racing <ventas@TU-DOMINIO.mx>', type: 'string' },
    { id: crypto.randomUUID(), name: 'responder_a', value: 'soporte@TU-DOMINIO.mx', type: 'string' },
  ] }, options: {},
}, [220, 300]);

const VALIDAR = nodo('Validar aviso', 'n8n-nodes-base.code', 2, { jsCode: `// La autenticación la hace el Webhook (Header Auth: x-fkr-secret).
// Aquí se rechazan avisos viejos (anti-repetición) o incompletos.
const b = $json.body || {};
const ts = Number(($json.headers || {})['x-fkr-timestamp'] || b.ts || 0);
if (!ts || Math.abs(Date.now() / 1000 - ts) > 600) throw new Error('Aviso caducado o sin marca de tiempo');
const eventos = ['pago_confirmado', 'reenvio', 'pago_fallido', 'reembolso', 'alerta'];
if (!eventos.includes(b.evento)) throw new Error('Evento desconocido: ' + b.evento);
const p = b.pedido || {}, c = b.config || {};
if (b.evento !== 'alerta' && !p.order_id) throw new Error('Falta order_id');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
const nombre = String(p.nombre || 'jugador').split(' ')[0].slice(0, 60);
const prueba = !!p.prueba;
return [{ json: {
  evento: b.evento, motivo: b.motivo || '',
  order_id: p.order_id || '', nombre, nombre_html: esc(nombre), nombre_completo: p.nombre || '', email: p.email || '',
  producto: p.producto || 'Family Kart Racing', importe: p.importe || '', moneda: p.moneda || 'MXN',
  entrega: p.entrega || '', requiere_preparacion: !!p.requiere_preparacion, prueba,
  site_url: c.site_url, supabase_url: c.supabase_url, instructions_url: c.instrucciones_url, reintento_url: c.reintento_url,
  personalizacion_url: c.personalizacion_url, telegram_chat_id: c.telegram_chat_id,
  dias_enlace: c.dias_enlace || 30, max_descargas: c.max_descargas || 5,
  remitente: $json.remitente, responder_a: $json.responder_a,
  aviso_prueba: prueba ? '\\n\\n[PRUEBA] Este pedido se hizo en el modo de pruebas de Stripe: no hubo cobro real.' : '',
  aviso_prueba_html: prueba ? '<br><b>[PRUEBA]</b> Pedido en modo de pruebas de Stripe: no hubo cobro real.' : '',
} }];` }, [440, 300]);

const SWITCH = nodo('¿Qué pasó?', 'n8n-nodes-base.switch', 3.2, {
  rules: { values: ['pago_confirmado|reenvio', 'pago_fallido', 'reembolso', 'alerta'].map((ev, i) => ({
    outputKey: ['Entregar', 'Pago fallido', 'Reembolso', 'Alerta'][i], renameOutput: true,
    conditions: { options: { caseSensitive: true, typeValidation: 'strict', version: 2 }, combinator: 'or',
      conditions: ev.split('|').map((v) => ({ id: crypto.randomUUID(), leftValue: '={{ $json.evento }}', rightValue: v, operator: { type: 'string', operation: 'equals' } })) },
  })) }, options: {},
}, [660, 300]);

// ---------------------------------------------------------------- entrega
const supabaseHttp = (name, rpc, body, pos, extra = {}) => nodo(name, 'n8n-nodes-base.httpRequest', 4.2, {
  method: 'POST', url: `={{ $('Validar aviso').item.json.supabase_url }}/rest/v1/rpc/${rpc}`,
  authentication: 'predefinedCredentialType', nodeCredentialType: 'supabaseApi',
  sendBody: true, specifyBody: 'json', jsonBody: body, options: {},
}, pos, extra);

const EMITIR = supabaseHttp('Registrar entrega y crear enlace', 'fkr_issue_access',
  `={{ JSON.stringify({ p_order_id: $json.order_id, p_site_url: $json.site_url, p_days: $json.dias_enlace, p_max_downloads: $json.max_descargas }) }}`, [900, 120]);

const DATOS = nodo('Datos de entrega', 'n8n-nodes-base.code', 2, { jsCode: `const v = $('Validar aviso').item.json;
const r = Array.isArray($json) ? $json[0] : ($json[0] || $json);
const vence = r.expires_at ? new Date(r.expires_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' }) : '';
return [{ json: { ...v, download_url: r.download_url, vence, requires_manual: !!r.requires_manual } }];` }, [1120, 120]);

const MANUAL = nodo('¿Edición manual?', 'n8n-nodes-base.if', 2.2, {
  conditions: { options: { caseSensitive: true, typeValidation: 'loose', version: 2 }, combinator: 'and',
    conditions: [{ id: crypto.randomUUID(), leftValue: '={{ $json.requires_manual }}', rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }] },
  options: {},
}, [1340, 120]);

const correo = (name, plantilla, pos) => nodo(name, 'n8n-nodes-base.emailSend', 2.1, {
  fromEmail: '={{ $json.remitente }}', toEmail: '={{ $json.email }}',
  subject: '=' + asuntos[plantilla] + '{{ $json.prueba ? " [PRUEBA]" : "" }}',
  emailFormat: 'both', text: expr(leer(plantilla + '.txt'), false), html: expr(leer(plantilla + '.html'), true),
  options: { appendAttribution: false, replyTo: '={{ $json.responder_a }}' },
}, pos, { onError: 'continueErrorOutput', retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 });

const C_DESCARGA = correo('Correo: juego listo', 'entrega', [1560, 0]);
const C_PERSONAL = correo('Correo: formulario de personalización', 'personalizacion', [1560, 240]);

const estado = (name, st, pos, err = 'null') => supabaseHttp(name, 'fkr_set_delivery',
  `={{ JSON.stringify({ p_order_id: $('Datos de entrega').item.json.order_id, p_status: '${st}', p_error: ${err} }) }}`, pos);
const ENTREGADO = estado('Estado: entregado', 'delivered', [1800, -40]);
const PREPARANDO = estado('Estado: en preparación', 'preparing', [1800, 200]);
const FALLO = estado('Estado: entrega fallida', 'failed', [1800, 420], `($json.error && $json.error.message) || 'Error al enviar el correo'`);

const telegram = (name, texto, pos, extra = {}) => nodo(name, 'n8n-nodes-base.telegram', 1.2, {
  chatId: "={{ $('Validar aviso').item.json.telegram_chat_id }}", text: '=' + texto, additionalFields: { appendAttribution: false },
}, pos, { onError: 'continueRegularOutput', ...extra });

const venta = (entrega) => `{{ $('Validar aviso').item.json.prueba ? '🧪 PRUEBA · ' : '' }}🏎️ ¡NUEVA VENTA DE FAMILY KART RACING!

Cliente: {{ $('Validar aviso').item.json.nombre_completo }}
Producto: Family Kart Racing
Importe: \${{ $('Validar aviso').item.json.importe }} {{ $('Validar aviso').item.json.moneda }}
Estado: Pago confirmado
Pedido: {{ $('Validar aviso').item.json.order_id }}
Entrega: ${entrega}`;
const T_VENTA = telegram('Telegram: venta entregada', venta(`{{ $('Validar aviso').item.json.evento === 'reenvio' ? 'Correo reenviado' : 'Enviada por correo' }}`), [2040, -40]);
const T_PREP = telegram('Telegram: venta por preparar', venta('Pendiente de personalización manual ✋'), [2040, 200]);
const T_FALLO = telegram('Telegram: entrega fallida', `⚠️ FALLÓ LA ENTREGA DE FAMILY KART RACING

Pedido: {{ $('Validar aviso').item.json.order_id }}
Cliente: {{ $('Validar aviso').item.json.nombre_completo }} ({{ $('Validar aviso').item.json.email }})
Error: {{ $('Estado: entrega fallida').item.json.last_error || 'correo no enviado' }}
Stripe reintentará el aviso automáticamente; también puedes reenviarlo desde el panel.`, [2040, 420]);
const PARAR = nodo('Responder error (Stripe reintenta)', 'n8n-nodes-base.stopAndError', 1, { errorMessage: 'No se pudo enviar el correo de entrega' }, [2260, 420]);

// ---------------------------------------------------------------- otros eventos
const C_FALLIDO = correo('Correo: pago no completado', 'pago-fallido', [900, 460]);
const T_FALLIDO = telegram('Telegram: pago fallido', `❌ Pago no completado · Family Kart Racing

Cliente: {{ $('Validar aviso').item.json.nombre_completo }}
Importe: \${{ $('Validar aviso').item.json.importe }} {{ $('Validar aviso').item.json.moneda }}
Pedido: {{ $('Validar aviso').item.json.order_id }}
Se le envió el enlace para reintentar.`, [1120, 520]);
const T_REEMBOLSO = telegram('Telegram: reembolso', `↩️ Reembolso · Family Kart Racing

Pedido: {{ $json.order_id }}
Cliente: {{ $json.nombre_completo }}
Importe: \${{ $json.importe }} {{ $json.moneda }}
El enlace de descarga quedó desactivado.`, [900, 680]);
const T_ALERTA = telegram('Telegram: alerta', `🚨 Alerta de la tienda Family Kart Racing

{{ $json.motivo }}
Pedido: {{ $json.order_id || '—' }}
Revisa el panel y el registro de Stripe antes de entregar nada a mano.`, [900, 860]);

unir(WEBHOOK, CONFIG); unir(CONFIG, VALIDAR); unir(VALIDAR, SWITCH);
unir(SWITCH, EMITIR, 0); unir(SWITCH, C_FALLIDO, 1); unir(SWITCH, T_REEMBOLSO, 2); unir(SWITCH, T_ALERTA, 3);
unir(EMITIR, DATOS); unir(DATOS, MANUAL);
unir(MANUAL, C_PERSONAL, 0); unir(MANUAL, C_DESCARGA, 1);
unir(C_DESCARGA, ENTREGADO, 0); unir(C_DESCARGA, FALLO, 1);
unir(C_PERSONAL, PREPARANDO, 0); unir(C_PERSONAL, FALLO, 1);
unir(ENTREGADO, T_VENTA); unir(PREPARANDO, T_PREP); unir(FALLO, T_FALLO); unir(T_FALLO, PARAR);
unir(C_FALLIDO, T_FALLIDO, 0); unir(C_FALLIDO, T_FALLIDO, 1);

const nota = (contenido, pos, w = 420, h = 300) => nodos.push({ parameters: { content: contenido, width: w, height: h, color: 5 }, id: crypto.randomUUID(), name: 'Nota ' + nodos.length, type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: pos });
nota(`## Family Kart Racing · entrega automática
Este flujo lo llama **solo** el backend (Supabase Edge Function \`stripe-webhook\`) después de verificar la firma de Stripe y confirmar que \`payment_status = paid\` y que importe, moneda y producto coinciden.

**Credenciales que debes elegir al importar** (no vienen en el archivo):
1. Webhook → *Header Auth*: nombre \`x-fkr-secret\`, valor = \`N8N_WEBHOOK_SECRET\`.
2. Nodos HTTP → *Supabase API* (URL del proyecto + service_role key).
3. Correos → *SMTP* de tu proveedor transaccional.
4. Telegram → token del bot.

Edita remitente y correo de respuesta en **Configuración**.`, [-60, -320], 520, 420);

const wf = {
  name: 'Family Kart Racing · Entrega automática',
  nodes: nodos, connections: conexiones, pinData: {}, active: false,
  settings: { executionOrder: 'v1', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all', timezone: 'America/Hermosillo' },
  meta: { templateCredsSetupCompleted: false }, tags: [],
};
writeFileSync(raiz + 'n8n/family-kart-racing-entrega.json', JSON.stringify(wf, null, 2) + '\n');
console.log('OK', nodos.length, 'nodos');
