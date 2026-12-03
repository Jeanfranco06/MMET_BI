type EventEnrollment = { estado_asignacion: string; estado_programa: string; es_programa_actual: boolean };

/** A new event must belong to an existing, enabled program enrollment. */
export function eventProgramEnrollments<T extends EventEnrollment>(rows: T[]): T[] {
  return rows.filter(row => row.es_programa_actual && ['INSCRITO', 'ACTIVO'].includes(row.estado_asignacion)
    && ['PLANIFICADO', 'ACTIVO'].includes(row.estado_programa));
}
