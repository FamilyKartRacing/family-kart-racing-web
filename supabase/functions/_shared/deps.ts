// Clientes reales para las Edge Functions (Deno). Las claves salen SOLO de variables de entorno (secrets de Supabase).
import Stripe from 'npm:stripe@23.4.0';
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import type { Deps } from './tienda.ts';

export function depsReales(): Deps {
  const env = (k: string) => Deno.env.get(k);
  const clave = env('STRIPE_SECRET_KEY');
  if (!clave) throw new Error('Falta STRIPE_SECRET_KEY');
  if (clave.startsWith('sk_live_') && env('ALLOW_LIVE_PAYMENTS') !== 'true') {
    throw new Error('Clave LIVE detectada pero ALLOW_LIVE_PAYMENTS no es "true": no se activan cobros reales.');
  }
  const stripe = new Stripe(clave, { httpClient: Stripe.createFetchHttpClient(), appInfo: { name: 'family-kart-racing-tienda', version: '1.0.0' } });
  const db = createClient(env('SUPABASE_URL')!, env('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  return { stripe, db: db as unknown as Deps['db'], env, fetch: globalThis.fetch.bind(globalThis), cryptoProvider: Stripe.createSubtleCryptoProvider() };
}

/** Crea los clientes en la primera petición (un error de configuración responde 500 en vez de tumbar la función). */
export function servir(crear: (d: Deps) => (req: Request) => Promise<Response>) {
  let h: ((req: Request) => Promise<Response>) | null = null;
  Deno.serve(async (req) => {
    try { h ||= crear(depsReales()); return await h(req); }
    catch (e) { console.error('[fkr]', (e as Error).message); return new Response(JSON.stringify({ error: 'Configuración incompleta' }), { status: 500, headers: { 'content-type': 'application/json' } }); }
  });
}
