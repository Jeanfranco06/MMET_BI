-- ============================================================================
-- ARCHIVO: db/dm/02_etl/02_cargar_dimensiones.sql
-- PROPÓSITO: Etapa 2 del ETL. Carga de las 9 dimensiones en orden (SCD Tipo 1
--            mediante MERGE) y la tabla puente Programa-Práctica.
--   - Dimensiones 2–6 y 8: provienen de OLTP (Estudiante, Programa, Práctica,
--     Instrumento, Evento Índice y Momento).
--   - Dimensiones 1, 7 y 9: catálogos/calendario conformados propios del DM
--     (Tiempo, EstadoContinuidad y EstadoEvaluacion).
-- ============================================================================

-- Filas centinela iniciales (-1: No aplica / Pendiente). Se ejecuta al instalar el DM.
BEGIN;

INSERT INTO dm.dimtiempo (
  sk_tiempo, fecha, mes, nombre_mes, semestre_academico, anio, es_no_aplica
) VALUES (
  -1, NULL, NULL, NULL, 'NO_APLICA', NULL, 1
) ON CONFLICT (sk_tiempo) DO NOTHING;

INSERT INTO dm.dimeventoindice (
  sk_evento_indice, id_evento_indice, codigo_evento_local, codigo_categoria, nombre_categoria,
  es_no_aplica, fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
)
SELECT -1, NULL, 'NO_APLICA', 'NO_APLICA', 'No aplica (PSS-10 / Sin evento)', 1, DATE '1900-01-01', NULL, 1
WHERE NOT EXISTS (SELECT 1 FROM dm.dimeventoindice WHERE es_no_aplica = 1);

COMMIT;

-- Carga de las 9 dimensiones en orden (SCD Tipo 1 con MERGE) + tabla puente.
CREATE OR REPLACE FUNCTION dm.cargar_dimensiones(v_fecha_corte DATE, v_fecha_observacion DATE) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  -- 1. DimTiempo (calendario conformado + centinela -1)
  INSERT INTO dm.dimtiempo (
    sk_tiempo, fecha, mes, nombre_mes, semestre_academico, anio, es_no_aplica
  ) VALUES (
    -1, NULL, NULL, NULL, 'NO_APLICA', NULL, 1
  ) ON CONFLICT (sk_tiempo) DO NOTHING;
  PERFORM dm.cargar_calendario(v_fecha_corte);

  -- 2. DimEstudiante (SCD Tipo 1 con MERGE + minimización de datos)
  MERGE INTO dm.DimEstudiante AS tgt
  USING (
    SELECT
      e.id_estudiante,
      e.codigo_estudiante,
      CASE
        WHEN e.edad_anios BETWEEN 18 AND 20 THEN '18-20'
        WHEN e.edad_anios BETWEEN 21 AND 24 THEN '21-24'
        ELSE '25+'
      END AS grupo_etario,
      e.sexo_codificado,
      e.facultad,
      e.carrera,
      e.ciclo_academico
    FROM pg_temp.src_estudiantes e
  ) AS src
  ON tgt.id_estudiante = src.id_estudiante AND tgt.es_actual = 1
  WHEN MATCHED AND (
    tgt.codigo_estudiante IS DISTINCT FROM src.codigo_estudiante OR
    tgt.grupo_etario      IS DISTINCT FROM src.grupo_etario OR
    tgt.sexo_codificado   IS DISTINCT FROM src.sexo_codificado OR
    tgt.facultad          IS DISTINCT FROM src.facultad OR
    tgt.carrera           IS DISTINCT FROM src.carrera OR
    tgt.ciclo_academico   IS DISTINCT FROM src.ciclo_academico
  ) THEN
    UPDATE SET
      codigo_estudiante = src.codigo_estudiante,
      grupo_etario      = src.grupo_etario,
      sexo_codificado   = src.sexo_codificado,
      facultad          = src.facultad,
      carrera           = src.carrera,
      ciclo_academico   = src.ciclo_academico
  WHEN NOT MATCHED THEN
    INSERT (
      id_estudiante, codigo_estudiante, grupo_etario,
      sexo_codificado, facultad, carrera, ciclo_academico,
      fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
    )
    VALUES (
      src.id_estudiante, src.codigo_estudiante, src.grupo_etario,
      src.sexo_codificado, src.facultad, src.carrera, src.ciclo_academico,
      DATE '1900-01-01', NULL, 1
    );

  -- 3. DimPrograma (SCD Tipo 1 con MERGE)
  MERGE INTO dm.DimPrograma AS tgt
  USING pg_temp.src_programas AS src
  ON tgt.id_programa = src.id_programa AND tgt.es_actual = 1
  WHEN MATCHED AND (
    tgt.codigo_programa     IS DISTINCT FROM src.codigo_programa OR
    tgt.nombre_programa     IS DISTINCT FROM src.nombre_programa OR
    tgt.periodo_academico   IS DISTINCT FROM src.periodo_academico OR
    tgt.fecha_inicio        IS DISTINCT FROM src.fecha_inicio OR
    tgt.fecha_cierre        IS DISTINCT FROM src.fecha_cierre OR
    tgt.estado_programa     IS DISTINCT FROM src.estado_programa OR
    tgt.codigo_intervencion IS DISTINCT FROM src.codigo_intervencion OR
    tgt.nombre_intervencion IS DISTINCT FROM src.nombre_intervencion
  ) THEN
    UPDATE SET
      codigo_programa     = src.codigo_programa,
      nombre_programa     = src.nombre_programa,
      periodo_academico   = src.periodo_academico,
      fecha_inicio        = src.fecha_inicio,
      fecha_cierre        = src.fecha_cierre,
      estado_programa     = src.estado_programa,
      codigo_intervencion = src.codigo_intervencion,
      nombre_intervencion = src.nombre_intervencion
  WHEN NOT MATCHED THEN
    INSERT (
      id_programa, codigo_programa, nombre_programa, periodo_academico,
      fecha_inicio, fecha_cierre, estado_programa, codigo_intervencion, nombre_intervencion,
      fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
    )
    VALUES (
      src.id_programa, src.codigo_programa, src.nombre_programa, src.periodo_academico,
      src.fecha_inicio, src.fecha_cierre, src.estado_programa, src.codigo_intervencion, src.nombre_intervencion,
      DATE '1900-01-01', NULL, 1
    );

  -- 4. DimPractica (y PuenteProgramaPractica)
  MERGE INTO dm.DimPractica AS tgt
  USING pg_temp.src_cat_practicas AS src
  ON tgt.id_practica = src.id_practica
  WHEN MATCHED AND (
    tgt.codigo_practica IS DISTINCT FROM src.codigo_practica OR
    tgt.nombre_practica IS DISTINCT FROM src.nombre_practica
  ) THEN
    UPDATE SET
      codigo_practica = src.codigo_practica,
      nombre_practica = src.nombre_practica
  WHEN NOT MATCHED THEN
    INSERT (id_practica, codigo_practica, nombre_practica)
    VALUES (src.id_practica, src.codigo_practica, src.nombre_practica);

  DELETE FROM dm.PuenteProgramaPractica pp
  USING dm.DimPrograma p
  WHERE pp.sk_programa = p.sk_programa AND p.es_actual = 1;

  INSERT INTO dm.PuenteProgramaPractica (sk_programa, sk_practica)
  SELECT p.sk_programa, t.sk_practica
  FROM pg_temp.src_programa_practicas pp
  JOIN dm.DimPrograma p ON p.id_programa = pp.id_programa AND p.es_actual = 1
  JOIN dm.DimPractica t ON t.id_practica = pp.id_practica
  ON CONFLICT DO NOTHING;

  -- 5. DimInstrumento (legado sin id_version + versiones publicadas)
  MERGE INTO dm.DimInstrumento AS tgt
  USING pg_temp.src_cat_instrumentos AS src
  ON tgt.id_instrumento = src.id_instrumento AND tgt.id_version_instrumento IS NULL
  WHEN MATCHED AND (
    tgt.codigo_instrumento  IS DISTINCT FROM src.codigo_instrumento OR
    tgt.version_instrumento IS DISTINCT FROM src.version_instrumento OR
    tgt.nombre_instrumento  IS DISTINCT FROM src.nombre_instrumento
  ) THEN
    UPDATE SET
      codigo_instrumento       = src.codigo_instrumento,
      version_instrumento      = src.version_instrumento,
      nombre_instrumento       = src.nombre_instrumento,
      meta_reduccion_operativa = CASE WHEN src.codigo_instrumento = 'PSS-10' THEN 4.00 ELSE 10.00 END
  WHEN NOT MATCHED THEN
    INSERT (
      id_instrumento, id_version_instrumento, codigo_instrumento, version_instrumento,
      nombre_instrumento, meta_reduccion_operativa
    )
    VALUES (
      src.id_instrumento, NULL, src.codigo_instrumento, src.version_instrumento,
      src.nombre_instrumento, CASE WHEN src.codigo_instrumento = 'PSS-10' THEN 4.00 ELSE 10.00 END
    );

  MERGE INTO dm.DimInstrumento AS tgt
  USING (
    SELECT iv.id_instrumento, iv.id_version_instrumento, ci.codigo_instrumento,
           iv.numero_version, ci.nombre_instrumento
    FROM pg_temp.src_instrumento_versiones iv
    JOIN pg_temp.src_cat_instrumentos ci ON ci.id_instrumento = iv.id_instrumento
  ) AS src
  ON tgt.id_instrumento = src.id_instrumento AND tgt.id_version_instrumento = src.id_version_instrumento
  WHEN MATCHED AND (
    tgt.codigo_instrumento  IS DISTINCT FROM src.codigo_instrumento OR
    tgt.version_instrumento IS DISTINCT FROM src.numero_version OR
    tgt.nombre_instrumento  IS DISTINCT FROM src.nombre_instrumento
  ) THEN
    UPDATE SET
      codigo_instrumento       = src.codigo_instrumento,
      version_instrumento      = src.numero_version,
      nombre_instrumento       = src.nombre_instrumento,
      meta_reduccion_operativa = CASE WHEN src.codigo_instrumento = 'PSS-10' THEN 4.00 ELSE 10.00 END
  WHEN NOT MATCHED THEN
    INSERT (
      id_instrumento, id_version_instrumento, codigo_instrumento, version_instrumento,
      nombre_instrumento, meta_reduccion_operativa
    )
    VALUES (
      src.id_instrumento, src.id_version_instrumento, src.codigo_instrumento, src.numero_version,
      src.nombre_instrumento, CASE WHEN src.codigo_instrumento = 'PSS-10' THEN 4.00 ELSE 10.00 END
    );

  -- 6. DimEventoIndice (SCD Tipo 1 con MERGE; preserva fila -1 'No aplica')
  MERGE INTO dm.DimEventoIndice AS tgt
  USING (
    SELECT ei.id_evento_indice, ei.codigo_evento_local, cat.codigo_categoria, cat.nombre_categoria
    FROM pg_temp.src_eventos_indice ei
    JOIN pg_temp.src_cat_categorias_evento_indice cat ON cat.id_categoria_evento = ei.id_categoria_evento
  ) AS src
  ON tgt.id_evento_indice = src.id_evento_indice AND tgt.es_no_aplica = 0 AND tgt.es_actual = 1
  WHEN MATCHED AND (
    tgt.codigo_evento_local IS DISTINCT FROM src.codigo_evento_local OR
    tgt.codigo_categoria    IS DISTINCT FROM src.codigo_categoria OR
    tgt.nombre_categoria    IS DISTINCT FROM src.nombre_categoria
  ) THEN
    UPDATE SET
      codigo_evento_local = src.codigo_evento_local,
      codigo_categoria    = src.codigo_categoria,
      nombre_categoria    = src.nombre_categoria
  WHEN NOT MATCHED THEN
    INSERT (
      id_evento_indice, codigo_evento_local, codigo_categoria, nombre_categoria,
      es_no_aplica, fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
    )
    VALUES (
      src.id_evento_indice, src.codigo_evento_local, src.codigo_categoria, src.nombre_categoria,
      0, DATE '1900-01-01', NULL, 1
    );

  -- 7. DimEstadoContinuidad (catálogo conformado derivado de reglas BI)
  MERGE INTO dm.dimestadocontinuidad AS dim
  USING (VALUES
    ('ACTIVO',       'Activo',       1::smallint, 1::smallint),
    ('EN_RIESGO',    'En riesgo',    1::smallint, 2::smallint),
    ('ABANDONO',     'Abandono',     1::smallint, 3::smallint),
    ('RETIRADO',     'Retirado',     1::smallint, 4::smallint),
    ('RETIRADO',     'Retirado',     0::smallint, 5::smallint),
    ('NO_EVALUABLE', 'No evaluable', 0::smallint, 6::smallint)
  ) AS catalogo(codigo_estado, nombre_estado, esevaluable, orden_visual)
  ON dim.codigo_estado = catalogo.codigo_estado AND dim.esevaluable = catalogo.esevaluable
  WHEN MATCHED AND (
    dim.nombre_estado IS DISTINCT FROM catalogo.nombre_estado OR
    dim.orden_visual IS DISTINCT FROM catalogo.orden_visual
  ) THEN
    UPDATE SET
      nombre_estado = catalogo.nombre_estado,
      orden_visual = catalogo.orden_visual
  WHEN NOT MATCHED THEN
    INSERT (codigo_estado, nombre_estado, esevaluable, orden_visual)
    VALUES (catalogo.codigo_estado, catalogo.nombre_estado, catalogo.esevaluable, catalogo.orden_visual);

  -- 8. DimMomento: códigos presentes en las oportunidades de evaluación del OLTP.
  -- Conserva filas existentes aunque un snapshot vacío o parcial no las incluya.
  MERGE INTO dm.dimmomento AS dim
  USING (
    SELECT DISTINCT momento AS codigo_momento, INITCAP(momento) AS nombre_momento
    FROM pg_temp.src_oportunidades_evaluacion
  ) AS oltp
  ON dim.codigo_momento = oltp.codigo_momento
  WHEN MATCHED AND dim.nombre_momento IS DISTINCT FROM oltp.nombre_momento THEN
    UPDATE SET nombre_momento = oltp.nombre_momento
  WHEN NOT MATCHED THEN
    INSERT (codigo_momento, nombre_momento)
    VALUES (oltp.codigo_momento, oltp.nombre_momento);

  -- 9. DimEstadoEvaluacion (catálogo conformado derivado de cumplimiento BI)
  MERGE INTO dm.dimestadoevaluacion AS dim
  USING (VALUES
    ('COMPLETADA_EN_VENTANA', 'En ventana'),
    ('COMPLETADA_TARDIA',     'Tardía'),
    ('PENDIENTE_EN_VENTANA',  'Pendiente'),
    ('VENCIDA',               'Vencida')
  ) AS catalogo(codigo_estado, nombre_estado)
  ON dim.codigo_estado = catalogo.codigo_estado
  WHEN MATCHED AND dim.nombre_estado IS DISTINCT FROM catalogo.nombre_estado THEN
    UPDATE SET nombre_estado = catalogo.nombre_estado
  WHEN NOT MATCHED THEN
    INSERT (codigo_estado, nombre_estado)
    VALUES (catalogo.codigo_estado, catalogo.nombre_estado);
END $$;
