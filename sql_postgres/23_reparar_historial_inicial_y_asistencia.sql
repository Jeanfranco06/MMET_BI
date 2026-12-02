-- Incremental OLTP: garantiza evento inicial INSCRITO aunque existan otros eventos y exige ses_fecha >= fecha_inscripcion incluso para RETIRO_BAJA.
BEGIN;

-- Backfill seguro: si una asignación tiene otros eventos (ej. RETIRADO) pero carece de su evento inicial respaldado por fecha_inscripcion, se inserta.
INSERT INTO dbo.historial_estados_asignacion (id_asignacion, estado_anterior, estado_nuevo, fecha_efectiva, motivo_codigo)
SELECT a.id_asignacion, NULL, 'INSCRITO', a.fecha_inscripcion, 'CARGA_INICIAL_RESPALDADA'
FROM dbo.asignaciones a
WHERE NOT EXISTS (
  SELECT 1
  FROM dbo.historial_estados_asignacion h
  WHERE h.id_asignacion = a.id_asignacion
    AND h.estado_registro = 'VIGENTE'
    AND h.estado_nuevo IN ('INSCRITO', 'ACTIVO')
    AND h.fecha_efectiva <= a.fecha_inscripcion
);

-- Exige fecha_sesion >= fecha_inscripcion para TODA marca en asistencias (incluyendo RETIRO_BAJA).
CREATE OR REPLACE FUNCTION dbo.validar_asistencia() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  ses_estado text;
  ses_fecha date;
  asig_inscripcion date;
  estado_en_sesion text;
BEGIN
  SELECT estado_sesion, fecha_sesion INTO STRICT ses_estado, ses_fecha
  FROM dbo.sesiones WHERE id_sesion = NEW.id_sesion;

  SELECT fecha_inscripcion INTO STRICT asig_inscripcion
  FROM dbo.asignaciones WHERE id_asignacion = NEW.id_asignacion;

  IF ses_fecha < asig_inscripcion THEN
    RAISE EXCEPTION 'La sesión (%) es anterior a la inscripción (%).', ses_fecha, asig_inscripcion USING ERRCODE = '23514';
  END IF;

  IF NEW.estado_asistencia IN ('ASISTIO', 'INASISTENCIA') THEN
    IF ses_estado <> 'REALIZADA' THEN
      RAISE EXCEPTION 'Solo una sesión realizada admite asistencias o inasistencias.' USING ERRCODE = '23514';
    END IF;
    estado_en_sesion := dbo.estado_asignacion_en_fecha(NEW.id_asignacion, ses_fecha);
    IF estado_en_sesion = 'RETIRADO' THEN
      RAISE EXCEPTION 'El estudiante estuvo retirado en la fecha de la sesión (%); no admite asistencia.', ses_fecha USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.registrado_en := OLD.registrado_en;
    NEW.actualizado_en := clock_timestamp();
  END IF;
  RETURN NEW;
END $$;

COMMIT;
