// ============================================================
//  FAMILY KART RACING · CONFIGURACIÓN PÚBLICA DE LA TIENDA
//  Todo lo que aparece aquí es PÚBLICO (viaja al navegador).
//  Nunca pongas aquí claves secretas: esas van en las variables de
//  entorno del backend (ver .env.example).
// ============================================================
export default {
  // Dirección pública final, terminada en "/". Ej.: 'https://familykartracing.mx/'
  siteUrl: 'https://familykartracing.github.io/family-kart-racing-web/',

  // ---------------------------------------------------------- PRECIO
  // El cobro real SIEMPRE lo decide el Price de Stripe (STRIPE_PRICE_ID en el backend).
  // Este número solo se muestra mientras la página consulta el precio real a Stripe,
  // o si trabajas sin backend (Payment Link). null = "Precio por anunciar".
  // Escribe el precio definitivo cuando lo apruebes, p. ej. 399 (pesos, sin centavos).
  precioMXN: null,
  moneda: 'MXN',

  // ---------------------------------------------------------- PAGO
  // Backend (Supabase Edge Functions). Ej.: 'https://abcd1234.supabase.co/functions/v1'
  // Vacío = sin backend: el botón de compra usa paymentLinkUrl (sitio 100 % estático).
  apiBase: '',
  // Clave PUBLICABLE de Stripe (pk_test_… en pruebas, pk_live_… en producción).
  stripePublishableKey: '',
  // 'embedded' = Stripe Embedded Checkout dentro de /compra/ · 'hosted' = página de Stripe.
  checkoutMode: 'embedded',
  // Alternativa sin backend: Payment Link de Stripe (https://buy.stripe.com/…)
  paymentLinkUrl: '',

  // ---------------------------------------------------------- PRODUCTO
  producto: {
    id: 'fkr-android-v2',
    nombre: 'Family Kart Racing',
    version: '2.1',
    plataforma: 'Android 8 o superior',
    tamanoMB: 26,
  },

  // ---------------------------------------------------------- SOPORTE
  // Correo y/o WhatsApp que verá el cliente para dudas de instalación.
  correoSoporte: '',
  whatsappSoporte: '526624133358', // formato internacional sin "+", p. ej. 5266XXXXXXXX

  // ---------------------------------------------------------- PANEL /admin/
  // URL del proyecto Supabase y su clave PÚBLICA "anon" (son públicas por diseño;
  // los datos quedan protegidos por RLS y por la tabla fkr_admins).
  supabaseUrl: '',      // https://abcd1234.supabase.co
  supabaseAnonKey: '',

  // ---------------------------------------------------------- MEDICIÓN
  // Vacíos = desactivados. Con un ID, el código solo se carga si el visitante acepta cookies.
  metaPixelId: '',
  ga4Id: '',        // G-XXXXXXX
  tiktokPixelId: '',
};
