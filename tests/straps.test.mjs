// Straps: con straps, el ejercicio no suma agarre (antebrazo); los ejercicios propios pueden sumar agarre
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { S, migrate, SCHEMA, mergeSettings } from '../js/state.js';
import { periodVolume, workoutVolume, gripOf, hasGrip, lastStraps, musclesText, getEx } from '../js/derived.js';
import { today } from '../js/util.js';

function reset() {
  Object.assign(S, migrate({}, SCHEMA));
  S.settings = mergeSettings({});
  S.ui = { tab: 'hoy', date: today(), more: {} };
  S.sheets = [];
}
const sets = (n) => Array.from({ length: n }, () => ({ kg: 60, reps: 10, t: 'n', done: true }));

test('con straps el jalón no suma antebrazo; sin straps, un cuarto por serie', () => {
  reset();
  S.workouts.a = { id: 'a', date: '2026-12-01', exercises: [{ exId: 'x-jalon-pecho', sets: sets(4) }] };
  S.workouts.b = { id: 'b', date: '2026-12-02', exercises: [{ exId: 'x-jalon-pecho', sets: sets(4), straps: true }] };
  const v = periodVolume('2026-12-01', '2026-12-02');
  assert.equal(v.vol.antebrazo, 1); // solo las 4 series sin straps × 0,25
  assert.equal(v.vol.dorsal, 8); // el dorsal cuenta igual
  assert.equal(workoutVolume(S.workouts.b).vol.antebrazo || 0, 0);
  assert.equal(workoutVolume(S.workouts.a).vol.antebrazo, 1);
  assert.ok(workoutVolume(S.workouts.a).tonInd.antebrazo > 0);
  assert.equal(workoutVolume(S.workouts.b).tonInd.antebrazo || 0, 0);
  assert.ok(!musclesText(getEx('x-jalon-pecho'), S.workouts.b.exercises[0]).includes('agarre'));
});

test('un ejercicio propio con «Trabaja el agarre» suma antebrazo y admite straps', () => {
  reset();
  S.exercises['u-pull'] = { id: 'u-pull', name: 'Pull-down', primary: ['dorsal'], secondary: ['biceps'], builtin: false, grip: ['antebrazo'] };
  S.exercises['u-press'] = { id: 'u-press', name: 'Press', primary: ['pecho'], secondary: [], builtin: false };
  assert.deepEqual(gripOf('u-pull', getEx('u-pull')), ['antebrazo']);
  assert.equal(hasGrip('u-pull'), true);
  assert.equal(hasGrip('u-press'), false);
  S.workouts.a = { id: 'a', date: '2026-12-01', exercises: [{ exId: 'u-pull', sets: sets(2) }] };
  assert.equal(periodVolume('2026-12-01', '2026-12-01').vol.antebrazo, 0.5);
});

test('un ejercicio de la app editado puede dejar de sumar agarre', () => {
  reset();
  assert.equal(hasGrip('x-remo-barra'), true);
  S.exercises['x-remo-barra'] = { ...getEx('x-remo-barra'), grip: [] };
  assert.equal(hasGrip('x-remo-barra'), false);
});

test('la casilla sale como la última vez que se hizo el ejercicio', () => {
  reset();
  assert.equal(lastStraps('x-jalon-pecho'), false);
  S.workouts.a = { id: 'a', date: '2026-12-01', exercises: [{ exId: 'x-jalon-pecho', sets: sets(1), straps: true }] };
  assert.equal(lastStraps('x-jalon-pecho'), true);
  S.workouts.b = { id: 'b', date: '2026-12-03', exercises: [{ exId: 'x-jalon-pecho', sets: sets(1) }] };
  assert.equal(lastStraps('x-jalon-pecho'), false);
});
