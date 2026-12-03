-- Evita agotar max_locks_per_transaction durante el poblamiento sintético
-- inicial. La validación de períodos solapados se mantiene sin cambios.
-- En operación normal continúa el bloqueo independiente por estudiante.
CREATE OR REPLACE FUNCTION dbo.validar_participacion_unica() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  v_estudiante BIGINT;
  v_asignaciones BIGINT;
BEGIN
  IF TG_TABLE_NAME = 'asignaciones' THEN
    v_estudiante := NEW.id_estudiante;
  ELSE
    SELECT id_estudiante INTO v_estudiante FROM dbo.asignaciones
    WHERE id_asignacion = CASE WHEN TG_OP='DELETE' THEN OLD.id_asignacion ELSE NEW.id_asignacion END;
  END IF;
  IF v_estudiante IS NULL THEN RETURN NULL; END IF;
  IF current_setting('mmet.seed_bulk',true)='on' THEN
    -- db:demo solo se ejecuta en una instalación vacía, sin sesiones de usuarios.
    PERFORM pg_advisory_xact_lock(hashtextextended('mmet-seed-bulk',0));
    INSERT INTO pg_temp.seed_validated_students(id_estudiante)
    VALUES(v_estudiante) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT count(*) INTO v_asignaciones FROM dbo.asignaciones WHERE id_estudiante=v_estudiante;
    IF v_asignaciones<2 THEN RETURN NULL; END IF;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended('programa-estudiante:' || v_estudiante::TEXT, 0));
  END IF;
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
