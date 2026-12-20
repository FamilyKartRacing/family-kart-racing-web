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
const revelar = $$('.sec-cab, .rasgo, .paso-t, .grid-ben li, .lista-pasos li, .tarjeta-producto, .lista-faq details, .editor-demo figure, .selector, .retratos li');
revelar.forEach((el, i) => { el.classList.add('revela'); el.style.transitionDelay = `${(i % 4) * 70}ms`; });
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('visto'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
revelar.forEach((el) => io.observe(el));

// pausa animaciones y videos fuera de pantalla (batería y fluidez en celulares)
const loop = $('.hero-loop');
new IntersectionObserver(([e]) => {
  hero.classList.toggle('pausado', !e.isIntersecting);
  if (!loop) return;
  if (e.isIntersecting && !reducido) loop.play().catch(() => {}); else loop.pause();
}).observe(hero);
if (reducido && loop) { loop.removeAttribute('autoplay'); loop.pause(); }

// ------------------------------------------------------------ video promocional (carga solo al pulsar)
const modal = $('[data-modal-video]');
const video = modal.querySelector('video');
$('[data-video]').addEventListener('click', () => {
  modal.showModal();
  video.play().catch(() => {});
  obtenerPrecio().then((p) => viewContent(p ? p.centavos / 100 : undefined, 'video'));
});
const cerrar = () => { video.pause(); modal.close(); };
modal.querySelector('[data-cerrar]').addEventListener('click', cerrar);
modal.addEventListener('click', (e) => { if (e.target === modal) cerrar(); });
modal.addEventListener('close', () => video.pause());
video.addEventListener('loadedmetadata', () => {
  const s = Math.round(video.duration);
  $('[data-dur]').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
});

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
  $$('.rasgo, .t-pista, .tarjeta-producto, .grid-ben li, .lista-pasos li, .paso-t').forEach((el) => {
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
