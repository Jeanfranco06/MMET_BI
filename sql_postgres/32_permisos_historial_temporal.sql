BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmet_oltp_app') THEN
  GRANT SELECT ON dbo.historial_estados_asignacion,dbo.historial_estados_sesion,dbo.historial_asistencias TO mmet_oltp_app;
  GRANT UPDATE ON dbo.historial_estados_asignacion TO mmet_oltp_app;
 END IF;
END $$;
CREATE OR REPLACE FUNCTION dbo.estado_asignacion_en_fecha(p_id_asignacion BIGINT, p_fecha DATE)
RETURNS VARCHAR(20) LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_estado VARCHAR(20);
  v_insc DATE;
  v_ret DATE;
  v_est_actual VARCHAR(20);
BEGIN
  SELECT h.estado_nuevo INTO v_estado
  FROM dbo.historial_estados_asignacion h
  WHERE h.id_asignacion = p_id_asignacion
    AND h.estado_registro = 'VIGENTE'
    AND h.fecha_efectiva <= p_fecha
  ORDER BY h.fecha_efectiva DESC, CASE WHEN h.estado_nuevo='INSCRITO' THEN 0 ELSE 1 END DESC, h.id_historial_asignacion DESC
  LIMIT 1;

  IF v_estado IS NOT NULL THEN
    RETURN v_estado;
  END IF;

  SELECT fecha_inscripcion, fecha_retiro, estado_asignacion
  INTO v_insc, v_ret, v_est_actual
  FROM dbo.asignaciones
  WHERE id_asignacion = p_id_asignacion;

  IF v_insc IS NULL OR p_fecha < v_insc THEN
    RETURN 'NO_INSCRITO';
  END IF;
  IF v_ret IS NOT NULL AND p_fecha >= v_ret THEN
    RETURN 'RETIRADO';
  END IF;
  RETURN 'INSCRITO';
END $$;


COMMIT;
