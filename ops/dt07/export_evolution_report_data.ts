import fs from 'node:fs';
import path from 'node:path';
import catalog from '../../src/data/digital-index-catalog.json';
import { buildOrganismEvolution, type EvolutionObservation } from '../../src/lib/digital-evolution';
import type { VariableStatus } from '../../src/lib/digital-score';

const base = 'https://appimi.corrientes.gob.ar/imi-activos/api';
const output = process.argv[2] ?? 'tmp/pdfs/evolution-data.json';

async function get<T>(endpoint: string): Promise<T> {
  const response = await fetch(base + endpoint, { cache: 'no-store' });
  if (!response.ok) throw new Error(`${endpoint}: HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

const [organisms, observations, statusRows, cuts] = await Promise.all([
  get<Array<{id:number;nombre:string;tipo:string}>>('/organismos'),
  get<EvolutionObservation[]>('/digital-index/observations'),
  get<Array<{variableId:string;estado:VariableStatus}>>('/digital-index/variable-status'),
  get<unknown[]>('/digital-index/cuts')
]);
const statuses = Object.fromEntries(statusRows.map(row => [row.variableId, row.estado]));
if (statusRows.length !== catalog.length) throw new Error('El estado de las variables está incompleto.');
const nameById = Object.fromEntries(organisms.map(org => [org.id, org.nombre]));
const typeById = Object.fromEntries(organisms.map(org => [org.id, org.tipo]));
const evolutions = buildOrganismEvolution(observations, catalog, statuses);
const historical = evolutions.map(item => {
  const points = item.points;
  const first = points[0];
  const last = points[points.length - 1];
  return {
    id: item.organismoId,
    name: nameById[item.organismoId] ?? `Organismo ${item.organismoId}`,
    type: typeById[item.organismoId] ?? 'Sin tipo',
    retired: nameById[item.organismoId] === 'Lotería Correntina',
    first: first.total,
    current: last.total,
    delta: last.total - first.total,
    firstDate: first.date,
    lastDate: last.date,
    points
  };
}).sort((a, b) => b.delta - a.delta || a.name.localeCompare(b.name, 'es'));
const proposedActive = historical.filter(item => !item.retired);
const historicalAverage = historical.reduce((sum, item) => sum + item.current, 0) / historical.length;
const proposedAverage = proposedActive.reduce((sum, item) => sum + item.current, 0) / (proposedActive.length + 2);

const dates = [...new Set(evolutions.flatMap(item => item.points.map(point => point.date)))].sort();
const provincialTimeline = dates.map(date => {
  const scores = evolutions.map(item => [...item.points].reverse().find(point => point.date <= date)?.total ?? 0);
  return { date, average: scores.reduce((sum, score) => sum + score, 0) / historical.length, organismsWithData: evolutions.filter(item => item.points.some(point => point.date <= date)).length };
});

const report = {
  generatedAt: new Date().toISOString(),
  method: 'DT-07-R1 (propuesta local)',
  source: base,
  totalObservations: observations.length,
  migratedObservations: observations.filter(item => item.notas?.includes('[base monitor anterior]')).length,
  officialCuts: cuts.length,
  firstLoadDate: dates[0],
  lastLoadDate: dates[dates.length - 1],
  historicalOrganisms: historical.length,
  proposedActiveOrganisms: proposedActive.length + 2,
  proposedNew: ['Jefatura de Policía', 'Ministerio de Ciencia y Tecnología'],
  proposedRetired: 'Lotería Correntina',
  historicalAverage,
  proposedAverage,
  statuses,
  variableNames: Object.fromEntries(catalog.map(variable => [variable.id, variable.name])),
  provincialTimeline,
  organisms: historical
};

fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(report, null, 2), 'utf8');
console.log(`Datos del informe: ${output} (${observations.length} observaciones, ${historical.length} organismos con historial)`);
