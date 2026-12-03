-- ============================================================================
-- ARCHIVO: db/dm/02_etl/03_cargar_hechos.sql
-- PROPÓSITO: Carga incremental de tablas de hechos mediante MERGE (sin DROP/CREATE
--            y sin DELETE/TRUNCATE total de hechos). Resuelve surrogate keys por
--            JOIN con dimensiones y calcula medidas según el grano definido.
-- BASE DE DATOS: mmet_bi_dm
-- DEPENDENCIAS: db/dm/02_etl/02_cargar_dimensiones.sql
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_fecha_corte DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date;
  v_sk_corte    INT;
  v_id_etl      BIGINT;
  v_cnt_cont    INT := 0;
  v_cnt_cump    INT := 0;
  v_cnt_res     INT := 0;
BEGIN
  v_sk_corte := TO_CHAR(v_fecha_corte, 'YYYYMMDD')::int;

  -- Asegurar que exista la fecha de corte en DimTiempo
  IF NOT EXISTS (SELECT 1 FROM dm.dimtiempo WHERE sk_tiempo = v_sk_corte) THEN
    RAISE EXCEPTION 'La fecha de corte % no existe en dm.dimtiempo. Ejecute primero 02_cargar_dimensiones.sql.', v_fecha_corte;
  END IF;

  INSERT INTO dm.etl_log_ejecuciones (fecha_corte, estado, usuario_ejecucion, mensaje)
  VALUES (v_fecha_corte, 'EN_PROCESO', CURRENT_USER, 'Carga incremental MERGE (03_cargar_hechos.sql)')
  RETURNING id_ejecucion_etl INTO v_id_etl;

  -- ==========================================================================
  -- 1. MERGE dm.hechocontinuidad
  --    Grano: (sk_estudiante, sk_programa, sk_tiempo_corte) — 1 fila por inscripción en el corte
  -- ==========================================================================
  MERGE INTO dm.hechocontinuidad AS dim
  USING (
    WITH sesiones_eval AS (
      SELECT
        a.id_asignacion,
        de.sk_estudiante,
        dp.sk_programa,
        a.estado_asignacion,
        a.fecha_retiro,
        s.id_sesion,
        s.fecha_sesion,
        asis.estado_asistencia,
        asis.minutos_asistidos,
        ROW_NUMBER() OVER (PARTITION BY a.id_asignacion ORDER BY s.fecha_sesion DESC, s.id_sesion DESC) AS rn_reciente
      FROM stg_oltp.asignaciones a
      INNER JOIN dm.dimestudiante de ON de.id_estudiante = a.id_estudiante AND de.es_actual = 1
      INNER JOIN dm.dimprograma dp ON dp.id_programa = a.id_programa AND dp.es_actual = 1
      LEFT JOIN stg_oltp.sesiones s
        ON s.id_programa = a.id_programa
       AND s.estado_sesion = 'REALIZADA'
       AND s.fecha_sesion >= a.fecha_inscripcion
       AND s.fecha_sesion <= v_fecha_corte
      LEFT JOIN stg_oltp.asistencias asis
        ON asis.id_asignacion = a.id_asignacion
       AND asis.id_sesion = s.id_sesion
      WHERE a.fecha_inscripcion <= v_fecha_corte
    ),
    resumen_asig AS (
      SELECT
        id_asignacion,
        sk_estudiante,
        sk_programa,
        estado_asignacion,
        fecha_retiro,
        COUNT(id_sesion)::int AS sesionesexigibles,
        COUNT(*) FILTER (WHERE estado_asistencia = 'ASISTIO')::int AS asistencias,
        COUNT(*) FILTER (WHERE estado_asistencia = 'INASISTENCIA')::int AS inasistencias,
        COALESCE(SUM(minutos_asistidos) FILTER (WHERE estado_asistencia = 'ASISTIO'), 0)::int AS minutosasistidos,
        MIN(fecha_sesion) FILTER (WHERE estado_asistencia = 'ASISTIO') AS fecha_primera_asistencia,
        MAX(fecha_sesion) FILTER (WHERE estado_asistencia = 'ASISTIO') AS fecha_ultima_asistencia,
        MAX(CASE WHEN rn_reciente = 1 AND estado_asistencia = 'ASISTIO' THEN 1 ELSE 0 END) AS asistio_ultima,
        MAX(CASE WHEN rn_reciente <= 3 AND estado_asistencia = 'ASISTIO' THEN 1 ELSE 0 END) AS asistio_ultimas_3
      FROM sesiones_eval
      GROUP BY id_asignacion, sk_estudiante, sk_programa, estado_asignacion, fecha_retiro
    ),
    base_cont AS (
      SELECT
        v_sk_corte AS sk_tiempo_corte,
        ra.sk_estudiante,
        ra.sk_programa,
        ra.id_asignacion,
        CASE
          WHEN ra.estado_asignacion = 'RETIRADO' AND ra.fecha_retiro <= v_fecha_corte THEN 'RETIRADO'
          WHEN ra.sesionesexigibles < 3 THEN 'NO_EVALUABLE'
          WHEN ra.asistio_ultima = 1 THEN 'ACTIVO'
          WHEN ra.asistio_ultimas_3 = 1 THEN 'EN_RIESGO'
          ELSE 'ABANDONO'
        END AS codigo_estado_calc,
        CASE
          WHEN ra.estado_asignacion = 'RETIRADO' AND ra.fecha_retiro <= v_fecha_corte THEN 0::smallint
          WHEN ra.sesionesexigibles < 3 THEN 0::smallint
          ELSE 1::smallint
        END AS esevaluable_calc,
        ra.sesionesexigibles,
        ra.asistencias,
        ra.inasistencias,
        ra.minutosasistidos,
        ra.fecha_primera_asistencia,
        ra.fecha_ultima_asistencia
      FROM resumen_asig ra
    )
    SELECT
      bc.sk_tiempo_corte,
      bc.sk_estudiante,
      bc.sk_programa,
      dec_est.sk_estado_continuidad,
      bc.id_asignacion,
      bc.esevaluable_calc AS esevaluable,
      CASE WHEN bc.codigo_estado_calc IN ('ACTIVO', 'EN_RIESGO') AND bc.esevaluable_calc = 1 THEN 1::smallint ELSE 0::smallint END AS continua,
      bc.sesionesexigibles,
      bc.asistencias,
      bc.inasistencias,
      bc.minutosasistidos,
      bc.fecha_primera_asistencia,
      bc.fecha_ultima_asistencia
    FROM base_cont bc
    INNER JOIN dm.dimestadocontinuidad dec_est
      ON dec_est.codigo_estado = bc.codigo_estado_calc
     AND dec_est.esevaluable = bc.esevaluable_calc
  ) AS oltp
  ON dim.sk_estudiante = oltp.sk_estudiante
     AND dim.sk_programa = oltp.sk_programa
     AND dim.sk_tiempo_corte = oltp.sk_tiempo_corte
  WHEN MATCHED AND (
    dim.sk_estado_continuidad IS DISTINCT FROM oltp.sk_estado_continuidad OR
    dim.esevaluable IS DISTINCT FROM oltp.esevaluable OR
    dim.continua IS DISTINCT FROM oltp.continua OR
    dim.sesionesexigibles IS DISTINCT FROM oltp.sesionesexigibles OR
    dim.asistencias IS DISTINCT FROM oltp.asistencias OR
    dim.inasistencias IS DISTINCT FROM oltp.inasistencias OR
    dim.minutosasistidos IS DISTINCT FROM oltp.minutosasistidos
  ) THEN
    UPDATE SET
      sk_estado_continuidad = oltp.sk_estado_continuidad,
      esevaluable = oltp.esevaluable,
      continua = oltp.continua,
      sesionesexigibles = oltp.sesionesexigibles,
      asistencias = oltp.asistencias,
      inasistencias = oltp.inasistencias,
      minutosasistidos = oltp.minutosasistidos,
      fecha_primera_asistencia = oltp.fecha_primera_asistencia,
      fecha_ultima_asistencia = oltp.fecha_ultima_asistencia,
      id_ejecucion_etl = v_id_etl
  WHEN NOT MATCHED THEN
    INSERT (
      sk_tiempo_corte, sk_estudiante, sk_programa, sk_estado_continuidad, id_asignacion,
      esevaluable, continua, sesionesexigibles, asistencias, inasistencias,
      minutosasistidos, fecha_primera_asistencia, fecha_ultima_asistencia, id_ejecucion_etl
    )
    VALUES (
      oltp.sk_tiempo_corte, oltp.sk_estudiante, oltp.sk_programa, oltp.sk_estado_continuidad, oltp.id_asignacion,
      oltp.esevaluable, oltp.continua, oltp.sesionesexigibles, oltp.asistencias, oltp.inasistencias,
      oltp.minutosasistidos, oltp.fecha_primera_asistencia, oltp.fecha_ultima_asistencia, v_id_etl
    );

  GET DIAGNOSTICS v_cnt_cont = ROW_COUNT;

  -- ==========================================================================
  -- 2. MERGE dm.hechocumplimientoevaluaciones
  --    Grano: (id_oportunidad, sk_tiempo_corte) — 1 fila por oportunidad en el corte
  -- ==========================================================================
  MERGE INTO dm.hechocumplimientoevaluaciones AS dim
  USING (
    SELECT
      op.id_oportunidad,
      v_sk_corte AS sk_tiempo_corte,
      COALESCE(dt_prev.sk_tiempo, -1) AS sk_tiempo_previsto,
      COALESCE(dt_real.sk_tiempo, -1) AS sk_tiempo_realizacion,
      de.sk_estudiante,
      dp.sk_programa,
      di.sk_instrumento,
      COALESCE(dev.sk_evento_indice, dev_na.sk_evento_indice) AS sk_evento_indice,
      dmom.sk_momento,
      deev.sk_estado_evaluacion,
      1::smallint AS oportunidad,
      CASE WHEN op.aplicable = 1 AND op.fecha_ventana_inicio <= v_fecha_corte THEN 1::smallint ELSE 0::smallint END AS eselegible,
      CASE WHEN op.aplicable = 1 AND op.fecha_ventana_inicio <= v_fecha_corte AND r.id_resultado IS NOT NULL THEN 1::smallint ELSE 0::smallint END AS escompletadaelegible,
      CASE WHEN r.id_resultado IS NOT NULL AND r.en_ventana = 1 THEN 1::smallint ELSE 0::smallint END AS esenventana,
      CASE WHEN r.id_resultado IS NOT NULL AND r.en_ventana = 0 THEN 1::smallint ELSE 0::smallint END AS estardia,
      CASE WHEN op.aplicable = 1 AND r.id_resultado IS NULL AND v_fecha_corte <= op.fecha_ventana_fin THEN 1::smallint ELSE 0::smallint END AS espendiente,
      CASE WHEN op.aplicable = 1 AND r.id_resultado IS NULL AND v_fecha_corte > op.fecha_ventana_fin THEN 1::smallint ELSE 0::smallint END AS esvencida,
      r.puntaje_total AS puntajeobtenido,
      r.numero_version AS numeroversion,
      r.id_resultado AS id_resultado_vigente
    FROM stg_oltp.oportunidades_evaluacion op
    INNER JOIN dm.dimestudiante de ON de.id_estudiante = op.id_estudiante AND de.es_actual = 1
    INNER JOIN dm.dimprograma dp ON dp.id_programa = op.id_programa AND dp.es_actual = 1
    INNER JOIN dm.diminstrumento di ON di.id_instrumento = op.id_instrumento AND di.id_version_instrumento = op.id_version_instrumento
    INNER JOIN dm.dimmomento dmom ON dmom.codigo_momento = op.momento
    LEFT JOIN dm.dimeventoindice dev ON dev.id_evento_indice = op.id_evento_indice AND dev.es_actual = 1
    CROSS JOIN LATERAL (
      SELECT sk_evento_indice FROM dm.dimeventoindice WHERE es_no_aplica = 1 ORDER BY sk_evento_indice LIMIT 1
    ) dev_na
    LEFT JOIN dm.dimtiempo dt_prev ON dt_prev.fecha = op.fecha_prevista
    LEFT JOIN stg_oltp.resultados_evaluacion r
      ON r.id_oportunidad = op.id_oportunidad
     AND r.es_vigente = 1
     AND r.estado_validez = 'VALIDO'
     AND r.fecha_realizacion <= v_fecha_corte
    LEFT JOIN dm.dimtiempo dt_real ON dt_real.fecha = r.fecha_realizacion
    INNER JOIN dm.dimestadoevaluacion deev ON deev.codigo_estado = (
      CASE
        WHEN op.aplicable = 0 THEN 'NO_APLICA'
        WHEN r.id_resultado IS NOT NULL AND r.en_ventana = 1 THEN 'COMPLETADA_EN_VENTANA'
        WHEN r.id_resultado IS NOT NULL AND r.en_ventana = 0 THEN 'COMPLETADA_TARDIA'
        WHEN v_fecha_corte > op.fecha_ventana_fin THEN 'VENCIDA'
        ELSE 'PENDIENTE_EN_VENTANA'
      END
    )
    WHERE op.aplicable = 1 AND op.fecha_ventana_inicio <= v_fecha_corte
  ) AS oltp
  ON dim.id_oportunidad = oltp.id_oportunidad
     AND dim.sk_tiempo_corte = oltp.sk_tiempo_corte
  WHEN MATCHED AND (
    dim.sk_tiempo_realizacion IS DISTINCT FROM oltp.sk_tiempo_realizacion OR
    dim.sk_estado_evaluacion IS DISTINCT FROM oltp.sk_estado_evaluacion OR
    dim.escompletadaelegible IS DISTINCT FROM oltp.escompletadaelegible OR
    dim.esenventana IS DISTINCT FROM oltp.esenventana OR
    dim.estardia IS DISTINCT FROM oltp.estardia OR
    dim.espendiente IS DISTINCT FROM oltp.espendiente OR
    dim.esvencida IS DISTINCT FROM oltp.esvencida OR
    dim.puntajeobtenido IS DISTINCT FROM oltp.puntajeobtenido OR
    dim.id_resultado_vigente IS DISTINCT FROM oltp.id_resultado_vigente
  ) THEN
    UPDATE SET
      sk_tiempo_realizacion = oltp.sk_tiempo_realizacion,
      sk_estado_evaluacion = oltp.sk_estado_evaluacion,
      escompletadaelegible = oltp.escompletadaelegible,
      esenventana = oltp.esenventana,
      estardia = oltp.estardia,
      espendiente = oltp.espendiente,
      esvencida = oltp.esvencida,
      puntajeobtenido = oltp.puntajeobtenido,
      numeroversion = oltp.numeroversion,
      id_resultado_vigente = oltp.id_resultado_vigente,
      id_ejecucion_etl = v_id_etl
  WHEN NOT MATCHED THEN
    INSERT (
      id_oportunidad, sk_tiempo_corte, sk_tiempo_previsto, sk_tiempo_realizacion,
      sk_estudiante, sk_programa, sk_instrumento, sk_evento_indice, sk_momento, sk_estado_evaluacion,
      oportunidad, eselegible, escompletadaelegible, esenventana, estardia,
      espendiente, esvencida, puntajeobtenido, numeroversion, id_resultado_vigente, id_ejecucion_etl
    )
    VALUES (
      oltp.id_oportunidad, oltp.sk_tiempo_corte, oltp.sk_tiempo_previsto, oltp.sk_tiempo_realizacion,
      oltp.sk_estudiante, oltp.sk_programa, oltp.sk_instrumento, oltp.sk_evento_indice, oltp.sk_momento, oltp.sk_estado_evaluacion,
      oltp.oportunidad, oltp.eselegible, oltp.escompletadaelegible, oltp.esenventana, oltp.estardia,
      oltp.espendiente, oltp.esvencida, oltp.puntajeobtenido, oltp.numeroversion, oltp.id_resultado_vigente, v_id_etl
    );

  GET DIAGNOSTICS v_cnt_cump = ROW_COUNT;

  -- ==========================================================================
  -- 3. MERGE dm.hechoresultadosevaluacion
  --    Grano: (sk_estudiante, sk_programa, sk_instrumento, sk_evento_indice, sk_tiempo_corte)
  --           1 fila por par válido INICIAL-FINAL del mismo estudiante/programa/instrumento/evento
  -- ==========================================================================
  MERGE INTO dm.hechoresultadosevaluacion AS dim
  USING (
    SELECT
      v_sk_corte AS sk_tiempo_corte,
      dt_fin.sk_tiempo AS sk_tiempo_final,
      de.sk_estudiante,
      dp.sk_programa,
      di.sk_instrumento,
      COALESCE(dev.sk_evento_indice, dev_na.sk_evento_indice) AS sk_evento_indice,
      op_ini.id_asignacion,
      r_ini.id_resultado AS id_resultado_inicial,
      r_fin.id_resultado AS id_resultado_final,
      op_ini.id_version_instrumento,
      1::smallint AS paresvalidos,
      r_ini.puntaje_total AS sumainicial,
      r_fin.puntaje_total AS sumafinal,
      (r_ini.puntaje_total - r_fin.puntaje_total)::smallint AS puntosreduccion,
      CASE WHEN (r_ini.puntaje_total - r_fin.puntaje_total) > 0 THEN 1::smallint ELSE 0::smallint END AS esreduccion,
      CASE WHEN (r_ini.puntaje_total - r_fin.puntaje_total) = 0 THEN 1::smallint ELSE 0::smallint END AS essincambio,
      CASE WHEN (r_ini.puntaje_total - r_fin.puntaje_total) < 0 THEN 1::smallint ELSE 0::smallint END AS esincremento,
      CASE WHEN (r_ini.puntaje_total - r_fin.puntaje_total) >= di.meta_reduccion_operativa THEN 1::smallint ELSE 0::smallint END AS cumplemetaindividual
    FROM stg_oltp.oportunidades_evaluacion op_ini
    INNER JOIN stg_oltp.oportunidades_evaluacion op_fin
      ON op_fin.id_asignacion = op_ini.id_asignacion
     AND op_fin.id_instrumento = op_ini.id_instrumento
     AND op_fin.id_evento_indice IS NOT DISTINCT FROM op_ini.id_evento_indice
     AND op_ini.momento = 'INICIAL'
     AND op_fin.momento = 'FINAL'
    INNER JOIN stg_oltp.resultados_evaluacion r_ini
      ON r_ini.id_oportunidad = op_ini.id_oportunidad
     AND r_ini.es_vigente = 1 AND r_ini.estado_validez = 'VALIDO'
     AND r_ini.fecha_realizacion <= v_fecha_corte
    INNER JOIN stg_oltp.resultados_evaluacion r_fin
      ON r_fin.id_oportunidad = op_fin.id_oportunidad
     AND r_fin.es_vigente = 1 AND r_fin.estado_validez = 'VALIDO'
     AND r_fin.fecha_realizacion <= v_fecha_corte
    INNER JOIN dm.dimestudiante de ON de.id_estudiante = op_ini.id_estudiante AND de.es_actual = 1
    INNER JOIN dm.dimprograma dp ON dp.id_programa = op_ini.id_programa AND dp.es_actual = 1
    INNER JOIN dm.diminstrumento di ON di.id_instrumento = op_ini.id_instrumento AND di.id_version_instrumento = op_ini.id_version_instrumento
    INNER JOIN dm.dimtiempo dt_fin ON dt_fin.fecha = r_fin.fecha_realizacion
    LEFT JOIN dm.dimeventoindice dev ON dev.id_evento_indice = op_ini.id_evento_indice AND dev.es_actual = 1
    CROSS JOIN LATERAL (
      SELECT sk_evento_indice FROM dm.dimeventoindice WHERE es_no_aplica = 1 ORDER BY sk_evento_indice LIMIT 1
    ) dev_na
    WHERE op_ini.aplicable = 1 AND op_fin.aplicable = 1
  ) AS oltp
  ON dim.sk_estudiante = oltp.sk_estudiante
     AND dim.sk_programa = oltp.sk_programa
     AND dim.sk_instrumento = oltp.sk_instrumento
     AND dim.sk_evento_indice = oltp.sk_evento_indice
     AND dim.sk_tiempo_corte = oltp.sk_tiempo_corte
  WHEN MATCHED AND (
    dim.id_resultado_inicial IS DISTINCT FROM oltp.id_resultado_inicial OR
    dim.id_resultado_final IS DISTINCT FROM oltp.id_resultado_final OR
    dim.sumainicial IS DISTINCT FROM oltp.sumainicial OR
    dim.sumafinal IS DISTINCT FROM oltp.sumafinal
  ) THEN
    UPDATE SET
      sk_tiempo_final = oltp.sk_tiempo_final,
      id_resultado_inicial = oltp.id_resultado_inicial,
      id_resultado_final = oltp.id_resultado_final,
      sumainicial = oltp.sumainicial,
      sumafinal = oltp.sumafinal,
      puntosreduccion = oltp.puntosreduccion,
      esreduccion = oltp.esreduccion,
      essincambio = oltp.essincambio,
      esincremento = oltp.esincremento,
      cumplemetaindividual = oltp.cumplemetaindividual,
      id_ejecucion_etl = v_id_etl
  WHEN NOT MATCHED THEN
    INSERT (
      sk_tiempo_corte, sk_tiempo_final, sk_estudiante, sk_programa, sk_instrumento, sk_evento_indice,
      id_asignacion, id_resultado_inicial, id_resultado_final, id_version_instrumento,
      paresvalidos, sumainicial, sumafinal, puntosreduccion,
      esreduccion, essincambio, esincremento, cumplemetaindividual, id_ejecucion_etl
    )
    VALUES (
      oltp.sk_tiempo_corte, oltp.sk_tiempo_final, oltp.sk_estudiante, oltp.sk_programa, oltp.sk_instrumento, oltp.sk_evento_indice,
      oltp.id_asignacion, oltp.id_resultado_inicial, oltp.id_resultado_final, oltp.id_version_instrumento,
      oltp.paresvalidos, oltp.sumainicial, oltp.sumafinal, oltp.puntosreduccion,
      oltp.esreduccion, oltp.essincambio, oltp.esincremento, oltp.cumplemetaindividual, v_id_etl
    );

  GET DIAGNOSTICS v_cnt_res = ROW_COUNT;

  -- ==========================================================================
  -- 4. MERGE dm.resumensesionescorte
  -- ==========================================================================
  MERGE INTO dm.resumensesionescorte AS dim
  USING (
    SELECT
      v_sk_corte AS sk_tiempo_corte,
      COUNT(*)::int AS sesiones_realizadas
    FROM stg_oltp.sesiones
    WHERE estado_sesion = 'REALIZADA' AND fecha_sesion <= v_fecha_corte
  ) AS oltp
  ON dim.sk_tiempo_corte = oltp.sk_tiempo_corte
  WHEN MATCHED AND dim.sesiones_realizadas IS DISTINCT FROM oltp.sesiones_realizadas THEN
    UPDATE SET sesiones_realizadas = oltp.sesiones_realizadas, id_ejecucion_etl = v_id_etl
  WHEN NOT MATCHED THEN
    INSERT (sk_tiempo_corte, sesiones_realizadas, id_ejecucion_etl)
    VALUES (oltp.sk_tiempo_corte, oltp.sesiones_realizadas, v_id_etl);

  UPDATE dm.etl_log_ejecuciones
  SET fin_ejecucion = CURRENT_TIMESTAMP,
      estado = 'EXITOSO',
      filas_continuidad = v_cnt_cont,
      filas_cumplimiento = v_cnt_cump,
      filas_resultados = v_cnt_res,
      mensaje = 'MERGE incremental completado sin borrado total'
  WHERE id_ejecucion_etl = v_id_etl;
END $$;

COMMIT;
