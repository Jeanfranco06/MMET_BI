-- ============================================================================
-- ARCHIVO: db/dm/02_etl/03_cargar_hechos.sql
-- PROPÓSITO: Reconstrucción temporal al corte, detección de incidencias y carga
--            modular de hechos mediante MERGE (compatible con PG 15–18).
--            Soporta transporte canónico JSONB y transporte directo postgres_fdw.
-- ============================================================================

-- 1. Reconstrucción temporal de historiales vigentes a v_fecha_corte
CREATE OR REPLACE FUNCTION dm.reconstruir_fuentes_al_corte(v_fecha_corte DATE) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  CREATE TEMP TABLE tmp_historial_asig_al_corte ON COMMIT DROP AS
  SELECT h.*
  FROM pg_temp.src_historial_estados_asignacion h
  WHERE h.estado_registro = 'VIGENTE'
     OR (
       h.estado_registro = 'ANULADO'
       AND h.anulado_en IS NOT NULL
       AND (h.anulado_en AT TIME ZONE 'America/Lima')::date > v_fecha_corte
     );
  CREATE INDEX ON pg_temp.tmp_historial_asig_al_corte (id_asignacion, fecha_efectiva DESC, id_historial_asignacion DESC);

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
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_temp.src_historial_estados_sesion hs
    WHERE hs.id_sesion = s.id_sesion
      AND hs.estado_anterior IS NULL
      AND (hs.fecha_cambio AT TIME ZONE 'America/Lima')::date > v_fecha_corte
  );
  CREATE INDEX ON pg_temp.tmp_sesiones_al_corte (id_programa, fecha_sesion);

  -- Asistencias vigentes al corte: vía rápida si no hay historial de correcciones,
  -- o reconstrucción punto-en-el-tiempo (PreAsis/PostAsis) cuando existen cambios registrados.
  IF NOT EXISTS (SELECT 1 FROM pg_temp.src_historial_asistencias LIMIT 1) THEN
    CREATE TEMP TABLE tmp_asistencias_al_corte ON COMMIT DROP AS
    SELECT id_asignacion, id_sesion, estado_asistencia, minutos_asistidos
    FROM pg_temp.src_asistencias
    WHERE estado_asistencia IS NOT NULL;
  ELSE
    CREATE TEMP TABLE tmp_asistencias_al_corte ON COMMIT DROP AS
    WITH ParesAsis AS (
      SELECT id_asignacion, id_sesion FROM pg_temp.src_asistencias
      UNION
      SELECT id_asignacion, id_sesion FROM pg_temp.src_historial_asistencias
    ),
    PreAsis AS (
      SELECT DISTINCT ON (ha.id_asignacion, ha.id_sesion)
        ha.id_asignacion, ha.id_sesion, ha.tipo_operacion, ha.estado_nuevo, ha.minutos_nuevos
      FROM pg_temp.src_historial_asistencias ha
      WHERE (ha.fecha_cambio AT TIME ZONE 'America/Lima')::date <= v_fecha_corte
      ORDER BY ha.id_asignacion, ha.id_sesion, ha.fecha_cambio DESC, ha.id_historial_asistencia DESC
    ),
    PostAsis AS (
      SELECT DISTINCT ON (ha.id_asignacion, ha.id_sesion)
        ha.id_asignacion, ha.id_sesion, ha.tipo_operacion, ha.estado_anterior, ha.minutos_anteriores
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
        CASE WHEN pre.tipo_operacion IS NULL THEN post.tipo_operacion END     AS post_op,
        CASE WHEN pre.tipo_operacion IS NULL THEN post.estado_anterior END    AS post_estado_ant,
        CASE WHEN pre.tipo_operacion IS NULL THEN post.minutos_anteriores END AS post_mins_ant,
        cur.estado_asistencia AS cur_estado,
        cur.minutos_asistidos AS cur_mins
      FROM ParesAsis pa
      LEFT JOIN PreAsis pre ON pre.id_asignacion = pa.id_asignacion AND pre.id_sesion = pa.id_sesion
      LEFT JOIN PostAsis post ON post.id_asignacion = pa.id_asignacion AND post.id_sesion = pa.id_sesion
      LEFT JOIN pg_temp.src_asistencias cur ON cur.id_asignacion = pa.id_asignacion AND cur.id_sesion = pa.id_sesion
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
  END IF;
  CREATE INDEX ON pg_temp.tmp_asistencias_al_corte (id_asignacion, id_sesion);

  CREATE TEMP TABLE tmp_resultados_al_corte ON COMMIT DROP AS
  SELECT
    r.id_resultado, r.id_oportunidad, r.puntaje_total,
    r.numero_version, r.fecha_realizacion, r.en_ventana
  FROM pg_temp.src_resultados_evaluacion r
  WHERE r.fecha_realizacion <= v_fecha_corte
    AND (
      (
        r.vigente_desde IS NOT NULL
        AND (r.vigente_desde AT TIME ZONE 'America/Lima')::date <= v_fecha_corte
        AND (r.vigente_hasta IS NULL OR (r.vigente_hasta AT TIME ZONE 'America/Lima')::date > v_fecha_corte)
        AND r.estado_validez IN ('VALIDO', 'REEMPLAZADO', 'ANULADO')
      )
      OR (
        r.vigente_desde IS NULL
        AND r.es_vigente = 1
        AND r.estado_validez = 'VALIDO'
      )
    );
  CREATE INDEX ON pg_temp.tmp_resultados_al_corte (id_oportunidad);

  ANALYZE pg_temp.tmp_historial_asig_al_corte;
  ANALYZE pg_temp.tmp_sesiones_al_corte;
  ANALYZE pg_temp.tmp_asistencias_al_corte;
  ANALYZE pg_temp.tmp_resultados_al_corte;
END;
$$;

-- 2. Carga de dm.HechoContinuidad y dm.ResumenSesionesCorte mediante MERGE
DROP FUNCTION IF EXISTS dm.cargar_hecho_continuidad(DATE, INT, BIGINT);
DROP FUNCTION IF EXISTS dm.cargar_hecho_continuidad(DATE, INT, BIGINT, BOOLEAN);

CREATE OR REPLACE FUNCTION dm.cargar_hecho_continuidad(
  v_fecha_corte DATE,
  v_sk_tiempo_corte INT,
  v_id_ejecucion_etl BIGINT,
  p_solo_activos BOOLEAN DEFAULT FALSE
) RETURNS INT
LANGUAGE plpgsql AS $$
DECLARE
  v_filas INT := 0;
BEGIN
  CREATE TEMP TABLE tmp_src_continuidad ON COMMIT DROP AS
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
      ORDER BY h.fecha_efectiva DESC, CASE WHEN h.estado_nuevo = 'INSCRITO' THEN 0 ELSE 1 END DESC, h.id_historial_asignacion DESC
      LIMIT 1
    ) hc ON TRUE
    WHERE a.fecha_inscripcion <= v_fecha_corte
  ),
  SesionesHabilitadas AS (
    SELECT ba.id_asignacion, s.id_sesion, s.fecha_sesion, s.numero_sesion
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
      ORDER BY h.fecha_efectiva DESC, CASE WHEN h.estado_nuevo = 'INSCRITO' THEN 0 ELSE 1 END DESC, h.id_historial_asignacion DESC
      LIMIT 1
    ) hs ON TRUE
    WHERE COALESCE(hs.estado_en_sesion, CASE WHEN ba.fecha_retiro IS NOT NULL AND s.fecha_sesion >= ba.fecha_retiro THEN 'RETIRADO' ELSE 'ACTIVO' END) <> 'RETIRADO'
  ),
  SesionesExigiblesDetalle AS (
    SELECT
      sh.id_asignacion,
      sh.id_sesion,
      sh.fecha_sesion,
      asis.estado_asistencia,
      COALESCE(asis.minutos_asistidos, 0) AS minutos_asistidos,
      ROW_NUMBER() OVER (PARTITION BY sh.id_asignacion ORDER BY sh.fecha_sesion DESC, sh.numero_sesion DESC) AS rn_reciente
    FROM SesionesHabilitadas sh
    LEFT JOIN pg_temp.tmp_asistencias_al_corte asis
      ON asis.id_asignacion = sh.id_asignacion AND asis.id_sesion = sh.id_sesion
  ),
  ResumenAsistencia AS (
    SELECT
      ba.id_asignacion, ba.id_estudiante, ba.id_programa, ba.es_retirado_al_corte,
      COUNT(d.id_sesion)::int AS sesiones_exigibles,
      COUNT(*) FILTER (WHERE d.estado_asistencia = 'ASISTIO')::int AS asistencias,
      COUNT(*) FILTER (WHERE d.estado_asistencia = 'INASISTENCIA')::int AS inasistencias,
      COALESCE(SUM(d.minutos_asistidos) FILTER (WHERE d.estado_asistencia = 'ASISTIO'), 0)::int AS minutos_asistidos,
      MIN(d.fecha_sesion) FILTER (WHERE d.estado_asistencia = 'ASISTIO') AS fecha_primera_asistencia,
      MAX(d.fecha_sesion) FILTER (WHERE d.estado_asistencia = 'ASISTIO') AS fecha_ultima_asistencia,
      MAX(CASE WHEN d.rn_reciente = 1 AND d.estado_asistencia = 'ASISTIO' THEN 1 ELSE 0 END) AS asistio_ultima,
      MAX(CASE WHEN d.rn_reciente <= 3 AND d.estado_asistencia = 'ASISTIO' THEN 1 ELSE 0 END) AS asistio_ultimas_3
    FROM BaseAsignaciones ba
    LEFT JOIN SesionesExigiblesDetalle d ON d.id_asignacion = ba.id_asignacion
    GROUP BY ba.id_asignacion, ba.id_estudiante, ba.id_programa, ba.es_retirado_al_corte
  ),
  Clasificado AS (
    SELECT
      ra.*,
      CASE WHEN ra.sesiones_exigibles >= 3 THEN 1::smallint ELSE 0::smallint END AS EsEvaluable,
      CASE
        WHEN ra.es_retirado_al_corte = 1 THEN 'RETIRADO'
        WHEN ra.sesiones_exigibles < 3 THEN 'NO_EVALUABLE'
        WHEN ra.asistio_ultima = 1 THEN 'ACTIVO'
        WHEN ra.asistio_ultimas_3 = 1 THEN 'EN_RIESGO'
        ELSE 'ABANDONO'
      END AS codigo_estado
    FROM ResumenAsistencia ra
  )
  SELECT
    v_sk_tiempo_corte AS sk_tiempo_corte,
    de.sk_estudiante,
    dp.sk_programa,
    dec.sk_estado_continuidad,
    c.id_asignacion,
    c.EsEvaluable AS esevaluable,
    CASE WHEN c.codigo_estado IN ('ACTIVO', 'EN_RIESGO') AND c.EsEvaluable = 1 THEN 1::smallint ELSE 0::smallint END AS continua,
    c.sesiones_exigibles AS sesionesexigibles,
    c.asistencias,
    c.inasistencias,
    c.minutos_asistidos AS minutosasistidos,
    c.fecha_primera_asistencia,
    c.fecha_ultima_asistencia
  FROM Clasificado c
  JOIN LATERAL (
    SELECT de.sk_estudiante FROM dm.DimEstudiante de
    WHERE de.id_estudiante = c.id_estudiante
      AND v_fecha_corte BETWEEN de.fecha_vigencia_desde AND COALESCE(de.fecha_vigencia_hasta, DATE '9999-12-31')
    ORDER BY de.fecha_vigencia_desde DESC, de.es_actual DESC, de.sk_estudiante DESC LIMIT 1
  ) de ON TRUE
  JOIN LATERAL (
    SELECT dp.sk_programa FROM dm.DimPrograma dp
    WHERE dp.id_programa = c.id_programa
      AND v_fecha_corte BETWEEN dp.fecha_vigencia_desde AND COALESCE(dp.fecha_vigencia_hasta, DATE '9999-12-31')
    ORDER BY dp.fecha_vigencia_desde DESC, dp.es_actual DESC, dp.sk_programa DESC LIMIT 1
  ) dp ON TRUE
  JOIN dm.DimEstadoContinuidad dec ON dec.codigo_estado = c.codigo_estado AND dec.esevaluable = c.EsEvaluable;

  CREATE INDEX ON pg_temp.tmp_src_continuidad (sk_estudiante, sk_programa);
  ANALYZE pg_temp.tmp_src_continuidad;

  MERGE INTO dm.HechoContinuidad AS dim
  USING pg_temp.tmp_src_continuidad AS src
  ON dim.sk_estudiante = src.sk_estudiante
     AND dim.sk_programa = src.sk_programa
     AND dim.sk_tiempo_corte = src.sk_tiempo_corte
  WHEN MATCHED AND (
    dim.sk_estado_continuidad    IS DISTINCT FROM src.sk_estado_continuidad OR
    dim.id_asignacion            IS DISTINCT FROM src.id_asignacion OR
    dim.esevaluable              IS DISTINCT FROM src.esevaluable OR
    dim.continua                 IS DISTINCT FROM src.continua OR
    dim.sesionesexigibles        IS DISTINCT FROM src.sesionesexigibles OR
    dim.asistencias              IS DISTINCT FROM src.asistencias OR
    dim.inasistencias            IS DISTINCT FROM src.inasistencias OR
    dim.minutosasistidos         IS DISTINCT FROM src.minutosasistidos OR
    dim.fecha_primera_asistencia IS DISTINCT FROM src.fecha_primera_asistencia OR
    dim.fecha_ultima_asistencia  IS DISTINCT FROM src.fecha_ultima_asistencia
  ) THEN
    UPDATE SET
      sk_estado_continuidad    = src.sk_estado_continuidad,
      id_asignacion            = src.id_asignacion,
      esevaluable              = src.esevaluable,
      continua                 = src.continua,
      sesionesexigibles        = src.sesionesexigibles,
      asistencias              = src.asistencias,
      inasistencias            = src.inasistencias,
      minutosasistidos         = src.minutosasistidos,
      fecha_primera_asistencia = src.fecha_primera_asistencia,
      fecha_ultima_asistencia  = src.fecha_ultima_asistencia,
      id_ejecucion_etl         = v_id_ejecucion_etl
  WHEN NOT MATCHED THEN
    INSERT (
      sk_tiempo_corte, sk_estudiante, sk_programa, sk_estado_continuidad,
      id_asignacion, esevaluable, continua, sesionesexigibles,
      asistencias, inasistencias, minutosasistidos,
      fecha_primera_asistencia, fecha_ultima_asistencia, id_ejecucion_etl
    )
    VALUES (
      src.sk_tiempo_corte, src.sk_estudiante, src.sk_programa, src.sk_estado_continuidad,
      src.id_asignacion, src.esevaluable, src.continua, src.sesionesexigibles,
      src.asistencias, src.inasistencias, src.minutosasistidos,
      src.fecha_primera_asistencia, src.fecha_ultima_asistencia, v_id_ejecucion_etl
    );

  SELECT COUNT(*)::int INTO v_filas FROM pg_temp.tmp_src_continuidad;

  -- Limpieza selectiva solo en carga completa y únicamente si quedaron filas huérfanas
  IF NOT p_solo_activos AND (SELECT COUNT(*) FROM dm.HechoContinuidad WHERE sk_tiempo_corte = v_sk_tiempo_corte) > v_filas THEN
    DELETE FROM dm.HechoContinuidad dim
    WHERE dim.sk_tiempo_corte = v_sk_tiempo_corte
      AND NOT EXISTS (
        SELECT 1 FROM pg_temp.tmp_src_continuidad src
        WHERE src.sk_estudiante = dim.sk_estudiante AND src.sk_programa = dim.sk_programa
      );
  END IF;

  -- ResumenSesionesCorte siempre refleja el total de sesiones realizadas al corte (en modo rápido preserva el total global)
  IF NOT p_solo_activos OR NOT EXISTS (SELECT 1 FROM dm.ResumenSesionesCorte WHERE sk_tiempo_corte = v_sk_tiempo_corte) THEN
    MERGE INTO dm.ResumenSesionesCorte AS dim
    USING (
      SELECT v_sk_tiempo_corte AS sk_tiempo_corte, COUNT(*)::int AS sesiones_realizadas
      FROM pg_temp.tmp_sesiones_al_corte s
      WHERE s.estado_sesion = 'REALIZADA' AND s.fecha_sesion <= v_fecha_corte
    ) AS src
    ON dim.sk_tiempo_corte = src.sk_tiempo_corte
    WHEN MATCHED AND dim.sesiones_realizadas IS DISTINCT FROM src.sesiones_realizadas THEN
      UPDATE SET sesiones_realizadas = src.sesiones_realizadas, id_ejecucion_etl = v_id_ejecucion_etl
    WHEN NOT MATCHED THEN
      INSERT (sk_tiempo_corte, sesiones_realizadas, id_ejecucion_etl)
      VALUES (src.sk_tiempo_corte, src.sesiones_realizadas, v_id_ejecucion_etl);
  END IF;

  RETURN v_filas;
END;
$$;

-- 3. Carga de dm.HechoCumplimientoEvaluaciones mediante MERGE
DROP FUNCTION IF EXISTS dm.cargar_hecho_cumplimiento(DATE, INT, BIGINT);
DROP FUNCTION IF EXISTS dm.cargar_hecho_cumplimiento(DATE, INT, BIGINT, BOOLEAN);

CREATE OR REPLACE FUNCTION dm.cargar_hecho_cumplimiento(
  v_fecha_corte DATE,
  v_sk_tiempo_corte INT,
  v_id_ejecucion_etl BIGINT,
  p_solo_activos BOOLEAN DEFAULT FALSE
) RETURNS INT
LANGUAGE plpgsql AS $$
DECLARE
  v_filas INT := 0;
BEGIN
  CREATE TEMP TABLE tmp_src_cumplimiento ON COMMIT DROP AS
  WITH OportunidadesConDuplicado AS (
    SELECT r.id_oportunidad
    FROM pg_temp.tmp_resultados_al_corte r
    GROUP BY r.id_oportunidad
    HAVING COUNT(*) > 1
  ),
  ResultadoVigenteUnico AS (
    SELECT r.id_oportunidad, r.id_resultado, r.puntaje_total, r.numero_version, r.fecha_realizacion, r.en_ventana
    FROM pg_temp.tmp_resultados_al_corte r
    WHERE NOT EXISTS (SELECT 1 FROM OportunidadesConDuplicado d WHERE d.id_oportunidad = r.id_oportunidad)
  ),
  BaseCumplimiento AS (
    SELECT
      op.id_oportunidad, op.id_estudiante, op.id_programa,
      op.id_instrumento, op.id_version_instrumento, op.id_evento_indice,
      op.momento, op.fecha_ventana_fin, op.fecha_prevista,
      rv.id_resultado, rv.puntaje_total, rv.numero_version, rv.fecha_realizacion,
      CASE WHEN op.fecha_prevista <= v_fecha_corte THEN 1::smallint ELSE 0::smallint END AS EsElegible,
      CASE WHEN op.fecha_prevista <= v_fecha_corte AND rv.id_resultado IS NOT NULL THEN 1::smallint ELSE 0::smallint END AS EsCompletadaElegible,
      CASE
        WHEN rv.id_resultado IS NOT NULL AND rv.en_ventana = 1 THEN 'COMPLETADA_EN_VENTANA'
        WHEN rv.id_resultado IS NOT NULL AND rv.en_ventana = 0 THEN 'COMPLETADA_TARDIA'
        WHEN rv.id_resultado IS NULL AND op.fecha_ventana_fin >= v_fecha_corte THEN 'PENDIENTE_EN_VENTANA'
        ELSE 'VENCIDA'
      END AS codigo_estado_eval
    FROM pg_temp.src_oportunidades_evaluacion op
    JOIN pg_temp.src_programas p ON p.id_programa = op.id_programa
    LEFT JOIN ResultadoVigenteUnico rv ON rv.id_oportunidad = op.id_oportunidad
    WHERE op.aplicable = 1 AND op.fecha_ventana_inicio <= v_fecha_corte
  )
  SELECT
    bc.id_oportunidad,
    v_sk_tiempo_corte AS sk_tiempo_corte,
    to_char(bc.fecha_prevista, 'YYYYMMDD')::int AS sk_tiempo_previsto,
    CASE WHEN bc.fecha_realizacion IS NOT NULL THEN to_char(bc.fecha_realizacion, 'YYYYMMDD')::int ELSE -1 END AS sk_tiempo_realizacion,
    de.sk_estudiante,
    dp.sk_programa,
    di.sk_instrumento,
    COALESCE(devt.sk_evento_indice, -1) AS sk_evento_indice,
    dmom.sk_momento,
    deval.sk_estado_evaluacion,
    1::smallint AS oportunidad,
    bc.EsElegible AS eselegible,
    bc.EsCompletadaElegible AS escompletadaelegible,
    CASE WHEN bc.codigo_estado_eval = 'COMPLETADA_EN_VENTANA' THEN 1::smallint ELSE 0::smallint END AS esenventana,
    CASE WHEN bc.codigo_estado_eval = 'COMPLETADA_TARDIA'     THEN 1::smallint ELSE 0::smallint END AS estardia,
    CASE WHEN bc.codigo_estado_eval = 'PENDIENTE_EN_VENTANA'  THEN 1::smallint ELSE 0::smallint END AS espendiente,
    CASE WHEN bc.codigo_estado_eval = 'VENCIDA'               THEN 1::smallint ELSE 0::smallint END AS esvencida,
    bc.puntaje_total AS puntajeobtenido,
    bc.numero_version AS numeroversion,
    bc.id_resultado AS id_resultado_vigente
  FROM BaseCumplimiento bc
  JOIN LATERAL (
    SELECT de.sk_estudiante FROM dm.DimEstudiante de
    WHERE de.id_estudiante = bc.id_estudiante
      AND v_fecha_corte BETWEEN de.fecha_vigencia_desde AND COALESCE(de.fecha_vigencia_hasta, DATE '9999-12-31')
    ORDER BY de.fecha_vigencia_desde DESC, de.es_actual DESC, de.sk_estudiante DESC LIMIT 1
  ) de ON TRUE
  JOIN LATERAL (
    SELECT dp.sk_programa FROM dm.DimPrograma dp
    WHERE dp.id_programa = bc.id_programa
      AND v_fecha_corte BETWEEN dp.fecha_vigencia_desde AND COALESCE(dp.fecha_vigencia_hasta, DATE '9999-12-31')
    ORDER BY dp.fecha_vigencia_desde DESC, dp.es_actual DESC, dp.sk_programa DESC LIMIT 1
  ) dp ON TRUE
  JOIN LATERAL (
    SELECT di.sk_instrumento FROM dm.DimInstrumento di
    WHERE di.id_instrumento = bc.id_instrumento AND di.id_version_instrumento IS NOT DISTINCT FROM bc.id_version_instrumento
    ORDER BY di.id_version_instrumento NULLS LAST LIMIT 1
  ) di ON TRUE
  LEFT JOIN LATERAL (
    SELECT devt.sk_evento_indice FROM dm.DimEventoIndice devt
    WHERE devt.id_evento_indice = bc.id_evento_indice
      AND v_fecha_corte BETWEEN devt.fecha_vigencia_desde AND COALESCE(devt.fecha_vigencia_hasta, DATE '9999-12-31')
    ORDER BY devt.fecha_vigencia_desde DESC, devt.es_actual DESC, devt.sk_evento_indice DESC LIMIT 1
  ) devt ON bc.id_evento_indice IS NOT NULL
  JOIN dm.DimMomento dmom ON dmom.codigo_momento = bc.momento
  JOIN dm.DimEstadoEvaluacion deval ON deval.codigo_estado = bc.codigo_estado_eval;

  CREATE INDEX ON pg_temp.tmp_src_cumplimiento (id_oportunidad);
  ANALYZE pg_temp.tmp_src_cumplimiento;

  MERGE INTO dm.HechoCumplimientoEvaluaciones AS dim
  USING pg_temp.tmp_src_cumplimiento AS src
  ON dim.id_oportunidad = src.id_oportunidad AND dim.sk_tiempo_corte = src.sk_tiempo_corte
  WHEN MATCHED AND (
    dim.sk_tiempo_previsto    IS DISTINCT FROM src.sk_tiempo_previsto OR
    dim.sk_tiempo_realizacion IS DISTINCT FROM src.sk_tiempo_realizacion OR
    dim.sk_estudiante         IS DISTINCT FROM src.sk_estudiante OR
    dim.sk_programa           IS DISTINCT FROM src.sk_programa OR
    dim.sk_instrumento        IS DISTINCT FROM src.sk_instrumento OR
    dim.sk_evento_indice      IS DISTINCT FROM src.sk_evento_indice OR
    dim.sk_momento            IS DISTINCT FROM src.sk_momento OR
    dim.sk_estado_evaluacion  IS DISTINCT FROM src.sk_estado_evaluacion OR
    dim.eselegible            IS DISTINCT FROM src.eselegible OR
    dim.escompletadaelegible  IS DISTINCT FROM src.escompletadaelegible OR
    dim.esenventana           IS DISTINCT FROM src.esenventana OR
    dim.estardia              IS DISTINCT FROM src.estardia OR
    dim.espendiente           IS DISTINCT FROM src.espendiente OR
    dim.esvencida             IS DISTINCT FROM src.esvencida OR
    dim.puntajeobtenido       IS DISTINCT FROM src.puntajeobtenido OR
    dim.numeroversion         IS DISTINCT FROM src.numeroversion OR
    dim.id_resultado_vigente  IS DISTINCT FROM src.id_resultado_vigente
  ) THEN
    UPDATE SET
      sk_tiempo_previsto    = src.sk_tiempo_previsto,
      sk_tiempo_realizacion = src.sk_tiempo_realizacion,
      sk_estudiante         = src.sk_estudiante,
      sk_programa           = src.sk_programa,
      sk_instrumento        = src.sk_instrumento,
      sk_evento_indice      = src.sk_evento_indice,
      sk_momento            = src.sk_momento,
      sk_estado_evaluacion  = src.sk_estado_evaluacion,
      eselegible            = src.eselegible,
      escompletadaelegible  = src.escompletadaelegible,
      esenventana           = src.esenventana,
      estardia              = src.estardia,
      espendiente           = src.espendiente,
      esvencida             = src.esvencida,
      puntajeobtenido       = src.puntajeobtenido,
      numeroversion         = src.numeroversion,
      id_resultado_vigente  = src.id_resultado_vigente,
      id_ejecucion_etl      = v_id_ejecucion_etl
  WHEN NOT MATCHED THEN
    INSERT (
      id_oportunidad, sk_tiempo_corte, sk_tiempo_previsto, sk_tiempo_realizacion,
      sk_estudiante, sk_programa, sk_instrumento, sk_evento_indice,
      sk_momento, sk_estado_evaluacion, oportunidad, eselegible, escompletadaelegible,
      esenventana, estardia, espendiente, esvencida,
      puntajeobtenido, numeroversion, id_resultado_vigente, id_ejecucion_etl
    )
    VALUES (
      src.id_oportunidad, src.sk_tiempo_corte, src.sk_tiempo_previsto, src.sk_tiempo_realizacion,
      src.sk_estudiante, src.sk_programa, src.sk_instrumento, src.sk_evento_indice,
      src.sk_momento, src.sk_estado_evaluacion, src.oportunidad, src.eselegible, src.escompletadaelegible,
      src.esenventana, src.estardia, src.espendiente, src.esvencida,
      src.puntajeobtenido, src.numeroversion, src.id_resultado_vigente, v_id_ejecucion_etl
    );

  SELECT COUNT(*)::int INTO v_filas FROM pg_temp.tmp_src_cumplimiento;

  IF NOT p_solo_activos AND (SELECT COUNT(*) FROM dm.HechoCumplimientoEvaluaciones WHERE sk_tiempo_corte = v_sk_tiempo_corte) > v_filas THEN
    DELETE FROM dm.HechoCumplimientoEvaluaciones dim
    WHERE dim.sk_tiempo_corte = v_sk_tiempo_corte
      AND NOT EXISTS (
        SELECT 1 FROM pg_temp.tmp_src_cumplimiento src WHERE src.id_oportunidad = dim.id_oportunidad
      );
  END IF;

  RETURN v_filas;
END;
$$;

-- 4. Detección de incidencias y carga de dm.HechoResultadosEvaluacion mediante MERGE
DROP FUNCTION IF EXISTS dm.cargar_hecho_resultados(DATE, INT, BIGINT);
DROP FUNCTION IF EXISTS dm.cargar_hecho_resultados(DATE, INT, BIGINT, BOOLEAN);

CREATE OR REPLACE FUNCTION dm.cargar_hecho_resultados(
  v_fecha_corte DATE,
  v_sk_tiempo_corte INT,
  v_id_ejecucion_etl BIGINT,
  p_solo_activos BOOLEAN DEFAULT FALSE,
  OUT p_filas INT,
  OUT p_incidencias INT
)
LANGUAGE plpgsql AS $$
DECLARE
  v_cnt INT := 0;
BEGIN
  p_incidencias := 0;

  -- Incidencia 1: Oportunidades con más de un resultado vigente al corte
  INSERT INTO dm.etl_incidencias_calidad (
    id_ejecucion_etl, fecha_corte, regla_codigo, severidad, entidad_origen, id_registro_origen, detalle
  )
  SELECT
    v_id_ejecucion_etl, v_fecha_corte, 'DUPLICADO_RESULTADO_VIGENTE', 'EXCLUSION',
    'dbo.oportunidades_evaluacion', r.id_oportunidad,
    CONCAT('Oportunidad con ', COUNT(*), ' resultados vigentes al corte ', to_char(v_fecha_corte, 'YYYY-MM-DD'), '. Excluida del hecho de resultados.')
  FROM pg_temp.tmp_resultados_al_corte r
  GROUP BY r.id_oportunidad
  HAVING COUNT(*) > 1;
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  p_incidencias := p_incidencias + v_cnt;

  -- Incidencia 2: Pares PCL-5 en ventana con evento índice distinto
  INSERT INTO dm.etl_incidencias_calidad (
    id_ejecucion_etl, fecha_corte, regla_codigo, severidad, entidad_origen, id_registro_origen, detalle
  )
  SELECT
    v_id_ejecucion_etl, v_fecha_corte, 'EVENTO_INDICE_DISTINTO', 'EXCLUSION',
    'dbo.asignaciones', op_i.id_asignacion,
    CONCAT(
      'Par PCL-5 con evento índice distinto entre momentos (Inicial=',
      COALESCE(CAST(op_i.id_evento_indice AS VARCHAR(20)), 'NULL'),
      ', Final=', COALESCE(CAST(op_f.id_evento_indice AS VARCHAR(20)), 'NULL'),
      '). Excluido de HechoResultadosEvaluacion.'
    )
  FROM pg_temp.src_oportunidades_evaluacion op_i
  JOIN pg_temp.tmp_resultados_al_corte r_i ON r_i.id_oportunidad = op_i.id_oportunidad AND r_i.en_ventana = 1
  JOIN pg_temp.src_oportunidades_evaluacion op_f
    ON op_f.id_asignacion = op_i.id_asignacion AND op_f.id_instrumento = op_i.id_instrumento
   AND op_f.momento = 'FINAL' AND op_f.aplicable = 1
  JOIN pg_temp.tmp_resultados_al_corte r_f ON r_f.id_oportunidad = op_f.id_oportunidad AND r_f.en_ventana = 1
  WHERE op_i.codigo_instrumento = 'PCL-5' AND op_i.momento = 'INICIAL' AND op_i.aplicable = 1
    AND COALESCE(op_i.id_evento_indice, -1) <> COALESCE(op_f.id_evento_indice, -1)
    AND NOT EXISTS (
      SELECT 1 FROM pg_temp.src_oportunidades_evaluacion op_ok
      JOIN pg_temp.tmp_resultados_al_corte r_ok ON r_ok.id_oportunidad = op_ok.id_oportunidad AND r_ok.en_ventana = 1
      WHERE op_ok.id_asignacion = op_i.id_asignacion AND op_ok.id_instrumento = op_i.id_instrumento
        AND op_ok.momento = 'FINAL' AND op_ok.id_evento_indice = op_i.id_evento_indice
    );
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  p_incidencias := p_incidencias + v_cnt;

  -- Incidencia 3: Pares en ventana con versiones de formulario incompatibles
  INSERT INTO dm.etl_incidencias_calidad (
    id_ejecucion_etl, fecha_corte, regla_codigo, severidad, entidad_origen, id_registro_origen, detalle
  )
  SELECT
    v_id_ejecucion_etl, v_fecha_corte, 'VERSION_INSTRUMENTO_DISTINTA', 'EXCLUSION',
    'dbo.asignaciones', op_i.id_asignacion,
    CONCAT(
      'Par ', op_i.codigo_instrumento, ' con versiones de formulario distintas (Inicial=',
      COALESCE(CAST(op_i.id_version_instrumento AS VARCHAR(20)), 'HEREDADO'),
      ', Final=', COALESCE(CAST(op_f.id_version_instrumento AS VARCHAR(20)), 'HEREDADO'),
      '). Excluido de HechoResultadosEvaluacion.'
    )
  FROM pg_temp.src_oportunidades_evaluacion op_i
  JOIN pg_temp.tmp_resultados_al_corte r_i ON r_i.id_oportunidad = op_i.id_oportunidad AND r_i.en_ventana = 1
  JOIN pg_temp.src_oportunidades_evaluacion op_f
    ON op_f.id_asignacion = op_i.id_asignacion AND op_f.id_instrumento = op_i.id_instrumento
   AND op_f.momento = 'FINAL' AND op_f.aplicable = 1
   AND (
     (op_i.codigo_instrumento = 'PSS-10' AND op_i.id_evento_indice IS NULL AND op_f.id_evento_indice IS NULL)
     OR (op_i.codigo_instrumento = 'PCL-5' AND op_i.id_evento_indice IS NOT NULL AND op_i.id_evento_indice = op_f.id_evento_indice)
   )
  JOIN pg_temp.tmp_resultados_al_corte r_f ON r_f.id_oportunidad = op_f.id_oportunidad AND r_f.en_ventana = 1
  WHERE op_i.momento = 'INICIAL' AND op_i.aplicable = 1
    AND COALESCE(op_i.id_version_instrumento, -1) <> COALESCE(op_f.id_version_instrumento, -1);
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  p_incidencias := p_incidencias + v_cnt;

  -- Construcción de pares válidos limpios
  CREATE TEMP TABLE tmp_src_resultados ON COMMIT DROP AS
  WITH OportunidadesConDuplicado AS (
    SELECT r.id_oportunidad FROM pg_temp.tmp_resultados_al_corte r GROUP BY r.id_oportunidad HAVING COUNT(*) > 1
  ),
  ResultadosEnVentanaValidos AS (
    SELECT
      op.id_oportunidad, op.id_asignacion, op.id_estudiante, op.id_programa,
      op.id_instrumento, op.codigo_instrumento, op.id_version_instrumento,
      op.id_evento_indice, op.momento, r.id_resultado, r.puntaje_total, r.fecha_realizacion
    FROM pg_temp.src_oportunidades_evaluacion op
    JOIN pg_temp.tmp_resultados_al_corte r ON r.id_oportunidad = op.id_oportunidad
    WHERE op.aplicable = 1 AND r.en_ventana = 1
      AND NOT EXISTS (SELECT 1 FROM OportunidadesConDuplicado d WHERE d.id_oportunidad = op.id_oportunidad)
  ),
  ParesValidos AS (
    SELECT
      ini.id_asignacion, ini.id_estudiante, ini.id_programa,
      ini.id_instrumento, ini.id_version_instrumento, ini.id_evento_indice,
      ini.id_resultado AS id_resultado_inicial, fin.id_resultado AS id_resultado_final,
      fin.fecha_realizacion AS fecha_realizacion_final,
      ini.puntaje_total AS SumaInicial, fin.puntaje_total AS SumaFinal, --primera medida
      (ini.puntaje_total - fin.puntaje_total)::smallint AS PuntosReduccion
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
       OR (ini.codigo_instrumento = 'PCL-5' AND ini.id_evento_indice IS NOT NULL AND ini.id_evento_indice = fin.id_evento_indice)
     )
     AND fin.fecha_realizacion >= ini.fecha_realizacion
    JOIN pg_temp.src_programas p ON p.id_programa = ini.id_programa
    WHERE ini.momento = 'INICIAL'
  )
  SELECT
    v_sk_tiempo_corte AS sk_tiempo_corte,
    to_char(pv.fecha_realizacion_final, 'YYYYMMDD')::int AS sk_tiempo_final,
    de.sk_estudiante,
    dp.sk_programa,
    di.sk_instrumento,
    COALESCE(devt.sk_evento_indice, -1) AS sk_evento_indice,
    pv.id_asignacion,
    pv.id_resultado_inicial,
    pv.id_resultado_final,
    pv.id_version_instrumento,
    1::smallint AS paresvalidos,
    pv.SumaInicial AS sumainicial,
    pv.SumaFinal AS sumafinal,
    pv.PuntosReduccion AS puntosreduccion,
    CASE WHEN pv.PuntosReduccion > 0 THEN 1::smallint ELSE 0::smallint END AS esreduccion,
    CASE WHEN pv.PuntosReduccion = 0 THEN 1::smallint ELSE 0::smallint END AS essincambio,
    CASE WHEN pv.PuntosReduccion < 0 THEN 1::smallint ELSE 0::smallint END AS esincremento,
    CASE WHEN pv.PuntosReduccion >= di.meta_reduccion_operativa THEN 1::smallint ELSE 0::smallint END AS cumplemetaindividual
  FROM ParesValidos pv
  JOIN LATERAL (
    SELECT de.sk_estudiante FROM dm.DimEstudiante de
    WHERE de.id_estudiante = pv.id_estudiante
      AND v_fecha_corte BETWEEN de.fecha_vigencia_desde AND COALESCE(de.fecha_vigencia_hasta, DATE '9999-12-31')
    ORDER BY de.fecha_vigencia_desde DESC, de.es_actual DESC, de.sk_estudiante DESC LIMIT 1
  ) de ON TRUE
  JOIN LATERAL (
    SELECT dp.sk_programa FROM dm.DimPrograma dp
    WHERE dp.id_programa = pv.id_programa
      AND v_fecha_corte BETWEEN dp.fecha_vigencia_desde AND COALESCE(dp.fecha_vigencia_hasta, DATE '9999-12-31')
    ORDER BY dp.fecha_vigencia_desde DESC, dp.es_actual DESC, dp.sk_programa DESC LIMIT 1
  ) dp ON TRUE
  JOIN LATERAL (
    SELECT di.sk_instrumento, di.meta_reduccion_operativa FROM dm.DimInstrumento di
    WHERE di.id_instrumento = pv.id_instrumento AND di.id_version_instrumento IS NOT DISTINCT FROM pv.id_version_instrumento
    ORDER BY di.id_version_instrumento NULLS LAST LIMIT 1
  ) di ON TRUE
  LEFT JOIN LATERAL (
    SELECT devt.sk_evento_indice FROM dm.DimEventoIndice devt
    WHERE devt.id_evento_indice = pv.id_evento_indice
      AND v_fecha_corte BETWEEN devt.fecha_vigencia_desde AND COALESCE(devt.fecha_vigencia_hasta, DATE '9999-12-31')
    ORDER BY devt.fecha_vigencia_desde DESC, devt.es_actual DESC, devt.sk_evento_indice DESC LIMIT 1
  ) devt ON pv.id_evento_indice IS NOT NULL;

  CREATE INDEX ON pg_temp.tmp_src_resultados (sk_estudiante, sk_programa, sk_instrumento, sk_evento_indice);
  ANALYZE pg_temp.tmp_src_resultados;

  MERGE INTO dm.HechoResultadosEvaluacion AS dim
  USING pg_temp.tmp_src_resultados AS src
  ON dim.sk_estudiante = src.sk_estudiante
     AND dim.sk_programa = src.sk_programa
     AND dim.sk_instrumento = src.sk_instrumento
     AND dim.sk_evento_indice = src.sk_evento_indice
     AND dim.sk_tiempo_corte = src.sk_tiempo_corte
  WHEN MATCHED AND (
    dim.sk_tiempo_final        IS DISTINCT FROM src.sk_tiempo_final OR
    dim.id_asignacion          IS DISTINCT FROM src.id_asignacion OR
    dim.id_resultado_inicial   IS DISTINCT FROM src.id_resultado_inicial OR
    dim.id_resultado_final     IS DISTINCT FROM src.id_resultado_final OR
    dim.id_version_instrumento IS DISTINCT FROM src.id_version_instrumento OR
    dim.sumainicial            IS DISTINCT FROM src.sumainicial OR
    dim.sumafinal              IS DISTINCT FROM src.sumafinal OR
    dim.puntosreduccion        IS DISTINCT FROM src.puntosreduccion OR
    dim.esreduccion            IS DISTINCT FROM src.esreduccion OR
    dim.essincambio            IS DISTINCT FROM src.essincambio OR
    dim.esincremento           IS DISTINCT FROM src.esincremento OR
    dim.cumplemetaindividual   IS DISTINCT FROM src.cumplemetaindividual
  ) THEN
    UPDATE SET
      sk_tiempo_final        = src.sk_tiempo_final,
      id_asignacion          = src.id_asignacion,
      id_resultado_inicial   = src.id_resultado_inicial,
      id_resultado_final     = src.id_resultado_final,
      id_version_instrumento = src.id_version_instrumento,
      sumainicial            = src.sumainicial,
      sumafinal              = src.sumafinal,
      puntosreduccion        = src.puntosreduccion,
      esreduccion            = src.esreduccion,
      essincambio            = src.essincambio,
      esincremento           = src.esincremento,
      cumplemetaindividual   = src.cumplemetaindividual,
      id_ejecucion_etl       = v_id_ejecucion_etl
  WHEN NOT MATCHED THEN
    INSERT (
      sk_tiempo_corte, sk_tiempo_final, sk_estudiante, sk_programa,
      sk_instrumento, sk_evento_indice,
      id_asignacion, id_resultado_inicial, id_resultado_final, id_version_instrumento,
      paresvalidos, sumainicial, sumafinal, puntosreduccion,
      esreduccion, essincambio, esincremento, cumplemetaindividual, id_ejecucion_etl
    )
    VALUES (
      src.sk_tiempo_corte, src.sk_tiempo_final, src.sk_estudiante, src.sk_programa,
      src.sk_instrumento, src.sk_evento_indice,
      src.id_asignacion, src.id_resultado_inicial, src.id_resultado_final, src.id_version_instrumento,
      src.paresvalidos, src.sumainicial, src.sumafinal, src.puntosreduccion,
      src.esreduccion, src.essincambio, src.esincremento, src.cumplemetaindividual, v_id_ejecucion_etl
    );

  SELECT COUNT(*)::int INTO p_filas FROM pg_temp.tmp_src_resultados;

  IF NOT p_solo_activos AND (SELECT COUNT(*) FROM dm.HechoResultadosEvaluacion WHERE sk_tiempo_corte = v_sk_tiempo_corte) > p_filas THEN
    DELETE FROM dm.HechoResultadosEvaluacion dim
    WHERE dim.sk_tiempo_corte = v_sk_tiempo_corte
      AND NOT EXISTS (
        SELECT 1 FROM pg_temp.tmp_src_resultados src
        WHERE src.sk_estudiante = dim.sk_estudiante
          AND src.sk_programa = dim.sk_programa
          AND src.sk_instrumento = dim.sk_instrumento
          AND src.sk_evento_indice = dim.sk_evento_indice
      );
  END IF;
END;
$$;

-- 5. Orquestador principal del ETL (canónico JSONB o directo vía postgres_fdw)
DROP FUNCTION IF EXISTS dm.ejecutar_etl(DATE, JSONB);
DROP FUNCTION IF EXISTS dm.ejecutar_etl(DATE, JSONB, BOOLEAN);

CREATE OR REPLACE FUNCTION dm.ejecutar_etl(
  p_fecha_corte date,
  p_snapshot jsonb,
  p_solo_activos boolean DEFAULT FALSE
) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
  v_fecha_corte date := p_fecha_corte;
  v_sk_tiempo_corte integer := to_char(p_fecha_corte, 'YYYYMMDD')::integer;
  v_solo_activos boolean := COALESCE(p_solo_activos, FALSE);
  v_id_ejecucion_etl bigint;
  v_filas_continuidad integer := 0;
  v_filas_cumplimiento integer := 0;
  v_filas_resultados integer := 0;
  v_incidencias integer := 0;
  v_fecha_observacion date := COALESCE((p_snapshot->>'_captured_at')::timestamptz, CURRENT_TIMESTAMP) AT TIME ZONE 'America/Lima';
BEGIN
  SET LOCAL work_mem = '128MB';
  PERFORM pg_advisory_xact_lock(726384);

  -- Si el corte aún no existe o está incompleto frente a los programas vigentes a esa fecha,
  -- se exige carga completa aunque se solicite modo rápido
  -- Separar la comprobación evita planificar tablas FDW al recibir un snapshot.
  IF v_solo_activos AND p_snapshot IS NULL THEN
  IF (
    SELECT COUNT(DISTINCT dp.id_programa)
    FROM dm.HechoContinuidad hc
    JOIN dm.DimPrograma dp ON dp.sk_programa = hc.sk_programa
    WHERE hc.sk_tiempo_corte = v_sk_tiempo_corte
  ) < (
    SELECT COUNT(*)
    FROM stg_oltp.programas p
    WHERE p.fecha_inicio <= v_fecha_corte
      AND EXISTS (
        SELECT 1 FROM stg_oltp.asignaciones a
        WHERE a.id_programa = p.id_programa AND a.fecha_inscripcion <= v_fecha_corte
      )
  ) THEN
    v_solo_activos := FALSE;
  END IF;
  END IF;

  INSERT INTO dm.etl_log_ejecuciones (fecha_corte, estado, mensaje)
  VALUES (
    p_fecha_corte,
    'EN_PROCESO',
    CASE
      WHEN p_snapshot IS NULL AND v_solo_activos THEN 'Actualización rápida (programas activos vía postgres_fdw)'
      WHEN p_snapshot IS NULL THEN 'Carga directa desde PostgreSQL OLTP (postgres_fdw)'
      ELSE 'Carga desde snapshot PostgreSQL OLTP'
    END
  )
  RETURNING id_ejecucion_etl INTO v_id_ejecucion_etl;

  BEGIN
    IF v_fecha_corte > v_fecha_observacion THEN
      RAISE EXCEPTION 'No se permite publicar un corte futuro';
    END IF;

    PERFORM dm.cargar_calendario(v_fecha_corte);

    IF p_snapshot IS NULL THEN
      PERFORM dm.preparar_fuentes_fdw(v_solo_activos);
    ELSE
      v_solo_activos := FALSE;
      IF jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object' OR EXISTS (
        SELECT 1
        FROM unnest(ARRAY[
          'estudiantes','programas','cat_practicas','cat_instrumentos',
          'cat_categorias_evento_indice','eventos_indice','asignaciones',
          'sesiones','asistencias','oportunidades_evaluacion','resultados_evaluacion'
        ]) AS k(name)
        WHERE jsonb_typeof(p_snapshot->k.name) IS DISTINCT FROM 'array'
      ) THEN
        RAISE EXCEPTION 'Snapshot OLTP incompleto o inválido';
      END IF;
      PERFORM dm.preparar_fuentes(p_snapshot);
    END IF;

    PERFORM dm.cargar_dimensiones(v_fecha_corte, v_fecha_observacion);
    PERFORM dm.reconstruir_fuentes_al_corte(v_fecha_corte);

    v_filas_continuidad  := dm.cargar_hecho_continuidad(v_fecha_corte, v_sk_tiempo_corte, v_id_ejecucion_etl, v_solo_activos);
    v_filas_cumplimiento := dm.cargar_hecho_cumplimiento(v_fecha_corte, v_sk_tiempo_corte, v_id_ejecucion_etl, v_solo_activos);
    SELECT r.p_filas, r.p_incidencias INTO v_filas_resultados, v_incidencias
    FROM dm.cargar_hecho_resultados(v_fecha_corte, v_sk_tiempo_corte, v_id_ejecucion_etl, v_solo_activos) r;

    UPDATE dm.etl_log_ejecuciones
    SET fin_ejecucion = clock_timestamp(),
        estado = 'EXITOSO',
        filas_continuidad = v_filas_continuidad,
        filas_cumplimiento = v_filas_cumplimiento,
        filas_resultados = v_filas_resultados,
        incidencias_detectadas = v_incidencias,
        mensaje = CASE WHEN v_solo_activos THEN 'Actualización rápida (programas activos)' ELSE 'Carga completa' END
    WHERE id_ejecucion_etl = v_id_ejecucion_etl;
  EXCEPTION WHEN OTHERS THEN
    UPDATE dm.etl_log_ejecuciones
    SET fin_ejecucion = clock_timestamp(),
        estado = 'ERROR',
        mensaje = left(SQLERRM, 500)
    WHERE id_ejecucion_etl = v_id_ejecucion_etl;
  END;

  RETURN v_id_ejecucion_etl;
END;
$$;
