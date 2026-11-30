// Días estimados: el informe los cuenta y los señala (la copia se prueba en el navegador).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { S } = await import('../js/state.js');
const D = await import('../js/derived.js');

const food = (kcal) => ({ id: 'x' + kcal, meal: 'comida', name: 'Arroz', qty: 100, unit: 'g', n: { kcal, p: 10, c: 50, f: 5 } });

test('el informe cuenta y señala los días estimados', () => {
  S.days = { '2026-11-20': { entries: [food(2000)] }, '2026-11-21': { entries: [food(2100)], est: true } };
  S.workouts = {}; S.activities = {}; S.weights = {}; S.measures = {};
  const r = D.periodReport('2026-11-20', '2026-11-21');
  assert.equal(r.kcal.n, 2);
  assert.equal(r.kcal.est, 1);
  assert.equal(r.days.find((x) => x.d === '2026-11-21').est, true);
  assert.equal(r.days.find((x) => x.d === '2026-11-20').est, false);
});
