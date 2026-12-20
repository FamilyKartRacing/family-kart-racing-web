// Consentimiento de cookies. Sin IDs de medición configurados no se muestra nada ni se carga nada.
import { CFG } from './config.js';

const CLAVE = 'fkr-consent';
const hayMedicion = () => !!(CFG.metaPixelId || CFG.ga4Id || CFG.tiktokPixelId);

export function leerConsent() {
  try { return JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch { return null; }
}
function guardar(v) {
  const c = { medicion: !!v, ts: Date.now(), v: 1 };
  try { localStorage.setItem(CLAVE, JSON.stringify(c)); } catch { /* almacenamiento bloqueado */ }
  return c;
}
export const aceptoMedicion = () => !!leerConsent()?.medicion;

/** Muestra el aviso si hace falta. `alCambiar(aceptado)` se llama al decidir. */
export function iniciarConsent(alCambiar) {
  document.querySelectorAll('[data-consent-open]').forEach((b) => {
    b.hidden = !hayMedicion();
    b.addEventListener('click', () => mostrar(alCambiar));
  });
  if (!hayMedicion()) return;
  const c = leerConsent();
  if (c) { alCambiar(c.medicion); return; }
  mostrar(alCambiar);
}

function mostrar(alCambiar) {
  document.querySelector('.consent')?.remove();
  const el = document.createElement('section');
  el.className = 'consent';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Preferencias de cookies');
  el.innerHTML = `
    <h2>¿Nos ayudas a mejorar?</h2>
    <p>Usamos cookies de medición (Meta, Google y TikTok) para saber qué anuncios funcionan. Solo se activan si aceptas.
    Las cookies necesarias para pagar con Mercado Pago funcionan siempre. <a href="${document.documentElement.dataset.base || './'}legal/privacidad.html">Aviso de privacidad</a>.</p>
    <div class="acciones">
      <button class="btn" type="button" data-si><span>Aceptar</span></button>
      <button class="btn btn-sec" type="button" data-no><span>Solo necesarias</span></button>
    </div>`;
  document.body.append(el);
  const fin = (v) => { guardar(v); el.remove(); alCambiar(v); if (!v) borrarCookiesMedicion(); };
  el.querySelector('[data-si]').addEventListener('click', () => fin(true));
  el.querySelector('[data-no]').addEventListener('click', () => fin(false));
}

function borrarCookiesMedicion() {
  const dominio = location.hostname.replace(/^www\./, '');
  for (const c of document.cookie.split(';')) {
    const n = c.split('=')[0].trim();
    if (/^(_fbp|_fbc|_ga|_ga_.*|_gid|_ttp|_tt_.*)$/.test(n)) {
      for (const d of ['', `; domain=${dominio}`, `; domain=.${dominio}`]) document.cookie = `${n}=; Max-Age=0; path=/${d}`;
    }
  }
}
