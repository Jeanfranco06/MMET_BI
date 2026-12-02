-- Incremental DM (A08): habilita SCD Tipo 2 en DimEstudiante, DimPrograma y DimEventoIndice
-- para que cambios actuales de atributos no reclasifiquen hechos históricos.
BEGIN;

ALTER TABLE dm.DimEstudiante
  ADD COLUMN IF NOT EXISTS fecha_vigencia_desde DATE NOT NULL DEFAULT '1900-01-01',
  ADD COLUMN IF NOT EXISTS fecha_vigencia_hasta DATE NULL,
  ADD COLUMN IF NOT EXISTS es_actual SMALLINT NOT NULL DEFAULT 1;

ALTER TABLE dm.DimEstudiante DROP CONSTRAINT IF EXISTS uq_dim_est_id;
ALTER TABLE dm.DimEstudiante DROP CONSTRAINT IF EXISTS uq_dim_est_codigo;
CREATE UNIQUE INDEX IF NOT EXISTS uq_dim_est_id_actual ON dm.DimEstudiante (id_estudiante) WHERE es_actual = 1;
CREATE UNIQUE INDEX IF NOT EXISTS uq_dim_est_codigo_actual ON dm.DimEstudiante (codigo_estudiante) WHERE es_actual = 1;
CREATE INDEX IF NOT EXISTS ix_dim_est_vigencia ON dm.DimEstudiante (id_estudiante, fecha_vigencia_desde DESC, sk_estudiante DESC);

ALTER TABLE dm.DimPrograma
  ADD COLUMN IF NOT EXISTS fecha_vigencia_desde DATE NOT NULL DEFAULT '1900-01-01',
  ADD COLUMN IF NOT EXISTS fecha_vigencia_hasta DATE NULL,
  ADD COLUMN IF NOT EXISTS es_actual SMALLINT NOT NULL DEFAULT 1;

ALTER TABLE dm.DimPrograma DROP CONSTRAINT IF EXISTS uq_dim_prog_id;
ALTER TABLE dm.DimPrograma DROP CONSTRAINT IF EXISTS uq_dim_prog_codigo;
CREATE UNIQUE INDEX IF NOT EXISTS uq_dim_prog_id_actual ON dm.DimPrograma (id_programa) WHERE es_actual = 1;
CREATE UNIQUE INDEX IF NOT EXISTS uq_dim_prog_codigo_actual ON dm.DimPrograma (codigo_programa) WHERE es_actual = 1;
CREATE INDEX IF NOT EXISTS ix_dim_prog_vigencia ON dm.DimPrograma (id_programa, fecha_vigencia_desde DESC, sk_programa DESC);

ALTER TABLE dm.DimEventoIndice
  ADD COLUMN IF NOT EXISTS fecha_vigencia_desde DATE NOT NULL DEFAULT '1900-01-01',
  ADD COLUMN IF NOT EXISTS fecha_vigencia_hasta DATE NULL,
  ADD COLUMN IF NOT EXISTS es_actual SMALLINT NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_dim_evt_id_actual
  ON dm.DimEventoIndice (id_evento_indice)
  WHERE es_actual = 1 AND id_evento_indice IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_dim_evt_vigencia ON dm.DimEventoIndice (id_evento_indice, fecha_vigencia_desde DESC, sk_evento_indice DESC);

COMMIT;
