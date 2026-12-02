-- Caso legado: una evaluación pendiente con pareja histórica SIN versión de contenido.
-- Esa pareja ya era incompatible (versión publicada frente a NULL). Cambiar la pendiente
-- no destruye un par válido ni atribuye retrospectivamente preguntas a un resultado importado.
BEGIN;
LOCK TABLE dbo.oportunidades_evaluacion, dbo.resultados_evaluacion,
    dbo.respuestas_borrador IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM dbo.instrumento_versiones WHERE numero_version='MMET-ES-2026-11-30' AND estado_contenido='PUBLICADO') THEN
    RAISE EXCEPTION 'Ejecute primero 09_cuestionarios_textos_20261130.sql';
  END IF;
END $$;
UPDATE dbo.oportunidades_evaluacion op SET id_version_instrumento=v.id_version_instrumento
FROM dbo.instrumento_versiones v
WHERE v.id_instrumento=op.id_instrumento AND v.numero_version='MMET-ES-2026-11-30'
  AND v.idioma='es' AND v.estado_contenido='PUBLICADO'
  AND op.codigo_instrumento IN ('PSS-10','PCL-5') AND op.aplicable=1
  AND op.id_version_instrumento IS DISTINCT FROM v.id_version_instrumento
  AND NOT EXISTS(SELECT 1 FROM dbo.resultados_evaluacion r WHERE r.id_oportunidad=op.id_oportunidad)
  AND NOT EXISTS(SELECT 1 FROM dbo.respuestas_borrador b WHERE b.id_oportunidad=op.id_oportunidad)
  AND EXISTS(
    SELECT 1 FROM dbo.oportunidades_evaluacion otra
    WHERE otra.id_asignacion=op.id_asignacion AND otra.id_estudiante=op.id_estudiante
      AND otra.id_programa=op.id_programa AND otra.id_instrumento=op.id_instrumento
      AND otra.id_evento_indice IS NOT DISTINCT FROM op.id_evento_indice
      AND otra.momento<>op.momento AND otra.aplicable=1
      AND otra.id_version_instrumento IS NULL
      AND EXISTS(SELECT 1 FROM dbo.resultados_evaluacion r WHERE r.id_oportunidad=otra.id_oportunidad)
  )
  AND NOT EXISTS(
    SELECT 1 FROM dbo.oportunidades_evaluacion otra
    WHERE otra.id_asignacion=op.id_asignacion AND otra.id_estudiante=op.id_estudiante
      AND otra.id_programa=op.id_programa AND otra.id_instrumento=op.id_instrumento
      AND otra.id_evento_indice IS NOT DISTINCT FROM op.id_evento_indice
      AND otra.id_version_instrumento IS NOT NULL AND otra.id_oportunidad<>op.id_oportunidad
      AND (EXISTS(SELECT 1 FROM dbo.resultados_evaluacion r WHERE r.id_oportunidad=otra.id_oportunidad)
        OR EXISTS(SELECT 1 FROM dbo.respuestas_borrador b WHERE b.id_oportunidad=otra.id_oportunidad))
  );
COMMIT;
