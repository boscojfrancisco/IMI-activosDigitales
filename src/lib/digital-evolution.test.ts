import assert from 'node:assert/strict';
import test from 'node:test';
import catalog from '../data/digital-index-catalog.json';
import { buildOrganismEvolution, type EvolutionObservation } from './digital-evolution';
import { initialVariableStatus } from './digital-score';

const statuses = Object.fromEntries(catalog.map(variable => [variable.id, initialVariableStatus(variable.id)]));
const observation = (id: number, variableId: string, nivel: number, createdAt: string): EvolutionObservation => ({
  id, organismoId: 1, variableId, nivel, createdAt, fechaObservacion: createdAt.slice(0, 10), fuente: 'W'
});

test('reconstructs organism changes by local load date with one current scoring rule', () => {
  const rows = [
    observation(1, 'A1', 1, '2026-10-13T12:00:00Z'),
    observation(2, 'B1', 3, '2026-10-13T12:00:00Z'),
    observation(3, 'A1', 3, '2026-10-20T02:00:00Z'),
    observation(4, 'B1', 1, '2026-10-21T12:00:00Z')
  ];
  const [evolution] = buildOrganismEvolution(rows, catalog, statuses);
  assert.deepEqual(evolution.points.map(point => point.date), ['2026-10-13', '2026-10-19', '2026-10-21']);
  assert.equal(evolution.points[0].total, (20 / 3) / 70 * 100);
  assert.equal(evolution.points[1].total, 20 / 70 * 100);
  assert.equal(evolution.points[2].total, evolution.points[1].total);
  assert.deepEqual(evolution.points[1].changes, [{ variableId: 'A1', before: 1, after: 3 }]);
  assert.deepEqual(evolution.points[2].changes, [{ variableId: 'B1', before: 3, after: 1 }]);
});
