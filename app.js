import * as L from './logic.js';
import * as N from './nuage.js';

const ico = d => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const BACK = ico('M15 5l-7 7 7 7'), NEXT = ico('M9 5l7 7-7 7'), CHECK = ico('M5 12.5l5 5L19 7'), PLUS = ico('M12 5v14M5 12h14'), MINUS = ico('M5 12h14'), PEN = ico('M4 20l1-4L16 5l3 3L8 19z');
const $ = s => document.querySelector(s), $$ = s => document.querySelectorAll(s);
const app = $('#app'), dlg = $('#dlg');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const { fmt } = L;
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

// ---------- Mémoire du téléphone ----------
// Tout est écrit à deux endroits (localStorage + IndexedDB) : si l'un se vide, l'autre le remplit.
const base = new Promise(ok => {
  try {
    const r = indexedDB.open('glow', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('photos'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => ok(null);
  } catch { ok(null); }
});
const put = (k, v, s = 'kv') => base.then(db => new Promise(ok => {
  if (!db) return ok(false);
  const t = db.transaction(s, 'readwrite'); t.objectStore(s).put(v, k); t.oncomplete = () => ok(true); t.onerror = t.onabort = () => ok(false);
})).catch(() => false);
const get = (k, s = 'kv') => base.then(db => new Promise(ok => {
  if (!db) return ok(null);
  const r = db.transaction(s).objectStore(s).get(k); r.onsuccess = () => ok(r.result ?? null); r.onerror = () => ok(null);
})).catch(() => null);
const keys = () => base.then(db => new Promise(ok => {
  if (!db) return ok([]);
  const r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = () => ok(r.result); r.onerror = () => ok([]);
})).catch(() => []);
const parse = t => { try { return JSON.parse(t); } catch { return null; } };
const local = k => { try { return localStorage.getItem(k); } catch { return null; } };
function save(k, v) {
  const t = typeof v === 'string' ? v : JSON.stringify(v), ok = put(k, t);
  try { localStorage.setItem(k, t); } catch { ok.then(x => { if (!x) toast("Impossible d'enregistrer : la mémoire du téléphone est pleine ou bloquée."); }); }
}
const D = 'glow.d.';
const docs = {};               // { general, 2027-01, 2027-02… }
let C = null;                  // le programme (guide, gestes, dessins), venu du dossier privé
let cloud = {};                // clé, date et état de la sauvegarde en ligne
let turn = 0;                  // augmente à chaque écriture
try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(D)) docs[k.slice(D.length)] = L.readDoc(local(k)) || {}; } } catch { /* mémoire bloquée */ }
C = L.readContent(local('glow.contenu')); cloud = parse(local('glow.nuage')) || {};

const read = (doc, key) => docs[doc]?.[key]?.[0];
function write(doc, key, v) {
  const d = docs[doc] ??= {}, t = Math.max(Date.now(), (d[key]?.[1] || 0) + 1);
  d[key] = [v, t]; turn++;
  save(D + doc, d);
  cloud.dirty = { ...cloud.dirty, [doc]: turn }; save('glow.nuage', cloud); soon();
}
async function recover() {
  const [c, n, ks] = await Promise.all([get('glow.contenu'), get('glow.nuage'), keys()]);
  if (!C && c && (C = L.readContent(c))) save('glow.contenu', c);
  if (!cloud.key && n) { const o = parse(n); if (o?.key && !cloud.off) { cloud = { ...o, dirty: { ...o.dirty, ...cloud.dirty } }; save('glow.nuage', cloud); } }
  for (const k of ks.filter(k => k.startsWith(D))) {
    const name = k.slice(D.length), other = L.readDoc(await get(k)) || {};
    const all = L.mergeDoc(docs[name] || {}, other);
    if (!L.same(all, other) || !docs[name] || !L.same(all, docs[name])) { docs[name] = all; save(k, all); }
  }
  for (const name in docs) if (!ks.includes(D + name)) save(D + name, docs[name]);
  if (C) put('glow.contenu', local('glow.contenu') || c);
  if (cloud.key) put('glow.nuage', JSON.stringify(cloud));
  render(); soon();
}

// ---------- Sauvegarde en ligne ----------
const ERR = {
  reseau: "En attente d'internet. La copie partira toute seule.",
  cle: 'Ta clé GitHub ne marche plus. Crée-en une nouvelle.',
  acces: "Ta clé n'ouvre pas le dossier glow-sauvegarde. Refais-la en choisissant ce dossier.",
  fichier: "La copie en ligne est illisible. Rien n'a été écrasé : préviens Claude.",
  github: 'GitHub ne répond pas. Nouvel essai au prochain lancement.',
};
const photos = () => Object.entries(docs.general || {}).filter(([k]) => k.startsWith('ph.')).map(([k, [v]]) => ({ id: k.slice(3), ...v }));
let busy = false, more = false, ct = 0;
const soon = (ms = 1500) => { if (cloud.key) { clearTimeout(ct); ct = setTimeout(cloudSync, ms); } };
async function cloudSync(key = cloud.key) {
  if (!key) return;
  if (busy) { more = true; return; }
  busy = true;
  const at = turn; let r = null, err = null;
  try {
    r = await N.sync(key, { docs, shas: cloud.shas, dirty: cloud.dirty, contentSha: C && cloud.contentSha, photos: photos().map(p => p.id), readPhoto: id => get(id, 'photos') });
  } catch (e) { err = e.kind || 'github'; if (!e.kind) console.error(e); }
  busy = false;
  let news = false;
  if (r) {
    for (const name in r.docs) { const all = L.mergeDoc(docs[name] || {}, r.docs[name]); if (!L.same(all, docs[name] || {})) { docs[name] = all; news = true; } save(D + name, docs[name]); }
    if (r.content) { C = L.readContent(r.content.text); save('glow.contenu', r.content.text); news = true; }
    const dirty = Object.fromEntries(Object.entries(cloud.dirty || {}).filter(([, t]) => t > at));
    cloud = { key, at: Date.now(), shas: r.shas, dirty, contentSha: r.content?.sha || cloud.contentSha };
  } else if (cloud.key === key) cloud = { ...cloud, err };
  if (cloud.key) save('glow.nuage', cloud);
  if (news && !open && !dlg.open && !document.activeElement?.matches('input')) render(true); else paintCloud();
  if (more || Object.keys(cloud.dirty || {}).length && !err) { more = false; soon(); }
  return err;
}
const bad = () => cloud.err && cloud.err !== 'reseau';
function cloudBox() {
  if (!cloud.key) return `<button class="alert o" data-a="cloud">Activer la sauvegarde en ligne<span>Une copie part toute seule après chaque geste coché.</span></button>`;
  const at = cloud.at && new Date(cloud.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `<div class="alert cloud ${bad() ? 'ko' : ''}">${bad() ? 'Sauvegarde en ligne arrêtée' : `${CHECK}Sauvegarde en ligne active`}<span>${cloud.err ? ERR[cloud.err] + ' ' : ''}${at ? `Dernière copie : ${at}.` : ''}</span>${bad() ? '<button data-a="cloud">Mettre une nouvelle clé</button>' : ''}</div>`;
}
function paintCloud() { const el = $('#cloud'); if (el) el.innerHTML = el.dataset.home && cloud.key && !bad() ? '' : cloudBox(); }
const keyForm = `<ol class="how"><li><a class="go" href="${N.KEY_PAGE}" target="_blank" rel="noopener noreferrer">Créer ma clé sur GitHub</a></li>
  <li>Dans <b>Repository access</b>, choisis <b>Only select repositories</b>, puis <b>glow-sauvegarde</b>.</li>
  <li>Tout en bas, appuie sur <b>Generate token</b>, puis copie la clé.</li>
  <li>Reviens ici et colle-la. Ne l'envoie à personne, même pas à Claude.</li></ol>
  <form id="cloud-f"><label for="cloud-k">Ta clé</label><input class="field" id="cloud-k" type="password" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="github_pat_…">
  <p id="cloud-e" class="err" role="alert"></p>
  <div class="btns"><button class="go" id="cloud-go">Ouvrir mon programme</button></div></form>`;
function askCloud() {
  dlg.innerHTML = `<h2 class="big">Nouvelle clé</h2><p class="soft">Ton suivi est copié dans ton dossier privé GitHub.</p>${keyForm}<div class="btns"><button data-a="close">Plus tard</button></div>`;
  dlg.showModal();
}
async function cloudOn() {
  const key = $('#cloud-k').value.trim(), b = $('#cloud-go'), no = t => { const e = $('#cloud-e'); if (e) { e.textContent = t; b.disabled = false; b.textContent = 'Ouvrir mon programme'; } };
  if (!N.validKey(key)) return no(key.startsWith('ghp_') ? 'Cette clé ouvre tout ton compte. Crée plutôt celle du bouton bleu.' : 'La clé doit commencer par github_pat_.');
  b.disabled = true; b.textContent = 'Vérification…'; $('#cloud-e').textContent = '';
  while (busy) await new Promise(r => setTimeout(r, 200));
  const d = docs.general ??= {}; d['cle'] = [L.today(), Date.now()]; save(D + 'general', d);   // une vraie écriture, pour vérifier la clé
  const err = await cloudSync(key);
  if (err) return no(err === 'reseau' ? 'Connecte-toi à internet, puis réessaie.' : err === 'cle' ? 'GitHub refuse cette clé. Copie-la en entier.' : ERR[err]);
  if (!C) return no('Le programme est introuvable dans ton dossier. Préviens Claude.');
  if (dlg.open) dlg.close();
  render(); toast('Ton programme est prêt.');
}
addEventListener('online', () => soon());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (Object.keys(cloud.dirty || {}).length) cloudSync(); return; }
  if (seen !== L.today()) { if (date === seen) { date = null; at = null; } seen = L.today(); if (C && !open) render(); }
  if (Date.now() - (cloud.at || 0) > 6e5 || cloud.err) soon();
});

// ---------- Textes et raccourcis ----------
const dateTxt = (s, o = { day: 'numeric', month: 'short' }) => L.day(s).toLocaleDateString('fr-FR', s.slice(0, 4) !== L.today().slice(0, 4) && !o.weekday ? { ...o, year: 'numeric' } : o).replace(/(^| )1 /, '$11er ');
const cap = s => s[0].toUpperCase() + s.slice(1);
const monthTxt = m => cap(L.day(m + '-01').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }));
const s = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
const DAYL = ['L', 'M', 'M', 'J', 'V', 'S', 'D'], DAYN = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const obj = i => C.objets[i];
const G = id => C.gestes.find(g => g.id === id);
const rule = id => read('general', 'c.' + id);
const due = (g, d) => L.due(g, d, C.debut, rule(g.id));
const no = d => L.gap(C.debut, d) + 1;
const val = (g, d) => {
  if (g.k === 'photos') return monthPhotos(L.month(d)).length >= C.vues.length ? 1 : 0;
  if (g.k === 'bilan') return notesDone(L.month(d)) >= C.notes.length ? 1 : 0;
  return read(...L.slot(g, d));
};
const done = (g, d) => L.isDone(g, val(g, d));
const listOf = (c, d) => C.gestes.filter(g => g.c === c && due(g, d));
const tally = (c, d) => { const l = listOf(c, d).filter(g => !g.opt); return { done: l.filter(g => done(g, d)).length, total: l.length }; };
const DAILY = ['matin', 'jour', 'soir'];
const score = d => DAILY.map(c => tally(c, d)).reduce((a, b) => ({ done: a.done + b.done, total: a.total + b.total }), { done: 0, total: 0 });
const lastNum = (g, d) => { for (let i = 1, k = L.add(d, -1); i < 120 && k >= C.debut; i++, k = L.add(k, -1)) { const v = read(...L.slot(g, k)); if (typeof v === 'number') return v; } return null; };
const monthPhotos = m => C.vues.map(v => photoOf(v.id, m)).filter(Boolean);
const photoOf = (v, m) => photos().filter(p => p.v === v && p.m === m && !p.off).sort((a, b) => a.id.localeCompare(b.id)).at(-1);
const notesDone = m => C.notes.filter(n => typeof read(m, 'N.' + n.id) === 'number').length;
const bought = a => read('general', 'a.' + a.id) === 1;
const allBuy = () => C.achats.flatMap(a => a.items);

// ---------- Aujourd'hui ----------
let date = null, at = null, open = null, just = null, seen = L.today();   // jour affiché, carte affichée, saisie ouverte, dernier geste coché
const shownDay = () => date ?? L.today();
const nowCard = d => {
  const h = new Date().getHours(), by = h < 4 ? 'soir' : h < 11 ? 'matin' : h < 18 ? 'jour' : 'soir';
  const left = c => { const t = tally(c, d); return t.done < t.total; };
  if (d === L.today()) return left(by) ? by : DAILY.find(left) || by;
  return DAILY.find(left) || 'matin';
};
const cardState = (c, d) => { const t = tally(c, d); return t.total && t.done === t.total ? 'done' : c === nowCard(d) ? 'next' : 'todo'; };
const cardLine = (c, d) => {
  const t = tally(c, d), un = c === 'semaine' ? ' cette semaine' : c === 'mois' ? ' ce mois-ci' : '';
  return t.done === t.total && t.total ? `Tout est fait${un}` : `${t.done} sur ${t.total} fait${t.done > 1 ? 's' : ''}${un}`;
};
const canAll = (c, d) => d <= L.today() && listOf(c, d).some(g => !g.opt && !g.k && !done(g, d));
function posterIn(c, d) {
  const t = tally(c.id, d);
  return `<h2>${c.t}</h2><p>${cardLine(c.id, d)}</p><div class="gauge" aria-hidden="true"><i style="transform:scaleX(${t.total ? t.done / t.total : 0})"></i></div>
    ${canAll(c.id, d) ? `<button class="go" data-a="all" data-c="${c.id}">Tout cocher</button>` : `<p class="go off">${d > L.today() ? "Ce jour n'est pas encore là" : t.done === t.total ? 'Bravo' : 'Il reste une valeur à noter'}</p>`}`;
}
function row(g, d, now) {
  const v = val(g, d), ok = L.isDone(g, v), sub = L.variant(g, no(d)), num = g.k === 'num';
  const link = g.k === 'photos' ? `${monthPhotos(L.month(d)).length} sur ${C.vues.length}` : g.k === 'bilan' ? `${notesDone(L.month(d))} sur ${C.notes.length}` : '';
  const right = link ? `<em>${link}</em>${NEXT}` : num && ok ? `<strong>${fmt(v)}<small> ${esc(g.u)}</small></strong>` : `<i class="tick">${num ? PEN : CHECK}</i>`;
  return `<li class="row ${ok ? 'ok' : g.opt ? 'opt' : now ? 'now' : ''} ${just === g.id ? 'pop' : ''}" data-id="${g.id}">
    <button class="main" data-a="info" data-id="${g.id}" aria-haspopup="dialog"><span class="th">${obj(g.i)}</span><span><b>${esc(g.t)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</span></button>
    <button class="ctl" data-a="${link ? 'go' : num ? 'num' : 'tick'}" data-h="${g.k || ''}" data-id="${g.id}" aria-label="${link ? 'Ouvrir' : num ? 'Noter' : 'Cocher'} : ${esc(g.t)}" ${link || num ? '' : `aria-pressed="${ok}"`}>${right}</button>
    ${open === g.id ? stepper(g, d) : ''}</li>`;
}
function stepper(g, d) {
  const v = val(g, d) ?? lastNum(g, d) ?? g.go ?? '';
  const b = (x, svg, t) => `<button data-step="${x}" aria-label="${t}">${svg}</button>`;
  return `<div class="panel"><div class="step">${b(-1, MINUS, 'Moins')}<label><input id="num" inputmode="decimal" enterkeyhint="done" autocomplete="off" maxlength="6" value="${v === '' ? '' : fmt(v)}" placeholder="–"><span>${esc(g.lab)}</span></label>${b(1, PLUS, 'Plus')}</div>
    <div class="two"><button data-a="num-no">${done(g, d) ? 'Effacer la valeur' : 'Fermer'}</button><button class="go" data-a="num-ok">Noter</button></div></div>`;
}
function rows(c, d) {
  const l = listOf(c, d), now = l.find(g => !g.opt && !done(g, d));
  return `${l.map(g => row(g, d, g === now && d === L.today())).join('')}`;
}
function week(d) {
  const m = L.monday(d), t = L.today();
  return `<div class="week">${DAYL.map((x, i) => {
    const k = L.add(m, i), sc = k >= C.debut && k <= t ? score(k) : null;
    return `<button class="${dayClass(k, sc)}" data-a="day" data-d="${k}" ${k === d ? 'aria-current="date"' : ''} ${k < C.debut ? 'disabled' : ''} aria-label="${dayLabel(k, sc)}">${fill(sc)}<span>${x}</span></button>`;
  }).join('')}</div>`;
}
const dayClass = (k, sc) => sc && L.held(sc) ? 'full' : k === L.today() ? 'today' : '';
const dayLabel = (k, sc) => `${dateTxt(k, { weekday: 'long', day: 'numeric', month: 'long' })}${sc ? `, ${sc.done} sur ${sc.total}` : ''}`;
const fill = sc => sc && !L.held(sc) && sc.done ? `<i style="transform:scaleY(${(sc.done / sc.total).toFixed(3)})"></i>` : '';

function waiting() {
  const n = L.gap(L.today(), C.debut), todo = allBuy().filter(a => a.prio === '1' && !bought(a)).length;
  app.innerHTML = `<h1 class="sr">Glow up</h1><div class="poster next wait"><div class="ph">${C.attente}</div><div class="pan"><h2>J-${n}</h2><p>Ta routine commence le ${dateTxt(C.debut, { weekday: 'long', day: 'numeric', month: 'long' })}. D'ici là, prépare tes produits et tes rendez-vous.</p>
    <button class="go" data-a="day" data-d="${C.debut}">Voir ma première journée</button></div></div>
  ${reminders(todo)}<div id="cloud" data-home="1"></div>`;
  paintCloud();
}
function reminders(todo = allBuy().filter(a => a.prio === '1' && !bought(a)).length) {
  const r = C.rdv.filter(x => !rdvOf(x).date && !rdvOf(x).ok).length, plan = C.plan[0].items.filter(x => read('general', 'p.' + x.id) !== 1).length, prep = L.today() < L.add(C.debut, 14);
  const a = (h, art, t, p) => `<a class="wide" href="#${h}">${art}<div><b>${t}</b><span>${p}</span></div>${NEXT}</a>`;
  const out = [todo ? a('achats', C.tuiles.achats, `${s(todo, 'produit')} à acheter`, 'Seulement les indispensables') : '', r ? a('rdv', C.tuiles.rdv, `${r} rendez-vous à prendre`, C.rdv.filter(x => !rdvOf(x).date && !rdvOf(x).ok)[0].t + ' en premier') : '', prep && plan ? a('plan', C.tuiles.plan, 'Ta première semaine', `${s(plan, 'chose')} à préparer`) : ''].join('');
  return out && `<section class="sec"><h2 class="big">À préparer</h2><div class="wides">${out}</div></section>`;
}
function home() {
  if (L.today() < C.debut && !date) return waiting();
  const d = shownDay(), t = L.today(), n = no(d), sk = L.streak(score, t, C.debut);
  at ??= nowCard(d);
  const meet = C.rdv.filter(x => rdvOf(x).date === d && !rdvOf(x).ok);
  app.innerHTML = `<header class="day"><button data-a="day" data-d="${L.add(d, -1)}" ${d <= C.debut ? 'disabled' : ''} aria-label="Jour d'avant">${BACK}</button>
    <div><h1>Jour ${n}</h1><p>${cap(dateTxt(d, { weekday: 'long', day: 'numeric', month: 'long' }))}</p></div>
    <button data-a="day" data-d="${L.add(d, 1)}" ${d >= t && d >= C.debut ? 'disabled' : ''} aria-label="Jour d'après">${NEXT}</button></header>
  ${d !== t ? `<button class="chip" data-a="day" data-d="">${t < C.debut ? "Revenir à l'accueil" : "Revenir à aujourd'hui"}</button>` : ''}
  <div id="deck">${C.cartes.map(c => `<article class="poster ${cardState(c.id, d)}" data-c="${c.id}"><div class="ph">${c.art}</div><div class="pan">${posterIn(c, d)}</div></article>`).join('')}</div>
  <div class="dots">${C.cartes.map(c => `<button data-a="see" data-c="${c.id}">${c.t}</button>`).join('')}</div>
  ${meet.map(x => `<a class="alert o" href="#rdv">Rendez-vous aujourd'hui : ${esc(x.t)}<span>${esc(x.why)}</span></a>`).join('')}
  ${n <= 7 ? '<p class="tip">Touche une étape pour voir comment faire. Touche la case pour cocher.</p>' : ''}<ul class="rows-g" id="list"></ul>
  <section class="sec"><h2 class="big">${sk ? `${s(sk, 'jour')} de suite` : 'Ta semaine'}</h2><p class="soft">Une journée est tenue quand 80 % des gestes sont cochés.</p><div id="week">${week(d)}</div></section>
  ${d === t ? reminders() : ''}<div id="cloud" data-home="1"></div>`;
  paintCloud(); see(at, 'instant'); showList(); follow();
  let raf; $('#deck').addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(follow); }, { passive: true });
}
function showList() {
  const l = $('#list'); l.innerHTML = rows(at, shownDay()); l.setAttribute('aria-label', C.cartes.find(c => c.id === at).t);
  $$('.dots button').forEach(b => b.dataset.c === at ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
}
function see(c, behavior) {
  const deck = $('#deck'), el = deck.querySelector(`[data-c="${c}"]`);
  deck.scrollTo({ left: el.offsetLeft - (deck.clientWidth - el.offsetWidth) / 2, behavior: behavior || (calm() ? 'instant' : 'smooth') });
}
// Le doigt fait glisser les affiches : les objets du premier plan vont plus vite que le fond, la liste suit la carte
function follow() {
  const deck = $('#deck'); if (!deck) return;
  const mid = deck.scrollLeft + deck.clientWidth / 2; let best = null, min = 1e9;
  for (const el of deck.children) {
    const x = el.offsetLeft + el.offsetWidth / 2 - mid;
    if (Math.abs(x) < min) { min = Math.abs(x); best = el; }
    if (Math.abs(x) < deck.clientWidth * 1.5 && !calm()) el.style.setProperty('--d', (x / deck.clientWidth).toFixed(3));
  }
  if (best.dataset.c !== at) { at = best.dataset.c; open = null; showList(); }
}
function paint() {   // après un geste : on ne redessine que ce qui change
  const d = shownDay();
  for (const el of $$('#deck .poster')) {
    const c = C.cartes.find(c => c.id === el.dataset.c), st = cardState(c.id, d), was = el.classList.contains('done');
    el.className = `poster ${st} ${st === 'done' && !was ? 'land' : ''}`; el.querySelector('.pan').innerHTML = posterIn(c, d);
  }
  showList(); $('#week').innerHTML = week(d); just = null;
}
function finished(c, d, before) {
  const t = tally(c, d); if (before || !t.total || t.done < t.total) return false;
  const n = C.cartes.find(x => x.id === c).t, day = DAILY.includes(c) && score(d);
  toast(day && day.done === day.total ? `Journée complète : ${day.done} sur ${day.total}.` : `${n} : ${t.done} sur ${t.total}.`, { strong: true });
  scrollTo({ top: 0, behavior: calm() ? 'instant' : 'smooth' });
  return true;
}
const full = (c, d) => { const t = tally(c, d); return t.total > 0 && t.done === t.total; };
const early = d => d > L.today() && (toast("Ce jour n'est pas encore là : tu pourras cocher le moment venu."), true);
function tick(id) {
  const g = G(id), d = shownDay(); if (early(d)) return;
  const was = full(g.c, d), v = done(g, d) ? 0 : 1;
  write(...L.slot(g, d), v); just = v ? id : null; open = null; paint(); finished(g.c, d, was);
}
function tickAll(c) {
  const d = shownDay(); if (early(d)) return;
  const l = listOf(c, d).filter(g => !g.opt && !g.k && !done(g, d)), was = full(c, d);
  l.forEach(g => write(...L.slot(g, d), 1)); paint();
  if (!finished(c, d, was)) toast(`${s(l.length, 'geste')} coché${l.length > 1 ? 's' : ''}.`);
  offerUndo(() => { l.forEach(g => write(...L.slot(g, d), 0)); if ($('#deck')) paint(); });
}
function noteNum(clear) {
  const g = G(open), d = shownDay(), was = full(g.c, d); if (early(d)) return;
  if (clear) { if (done(g, d)) write(...L.slot(g, d), null); open = null; return paint(); }
  const v = L.parseNum($('#num').value);
  if (v === null) { $('.step').classList.add('bad'); return toast('Écris un nombre, par exemple 70,5.'); }
  write(...L.slot(g, d), v); just = open; open = null; paint(); finished(g.c, d, was);
}
function step(b) {
  const g = G(open), i = $('#num'), v = L.parseNum(i.value);
  i.value = fmt(v === null ? g.go ?? 0 : Math.min(999, Math.max(0, Math.round((v + b.dataset.step * g.st) * 100) / 100))); $('.step').classList.remove('bad');
}
let hold = null;
const letGo = () => { clearTimeout(hold); hold = null; };
document.addEventListener('pointerdown', ev => {
  const b = ev.target.closest('[data-step]'); if (!b || ev.button) return;
  step(b); letGo();
  const again = () => { if (!b.isConnected) return letGo(); step(b); hold = setTimeout(again, 80); };
  hold = setTimeout(again, 420);
});
for (const e of ['pointerup', 'pointercancel', 'blur']) addEventListener(e, letGo);
document.addEventListener('contextmenu', ev => { if (ev.target.closest('[data-step]')) ev.preventDefault(); });

// ---------- Un geste en détail : comment faire, jours, pause ----------
// Explication d'un geste (g.x) : q quand, c étapes, n quantité et temps, s à quoi ça sert, e erreur à éviter
const PARTS = [['q', 'Quand'], ['c', 'Comment faire'], ['n', 'Quantité et temps'], ['s', 'À quoi ça sert'], ['e', "L'erreur à éviter"]];
const explain = x => `<div class="expl">${PARTS.filter(([k]) => x[k]?.length).map(([k, t]) => `<section class="x-${k}"><h3>${t}</h3>${k === 'c' ? `<ol>${x.c.map(l => `<li>${esc(l)}</li>`).join('')}</ol>` : `<p>${esc(x[k])}</p>`}</section>`).join('')}</div>`;
function info(id) {
  const g = G(id), d = shownDay() < C.debut ? C.debut : shownDay(), cfg = L.setting(rule(id), d), off = cfg.off ?? !!g.off, days = cfg.d ?? g.d, p = C.pages.find(p => p.id === g.s), sub = L.variant(g, Math.max(1, no(d)));
  const day = shownDay(), can = $('#list') && day <= L.today() && due(g, day), ok = can && done(g, day);
  const mark = !can ? '' : g.k === 'num' ? `<button class="go" data-a="see-num" data-id="${id}">Noter</button>` : g.k ? `<button class="go" data-a="go" data-h="${g.k}">Ouvrir</button>` : `<button class="go" data-a="see-tick" data-id="${id}">${ok ? 'Décocher' : "C'est fait"}</button>`;
  dlg.innerHTML = `<div class="geste">${obj(g.i)}</div><h2>${esc(g.t)}</h2>${sub ? `<p class="lead">${esc(sub)}</p>` : ''}${g.x ? explain(g.x) : g.h ? `<p class="soft">${esc(g.h)}</p>` : ''}
    ${g.from && no(d) < g.from ? `<p class="soft">Commence au jour ${g.from}, le ${dateTxt(L.add(C.debut, g.from - 1))}.</p>` : ''}
    ${DAILY.includes(g.c) && !off && !g.opt ? `<fieldset><legend>Jours</legend><div class="days">${DAYL.map((x, i) => `<button data-a="rule-d" data-id="${id}" data-n="${i + 1}" aria-pressed="${!days || days.includes(i + 1)}" aria-label="${DAYN[i]}">${x}</button>`).join('')}</div></fieldset>` : ''}
    <div class="btns">${p ? `<button data-a="go" data-h="g-${p.id}">Lire la page ${esc(p.t)}</button>` : `<button data-a="go" data-h="${g.s}">Voir mes achats</button>`}
    <button data-a="rule-off" data-id="${id}" data-v="${off ? '' : 1}">${off ? 'Ajouter à ma routine' : 'Mettre ce geste en pause'}</button></div>
    <div class="foot"><button data-a="close">Fermer</button>${mark}</div>`;
  if (!dlg.open) { dlg.showModal(); dlg.scrollTop = 0; }
}
function setRule(id, patch) {
  const t = L.today() < C.debut ? C.debut : L.today();
  write('general', 'c.' + id, L.change(rule(id), t, patch)); refresh();
}
const refresh = () => { const y = scrollY; at && $('#deck') ? paint() : render(true); scrollTo(0, y); };
function ruleDay(id, n) {
  const g = G(id), t = L.today() < C.debut ? C.debut : L.today(), now = L.setting(rule(id), t).d ?? g.d ?? [1, 2, 3, 4, 5, 6, 7];
  const d = now.includes(n) ? now.filter(x => x !== n) : [...now, n].sort();
  if (!d.length) return toast('Garde au moins un jour, ou mets ce geste en pause.');
  setRule(id, { d }); info(id);
}
function routine() {
  const t = L.today() < C.debut ? C.debut : L.today(), isOff = g => L.setting(rule(g.id), t).off ?? !!g.off;
  const line = g => { const d = L.setting(rule(g.id), t).d ?? g.d; return `<li class="row plainrow"><button class="main" data-a="info" data-id="${g.id}"><span class="th">${obj(g.i)}</span><span><b>${esc(g.t)}</b><span>${isOff(g) ? esc(g.p || '') : d ? d.map(x => cap(DAYN[x - 1]).slice(0, 3)).join(', ') : g.c === 'semaine' ? 'Une fois par semaine' : g.c === 'mois' ? g.every ? 'Tous les 3 mois' : 'Une fois par mois' : 'Tous les jours'}</span></span>${NEXT}</button></li>`; };
  const off = C.gestes.filter(isOff);
  app.innerHTML = `${top('Ma routine', 'suivi')}<p class="intro soft">Touche un geste pour le mettre en pause ou changer ses jours. Ton historique ne change pas.</p>
  ${off.length ? `<section class="sec"><h2 class="big">En réserve</h2><p class="soft">Pas dans ta routine pour l'instant.</p><ul class="rows-g in">${off.map(line).join('')}</ul></section>` : ''}
  ${C.cartes.map(c => `<section class="sec"><h2 class="big">${c.t}</h2><ul class="rows-g in">${C.gestes.filter(g => g.c === c.id && !isOff(g)).map(line).join('')}</ul></section>`).join('')}`;
}

// ---------- Suivi ----------
const top = (t, back) => `<header class="plain">${back ? `<a class="back" href="#${back}" aria-label="Retour">${BACK}</a>` : ''}<h1>${t}</h1></header>`;
const TABS = [['suivi', 'Jours'], ['gestes', 'Gestes'], ['courbes', 'Courbes'], ['photos', 'Photos'], ['bilan', 'Bilan']];
const head = on => `${top('Suivi')}<nav class="seg" aria-label="Rubriques du suivi">${TABS.map(([h, t]) => `<a href="#${h}" ${h === on ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
let mon = null;   // mois affiché
const first = () => L.month(C.debut);
const curMonth = () => mon ?? (L.today() < C.debut ? first() : L.month(L.today()));
const monthNav = () => { const m = curMonth(); return `<div class="mnav"><button data-a="mon" data-n="-1" ${m <= first() ? 'disabled' : ''} aria-label="Mois d'avant">${BACK}</button><h2 class="big">${monthTxt(m)}</h2><button data-a="mon" data-n="1" ${m >= L.month(L.today()) ? 'disabled' : ''} aria-label="Mois d'après">${NEXT}</button></div>`; };
function suivi() {
  const t = L.today(), n = Math.max(0, no(t)); let kept = 0, best = 0, run = 0;
  for (let i = 0; i < n; i++) { if (L.held(score(L.add(C.debut, i)))) { kept++; best = Math.max(best, ++run); } else run = 0; }
  const m = curMonth(), f = m + '-01', len = L.gap(f, L.addMonth(m, 1) + '-01'), sk = L.streak(score, t, C.debut);
  const cells = Array.from({ length: len }, (_, i) => { const k = L.add(f, i), sc = k >= C.debut && k <= t ? score(k) : null; return `<button class="${dayClass(k, sc)}" data-a="day" data-d="${k}" ${sc ? '' : 'disabled'} aria-label="${dayLabel(k, sc)}">${fill(sc)}<span>${i + 1}</span></button>`; }).join('');
  app.innerHTML = `${head('suivi')}<section class="sec"><p class="huge">${n ? `${kept} sur ${n}` : 'Bientôt'}</p><p class="soft">${n ? `jour${kept > 1 ? 's' : ''} tenu${kept > 1 ? 's' : ''} depuis le ${dateTxt(C.debut, { day: 'numeric', month: 'long' })}. Une journée est tenue quand 80 % des gestes sont cochés.` : `Ton suivi commence le ${dateTxt(C.debut, { day: 'numeric', month: 'long' })}.`}</p>
    ${n ? `<p class="pair"><b>${s(sk, 'jour')}</b> de suite en ce moment, <b>${best}</b> au maximum</p>` : ''}</section>
  <section class="sec">${monthNav()}<div class="cal"><span>L</span><span>M</span><span>M</span><span>J</span><span>V</span><span>S</span><span>D</span>${'<i></i>'.repeat(L.dow(f) - 1)}${cells}</div>
    <p class="soft">Touche un jour pour le revoir ou le compléter.</p></section>
  <section class="sec"><div class="btns"><button data-a="go" data-h="routine">Régler ma routine</button></div></section>
  <section class="sec"><h2>Rien ne se perd</h2><p class="soft">Ton suivi est écrit deux fois dans ton téléphone, puis copié dans ton dossier privé en ligne.</p></section><div id="cloud">${cloudBox()}</div>
  <section class="sec"><p class="soft">${esc(C.avis)}</p></section>`;
}
function gestes() {
  const t = L.today(), n = Math.min(30, Math.max(0, no(t)));
  const line = g => {
    let d = 0, k = 0;
    for (let i = 0; i < n; i++) { const x = L.add(t, -i); if (due(g, x)) { d++; if (done(g, x)) k++; } }
    return d ? `<li class="reg"><button data-a="info" data-id="${g.id}"><span class="th">${obj(g.i)}</span><span><b>${esc(g.t)}</b><span class="gauge"><i style="transform:scaleX(${k / d})"></i></span></span><strong>${k}<small> sur ${d}</small></strong></button></li>` : '';
  };
  app.innerHTML = `${head('gestes')}${n ? `<p class="intro soft">${n < 30 ? `Depuis le ${dateTxt(C.debut)}` : 'Sur les 30 derniers jours'}. Un geste à la traîne ? C'est là que tu as le plus à gagner.</p>${DAILY.map(c => `<section class="sec"><h2 class="big">${C.cartes.find(x => x.id === c).t}</h2><ul class="regs">${C.gestes.filter(g => g.c === c && !g.opt).map(line).join('')}</ul></section>`).join('')}` : empty('Ta régularité, geste par geste, apparaîtra ici dès ton premier jour.')}`;
}
const empty = t => `<section class="sec"><p class="soft">${t}</p></section>`;
let curve = null;
function points(id) {
  const t = L.today(), out = [];
  if (id === '#duree') { const g = G(C.duree.geste), ds = []; for (let d = C.debut; d <= t; d = L.add(d, 1)) if (done(g, d)) ds.push(d); return L.spans(ds); }
  const g = G(id); for (let d = C.debut; d <= t; d = L.add(d, 1)) { const v = read(...L.slot(g, d)); if (typeof v === 'number') out.push({ date: d, v }); }
  return out;
}
function courbes() {
  const nums = C.gestes.filter(g => g.k === 'num'), opts = [...nums.map(g => [g.id, g.t]), ['#duree', C.duree.t]]; curve ??= nums.find(g => g.d)?.id || opts[0][0];
  const g = G(curve), u = g ? g.u : 'jours', all = points(curve), wk = L.weekly(all), pts = all.length > 60 ? wk : all, a = wk.at(-1), b = wk.at(-2), diff = a && b && Math.round((a.v - b.v) * 100) / 100;
  app.innerHTML = `${head('courbes')}<div class="chips" role="group" aria-label="Choisir la courbe">${opts.map(([k, t]) => `<button data-a="curve" data-k="${k}" aria-pressed="${k === curve}">${esc(t)}</button>`).join('')}</div>
  <section class="sec tight"><h2 class="big">${esc(opts.find(o => o[0] === curve)[1])}</h2>${pts.length ? `<p class="read" id="read"></p>${pts.length > 1 ? '<svg class="chart" id="chart" role="img" aria-label="Courbe, valeurs dans la liste dessous"></svg>' : ''}
    ${a ? `<p class="pair">Moyenne de la semaine : <b>${fmt(a.v)} ${esc(u)}</b>${b ? `, soit ${diff > 0 ? '+' : diff < 0 ? '−' : ''}${fmt(Math.abs(diff))} par rapport à la semaine d'avant` : ''}</p>` : ''}` : `<p class="soft">Rien de noté pour l'instant. ${g ? 'La courbe se dessine avec tes valeurs de chaque jour.' : 'Coche le geste deux fois pour voir la première durée.'}</p>`}
    ${(g ? g.h : C.duree.but) ? `<p class="soft gap">${esc(g ? g.h : C.duree.but)}</p>` : ''}</section>
  ${all.length ? `<section class="sec"><h2>Toutes les valeurs</h2><ul class="vals">${[...all].reverse().slice(0, 60).map(p => `<li><span>${dateTxt(p.date, { weekday: 'short', day: 'numeric', month: 'short' })}</span><b>${fmt(p.v)} ${esc(u)}</b></li>`).join('')}</ul></section>` : ''}`;
  if (pts.length > 1) chart($('#chart'), pts.map(p => ({ d: dateTxt(p.date), v: p.v, t: `${fmt(p.v)} ${esc(u)}` })));
  else if (pts.length) $('#read').innerHTML = `<b>${fmt(pts[0].v)} ${esc(u)}</b> ${dateTxt(pts[0].date)}`;
  $('.chips [aria-pressed=true]').scrollIntoView({ block: 'nearest', inline: 'center' });
}
// Courbe : on glisse le doigt dessus pour lire chaque valeur
function chart(svg, pts) {
  const W = svg.clientWidth, H = 190, vs = pts.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), px = 14, big = pts.length < 25;
  const x = i => px + i * (W - 2 * px) / (pts.length - 1), y = v => hi === lo ? 80 : 140 - (v - lo) / (hi - lo) * 116;
  const line = pts.map((p, i) => `${x(i)},${y(p.v)}`).join(' ');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<path d="M${line.replaceAll(' ', 'L')}L${x(pts.length - 1)},160L${px},160Z" fill="#2E5BFF" opacity=".28"/><line id="cur" y1="0" y2="160" stroke="#6b7280" stroke-width="2"/><polyline points="${line}" fill="none" stroke="#7F9CFF" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
  ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="${big ? 6 : 0}" fill="#7F9CFF" stroke="#000" stroke-width="3"/>`).join('')}<text x="0" y="184">${pts[0].d}</text><text x="${W}" y="184" text-anchor="end">${pts.at(-1).d}</text>`;
  const pick = i => {
    svg.querySelectorAll('circle').forEach((c, k) => { c.setAttribute('r', k === i ? 9 : big ? 6 : 0); c.setAttribute('fill', k === i ? '#fff' : '#7F9CFF'); });
    $('#cur').setAttribute('x1', x(i)); $('#cur').setAttribute('x2', x(i)); $('#read').innerHTML = `<b>${pts[i].t}</b> ${pts[i].d}`;
  };
  const near = ev => pick(Math.max(0, Math.min(pts.length - 1, Math.round((ev.clientX - svg.getBoundingClientRect().left - px) / (W - 2 * px) * (pts.length - 1)))));
  svg.addEventListener('pointerdown', ev => { svg.setPointerCapture(ev.pointerId); near(ev); });
  svg.addEventListener('pointermove', ev => { if (ev.pointerType === 'mouse' || svg.hasPointerCapture(ev.pointerId)) near(ev); });
  pick(pts.length - 1);
}

// ---------- Photos du mois ----------
const pics = new Map();
async function picture(id) {
  if (pics.has(id)) return pics.get(id);
  let src = await get(id, 'photos');
  if (!src && cloud.key) { src = await N.getPhoto(cloud.key, id).catch(() => null); if (src) put(id, src, 'photos'); }
  if (src) pics.set(id, src);
  return src;
}
const fillPics = () => $$('img[data-ph]').forEach(async i => { const src = await picture(i.dataset.ph); if (src) { i.src = src; i.classList.add('in'); } else i.closest('.shot, .duo')?.classList.add('lost'); });
let view = null, target = null;
function photosPage() {
  const m = curMonth(); view ??= C.vues[0].id;
  const all = photos().filter(p => p.v === view && !p.off).sort((a, b) => a.m.localeCompare(b.m) || a.id.localeCompare(b.id)), per = [...new Map(all.map(p => [p.m, p])).values()], a = per[0], b = per.at(-1), off = photos().filter(p => p.off);
  app.innerHTML = `${head('photos')}<section class="sec">${monthNav()}<p class="soft">${monthPhotos(m).length} sur ${C.vues.length}. Même lumière, même endroit, même distance.</p>
    <div class="shots">${C.vues.map(v => { const p = photoOf(v.id, m); return `<button class="shot" data-a="shot" data-v="${v.id}">${p ? `<img data-ph="${p.id}" alt="">` : `${v.art}<span class="add">${PLUS}</span>`}<b>${esc(v.t)}</b></button>`; }).join('')}</div></section>
  <section class="sec"><h2 class="big">Avant, après</h2><div class="chips" role="group" aria-label="Choisir la vue">${C.vues.map(v => `<button data-a="view" data-v="${v.id}" aria-pressed="${v.id === view}">${esc(v.t)}</button>`).join('')}</div>
    ${per.length > 1 ? `<div class="duo" id="duo"><img data-ph="${b.id}" alt="${esc(monthTxt(b.m))}"><img class="over" data-ph="${a.id}" alt="${esc(monthTxt(a.m))}"><i></i><span>${monthTxt(a.m)}</span><span>${monthTxt(b.m)}</span></div><p class="soft">Glisse le doigt sur la photo pour comparer.</p>` : '<p class="soft">Il faut deux mois de photos pour comparer.</p>'}</section>
  <section class="sec"><p class="soft">Tes photos sont réduites, gardées dans ton téléphone et copiées dans ton dossier GitHub privé.</p></section>
  ${off.length ? `<details class="box"><summary>Photos supprimées (${off.length})</summary><div>${off.map(p => `<div class="back-up"><span><b>${esc(C.vues.find(v => v.id === p.v)?.t)}</b><br><span class="soft">${monthTxt(p.m)}</span></span><button data-a="photo-back" data-id="${p.id}">Remettre</button></div>`).join('')}</div></details>` : ''}`;
  fillPics();
  const duo = $('#duo');
  if (duo) { const mv = ev => { const r = duo.getBoundingClientRect(); duo.style.setProperty('--x', Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width))); }; duo.addEventListener('pointerdown', ev => { duo.setPointerCapture(ev.pointerId); mv(ev); }); duo.addEventListener('pointermove', ev => { if (duo.hasPointerCapture(ev.pointerId)) mv(ev); }); }
}
function shot(v) {
  const p = photoOf(v, curMonth()); target = { v, m: curMonth() };
  if (!p) return $('#file').click();
  dlg.innerHTML = `<h2>${esc(C.vues.find(x => x.id === v).t)}</h2><p class="soft">${monthTxt(p.m)}</p><img class="zoom" data-ph="${p.id}" alt=""><div class="btns"><button class="go" data-a="close">Fermer</button><button data-a="retake">Refaire la photo</button><button class="danger" data-a="photo-off" data-id="${p.id}">Supprimer</button></div>`;
  dlg.showModal(); fillPics();
}
$('#file').addEventListener('change', async ev => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f || !target) return;
  try {
    const url = URL.createObjectURL(f), i = new Image(); i.src = url; await i.decode();   // la photo réduite perd aussi le lieu et l'heure
    const k = Math.min(1, 1280 / Math.max(i.naturalWidth, i.naturalHeight)), c = Object.assign(document.createElement('canvas'), { width: Math.round(i.naturalWidth * k), height: Math.round(i.naturalHeight * k) });
    c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    const id = `${target.m}-${target.v}-${Date.now().toString(36)}`;
    if (!await put(id, c.toDataURL('image/jpeg', .82), 'photos')) return toast("La photo n'a pas pu être enregistrée : mémoire pleine.");
    const old = photoOf(target.v, target.m); if (old) write('general', 'ph.' + old.id, { v: old.v, m: old.m, off: 1 });
    write('general', 'ph.' + id, { v: target.v, m: target.m });
    if (dlg.open) dlg.close(); photosPage(); toast(`Photo gardée : ${monthPhotos(target.m).length} sur ${C.vues.length}.`);
  } catch { toast('Cette image ne peut pas être lue. Essaie une autre photo.'); }
});
function photoSet(id, off) { const p = photos().find(p => p.id === id); write('general', 'ph.' + id, { v: p.v, m: p.m, ...(off && { off: 1 }) }); if (dlg.open) dlg.close(); photosPage(); toast(off ? 'Photo supprimée. Tu peux la remettre tout en bas.' : 'Photo remise.'); }

// ---------- Bilan du mois ----------
let ask = null;
function bilan() {
  const m = curMonth(), n = notesDone(m), prev = L.addMonth(m, -1), future = L.today() < C.debut;
  const cur = ask ?? C.notes.find(x => typeof read(m, 'N.' + x.id) !== 'number')?.id;
  const mean = id => { const p = points(id).filter(p => L.month(p.date) === m); return p.length ? fmt(Math.round(p.reduce((a, b) => a + b.v, 0) / p.length * 10) / 10) : null; };
  const auto = C.gestes.filter(g => g.k === 'num' && g.d).map(g => [g, mean(g.id)]);
  app.innerHTML = `${head('bilan')}<section class="sec">${monthNav()}<p class="soft">${future ? `Ton premier bilan sera à faire en ${monthTxt(m).toLowerCase()}.` : `${n} sur ${C.notes.length} notés. Touche une ligne pour la changer.`}</p>
    ${auto.some(a => a[1]) ? `<div class="means">${auto.map(([g, v]) => `<p><b>${v ?? '–'}<small> ${esc(g.u)}</small></b>${esc(g.t)}, moyenne</p>`).join('')}</div>` : ''}
    <ul class="notes">${C.notes.map(x => { const v = read(m, 'N.' + x.id), old = read(prev, 'N.' + x.id), on = !future && x.id === cur; return `<li class="${on ? 'on' : ''}"><button data-a="ask" data-id="${x.id}" aria-expanded="${on}"><span><b>${esc(x.t)}</b><span>${typeof old === 'number' ? `Le mois d'avant : ${old}` : x.haut ? '0 = à plat, 10 = en pleine forme' : '0 = aucun problème, 10 = très gênant'}</span></span><strong>${v ?? '–'}</strong></button>
      ${on ? `<div class="pad">${Array.from({ length: 11 }, (_, i) => `<button data-a="note" data-id="${x.id}" data-n="${i}" aria-pressed="${v === i}">${i}</button>`).join('')}</div>` : ''}</li>`; }).join('')}</ul></section>`;
}
function note(id, n) {
  const m = curMonth(); write(m, 'N.' + id, n); ask = null; const y = scrollY; bilan(); scrollTo(0, y);
  if (notesDone(m) === C.notes.length) toast(`Bilan complet : ${C.notes.length} notes sur ${C.notes.length}.`, { strong: true });
  else $('.notes .on')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'instant' : 'smooth' });
}

// ---------- Guide ----------
function guide() {
  const t = allBuy(), r = C.rdv.filter(x => rdvOf(x).date || rdvOf(x).ok).length, pl = C.plan.flatMap(p => p.items);
  const w = (h, art, b, p) => `<a class="wide" href="#${h}">${art}<div><b>${b}</b><span>${p}</span></div>${NEXT}</a>`;
  app.innerHTML = `${top('Guide')}<section class="warn"><h2>Urgence</h2><p>${esc(C.urgence)}</p><a class="go" href="tel:15">Appeler le 15</a></section>
  <section class="sec"><div class="wides">${w('achats', C.tuiles.achats, 'Mes achats', `${t.filter(bought).length} sur ${t.length} achetés`)}${w('rdv', C.tuiles.rdv, 'Mes rendez-vous', `${r} sur ${C.rdv.length} pris`)}${w('plan', C.tuiles.plan, 'Mes premiers mois', `${pl.filter(x => read('general', 'p.' + x.id) === 1).length} sur ${pl.length} faits`)}</div></section>
  <section class="sec"><h2 class="big">Par sujet</h2><div class="tiles">${C.pages.map(p => `<a href="#g-${p.id}">${p.art}<b>${esc(p.t)}</b></a>`).join('')}</div></section>
  <section class="sec"><p class="soft">${esc(C.avis)}</p></section>`;
}
function page(id) {
  const p = C.pages.find(p => p.id === id), l = C.gestes.filter(g => g.s === id);
  app.innerHTML = `<header class="solo">${p.art}<button class="back" data-a="back" aria-label="Retour">${BACK}</button></header><div class="read-me"><h1>${esc(p.t)}</h1>${p.long !== p.t ? `<p class="lead">${esc(p.long)}</p>` : ''}
    ${id === 'sante' ? '<a class="go" href="tel:15">Appeler le 15</a>' : ''}
    ${l.length ? `<h2>Dans ta routine</h2><ul class="rows-g in">${l.map(g => `<li class="row plainrow"><button class="main" data-a="info" data-id="${g.id}"><span class="th">${obj(g.i)}</span><span><b>${esc(g.t)}</b><span>${C.cartes.find(c => c.id === g.c).t}</span></span>${NEXT}</button></li>`).join('')}</ul>` : ''}
    ${p.html}<p class="soft gap">${esc(C.avis)}</p></div>`;
}
const PRIO = [['1', 'À acheter maintenant', 'Les indispensables.'], ['2', 'Plus tard ou si besoin', ''], ['Avis', "Après l'avis d'un professionnel", "Demande avant d'acheter."]];
function achats() {
  const all = allBuy(), n = all.filter(bought).length;
  app.innerHTML = `${top('Achats', 'guide')}<section class="sec tight"><p class="huge">${n} sur ${all.length}</p><p class="soft">achetés. Un produit est vide ? Décoche-le : il revient dans la liste.</p></section>
  ${PRIO.map(([k, t, p]) => { const l = all.filter(a => a.prio === k); return `<section class="sec"><h2 class="big">${t}</h2><p class="soft">${p ? p + ' ' : ''}${l.filter(bought).length} sur ${l.length}</p><ul class="rows-g in">${l.map(a => `<li class="row ${bought(a) ? 'ok' : ''} ${just === a.id ? 'pop' : ''}"><button class="main" data-a="buy" data-id="${a.id}" aria-pressed="${bought(a)}"><span><b>${esc(a.t)}</b><span>${esc(a.why)}</span><span>${esc(a.price)}</span></span><i class="tick">${CHECK}</i></button></li>`).join('')}</ul></section>`; }).join('')}
  <div class="read-me">${C.achatsFin}</div>`; just = null;
}
const rdvOf = x => read('general', 'r.' + x.id) || {};
function rdv() {
  const n = C.rdv.filter(x => rdvOf(x).date || rdvOf(x).ok).length;
  app.innerHTML = `${top('Rendez-vous', 'guide')}<section class="sec tight"><p class="huge">${n} sur ${C.rdv.length}</p><p class="soft">pris, dans l'ordre d'importance. Le jour venu, l'appli te le rappelle sur l'accueil.</p></section>
  ${C.rdv.map(x => { const r = rdvOf(x); return `<section class="card ${r.ok ? 'ok' : ''}"><h2>${esc(x.t)}</h2>${x.more ? `<p class="soft">${esc(x.more)}</p>` : ''}<p>${esc(x.why)}</p>${r.ok ? '' : `<p class="when">${r.date ? `Le ${dateTxt(r.date, { weekday: 'long', day: 'numeric', month: 'long' })}` : esc(x.when)}</p>`}
    ${x.tel && !r.ok ? `<a class="go" href="tel:${x.tel}">Appeler</a>` : ''}${r.ok ? '' : `<label for="r-${x.id}">Date du rendez-vous</label><input class="field" type="date" id="r-${x.id}" data-rdv="${x.id}" value="${r.date || ''}">`}
    <button data-a="rdv-ok" data-id="${x.id}">${r.ok ? 'Reprendre un rendez-vous' : "C'est fait"}</button></section>`; }).join('')}`;
}
function plan() {
  app.innerHTML = `${top('Premiers mois', 'guide')}<p class="intro soft">Les étapes du guide pour bien démarrer. Ensuite, ta routine continue sans date de fin.</p>
  ${C.plan.map(p => { const k = p.items.filter(x => read('general', 'p.' + x.id) === 1).length; return `<section class="sec"><h2 class="big">${esc(p.t)}</h2><p class="soft">${k} sur ${p.items.length}</p><ul class="rows-g in">${p.items.map(x => { const ok = read('general', 'p.' + x.id) === 1; return `<li class="row ${ok ? 'ok' : ''} ${just === x.id ? 'pop' : ''}"><button class="main" data-a="plan" data-id="${x.id}" aria-pressed="${ok}"><span><b>${esc(x.t)}</b></span><i class="tick">${CHECK}</i></button></li>`; }).join('')}</ul></section>`; }).join('')}`; just = null;
}

// ---------- Première ouverture ----------
let skip = false;
function welcome() {
  const ios = /iPhone|iPad/.test(navigator.userAgent), inApp = navigator.standalone || matchMedia('(display-mode:standalone)').matches;
  app.innerHTML = `<div class="hello"><img src="img/icone-192.png" alt="" width="96" height="96"><h1>Glow up</h1>${ios && !inApp && !skip
    ? `<p>Installe d'abord l'appli sur ton iPhone. Ensuite, ouvre-la depuis l'écran d'accueil.</p><ol class="how"><li>Appuie sur le bouton <b>Partager</b> de Safari (le carré avec une flèche).</li><li>Choisis <b>Sur l'écran d'accueil</b>, puis <b>Ajouter</b>.</li><li>Ferme Safari et ouvre <b>Glow up</b>.</li></ol><div class="btns"><button data-a="skip">Continuer sans installer</button></div>`
    : `<p>Ton programme est rangé dans ton dossier GitHub privé. Il faut une clé pour l'ouvrir, une seule fois. Elle sert aussi à sauvegarder ton suivi.</p>${keyForm}`}</div>`;
}

// ---------- Navigation et boutons ----------
let tt, undo = null;
function toast(t, { strong } = {}) {
  const el = $('#toast'), box = dlg.open ? dlg : document.body;
  if (el.parentNode !== box) box.append(el);
  undo = null; el.querySelector('button').hidden = true;
  el.querySelector('span').textContent = t; el.classList.toggle('strong', !!strong); el.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('on'), 2800);
}
function offerUndo(f) { undo = f; $('#toast button').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 5000); }
const go = h => { if (location.hash === '#' + h) render(); else location.hash = h; };
const PAGES = { suivi: [suivi, 'suivi'], gestes: [gestes, 'suivi'], courbes: [courbes, 'suivi'], photos: [photosPage, 'suivi'], bilan: [bilan, 'suivi'], routine: [routine, 'suivi'], guide: [guide, 'guide'], achats: [achats, 'guide'], rdv: [rdv, 'guide'], plan: [plan, 'guide'] };
let inside = 0;   // pages ouvertes dans l'appli, pour le bouton retour
function render(stay) {
  $('#tabs').hidden = !C;
  if (!C) return welcome();
  const h = location.hash.slice(1) || 'home', y = scrollY; let tab = 'home';
  if (stay !== true) { open = null; ask = null; }
  if (h.startsWith('g-') && C.pages.some(p => p.id === h.slice(2))) { page(h.slice(2)); tab = 'guide'; }
  else if (Object.hasOwn(PAGES, h)) { PAGES[h][0](); tab = PAGES[h][1]; }
  else home();
  $$('#tabs a').forEach(a => a.hash === '#' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  scrollTo(0, stay === true ? y : 0);
}
addEventListener('hashchange', () => { inside++; if (dlg.open) dlg.close(); if (!['photos', 'bilan', 'suivi'].includes(location.hash.slice(1))) mon = null; render(); });
document.addEventListener('submit', ev => { ev.preventDefault(); if (ev.target.id === 'cloud-f') cloudOn(); });
document.addEventListener('click', ev => {
  if (ev.target === dlg) return dlg.close();   // appui à côté de la fenêtre
  const home2 = ev.target.closest('#tabs a[href="#home"]');
  if (home2) { date = null; at = null; if (['', '#home'].includes(location.hash)) render(); }
  const sb = ev.target.closest('[data-step]'); if (sb) { if (ev.detail === 0) step(sb); return; }   // clavier
  const b = ev.target.closest('[data-a]'); if (!b) return;
  const { id, h, c, v, n } = b.dataset;
  ({
    tick() { tick(id); }, all() { tickAll(c); }, see() { see(c); }, info() { info(id); },
    'see-tick'() { dlg.close(); tick(id); }, 'see-num'() { dlg.close(); if (open !== id) $(`.ctl[data-id="${id}"]`)?.click(); },
    num() { if (early(shownDay())) return; open = open === id ? null : id; showList(); if (open) $('.panel').scrollIntoView({ block: 'nearest', behavior: calm() ? 'instant' : 'smooth' }); },
    'num-ok'() { noteNum(); }, 'num-no'() { noteNum(true); },
    day() { date = b.dataset.d && b.dataset.d !== L.today() ? b.dataset.d : null; at = null; go('home'); },
    'rule-d'() { ruleDay(id, +n); }, 'rule-off'() { setRule(id, { off: !!v }); dlg.close(); toast(v ? 'Geste en pause. Tu le retrouves dans Suivi, Régler ma routine.' : 'Geste ajouté à ta routine.'); },
    mon() { mon = L.addMonth(curMonth(), +n); render(true); }, curve() { curve = b.dataset.k; render(true); },
    shot() { shot(v); }, view() { view = v; render(true); }, retake() { $('#file').click(); }, 'photo-off'() { photoSet(id, true); }, 'photo-back'() { photoSet(id, false); },
    ask() { ask = id; const y = scrollY; bilan(); scrollTo(0, y); }, note() { note(id, +n); },
    buy() { const x = allBuy().find(a => a.id === id); write('general', 'a.' + id, bought(x) ? 0 : 1); just = bought(x) ? id : null; render(true); },
    plan() { const k = 'p.' + id, ok = read('general', k) === 1; write('general', k, ok ? 0 : 1); just = ok ? null : id; render(true); },
    'rdv-ok'() { const x = C.rdv.find(r => r.id === id), r = rdvOf(x); write('general', 'r.' + id, r.ok ? {} : { ...r, ok: 1 }); render(true); },
    cloud: askCloud, close() { dlg.close(); }, go() { if (dlg.open) dlg.close(); go(h); }, back() { inside ? history.back() : go('guide'); },
    skip() { skip = true; welcome(); }, undo() { const f = undo; $('#toast').classList.remove('on'); f?.(); },
  })[b.dataset.a]?.();
});
document.addEventListener('change', ev => { const { rdv: id } = ev.target.dataset; if (!id) return; write('general', 'r.' + id, ev.target.value ? { date: ev.target.value } : {}); render(true); if (ev.target.value) toast('Rendez-vous noté.'); });
document.addEventListener('focusin', ev => { if (ev.target.id === 'num') ev.target.select(); });
document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'num') noteNum(); });

render(); recover(); navigator.storage?.persist?.();
// Nouvelle version publiée : l'appli se recharge seule, jamais pendant une saisie
if ('serviceWorker' in navigator) {
  let old = !!navigator.serviceWorker.controller, fresh = false;
  const reload = () => { if (fresh && !open && !dlg.open && C) location.reload(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { fresh = old; old = true; reload(); });
  addEventListener('hashchange', reload);
  navigator.serviceWorker.register('sw.js').then(r => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); })).catch(() => {});
}
