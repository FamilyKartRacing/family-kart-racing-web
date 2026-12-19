import './styles.css';
import CFG from '../site.config.js';
import { api } from './config.js';

// Panel privado. La sesión se guarda solo en sessionStorage (se borra al cerrar la pestaña).
const SB = (CFG.supabaseUrl || '').replace(/\/$/, '');
const KEY = CFG.supabaseAnonKey || '';
const $ = (s) => document.querySelector(s);
const ESTADOS_PAGO = { pending_payment: 'Pendiente', paid: 'Pagado', failed: 'Fallido', refunded: 'Reembolsado' };
const ESTADOS_ENTREGA = { pending: 'Por enviar', preparing: 'En preparación', ready: 'Listo', delivered: 'Entregado', failed: 'Falló' };
let sesion = JSON.parse(sessionStorage.getItem('fkr-admin') || 'null');
let pedidos = [];

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pesos = (c, m = 'MXN') => new Intl.NumberFormat('es-MX', { style: 'currency', currency: m }).format((c || 0) / 100);
const fecha = (f) => f ? new Date(f).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) : '—';

function aviso(texto, tipo = '') {
  const el = $('[data-aviso]');
  el.hidden = !texto; el.textContent = texto || ''; el.className = 'aviso ' + tipo;
}

async function auth(ruta, cuerpo) {
  const r = await fetch(`${SB}/auth/v1/${ruta}`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.msg || 'No se pudo iniciar sesión');
  return j;
}

async function token() {
  if (!sesion) throw new Error('Sin sesión');
  if (Date.now() / 1000 > sesion.expires_at - 60) {
    try { guardar(await auth('token?grant_type=refresh_token', { refresh_token: sesion.refresh_token })); }
    catch { salir(); throw new Error('La sesión caducó. Vuelve a entrar.'); }
  }
  return sesion.access_token;
}
function guardar(j) {
  sesion = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600) };
  sessionStorage.setItem('fkr-admin', JSON.stringify(sesion));
}
function salir() { sesion = null; sessionStorage.removeItem('fkr-admin'); mostrar(); }

async function rest(ruta) {
  const r = await fetch(`${SB}/rest/v1/${ruta}`, { headers: { apikey: KEY, Authorization: `Bearer ${await token()}` } });
  if (!r.ok) throw new Error(`Error al leer ${ruta.split('?')[0]} (${r.status})`);
  return r.json();
}
async function accion(cuerpo) {
  const r = await fetch(api('admin'), { method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

function kpis(r) {
  const k = [
    ['Ventas pagadas', r.ventas_pagadas], ['Ingresos', pesos(r.ingresos_centavos)], ['Entregadas', r.entregadas],
    ['Por entregar', r.pendientes_entrega], ['Pagos pendientes', r.pagos_pendientes], ['Reembolsos', r.reembolsadas],
  ];
  $('[data-kpis]').innerHTML = k.map(([t, v]) => `<div class="kpi"><span>${esc(t)}</span><b>${esc(v)}</b></div>`).join('')
    + (Number(r.ventas_reales) === 0 ? '<p class="nota kpi-nota">Todas las ventas registradas son de prueba (modo test de Stripe).</p>' : '');
}

function pintarPedidos() {
  const f = $('[data-filtro]').value, q = $('[data-buscar]').value.trim().toLowerCase();
  const lista = pedidos.filter((p) => {
    if (f === 'pendiente_entrega' && !(p.payment_status === 'paid' && p.delivery_status !== 'delivered')) return false;
    if (f === 'preparing' && p.delivery_status !== 'preparing') return false;
    if (['paid', 'pending_payment', 'failed', 'refunded'].includes(f) && p.payment_status !== f) return false;
    return !q || [p.order_id, p.customer_name, p.customer_email].some((v) => String(v || '').toLowerCase().includes(q));
  });
  $('[data-pedidos]').innerHTML = lista.map((p) => `
    <tr>
      <td><b>${esc(p.order_id)}</b>${p.livemode ? '' : ' <span class="etq">prueba</span>'}</td>
      <td>${esc(fecha(p.created_at))}</td>
      <td>${esc(p.customer_name || '—')}<br><small>${esc(p.customer_email || '')}</small></td>
      <td>${esc(pesos(p.amount, (p.currency || 'mxn').toUpperCase()))}</td>
      <td><span class="est est-${esc(p.payment_status)}">${esc(ESTADOS_PAGO[p.payment_status] || p.payment_status)}</span></td>
      <td><span class="est est-${esc(p.delivery_status)}">${esc(ESTADOS_ENTREGA[p.delivery_status] || p.delivery_status)}</span>${p.last_error ? `<br><small title="${esc(p.last_error)}">⚠ ${esc(p.last_error.slice(0, 40))}</small>` : ''}</td>
      <td>${esc(p.downloads ?? 0)} / ${esc(p.max_downloads ?? '—')}</td>
      <td class="acciones">${p.payment_status === 'paid' ? (p.requires_manual
        ? `<button class="btn-mini" data-acc="entregar_manual" data-id="${esc(p.order_id)}">Marcar listo y enviar</button>`
        : `<button class="btn-mini" data-acc="reenviar" data-id="${esc(p.order_id)}">Reenviar correo</button>`) : ''}</td>
    </tr>`).join('') || '<tr><td colspan="8" class="vacio">No hay pedidos con ese filtro.</td></tr>';
}

async function cargar() {
  aviso('');
  try {
    const [res, ped] = await Promise.all([
      rest('fkr_resumen?select=*'),
      rest('orders?select=order_id,created_at,customer_name,customer_email,amount,currency,payment_status,delivery_status,downloads,max_downloads,requires_manual,livemode,last_error,delivered_at&order=created_at.desc&limit=500'),
    ]);
    kpis(res[0] || {}); pedidos = ped; pintarPedidos();
  } catch (e) { aviso(e.message, 'error'); }
  accion({ accion: 'precio' }).then((p) => {
    $('[data-precio-actual]').innerHTML = `Precio vigente: <b>${esc(pesos(p.unit_amount, p.currency.toUpperCase()))}</b> · ${p.livemode ? 'modo real' : 'modo de pruebas'} · <code>${esc(p.price_id)}</code>`;
  }).catch((e) => { $('[data-precio-actual]').textContent = 'No se pudo consultar el precio: ' + e.message; });
}

function mostrar() {
  const dentro = !!sesion;
  $('[data-login]').hidden = dentro; $('[data-panel]').hidden = !dentro; $('[data-salir]').hidden = !dentro;
  if (dentro) cargar();
}

if (!SB || !KEY) aviso('Falta configurar supabaseUrl y supabaseAnonKey en site.config.js.', 'error');

$('[data-form-login]').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  try {
    guardar(await auth('token?grant_type=password', { email: f.get('email'), password: f.get('password') }));
    const yo = await rest('fkr_admins?select=user_id');
    if (!yo.length) { salir(); throw new Error('Esta cuenta no tiene permiso de administrador.'); }
    ev.target.reset(); mostrar();
  } catch (e) { aviso(e.message, 'error'); }
});
$('[data-salir]').addEventListener('click', salir);
$('[data-recargar]').addEventListener('click', cargar);
$('[data-filtro]').addEventListener('change', pintarPedidos);
$('[data-buscar]').addEventListener('input', pintarPedidos);

$('[data-pedidos]').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-acc]'); if (!b) return;
  const textos = { reenviar: `¿Reenviar el correo de descarga del pedido ${b.dataset.id}?`, entregar_manual: `¿El pedido ${b.dataset.id} ya está preparado? Se enviará el correo de descarga al cliente.` };
  if (!confirm(textos[b.dataset.acc])) return;
  b.disabled = true;
  try { await accion({ accion: b.dataset.acc, order_id: b.dataset.id }); aviso('Listo: el correo se envió a la cola de n8n.', 'ok'); setTimeout(cargar, 1500); }
  catch (e) { aviso(e.message, 'error'); b.disabled = false; }
});

$('[data-form-precio]').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const n = Math.round(Number(new FormData(ev.target).get('pesos')));
  const conf = prompt(`Vas a cambiar el precio de venta. Escribe exactamente "${n} MXN" para confirmar:`);
  if (conf !== `${n} MXN`) return aviso('Cambio de precio cancelado.');
  try { const r = await accion({ accion: 'cambiar_precio', pesos: n, confirmar: conf }); aviso(`Precio nuevo activo: ${pesos(r.unit_amount)} (${r.livemode ? 'modo real' : 'modo de pruebas'}).`, 'ok'); ev.target.reset(); cargar(); }
  catch (e) { aviso(e.message, 'error'); }
});

$('[data-form-apk]').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target), archivo = f.get('apk');
  if (!archivo?.name?.toLowerCase().endsWith('.apk')) return aviso('Elige un archivo .apk', 'error');
  const barra = $('[data-progreso]');
  try {
    const sub = await accion({ accion: 'subir_apk', version: f.get('version') });
    barra.hidden = false; barra.value = 0;
    await new Promise((ok, mal) => { // XHR para mostrar el progreso de subida
      const x = new XMLHttpRequest();
      x.open('PUT', sub.signedUrl); x.setRequestHeader('x-upsert', 'true'); x.setRequestHeader('Content-Type', 'application/vnd.android.package-archive');
      x.upload.onprogress = (e) => { if (e.lengthComputable) barra.value = Math.round(e.loaded / e.total * 100); };
      x.onload = () => (x.status < 300 ? ok() : mal(new Error('La subida falló (' + x.status + ')')));
      x.onerror = () => mal(new Error('La subida falló'));
      x.send(archivo);
    });
    if (!confirm(`Archivo subido como ${sub.ruta}. ¿Activarlo ahora para todas las descargas nuevas?`)) return aviso('Subido, pero no activado.');
    await accion({ accion: 'activar_apk', ruta: sub.ruta });
    aviso(`Listo: las descargas ahora entregan ${sub.ruta}.`, 'ok'); ev.target.reset();
  } catch (e) { aviso(e.message, 'error'); }
  finally { barra.hidden = true; }
});

mostrar();
