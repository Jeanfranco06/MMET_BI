-- Incremental OLTP (A02/A03): valida pertenencia temporal de asistencia respecto de inscripción y retiro.
BEGIN;
CREATE OR REPLACE FUNCTION dbo.validar_asistencia() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  ses_estado text;
  ses_fecha date;
  asig_estado text;
  asig_inscripcion date;
  asig_retiro date;
BEGIN
  SELECT estado_sesion, fecha_sesion INTO STRICT ses_estado, ses_fecha
  FROM dbo.sesiones WHERE id_sesion = NEW.id_sesion;

  SELECT estado_asignacion, fecha_inscripcion, fecha_retiro INTO STRICT asig_estado, asig_inscripcion, asig_retiro
  FROM dbo.asignaciones WHERE id_asignacion = NEW.id_asignacion;

  IF NEW.estado_asistencia IN ('ASISTIO', 'INASISTENCIA') THEN
    IF ses_estado <> 'REALIZADA' THEN
      RAISE EXCEPTION 'Solo una sesión realizada admite asistencias o inasistencias.' USING ERRCODE = '23514';
    END IF;
    IF ses_fecha < asig_inscripcion THEN
      RAISE EXCEPTION 'La sesión (%) es anterior a la inscripción (%).', ses_fecha, asig_inscripcion USING ERRCODE = '23514';
    END IF;
    IF asig_estado = 'RETIRADO' AND asig_retiro IS NOT NULL AND ses_fecha > asig_retiro THEN
      RAISE EXCEPTION 'El estudiante se retiró el %; no admite asistencia posterior sin reincorporación.', asig_retiro USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.registrado_en := OLD.registrado_en;
    NEW.actualizado_en := clock_timestamp();
  END IF;
  RETURN NEW;
END $$;
COMMIT;
