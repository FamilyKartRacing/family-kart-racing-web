// Cliente "supabase-js" mínimo sobre PGlite (Postgres real en memoria) para probar SQL + Edge Functions sin red.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

export async function crearBase() {
  const pg = new PGlite({ extensions: { pgcrypto } });
  // lo que Supabase ya trae: roles y auth.uid()
  await pg.exec(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
    end $$;
    create schema if not exists auth;
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  await pg.exec(readFileSync(new URL('../supabase/migrations/20261218000000_tienda.sql', import.meta.url), 'utf8'));
  return pg;
}

const quote = (k) => `"${k.replace(/"/g, '')}"`;

class Consulta {
  constructor(pg, tabla) { this.pg = pg; this.tabla = tabla; this.filtros = []; this.op = 'select'; this.cols = '*'; this.uno = false; this.devolver = false; }
  select(cols = '*') { if (this.op === 'select') this.cols = cols; else this.devolver = true; return this; }
  insert(v) { this.op = 'insert'; this.valores = v; return this; }
  update(v) { this.op = 'update'; this.valores = v; return this; }
  upsert(v) { this.op = 'upsert'; this.valores = v; return this; }
  eq(k, v) { this.filtros.push([k, v]); return this; }
  maybeSingle() { this.uno = true; return this; }
  single() { this.uno = true; return this; }
  then(ok, mal) { return this.ejecutar().then(ok, mal); }
  async ejecutar() {
    const params = [];
    const p = (v) => { params.push(v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v); return `$${params.length}`; };
    const where = this.filtros.length ? ` where ${this.filtros.map(([k, v]) => `${quote(k)} = ${p(v)}`).join(' and ')}` : '';
    let sql;
    if (this.op === 'select') sql = `select ${this.cols.split(',').map((c) => c.trim() === '*' ? '*' : quote(c.trim())).join(', ')} from public.${quote(this.tabla)}${where}`;
    else if (this.op === 'insert') { const ks = Object.keys(this.valores); sql = `insert into public.${quote(this.tabla)} (${ks.map(quote).join(',')}) values (${ks.map((k) => p(this.valores[k])).join(',')}) returning *`; }
    else if (this.op === 'upsert') { const ks = Object.keys(this.valores); sql = `insert into public.${quote(this.tabla)} (${ks.map(quote).join(',')}) values (${ks.map((k) => p(this.valores[k])).join(',')}) on conflict (${quote(ks[0])}) do update set ${ks.slice(1).map((k) => `${quote(k)} = excluded.${quote(k)}`).join(', ')} returning *`; }
    else { const ks = Object.keys(this.valores); sql = `update public.${quote(this.tabla)} set ${ks.map((k) => `${quote(k)} = ${p(this.valores[k])}`).join(', ')}${where} returning *`; }
    try {
      const r = await this.pg.query(sql, params);
      const filas = r.rows;
      return { data: this.uno ? (filas[0] ?? null) : filas, error: null };
    } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
  }
}

export function clienteFalso(pg, { archivos = new Set(['family-kart-racing.apk']), usuarios = {} } = {}) {
  return {
    from: (t) => new Consulta(pg, t),
    async rpc(fn, args) {
      const ks = Object.keys(args);
      const params = ks.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
      try {
        const r = await pg.query(`select * from public.${quote(fn)}(${ks.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, params);
        return { data: r.rows, error: null };
      } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
    },
    storage: {
      from: (bucket) => ({
        async createSignedUrl(path, segundos, o) {
          if (!archivos.has(path)) return { data: null, error: { message: 'Object not found' } };
          return { data: { signedUrl: `https://storage.test/${bucket}/${path}?token=firmado&expira=${segundos}&download=${o?.download}` }, error: null };
        },
        async createSignedUploadUrl(path) { return { data: { signedUrl: `https://storage.test/upload/${path}`, token: 't', path }, error: null }; },
      }),
    },
    auth: { async getUser(jwt) { const u = usuarios[jwt]; return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: 'jwt' } }; } },
  };
}
