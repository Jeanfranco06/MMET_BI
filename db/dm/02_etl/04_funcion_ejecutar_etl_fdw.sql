-- ============================================================================
-- ARCHIVO: db/dm/02_etl/04_funcion_ejecutar_etl_fdw.sql
-- PROPÓSITO: Función dm.ejecutar_etl_fdw(p_fecha_corte date) para que el backend
--            ejecute el ETL incremental (MERGE) directamente en PostgreSQL vía
--            stg_oltp (postgres_fdw), sin serializar JSON en Node.js.
-- BASE DE DATOS: mmet_bi_dm
-- DEPENDENCIAS: 00_conexion_oltp_fdw.sql, 01_vistas_extraccion.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION dm.ejecutar_etl_fdw(p_fecha_corte DATE)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
  v_sk_corte INT := TO_CHAR(p_fecha_corte, 'YYYYMMDD')::int;
  v_id_etl   BIGINT;
  v_cnt_cont INT := 0;
  v_cnt_cump INT := 0;
  v_cnt_res  INT := 0;
BEGIN
  SET LOCAL work_mem = '128MB';

  INSERT INTO dm.etl_log_ejecuciones (fecha_corte, estado, usuario_ejecucion, mensaje)
  VALUES (p_fecha_corte, 'EN_PROCESO', CURRENT_USER, 'ETL incremental directo en BD (postgres_fdw + MERGE)')
  RETURNING id_ejecucion_etl INTO v_id_etl;

  -- 0. Filas centinela y fecha de corte en DimTiempo
  INSERT INTO dm.dimtiempo (sk_tiempo, fecha, mes, nombre_mes, semestre_academico, anio, es_no_aplica)
  VALUES (-1, NULL, NULL, NULL, 'NO_APLICA', NULL, 1)
  ON CONFLICT (sk_tiempo) DO NOTHING;

  INSERT INTO dm.dimtiempo (sk_tiempo, fecha, mes, nombre_mes, semestre_academico, anio, es_no_aplica)
  VALUES (
    v_sk_corte,
    p_fecha_corte,
    EXTRACT(MONTH FROM p_fecha_corte)::smallint,
    CASE EXTRACT(MONTH FROM p_fecha_corte)::int
      WHEN 1 THEN 'Enero' WHEN 2 THEN 'Febrero' WHEN 3 THEN 'Marzo'
      WHEN 4 THEN 'Abril' WHEN 5 THEN 'Mayo' WHEN 6 THEN 'Junio'
      WHEN 7 THEN 'Julio' WHEN 8 THEN 'Agosto' WHEN 9 THEN 'Septiembre'
      WHEN 10 THEN 'Octubre' WHEN 11 THEN 'Noviembre' ELSE 'Diciembre'
    END,
    EXTRACT(YEAR FROM p_fecha_corte)::text || '-' || CASE WHEN EXTRACT(MONTH FROM p_fecha_corte) <= 7 THEN 'I' ELSE 'II' END,
    EXTRACT(YEAR FROM p_fecha_corte)::smallint,
    0
  )
  ON CONFLICT (sk_tiempo) DO NOTHING;

  INSERT INTO dm.dimeventoindice (
    id_evento_indice, codigo_evento_local, codigo_categoria, nombre_categoria,
    es_no_aplica, fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
  )
  SELECT NULL, 'NO_APLICA', 'NO_APLICA', 'No aplica (PSS-10 / Sin evento)', 1, DATE '1900-01-01', NULL, 1
  WHERE NOT EXISTS (SELECT 1 FROM dm.dimeventoindice WHERE es_no_aplica = 1);

  -- 1. DimTiempo
  MERGE INTO dm.dimtiempo AS dim
  USING stg_oltp.v_datos_dim_tiempo AS oltp
  ON dim.sk_tiempo = oltp.sk_tiempo
  WHEN NOT MATCHED THEN
    INSERT (sk_tiempo, fecha, mes, nombre_mes, semestre_academico, anio, es_no_aplica)
    VALUES (oltp.sk_tiempo, oltp.fecha, oltp.mes, oltp.nombre_mes, oltp.semestre_academico, oltp.anio, oltp.es_no_aplica);

  -- 2. DimEstudiante
  MERGE INTO dm.dimestudiante AS dim
  USING stg_oltp.v_datos_dim_estudiante AS oltp
  ON dim.id_estudiante = oltp.id_estudiante AND dim.es_actual = 1
  WHEN MATCHED AND (
    dim.grupo_etario IS DISTINCT FROM oltp.grupo_etario OR
    dim.sexo_codificado IS DISTINCT FROM oltp.sexo_codificado OR
    dim.facultad IS DISTINCT FROM oltp.facultad OR
    dim.carrera IS DISTINCT FROM oltp.carrera OR
    dim.ciclo_academico IS DISTINCT FROM oltp.ciclo_academico
  ) THEN
    UPDATE SET
      grupo_etario = oltp.grupo_etario,
      sexo_codificado = oltp.sexo_codificado,
      facultad = oltp.facultad,
      carrera = oltp.carrera,
      ciclo_academico = oltp.ciclo_academico
  WHEN NOT MATCHED THEN
    INSERT (
      id_estudiante, codigo_estudiante, grupo_etario, sexo_codificado,
      facultad, carrera, ciclo_academico, fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
    )
    VALUES (
      oltp.id_estudiante, oltp.codigo_estudiante, oltp.grupo_etario, oltp.sexo_codificado,
      oltp.facultad, oltp.carrera, oltp.ciclo_academico, CURRENT_DATE, NULL, 1
    );

  -- 3. DimPrograma
  MERGE INTO dm.dimprograma AS dim
  USING stg_oltp.v_datos_dim_programa AS oltp
  ON dim.id_programa = oltp.id_programa AND dim.es_actual = 1
  WHEN MATCHED AND (
    dim.nombre_programa IS DISTINCT FROM oltp.nombre_programa OR
    dim.periodo_academico IS DISTINCT FROM oltp.periodo_academico OR
    dim.fecha_inicio IS DISTINCT FROM oltp.fecha_inicio OR
    dim.fecha_cierre IS DISTINCT FROM oltp.fecha_cierre OR
    dim.estado_programa IS DISTINCT FROM oltp.estado_programa OR
    dim.codigo_intervencion IS DISTINCT FROM oltp.codigo_intervencion OR
    dim.nombre_intervencion IS DISTINCT FROM oltp.nombre_intervencion
  ) THEN
    UPDATE SET
      nombre_programa = oltp.nombre_programa,
      periodo_academico = oltp.periodo_academico,
      fecha_inicio = oltp.fecha_inicio,
      fecha_cierre = oltp.fecha_cierre,
      estado_programa = oltp.estado_programa,
      codigo_intervencion = oltp.codigo_intervencion,
      nombre_intervencion = oltp.nombre_intervencion
  WHEN NOT MATCHED THEN
    INSERT (
      id_programa, codigo_programa, nombre_programa, periodo_academico,
      fecha_inicio, fecha_cierre, estado_programa, codigo_intervencion, nombre_intervencion,
      fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
    )
    VALUES (
      oltp.id_programa, oltp.codigo_programa, oltp.nombre_programa, oltp.periodo_academico,
      oltp.fecha_inicio, oltp.fecha_cierre, oltp.estado_programa, oltp.codigo_intervencion, oltp.nombre_intervencion,
      CURRENT_DATE, NULL, 1
    );

  -- 4. DimPractica
  MERGE INTO dm.dimpractica AS dim
  USING (SELECT id_practica, codigo_practica, nombre_practica FROM stg_oltp.cat_practicas) AS oltp
  ON dim.id_practica = oltp.id_practica
  WHEN MATCHED AND (dim.codigo_practica IS DISTINCT FROM oltp.codigo_practica OR dim.nombre_practica IS DISTINCT FROM oltp.nombre_practica) THEN
    UPDATE SET codigo_practica = oltp.codigo_practica, nombre_practica = oltp.nombre_practica
  WHEN NOT MATCHED THEN
    INSERT (id_practica, codigo_practica, nombre_practica) VALUES (oltp.id_practica, oltp.codigo_practica, oltp.nombre_practica);

  -- 5. DimInstrumento
  MERGE INTO dm.diminstrumento AS dim
  USING stg_oltp.v_datos_dim_instrumento AS oltp
  ON dim.id_instrumento = oltp.id_instrumento AND dim.id_version_instrumento = oltp.id_version_instrumento
  WHEN MATCHED AND (
    dim.version_instrumento IS DISTINCT FROM oltp.version_instrumento OR
    dim.nombre_instrumento IS DISTINCT FROM oltp.nombre_instrumento OR
    dim.meta_reduccion_operativa IS DISTINCT FROM oltp.meta_reduccion_operativa
  ) THEN
    UPDATE SET
      version_instrumento = oltp.version_instrumento,
      nombre_instrumento = oltp.nombre_instrumento,
      meta_reduccion_operativa = oltp.meta_reduccion_operativa
  WHEN NOT MATCHED THEN
    INSERT (id_instrumento, codigo_instrumento, version_instrumento, nombre_instrumento, meta_reduccion_operativa, id_version_instrumento)
    VALUES (oltp.id_instrumento, oltp.codigo_instrumento, oltp.version_instrumento, oltp.nombre_instrumento, oltp.meta_reduccion_operativa, oltp.id_version_instrumento);

  -- 6. DimEventoIndice
  MERGE INTO dm.dimeventoindice AS dim
  USING stg_oltp.v_datos_dim_evento_indice AS oltp
  ON dim.id_evento_indice = oltp.id_evento_indice AND dim.es_actual = 1
  WHEN MATCHED AND (dim.codigo_categoria IS DISTINCT FROM oltp.codigo_categoria OR dim.nombre_categoria IS DISTINCT FROM oltp.nombre_categoria) THEN
    UPDATE SET codigo_categoria = oltp.codigo_categoria, nombre_categoria = oltp.nombre_categoria
  WHEN NOT MATCHED THEN
    INSERT (id_evento_indice, codigo_evento_local, codigo_categoria, nombre_categoria, es_no_aplica, fecha_vigencia_desde, fecha_vigencia_hasta, es_actual)
    VALUES (oltp.id_evento_indice, oltp.codigo_evento_local, oltp.codigo_categoria, oltp.nombre_categoria, 0, CURRENT_DATE, NULL, 1);

  -- 7, 8, 9. Dimensiones conformadas
  MERGE INTO dm.dimestadocontinuidad AS dim
  USING (VALUES
    ('ACTIVO',       'Activo',       1::smallint, 1::smallint),
    ('EN_RIESGO',    'En riesgo',    1::smallint, 2::smallint),
    ('ABANDONO',     'Abandono',     1::smallint, 3::smallint),
    ('RETIRADO',     'Retirado',     0::smallint, 4::smallint),
    ('NO_EVALUABLE', 'No evaluable', 0::smallint, 5::smallint)
  ) AS oltp(codigo_estado, nombre_estado, esevaluable, orden_visual)
  ON dim.codigo_estado = oltp.codigo_estado AND dim.esevaluable = oltp.esevaluable
  WHEN MATCHED AND (dim.nombre_estado IS DISTINCT FROM oltp.nombre_estado OR dim.orden_visual IS DISTINCT FROM oltp.orden_visual) THEN
    UPDATE SET nombre_estado = oltp.nombre_estado, orden_visual = oltp.orden_visual
  WHEN NOT MATCHED THEN
    INSERT (codigo_estado, nombre_estado, esevaluable, orden_visual)
    VALUES (oltp.codigo_estado, oltp.nombre_estado, oltp.esevaluable, oltp.orden_visual);

  MERGE INTO dm.dimmomento AS dim
  USING (VALUES ('INICIAL', 'Inicial'), ('FINAL', 'Final')) AS oltp(codigo_momento, nombre_momento)
  ON dim.codigo_momento = oltp.codigo_momento
  WHEN MATCHED AND dim.nombre_momento IS DISTINCT FROM oltp.nombre_momento THEN
    UPDATE SET nombre_momento = oltp.nombre_momento
  WHEN NOT MATCHED THEN
    INSERT (codigo_momento, nombre_momento) VALUES (oltp.codigo_momento, oltp.nombre_momento);

  MERGE INTO dm.dimestadoevaluacion AS dim
  USING (VALUES
    ('COMPLETADA_EN_VENTANA', 'En ventana'),
    ('COMPLETADA_TARDIA',     'Tardía'),
    ('PENDIENTE_EN_VENTANA',  'Pendiente'),
    ('VENCIDA',               'Vencida')
  ) AS oltp(codigo_estado, nombre_estado)
  ON dim.codigo_estado = oltp.codigo_estado
  WHEN MATCHED AND dim.nombre_estado IS DISTINCT FROM oltp.nombre_estado THEN
    UPDATE SET nombre_estado = oltp.nombre_estado
  WHEN NOT MATCHED THEN
    INSERT (codigo_estado, nombre_estado) VALUES (oltp.codigo_estado, oltp.nombre_estado);

  -- 10. PuenteProgramaPractica
  MERGE INTO dm.puenteprogramapractica AS dim
  USING (
    SELECT dp.sk_programa, dpr.sk_practica
    FROM stg_oltp.programa_practicas pp
    INNER JOIN dm.dimprograma dp ON dp.id_programa = pp.id_programa AND dp.es_actual = 1
    INNER JOIN dm.dimpractica dpr ON dpr.id_practica = pp.id_practica
  ) AS oltp
  ON dim.sk_programa = oltp.sk_programa AND dim.sk_practica = oltp.sk_practica
  WHEN NOT MATCHED THEN
    INSERT (sk_programa, sk_practica) VALUES (oltp.sk_programa, oltp.sk_practica);

  -- 10b. Materializar tablas transaccionales en TEMP TABLEs locales indexadas (evita Nested Loop sobre FDW)
  CREATE TEMP TABLE tmp_asig ON COMMIT DROP AS
  SELECT id_asignacion, id_estudiante, id_programa, fecha_inscripcion, estado_asignacion, fecha_retiro
  FROM stg_oltp.asignaciones WHERE fecha_inscripcion <= p_fecha_corte;
  CREATE INDEX ix_tmp_asig ON tmp_asig (id_asignacion);
  CREATE INDEX ix_tmp_asig_prog ON tmp_asig (id_programa);
  ANALYZE tmp_asig;

  CREATE TEMP TABLE tmp_ses ON COMMIT DROP AS
  SELECT id_sesion, id_programa, fecha_sesion, estado_sesion
  FROM stg_oltp.sesiones WHERE estado_sesion = 'REALIZADA' AND fecha_sesion <= p_fecha_corte;
  CREATE INDEX ix_tmp_ses_prog ON tmp_ses (id_programa, fecha_sesion);
  ANALYZE tmp_ses;

  CREATE TEMP TABLE tmp_asis ON COMMIT DROP AS
  SELECT id_asignacion, id_sesion, estado_asistencia, minutos_asistidos
  FROM stg_oltp.asistencias;
  CREATE INDEX ix_tmp_asis ON tmp_asis (id_asignacion, id_sesion);
  ANALYZE tmp_asis;

  CREATE TEMP TABLE tmp_op ON COMMIT DROP AS
  SELECT id_oportunidad, id_asignacion, id_estudiante, id_programa, id_instrumento,
         id_version_instrumento, id_evento_indice, momento, fecha_ventana_inicio,
         fecha_ventana_fin, fecha_prevista, aplicable
  FROM stg_oltp.oportunidades_evaluacion
  WHERE aplicable = 1 AND fecha_ventana_inicio <= p_fecha_corte;
  CREATE INDEX ix_tmp_op_id ON tmp_op (id_oportunidad);
  CREATE INDEX ix_tmp_op_pair ON tmp_op (momento, id_asignacion, id_instrumento);
  ANALYZE tmp_op;

  CREATE TEMP TABLE tmp_res ON COMMIT DROP AS
  SELECT id_resultado, id_oportunidad, puntaje_total, numero_version, fecha_realizacion, en_ventana
  FROM stg_oltp.resultados_evaluacion
  WHERE es_vigente = 1 AND estado_validez = 'VALIDO' AND fecha_realizacion <= p_fecha_corte;
  CREATE INDEX ix_tmp_res_op ON tmp_res (id_oportunidad);
  ANALYZE tmp_res;

  -- 11. HechoContinuidad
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
      FROM tmp_asig a
      INNER JOIN dm.dimestudiante de ON de.id_estudiante = a.id_estudiante AND de.es_actual = 1
      INNER JOIN dm.dimprograma dp ON dp.id_programa = a.id_programa AND dp.es_actual = 1
      LEFT JOIN tmp_ses s
        ON s.id_programa = a.id_programa
       AND s.fecha_sesion >= a.fecha_inscripcion
      LEFT JOIN tmp_asis asis
        ON asis.id_asignacion = a.id_asignacion AND asis.id_sesion = s.id_sesion
    ),
    resumen_asig AS (
      SELECT
        id_asignacion, sk_estudiante, sk_programa, estado_asignacion, fecha_retiro,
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
        v_sk_corte AS sk_tiempo_corte, ra.sk_estudiante, ra.sk_programa, ra.id_asignacion,
        CASE
          WHEN ra.estado_asignacion = 'RETIRADO' AND ra.fecha_retiro <= p_fecha_corte THEN 'RETIRADO'
          WHEN ra.sesionesexigibles < 3 THEN 'NO_EVALUABLE'
          WHEN ra.asistio_ultima = 1 THEN 'ACTIVO'
          WHEN ra.asistio_ultimas_3 = 1 THEN 'EN_RIESGO'
          ELSE 'ABANDONO'
        END AS codigo_estado_calc,
        CASE
          WHEN ra.estado_asignacion = 'RETIRADO' AND ra.fecha_retiro <= p_fecha_corte THEN 0::smallint
          WHEN ra.sesionesexigibles < 3 THEN 0::smallint
          ELSE 1::smallint
        END AS esevaluable_calc,
        ra.sesionesexigibles, ra.asistencias, ra.inasistencias, ra.minutosasistidos,
        ra.fecha_primera_asistencia, ra.fecha_ultima_asistencia
      FROM resumen_asig ra
    )
    SELECT
      bc.sk_tiempo_corte, bc.sk_estudiante, bc.sk_programa, dec_est.sk_estado_continuidad,
      bc.id_asignacion, bc.esevaluable_calc AS esevaluable,
      CASE WHEN bc.codigo_estado_calc IN ('ACTIVO', 'EN_RIESGO') AND bc.esevaluable_calc = 1 THEN 1::smallint ELSE 0::smallint END AS continua,
      bc.sesionesexigibles, bc.asistencias, bc.inasistencias, bc.minutosasistidos,
      bc.fecha_primera_asistencia, bc.fecha_ultima_asistencia
    FROM base_cont bc
    INNER JOIN dm.dimestadocontinuidad dec_est
      ON dec_est.codigo_estado = bc.codigo_estado_calc AND dec_est.esevaluable = bc.esevaluable_calc
  ) AS oltp
  ON dim.sk_estudiante = oltp.sk_estudiante AND dim.sk_programa = oltp.sk_programa AND dim.sk_tiempo_corte = oltp.sk_tiempo_corte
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
      sk_estado_continuidad = oltp.sk_estado_continuidad, esevaluable = oltp.esevaluable, continua = oltp.continua,
      sesionesexigibles = oltp.sesionesexigibles, asistencias = oltp.asistencias, inasistencias = oltp.inasistencias,
      minutosasistidos = oltp.minutosasistidos, fecha_primera_asistencia = oltp.fecha_primera_asistencia,
      fecha_ultima_asistencia = oltp.fecha_ultima_asistencia, id_ejecucion_etl = v_id_etl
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

  -- 12. HechoCumplimientoEvaluaciones
  MERGE INTO dm.hechocumplimientoevaluaciones AS dim
  USING (
    SELECT
      op.id_oportunidad,
      v_sk_corte AS sk_tiempo_corte,
      COALESCE(dt_prev.sk_tiempo, -1) AS sk_tiempo_previsto,
      COALESCE(dt_real.sk_tiempo, -1) AS sk_tiempo_realizacion,
      de.sk_estudiante, dp.sk_programa, di.sk_instrumento,
      COALESCE(dev.sk_evento_indice, dev_na.sk_evento_indice) AS sk_evento_indice,
      dmom.sk_momento, deev.sk_estado_evaluacion,
      1::smallint AS oportunidad,
      1::smallint AS eselegible,
      CASE WHEN r.id_resultado IS NOT NULL THEN 1::smallint ELSE 0::smallint END AS escompletadaelegible,
      CASE WHEN r.id_resultado IS NOT NULL AND r.en_ventana = 1 THEN 1::smallint ELSE 0::smallint END AS esenventana,
      CASE WHEN r.id_resultado IS NOT NULL AND r.en_ventana = 0 THEN 1::smallint ELSE 0::smallint END AS estardia,
      CASE WHEN r.id_resultado IS NULL AND p_fecha_corte <= op.fecha_ventana_fin THEN 1::smallint ELSE 0::smallint END AS espendiente,
      CASE WHEN r.id_resultado IS NULL AND p_fecha_corte > op.fecha_ventana_fin THEN 1::smallint ELSE 0::smallint END AS esvencida,
      r.puntaje_total AS puntajeobtenido, r.numero_version AS numeroversion, r.id_resultado AS id_resultado_vigente
    FROM tmp_op op
    INNER JOIN dm.dimestudiante de ON de.id_estudiante = op.id_estudiante AND de.es_actual = 1
    INNER JOIN dm.dimprograma dp ON dp.id_programa = op.id_programa AND dp.es_actual = 1
    INNER JOIN dm.diminstrumento di ON di.id_instrumento = op.id_instrumento AND di.id_version_instrumento = op.id_version_instrumento
    INNER JOIN dm.dimmomento dmom ON dmom.codigo_momento = op.momento
    LEFT JOIN dm.dimeventoindice dev ON dev.id_evento_indice = op.id_evento_indice AND dev.es_actual = 1
    CROSS JOIN LATERAL (SELECT sk_evento_indice FROM dm.dimeventoindice WHERE es_no_aplica = 1 ORDER BY sk_evento_indice LIMIT 1) dev_na
    LEFT JOIN dm.dimtiempo dt_prev ON dt_prev.fecha = op.fecha_prevista
    LEFT JOIN tmp_res r ON r.id_oportunidad = op.id_oportunidad
    LEFT JOIN dm.dimtiempo dt_real ON dt_real.fecha = r.fecha_realizacion
    INNER JOIN dm.dimestadoevaluacion deev ON deev.codigo_estado = (
      CASE
        WHEN r.id_resultado IS NOT NULL AND r.en_ventana = 1 THEN 'COMPLETADA_EN_VENTANA'
        WHEN r.id_resultado IS NOT NULL AND r.en_ventana = 0 THEN 'COMPLETADA_TARDIA'
        WHEN p_fecha_corte > op.fecha_ventana_fin THEN 'VENCIDA'
        ELSE 'PENDIENTE_EN_VENTANA'
      END
    )
  ) AS oltp
  ON dim.id_oportunidad = oltp.id_oportunidad AND dim.sk_tiempo_corte = oltp.sk_tiempo_corte
  WHEN MATCHED AND (
    dim.sk_tiempo_realizacion IS DISTINCT FROM oltp.sk_tiempo_realizacion OR
    dim.sk_estado_evaluacion IS DISTINCT FROM oltp.sk_estado_evaluacion OR
    dim.escompletadaelegible IS DISTINCT FROM oltp.escompletadaelegible OR
    dim.puntajeobtenido IS DISTINCT FROM oltp.puntajeobtenido OR
    dim.id_resultado_vigente IS DISTINCT FROM oltp.id_resultado_vigente
  ) THEN
    UPDATE SET
      sk_tiempo_realizacion = oltp.sk_tiempo_realizacion, sk_estado_evaluacion = oltp.sk_estado_evaluacion,
      escompletadaelegible = oltp.escompletadaelegible, esenventana = oltp.esenventana, estardia = oltp.estardia,
      espendiente = oltp.espendiente, esvencida = oltp.esvencida, puntajeobtenido = oltp.puntajeobtenido,
      numeroversion = oltp.numeroversion, id_resultado_vigente = oltp.id_resultado_vigente, id_ejecucion_etl = v_id_etl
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

  -- 13. HechoResultadosEvaluacion
  MERGE INTO dm.hechoresultadosevaluacion AS dim
  USING (
    SELECT
      v_sk_corte AS sk_tiempo_corte, dt_fin.sk_tiempo AS sk_tiempo_final,
      de.sk_estudiante, dp.sk_programa, di.sk_instrumento,
      COALESCE(dev.sk_evento_indice, dev_na.sk_evento_indice) AS sk_evento_indice,
      op_ini.id_asignacion, r_ini.id_resultado AS id_resultado_inicial, r_fin.id_resultado AS id_resultado_final,
      op_ini.id_version_instrumento, 1::smallint AS paresvalidos,
      r_ini.puntaje_total AS sumainicial, r_fin.puntaje_total AS sumafinal,
      (r_ini.puntaje_total - r_fin.puntaje_total)::smallint AS puntosreduccion,
      CASE WHEN (r_ini.puntaje_total - r_fin.puntaje_total) > 0 THEN 1::smallint ELSE 0::smallint END AS esreduccion,
      CASE WHEN (r_ini.puntaje_total - r_fin.puntaje_total) = 0 THEN 1::smallint ELSE 0::smallint END AS essincambio,
      CASE WHEN (r_ini.puntaje_total - r_fin.puntaje_total) < 0 THEN 1::smallint ELSE 0::smallint END AS esincremento,
      CASE WHEN (r_ini.puntaje_total - r_fin.puntaje_total) >= di.meta_reduccion_operativa THEN 1::smallint ELSE 0::smallint END AS cumplemetaindividual
    FROM tmp_op op_ini
    INNER JOIN tmp_op op_fin
      ON op_fin.id_asignacion = op_ini.id_asignacion
     AND op_fin.id_instrumento = op_ini.id_instrumento
     AND op_fin.id_evento_indice IS NOT DISTINCT FROM op_ini.id_evento_indice
     AND op_ini.momento = 'INICIAL' AND op_fin.momento = 'FINAL'
    INNER JOIN tmp_res r_ini ON r_ini.id_oportunidad = op_ini.id_oportunidad
    INNER JOIN tmp_res r_fin ON r_fin.id_oportunidad = op_fin.id_oportunidad
    INNER JOIN dm.dimestudiante de ON de.id_estudiante = op_ini.id_estudiante AND de.es_actual = 1
    INNER JOIN dm.dimprograma dp ON dp.id_programa = op_ini.id_programa AND dp.es_actual = 1
    INNER JOIN dm.diminstrumento di ON di.id_instrumento = op_ini.id_instrumento AND di.id_version_instrumento = op_ini.id_version_instrumento
    INNER JOIN dm.dimtiempo dt_fin ON dt_fin.fecha = r_fin.fecha_realizacion
    LEFT JOIN dm.dimeventoindice dev ON dev.id_evento_indice = op_ini.id_evento_indice AND dev.es_actual = 1
    CROSS JOIN LATERAL (SELECT sk_evento_indice FROM dm.dimeventoindice WHERE es_no_aplica = 1 ORDER BY sk_evento_indice LIMIT 1) dev_na
    WHERE op_ini.aplicable = 1 AND op_fin.aplicable = 1
  ) AS oltp
  ON dim.sk_estudiante = oltp.sk_estudiante AND dim.sk_programa = oltp.sk_programa
     AND dim.sk_instrumento = oltp.sk_instrumento AND dim.sk_evento_indice = oltp.sk_evento_indice
     AND dim.sk_tiempo_corte = oltp.sk_tiempo_corte
  WHEN MATCHED AND (
    dim.id_resultado_inicial IS DISTINCT FROM oltp.id_resultado_inicial OR
    dim.id_resultado_final IS DISTINCT FROM oltp.id_resultado_final OR
    dim.sumainicial IS DISTINCT FROM oltp.sumainicial OR
    dim.sumafinal IS DISTINCT FROM oltp.sumafinal
  ) THEN
    UPDATE SET
      sk_tiempo_final = oltp.sk_tiempo_final, id_resultado_inicial = oltp.id_resultado_inicial,
      id_resultado_final = oltp.id_resultado_final, sumainicial = oltp.sumainicial, sumafinal = oltp.sumafinal,
      puntosreduccion = oltp.puntosreduccion, esreduccion = oltp.esreduccion, essincambio = oltp.essincambio,
      esincremento = oltp.esincremento, cumplemetaindividual = oltp.cumplemetaindividual, id_ejecucion_etl = v_id_etl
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

  -- 14. ResumenSesionesCorte
  MERGE INTO dm.resumensesionescorte AS dim
  USING (
    SELECT v_sk_corte AS sk_tiempo_corte, COUNT(*)::int AS sesiones_realizadas
    FROM stg_oltp.sesiones
    WHERE estado_sesion = 'REALIZADA' AND fecha_sesion <= p_fecha_corte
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
      mensaje = 'ETL incremental directo en BD (postgres_fdw + MERGE)'
  WHERE id_ejecucion_etl = v_id_etl;

  RETURN v_id_etl;
END;
$$;
