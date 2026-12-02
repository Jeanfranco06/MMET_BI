-- Incremental OLTP (A02): auditoría de usuario y motivo en historial_estados_asignacion.
BEGIN;
ALTER TABLE dbo.historial_estados_asignacion
  ADD COLUMN IF NOT EXISTS id_usuario BIGINT NULL REFERENCES dbo.usuarios_sistema(id_usuario),
  ADD COLUMN IF NOT EXISTS motivo_detalle VARCHAR(500) NULL;
COMMIT;
