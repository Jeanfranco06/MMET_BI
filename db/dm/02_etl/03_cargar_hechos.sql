-- ETL canónico. Instalar una vez; invocar dm.ejecutar_etl(fecha, snapshot) desde el backend.
-- Cortes consistentes: dimensiones congeladas por publicación y registros conocidos al cierre del día.
CREATE OR REPLACE FUNCTION dm.ejecutar_etl(p_fecha_corte date, p_snapshot jsonb) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
 v_fecha_corte date := p_fecha_corte;
 v_sk_tiempo_corte integer := to_char(p_fecha_corte,'YYYYMMDD')::integer;
 v_id_ejecucion_etl bigint;
 v_filas_continuidad integer := 0;
 v_filas_cumplimiento integer := 0;
 v_filas_resultados integer := 0;
 v_incidencias integer := 0;
 v_count integer;
 v_max_corte_previo date;
 v_es_recorte_pasado boolean := false;
 v_fecha_observacion date := COALESCE((p_snapshot->>'_captured_at')::timestamptz, CURRENT_TIMESTAMP) AT TIME ZONE 'America/Lima';
BEGIN
 SET LOCAL work_mem = '128MB';
 -- Serializa las cargas del DM hasta terminar la transacción; no bloquea la extracción previa del OLTP.
 PERFORM pg_advisory_xact_lock(726384);
 INSERT INTO dm.etl_log_ejecuciones(fecha_corte,estado,mensaje)
 VALUES(p_fecha_corte,'EN_PROCESO', CASE WHEN p_snapshot IS NULL THEN 'Carga directa desde PostgreSQL OLTP (postgres_fdw)' ELSE 'Carga desde snapshot PostgreSQL OLTP' END)
 RETURNING id_ejecucion_etl INTO v_id_ejecucion_etl;
 -- El log queda fuera del bloque protegido: un fallo interno revierte la carga y permite registrar ERROR.
 BEGIN
 SELECT MAX(fecha_corte)
   INTO v_max_corte_previo
   FROM dm.etl_log_ejecuciones
  WHERE estado = 'EXITOSO'
    AND id_ejecucion_etl <> v_id_ejecucion_etl;
 v_es_recorte_pasado := v_fecha_corte < v_fecha_observacion;
 IF v_fecha_corte > v_fecha_observacion THEN RAISE EXCEPTION 'No se permite publicar un corte futuro'; END IF;
 -- 1. VALIDACIÓN Y STAGING: soporta snapshot JSONB (canónico) o tablas foráneas stg_oltp (postgres_fdw).
 PERFORM dm.cargar_calendario(v_fecha_corte);
 IF p_snapshot IS NULL THEN
   PERFORM dm.preparar_fuentes_fdw();
 ELSE
   IF jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM unnest(ARRAY['estudiantes','programas','cat_practicas','cat_instrumentos','cat_categorias_evento_indice','eventos_indice','asignaciones','sesiones','asistencias','oportunidades_evaluacion','resultados_evaluacion']) AS k(name) WHERE jsonb_typeof(p_snapshot->k.name) IS DISTINCT FROM 'array') THEN RAISE EXCEPTION 'Snapshot OLTP incompleto o inválido'; END IF;
   -- Convierte cada colección JSON en filas tipadas. Estas tablas residen en PostgreSQL DM,
   -- son temporales de esta sesión y ON COMMIT DROP las elimina al confirmar la transacción externa.
   PERFORM dm.preparar_fuentes(p_snapshot);
 END IF;
 PERFORM dm.cargar_dimensiones(v_fecha_corte, v_fecha_observacion);

        -- 3. IDEMPOTENCIA: LIMPIAR CARGA PREVIA DEL MISMO CORTE
        -- Solo reemplaza hechos del corte solicitado; conserva otros cortes y el historial de ejecuciones.
        -- Reconstruye con estados actuales/vigentes del origen, no con una historia bitemporal completa.
        -- ====================================================================
        DELETE FROM dm.HechoResultadosEvaluacion     WHERE sk_tiempo_corte = v_sk_tiempo_corte;
        DELETE FROM dm.HechoCumplimientoEvaluaciones WHERE sk_tiempo_corte = v_sk_tiempo_corte;
        DELETE FROM dm.HechoContinuidad              WHERE sk_tiempo_corte = v_sk_tiempo_corte;
        DELETE FROM dm.ResumenSesionesCorte          WHERE sk_tiempo_corte = v_sk_tiempo_corte;

        -- ====================================================================
        -- 4. RECONSTRUCCIÓN TEMPORAL AL CORTE Y CARGA DE dm.HechoContinuidad
        --    Reconstruye:
        --      - historial de asignaciones vigente al corte (excluye anulaciones posteriores solo después del corte)
        --      - estado de sesiones al corte (historial_estados_sesion)
        --      - asistencias al corte (historial_asistencias)
        -- ====================================================================
        CREATE TEMP TABLE tmp_historial_asig_al_corte ON COMMIT DROP AS
        SELECT h.*
          FROM pg_temp.src_historial_estados_asignacion h
         WHERE (COALESCE(h.estado_registro, 'VIGENTE') = 'VIGENTE'
            OR (
                h.estado_registro = 'ANULADO'
                AND h.anulado_en IS NOT NULL
                AND (h.anulado_en AT TIME ZONE 'America/Lima')::date > v_fecha_corte
            ));
        CREATE INDEX ON pg_temp.tmp_historial_asig_al_corte(id_asignacion, fecha_efectiva DESC, id_historial_asignacion DESC);

        CREATE TEMP TABLE tmp_sesiones_al_corte ON COMMIT DROP AS
        SELECT
            s.id_sesion,
            s.id_programa,
            s.fecha_sesion,
            s.numero_sesion,
            COALESCE(
                (
                    SELECT hs.estado_nuevo
                      FROM pg_temp.src_historial_estados_sesion hs
                     WHERE hs.id_sesion = s.id_sesion
                       AND (hs.fecha_cambio AT TIME ZONE 'America/Lima')::date <= v_fecha_corte
                     ORDER BY hs.fecha_cambio DESC, hs.id_historial_sesion DESC
                     LIMIT 1
                ),
                (
                    SELECT hs.estado_anterior
                      FROM pg_temp.src_historial_estados_sesion hs
                     WHERE hs.id_sesion = s.id_sesion
                       AND (hs.fecha_cambio AT TIME ZONE 'America/Lima')::date > v_fecha_corte
                       AND hs.estado_anterior IS NOT NULL
                     ORDER BY hs.fecha_cambio ASC, hs.id_historial_sesion ASC
                     LIMIT 1
                ),
                s.estado_sesion
            ) AS estado_sesion
          FROM pg_temp.src_sesiones s
 WHERE NOT EXISTS(SELECT 1 FROM pg_temp.src_historial_estados_sesion hs WHERE hs.id_sesion=s.id_sesion AND hs.estado_anterior IS NULL AND (hs.fecha_cambio AT TIME ZONE 'America/Lima')::date>v_fecha_corte);
        CREATE INDEX ON pg_temp.tmp_sesiones_al_corte(id_programa, fecha_sesion);

        CREATE TEMP TABLE tmp_asistencias_al_corte ON COMMIT DROP AS
        WITH ParesAsis AS (
            SELECT id_asignacion, id_sesion FROM pg_temp.src_asistencias
            UNION
            SELECT id_asignacion, id_sesion FROM pg_temp.src_historial_asistencias
        ),
        PreAsis AS (
            SELECT DISTINCT ON (ha.id_asignacion, ha.id_sesion)
                ha.id_asignacion,
                ha.id_sesion,
                ha.tipo_operacion,
                ha.estado_nuevo,
                ha.minutos_nuevos
              FROM pg_temp.src_historial_asistencias ha
             WHERE (ha.fecha_cambio AT TIME ZONE 'America/Lima')::date <= v_fecha_corte
             ORDER BY ha.id_asignacion, ha.id_sesion, ha.fecha_cambio DESC, ha.id_historial_asistencia DESC
        ),
        PostAsis AS (
            SELECT DISTINCT ON (ha.id_asignacion, ha.id_sesion)
                ha.id_asignacion,
                ha.id_sesion,
                ha.tipo_operacion,
                ha.estado_anterior,
                ha.minutos_anteriores
              FROM pg_temp.src_historial_asistencias ha
             WHERE (ha.fecha_cambio AT TIME ZONE 'America/Lima')::date > v_fecha_corte
             ORDER BY ha.id_asignacion, ha.id_sesion, ha.fecha_cambio ASC, ha.id_historial_asistencia ASC
        ),
        ResueltoAsis AS (
            SELECT
                pa.id_asignacion,
                pa.id_sesion,
                pre.tipo_operacion AS pre_op,
                pre.estado_nuevo   AS pre_estado,
                pre.minutos_nuevos AS pre_mins,
                CASE WHEN pre.tipo_operacion IS NULL THEN post.tipo_operacion ELSE NULL END     AS post_op,
                CASE WHEN pre.tipo_operacion IS NULL THEN post.estado_anterior ELSE NULL END    AS post_estado_ant,
                CASE WHEN pre.tipo_operacion IS NULL THEN post.minutos_anteriores ELSE NULL END AS post_mins_ant,
                cur.estado_asistencia   AS cur_estado,
                cur.minutos_asistidos   AS cur_mins
              FROM ParesAsis pa
              LEFT JOIN PreAsis pre
                ON pre.id_asignacion = pa.id_asignacion
               AND pre.id_sesion = pa.id_sesion
              LEFT JOIN PostAsis post
                ON post.id_asignacion = pa.id_asignacion
               AND post.id_sesion = pa.id_sesion
              LEFT JOIN pg_temp.src_asistencias cur
                ON cur.id_asignacion = pa.id_asignacion
               AND cur.id_sesion = pa.id_sesion
        )
        SELECT
            id_asignacion,
            id_sesion,
            CASE
                WHEN pre_op IS NOT NULL THEN pre_estado
                WHEN post_op IN ('UPDATE', 'DELETE') THEN post_estado_ant
                WHEN post_op = 'INSERT' THEN NULL
                ELSE cur_estado
            END AS estado_asistencia,
            CASE
                WHEN pre_op IS NOT NULL THEN pre_mins
                WHEN post_op IN ('UPDATE', 'DELETE') THEN post_mins_ant
                WHEN post_op = 'INSERT' THEN NULL
                ELSE cur_mins
            END AS minutos_asistidos
          FROM ResueltoAsis
         WHERE COALESCE(pre_op, '') <> 'DELETE'
           AND (
               CASE
                   WHEN pre_op IS NOT NULL THEN pre_estado
                   WHEN post_op IN ('UPDATE', 'DELETE') THEN post_estado_ant
                   WHEN post_op = 'INSERT' THEN NULL
                   ELSE cur_estado
               END
           ) IS NOT NULL;
        CREATE INDEX ON pg_temp.tmp_asistencias_al_corte(id_asignacion, id_sesion);
        ANALYZE pg_temp.tmp_historial_asig_al_corte;
        ANALYZE pg_temp.tmp_sesiones_al_corte;
        ANALYZE pg_temp.tmp_asistencias_al_corte;

        WITH BaseAsignaciones AS (
            SELECT
                a.id_asignacion,
                a.id_estudiante,
                a.id_programa,
                a.fecha_inscripcion,
                a.fecha_retiro,
                CASE
                    WHEN hc.estado_al_corte IS NOT NULL THEN CASE WHEN hc.estado_al_corte = 'RETIRADO' THEN 1 ELSE 0 END
                    WHEN a.fecha_retiro IS NOT NULL AND a.fecha_retiro <= v_fecha_corte THEN 1
                    ELSE 0
                END AS es_retirado_al_corte
              FROM pg_temp.src_asignaciones a
              JOIN pg_temp.src_programas p ON p.id_programa = a.id_programa
              LEFT JOIN LATERAL (
                SELECT h.estado_nuevo AS estado_al_corte
                FROM pg_temp.tmp_historial_asig_al_corte h
                WHERE h.id_asignacion = a.id_asignacion
                  AND h.fecha_efectiva <= v_fecha_corte
                ORDER BY h.fecha_efectiva DESC, CASE WHEN h.estado_nuevo='INSCRITO' THEN 0 ELSE 1 END DESC, h.id_historial_asignacion DESC
                LIMIT 1
              ) hc ON true
             WHERE a.fecha_inscripcion <= v_fecha_corte
        ),
        SesionesHabilitadas AS (
            SELECT
                ba.id_asignacion,
                s.id_sesion,
                s.fecha_sesion,
                s.numero_sesion
              FROM BaseAsignaciones ba
              JOIN pg_temp.tmp_sesiones_al_corte s
                ON s.id_programa = ba.id_programa
               AND s.estado_sesion = 'REALIZADA'
               AND s.fecha_sesion >= ba.fecha_inscripcion
               AND s.fecha_sesion <= v_fecha_corte
              LEFT JOIN LATERAL (
                SELECT h.estado_nuevo AS estado_en_sesion
                FROM pg_temp.tmp_historial_asig_al_corte h
                WHERE h.id_asignacion = ba.id_asignacion
                  AND h.fecha_efectiva <= s.fecha_sesion
                ORDER BY h.fecha_efectiva DESC, CASE WHEN h.estado_nuevo='INSCRITO' THEN 0 ELSE 1 END DESC, h.id_historial_asignacion DESC
                LIMIT 1
              ) hs ON true
             WHERE COALESCE(hs.estado_en_sesion, CASE WHEN ba.fecha_retiro IS NOT NULL AND s.fecha_sesion >= ba.fecha_retiro THEN 'RETIRADO' ELSE 'ACTIVO' END) <> 'RETIRADO'
        ),
        SesionesExigiblesDetalle AS (
            SELECT
                sh.id_asignacion,
                sh.id_sesion,
                sh.fecha_sesion,
                sh.numero_sesion,
                asis.estado_asistencia,
                COALESCE(asis.minutos_asistidos, 0) AS minutos_asistidos,
                ROW_NUMBER() OVER (
                    PARTITION BY sh.id_asignacion
                    ORDER BY sh.fecha_sesion DESC, sh.numero_sesion DESC
                ) AS rn_reciente
              FROM SesionesHabilitadas sh
              LEFT JOIN pg_temp.tmp_asistencias_al_corte asis
                ON asis.id_asignacion = sh.id_asignacion
               AND asis.id_sesion = sh.id_sesion

        ),
        ResumenAsistencia AS (
            SELECT
                id_asignacion,
                COUNT(*) AS sesiones_exigibles,
                SUM(CASE WHEN estado_asistencia = 'ASISTIO' THEN 1 ELSE 0 END) AS asistencias,
                SUM(CASE WHEN estado_asistencia = 'INASISTENCIA' THEN 1 ELSE 0 END) AS inasistencias,
                SUM(minutos_asistidos) AS minutos_asistidos,
                MIN(CASE WHEN estado_asistencia = 'ASISTIO' THEN fecha_sesion END) AS fecha_primera_asistencia,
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

                ra.fecha_primera_asistencia,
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
              LEFT JOIN ResumenAsistencia ra ON ra.id_asignacion = ba.id_asignacion
        )
        -- CARGA: una fila por asignación y corte, vinculada a dimensiones y a esta ejecución ETL.
        INSERT INTO dm.HechoContinuidad (
            sk_tiempo_corte, sk_estudiante, sk_programa, sk_estado_continuidad,
            id_asignacion, EsEvaluable, Continua,
            SesionesExigibles, Asistencias, Inasistencias, MinutosAsistidos,
            fecha_primera_asistencia, fecha_ultima_asistencia, id_ejecucion_etl
        )
        SELECT
            v_sk_tiempo_corte,
            de.sk_estudiante,
            dp.sk_programa,

            dec.sk_estado_continuidad,
            c.id_asignacion,
            c.EsEvaluable,
            CAST(CASE WHEN c.codigo_estado IN ('ACTIVO', 'EN_RIESGO') AND c.EsEvaluable = 1 THEN 1 ELSE 0 END AS SMALLINT),
            c.sesiones_exigibles,
            c.asistencias,
            c.inasistencias,
            c.minutos_asistidos,
            c.fecha_primera_asistencia,
            c.fecha_ultima_asistencia,
            v_id_ejecucion_etl
          FROM Clasificado c
          JOIN LATERAL (
              SELECT de.sk_estudiante
                FROM dm.DimEstudiante de
               WHERE de.id_estudiante = c.id_estudiante
                 AND v_fecha_corte BETWEEN de.fecha_vigencia_desde AND COALESCE(de.fecha_vigencia_hasta, DATE '9999-12-31')
               ORDER BY
                 CASE WHEN v_fecha_corte BETWEEN de.fecha_vigencia_desde AND COALESCE(de.fecha_vigencia_hasta, DATE '9999-12-31') THEN 0 ELSE 1 END,
                 de.fecha_vigencia_desde DESC,
                 de.es_actual DESC,
                 de.sk_estudiante DESC
               LIMIT 1
          ) de ON TRUE
          JOIN LATERAL (
              SELECT dp.sk_programa
                FROM dm.DimPrograma dp
               WHERE dp.id_programa = c.id_programa
                 AND v_fecha_corte BETWEEN dp.fecha_vigencia_desde AND COALESCE(dp.fecha_vigencia_hasta, DATE '9999-12-31')
               ORDER BY
                 CASE WHEN v_fecha_corte BETWEEN dp.fecha_vigencia_desde AND COALESCE(dp.fecha_vigencia_hasta, DATE '9999-12-31') THEN 0 ELSE 1 END,
                 dp.fecha_vigencia_desde DESC,
                 dp.es_actual DESC,
                 dp.sk_programa DESC
               LIMIT 1
          ) dp ON TRUE
          JOIN dm.DimEstadoContinuidad dec ON dec.codigo_estado = c.codigo_estado
                                          AND dec.EsEvaluable   = c.EsEvaluable;

        GET DIAGNOSTICS v_filas_continuidad = ROW_COUNT;

        INSERT INTO dm.ResumenSesionesCorte (sk_tiempo_corte, sesiones_realizadas, id_ejecucion_etl)
        SELECT
            v_sk_tiempo_corte,
            COALESCE(COUNT(*)::INT, 0),
            v_id_ejecucion_etl
          FROM pg_temp.tmp_sesiones_al_corte s
         WHERE s.estado_sesion = 'REALIZADA'
           AND s.fecha_sesion <= v_fecha_corte;

        -- ====================================================================
        -- 5. DETECCIÓN DE INCIDENCIAS DE CALIDAD EN RESULTADOS VIGENTES AL CORTE
        --    Reconstruye la vigencia a v_fecha_corte usando vigente_desde / vigente_hasta
        --    (y respaldo legado si vigente_desde es NULL).
        -- ====================================================================
        CREATE TEMP TABLE tmp_resultados_al_corte ON COMMIT DROP AS
        SELECT
            r.id_resultado,
            r.id_oportunidad,
            r.puntaje_total,
            r.numero_version,
            r.fecha_realizacion,
            r.en_ventana
          FROM pg_temp.src_resultados_evaluacion r
         WHERE r.fecha_realizacion <= v_fecha_corte
           AND (
               (
                   r.vigente_desde IS NOT NULL
                   AND (
                       (r.vigente_desde AT TIME ZONE 'America/Lima')::date <= v_fecha_corte
                   )
                   AND (r.vigente_hasta IS NULL OR (r.vigente_hasta AT TIME ZONE 'America/Lima')::date > v_fecha_corte)
                   AND r.estado_validez IN ('VALIDO', 'REEMPLAZADO', 'ANULADO')
               )
               OR (
                   r.vigente_desde IS NULL
                   AND r.es_vigente = 1
                   AND r.estado_validez = 'VALIDO'
               )
           );
        CREATE INDEX ON pg_temp.tmp_resultados_al_corte(id_oportunidad);
        ANALYZE pg_temp.tmp_resultados_al_corte;

        -- 5.1 Oportunidades con más de un resultado vigente al corte
        INSERT INTO dm.etl_incidencias_calidad (
            id_ejecucion_etl, fecha_corte, regla_codigo, severidad,
            entidad_origen, id_registro_origen, detalle
        )
        SELECT
            v_id_ejecucion_etl,
            v_fecha_corte,
            'DUPLICADO_RESULTADO_VIGENTE',
            'EXCLUSION',
            'dbo.oportunidades_evaluacion',
            r.id_oportunidad,
            CONCAT('Oportunidad con ', COUNT(*), ' resultados vigentes al corte ', to_char(v_fecha_corte, 'YYYY-MM-DD'), '. Excluida del hecho de resultados.')
          FROM pg_temp.tmp_resultados_al_corte r
         GROUP BY r.id_oportunidad
        HAVING COUNT(*) > 1;

        GET DIAGNOSTICS v_count = ROW_COUNT; v_incidencias := v_incidencias + v_count;

        -- ====================================================================
        -- 6. CARGA DE dm.HechoCumplimientoEvaluaciones (KPI-04 — REGLA D01)
        --    Elegible cuando aplicable = 1 y fecha_prevista <= v_fecha_corte.
        --    Excluye futuras (fecha_ventana_inicio > v_fecha_corte) y no aplicables.
        -- ====================================================================
        WITH OportunidadesConDuplicado AS (
            SELECT r.id_oportunidad
              FROM pg_temp.tmp_resultados_al_corte r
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
              FROM pg_temp.tmp_resultados_al_corte r
             WHERE NOT EXISTS (
                   SELECT 1 FROM OportunidadesConDuplicado d WHERE d.id_oportunidad = r.id_oportunidad
               )
        ),
        BaseCumplimiento AS (
            SELECT
                op.id_oportunidad,
                op.id_estudiante,
                op.id_programa,

                op.id_instrumento,
                op.id_version_instrumento,
                op.id_evento_indice,
                op.momento,
                op.fecha_ventana_fin,
                op.fecha_prevista,
                rv.id_resultado,
                rv.puntaje_total,
                rv.numero_version,
                rv.fecha_realizacion,
                rv.en_ventana,
                -- D01: elegible desde fecha_prevista <= v_fecha_corte
                CAST(CASE WHEN op.fecha_prevista <= v_fecha_corte THEN 1 ELSE 0 END AS SMALLINT) AS EsElegible,
                CAST(CASE WHEN op.fecha_prevista <= v_fecha_corte AND rv.id_resultado IS NOT NULL THEN 1 ELSE 0 END AS SMALLINT) AS EsCompletadaElegible,
                CASE
                    WHEN rv.id_resultado IS NOT NULL AND rv.en_ventana = 1 THEN 'COMPLETADA_EN_VENTANA'
                    WHEN rv.id_resultado IS NOT NULL AND rv.en_ventana = 0 THEN 'COMPLETADA_TARDIA'
                    WHEN rv.id_resultado IS NULL AND op.fecha_ventana_fin >= v_fecha_corte THEN 'PENDIENTE_EN_VENTANA'
                    ELSE 'VENCIDA'
                END AS codigo_estado_eval
              FROM pg_temp.src_oportunidades_evaluacion op
              JOIN pg_temp.src_programas p ON p.id_programa = op.id_programa
              LEFT JOIN ResultadoVigenteUnico rv ON rv.id_oportunidad = op.id_oportunidad
             WHERE op.aplicable = 1
               AND op.fecha_ventana_inicio <= v_fecha_corte
        )
        -- CARGA: una fila por oportunidad y corte. Puede incluir oportunidades aún no elegibles,
        -- siempre que su ventana ya haya iniciado; EsElegible determina su aporte al KPI-04.
        INSERT INTO dm.HechoCumplimientoEvaluaciones (
            id_oportunidad, sk_tiempo_corte, sk_tiempo_previsto, sk_tiempo_realizacion,
            sk_estudiante, sk_programa, sk_instrumento, sk_evento_indice,
            sk_momento, sk_estado_evaluacion,
            Oportunidad, EsElegible, EsCompletadaElegible,
            EsEnVentana, EsTardia, EsPendiente, EsVencida,
            PuntajeObtenido, NumeroVersion, id_resultado_vigente, id_ejecucion_etl
        )
        SELECT
            bc.id_oportunidad,
            v_sk_tiempo_corte,
            CAST(to_char(bc.fecha_prevista, 'YYYYMMDD') AS INT),
            CASE
                WHEN bc.fecha_realizacion IS NOT NULL THEN CAST(to_char(bc.fecha_realizacion, 'YYYYMMDD') AS INT)
                ELSE -1
            END,
            de.sk_estudiante,
            dp.sk_programa,

            di.sk_instrumento,
            COALESCE(devt.sk_evento_indice, -1),
            dmom.sk_momento,
            deval.sk_estado_evaluacion,
            1,
            bc.EsElegible,
            bc.EsCompletadaElegible,
            CAST(CASE WHEN bc.codigo_estado_eval = 'COMPLETADA_EN_VENTANA' THEN 1 ELSE 0 END AS SMALLINT),
            CAST(CASE WHEN bc.codigo_estado_eval = 'COMPLETADA_TARDIA'     THEN 1 ELSE 0 END AS SMALLINT),
            CAST(CASE WHEN bc.codigo_estado_eval = 'PENDIENTE_EN_VENTANA'  THEN 1 ELSE 0 END AS SMALLINT),
            CAST(CASE WHEN bc.codigo_estado_eval = 'VENCIDA'               THEN 1 ELSE 0 END AS SMALLINT),
            bc.puntaje_total,
            bc.numero_version,
            bc.id_resultado,
            v_id_ejecucion_etl
          FROM BaseCumplimiento bc
          JOIN LATERAL (
              SELECT de.sk_estudiante
                FROM dm.DimEstudiante de
               WHERE de.id_estudiante = bc.id_estudiante
                 AND v_fecha_corte BETWEEN de.fecha_vigencia_desde AND COALESCE(de.fecha_vigencia_hasta, DATE '9999-12-31')
               ORDER BY
                 CASE WHEN v_fecha_corte BETWEEN de.fecha_vigencia_desde AND COALESCE(de.fecha_vigencia_hasta, DATE '9999-12-31') THEN 0 ELSE 1 END,
                 de.fecha_vigencia_desde DESC,
                 de.es_actual DESC,
                 de.sk_estudiante DESC
               LIMIT 1
          ) de ON TRUE
          JOIN LATERAL (
              SELECT dp.sk_programa
                FROM dm.DimPrograma dp
               WHERE dp.id_programa = bc.id_programa
                 AND v_fecha_corte BETWEEN dp.fecha_vigencia_desde AND COALESCE(dp.fecha_vigencia_hasta, DATE '9999-12-31')
               ORDER BY
                 CASE WHEN v_fecha_corte BETWEEN dp.fecha_vigencia_desde AND COALESCE(dp.fecha_vigencia_hasta, DATE '9999-12-31') THEN 0 ELSE 1 END,
                 dp.fecha_vigencia_desde DESC,
                 dp.es_actual DESC,
                 dp.sk_programa DESC
               LIMIT 1
          ) dp ON TRUE
          JOIN LATERAL (
              SELECT di.sk_instrumento
                FROM dm.DimInstrumento di
               WHERE di.id_instrumento = bc.id_instrumento AND di.id_version_instrumento IS NOT DISTINCT FROM bc.id_version_instrumento
               ORDER BY
                 CASE WHEN di.id_version_instrumento IS NOT DISTINCT FROM bc.id_version_instrumento THEN 0 ELSE 1 END,
                 di.id_version_instrumento NULLS LAST
               LIMIT 1
          ) di ON TRUE
          LEFT JOIN LATERAL (
              SELECT devt.sk_evento_indice
                FROM dm.DimEventoIndice devt
               WHERE devt.id_evento_indice = bc.id_evento_indice
                 AND v_fecha_corte BETWEEN devt.fecha_vigencia_desde AND COALESCE(devt.fecha_vigencia_hasta, DATE '9999-12-31')
               ORDER BY
                 CASE WHEN v_fecha_corte BETWEEN devt.fecha_vigencia_desde AND COALESCE(devt.fecha_vigencia_hasta, DATE '9999-12-31') THEN 0 ELSE 1 END,
                 devt.fecha_vigencia_desde DESC,
                 devt.es_actual DESC,
                 devt.sk_evento_indice DESC
               LIMIT 1
          ) devt ON bc.id_evento_indice IS NOT NULL
          JOIN dm.DimMomento          dmom  ON dmom.codigo_momento = bc.momento
          JOIN dm.DimEstadoEvaluacion deval ON deval.codigo_estado = bc.codigo_estado_eval;

        GET DIAGNOSTICS v_filas_cumplimiento = ROW_COUNT;

        -- ====================================================================
        -- 7. CARGA DE dm.HechoResultadosEvaluacion (KPI-01, KPI-02, KPI-05)
        --    Solo pares válidos INICIAL-FINAL en ventana (en_ventana = 1),
        --    mismo estudiante, programa, instrumento, versión y mismo evento
        --    índice en PCL-5. Tardías y anomalías quedan excluidas.
        -- ====================================================================

        -- 7.1 Registrar incidencia si existen pares PCL-5 con eventos índice distintos en misma asignación
        INSERT INTO dm.etl_incidencias_calidad (
            id_ejecucion_etl, fecha_corte, regla_codigo, severidad,
            entidad_origen, id_registro_origen, detalle
        )
        SELECT DISTINCT
            v_id_ejecucion_etl,
            v_fecha_corte,
            'PCL5_EVENTO_INDICE_DISTINTO',
            'EXCLUSION',
            'dbo.asignaciones',
            op_i.id_asignacion,
            CONCAT(
                'Par PCL-5 con eventos índice distintos (Inicial=', COALESCE(CAST(op_i.id_evento_indice AS VARCHAR(20)), 'NULL'),
                ', Final=', COALESCE(CAST(op_f.id_evento_indice AS VARCHAR(20)), 'NULL'),
                '). Excluido de HechoResultadosEvaluacion.'
            )
          FROM pg_temp.src_oportunidades_evaluacion op_i
          JOIN pg_temp.tmp_resultados_al_corte r_i
            ON r_i.id_oportunidad = op_i.id_oportunidad
           AND r_i.en_ventana = 1
          JOIN pg_temp.src_oportunidades_evaluacion op_f
            ON op_f.id_asignacion = op_i.id_asignacion
           AND op_f.id_instrumento = op_i.id_instrumento
           AND op_f.momento = 'FINAL'
           AND op_f.aplicable = 1
          JOIN pg_temp.tmp_resultados_al_corte r_f
            ON r_f.id_oportunidad = op_f.id_oportunidad
           AND r_f.en_ventana = 1
         WHERE op_i.codigo_instrumento = 'PCL-5'
           AND op_i.momento = 'INICIAL'
           AND op_i.aplicable = 1
           AND COALESCE(op_i.id_evento_indice, -1) <> COALESCE(op_f.id_evento_indice, -1)
           AND NOT EXISTS (
               -- Solo reportar si no existe ya un par válido coincidente para ese evento
               SELECT 1
                 FROM pg_temp.src_oportunidades_evaluacion op_ok
                 JOIN pg_temp.tmp_resultados_al_corte r_ok
                   ON r_ok.id_oportunidad = op_ok.id_oportunidad
                  AND r_ok.en_ventana = 1
                WHERE op_ok.id_asignacion = op_i.id_asignacion
                  AND op_ok.id_instrumento = op_i.id_instrumento
                  AND op_ok.momento = 'FINAL'
                  AND op_ok.id_evento_indice = op_i.id_evento_indice
           );

        GET DIAGNOSTICS v_count = ROW_COUNT; v_incidencias := v_incidencias + v_count;

        -- 7.2 Registrar incidencia si un par en ventana tiene versiones de formulario incompatibles
        INSERT INTO dm.etl_incidencias_calidad (
            id_ejecucion_etl, fecha_corte, regla_codigo, severidad,
            entidad_origen, id_registro_origen, detalle
        )
        SELECT
            v_id_ejecucion_etl,
            v_fecha_corte,
            'VERSION_INSTRUMENTO_DISTINTA',
            'EXCLUSION',
            'dbo.asignaciones',
            op_i.id_asignacion,
            CONCAT(
                'Par ', op_i.codigo_instrumento, ' con versiones de formulario distintas (Inicial=',
                COALESCE(CAST(op_i.id_version_instrumento AS VARCHAR(20)), 'HEREDADO'),
                ', Final=', COALESCE(CAST(op_f.id_version_instrumento AS VARCHAR(20)), 'HEREDADO'),
                '). Excluido de HechoResultadosEvaluacion.'
            )
          FROM pg_temp.src_oportunidades_evaluacion op_i
          JOIN pg_temp.tmp_resultados_al_corte r_i
            ON r_i.id_oportunidad = op_i.id_oportunidad
           AND r_i.en_ventana = 1
          JOIN pg_temp.src_oportunidades_evaluacion op_f
            ON op_f.id_asignacion = op_i.id_asignacion
           AND op_f.id_instrumento = op_i.id_instrumento
           AND op_f.momento = 'FINAL'
           AND op_f.aplicable = 1
           AND (
               (op_i.codigo_instrumento = 'PSS-10' AND op_i.id_evento_indice IS NULL AND op_f.id_evento_indice IS NULL)
               OR
               (op_i.codigo_instrumento = 'PCL-5' AND op_i.id_evento_indice IS NOT NULL AND op_i.id_evento_indice = op_f.id_evento_indice)
           )
          JOIN pg_temp.tmp_resultados_al_corte r_f
            ON r_f.id_oportunidad = op_f.id_oportunidad
           AND r_f.en_ventana = 1
         WHERE op_i.momento = 'INICIAL'
           AND op_i.aplicable = 1
           AND COALESCE(op_i.id_version_instrumento, -1) <> COALESCE(op_f.id_version_instrumento, -1);

        GET DIAGNOSTICS v_count = ROW_COUNT; v_incidencias := v_incidencias + v_count;

        -- 7.3 Inserción de pares válidos limpios en dm.HechoResultadosEvaluacion
        WITH OportunidadesConDuplicado AS (
            SELECT r.id_oportunidad
              FROM pg_temp.tmp_resultados_al_corte r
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
              FROM pg_temp.src_oportunidades_evaluacion op
              JOIN pg_temp.tmp_resultados_al_corte r
                ON r.id_oportunidad = op.id_oportunidad
             WHERE op.aplicable = 1
               AND r.en_ventana = 1
               AND NOT EXISTS (
                   SELECT 1 FROM OportunidadesConDuplicado d WHERE d.id_oportunidad = op.id_oportunidad
               )
        ),
        ParesValidos AS (
            SELECT
                ini.id_asignacion,
                ini.id_estudiante,
                ini.id_programa,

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
              JOIN pg_temp.src_programas p ON p.id_programa = ini.id_programa
             WHERE ini.momento = 'INICIAL'
        )
        -- CARGA: inserta pares compatibles y sus medidas; no recalcula puntajes desde respuestas por ítem.
        INSERT INTO dm.HechoResultadosEvaluacion (
            sk_tiempo_corte, sk_tiempo_final, sk_estudiante, sk_programa,
            sk_instrumento, sk_evento_indice,
            id_asignacion, id_resultado_inicial, id_resultado_final, id_version_instrumento,
            ParesValidos, SumaInicial, SumaFinal, PuntosReduccion,
            EsReduccion, EsSinCambio, EsIncremento, CumpleMetaIndividual, id_ejecucion_etl
        )
        SELECT
            v_sk_tiempo_corte,
            CAST(to_char(pv.fecha_realizacion_final, 'YYYYMMDD') AS INT),
            de.sk_estudiante,
            dp.sk_programa,

            di.sk_instrumento,
            COALESCE(devt.sk_evento_indice, -1),
            pv.id_asignacion,
            pv.id_resultado_inicial,
            pv.id_resultado_final,
            pv.id_version_instrumento,
            1,
            pv.SumaInicial,
            pv.SumaFinal,
            pv.PuntosReduccion,
            CAST(CASE WHEN pv.PuntosReduccion > 0 THEN 1 ELSE 0 END AS SMALLINT),
            CAST(CASE WHEN pv.PuntosReduccion = 0 THEN 1 ELSE 0 END AS SMALLINT),
            CAST(CASE WHEN pv.PuntosReduccion < 0 THEN 1 ELSE 0 END AS SMALLINT),
            CAST(CASE WHEN pv.PuntosReduccion >= di.meta_reduccion_operativa THEN 1 ELSE 0 END AS SMALLINT),
            v_id_ejecucion_etl
          FROM ParesValidos pv
          JOIN LATERAL (
              SELECT de.sk_estudiante
                FROM dm.DimEstudiante de
               WHERE de.id_estudiante = pv.id_estudiante
                 AND v_fecha_corte BETWEEN de.fecha_vigencia_desde AND COALESCE(de.fecha_vigencia_hasta, DATE '9999-12-31')
               ORDER BY
                 CASE WHEN v_fecha_corte BETWEEN de.fecha_vigencia_desde AND COALESCE(de.fecha_vigencia_hasta, DATE '9999-12-31') THEN 0 ELSE 1 END,
                 de.fecha_vigencia_desde DESC,
                 de.es_actual DESC,
                 de.sk_estudiante DESC
               LIMIT 1
          ) de ON TRUE
          JOIN LATERAL (
              SELECT dp.sk_programa
                FROM dm.DimPrograma dp
               WHERE dp.id_programa = pv.id_programa
                 AND v_fecha_corte BETWEEN dp.fecha_vigencia_desde AND COALESCE(dp.fecha_vigencia_hasta, DATE '9999-12-31')
               ORDER BY
                 CASE WHEN v_fecha_corte BETWEEN dp.fecha_vigencia_desde AND COALESCE(dp.fecha_vigencia_hasta, DATE '9999-12-31') THEN 0 ELSE 1 END,
                 dp.fecha_vigencia_desde DESC,
                 dp.es_actual DESC,
                 dp.sk_programa DESC
               LIMIT 1
          ) dp ON TRUE
          JOIN LATERAL (
              SELECT di.sk_instrumento, di.meta_reduccion_operativa
                FROM dm.DimInstrumento di
               WHERE di.id_instrumento = pv.id_instrumento AND di.id_version_instrumento IS NOT DISTINCT FROM pv.id_version_instrumento
               ORDER BY
                 CASE WHEN di.id_version_instrumento IS NOT DISTINCT FROM pv.id_version_instrumento THEN 0 ELSE 1 END,
                 di.id_version_instrumento NULLS LAST
               LIMIT 1
          ) di ON TRUE
          LEFT JOIN LATERAL (
              SELECT devt.sk_evento_indice
                FROM dm.DimEventoIndice devt
               WHERE devt.id_evento_indice = pv.id_evento_indice
                 AND v_fecha_corte BETWEEN devt.fecha_vigencia_desde AND COALESCE(devt.fecha_vigencia_hasta, DATE '9999-12-31')
               ORDER BY
                 CASE WHEN v_fecha_corte BETWEEN devt.fecha_vigencia_desde AND COALESCE(devt.fecha_vigencia_hasta, DATE '9999-12-31') THEN 0 ELSE 1 END,
                 devt.fecha_vigencia_desde DESC,
                 devt.es_actual DESC,
                 devt.sk_evento_indice DESC
               LIMIT 1
          ) devt ON pv.id_evento_indice IS NOT NULL;

        GET DIAGNOSTICS v_filas_resultados = ROW_COUNT;


 -- AUDITORÍA: los contadores describen filas insertadas e incidencias de esta ejecución.
 UPDATE dm.etl_log_ejecuciones SET fin_ejecucion=clock_timestamp(),estado='EXITOSO',filas_continuidad=v_filas_continuidad,filas_cumplimiento=v_filas_cumplimiento,filas_resultados=v_filas_resultados,incidencias_detectadas=v_incidencias,mensaje='Carga completa' WHERE id_ejecucion_etl=v_id_ejecucion_etl;
 EXCEPTION WHEN OTHERS THEN
 -- PostgreSQL revierte el bloque interno, incluidas dimensiones, hechos e incidencias allí generadas.
 -- Conserva el corte previo y registra ERROR; el log persiste solo si la transacción externa confirma.
 UPDATE dm.etl_log_ejecuciones SET fin_ejecucion=clock_timestamp(),estado='ERROR',mensaje=left(SQLERRM,500) WHERE id_ejecucion_etl=v_id_ejecucion_etl;
 END;
 -- Devuelve el ID, no todos los hechos. NestJS consulta el log, confirma y evalúa EXITOSO/ERROR.
 -- La función no hace COMMIT: esa responsabilidad pertenece al coordinador EtlService.run().
 RETURN v_id_ejecucion_etl;
END;
$$;
