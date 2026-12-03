-- Integridad del Data Mart. Solo lectura; falla explícitamente ante incoherencias.
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM dm.hechocontinuidad WHERE asistencias>sesionesexigibles OR inasistencias>sesionesexigibles OR (sesionesexigibles>=3)::INT<>esevaluable)
  THEN RAISE EXCEPTION 'Continuidad: conteos o evaluabilidad incoherentes'; END IF;
  IF EXISTS(SELECT 1 FROM dm.hechocontinuidad h JOIN dm.dimestadocontinuidad e USING(sk_estado_continuidad)
    WHERE e.esevaluable<>h.esevaluable OR (e.codigo_estado='RETIRADO' AND h.continua<>0))
  THEN RAISE EXCEPTION 'Continuidad: estado incompatible con medidas'; END IF;
  IF EXISTS(SELECT 1 FROM dm.hechoresultadosevaluacion WHERE puntosreduccion<>sumainicial-sumafinal)
  THEN RAISE EXCEPTION 'Resultados: reducción incoherente'; END IF;
  IF EXISTS(SELECT 1 FROM dm.dimpractica WHERE codigo_practica='MIXTO') THEN RAISE EXCEPTION 'MIXTO debe derivarse del programa'; END IF;
END $$;
SELECT fecha_corte,estado,filas_continuidad,filas_cumplimiento,filas_resultados FROM dm.etl_log_ejecuciones ORDER BY id_ejecucion_etl DESC LIMIT 5;
