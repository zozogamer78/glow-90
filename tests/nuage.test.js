import test from 'node:test';
import assert from 'node:assert/strict';
import { sync, getPhoto, validKey } from '../nuage.js';
import { hub } from './faux-github.js';
const C = { app: 'glow', debut: '2027-01-01', cartes: [], gestes: [], pages: [], achats: [], rdv: [], plan: [], notes: [], vues: [], x: 'é ≈' };
const me = (docs = {}, o = {}) => ({ docs, shas: {}, dirty: {}, photos: [], readPhoto: async () => null, ...o });
const kind = k => e => e.kind === k;

test('téléphone vide : tout revient, rien n\'est écrit', async () => {
  const g = hub({ 'contenu.json': C, 'suivi/general.json': { a: [1, 5] }, 'suivi/2027-01.json': { '01.x': [1, 9] } });
  const r = await sync('k', me(), g.http);
  assert.deepEqual(r.docs, { general: { a: [1, 5] }, '2027-01': { '01.x': [1, 9] } });
  assert.equal(JSON.parse(r.content.text).x, 'é ≈'); assert.equal(g.puts, 0);
});
test('la case la plus récente gagne, des deux côtés', async () => {
  const g = hub({ 'suivi/m.json': { a: [1, 5], b: [1, 9], vieux: [1, 1] } });
  const r = await sync('k', me({ m: { a: [0, 7], b: [0, 2], neuf: [1, 3] } }), g.http);
  const all = { a: [0, 7], b: [1, 9], neuf: [1, 3], vieux: [1, 1] };
  assert.deepEqual(r.docs.m, all); assert.deepEqual(g.json('suivi/m.json'), all);
});
test('rien de neuf : rien lu, rien écrit', async () => {
  const g = hub({ 'contenu.json': C, 'suivi/m.json': { a: [1, 5] } });
  const r = await sync('k', me({ m: { a: [1, 5] } }), g.http); assert.equal(g.puts, 0);
  g.reads = 0; await sync('k', me({ m: { a: [1, 5] } }, { shas: r.shas, contentSha: r.content.sha }), g.http);
  assert.equal(g.reads, 0); assert.equal(g.puts, 0);
});
test('nouveau mois : le fichier est créé', async () => {
  const g = hub({}); await sync('k', me({ '2027-02': { a: [1, 5] } }), g.http); assert.deepEqual(g.json('suivi/2027-02.json'), { a: [1, 5] });
});
test('copie changée pendant l\'envoi : on recommence sans rien perdre', async () => {
  const g = hub({ 'suivi/m.json': { a: [1, 1] } }, { race: g => { g.f['suivi/m.json'] = Buffer.from('{"a":[1,1],"c":[1,4]}').toString('base64'); } });
  await sync('k', me({ m: { b: [1, 2] } }), g.http); assert.deepEqual(Object.keys(g.json('suivi/m.json')), ['a', 'b', 'c']);
});
test('photo envoyée une fois, puis retrouvée', async () => {
  const g = hub({}), m = me({}, { photos: ['p1', 'perdue'], readPhoto: async i => i === 'p1' ? 'data:image/jpeg;base64,QUJD' : null });
  await sync('k', m, g.http); await sync('k', m, g.http); assert.equal(g.puts, 1);
  assert.equal(await getPhoto('k', 'p1', g.http), 'data:image/jpeg;base64,QUJD'); assert.equal(await getPhoto('k', 'perdue', g.http), null);
});
test('pannes : bonne explication et copie intacte', async () => {
  const m = me({ m: { b: [1, 2] } }), f = { 'suivi/m.json': { a: [1, 1] } };
  await assert.rejects(sync('k', m, hub(f, { off: true }).http), kind('reseau'));
  await assert.rejects(sync('k', m, hub(f, { status: 401 }).http), kind('cle'));
  await assert.rejects(sync('k', m, hub(f, { status: 404 }).http), kind('acces'));
  await assert.rejects(sync('k', m, hub(f, { status: 503 }).http), kind('github'));
  await assert.rejects(sync('k', m, hub(f, { readOnly: true }).http), kind('acces'));
  const g = hub({ 'suivi/m.json': 'abîmé' }); await assert.rejects(sync('k', m, g.http), kind('fichier')); assert.equal(g.puts, 0);
  await assert.rejects(sync('k', me(), hub({ 'contenu.json': '{}' }).http), kind('fichier'));
});
test('seulement les clés limitées', () => {
  assert.ok(validKey('github_pat_' + 'A1b2_'.repeat(8))); assert.ok(!validKey('ghp_' + 'a'.repeat(36))); assert.ok(!validKey(''));
});
