-- ============================================================================
-- ARCHIVO: db/dm/02_etl/01_vistas_extraccion.sql
-- PROPÓSITO: Etapa 1 del ETL (Calendario + Staging desde JSONB).
--   1. dm.cargar_calendario: genera días en DimTiempo (2000-01-01 hasta +2 años).
--   2. dm.preparar_fuentes: convierte el snapshot JSONB enviado por Node.js en
--      16 tablas temporales tipadas (pg_temp.src_*) con índices y estadísticas.
--      (Cuando se usa postgres_fdw, dm.preparar_fuentes_fdw() cumple este mismo rol.)
-- ============================================================================

-- Calendario conformado: fechas diarias para consultas y cortes históricos.
CREATE OR REPLACE FUNCTION dm.cargar_calendario(p_corte DATE) RETURNS VOID
LANGUAGE SQL AS $$
  INSERT INTO dm.dimtiempo (sk_tiempo, fecha, mes, nombre_mes, semestre_academico, anio, es_no_aplica)
  SELECT TO_CHAR(fecha, 'YYYYMMDD')::INT, fecha::DATE,
         EXTRACT(MONTH FROM fecha)::SMALLINT,
         (ARRAY['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'])[EXTRACT(MONTH FROM fecha)::INT],
         EXTRACT(YEAR FROM fecha)::TEXT || CASE WHEN EXTRACT(MONTH FROM fecha) <= 7 THEN '-I' ELSE '-II' END,
         EXTRACT(YEAR FROM fecha)::SMALLINT, 0
  FROM GENERATE_SERIES(DATE '2000-01-01', GREATEST(p_corte, CURRENT_DATE) + 730, INTERVAL '1 day') AS fechas(fecha)
  ON CONFLICT (sk_tiempo) DO NOTHING;
$$;

-- Extracción tipada del snapshot: tablas temporales, sin narraciones ni respuestas individuales.
CREATE OR REPLACE FUNCTION dm.preparar_fuentes(p_snapshot JSONB) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  CREATE TEMP TABLE src_estudiantes (id_estudiante BIGINT, codigo_estudiante VARCHAR(50), edad_anios SMALLINT, sexo_codificado VARCHAR(20), facultad VARCHAR(80), carrera VARCHAR(120), ciclo_academico SMALLINT) ON COMMIT DROP;
  INSERT INTO pg_temp.src_estudiantes SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_estudiantes, p_snapshot->'estudiantes');
  CREATE TEMP TABLE src_programas (id_programa BIGINT, codigo_programa VARCHAR(40), nombre_programa VARCHAR(150), periodo_academico VARCHAR(20), fecha_inicio DATE, fecha_cierre DATE, estado_programa VARCHAR(20), codigo_intervencion VARCHAR(20), nombre_intervencion VARCHAR(100)) ON COMMIT DROP;
  INSERT INTO pg_temp.src_programas SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_programas, p_snapshot->'programas');
  CREATE TEMP TABLE src_cat_practicas (id_practica SMALLINT, codigo_practica VARCHAR(20), nombre_practica VARCHAR(100)) ON COMMIT DROP;
  INSERT INTO pg_temp.src_cat_practicas SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_cat_practicas, p_snapshot->'cat_practicas');
  CREATE TEMP TABLE src_programa_practicas (id_programa BIGINT,id_practica SMALLINT) ON COMMIT DROP;
  INSERT INTO pg_temp.src_programa_practicas SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_programa_practicas,p_snapshot->'programa_practicas');
  CREATE TEMP TABLE src_cat_instrumentos (id_instrumento SMALLINT, codigo_instrumento VARCHAR(15), version_instrumento VARCHAR(30), nombre_instrumento VARCHAR(120), puntaje_minimo SMALLINT, puntaje_maximo SMALLINT, requiere_evento_indice SMALLINT) ON COMMIT DROP;
  INSERT INTO pg_temp.src_cat_instrumentos SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_cat_instrumentos, p_snapshot->'cat_instrumentos');
  CREATE TEMP TABLE src_instrumento_versiones (id_version_instrumento BIGINT, id_instrumento SMALLINT, numero_version VARCHAR(30), idioma VARCHAR(10), estado_contenido VARCHAR(20)) ON COMMIT DROP;
  IF jsonb_typeof(p_snapshot->'instrumento_versiones') = 'array' THEN
    INSERT INTO pg_temp.src_instrumento_versiones SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_instrumento_versiones, p_snapshot->'instrumento_versiones');
  END IF;
  CREATE TEMP TABLE src_cat_categorias_evento_indice (id_categoria_evento SMALLINT, codigo_categoria VARCHAR(40), nombre_categoria VARCHAR(120)) ON COMMIT DROP;
  INSERT INTO pg_temp.src_cat_categorias_evento_indice SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_cat_categorias_evento_indice, p_snapshot->'cat_categorias_evento_indice');
  CREATE TEMP TABLE src_eventos_indice (id_evento_indice BIGINT, codigo_evento_local VARCHAR(30), id_categoria_evento SMALLINT, anio_ocurrencia_aprox SMALLINT) ON COMMIT DROP;
  INSERT INTO pg_temp.src_eventos_indice SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_eventos_indice, p_snapshot->'eventos_indice');
  CREATE TEMP TABLE src_asignaciones (id_asignacion BIGINT, id_estudiante BIGINT, id_programa BIGINT, fecha_inscripcion DATE, fecha_retiro DATE) ON COMMIT DROP;
  INSERT INTO pg_temp.src_asignaciones SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_asignaciones, p_snapshot->'asignaciones');
  CREATE TEMP TABLE src_historial_estados_asignacion (id_historial_asignacion BIGINT, id_asignacion BIGINT, estado_anterior VARCHAR(20), estado_nuevo VARCHAR(20), fecha_efectiva DATE, motivo_codigo VARCHAR(40), estado_registro VARCHAR(20), anulado_en TIMESTAMPTZ, fecha_registro TIMESTAMPTZ) ON COMMIT DROP;
  IF jsonb_typeof(p_snapshot->'historial_estados_asignacion') = 'array' THEN
    INSERT INTO pg_temp.src_historial_estados_asignacion SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_historial_estados_asignacion, p_snapshot->'historial_estados_asignacion');
  END IF;
  CREATE TEMP TABLE src_sesiones (id_sesion BIGINT, id_programa BIGINT, fecha_sesion DATE, estado_sesion VARCHAR(20), numero_sesion SMALLINT) ON COMMIT DROP;
  INSERT INTO pg_temp.src_sesiones SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_sesiones, p_snapshot->'sesiones');
  CREATE TEMP TABLE src_historial_estados_sesion (id_historial_sesion BIGINT, id_sesion BIGINT, estado_anterior VARCHAR(20), estado_nuevo VARCHAR(20), fecha_cambio TIMESTAMPTZ) ON COMMIT DROP;
  IF jsonb_typeof(p_snapshot->'historial_estados_sesion') = 'array' THEN
    INSERT INTO pg_temp.src_historial_estados_sesion SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_historial_estados_sesion, p_snapshot->'historial_estados_sesion');
  END IF;
  CREATE TEMP TABLE src_asistencias (id_asignacion BIGINT, id_sesion BIGINT, estado_asistencia VARCHAR(20), minutos_asistidos SMALLINT) ON COMMIT DROP;
  INSERT INTO pg_temp.src_asistencias SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_asistencias, p_snapshot->'asistencias');
  CREATE TEMP TABLE src_historial_asistencias (id_historial_asistencia BIGINT, id_asignacion BIGINT, id_sesion BIGINT, tipo_operacion VARCHAR(10), estado_anterior VARCHAR(20), estado_nuevo VARCHAR(20), minutos_anteriores SMALLINT, minutos_nuevos SMALLINT, fecha_registro_original TIMESTAMPTZ, fecha_cambio TIMESTAMPTZ) ON COMMIT DROP;
  IF jsonb_typeof(p_snapshot->'historial_asistencias') = 'array' THEN
    INSERT INTO pg_temp.src_historial_asistencias SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_historial_asistencias, p_snapshot->'historial_asistencias');
  END IF;
  CREATE TEMP TABLE src_oportunidades_evaluacion (id_oportunidad BIGINT, id_asignacion BIGINT, id_estudiante BIGINT, id_programa BIGINT, id_instrumento SMALLINT, codigo_instrumento VARCHAR(15), id_version_instrumento BIGINT, id_evento_indice BIGINT, momento VARCHAR(10), aplicable SMALLINT, fecha_ventana_inicio DATE, fecha_ventana_fin DATE, fecha_prevista DATE) ON COMMIT DROP;
  INSERT INTO pg_temp.src_oportunidades_evaluacion SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_oportunidades_evaluacion, p_snapshot->'oportunidades_evaluacion');
  CREATE TEMP TABLE src_resultados_evaluacion (id_resultado BIGINT, id_oportunidad BIGINT, puntaje_total SMALLINT, numero_version SMALLINT, fecha_realizacion DATE, en_ventana SMALLINT, es_vigente SMALLINT, estado_validez VARCHAR(15), vigente_desde TIMESTAMPTZ, vigente_hasta TIMESTAMPTZ) ON COMMIT DROP;
  INSERT INTO pg_temp.src_resultados_evaluacion SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.src_resultados_evaluacion, p_snapshot->'resultados_evaluacion');

 -- Índices y estadísticas para optimizar las uniones y agregaciones de las tablas temporales.
 CREATE INDEX ON pg_temp.src_resultados_evaluacion(id_oportunidad);
 CREATE INDEX ON pg_temp.src_oportunidades_evaluacion(id_asignacion,id_instrumento,momento);
 CREATE INDEX ON pg_temp.src_asistencias(id_asignacion,id_sesion);
 CREATE INDEX ON pg_temp.src_sesiones(id_programa,fecha_sesion);
 CREATE INDEX ON pg_temp.src_historial_estados_asignacion(id_asignacion,fecha_efectiva DESC,id_historial_asignacion DESC);
 CREATE INDEX ON pg_temp.src_historial_estados_sesion(id_sesion,fecha_cambio DESC,id_historial_sesion DESC);
 CREATE INDEX ON pg_temp.src_historial_asistencias(id_asignacion,id_sesion,fecha_cambio DESC,id_historial_asistencia DESC);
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

END $$;
