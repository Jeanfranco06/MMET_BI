-- Respuestas completas para versiones conocidas; las importaciones sin versión son legado.
DO $$ BEGIN
  IF EXISTS(
    SELECT 1 FROM dbo.resultados_evaluacion r JOIN dbo.oportunidades_evaluacion op USING(id_oportunidad)
    LEFT JOIN dbo.respuestas_evaluacion re USING(id_resultado)
    WHERE op.id_version_instrumento IS NOT NULL
    GROUP BY r.id_resultado,r.puntaje_total,op.id_version_instrumento,op.codigo_instrumento
    HAVING COUNT(re.id_item)<>CASE WHEN op.codigo_instrumento='PSS-10' THEN 10 ELSE 20 END
      OR COALESCE(SUM(re.valor_puntuado),-1)<>r.puntaje_total OR BOOL_OR(re.id_version_instrumento<>op.id_version_instrumento)
  ) THEN RAISE EXCEPTION 'Resultados sin respuestas completas o con puntuación/versión incoherente'; END IF;
  IF EXISTS(SELECT 1 FROM dbo.respuestas_evaluacion re JOIN dbo.instrumento_items it USING(id_item)
    WHERE re.valor_puntuado<>CASE WHEN it.puntuacion_inversa=1 THEN 4-re.valor_respuesta ELSE re.valor_respuesta END)
  THEN RAISE EXCEPTION 'Puntuación por ítem incoherente'; END IF;
END $$;
