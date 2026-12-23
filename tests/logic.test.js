import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';
const S = '2027-01-01';
test('dates : jours, semaines, mois, changement d\'heure, année bissextile', () => {
  assert.equal(L.dow(S), 5); assert.equal(L.monday(S), '2026-12-28'); assert.equal(L.add('2028-02-28', 1), '2028-02-29');
  assert.equal(L.gap(S, '2027-03-31'), 89); assert.equal(L.gap('2027-03-27', '2027-03-29'), 2);
  assert.equal(L.addMonth('2027-01', -1), '2026-12'); assert.equal(L.monthGap('2026-12', '2027-02'), 2);
});
test('la journée finit à 4 h du matin', () => {
  assert.equal(L.today(new Date(2027, 0, 13, 0, 30)), '2027-01-12'); assert.equal(L.today(new Date(2027, 0, 13, 4, 1)), '2027-01-13');
});
test('gestes : jours, départ, fin, réserve, tous les 3 mois', () => {
  const on = (g, d, c) => L.due(g, d, S, c);
  assert.ok(!on({}, '2026-12-31')); assert.ok(on({}, S)); assert.ok(on({}, '2040-06-01'));
  const acide = { d: [2, 5], from: 15 };
  assert.ok(!on(acide, '2027-01-12')); assert.ok(on(acide, '2027-01-15')); assert.ok(!on(acide, '2027-01-16')); assert.ok(on(acide, '2027-01-19'));
  assert.ok(on({ to: 90 }, '2027-03-31')); assert.ok(!on({ to: 90 }, '2027-04-01'));
  assert.ok(!on({ off: 1 }, S)); assert.ok(on({ off: 1 }, S, [{ from: S, off: false }]));
  const b = { every: 3 }; assert.ok(!on(b, '2027-01-20')); assert.ok(!on(b, '2027-03-01')); assert.ok(on(b, '2027-04-01')); assert.ok(on(b, '2028-01-01'));
});
test('un réglage ne réécrit pas le passé', () => {
  let c = L.change(undefined, '2027-02-01', { off: true });
  assert.ok(L.due({}, '2027-01-31', S, c)); assert.ok(!L.due({}, '2027-02-01', S, c));
  c = L.change(c, '2027-02-10', { off: false, d: [1] });
  assert.ok(!L.due({}, '2027-02-09', S, c)); assert.ok(L.due({}, '2027-02-15', S, c)); assert.ok(!L.due({}, '2027-02-16', S, c));
  assert.equal(L.change(c, '2027-02-10', { d: [2] }).length, 2);
});
test('texte qui change avec les jours', () => {
  const g = { var: [[1, 'a'], [5, 'b'], [13, 'c']] };
  assert.deepEqual([1, 4, 5, 12, 13, 900].map(n => L.variant(g, n)), ['a', 'a', 'b', 'b', 'c', 'c']); assert.equal(L.variant({ p: 'x' }, 3), 'x');
});
test('rangement des cases', () => {
  assert.deepEqual(L.slot({ id: 'a', c: 'soir' }, S), ['2027-01', '01.a']);
  assert.deepEqual(L.slot({ id: 'a', c: 'semaine' }, S), ['2026-12', 'S28.a']); assert.deepEqual(L.slot({ id: 'a', c: 'semaine' }, '2027-01-03'), ['2026-12', 'S28.a']);
  assert.deepEqual(L.slot({ id: 'a', c: 'mois' }, S), ['2027-01', 'M.a']);
});
test('fusion : la plus récente gagne, dans les deux sens', () => {
  const a = { x: [1, 5], y: [0, 9] }, b = { x: [0, 7], z: [1, 1] }, r = { x: [0, 7], y: [0, 9], z: [1, 1] };
  assert.deepEqual(L.mergeDoc(a, b), r); assert.deepEqual(L.mergeDoc(b, a), r);
  assert.deepEqual(L.mergeDoc({ x: [1, 5] }, { x: [0, 5] }), L.mergeDoc({ x: [0, 5] }, { x: [1, 5] }));
});
test('jours de suite', () => {
  const ok = { done: 8, total: 10 }, ko = { done: 7, total: 10 }, m = { '2027-01-03': ok, '2027-01-04': ok };
  const f = d => m[d] || ko;
  assert.equal(L.streak(f, '2027-01-04', S), 2); assert.equal(L.streak(f, '2027-01-05', S), 2); assert.equal(L.streak(f, '2027-01-06', S), 0);
  assert.ok(!L.held({ done: 0, total: 0 }));
});
test('moyennes, durées et nombres', () => {
  assert.deepEqual(L.weekly([{ date: '2027-01-04', v: 70 }, { date: '2027-01-06', v: 71 }, { date: '2027-01-11', v: 69.5 }]), [{ date: '2027-01-04', v: 70.5 }, { date: '2027-01-11', v: 69.5 }]);
  assert.deepEqual(L.spans(['2027-01-01', '2027-01-07', '2027-01-15']).map(x => x.v), [6, 8]);
  assert.equal(L.parseNum('70,4'), 70.4); assert.equal(L.parseNum('-1'), null); assert.equal(L.parseNum(''), null); assert.equal(L.fmt(70.4), '70,4');
  assert.ok(L.isDone({ k: 'num' }, 0)); assert.ok(!L.isDone({ k: 'num' }, null)); assert.ok(!L.isDone({}, 0));
});
test('fichiers abîmés refusés', () => {
  assert.equal(L.readDoc('[]'), null); assert.equal(L.readDoc('{"a":1}'), null); assert.deepEqual(L.readDoc('{"a":[1,2]}'), { a: [1, 2] }); assert.equal(L.readContent('{"app":"glow"}'), null);
});
