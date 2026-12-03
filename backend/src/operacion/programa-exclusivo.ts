import { ConflictException } from '@nestjs/common';
import { DatabaseTransaction } from '../database/database.service';

// Serializa inscripciones y reincorporaciones, incluso para programas distintos.
export async function bloquearParticipacion(tx: DatabaseTransaction, idEstudiante: number) {
  await tx.client.query("SELECT pg_advisory_xact_lock(hashtextextended('programa-estudiante:' || $1::text, 0))", [idEstudiante]);
}

export async function comprobarProgramaDisponible(
  tx: DatabaseTransaction, idEstudiante: number, idPrograma: number, fecha: string,
) {
  const conflict = (await tx.client.query(`
    WITH destino AS (
      SELECT GREATEST($3::date, LEAST(fecha_inicio, ventana_inicial_inicio)) AS inicio,
             GREATEST(fecha_cierre, ventana_final_fin) AS fin
      FROM dbo.programas WHERE id_programa=$2
    ), cruces AS (
      SELECT a.id_asignacion, a.fecha_inscripcion, a.fecha_retiro, p.codigo_programa,
        GREATEST(a.fecha_inscripcion, LEAST(p.fecha_inicio,p.ventana_inicial_inicio), d.inicio) AS inicio,
        LEAST(GREATEST(p.fecha_cierre,p.ventana_final_fin), d.fin) AS fin
      FROM dbo.asignaciones a JOIN dbo.programas p USING(id_programa) CROSS JOIN destino d
      WHERE a.id_estudiante=$1 AND a.id_programa<>$2 AND p.estado_programa<>'CANCELADO'
    )
    SELECT c.codigo_programa, to_char(punto.fecha,'YYYY-MM-DD') AS fecha_conflicto
    FROM cruces c
    CROSS JOIN LATERAL (
      -- El estado solo cambia en estas fechas: no hace falta recorrer cada día.
      SELECT c.inicio AS fecha UNION SELECT c.fecha_inscripcion UNION SELECT c.fecha_retiro
      UNION SELECT h.fecha_efectiva FROM dbo.historial_estados_asignacion h
        WHERE h.id_asignacion=c.id_asignacion AND h.estado_registro='VIGENTE'
    ) punto
    WHERE c.inicio<=c.fin AND punto.fecha BETWEEN c.inicio AND c.fin
      AND dbo.estado_asignacion_en_fecha(c.id_asignacion,punto.fecha) IN ('INSCRITO','ACTIVO','COMPLETADO')
    ORDER BY punto.fecha, c.id_asignacion LIMIT 1
  `, [idEstudiante, idPrograma, fecha])).rows[0];
  if (conflict) {
    throw new ConflictException(`El estudiante ya participa en el programa ${conflict.codigo_programa} durante el período solicitado (coincidencia: ${conflict.fecha_conflicto}). Solo puede participar en un programa a la vez. Finalice o registre el retiro efectivo de la participación anterior, o elija un período sin superposición.`);
  }
}
