-- ============================================================================
-- ARCHIVO: db/dm/02_etl/04_funcion_ejecutar_etl_fdw.sql
-- PROPÓSITO: Transporte opcional vía postgres_fdw (stg_oltp.*) que llena las
--            mismas tablas temporales pg_temp.src_* del ETL canónico y delega
--            el 100% de las reglas (SCD2, reconstrucción temporal al corte,
--            incidencias de calidad y carga de hechos) en dm.ejecutar_etl().
-- BASE DE DATOS: mmet_bi_dm
-- DEPENDENCIAS: 01_vistas_extraccion.sql, 02_cargar_dimensiones.sql, 03_cargar_hechos.sql
--               (y 00_conexion_oltp_fdw.sql únicamente si se invoca la vía FDW)
-- ============================================================================

CREATE OR REPLACE FUNCTION dm.preparar_fuentes_fdw() RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  CREATE TEMP TABLE src_estudiantes (
    id_estudiante BIGINT, codigo_estudiante VARCHAR(50), edad_anios SMALLINT,
    sexo_codificado VARCHAR(20), facultad VARCHAR(80), carrera VARCHAR(120), ciclo_academico SMALLINT
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_estudiantes
  SELECT id_estudiante, codigo_estudiante, edad_anios, sexo_codificado, facultad, carrera, ciclo_academico
  FROM stg_oltp.estudiantes;

  CREATE TEMP TABLE src_programas (
    id_programa BIGINT, codigo_programa VARCHAR(40), nombre_programa VARCHAR(150),
    periodo_academico VARCHAR(20), fecha_inicio DATE, fecha_cierre DATE,
    estado_programa VARCHAR(20), codigo_intervencion VARCHAR(20), nombre_intervencion VARCHAR(100)
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_programas
  SELECT
    p.id_programa,
    p.codigo_programa,
    p.nombre_programa,
    p.periodo_academico,
    p.fecha_inicio,
    p.fecha_cierre,
    p.estado_programa,
    CASE WHEN COUNT(c.id_practica) = 1 THEN MIN(c.codigo_practica)::varchar(20) ELSE 'MIXTO'::varchar(20) END AS codigo_intervencion,
    CASE WHEN COUNT(c.id_practica) = 1 THEN MIN(c.nombre_practica)::varchar(100) ELSE 'Combinación de técnicas'::varchar(100) END AS nombre_intervencion
  FROM stg_oltp.programas p
  LEFT JOIN stg_oltp.programa_practicas pp ON pp.id_programa = p.id_programa
  LEFT JOIN stg_oltp.cat_practicas c ON c.id_practica = pp.id_practica
  GROUP BY p.id_programa, p.codigo_programa, p.nombre_programa, p.periodo_academico,
           p.fecha_inicio, p.fecha_cierre, p.estado_programa;

  CREATE TEMP TABLE src_cat_practicas (
    id_practica SMALLINT, codigo_practica VARCHAR(20), nombre_practica VARCHAR(100)
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_cat_practicas
  SELECT id_practica, codigo_practica, nombre_practica
  FROM stg_oltp.cat_practicas;

  CREATE TEMP TABLE src_programa_practicas (
    id_programa BIGINT, id_practica SMALLINT
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_programa_practicas
  SELECT id_programa, id_practica
  FROM stg_oltp.programa_practicas;

  CREATE TEMP TABLE src_cat_instrumentos (
    id_instrumento SMALLINT, codigo_instrumento VARCHAR(15), version_instrumento VARCHAR(30),
    nombre_instrumento VARCHAR(120), puntaje_minimo SMALLINT, puntaje_maximo SMALLINT, requiere_evento_indice SMALLINT
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_cat_instrumentos
  SELECT id_instrumento, codigo_instrumento, version_instrumento, nombre_instrumento,
         puntaje_minimo, puntaje_maximo, requiere_evento_indice
  FROM stg_oltp.cat_instrumentos;

  CREATE TEMP TABLE src_instrumento_versiones (
    id_version_instrumento BIGINT, id_instrumento SMALLINT, numero_version VARCHAR(30),
    idioma VARCHAR(10), estado_contenido VARCHAR(20)
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_instrumento_versiones
  SELECT id_version_instrumento, id_instrumento, numero_version, idioma, estado_contenido
  FROM stg_oltp.instrumento_versiones;

  CREATE TEMP TABLE src_cat_categorias_evento_indice (
    id_categoria_evento SMALLINT, codigo_categoria VARCHAR(40), nombre_categoria VARCHAR(120)
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_cat_categorias_evento_indice
  SELECT id_categoria_evento, codigo_categoria, nombre_categoria
  FROM stg_oltp.cat_categorias_evento_indice;

  CREATE TEMP TABLE src_eventos_indice (
    id_evento_indice BIGINT, codigo_evento_local VARCHAR(30), id_categoria_evento SMALLINT, anio_ocurrencia_aprox SMALLINT
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_eventos_indice
  SELECT id_evento_indice, codigo_evento_local, id_categoria_evento, anio_ocurrencia_aprox
  FROM stg_oltp.eventos_indice;

  CREATE TEMP TABLE src_asignaciones (
    id_asignacion BIGINT, id_estudiante BIGINT, id_programa BIGINT, fecha_inscripcion DATE, fecha_retiro DATE
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_asignaciones
  SELECT id_asignacion, id_estudiante, id_programa, fecha_inscripcion, fecha_retiro
  FROM stg_oltp.asignaciones;

  CREATE TEMP TABLE src_historial_estados_asignacion (
    id_historial_asignacion BIGINT, id_asignacion BIGINT, estado_anterior VARCHAR(20), estado_nuevo VARCHAR(20),
    fecha_efectiva DATE, motivo_codigo VARCHAR(40), estado_registro VARCHAR(20), anulado_en TIMESTAMPTZ, fecha_registro TIMESTAMPTZ
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_historial_estados_asignacion
  SELECT id_historial_asignacion, id_asignacion, estado_anterior, estado_nuevo, fecha_efectiva,
         motivo_codigo, estado_registro, anulado_en, fecha_registro
  FROM stg_oltp.historial_estados_asignacion;

  CREATE TEMP TABLE src_sesiones (
    id_sesion BIGINT, id_programa BIGINT, fecha_sesion DATE, estado_sesion VARCHAR(20), numero_sesion SMALLINT
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_sesiones
  SELECT id_sesion, id_programa, fecha_sesion, estado_sesion, numero_sesion
  FROM stg_oltp.sesiones;

  CREATE TEMP TABLE src_historial_estados_sesion (
    id_historial_sesion BIGINT, id_sesion BIGINT, estado_anterior VARCHAR(20), estado_nuevo VARCHAR(20), fecha_cambio TIMESTAMPTZ
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_historial_estados_sesion
  SELECT id_historial_sesion, id_sesion, estado_anterior, estado_nuevo, fecha_cambio
  FROM stg_oltp.historial_estados_sesion;

  CREATE TEMP TABLE src_asistencias (
    id_asignacion BIGINT, id_sesion BIGINT, estado_asistencia VARCHAR(20), minutos_asistidos SMALLINT
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_asistencias
  SELECT id_asignacion, id_sesion, estado_asistencia, minutos_asistidos
  FROM stg_oltp.asistencias;

  CREATE TEMP TABLE src_historial_asistencias (
    id_historial_asistencia BIGINT, id_asignacion BIGINT, id_sesion BIGINT, tipo_operacion VARCHAR(10),
    estado_anterior VARCHAR(20), estado_nuevo VARCHAR(20), minutos_anteriores SMALLINT, minutos_nuevos SMALLINT,
    fecha_registro_original TIMESTAMPTZ, fecha_cambio TIMESTAMPTZ
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_historial_asistencias
  SELECT id_historial_asistencia, id_asignacion, id_sesion, tipo_operacion, estado_anterior, estado_nuevo,
         minutos_anteriores, minutos_nuevos, fecha_registro_original, fecha_cambio
  FROM stg_oltp.historial_asistencias;

  CREATE TEMP TABLE src_oportunidades_evaluacion (
    id_oportunidad BIGINT, id_asignacion BIGINT, id_estudiante BIGINT, id_programa BIGINT,
    id_instrumento SMALLINT, codigo_instrumento VARCHAR(15), id_version_instrumento BIGINT,
    id_evento_indice BIGINT, momento VARCHAR(10), aplicable SMALLINT,
    fecha_ventana_inicio DATE, fecha_ventana_fin DATE, fecha_prevista DATE
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_oportunidades_evaluacion
  SELECT id_oportunidad, id_asignacion, id_estudiante, id_programa, id_instrumento, codigo_instrumento,
         id_version_instrumento, id_evento_indice, momento, aplicable,
         fecha_ventana_inicio, fecha_ventana_fin, fecha_prevista
  FROM stg_oltp.oportunidades_evaluacion;

  CREATE TEMP TABLE src_resultados_evaluacion (
    id_resultado BIGINT, id_oportunidad BIGINT, puntaje_total SMALLINT, numero_version SMALLINT,
    fecha_realizacion DATE, en_ventana SMALLINT, es_vigente SMALLINT, estado_validez VARCHAR(15),
    vigente_desde TIMESTAMPTZ, vigente_hasta TIMESTAMPTZ
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_resultados_evaluacion
  SELECT id_resultado, id_oportunidad, puntaje_total, numero_version, fecha_realizacion, en_ventana,
         es_vigente, estado_validez, vigente_desde, vigente_hasta
  FROM stg_oltp.resultados_evaluacion;

  -- Mismos índices y ANALYZE que dm.preparar_fuentes(JSONB)
  CREATE INDEX ON pg_temp.src_resultados_evaluacion(id_oportunidad);
  CREATE INDEX ON pg_temp.src_oportunidades_evaluacion(id_oportunidad);
  CREATE INDEX ON pg_temp.src_oportunidades_evaluacion(id_asignacion, id_instrumento, momento);
  CREATE INDEX ON pg_temp.src_asistencias(id_asignacion, id_sesion);
  CREATE INDEX ON pg_temp.src_sesiones(id_programa, fecha_sesion);
  CREATE INDEX ON pg_temp.src_historial_estados_asignacion(id_asignacion, fecha_efectiva DESC, id_historial_asignacion DESC);
  CREATE INDEX ON pg_temp.src_historial_estados_sesion(id_sesion, fecha_cambio DESC, id_historial_sesion DESC);
  CREATE INDEX ON pg_temp.src_historial_asistencias(id_asignacion, id_sesion, fecha_cambio DESC, id_historial_asistencia DESC);

  ANALYZE pg_temp.src_estudiantes;
  ANALYZE pg_temp.src_programas;
  ANALYZE pg_temp.src_cat_practicas;
  ANALYZE pg_temp.src_cat_instrumentos;
  ANALYZE pg_temp.src_cat_categorias_evento_indice;
  ANALYZE pg_temp.src_eventos_indice;
  ANALYZE pg_temp.src_asignaciones;
  ANALYZE pg_temp.src_sesiones;
  ANALYZE pg_temp.src_asistencias;
  ANALYZE pg_temp.src_oportunidades_evaluacion;
  ANALYZE pg_temp.src_resultados_evaluacion;
  ANALYZE pg_temp.src_historial_estados_asignacion;
  ANALYZE pg_temp.src_historial_estados_sesion;
  ANALYZE pg_temp.src_historial_asistencias;
END;
$$;

CREATE OR REPLACE FUNCTION dm.ejecutar_etl_fdw(p_fecha_corte DATE)
RETURNS BIGINT
LANGUAGE plpgsql AS $$
BEGIN
  RETURN dm.ejecutar_etl(p_fecha_corte, NULL::jsonb);
END;
$$;
