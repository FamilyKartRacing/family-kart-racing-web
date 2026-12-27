import './styles.css';
import { BASE, CFG, pintarPrecio, pintarSoporte, obtenerPrecio } from './config.js';
import { CIRCUITOS } from './circuitos.js';
import { iniciarConsent } from './consent.js';
import { capturarAtribucion } from './atribucion.js';
import { activarMedicion, pageView, viewContent } from './tracking.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reducido = matchMedia('(prefers-reduced-motion: reduce)').matches;

capturarAtribucion();
iniciarConsent((ok) => { if (ok) { activarMedicion(); } });
pageView();
pintarPrecio();
pintarSoporte();
document.body.classList.add('anima');

// Los enlaces de compra conservan los parámetros de campaña (por si el navegador bloquea localStorage)
const qs = location.search;
$$('a[data-buy]').forEach((a) => {
  if (qs) a.search = qs;
  a.addEventListener('click', () => sessionStorage.setItem('fkr-origen', a.dataset.buy));
});

// ------------------------------------------------------------ cabecera y barra fija
const cab = $('#cabecera');
const barra = $('[data-barra]');
barra.hidden = false;
const hero = $('.hero');
const precioSec = $('#precio');
let precioVisible = false;
const alScroll = () => {
  const y = scrollY;
  cab.classList.toggle('solida', y > 40);
  const pasadoHero = y > hero.offsetHeight * 0.75;
  barra.classList.toggle('ver', pasadoHero && !precioVisible);
  document.documentElement.style.setProperty('--barra-h', barra.classList.contains('ver') ? `${barra.offsetHeight}px` : '0px');
};
addEventListener('scroll', alScroll, { passive: true });
alScroll();
new IntersectionObserver(([e]) => { precioVisible = e.isIntersecting; alScroll(); if (e.isIntersecting) obtenerPrecio().then((p) => viewContent(p ? p.centavos / 100 : undefined, 'precio')); }, { threshold: 0.25 }).observe(precioSec);

// ------------------------------------------------------------ aparición al hacer scroll
const revelar = $$('.sec-cab, .im-card, .crea-pasos li, .crea-3d, .voces-in, .momentos, .juntos-in, .veh-grid li, .garaje-v3, .selector, .poderes li, .universo-in, .lista-pasos li, .regalo-in, .priv-grid li, .tarjeta-producto, .lista-faq details');
revelar.forEach((el, i) => { el.classList.add('revela'); el.style.transitionDelay = `${(i % 4) * 70}ms`; });
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('visto'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
revelar.forEach((el) => io.observe(el));

// ------------------------------------------------------------ video vertical del anuncio (portada)
const rep = $('[data-reproductor]');
const anuncio = $('[data-anuncio]');
const btnPlay = $('[data-v-play]');
const btnSonido = $('[data-v-sonido]');
const btnGrande = $('[data-sonido-grande]');
const progreso = $('[data-v-progreso]');
let vioVideo = false;
const pintarControles = () => {
  btnPlay.textContent = anuncio.paused ? '▶' : '❚❚';
  btnPlay.setAttribute('aria-label', anuncio.paused ? 'Reproducir' : 'Pausar');
  btnSonido.textContent = anuncio.muted ? '🔇' : '🔊';
  btnSonido.setAttribute('aria-label', anuncio.muted ? 'Activar sonido' : 'Silenciar');
  rep.classList.toggle('con-sonido', !anuncio.muted);
};
const marcarVisto = () => { if (!vioVideo) { vioVideo = true; obtenerPrecio().then((p) => viewContent(p ? p.centavos / 100 : undefined, 'video')); } };
btnGrande.addEventListener('click', () => {
  anuncio.muted = false; anuncio.currentTime = 0;
  anuncio.play().catch(() => {});
  pintarControles(); marcarVisto();
});
btnSonido.addEventListener('click', () => {
  anuncio.muted = !anuncio.muted;
  if (!anuncio.muted && anuncio.paused) anuncio.play().catch(() => {});
  pintarControles(); if (!anuncio.muted) marcarVisto();
});
btnPlay.addEventListener('click', () => { anuncio.paused ? anuncio.play().catch(() => {}) : anuncio.pause(); });
anuncio.addEventListener('click', () => { anuncio.paused ? anuncio.play().catch(() => {}) : anuncio.pause(); });
['play', 'pause', 'volumechange'].forEach((ev) => anuncio.addEventListener(ev, pintarControles));
anuncio.addEventListener('timeupdate', () => { if (anuncio.duration) progreso.style.transform = `scaleX(${anuncio.currentTime / anuncio.duration})`; });
if (reducido) { anuncio.removeAttribute('autoplay'); anuncio.pause(); }
// pausa el video y las animaciones del encabezado cuando salen de pantalla
let pausadoPorScroll = false;
// las animaciones dependen del encabezado completo (en celular el video queda debajo del primer pantallazo)
new IntersectionObserver(([e]) => { hero.classList.toggle('pausado', !e.isIntersecting); }, { threshold: 0 }).observe(hero);
new IntersectionObserver(([e]) => {
  if (!e.isIntersecting && !anuncio.paused) { anuncio.pause(); pausadoPorScroll = true; }
  else if (e.isIntersecting && pausadoPorScroll) { pausadoPorScroll = false; anuncio.play().catch(() => {}); }
}, { threshold: 0.15 }).observe(rep);
pintarControles();

// video de dos celulares: se carga y reproduce solo cuando está en pantalla
const duo = $('[data-duo]');
if (duo && !reducido) {
  new IntersectionObserver(([e]) => { if (e.isIntersecting) duo.play().catch(() => {}); else duo.pause(); }, { threshold: 0.3 }).observe(duo);
}

// ------------------------------------------------------------ demostraciones de voz
let audioDemo = null; let botonDemo = null;
$$('[data-demo]').forEach((b) => b.addEventListener('click', () => {
  if (audioDemo && botonDemo === b && !audioDemo.paused) { audioDemo.pause(); return; }
  if (audioDemo) audioDemo.pause();
  if (!anuncio.muted) { anuncio.muted = true; pintarControles(); }
  audioDemo = new Audio(b.dataset.demo); botonDemo = b;
  $$('[data-demo]').forEach((o) => o.classList.remove('sonando'));
  b.classList.add('sonando');
  audioDemo.addEventListener('ended', () => b.classList.remove('sonando'));
  audioDemo.addEventListener('pause', () => b.classList.remove('sonando'));
  audioDemo.play().catch(() => b.classList.remove('sonando'));
}));

// momentos de voz: se iluminan uno por uno mientras están en pantalla
const momentos = $$('[data-momentos] li');
if (momentos.length && !reducido) {
  let k = 0, t = null;
  new IntersectionObserver(([e]) => {
    clearInterval(t);
    if (e.isIntersecting) t = setInterval(() => { momentos.forEach((m, i) => m.classList.toggle('activo', i === k)); k = (k + 1) % momentos.length; }, 900);
  }, { threshold: 0.3 }).observe($('[data-momentos]'));
}

// ------------------------------------------------------------ selector de circuitos
const cont = $('.tarjetas-pista');
const vista = $('.selector-vista');
cont.innerHTML = CIRCUITOS.map((c, i) => `
  <button class="t-pista" type="button" role="option" data-i="${i}" style="--c:${c.color}" aria-selected="${i === 0}">
    <img src="${BASE}media/pista-${c.id}-mini.webp" alt="" width="640" height="360" loading="lazy">
    <i>${i + 1}</i><span>${c.nombre}</span>
  </button>`).join('');
let actual = 0;
function elegir(i, foco = false) {
  actual = i;
  const c = CIRCUITOS[i];
  $$('.t-pista', cont).forEach((b, k) => b.setAttribute('aria-selected', String(k === i)));
  vista.classList.add('cambia');
  const img = $('[data-vista-img]');
  const nueva = new Image();
  nueva.src = `${BASE}media/pista-${c.id}.webp`;
  const poner = () => {
    img.src = nueva.src; img.alt = `Captura real del circuito ${c.nombre}`;
    $('[data-vista-tag]').textContent = `Circuito ${i + 1} de 5`;
    $('[data-vista-nom]').textContent = c.nombre;
    $('[data-vista-desc]').textContent = c.desc;
    $('[data-vista-datos]').innerHTML = c.datos.map((d) => `<li>${d}</li>`).join('');
    requestAnimationFrame(() => vista.classList.remove('cambia'));
  };
  nueva.decode ? nueva.decode().then(poner, poner) : (nueva.onload = poner);
  if (foco) $$('.t-pista', cont)[i].focus();
}
cont.addEventListener('click', (e) => { const b = e.target.closest('.t-pista'); if (b) { elegir(+b.dataset.i); parar(); } });
cont.addEventListener('keydown', (e) => {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (d) { e.preventDefault(); elegir((actual + d + CIRCUITOS.length) % CIRCUITOS.length, true); parar(); }
});
// previsualización: al pasar el ratón (escritorio) cambia la vista
cont.addEventListener('pointerover', (e) => { const b = e.target.closest('.t-pista'); if (b && e.pointerType === 'mouse' && +b.dataset.i !== actual) { elegir(+b.dataset.i); parar(); } });
elegir(0);
// recorrido automático mientras el selector está en pantalla, hasta que el visitante toque una tarjeta
let auto = null;
const parar = () => { clearInterval(auto); auto = 'parado'; };
if (!reducido) {
  new IntersectionObserver(([e]) => {
    if (auto === 'parado') return;
    clearInterval(auto); auto = null;
    if (e.isIntersecting) auto = setInterval(() => elegir((actual + 1) % CIRCUITOS.length), 4200);
  }, { threshold: 0.4 }).observe(vista);
}

// ------------------------------------------------------------ FAQ: solo una abierta a la vez
$$('.lista-faq details').forEach((d) => d.addEventListener('toggle', () => {
  if (d.open) $$('.lista-faq details').forEach((o) => { if (o !== d) o.open = false; });
}));

// versión del producto
$$('[data-version]').forEach((el) => { el.textContent = CFG.producto.version; });

// ------------------------------------------------------------ visor 3D del héroe (modelos reales del juego)
const escenario = $('[data-kart3d]');
if (escenario) {
  const pilotos = [{ id: 'papa' }, { id: 'abuela' }, { id: 'vale' }, { id: 'nico' }];
  const botones = $$('[data-k3d]');
  const iniciar = () => import('./kart3d.js').then(({ montarKart3D }) => {
    const visor = montarKart3D(escenario, {
      base: BASE, pilotos,
      alCargar: (i) => botones.forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.k3d === i))),
    });
    if (visor) botones.forEach((b) => b.addEventListener('click', () => visor.elegir(+b.dataset.k3d)));
  }).catch(() => {});
  // espera a que la página esté pintada para no retrasar la primera impresión
  if ('requestIdleCallback' in window) requestIdleCallback(iniciar, { timeout: 1500 }); else setTimeout(iniciar, 600);
}

// ------------------------------------------------------------ inclinación 3D de tarjetas al pasar el dedo o el ratón
if (matchMedia('(hover: hover) and (pointer: fine)').matches && !reducido) {
  $$('.im-card, .t-pista, .tarjeta-producto, .veh-grid li, .poderes li, .lista-pasos li, .priv-grid li').forEach((el) => {
    el.classList.add('inclina');
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      el.style.setProperty('--rx', `${(-y * 8).toFixed(2)}deg`); el.style.setProperty('--ry', `${(x * 10).toFixed(2)}deg`);
      el.style.setProperty('--mx', `${((x + 0.5) * 100).toFixed(1)}%`); el.style.setProperty('--my', `${((y + 0.5) * 100).toFixed(1)}%`);
    });
    el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); });
  });
}

// compra por WhatsApp: se mide como "Contact" (solo si el visitante aceptó cookies)
$$('a[data-wa-compra]').forEach((a) => a.addEventListener('click', () => { window.fbq?.('track', 'Contact', { content_name: 'Pack Family (3 videojuegos)', origen: a.dataset.waCompra }); }));
