-- SOLO LECTURA. Abrir en la base indicada. No ejecuta ETL ni modifica datos.
-- Corte de ejemplo: 2026-11-23. Cambiar TODAS las apariciones si se usa otro corte.
-- Comparar con el otro archivo, con igual corte y sin cambios en OLTP posteriores al ETL.
-- No compara reconstrucciones historicas: se usan los registros actualmente vigentes.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;

-- 1. HechoContinuidad: reconstruir las medidas desde asistencias y sesiones.
WITH BaseAsignaciones AS (
            SELECT
                a.id_asignacion,
                a.id_estudiante,
                a.id_programa,
                p.id_practica_principal,
                a.fecha_retiro,
                CASE
                    WHEN a.fecha_retiro IS NOT NULL AND a.fecha_retiro <= DATE '2026-11-23' THEN 1
                    ELSE 0
                END AS es_retirado_al_corte,
                CASE
                    WHEN a.fecha_retiro IS NOT NULL AND a.fecha_retiro <= DATE '2026-11-23' THEN a.fecha_retiro
                    ELSE DATE '2026-11-23'
                END AS fecha_limite_exigibilidad
              FROM dbo.asignaciones a
              JOIN dbo.programas p ON p.id_programa = a.id_programa
             WHERE a.fecha_inscripcion <= DATE '2026-11-23'
        ),
        PrimeraAsistencia AS (
            SELECT
                ba.id_asignacion,
                MIN(s.fecha_sesion) AS fecha_primera_asistencia
              FROM BaseAsignaciones ba
              JOIN dbo.sesiones s
                ON s.id_programa = ba.id_programa
               AND s.estado_sesion = 'REALIZADA'
               AND s.fecha_sesion <= ba.fecha_limite_exigibilidad
              JOIN dbo.asistencias asis
                ON asis.id_asignacion = ba.id_asignacion
               AND asis.id_sesion = s.id_sesion
               AND asis.estado_asistencia = 'ASISTIO'
             GROUP BY ba.id_asignacion
        ),
        SesionesExigiblesDetalle AS (
            SELECT
                ba.id_asignacion,
                s.id_sesion,
                s.fecha_sesion,
                s.numero_sesion,
                asis.estado_asistencia,
                COALESCE(asis.minutos_asistidos, 0) AS minutos_asistidos,
                ROW_NUMBER() OVER (
                    PARTITION BY ba.id_asignacion
                    ORDER BY s.fecha_sesion DESC, s.numero_sesion DESC
                ) AS rn_reciente
              FROM BaseAsignaciones ba
              JOIN PrimeraAsistencia pa
                ON pa.id_asignacion = ba.id_asignacion
              JOIN dbo.sesiones s
                ON s.id_programa = ba.id_programa
               AND s.estado_sesion = 'REALIZADA'
               AND s.fecha_sesion >= pa.fecha_primera_asistencia
               AND s.fecha_sesion <= ba.fecha_limite_exigibilidad
              LEFT JOIN dbo.asistencias asis
                ON asis.id_asignacion = ba.id_asignacion
               AND asis.id_sesion = s.id_sesion
        ),
        ResumenAsistencia AS (
            SELECT
                id_asignacion,
                COUNT(*) AS sesiones_exigibles,
                SUM(CASE WHEN estado_asistencia = 'ASISTIO' THEN 1 ELSE 0 END) AS asistencias,
                SUM(CASE WHEN estado_asistencia = 'INASISTENCIA' THEN 1 ELSE 0 END) AS inasistencias,
                SUM(minutos_asistidos) AS minutos_asistidos,
                MAX(CASE WHEN estado_asistencia = 'ASISTIO' THEN fecha_sesion END) AS fecha_ultima_asistencia,
                MAX(CASE WHEN rn_reciente = 1 AND estado_asistencia = 'ASISTIO' THEN 1 ELSE 0 END) AS asistio_ultima,
                MAX(CASE WHEN rn_reciente <= 3 AND estado_asistencia = 'ASISTIO' THEN 1 ELSE 0 END) AS asistio_ultimas_3
              FROM SesionesExigiblesDetalle
             GROUP BY id_asignacion
        ),
        Clasificado AS (
            SELECT
                ba.id_asignacion,
                ba.id_estudiante,
                ba.id_programa,
                ba.id_practica_principal,
                pa.fecha_primera_asistencia,
                ra.fecha_ultima_asistencia,
                COALESCE(ra.sesiones_exigibles, 0) AS sesiones_exigibles,
                COALESCE(ra.asistencias, 0)        AS asistencias,
                COALESCE(ra.inasistencias, 0)      AS inasistencias,
                COALESCE(ra.minutos_asistidos, 0)  AS minutos_asistidos,
                CAST(CASE WHEN COALESCE(ra.sesiones_exigibles, 0) >= 3 THEN 1 ELSE 0 END AS SMALLINT) AS EsEvaluable,
                -- D02: Retiro se evalúa ANTES que sesiones < 3
                CASE
                    WHEN ba.es_retirado_al_corte = 1             THEN 'RETIRADO'
                    WHEN COALESCE(ra.sesiones_exigibles, 0) < 3    THEN 'NO_EVALUABLE'
                    WHEN COALESCE(ra.asistio_ultima, 0) = 1        THEN 'ACTIVO'
                    WHEN COALESCE(ra.asistio_ultimas_3, 0) = 1     THEN 'EN_RIESGO'
                    ELSE 'ABANDONO'
                END AS codigo_estado
              FROM BaseAsignaciones ba
              LEFT JOIN PrimeraAsistencia pa ON pa.id_asignacion = ba.id_asignacion
              LEFT JOIN ResumenAsistencia ra ON ra.id_asignacion = ba.id_asignacion
        )
SELECT
    COALESCE(SUM(EsEvaluable),0) AS evaluables,
    COUNT(*) FILTER (WHERE codigo_estado IN ('ACTIVO','EN_RIESGO') AND EsEvaluable=1) AS continuan,
    COALESCE(SUM(sesiones_exigibles),0) AS sesiones_exigibles,
    COALESCE(SUM(asistencias),0) AS asistencias,
    COALESCE(SUM(inasistencias),0) AS inasistencias,
    COALESCE(SUM(minutos_asistidos),0) AS minutos_asistidos
FROM Clasificado;

-- 2. HechoCumplimientoEvaluaciones: misma elegibilidad y resultado unico del ETL.
WITH OportunidadesConDuplicado AS (
            SELECT r.id_oportunidad
              FROM dbo.resultados_evaluacion r
             WHERE r.es_vigente = 1
               AND r.estado_validez = 'VALIDO'
               AND r.fecha_realizacion <= DATE '2026-11-23'
             GROUP BY r.id_oportunidad
            HAVING COUNT(*) > 1
        ),
        ResultadoVigenteUnico AS (
            SELECT
                r.id_oportunidad,
                r.id_resultado,
                r.puntaje_total,
                r.numero_version,
                r.fecha_realizacion,
                r.en_ventana
              FROM dbo.resultados_evaluacion r
             WHERE r.es_vigente = 1
               AND r.estado_validez = 'VALIDO'
               AND r.fecha_realizacion <= DATE '2026-11-23'
               AND NOT EXISTS (
                   SELECT 1 FROM OportunidadesConDuplicado d WHERE d.id_oportunidad = r.id_oportunidad
               )
        ),
        BaseCumplimiento AS (
            SELECT
                op.id_oportunidad,
                op.id_estudiante,
                op.id_programa,
                p.id_practica_principal,
                op.id_instrumento,
                op.id_evento_indice,
                op.momento,
                op.fecha_ventana_fin,
                op.fecha_prevista,
                rv.id_resultado,
                rv.puntaje_total,
                rv.numero_version,
                rv.fecha_realizacion,
                rv.en_ventana,
                -- D01: elegible desde fecha_prevista <= DATE '2026-11-23'
                CAST(CASE WHEN op.fecha_prevista <= DATE '2026-11-23' THEN 1 ELSE 0 END AS SMALLINT) AS EsElegible,
                CAST(CASE WHEN op.fecha_prevista <= DATE '2026-11-23' AND rv.id_resultado IS NOT NULL THEN 1 ELSE 0 END AS SMALLINT) AS EsCompletadaElegible,
                CASE
                    WHEN rv.id_resultado IS NOT NULL AND rv.en_ventana = 1 THEN 'COMPLETADA_EN_VENTANA'
                    WHEN rv.id_resultado IS NOT NULL AND rv.en_ventana = 0 THEN 'COMPLETADA_TARDIA'
                    WHEN rv.id_resultado IS NULL AND op.fecha_ventana_fin > DATE '2026-11-23' THEN 'PENDIENTE_EN_VENTANA'
                    ELSE 'VENCIDA'
                END AS codigo_estado_eval
              FROM dbo.oportunidades_evaluacion op
              JOIN dbo.programas p ON p.id_programa = op.id_programa
              LEFT JOIN ResultadoVigenteUnico rv ON rv.id_oportunidad = op.id_oportunidad
             WHERE op.aplicable = 1
               AND op.fecha_ventana_inicio <= DATE '2026-11-23'
        )
SELECT
    COUNT(*) AS oportunidades,
    COALESCE(SUM(EsElegible),0) AS elegibles,
    COALESCE(SUM(EsCompletadaElegible),0) AS completadas_elegibles,
    COUNT(*) FILTER (WHERE codigo_estado_eval='COMPLETADA_EN_VENTANA') AS en_ventana,
    COUNT(*) FILTER (WHERE codigo_estado_eval='COMPLETADA_TARDIA') AS tardias,
    COUNT(*) FILTER (WHERE codigo_estado_eval='PENDIENTE_EN_VENTANA') AS pendientes,
    COUNT(*) FILTER (WHERE codigo_estado_eval='VENCIDA') AS vencidas
FROM BaseCumplimiento;

-- 3. HechoResultadosEvaluacion: solo pares validos compatibles, por instrumento.
WITH OportunidadesConDuplicado AS (
            SELECT r.id_oportunidad
              FROM dbo.resultados_evaluacion r
             WHERE r.es_vigente = 1
               AND r.estado_validez = 'VALIDO'
               AND r.fecha_realizacion <= DATE '2026-11-23'
             GROUP BY r.id_oportunidad
            HAVING COUNT(*) > 1
        ),
        ResultadosEnVentanaValidos AS (
            SELECT
                op.id_oportunidad,
                op.id_asignacion,
                op.id_estudiante,
                op.id_programa,
                op.id_instrumento,
                op.codigo_instrumento,
                op.id_version_instrumento,
                op.id_evento_indice,
                op.momento,
                r.id_resultado,
                r.puntaje_total,
                r.fecha_realizacion
              FROM dbo.oportunidades_evaluacion op
              JOIN dbo.resultados_evaluacion r
                ON r.id_oportunidad = op.id_oportunidad
             WHERE op.aplicable = 1
               AND r.es_vigente = 1
               AND r.estado_validez = 'VALIDO'
               AND r.en_ventana = 1
               AND r.fecha_realizacion <= DATE '2026-11-23'
               AND NOT EXISTS (
                   SELECT 1 FROM OportunidadesConDuplicado d WHERE d.id_oportunidad = op.id_oportunidad
               )
        ),
        ParesValidos AS (
            SELECT
                ini.id_asignacion,
                ini.id_estudiante,
                ini.id_programa,
                p.id_practica_principal,
                ini.id_instrumento,
                ini.codigo_instrumento,
                ini.id_version_instrumento,
                ini.id_evento_indice,
                ini.id_resultado       AS id_resultado_inicial,
                fin.id_resultado       AS id_resultado_final,
                fin.fecha_realizacion  AS fecha_realizacion_final,
                ini.puntaje_total      AS SumaInicial,
                fin.puntaje_total      AS SumaFinal,
                CAST(ini.puntaje_total - fin.puntaje_total AS SMALLINT) AS PuntosReduccion
              FROM ResultadosEnVentanaValidos ini
              JOIN ResultadosEnVentanaValidos fin
                ON fin.id_asignacion  = ini.id_asignacion
               AND fin.id_estudiante  = ini.id_estudiante
               AND fin.id_programa    = ini.id_programa
               AND fin.id_instrumento = ini.id_instrumento
               AND fin.momento        = 'FINAL'
               AND COALESCE(fin.id_version_instrumento, -1) = COALESCE(ini.id_version_instrumento, -1)
               AND (
                   (ini.codigo_instrumento = 'PSS-10' AND ini.id_evento_indice IS NULL AND fin.id_evento_indice IS NULL)
                   OR
                   (ini.codigo_instrumento = 'PCL-5' AND ini.id_evento_indice IS NOT NULL AND ini.id_evento_indice = fin.id_evento_indice)
               )
               AND fin.fecha_realizacion >= ini.fecha_realizacion
              JOIN dbo.programas p ON p.id_programa = ini.id_programa
             WHERE ini.momento = 'INICIAL'
        )
SELECT
    codigo_instrumento,
    COUNT(*) AS pares_validos,
    SUM(SumaInicial) AS suma_inicial,
    SUM(SumaFinal) AS suma_final,
    SUM(PuntosReduccion) AS puntos_reduccion,
    COUNT(*) FILTER (WHERE PuntosReduccion>0) AS disminuyeron,
    COUNT(*) FILTER (WHERE PuntosReduccion=0) AS sin_cambio,
    COUNT(*) FILTER (WHERE PuntosReduccion<0) AS aumentaron
FROM ParesValidos
GROUP BY codigo_instrumento
ORDER BY codigo_instrumento;
COMMIT;
