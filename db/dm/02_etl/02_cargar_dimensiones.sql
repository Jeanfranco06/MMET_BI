-- ============================================================================
-- ARCHIVO: db/dm/02_etl/02_cargar_dimensiones.sql
-- PROPÓSITO: Poblamiento incremental de dimensiones y puente mediante MERGE
--            (sin borrar ni recrear tablas; conserva surrogate keys sk_*).
-- BASE DE DATOS: mmet_bi_dm
-- DEPENDENCIAS: db/dm/02_etl/01_vistas_extraccion.sql
-- ============================================================================

BEGIN;

-- 0. Fila centinela de DimTiempo (-1: No aplica / Pendiente) y DimEventoIndice (No aplica)
INSERT INTO dm.dimtiempo (
  sk_tiempo, fecha, anio, trimestre, mes, nombre_mes, dia, dia_semana,
  nombre_dia, semana_anio, semestre_academico, etiqueta_fecha, es_no_aplica
) VALUES (
  -1, DATE '1900-01-01', 1900, 1, 1, 'No aplica', 1, 1,
  'No aplica', 1, 'N/A', 'Pendiente / N/A', 1
) ON CONFLICT (sk_tiempo) DO NOTHING;

INSERT INTO dm.dimeventoindice (
  id_evento_indice, codigo_evento_local, codigo_categoria, nombre_categoria,
  anio_ocurrencia_aprox, es_no_aplica, fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
)
SELECT NULL, 'NO_APLICA', 'NO_APLICA', 'No aplica (PSS-10 / Sin evento)', NULL, 1, DATE '1900-01-01', NULL, 1
WHERE NOT EXISTS (SELECT 1 FROM dm.dimeventoindice WHERE es_no_aplica = 1);

-- 1. MERGE DimTiempo
MERGE INTO dm.dimtiempo AS dim
USING stg_oltp.v_datos_dim_tiempo AS oltp
ON dim.sk_tiempo = oltp.sk_tiempo
WHEN NOT MATCHED THEN
  INSERT (
    sk_tiempo, fecha, anio, trimestre, mes, nombre_mes, dia, dia_semana,
    nombre_dia, semana_anio, semestre_academico, etiqueta_fecha, es_no_aplica
  )
  VALUES (
    oltp.sk_tiempo, oltp.fecha, oltp.anio, oltp.trimestre, oltp.mes, oltp.nombre_mes,
    oltp.dia, oltp.dia_semana, oltp.nombre_dia, oltp.semana_anio,
    oltp.semestre_academico, oltp.etiqueta_fecha, oltp.es_no_aplica
  );

-- 2. MERGE DimPractica
MERGE INTO dm.dimpractica AS dim
USING (
  SELECT id_practica, codigo_practica, nombre_practica
  FROM stg_oltp.cat_practicas
) AS oltp
ON dim.id_practica = oltp.id_practica
WHEN MATCHED AND (
  dim.codigo_practica IS DISTINCT FROM oltp.codigo_practica OR
  dim.nombre_practica IS DISTINCT FROM oltp.nombre_practica
) THEN
  UPDATE SET
    codigo_practica = oltp.codigo_practica,
    nombre_practica = oltp.nombre_practica
WHEN NOT MATCHED THEN
  INSERT (id_practica, codigo_practica, nombre_practica)
  VALUES (oltp.id_practica, oltp.codigo_practica, oltp.nombre_practica);

-- 3. MERGE DimInstrumento
MERGE INTO dm.diminstrumento AS dim
USING stg_oltp.v_datos_dim_instrumento AS oltp
ON dim.id_instrumento = oltp.id_instrumento
   AND dim.id_version_instrumento = oltp.id_version_instrumento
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
  INSERT (
    id_instrumento, codigo_instrumento, version_instrumento, nombre_instrumento,
    puntaje_minimo, puntaje_maximo, meta_reduccion_operativa,
    requiere_evento_indice, id_version_instrumento
  )
  VALUES (
    oltp.id_instrumento, oltp.codigo_instrumento, oltp.version_instrumento, oltp.nombre_instrumento,
    oltp.puntaje_minimo, oltp.puntaje_maximo, oltp.meta_reduccion_operativa,
    oltp.requiere_evento_indice, oltp.id_version_instrumento
  );

-- 4. MERGE DimEstudiante (actualización sobre versión vigente es_actual = 1)
MERGE INTO dm.dimestudiante AS dim
USING stg_oltp.v_datos_dim_estudiante AS oltp
ON dim.id_estudiante = oltp.id_estudiante AND dim.es_actual = 1
WHEN MATCHED AND (
  dim.edad_anios IS DISTINCT FROM oltp.edad_anios OR
  dim.grupo_etario IS DISTINCT FROM oltp.grupo_etario OR
  dim.facultad IS DISTINCT FROM oltp.facultad OR
  dim.carrera IS DISTINCT FROM oltp.carrera OR
  dim.ciclo_academico IS DISTINCT FROM oltp.ciclo_academico
) THEN
  UPDATE SET
    edad_anios = oltp.edad_anios,
    grupo_etario = oltp.grupo_etario,
    facultad = oltp.facultad,
    carrera = oltp.carrera,
    ciclo_academico = oltp.ciclo_academico
WHEN NOT MATCHED THEN
  INSERT (
    id_estudiante, codigo_estudiante, edad_anios, grupo_etario,
    sexo_codificado, facultad, carrera, ciclo_academico,
    fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
  )
  VALUES (
    oltp.id_estudiante, oltp.codigo_estudiante, oltp.edad_anios, oltp.grupo_etario,
    oltp.sexo_codificado, oltp.facultad, oltp.carrera, oltp.ciclo_academico,
    CURRENT_DATE, NULL, 1
  );

-- 5. MERGE DimPrograma (sobre versión vigente es_actual = 1)
MERGE INTO dm.dimprograma AS dim
USING stg_oltp.v_datos_dim_programa AS oltp
ON dim.id_programa = oltp.id_programa AND dim.es_actual = 1
WHEN MATCHED AND (
  dim.nombre_programa IS DISTINCT FROM oltp.nombre_programa OR
  dim.estado_programa IS DISTINCT FROM oltp.estado_programa OR
  dim.codigo_intervencion IS DISTINCT FROM oltp.codigo_intervencion OR
  dim.nombre_intervencion IS DISTINCT FROM oltp.nombre_intervencion
) THEN
  UPDATE SET
    nombre_programa = oltp.nombre_programa,
    estado_programa = oltp.estado_programa,
    codigo_intervencion = oltp.codigo_intervencion,
    nombre_intervencion = oltp.nombre_intervencion
WHEN NOT MATCHED THEN
  INSERT (
    id_programa, codigo_programa, nombre_programa, periodo_academico,
    fecha_inicio, fecha_cierre, estado_programa,
    codigo_intervencion, nombre_intervencion,
    fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
  )
  VALUES (
    oltp.id_programa, oltp.codigo_programa, oltp.nombre_programa, oltp.periodo_academico,
    oltp.fecha_inicio, oltp.fecha_cierre, oltp.estado_programa,
    oltp.codigo_intervencion, oltp.nombre_intervencion,
    CURRENT_DATE, NULL, 1
  );

-- 6. MERGE DimEventoIndice (sobre versión vigente es_actual = 1)
MERGE INTO dm.dimeventoindice AS dim
USING stg_oltp.v_datos_dim_evento_indice AS oltp
ON dim.id_evento_indice = oltp.id_evento_indice AND dim.es_actual = 1
WHEN MATCHED AND (
  dim.codigo_categoria IS DISTINCT FROM oltp.codigo_categoria OR
  dim.nombre_categoria IS DISTINCT FROM oltp.nombre_categoria OR
  dim.anio_ocurrencia_aprox IS DISTINCT FROM oltp.anio_ocurrencia_aprox
) THEN
  UPDATE SET
    codigo_categoria = oltp.codigo_categoria,
    nombre_categoria = oltp.nombre_categoria,
    anio_ocurrencia_aprox = oltp.anio_ocurrencia_aprox
WHEN NOT MATCHED THEN
  INSERT (
    id_evento_indice, codigo_evento_local, codigo_categoria, nombre_categoria,
    anio_ocurrencia_aprox, es_no_aplica,
    fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
  )
  VALUES (
    oltp.id_evento_indice, oltp.codigo_evento_local, oltp.codigo_categoria, oltp.nombre_categoria,
    oltp.anio_ocurrencia_aprox, 0,
    CURRENT_DATE, NULL, 1
  );

-- 7. MERGE PuenteProgramaPractica (sin DELETE total; agrega nuevas relaciones)
MERGE INTO dm.puenteprogramapractica AS dim
USING (
  SELECT dp.sk_programa, dpr.sk_practica
  FROM stg_oltp.programa_practicas pp
  INNER JOIN dm.dimprograma dp ON dp.id_programa = pp.id_programa AND dp.es_actual = 1
  INNER JOIN dm.dimpractica dpr ON dpr.id_practica = pp.id_practica
) AS oltp
ON dim.sk_programa = oltp.sk_programa AND dim.sk_practica = oltp.sk_practica
WHEN NOT MATCHED THEN
  INSERT (sk_programa, sk_practica)
  VALUES (oltp.sk_programa, oltp.sk_practica);

COMMIT;
