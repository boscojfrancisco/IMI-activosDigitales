import { useMemo, useState } from 'react';
import catalog from '../data/digital-index-catalog.json';
import { buildOrganismEvolution, type EvolutionObservation } from '../lib/digital-evolution';
import type { VariableStatus } from '../lib/digital-score';

const formatScore = (value: number) => value.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const formatDate = (date: string) => date.split('-').reverse().join('/');
const variableNames = Object.fromEntries(catalog.map(variable => [variable.id, variable.name]));

export default function OrganismEvolutionPanel({ observations, organismNames, organismActive, statuses }: {
  observations: EvolutionObservation[];
  organismNames: Record<number, string>;
  organismActive: Record<number, boolean>;
  statuses: Record<string, VariableStatus>;
}) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filter, setFilter] = useState('');
  const evolutions = useMemo(() => buildOrganismEvolution(observations, catalog, statuses), [observations, statuses]);
  const summaries = useMemo(() => evolutions.map(item => {
    const first = item.points[0];
    const last = item.points[item.points.length - 1];
    return { ...item, name: organismNames[item.organismoId] ?? `Organismo ${item.organismoId}`, active: organismActive[item.organismoId] !== false, first, last, delta: last.total - first.total };
  }).sort((a, b) => b.delta - a.delta || a.name.localeCompare(b.name, 'es')), [evolutions, organismNames, organismActive]);
  const visible = summaries.filter(item => item.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const selected = visible.find(item => item.organismoId === selectedId) ?? visible[0];

  return <section className="rounded-2xl border border-blue-200 bg-blue-50/30 p-4 dark:border-blue-900 dark:bg-blue-950/10">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h4 className="font-bold text-slate-900 dark:text-slate-100">Evolución de los organismos desde octubre de 2026</h4>
        <p className="mt-1 max-w-4xl text-xs leading-relaxed text-slate-600 dark:text-slate-300">Reconstruida según la fecha de carga de las observaciones. Todos los puntajes se calculan con la metodología vigente para que sean comparables; son una reconstrucción, no cortes oficiales. La carga migrada del monitor anterior es provisoria: una suba puede reflejar datos anteriores recién cargados, no una mejora ocurrida ese día.</p></div>
      <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-blue-800 dark:bg-slate-900 dark:text-blue-200">{summaries.length} organismos con historial</span>
    </div>
    <label className="mt-4 block max-w-sm text-xs font-semibold text-slate-600 dark:text-slate-300">Buscar organismo<input type="search" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Nombre del organismo" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
    {!selected ? <p className="mt-4 text-sm text-slate-500">{summaries.length ? 'No hay organismos que coincidan con la búsqueda.' : 'No hay observaciones cargadas desde octubre.'}</p> : <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="max-h-[440px] overflow-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full min-w-[520px] text-left text-xs"><thead className="sticky top-0 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-200"><tr><th className="p-2">Organismo</th><th className="p-2 text-right">Primera carga</th><th className="p-2 text-right">Actual</th><th className="p-2 text-right">Variación</th></tr></thead>
          <tbody>{visible.map(item => <tr key={item.organismoId} className={`border-t border-slate-100 dark:border-slate-800 ${selected.organismoId === item.organismoId ? 'bg-blue-50 dark:bg-blue-950/30' : ''}`}><td className="p-2"><button type="button" onClick={() => setSelectedId(item.organismoId)} className="text-left font-semibold text-blue-800 hover:underline dark:text-blue-200">{item.name}{!item.active&&<span className="ml-1 text-slate-500">(retirado)</span>}</button></td><td className="p-2 text-right" title={formatDate(item.first.date)}>{formatScore(item.first.total)}</td><td className="p-2 text-right">{formatScore(item.last.total)}</td><td className={`p-2 text-right font-bold ${item.delta > 0 ? 'text-emerald-700 dark:text-emerald-300' : item.delta < 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500'}`}>{item.delta > 0 ? '+' : ''}{formatScore(item.delta)}</td></tr>)}</tbody></table>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <h5 className="font-bold">{selected.name}{!selected.active&&<span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-600 dark:bg-slate-800 dark:text-slate-300">Fuera del padrón vigente</span>}</h5>
        <p className="mt-1 text-xs text-slate-500">{formatDate(selected.first.date)} → {formatDate(selected.last.date)} · {selected.points.length} fechas con cargas · {formatScore(selected.first.total)} → {formatScore(selected.last.total)} puntos</p>
        <div className="mt-3 max-h-[380px] space-y-2 overflow-auto">{[...selected.points].reverse().map((point, reverseIndex) => {
          const index = selected.points.length - 1 - reverseIndex;
          const previous = selected.points[index - 1];
          const delta = previous ? point.total - previous.total : null;
          return <div key={point.date} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2"><strong>{formatDate(point.date)}{index === 0 ? ' · Primera carga' : ''}</strong><span className="font-bold">{formatScore(point.total)} / 100 {delta !== null && <span className={delta > 0 ? 'text-emerald-700 dark:text-emerald-300' : delta < 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500'}>({delta > 0 ? '+' : ''}{formatScore(delta)})</span>}</span></div>
            <p className="mt-1 text-slate-500">A: {formatScore(point.dimensionA)} · B: {formatScore(point.dimensionB)} · {point.records} observaciones cargadas{point.migrated > 0 ? ` · ${point.migrated} migradas` : ''}</p>
            <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-200">{point.changes.length ? point.changes.map(change => `${change.variableId} ${variableNames[change.variableId] ?? ''}: ${change.before === null ? 'S/O' : `N${change.before}`} → N${change.after}`).join(' · ') : `${point.updatedVariables.join(', ')}: datos actualizados sin cambio de nivel`}</p>
          </div>;
        })}</div>
      </div>
    </div>}
  </section>;
}
