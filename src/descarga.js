// Página de descarga privada: el enlace del correo lleva un token individual.
// El APK vive en almacenamiento privado; el backend valida el token y entrega un enlace firmado de pocos minutos.
import './styles.css';
import { api, tieneBackend, pintarSoporte } from './config.js';

const $ = (s) => document.querySelector(s);
const token = new URLSearchParams(location.search).get('t') || '';
pintarSoporte();
// el token no debe quedar en el historial ni viajar como Referer
history.replaceState(null, '', location.pathname + '#instalacion');

function fallo(t) { $('[data-cargando]')?.remove(); const e = $('[data-error]'); e.hidden = false; e.textContent = t; }
const MSG = {
  invalido: 'Este enlace no es válido. Revisa que lo hayas copiado completo desde el correo.',
  vencido: 'Este enlace ya venció. Escríbenos con tu número de pedido y te enviamos uno nuevo.',
  agotado: 'Este enlace alcanzó el máximo de descargas. Escríbenos con tu número de pedido si necesitas otra.',
  no_pagado: 'Este pedido todavía no tiene un pago confirmado.',
  preparando: 'Tu juego aún se está preparando. Te avisaremos por correo cuando esté listo.',
};

async function info(accion) {
  const r = await fetch(api('download'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, accion }), referrerPolicy: 'no-referrer' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || r.status), { codigo: d.codigo });
  return d;
}

async function iniciar() {
  if (!tieneBackend() || !/^[A-Za-z0-9_-]{20,}$/.test(token)) { fallo(MSG.invalido); return; }
  try {
    const d = await info('info');
    $('[data-pedido]').textContent = d.order_id;
    $('[data-usos]').textContent = `${d.downloads} de ${d.max_downloads}`;
    $('[data-vence]').textContent = new Date(d.expires_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
    $('[data-cargando]').remove();
    $('[data-ok]').hidden = false;
    $('[data-descargar]').addEventListener('click', async (ev) => {
      const b = ev.currentTarget; b.disabled = true;
      try {
        const x = await info('descargar');
        $('[data-usos]').textContent = `${x.downloads} de ${x.max_downloads}`;
        location.assign(x.url); // enlace firmado de corta duración
      } catch (e) { fallo(MSG[e.codigo] || 'No se pudo generar la descarga. Inténtalo de nuevo.'); }
      finally { setTimeout(() => { b.disabled = false; }, 4000); }
    });
  } catch (e) { fallo(MSG[e.codigo] || 'No pudimos comprobar tu acceso. Inténtalo de nuevo en unos minutos.'); }
}
iniciar();
