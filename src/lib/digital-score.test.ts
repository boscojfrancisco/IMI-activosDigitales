import assert from 'node:assert/strict';
import test from 'node:test';
import catalog from '../data/digital-index-catalog.json';
import { initialVariableStatus, isNewerObservation, scoreLevels } from './digital-score';

const initial = Object.fromEntries(catalog.map(variable => [variable.id, initialVariableStatus(variable.id)]));
const allActive = Object.fromEntries(catalog.map(variable => [variable.id, 'activa' as const]));

test('DT-07 weights sum to 100 with dimensions 58 and 42', () => {
  assert.equal(catalog.reduce((sum, variable) => sum + variable.points, 0), 100);
  assert.equal(catalog.filter(variable => variable.dimension === 'A').reduce((sum, variable) => sum + variable.points, 0), 58);
  assert.equal(catalog.filter(variable => variable.dimension === 'B').reduce((sum, variable) => sum + variable.points, 0), 42);
});

test('initial coverage excludes non-scoring variables and those under review', () => {
  const levels = Object.fromEntries(catalog.map(variable => [variable.id, 3]));
  const result = scoreLevels(levels, catalog, initial);
  assert.equal(result.maximoActivo, 70);
  assert.equal(result.total, 100);
  assert.equal(result.dimensionA, 100);
  assert.equal(result.dimensionB, 100);
});

test('B1, B4 and B6 never affect scores, even when active', () => {
  const levels = Object.fromEntries(catalog.map(variable => [variable.id, 0]));
  levels.A1 = 3;
  levels.A6 = 3;
  levels.B4 = 3;
  levels.B1 = 3;
  levels.B6 = 3;
  assert.equal(scoreLevels(levels, catalog, initial).total, 20 / 70 * 100);
  assert.equal(scoreLevels(levels, catalog, allActive).total, 24 / 77 * 100);
  assert.equal(scoreLevels(levels, catalog, allActive).maximoActivo, 77);
});

test('missing observations count as level zero without rounding intermediate results', () => {
  const result = scoreLevels({ B2: 1 }, catalog, initial);
  assert.equal(result.total, (6 / 3) / 70 * 100);
  assert.equal(result.dimensionB, (6 / 3) / 16 * 100);
  assert.equal(result.dimensionA, 0);
});

test('B1 remains observed without scoring and A6 contributes once active', () => {
  const levels = { B1: 2, A6: 3 };
  assert.equal(scoreLevels(levels, catalog, initial).total, 0);
  assert.equal(scoreLevels(levels, catalog, { ...initial, A6: 'activa' }).total, 4 / 74 * 100);
  assert.equal(catalog.find(variable => variable.id === 'B1')!.name, 'Trámite interno digital');
  assert.match(catalog.find(variable => variable.id === 'B3')!.levels['3'], /máxima autoridad/);
});

test('latest observation uses date, then visit source, then upload order', () => {
  const old = { id: 7, fechaObservacion: '2026-11-10', fuente: 'W' };
  assert.equal(isNewerObservation({ id: 8, fechaObservacion: '2026-11-11', fuente: 'S' }, old), true);
  assert.equal(isNewerObservation({ id: 6, fechaObservacion: '2026-11-10', fuente: 'V' }, old), true);
  assert.equal(isNewerObservation({ id: 9, fechaObservacion: '2026-11-10', fuente: 'S' }, old), true);
  assert.equal(isNewerObservation({ id: 10, fechaObservacion: '2026-11-09', fuente: 'V' }, old), false);
});
