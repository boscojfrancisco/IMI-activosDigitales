import { isNewerObservation, scoreLevels, type ScoredVariable, type VariableStatus } from './digital-score';

export type EvolutionObservation = {
  id: number;
  organismoId: number;
  variableId: string;
  nivel: number;
  fuente: string;
  fechaObservacion: string;
  createdAt: string;
  notas?: string | null;
};

export type EvolutionPoint = {
  date: string;
  total: number;
  dimensionA: number;
  dimensionB: number;
  records: number;
  migrated: number;
  changes: Array<{ variableId: string; before: number | null; after: number }>;
  updatedVariables: string[];
};

export type OrganismEvolution = { organismoId: number; points: EvolutionPoint[] };

const argentinaDay = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit'
});

function loadDay(createdAt: string): string | null {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return null;
  const parts = Object.fromEntries(argentinaDay.formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function buildOrganismEvolution(
  observations: readonly EvolutionObservation[],
  variables: readonly ScoredVariable[],
  statuses: Record<string, VariableStatus>,
  fromDate = '2026-10-01'
): OrganismEvolution[] {
  const byOrganism = new Map<number, EvolutionObservation[]>();
  for (const observation of observations) {
    if (!loadDay(observation.createdAt)) continue;
    const group = byOrganism.get(observation.organismoId) ?? [];
    group.push(observation);
    byOrganism.set(observation.organismoId, group);
  }

  return [...byOrganism].map(([organismoId, rows]) => {
    rows.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id - b.id);
    const latest: Record<string, EvolutionObservation> = {};
    const points: EvolutionPoint[] = [];
    for (let index = 0; index < rows.length;) {
      const date = loadDay(rows[index].createdAt)!;
      const previousLevels = Object.fromEntries(Object.entries(latest).map(([id, item]) => [id, item.nivel]));
      const updatedVariables = new Set<string>();
      let records = 0;
      let migrated = 0;
      while (index < rows.length && loadDay(rows[index].createdAt) === date) {
        const item = rows[index++];
        records++;
        if (item.notas?.includes('[base monitor anterior]')) migrated++;
        updatedVariables.add(item.variableId);
        if (isNewerObservation(item, latest[item.variableId])) latest[item.variableId] = item;
      }
      if (date < fromDate) continue;
      const levels = Object.fromEntries(variables.map(variable => [variable.id, latest[variable.id]?.nivel ?? 0]));
      const score = scoreLevels(levels, variables, statuses);
      const changes = [...updatedVariables].flatMap(variableId => {
        const before = previousLevels[variableId] ?? null;
        const after = latest[variableId]?.nivel;
        return after !== undefined && before !== after ? [{ variableId, before, after }] : [];
      });
      points.push({ date, total: score.total, dimensionA: score.dimensionA, dimensionB: score.dimensionB, records, migrated, changes, updatedVariables: [...updatedVariables] });
    }
    return { organismoId, points };
  }).filter(item => item.points.length > 0).sort((a, b) => a.organismoId - b.organismoId);
}
