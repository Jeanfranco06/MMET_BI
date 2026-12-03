export type EvaluationOpportunity = {
  id_oportunidad: number;
  id_asignacion: number;
  id_programa: number;
  id_instrumento: number;
  id_version_instrumento: number | null;
  codigo_instrumento: 'PSS-10' | 'PCL-5';
  momento: 'INICIAL' | 'FINAL';
  numero_version: string | null;
  estado: string;
  codigo_programa?: string;
  nombre_programa?: string;
  periodo_academico?: string;
  fecha_ventana_inicio: string;
  fecha_ventana_fin: string;
  hoy_lima?: string;
  id_evento_indice?: number | null;
  codigo_evento_local?: string | null;
  categoria_evento?: string | null;
  anio_ocurrencia_aprox?: number | null;
  puede_responder: boolean;
  codigo_bloqueo: string | null;
  motivo_bloqueo: string | null;
  inicial_historica: boolean;
};

export type EvaluationPair = { key: string; opportunities: EvaluationOpportunity[] };
export type EvaluationFilter = 'all' | 'pending' | 'completed';
export type EvaluationInstrumentFilter = 'all' | EvaluationOpportunity['codigo_instrumento'];
export type EvaluationProgram = { id_programa: number; questionnaires: EvaluationPair[] };
export const EVALUATION_PROGRAMS_PER_PAGE = 5;

export function groupEvaluationPairs(rows: EvaluationOpportunity[]): EvaluationPair[] {
  // Version belongs to each stage: historical rows have no version and must remain visible.
  const key = (op: EvaluationOpportunity) => JSON.stringify([
    op.id_asignacion, op.id_programa, op.id_instrumento, op.id_evento_indice ?? null,
  ]);
  const groups: Map<string, EvaluationOpportunity[]> = typeof Map.groupBy === 'function'
    ? Map.groupBy(rows, key)
    : new Map();
  // Baseline 2024 fallback for browsers predating Map.groupBy; no new dependency.
  if (typeof Map.groupBy !== 'function') {
    for (const op of rows) {
      const bucket = groups.get(key(op));
      if (bucket) bucket.push(op);
      else groups.set(key(op), [op]);
    }
  }
  return Array.from(groups, ([key, opportunities]) => ({ key, opportunities }));
}

export function filterEvaluationPairs(pairs: EvaluationPair[], filter: EvaluationFilter, instrument: EvaluationInstrumentFilter = 'all', period = '') {
  return pairs.filter(({ opportunities }) => (instrument === 'all' || opportunities[0]?.codigo_instrumento === instrument)
    && (!period || opportunities[0]?.periodo_academico === period)
    && (filter === 'all' || (filter === 'pending'
    ? opportunities.some(op => op.estado !== 'COMPLETADA')
    : opportunities.every(op => op.estado === 'COMPLETADA') && opportunities.length === 2)));
}

export function groupEvaluationPrograms(questionnaires: EvaluationPair[]): EvaluationProgram[] {
  const programs = new Map<number, EvaluationProgram>();
  for (const questionnaire of questionnaires) {
    const id = questionnaire.opportunities[0].id_programa;
    const program = programs.get(id);
    if (program) program.questionnaires.push(questionnaire);
    else programs.set(id, { id_programa: id, questionnaires: [questionnaire] });
  }
  return Array.from(programs.values());
}

export function evaluationProgramPeriods(opportunities: EvaluationOpportunity[]) {
  return Array.from(new Set(opportunities.map(op => op.periodo_academico)
    .filter((period): period is string => Boolean(period))))
    .sort((a, b) => b.localeCompare(a, 'es', { numeric: true }));
}

/** Paginate programs after filtering; all their visible instruments/events stay together. */
export function paginateEvaluationPrograms(programs: EvaluationProgram[], requestedPage: number) {
  const total = programs.length;
  const totalPages = Math.max(1, Math.ceil(total / EVALUATION_PROGRAMS_PER_PAGE));
  const page = Math.min(totalPages, Math.max(1, Math.trunc(requestedPage) || 1));
  const offset = (page - 1) * EVALUATION_PROGRAMS_PER_PAGE;
  return {
    programs: programs.slice(offset, offset + EVALUATION_PROGRAMS_PER_PAGE),
    page, totalPages, total,
    first: total ? offset + 1 : 0,
    last: Math.min(offset + EVALUATION_PROGRAMS_PER_PAGE, total),
  };
}

/** Calendar strings arrive as YYYY-MM-DD from Lima; avoid timezone conversions. */
export function evaluationDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}
