// Lógica pura de la tienda (sin dependencias): se usa en las Edge Functions (Deno) y en las pruebas (Node).

export type Estado = 'pending_payment' | 'paid' | 'failed' | 'refunded';

export interface Esperado {
  priceId: string;          // Price de Stripe vigente
  unitAmount: number;       // centavos según el Price de Stripe
  currency: string;         // 'mxn'
  livemode: boolean;        // debe coincidir con la clave usada
  productId: string;        // id interno del producto (metadata)
}

export interface SesionStripe {
  id: string;
  mode?: string | null;
  status?: string | null;
  payment_status?: string | null;
  amount_total?: number | null;
  currency?: string | null;
  livemode?: boolean;
  payment_intent?: string | { id: string } | null;
  metadata?: Record<string, string> | null;
  customer_details?: { email?: string | null; name?: string | null } | null;
  collected_information?: { individual_name?: string | null } | null;
  customer_email?: string | null;
  line_items?: { data: Array<{ price?: { id: string } | null; quantity?: number | null; amount_total?: number | null }> } | null;
}

/** Comprueba que la sesión corresponda EXACTAMENTE al producto, importe y moneda esperados. */
export function validarSesion(s: SesionStripe, e: Esperado): { ok: true } | { ok: false; motivo: string } {
  if (!s || !s.id) return { ok: false, motivo: 'sesion_vacia' };
  if (s.mode !== 'payment') return { ok: false, motivo: `modo_${s.mode}` };
  if (!!s.livemode !== !!e.livemode) return { ok: false, motivo: 'livemode_distinto' };
  if ((s.currency || '').toLowerCase() !== e.currency.toLowerCase()) return { ok: false, motivo: `moneda_${s.currency}` };
  const items = s.line_items?.data || [];
  if (items.length !== 1) return { ok: false, motivo: `lineas_${items.length}` };
  const it = items[0];
  if (it.price?.id !== e.priceId) return { ok: false, motivo: 'price_distinto' };
  const qty = it.quantity ?? 1;
  if (qty !== 1) return { ok: false, motivo: `cantidad_${qty}` };
  if (s.amount_total !== e.unitAmount * qty) return { ok: false, motivo: `importe_${s.amount_total}_esperado_${e.unitAmount * qty}` };
  if (s.metadata?.product_id && s.metadata.product_id !== e.productId) return { ok: false, motivo: 'producto_distinto' };
  return { ok: true };
}

/** Estado del pedido a partir del evento y del estado REAL de la sesión consultado a Stripe. */
export function estadoPedido(tipoEvento: string, s: SesionStripe): Estado | null {
  if (tipoEvento === 'checkout.session.async_payment_failed') return 'failed';
  if (s.status !== 'complete') return null;
  if (s.payment_status === 'paid' || s.payment_status === 'no_payment_required') return s.payment_status === 'paid' ? 'paid' : null;
  if (s.payment_status === 'unpaid') return 'pending_payment';
  return null;
}

export const EVENTOS_CHECKOUT = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
]);

export function nombreCliente(s: SesionStripe): string | null {
  return (s.collected_information?.individual_name || s.customer_details?.name || '').trim() || null;
}
export function correoCliente(s: SesionStripe): string | null {
  return (s.customer_details?.email || s.customer_email || '').trim().toLowerCase() || null;
}
export function idPago(s: SesionStripe): string | null {
  const p = s.payment_intent;
  return typeof p === 'string' ? p : p?.id || null;
}

/** j***@gmail.com */
export function enmascararCorreo(c: string | null | undefined): string | null {
  if (!c || !c.includes('@')) return null;
  const [u, d] = c.split('@');
  return `${u.slice(0, 1)}${'*'.repeat(Math.max(2, Math.min(6, u.length - 1)))}@${d}`;
}

export const SESION_VALIDA = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;
export const TOKEN_VALIDO = /^[A-Za-z0-9_-]{20,128}$/;

// ---------------------------------------------------------------- atribución → metadata de Stripe
const CLAVES_ATRIB = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid', 'ttclid', 'fbp', 'fbc', 'ttp', 'landing', 'primera'];
/** Limpia la atribución que manda el navegador: solo claves conocidas, texto corto (límite de Stripe: 500). */
export function limpiarAtribucion(a: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!a || typeof a !== 'object') return out;
  for (const k of CLAVES_ATRIB) {
    const v = (a as Record<string, unknown>)[k];
    if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 200).replace(/[\u0000-\u001f]/g, '');
  }
  return out;
}

/** Metadata guardada en la sesión (prefijo a_ para la atribución). */
export function metadataSesion(productId: string, atrib: Record<string, string>, consentimiento: boolean, origen: string) {
  const m: Record<string, string> = { product_id: productId, consent_ads: consentimiento ? '1' : '0' };
  if (origen) m.origen = origen.slice(0, 40);
  for (const [k, v] of Object.entries(atrib)) m[`a_${k}`] = v;
  return m;
}
export function atribucionDeMetadata(m: Record<string, string> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(m || {})) if (k.startsWith('a_')) out[k.slice(2)] = v;
  if (m?.origen) out.origen = m.origen;
  return out;
}

// ---------------------------------------------------------------- firma de los avisos a n8n
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export async function firmar(secreto: string, ts: number, cuerpo: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(`${ts}.${cuerpo}`)));
}
export async function sha256(t: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(t.trim().toLowerCase())));
}

/** Aviso que recibe n8n. Sin datos de tarjeta; solo lo necesario para entregar. */
export function avisoN8n(evento: 'pago_confirmado' | 'pago_fallido' | 'reembolso' | 'reenvio' | 'alerta', o: {
  order_id: string; customer_name: string | null; customer_email: string | null; amount: number; currency: string;
  delivery_status: string; requires_manual: boolean; livemode: boolean; stripe_session_id: string; product_id: string;
}, extra: { siteUrl: string; supabaseUrl: string; telegramChatId?: string; personalizacionUrl?: string; diasEnlace?: number; maxDescargas?: number; motivo?: string }) {
  const sitio = extra.siteUrl.replace(/\/$/, '');
  return {
    evento,
    ts: Math.floor(Date.now() / 1000),
    pedido: {
      order_id: o.order_id,
      nombre: o.customer_name || 'jugador',
      email: o.customer_email,
      producto: 'Family Kart Racing',
      product_id: o.product_id,
      importe: (o.amount / 100).toFixed(2),
      moneda: o.currency.toUpperCase(),
      entrega: o.delivery_status,
      requiere_preparacion: o.requires_manual,
      prueba: !o.livemode,
      session: o.stripe_session_id,
    },
    config: {
      site_url: sitio,
      supabase_url: extra.supabaseUrl.replace(/\/$/, ''),
      instrucciones_url: `${sitio}/descarga/#instalacion`,
      reintento_url: `${sitio}/compra/`,
      personalizacion_url: extra.personalizacionUrl || '',
      telegram_chat_id: extra.telegramChatId || '',
      dias_enlace: extra.diasEnlace ?? 30,
      max_descargas: extra.maxDescargas ?? 5,
    },
    motivo: extra.motivo || '',
  };
}
