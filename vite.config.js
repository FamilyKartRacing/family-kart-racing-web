import { defineConfig } from 'vite';
import { resolve, relative, dirname } from 'node:path';
import cfg from './site.config.js';

const raiz = import.meta.dirname;
const paginas = {
  main: 'index.html',
  compra: 'compra/index.html',
  exito: 'pago-exitoso/index.html',
  pendiente: 'pago-pendiente/index.html',
  cancelado: 'pago-cancelado/index.html',
  descarga: 'descarga/index.html',
  privacidad: 'legal/privacidad.html',
  terminos: 'legal/terminos.html',
  admin: 'admin/index.html',
};

/** %BASE% = ruta relativa a la raíz desde cada página; así el sitio funciona en un dominio o en una subcarpeta. */
function rutasRelativas() {
  return {
    name: 'fkr-rutas',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const archivo = ctx.filename;
        const prof = relative(raiz, dirname(archivo)).split(/[\\/]/).filter(Boolean).length;
        const base = prof ? '../'.repeat(prof) : './';
        const site = (cfg.siteUrl || '').replace(/\/?$/, '/');
        return html
          .replaceAll('%BASE%', base)
          .replaceAll('%SITE_URL%', cfg.siteUrl || '')
          .replaceAll('%OG_IMAGE%', cfg.siteUrl ? `${site}og-image.jpg` : `${base}og-image.jpg`)
          .replace('<html lang="es-MX">', `<html lang="es-MX" data-base="${base}">`);
      },
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [rutasRelativas()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    rollupOptions: { input: Object.fromEntries(Object.entries(paginas).map(([k, v]) => [k, resolve(raiz, v)])) },
  },
});
