// Calculs purs (sans écran), testés par tests/logic.test.js
const pad = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const add = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
export const gap = (a, b) => Math.round((day(b) - day(a)) / 864e5);
export const dow = s => day(s).getDay() || 7;          // 1 = lundi ... 7 = dimanche
export const monday = s => add(s, 1 - dow(s));
export const month = s => s.slice(0, 7);
export const addMonth = (m, n) => { const [y, k] = m.split('-').map(Number); return iso(new Date(y, k - 1 + n, 1, 12)).slice(0, 7); };
export const monthGap = (a, b) => (b.slice(0, 4) - a.slice(0, 4)) * 12 + (b.slice(5, 7) - a.slice(5, 7));
// La journée se termine à 4 h du matin : un geste coché à minuit passé compte pour la veille
export const today = (now = new Date()) => iso(new Date(now.getTime() - 4 * 36e5));

export function parseNum(v) {
  const s = String(v ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(parseFloat(s) * 100) / 100;
  return n <= 999 ? n : null;
}
export const fmt = n => String(Math.round(n * 100) / 100).replace('.', ',');

// ---------- Mémoire : chaque case porte [valeur, heure]. La plus récente gagne, rien n'est effacé. ----------
const newer = (a, b) => !b || a[1] > b[1] || (a[1] === b[1] && JSON.stringify(a[0]) >= JSON.stringify(b[0]));
export function mergeDoc(a, b) {
  const o = { ...b };
  for (const k in a) if (newer(a[k], o[k])) o[k] = a[k];
  return Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
}
export const same = (a, b) => JSON.stringify(mergeDoc(a, {})) === JSON.stringify(mergeDoc(b, {}));
export function readDoc(text) {
  let d; try { d = JSON.parse(text); } catch { return null; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  return Object.values(d).every(v => Array.isArray(v) && v.length === 2 && Number.isFinite(v[1])) ? d : null;
}
export function readContent(text) {
  let d; try { d = JSON.parse(text); } catch { return null; }
  return d?.app === 'glow' && ['cartes', 'gestes', 'pages', 'achats', 'rdv', 'plan', 'notes', 'vues'].every(k => Array.isArray(d[k])) && /^\d{4}-\d\d-\d\d$/.test(d.debut) ? d : null;
}

// ---------- Gestes ----------
// Réglage en vigueur à cette date : [{ from, off, d }], pour ne pas réécrire le passé
export const setting = (list, date) => (list || []).filter(c => c.from <= date).at(-1) || {};
export function change(list, date, patch) {
  const now = { ...setting(list, date), ...patch, from: date };
  return [...(list || []).filter(c => c.from !== date), now].sort((a, b) => a.from.localeCompare(b.from));
}
export function due(g, date, start, list) {
  const n = gap(start, date) + 1, c = setting(list, date);
  if (n < 1 || (c.off ?? !!g.off) || (g.from && n < g.from) || (g.to && n > g.to)) return false;
  if (g.every) { const m = monthGap(month(start), month(date)); return m > 0 && m % g.every === 0; }
  const d = c.d ?? g.d;
  return !d || d.includes(dow(date));
}
export const variant = (g, n) => (g.var || []).filter(v => v[0] <= n).at(-1)?.[1] || g.p || '';
// Où ranger la case d'un geste : [document du mois, clé]
export function slot(g, date) {
  if (g.c === 'mois') return [month(date), 'M.' + g.id];
  if (g.c === 'semaine') { const m = monday(date); return [month(m), `S${m.slice(8)}.${g.id}`]; }
  return [month(date), `${date.slice(8)}.${g.id}`];
}
export const isDone = (g, v) => g.k === 'num' ? typeof v === 'number' : v === 1;

export const HELD = .8;   // une journée est tenue quand 80 % des gestes sont cochés
export const held = s => s.total > 0 && s.done / s.total >= HELD;
// Jours de suite : aujourd'hui compte s'il est tenu, et ne casse rien tant qu'il est en cours
export function streak(score, now, start) {
  let n = 0, d = now;
  if (held(score(d))) n++;
  for (d = add(d, -1); d >= start && held(score(d)); d = add(d, -1)) n++;
  return n;
}
// Moyenne par semaine : [{ week, v }], pour lire la tendance et pas le chiffre du jour
export function weekly(points) {
  const m = new Map();
  for (const p of points) { const k = monday(p.date); m.set(k, [...(m.get(k) || []), p.v]); }
  return [...m].map(([date, a]) => ({ date, v: Math.round(a.reduce((x, y) => x + y, 0) / a.length * 100) / 100 })).sort((a, b) => a.date.localeCompare(b.date));
}
// Écart en jours entre deux dates cochées : [{ date, v }]
export const spans = dates => dates.slice(1).map((d, i) => ({ date: d, v: gap(dates[i], d) }));
