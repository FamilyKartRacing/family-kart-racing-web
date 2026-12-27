// Prueba de navegador de la landing compilada (dist/). Uso: npm run build && npm run test:landing
// Requiere Chrome/Chromium. Ruta: variable CHROME (por defecto /usr/bin/google-chrome).
import { chromium, devices } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const DIST = new URL('../dist/', import.meta.url).pathname;
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain' };
// Servidor en un subdirectorio (/tienda/) para comprobar que las rutas relativas funcionan como en GitHub Pages.
const srv = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith('/tienda/')) { res.writeHead(404).end(); return; }
  p = normalize(p.slice('/tienda/'.length) || './'); if (p === '.' || p === './') p = ''; if (p === '' || p.endsWith('/')) p += 'index.html';
  try {
    const f = await readFile(join(DIST, p)); const tipo = TIPOS[extname(p)] || 'application/octet-stream';
    // rangos de bytes, como GitHub Pages (los videos los usan para adelantar o regresar)
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) { const ini = +m[1] || 0, fin = m[2] ? +m[2] : f.length - 1; res.writeHead(206, { 'content-type': tipo, 'accept-ranges': 'bytes', 'content-range': `bytes ${ini}-${fin}/${f.length}`, 'content-length': fin - ini + 1 }).end(f.subarray(ini, fin + 1)); }
    else res.writeHead(200, { 'content-type': tipo, 'accept-ranges': 'bytes' }).end(f);
  }
  catch { res.writeHead(404).end('404'); }
});
await new Promise((r) => srv.listen(5399, '127.0.0.1', r));
const URL0 = 'http://127.0.0.1:5399/tienda/';
const salida = new URL('../tests/capturas/', import.meta.url).pathname; await mkdir(salida, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
let fallos = 0;
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fallos++; };

async function revisar(nombre, opciones, rutas) {
  console.log(`\n[${nombre}]`);
  const ctx = await browser.newContext(opciones);
  for (const ruta of rutas) {
    const page = await ctx.newPage();
    const errores = [], rotos = [];
    page.on('pageerror', (e) => errores.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errores.push(m.text()));
    page.on('response', (r) => r.status() >= 400 && rotos.push(r.status() + ' ' + r.url()));
    await page.goto(URL0 + ruta, { waitUntil: 'networkidle' });
    // con un pixel configurado aparece el aviso de cookies: se responde para que no tape la página
    const noCookies = page.locator('.consent button').last();
    if (await noCookies.isVisible().catch(() => false)) await noCookies.click();
    if (ruta === '') {
      ok(await page.locator('h1').first().innerText().then((t) => /TU FAMILIA[\s\S]*EN 3[\s\S]*VIDEOJUEGOS/i.test(t)), 'título del hero');
      await page.waitForTimeout(2500);
      ok(await page.evaluate(() => [...document.querySelectorAll('.titulo-hero span, .ot-in')].filter((e) => !e.closest('[hidden]')).every((e) => Number(getComputedStyle(e).opacity) > 0.9)), 'el encabezado se ve sin hacer scroll (animaciones de entrada terminadas)');
      ok(await page.locator('text=¡QUIERO LOS 3 JUEGOS!').first().isVisible(), 'botón principal visible');
      ok(await page.locator('[data-precio]').first().innerText().then((t) => t.trim().length > 0), 'precio pintado: ' + await page.locator('[data-precio]').first().innerText());
      const tarjetas = await page.locator('.t-pista').count();
      ok(tarjetas === 5, `5 circuitos (${tarjetas})`);
      ok(/iPhone \(app web desde Safari\)/.test(await page.content()), 'compatibilidad: Android y iPhone (app web)');
      // fuerza carga de imágenes diferidas y revisa que ninguna esté rota
      for (let y = 0; y < 22000; y += 600) { await page.mouse.wheel(0, 600); await page.waitForTimeout(60); }
      await page.waitForLoadState('networkidle');
      const rotas = await page.$$eval('img', (is) => is.filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src));
      ok(rotas.length === 0, 'imágenes cargadas' + (rotas.length ? ': ' + rotas.join(', ') : ''));
      if (opciones.isMobile) {
        ok(await page.locator('.barra-compra').isVisible(), 'CTA fijo inferior visible en móvil');
        const ancho = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        ok(ancho <= 1, 'sin desbordamiento horizontal (' + ancho + 'px)');
      }
      await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(400);
      await page.screenshot({ path: `${salida}${nombre}-inicio.png` });
      await page.screenshot({ path: `${salida}${nombre}-completa.jpg`, fullPage: true, quality: 60, type: 'jpeg' });
      // enlaces de compra: todos llevan al checkout
      const compras = await page.$$eval('a[data-buy]', (as) => as.map((a) => new URL(a.href).pathname));
      ok(compras.length >= 8 && compras.every((h) => h.endsWith('/tienda/compra/')), `${compras.length} botones de compra llevan a /compra/`);
      // anclas del menú apuntan a secciones que existen
      const anclas = await page.$$eval('a[href^="#"]', (as) => as.map((a) => a.getAttribute('href')).filter((h) => h.length > 1 && !document.querySelector(h)));
      ok(anclas.length === 0, 'anclas internas válidas' + (anclas.length ? ': ' + anclas.join(', ') : ''));
      // video vertical: arranca en silencio y se activa el sonido con el botón
      const v0 = await page.evaluate(() => { const v = document.querySelector('[data-anuncio]'); return { muted: v.muted, w: v.videoWidth, h: v.videoHeight }; });
      ok(v0.muted && v0.h > v0.w, `video vertical en silencio al cargar (${v0.w}×${v0.h})`);
      await page.locator('[data-sonido-grande]').click({ force: true });
      await page.waitForTimeout(1800);
      const v1 = await page.evaluate(() => { const v = document.querySelector('[data-anuncio]'); return { muted: v.muted, paused: v.paused, t: v.currentTime, audio: v.mozHasAudio ?? (v.webkitAudioDecodedByteCount > 0 || v.audioTracks?.length > 0) }; });
      ok(!v1.muted && !v1.paused && v1.t > 0.5, `«Toca para escuchar» reproduce con sonido (t=${v1.t.toFixed(1)}s)`);
      ok(v1.audio, 'el video trae pista de audio');
      ok(!(await page.locator('[data-sonido-grande]').isVisible()), 'el botón de sonido se oculta al activarlo');
      await page.locator('[data-v-play]').click(); await page.waitForTimeout(300);
      ok(await page.evaluate(() => document.querySelector('[data-anuncio]').paused), 'el botón de pausa detiene el video');
      // demostración de voz
      await page.locator('.burbuja[data-demo]').scrollIntoViewIfNeeded();
      await page.locator('.burbuja[data-demo]').click(); await page.waitForTimeout(400);
      ok(await page.locator('.burbuja.sonando').count() === 1, 'la demostración de voz se reproduce');
    } else {
      await page.screenshot({ path: `${salida}${nombre}-${ruta.replace(/\W+/g, '_') || 'x'}.png`, fullPage: true });
    }
    ok(errores.length === 0, `${ruta || '/'} sin errores de JS` + (errores.length ? ': ' + errores.join(' | ') : ''));
    ok(rotos.length === 0, `${ruta || '/'} sin recursos 404` + (rotos.length ? ': ' + rotos.join(' | ') : ''));
    await page.close();
  }
  await ctx.close();
}

const paginas = ['', 'compra/', 'pago-exitoso/?session_id=cs_test_x', 'pago-pendiente/', 'pago-cancelado/', 'descarga/?t=abc', 'legal/privacidad.html', 'legal/terminos.html', 'admin/'];
await revisar('movil', { ...devices['iPhone 13'], userAgent: devices['Pixel 7'].userAgent + ' [FBAN/FB4A;FBAV/450.0;]' }, paginas);
await revisar('escritorio', { viewport: { width: 1440, height: 900 } }, ['']);
await browser.close(); srv.close();
console.log(fallos ? `\n${fallos} comprobaciones fallaron` : '\nTodo bien'); process.exit(fallos ? 1 : 0);
