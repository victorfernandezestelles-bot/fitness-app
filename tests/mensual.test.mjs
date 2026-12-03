// Registro mensual: pasos por semanas, series directas e indirectas, entrenos y peso
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { S, migrate, SCHEMA, mergeSettings } from '../js/state.js';
import { monthReport, monthEnd, addMonths } from '../js/derived.js';
import { today } from '../js/util.js';

const near = (a, b, tol = 0.001) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);
function reset() {
  Object.assign(S, migrate({}, SCHEMA));
  S.settings = mergeSettings({});
  S.ui = { tab: 'hoy', date: today(), more: {} };
  S.sheets = [];
}

test('meses: último día (bisiesto incluido) y pasar de año', () => {
  assert.equal(monthEnd('2026-11'), '2026-11-30');
  assert.equal(monthEnd('2028-02'), '2028-02-29');
  assert.equal(monthEnd('2026-12'), '2026-12-31');
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
});

test('registro de un mes pasado: pasos, series, entrenos y peso', () => {
  reset();
  S.settings.goals = { ...S.settings.goals, steps: 10000 };
  // Noviembre 2026 empieza en domingo: la primera semana es solo el día 1
  S.days['2026-11-01'] = { entries: [], steps: 12000 };
  S.days['2026-11-02'] = { entries: [], steps: 8000 };
  S.days['2026-11-08'] = { entries: [], steps: 10000 };
  S.days['2026-10-31'] = { entries: [], steps: 50000 }; // otro mes
  S.days['2026-11-30'] = { entries: [], steps: 4000 };
  // Press banca: pecho principal; tríceps y hombro anterior secundarios
  S.workouts.a = { id: 'a', date: '2026-11-03', start: '2026-11-03T10:00:00Z', end: '2026-11-03T11:00:00Z', gym: 'g1', name: 'Pecho',
    exercises: [{ exId: 'x-press-banca', sets: [{ kg: 40, reps: 10, t: 'w', done: true }, { kg: 80, reps: 8, t: 'n', done: true }, { kg: 80, reps: 7, t: 'n', done: true }] }] };
  S.workouts.b = { id: 'b', date: '2026-11-20', start: '2026-11-20T10:00:00Z', end: '2026-11-20T10:30:00Z', gym: 'g2',
    exercises: [{ exId: 'x-press-banca', sets: [{ kg: 80, reps: 8, t: 'n', done: true }] }] };
  S.workouts.c = { id: 'c', date: '2026-12-01', exercises: [{ exId: 'x-press-banca', sets: [{ kg: 80, reps: 8, t: 'n', done: true }] }] };
  S.weights = { '2026-10-28': 91, '2026-11-02': 90, '2026-11-15': 89, '2026-11-29': 88 };

  const r = monthReport('2026-11');
  assert.equal(r.days, 30);
  assert.equal(r.running, false);
  // Pasos
  assert.equal(r.steps.total, 34000);
  assert.equal(r.steps.n, 4);
  assert.equal(r.steps.avg, 8500);
  assert.equal(r.steps.hit, 2);
  assert.deepEqual(r.steps.best, { d: '2026-11-01', v: 12000 });
  assert.equal(r.steps.weeks.length, 6);
  assert.deepEqual(r.steps.weeks[0], { mon: '2026-10-26', from: '2026-11-01', to: '2026-11-01', total: 12000, n: 1 });
  assert.equal(r.steps.weeks[1].from, '2026-11-02');
  assert.equal(r.steps.weeks[1].to, '2026-11-08');
  assert.equal(r.steps.weeks[1].total, 18000);
  assert.deepEqual(r.steps.weeks[5], { mon: '2026-11-30', from: '2026-11-30', to: '2026-11-30', total: 4000, n: 1 });
  // Series: sin calentamiento; diciembre fuera
  assert.equal(r.sets.total, 3);
  const pecho = r.sets.muscles.find((m) => m.k === 'pecho');
  const triceps = r.sets.muscles.find((m) => m.k === 'triceps');
  assert.equal(pecho.d, 3); assert.equal(pecho.i, 0);
  assert.equal(triceps.d, 0); assert.equal(triceps.i, 3);
  near(pecho.wk, (3 * 7) / 30);
  near(triceps.wk, (1.5 * 7) / 30);
  assert.equal(r.sets.muscles[0].k, 'pecho');
  // Entrenos
  assert.equal(r.workouts.n, 2);
  assert.deepEqual(r.workouts.list.map((w) => w.id), ['a', 'b']);
  assert.equal(r.workouts.minutes, 90);
  assert.equal(r.workouts.gyms.length, 2);
  // Peso: medias de 7 días en el primer y el último pesaje del mes
  assert.equal(r.weight.n, 3);
  near(r.weight.start, 90.5); // 28/10 y 2/11
  near(r.weight.end, 88);
  near(r.weight.change, -2.5);
  assert.equal(r.weight.min, 88);
  assert.equal(r.weight.max, 90);
});

test('mes vacío y mes futuro no fallan', () => {
  reset();
  const r = monthReport('2026-02');
  assert.equal(r.steps.total, 0);
  assert.equal(r.steps.avg, null);
  assert.equal(r.workouts.n, 0);
  assert.equal(r.weight.change, null);
  const f = monthReport(addMonths(today().slice(0, 7), 2));
  assert.equal(f.days, 0);
  assert.equal(f.steps.weeks.length, 0);
});
