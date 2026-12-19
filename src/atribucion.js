// Parámetros UTM y de clic (fbclid, gclid, ttclid) para saber qué campaña generó cada venta.
// No son datos personales: se guardan en el navegador 30 días y viajan con la compra a Stripe (metadata) y al pedido.
const CLAVE = 'fkr-attrib';
const CAMPOS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid', 'ttclid'];
const DIAS = 30;

export function capturarAtribucion() {
  const q = new URLSearchParams(location.search);
  const nuevo = {};
  for (const k of CAMPOS) { const v = q.get(k); if (v) nuevo[k] = v.slice(0, 200); }
  let prev = leerAtribucion();
  if (Object.keys(nuevo).length) {
    // último clic con campaña gana; se conserva la primera llegada
    prev = { ...nuevo, landing: location.pathname, primera: prev?.primera || new Date().toISOString(), ts: Date.now() };
    if (nuevo.fbclid) prev.fbc = `fb.1.${Date.now()}.${nuevo.fbclid}`;
    try { localStorage.setItem(CLAVE, JSON.stringify(prev)); } catch { /* sin almacenamiento */ }
  }
  return prev;
}

export function leerAtribucion() {
  try {
    const a = JSON.parse(localStorage.getItem(CLAVE) || 'null');
    if (a && Date.now() - a.ts > DIAS * 864e5) { localStorage.removeItem(CLAVE); return null; }
    return a;
  } catch { return null; }
}

/** Atribución + cookies de los píxeles (si existen), para enviarla al crear el pago. */
export function datosAtribucion() {
  const a = { ...(leerAtribucion() || {}) };
  delete a.ts;
  const cookie = (n) => document.cookie.split('; ').find((c) => c.startsWith(`${n}=`))?.split('=')[1];
  const fbp = cookie('_fbp'); if (fbp) a.fbp = fbp;
  const fbc = cookie('_fbc'); if (fbc) a.fbc = fbc;
  const ttp = cookie('_ttp'); if (ttp) a.ttp = ttp;
  return a;
}
