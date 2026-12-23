// Petit serveur pour essayer l'appli sur le PC avec un faux GitHub : node outils/serveur.mjs <contenu.json>, puis http://localhost:4174
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { readFileSync } from 'node:fs'; import { join, normalize, extname } from 'node:path';
import { hub } from '../tests/faux-github.js';
const root = join(import.meta.dirname, '..'), g = hub({ 'contenu.json': readFileSync(process.argv[2], 'utf8') });
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const send = (r, code, body, type) => { r.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); r.end(body); };
http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'), p = normalize(decodeURIComponent(u.pathname));
  if (u.pathname.startsWith('/_api')) {
    let b = ''; for await (const c of q) b += c;
    if (u.pathname === '/_api/etat') { if (b) Object.assign(g.o, JSON.parse(b)); return send(r, 200, JSON.stringify({ puts: g.puts, fichiers: Object.keys(g.f), docs: Object.fromEntries(Object.keys(g.f).filter(k => k.startsWith('suivi/')).map(k => [k, g.json(k)])) }), T['.webmanifest']); }
    try { const x = await g.http('http://x' + u.pathname.slice(5), { method: q.method, body: b }); return send(r, x.status, JSON.stringify(await x.json()), 'application/json'); } catch { return q.socket.destroy(); }
  }
  const f = join(root, p.endsWith('\\') || p.endsWith('/') ? p + 'index.html' : p);
  try { let b = await readFile(f); if (f.endsWith('index.html')) b = String(b).replace('<script', '<script src="outils/essai.js"></script><script'); send(r, 200, b, (T[extname(f)] || 'text/plain') + (/\.(html|js|css)$/.test(f) ? ';charset=utf-8' : '')); }
  catch { send(r, 404, '', 'text/plain'); }
}).listen(+process.argv[3] || 4174, '127.0.0.1');
