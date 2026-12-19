import cfg from '../site.config.js';

/** Raíz relativa del sitio (funciona en dominio propio o en subcarpeta, p. ej. GitHub Pages). */
export const BASE = document.documentElement.dataset.base || './';
export const CFG = cfg;
export const tieneBackend = () => !!cfg.apiBase;
export const api = (ruta) => `${cfg.apiBase.replace(/\/$/, '')}/${ruta}`;

const fmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const formatoPrecio = (centavos) => `${fmt.format(centavos / 100)}`;

let _precio;
/**
 * Precio a mostrar. Fuente de verdad: el Price de Stripe (vía backend `product`).
 * Si no hay backend, usa `precioMXN` de site.config.js. Devuelve null si no hay precio definido.
 */
export function obtenerPrecio() {
  if (_precio) return _precio;
  const local = cfg.precioMXN ? { centavos: Math.round(cfg.precioMXN * 100), moneda: 'mxn', livemode: null, fuente: 'config' } : null;
  if (!tieneBackend()) return (_precio = Promise.resolve(local));
  _precio = fetch(api('product'), { headers: { accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
    .then((d) => (d && d.unit_amount ? { centavos: d.unit_amount, moneda: d.currency, livemode: d.livemode, fuente: 'stripe' } : local))
    .catch(() => local);
  return _precio;
}

/** Pinta el precio en todos los [data-precio] y [data-precio-grande]. */
export async function pintarPrecio() {
  const p = await obtenerPrecio();
  const o = ofertaVigente(p);
  const antes = o ? `<s class="antes">${formatoPrecio(o.antes)}</s> ` : '';
  const texto = p ? `${formatoPrecio(p.centavos)} MXN` : 'Precio por anunciar';
  document.querySelectorAll('[data-precio]').forEach((el) => { el.innerHTML = antes + texto; });
  document.querySelectorAll('[data-precio-grande]').forEach((el) => {
    el.innerHTML = p ? antes + formatoPrecio(p.centavos) : 'Precio por anunciar';
    el.classList.toggle('sin-precio', !p);
  });
  iniciarOferta(p);
  if (p && p.livemode === false) marcarModoPrueba();
  return p;
}

export function marcarModoPrueba() {
  if (document.querySelector('.modo-prueba')) return;
  const b = document.createElement('div');
  b.className = 'modo-prueba';
  b.textContent = 'Modo de pruebas · no se cobra dinero real';
  document.body.append(b);
}

export function pintarSoporte() {
  const partes = [];
  if (cfg.correoSoporte) partes.push(`<a href="mailto:${encodeURI(cfg.correoSoporte)}">${cfg.correoSoporte.replace(/</g, '')}</a>`);
  if (cfg.whatsappSoporte) partes.push(`<a href="https://wa.me/${cfg.whatsappSoporte.replace(/\D/g, '')}" rel="noopener">WhatsApp</a>`);
  botonWhatsapp();
  if (!partes.length) return;
  document.querySelectorAll('[data-soporte]').forEach((el) => { el.innerHTML = `a ${partes.join(' o por ')}`; });
}

// Botón flotante de atención al cliente por WhatsApp (se configura en site.config.js).
export function botonWhatsapp() {
  const n = (cfg.whatsappSoporte || '').replace(/\D/g, '');
  if (!n || document.querySelector('.btn-whatsapp')) return;
  const a = document.createElement('a');
  a.className = 'btn-whatsapp';
  a.href = `https://wa.me/${n}?text=${encodeURIComponent('Hola, tengo una pregunta sobre Family Kart Racing.')}`;
  a.target = '_blank'; a.rel = 'noopener';
  a.setAttribute('aria-label', 'Atención al cliente por WhatsApp');
  a.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3zm0 23.6c-2 0-4-.6-5.7-1.6l-.4-.2-3.9 1 1-3.8-.3-.4A10.6 10.6 0 1 1 16 26.6zm5.8-7.9c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7 0a8.7 8.7 0 0 1-4.3-3.7c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6a1.2 1.2 0 0 0-.9.4 3.6 3.6 0 0 0-1.1 2.7 6.3 6.3 0 0 0 1.3 3.3 14.4 14.4 0 0 0 5.5 4.9c2 .9 2.9 1 3.9.8a3.3 3.3 0 0 0 2.2-1.5 2.7 2.7 0 0 0 .2-1.5c-.1-.2-.3-.3-.6-.4z"/></svg><span>Atención al cliente</span>';
  document.body.appendChild(a);
}

// ---------------------------------------------------------- oferta con fecha de término real
function ofertaVigente(p) {
  const o = cfg.oferta;
  if (!p || !o || !o.activa || !o.precioAntesMXN || !o.termina) return null;
  const fin = Date.parse(o.termina), antes = Math.round(o.precioAntesMXN * 100);
  if (!(fin > Date.now()) || antes <= p.centavos) return null;
  return { fin, antes, texto: o.texto || 'Oferta' };
}
let _reloj;
function iniciarOferta(p) {
  const o = ofertaVigente(p);
  const els = document.querySelectorAll('[data-oferta]');
  const top = document.querySelector('[data-oferta-top]');
  els.forEach((el) => { el.hidden = !o; });
  if (top) top.hidden = !o;
  clearInterval(_reloj);
  if (!o) return;
  if (top) bannerOferta(top, o, p);
  const ahorro = formatoPrecio(o.antes - p.centavos);
  const dos = (n) => String(n).padStart(2, '0');
  const tic = () => {
    const ms = o.fin - Date.now();
    if (ms <= 0) { clearInterval(_reloj); pintarPrecio(); return; }
    const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
    const t = `${d ? d + 'd ' : ''}${dos(h)}:${dos(m)}:${dos(s % 60)}`;
    els.forEach((el) => { el.innerHTML = `<b>${o.texto.replace(/[<&]/g, '')}</b> · ahorras ${ahorro} · termina en <time>${t}</time>`; });
    if (top) {
      const v = { d, h: dos(h), m: dos(m), s: dos(s % 60) };
      top.querySelectorAll('[data-t]').forEach((b) => { const n = String(v[b.dataset.t]); if (b.textContent !== n) { b.textContent = n; b.classList.remove('cambia'); void b.offsetWidth; b.classList.add('cambia'); } });
    }
  };
  tic(); _reloj = setInterval(tic, 1000);
}

let _rotador;
function bannerOferta(top, o, p) {
  const $ = (q) => top.querySelector(q);
  $('[data-ot-titulo]').textContent = o.texto;
  $('[data-ot-antes]').textContent = formatoPrecio(o.antes);
  $('[data-ot-ahora]').textContent = `${formatoPrecio(p.centavos)} MXN`;
  $('[data-ot-ahorro]').textContent = `Ahorras ${formatoPrecio(o.antes - p.centavos)}`;
  const frases = [
    '¡Convierte a tu familia en pilotos de carreras!',
    `Hoy cuesta ${formatoPrecio(p.centavos)} en lugar de ${formatoPrecio(o.antes)}`,
    'Pago único · sin mensualidades · para siempre',
    'Papá, mamá, abuelos y primos… ¡todos a la pista!',
    '¡Se acaba pronto! Aprovecha el precio de lanzamiento',
  ];
  const el = $('[data-rotar]');
  let i = 0;
  clearInterval(_rotador);
  const reducido = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cambiar = () => {
    el.classList.remove('entra'); void el.offsetWidth;
    el.textContent = frases[i++ % frases.length]; el.classList.add('entra');
  };
  cambiar();
  if (!reducido) _rotador = setInterval(cambiar, 3200);
}
