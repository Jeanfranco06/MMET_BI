'use client';

import { useEffect, useId, useState } from 'react';
import { api, type FiltrosResponse } from '@/lib/api';
import { emptyProgramSelection, normalizeProgramSelection, practiceLabel, type ProgramSelection } from '@/lib/program-practice';

export function useProgramPracticeFilters(corte: string, semestre: string) {
  const context = `${corte}|${semestre}`;
  const [selection, setSelection] = useState({ context, ...emptyProgramSelection });
  const [catalog, setCatalog] = useState<{ corte: string; data: FiltrosResponse } | null>(null);
  const [failure, setFailure] = useState<{ corte: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setSelection({ context, ...emptyProgramSelection });
  }, [context]);

  useEffect(() => {
    let active = true;
    setCatalog(null);
    setFailure(null);
    api.getFiltros(corte).then(data => {
      if (active) setCatalog({ corte, data });
    }).catch(e => {
      if (active) setFailure({ corte, message: e.message || 'No se pudieron cargar los programas del corte.' });
    });
    return () => { active = false; };
  }, [corte, attempt]);

  const ready = catalog?.corte === corte;
  const data = ready ? catalog.data : null;
  const programs = (data?.programas || []).filter(p => !semestre || p.periodo_academico === semestre);
  const current = normalizeProgramSelection(programs, semestre, selection.context === context ? selection : emptyProgramSelection);
  const change = (next: ProgramSelection) => setSelection({ context, ...next });
  return {
    idPrograma: current.programa, idPractica: current.practica,
    setIdPrograma: (programa: string) => change(normalizeProgramSelection(programs, semestre, { ...current, programa })),
    setIdPractica: (practica: string) => change({ programa: '', practica }),
    reset: () => change(emptyProgramSelection), ready,
    error: failure?.corte === corte ? failure.message : null,
    reload: () => setAttempt(a => a + 1),
    data,
    programs: programs.filter(p => !current.practica || String(p.codigo_intervencion) === current.practica),
    loading: !ready && failure?.corte !== corte,
  };
}

export function ProgramPracticeFilters({ filters }: { filters: ReturnType<typeof useProgramPracticeFilters> }) {
  const id = useId();
  const selectedProgram = filters.programs.find(p => String(p.id_programa) === filters.idPrograma);
  const selectedPractice = filters.data?.intervenciones.find(p => String(p.codigo_intervencion) === filters.idPractica);
  const style = 'w-full min-h-12 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600 disabled:bg-slate-100 disabled:text-slate-600';
  return <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:col-span-2">
    <div>
      <label htmlFor={`${id}-program`} className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">Programa</label>
      <select id={`${id}-program`} name="id_programa" value={filters.idPrograma} disabled={!filters.ready} title={selectedProgram?.codigo_programa}
        aria-describedby={`${id}-help`} onChange={e => filters.setIdPrograma(e.target.value)} className={style}>
        <option value="">Todos los programas</option>
        {filters.programs.map(p => <option key={p.id_programa} value={String(p.id_programa)}
          disabled={p.codigo_intervencion == null}>
          {p.codigo_programa}{p.codigo_intervencion == null ? ' · Sin clasificación disponible en este corte' : ''}
        </option>)}
      </select>
    </div>
    <div>
      <label htmlFor={`${id}-practice`} className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">Intervención del programa</label>
      <select id={`${id}-practice`} name="grupo_intervencion" value={filters.idPractica} disabled={!filters.ready || !!filters.idPrograma} title={selectedPractice ? practiceLabel(selectedPractice) : undefined}
        aria-describedby={`${id}-help`} onChange={e => filters.setIdPractica(e.target.value)} className={style}>
        <option value="">Todas las intervenciones del programa</option>
        {(filters.data?.intervenciones || []).map(p => <option key={p.codigo_intervencion} value={String(p.codigo_intervencion)}>{practiceLabel(p)}</option>)}
      </select>
      <p id={`${id}-help`} className="mt-1 text-[11px] text-slate-600" role="status">
        {filters.loading ? 'Consultando clasificación del corte…' : filters.idPrograma
          ? `${selectedPractice ? practiceLabel(selectedPractice) : ''}. Definida por el programa; selecciona Todos los programas para cambiarla.`
          : 'Agrupa programas por técnica única o combinación de técnicas (MIXTO).'}
      </p>
      {filters.error && <div role="alert" className="mt-1 text-xs text-rose-700">{filters.error} <button type="button" onClick={filters.reload} className="underline">Reintentar</button></div>}
    </div>
  </div>;
}
