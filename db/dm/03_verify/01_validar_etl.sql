-- ============================================================================
-- ARCHIVO: db/dm/03_verify/01_validar_etl.sql
-- PROPÓSITO: Validación post-ETL (conteos origen vs destino, unicidad por grano,
--            claves sustitutas huérfanas y conciliación de medidas).
-- BASE DE DATOS: mmet_bi_dm
-- ============================================================================

-- 1. Última ejecución registrada en el log ETL
SELECT id_ejecucion_etl, fecha_corte, estado, filas_continuidad, filas_cumplimiento, filas_resultados, mensaje
FROM dm.etl_log_ejecuciones
ORDER BY id_ejecucion_etl DESC
LIMIT 5;

-- 2. Conteos de dimensiones y hechos
SELECT 'DimTiempo' AS tabla, COUNT(*) AS registros FROM dm.dimtiempo
UNION ALL SELECT 'DimEstudiante', COUNT(*) FROM dm.dimestudiante WHERE es_actual = 1
UNION ALL SELECT 'DimPrograma', COUNT(*) FROM dm.dimprograma WHERE es_actual = 1
UNION ALL SELECT 'DimPractica', COUNT(*) FROM dm.dimpractica
UNION ALL SELECT 'DimInstrumento', COUNT(*) FROM dm.diminstrumento
UNION ALL SELECT 'DimEventoIndice', COUNT(*) FROM dm.dimeventoindice WHERE es_actual = 1
UNION ALL SELECT 'HechoContinuidad', COUNT(*) FROM dm.hechocontinuidad
UNION ALL SELECT 'HechoCumplimientoEvaluaciones', COUNT(*) FROM dm.hechocumplimientoevaluaciones
UNION ALL SELECT 'HechoResultadosEvaluacion', COUNT(*) FROM dm.hechoresultadosevaluacion;

-- 3. Validación de unicidad por grano (debe devolver 0 filas en todas)
SELECT 'DUPLICADO_CONTINUIDAD' AS alerta, sk_estudiante, sk_programa, sk_tiempo_corte, COUNT(*)
FROM dm.hechocontinuidad
GROUP BY sk_estudiante, sk_programa, sk_tiempo_corte
HAVING COUNT(*) > 1;

SELECT 'DUPLICADO_CUMPLIMIENTO' AS alerta, id_oportunidad, sk_tiempo_corte, COUNT(*)
FROM dm.hechocumplimientoevaluaciones
GROUP BY id_oportunidad, sk_tiempo_corte
HAVING COUNT(*) > 1;

SELECT 'DUPLICADO_RESULTADOS' AS alerta, sk_estudiante, sk_programa, sk_instrumento, sk_evento_indice, sk_tiempo_corte, COUNT(*)
FROM dm.hechoresultadosevaluacion
GROUP BY sk_estudiante, sk_programa, sk_instrumento, sk_evento_indice, sk_tiempo_corte
HAVING COUNT(*) > 1;

-- 4. Conciliación de asistencias (último corte cargado vs stg_oltp)
WITH ult_corte AS (
  SELECT MAX(sk_tiempo_corte) AS sk_corte,
         TO_DATE(MAX(sk_tiempo_corte)::text, 'YYYYMMDD') AS fecha_corte
  FROM dm.hechocontinuidad
)
SELECT
  (SELECT SUM(hc.asistencias) FROM dm.hechocontinuidad hc, ult_corte u WHERE hc.sk_tiempo_corte = u.sk_corte) AS dm_asistencias,
  (SELECT COUNT(*) FROM stg_oltp.asistencias a
   INNER JOIN stg_oltp.sesiones s ON s.id_sesion = a.id_sesion
   CROSS JOIN ult_corte u
   WHERE a.estado_asistencia = 'ASISTIO' AND s.estado_sesion = 'REALIZADA' AND s.fecha_sesion <= u.fecha_corte) AS oltp_asistencias;
