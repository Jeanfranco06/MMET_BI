/** La secuencia acredita un resultado vigente válido, nunca un borrador. */
export function disponibilidadEvaluacion(op: any) {
  let codigo_bloqueo: string | null = null;
  let motivo_bloqueo: string | null = null;
  const completed = Boolean(op.completed || op.estado === 'COMPLETADA');
  if (!completed) {
    if (op.momento === 'FINAL' && !op.id_resultado_inicial) {
      codigo_bloqueo = 'INICIAL_PENDIENTE';
      motivo_bloqueo = op.id_oportunidad_inicial
        ? 'Completa y envía la evaluación inicial de este programa antes de responder la final.'
        : 'Falta asignar la evaluación inicial de este instrumento en el programa. Comunícate con coordinación.';
    } else if (op.momento === 'FINAL' && op.version_inicial != null && op.version_inicial !== op.id_version_instrumento) {
      codigo_bloqueo = 'VERSION_DISTINTA';
      motivo_bloqueo = 'Las versiones inicial y final son distintas. Solicita a coordinación que revise las evaluaciones de este programa.';
    } else if (op.estado_contenido !== 'PUBLICADO') {
      codigo_bloqueo = 'CONTENIDO_NO_DISPONIBLE';
      motivo_bloqueo = 'El formulario aún no está habilitado. Comunícate con coordinación.';
    } else if (op.hoy_lima < op.fecha_ventana_inicio) {
      codigo_bloqueo = 'PROGRAMADA';
      motivo_bloqueo = `Podrás responder desde el ${op.fecha_ventana_inicio}.`;
    }
  }
  return {
    ...op,
    puede_responder: !completed && !codigo_bloqueo,
    codigo_bloqueo,
    motivo_bloqueo,
    // Los registros anteriores sin versión acreditan la secuencia, no la comparabilidad del instrumento.
    inicial_historica: op.momento === 'FINAL' && Boolean(op.id_resultado_inicial) && op.version_inicial == null,
  };
}

export const parejaInicialJoin = `
 LEFT JOIN dbo.oportunidades_evaluacion ini ON op.momento='FINAL'
   AND ini.id_estudiante=op.id_estudiante AND ini.id_asignacion=op.id_asignacion
   AND ini.id_programa=op.id_programa AND ini.id_instrumento=op.id_instrumento
   AND ini.codigo_instrumento=op.codigo_instrumento
   AND ini.id_evento_indice IS NOT DISTINCT FROM op.id_evento_indice
   AND ini.momento='INICIAL' AND ini.aplicable=1
 LEFT JOIN dbo.resultados_evaluacion ri ON ri.id_oportunidad=ini.id_oportunidad
   AND ri.es_vigente=1 AND ri.estado_validez='VALIDO'`;

export const parejaInicialCampos = `ini.id_oportunidad AS id_oportunidad_inicial,
 ini.id_version_instrumento AS version_inicial,ri.id_resultado AS id_resultado_inicial`;
