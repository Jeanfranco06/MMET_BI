-- Un estudiante puede cursar programas consecutivos; no participa en intervalos superpuestos.
CREATE OR REPLACE FUNCTION dbo.validar_participacion_unica() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  v_estudiante BIGINT;
BEGIN
  IF TG_TABLE_NAME = 'asignaciones' THEN
    v_estudiante := NEW.id_estudiante;
  ELSE
    SELECT id_estudiante INTO v_estudiante FROM dbo.asignaciones
    WHERE id_asignacion = CASE WHEN TG_OP='DELETE' THEN OLD.id_asignacion ELSE NEW.id_asignacion END;
  END IF;
  IF v_estudiante IS NULL THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('programa-estudiante:' || v_estudiante::TEXT, 0));
  IF EXISTS (
    WITH participaciones AS (
      SELECT a.id_asignacion, a.id_programa,
             GREATEST(a.fecha_inscripcion, LEAST(p.fecha_inicio,p.ventana_inicial_inicio)) AS inicio,
             GREATEST(p.fecha_cierre,p.ventana_final_fin) AS fin
      FROM dbo.asignaciones a INNER JOIN dbo.programas p USING(id_programa)
      WHERE a.id_estudiante=v_estudiante AND p.estado_programa<>'CANCELADO'
    ), cruces AS (
      SELECT a.id_asignacion AS primera, b.id_asignacion AS segunda,
             GREATEST(a.inicio,b.inicio) AS inicio, LEAST(a.fin,b.fin) AS fin
      FROM participaciones a INNER JOIN participaciones b
        ON a.id_programa<>b.id_programa AND a.id_asignacion<b.id_asignacion
    )
    SELECT 1 FROM cruces c
    CROSS JOIN LATERAL (
      SELECT c.inicio AS fecha
      UNION SELECT h.fecha_efectiva FROM dbo.historial_estados_asignacion h
        WHERE h.id_asignacion IN (c.primera,c.segunda) AND h.estado_registro='VIGENTE'
      UNION SELECT fecha_retiro FROM dbo.asignaciones WHERE id_asignacion IN(c.primera,c.segunda)
    ) puntos
    WHERE puntos.fecha BETWEEN c.inicio AND c.fin
      AND dbo.estado_asignacion_en_fecha(c.primera,puntos.fecha) IN ('INSCRITO','ACTIVO','COMPLETADO')
      AND dbo.estado_asignacion_en_fecha(c.segunda,puntos.fecha) IN ('INSCRITO','ACTIVO','COMPLETADO')
  ) THEN
    RAISE EXCEPTION 'El estudiante participa en programas con períodos superpuestos' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER participacion_unica
AFTER INSERT OR UPDATE ON dbo.asignaciones DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION dbo.validar_participacion_unica();

CREATE CONSTRAINT TRIGGER participacion_historial
AFTER INSERT OR UPDATE OR DELETE ON dbo.historial_estados_asignacion DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION dbo.validar_participacion_unica();
