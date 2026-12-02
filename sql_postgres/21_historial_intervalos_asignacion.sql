-- Incremental OLTP: historial de estados de asignación como fuente de verdad temporal por fecha.
BEGIN;

ALTER TABLE dbo.historial_estados_asignacion
  ADD COLUMN IF NOT EXISTS estado_registro VARCHAR(20) NOT NULL DEFAULT 'VIGENTE',
  ADD COLUMN IF NOT EXISTS anulado_en TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS anulado_por BIGINT NULL REFERENCES dbo.usuarios_sistema(id_usuario),
  ADD COLUMN IF NOT EXISTS motivo_anulacion VARCHAR(500) NULL;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_hasig_estado_registro'
  ) THEN
    ALTER TABLE dbo.historial_estados_asignacion
      ADD CONSTRAINT chk_hasig_estado_registro CHECK (estado_registro IN ('VIGENTE', 'ANULADO'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_hasig_asig_fecha_vigente
  ON dbo.historial_estados_asignacion (id_asignacion, fecha_efectiva DESC, id_historial_asignacion DESC)
  WHERE estado_registro = 'VIGENTE';

-- Backfill seguro: solo reconstruye hechos respaldados por fecha_inscripcion y fecha_retiro existentes.
INSERT INTO dbo.historial_estados_asignacion (id_asignacion, estado_anterior, estado_nuevo, fecha_efectiva, motivo_codigo)
SELECT a.id_asignacion, NULL, 'INSCRITO', a.fecha_inscripcion, 'CARGA_INICIAL_RESPALDADA'
FROM dbo.asignaciones a
WHERE NOT EXISTS (
  SELECT 1 FROM dbo.historial_estados_asignacion h WHERE h.id_asignacion = a.id_asignacion
);

INSERT INTO dbo.historial_estados_asignacion (id_asignacion, estado_anterior, estado_nuevo, fecha_efectiva, motivo_codigo)
SELECT a.id_asignacion, 'INSCRITO', 'RETIRADO', a.fecha_retiro, COALESCE(a.motivo_retiro_codigo, 'RETIRO_RESPALDADO')
FROM dbo.asignaciones a
WHERE a.fecha_retiro IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM dbo.historial_estados_asignacion h
    WHERE h.id_asignacion = a.id_asignacion
      AND h.estado_nuevo = 'RETIRADO'
      AND h.estado_registro = 'VIGENTE'
  );

-- Regla única OLTP: estado de una inscripción en una fecha determinada.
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
  ORDER BY h.fecha_efectiva DESC, h.id_historial_asignacion DESC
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
  RETURN v_est_actual;
END $$;

-- Reforzar validar_asistencia usando estado_asignacion_en_fecha (bloquea asistencias durante cualquier retiro histórico o vigente).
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

  IF NEW.estado_asistencia IN ('ASISTIO', 'INASISTENCIA') THEN
    IF ses_estado <> 'REALIZADA' THEN
      RAISE EXCEPTION 'Solo una sesión realizada admite asistencias o inasistencias.' USING ERRCODE = '23514';
    END IF;
    IF ses_fecha < asig_inscripcion THEN
      RAISE EXCEPTION 'La sesión (%) es anterior a la inscripción (%).', ses_fecha, asig_inscripcion USING ERRCODE = '23514';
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
