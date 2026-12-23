// Faux GitHub en mémoire, pour les tests et l'essai sur le PC. Aucune donnée réelle.
import { createHash } from 'node:crypto';
const h = b => createHash('sha1').update(b).digest('hex');
export function hub(files = {}, o = {}) {
  const g = { f: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64')])), puts: 0, reads: 0, o };
  g.old = {};
  g.json = p => JSON.parse(Buffer.from(g.f[p], 'base64').toString('utf8'));
  const res = (status, body) => ({ status, ok: status < 300, headers: { get: () => null }, json: async () => body });
  g.http = async (url, q = {}) => {
    const p = new URL(url).pathname.replace(/^\/repos\/[^/]+\/[^/]+/, '');
    if (g.o.off) throw new TypeError('réseau');
    if (g.o.status) return res(g.o.status, {});
    if (p.startsWith('/git/trees/')) return res(200, { tree: Object.entries(g.f).map(([path, b]) => { g.old[h(b)] = b; return { path, type: 'blob', sha: h(b) }; }) });
    if (p.startsWith('/git/blobs/')) { g.reads++; const b = g.old[p.slice(11)]; return b ? res(200, { content: b.replace(/(.{60})/g, '$1\n'), encoding: 'base64' }) : res(404, {}); }
    if (q.method === 'PUT') {
      const path = p.slice(10), b = JSON.parse(q.body);
      if (g.o.race) { g.o.race(g); g.o.race = null; }
      if (g.o.readOnly) return res(403, {});
      if (g.f[path] ? b.sha !== h(g.f[path]) : b.sha) return res(b.sha ? 409 : 422, {});
      g.f[path] = b.content; g.puts++; return res(200, { content: { sha: h(b.content) } });
    }
    return res(404, {});
  };
  return g;
}
