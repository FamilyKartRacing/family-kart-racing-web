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
  precioMXN: 399,
  moneda: 'MXN',

  // ---------------------------------------------------------- OFERTA
  // Muestra el precio anterior tachado y una cuenta regresiva hasta "termina".
  // Al llegar la fecha, la oferta desaparece sola (no se reinicia). Para una oferta nueva,
  // cambia "termina" a mano. Recuerda: lo que se cobra lo decide el Price de Stripe.
  oferta: {
    activa: true,
    precioAntesMXN: 899,
    termina: '2026-12-24T18:30:00Z', // jue 24 dic 2026, 11:30 a. m. hora de Sonora
    texto: 'Oferta de lanzamiento',
  },

  // ---------------------------------------------------------- PAGO
  // Pasarela activa: 'mercadopago' (Checkout Pro + n8n) o 'stripe' (backend Supabase).
  pasarela: 'mercadopago',
  mercadoPago: {
    // Public Key: es pública por diseño (APP_USR-… producción · TEST-… pruebas).
    // El Access Token y la clave secreta de webhooks NUNCA van aquí: viven en las credenciales de n8n.
    publicKey: 'APP_USR-62f4752a-3a82-4ecd-a442-8f768649a9df',
    // Webhook de n8n que crea la preferencia de Checkout Pro y responde { init_point }.
    crearPagoUrl: 'https://julioox.app.n8n.cloud/webhook/fkr-crear-pago',
    // Webhook de n8n que confirma un pago (GET ?payment_id=…) consultando a Mercado Pago.
    estadoPagoUrl: 'https://julioox.app.n8n.cloud/webhook/fkr-estado-pago',
    // Alternativa sin n8n: link de pago creado en el panel de Mercado Pago (https://mpago.la/…).
    linkPagoUrl: '',
  },

  // ---- Stripe (solo si pasarela = 'stripe')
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
    nombre: 'Pack Family (3 videojuegos)',
    version: '3.0',
    plataforma: 'Android 8 o superior',
    tamanoMB: 27,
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
  metaPixelId: '1818292262778478',
  ga4Id: '',        // G-XXXXXXX
  tiktokPixelId: '',
};
