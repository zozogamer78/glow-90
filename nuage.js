// Dossier GitHub privé : il garde le programme, le suivi et les photos, avec toutes les anciennes versions.
// On lit, on fusionne, puis on écrit : rien n'est jamais écrasé.
import { mergeDoc, same, readDoc, readContent } from './logic.js';

export const REPO = 'zozogamer78/glow-sauvegarde';
const API = `https://api.github.com/repos/${REPO}`;
export const KEY_PAGE = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({
  name: 'Appli Glow', description: 'Sauvegarde automatique', target_name: REPO.split('/')[0], expires_in: 'none', contents: 'write' });
export const validKey = k => /^github_pat_\w{20,}$/.test(k);   // seulement les clés limitées à un dossier

const fail = kind => Object.assign(new Error(kind), { kind });
async function call(http, key, path, opt = {}) {
  let r;
  try {
    r = await http(API + path, { cache: 'no-store', signal: AbortSignal.timeout(20000), ...opt, headers: { Authorization: `Bearer ${key}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  } catch { throw fail('reseau'); }
  if (r.status === 401) throw fail('cle');
  if (r.status === 404 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') !== '0')) throw fail('acces');
  if (!r.ok && r.status !== 409 && r.status !== 422) throw fail('github');
  return r;
}
export const toB64 = s => { let b = ''; for (const c of new TextEncoder().encode(s)) b += String.fromCharCode(c); return btoa(b); };
export const fromB64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
async function tree(http, key) {
  const r = await call(http, key, '/git/trees/HEAD?recursive=1');
  if (!r.ok) throw fail('github');
  return Object.fromEntries((await r.json()).tree.filter(f => f.type === 'blob').map(f => [f.path, f.sha]));
}
const blob = async (http, key, sha) => (await (await call(http, key, '/git/blobs/' + sha)).json()).content.replace(/\s/g, '');
async function put(http, key, path, content, sha) {
  const r = await call(http, key, '/contents/' + path, { method: 'PUT', body: JSON.stringify({ message: 'Sauvegarde', content, ...(sha && { sha }) }) });
  return r.ok ? (await r.json()).content.sha : null;   // null : la copie a changé entre-temps
}
const photoPath = id => `photos/${id}.jpg`;
export async function getPhoto(key, id, http = fetch) {
  const sha = (await tree(http, key))[photoPath(id)];
  return sha ? 'data:image/jpeg;base64,' + await blob(http, key, sha) : null;
}

// me : { docs, shas, dirty, contentSha, photos: [ids à garder en ligne], readPhoto(id) -> image ou null }
export async function sync(key, me, http = fetch) {
  const docs = { ...me.docs }, shas = { ...me.shas }, got = {}, sentPhotos = [];
  let content = null, dirty = { ...me.dirty };
  for (let n = 0; n < 4; n++) {
    const t = await tree(http, key);
    let again = false;
    if (t['contenu.json'] && t['contenu.json'] !== me.contentSha && !content) {
      const text = fromB64(await blob(http, key, t['contenu.json']));
      if (!readContent(text)) throw fail('fichier');
      content = { sha: t['contenu.json'], text };
    }
    const names = new Set([...Object.keys(docs), ...Object.keys(t).map(p => /^suivi\/([\w-]+)\.json$/.exec(p)?.[1]).filter(Boolean)]);
    for (const name of names) {
      const path = `suivi/${name}.json`, sha = t[path];
      if (sha && sha === shas[name] && !dirty[name]) continue;
      const remote = sha ? readDoc(fromB64(await blob(http, key, sha))) : {};
      if (!remote) throw fail('fichier');   // copie illisible : on n'y touche pas
      const all = mergeDoc(docs[name] || {}, remote);
      docs[name] = got[name] = all;
      if (sha && same(all, remote)) { shas[name] = sha; delete dirty[name]; continue; }
      const now = await put(http, key, path, toB64(JSON.stringify(all)), sha);
      if (now) { shas[name] = now; delete dirty[name]; } else again = true;
    }
    for (const id of me.photos || []) {
      if (t[photoPath(id)] || sentPhotos.includes(id)) continue;
      const img = await me.readPhoto(id);
      if (!img) continue;
      if (await put(http, key, photoPath(id), img.split(',')[1])) sentPhotos.push(id); else again = true;
    }
    if (!again) return { docs: got, shas, content };
  }
  throw fail('github');
}
