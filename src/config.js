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
  const texto = p ? `${formatoPrecio(p.centavos)} MXN` : 'Precio por anunciar';
  document.querySelectorAll('[data-precio]').forEach((el) => { el.textContent = texto; });
  document.querySelectorAll('[data-precio-grande]').forEach((el) => {
    el.textContent = p ? formatoPrecio(p.centavos) : 'Precio por anunciar';
    el.classList.toggle('sin-precio', !p);
  });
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
  if (!partes.length) return;
  document.querySelectorAll('[data-soporte]').forEach((el) => { el.innerHTML = `a ${partes.join(' o por ')}`; });
}
