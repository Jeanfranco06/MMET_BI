-- ============================================================================
-- ARCHIVO: db/dm/02_etl/01_vistas_extraccion.sql
-- PROPÓSITO: Vistas de extracción y transformación desde stg_oltp (patrón del
--            docente: SELECT, INNER JOIN, CASE, funciones de fecha, CAST, UNION).
-- BASE DE DATOS: mmet_bi_dm
-- DEPENDENCIAS: db/dm/02_etl/00_conexion_oltp_fdw.sql
-- ============================================================================

-- 1. Vista de fechas consolidadas para DimTiempo (UNION de todas las fuentes de fecha)
CREATE OR REPLACE VIEW stg_oltp.v_datos_dim_tiempo AS
WITH fechas_union AS (
  SELECT fecha_inicio::date AS fecha FROM stg_oltp.programas WHERE fecha_inicio IS NOT NULL
  UNION
  SELECT fecha_cierre::date AS fecha FROM stg_oltp.programas WHERE fecha_cierre IS NOT NULL
  UNION
  SELECT fecha_sesion::date AS fecha FROM stg_oltp.sesiones WHERE fecha_sesion IS NOT NULL
  UNION
  SELECT fecha_inscripcion::date AS fecha FROM stg_oltp.asignaciones WHERE fecha_inscripcion IS NOT NULL
  UNION
  SELECT fecha_retiro::date AS fecha FROM stg_oltp.asignaciones WHERE fecha_retiro IS NOT NULL
  UNION
  SELECT fecha_ventana_inicio::date AS fecha FROM stg_oltp.oportunidades_evaluacion WHERE fecha_ventana_inicio IS NOT NULL
  UNION
  SELECT fecha_ventana_fin::date AS fecha FROM stg_oltp.oportunidades_evaluacion WHERE fecha_ventana_fin IS NOT NULL
  UNION
  SELECT fecha_prevista::date AS fecha FROM stg_oltp.oportunidades_evaluacion WHERE fecha_prevista IS NOT NULL
  UNION
  SELECT fecha_realizacion::date AS fecha FROM stg_oltp.resultados_evaluacion WHERE fecha_realizacion IS NOT NULL
  UNION
  SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date AS fecha
)
SELECT
  TO_CHAR(f.fecha, 'YYYYMMDD')::int AS sk_tiempo,
  f.fecha,
  EXTRACT(YEAR FROM f.fecha)::smallint AS anio,
  EXTRACT(QUARTER FROM f.fecha)::smallint AS trimestre,
  EXTRACT(MONTH FROM f.fecha)::smallint AS mes,
  CASE EXTRACT(MONTH FROM f.fecha)::int
    WHEN 1 THEN 'Enero' WHEN 2 THEN 'Febrero' WHEN 3 THEN 'Marzo'
    WHEN 4 THEN 'Abril' WHEN 5 THEN 'Mayo' WHEN 6 THEN 'Junio'
    WHEN 7 THEN 'Julio' WHEN 8 THEN 'Agosto' WHEN 9 THEN 'Septiembre'
    WHEN 10 THEN 'Octubre' WHEN 11 THEN 'Noviembre' ELSE 'Diciembre'
  END::varchar(20) AS nombre_mes,
  EXTRACT(DAY FROM f.fecha)::smallint AS dia,
  EXTRACT(ISODOW FROM f.fecha)::smallint AS dia_semana,
  CASE EXTRACT(ISODOW FROM f.fecha)::int
    WHEN 1 THEN 'Lunes' WHEN 2 THEN 'Martes' WHEN 3 THEN 'Miércoles'
    WHEN 4 THEN 'Jueves' WHEN 5 THEN 'Viernes' WHEN 6 THEN 'Sábado' ELSE 'Domingo'
  END::varchar(20) AS nombre_dia,
  EXTRACT(WEEK FROM f.fecha)::smallint AS semana_anio,
  (EXTRACT(YEAR FROM f.fecha)::text || '-' ||
    CASE WHEN EXTRACT(MONTH FROM f.fecha) <= 7 THEN 'I' ELSE 'II' END)::varchar(15) AS semestre_academico,
  TO_CHAR(f.fecha, 'YYYY-MM-DD')::varchar(20) AS etiqueta_fecha,
  0::smallint AS es_no_aplica
FROM fechas_union f;

-- 2. Vista de preparación para DimEstudiante (clasificación etaria con CASE)
CREATE OR REPLACE VIEW stg_oltp.v_datos_dim_estudiante AS
SELECT
  e.id_estudiante,
  e.codigo_estudiante,
  e.edad_anios,
  CASE
    WHEN e.edad_anios < 20 THEN '18-19 años'
    WHEN e.edad_anios <= 22 THEN '20-22 años'
    WHEN e.edad_anios <= 25 THEN '23-25 años'
    ELSE '26+ años'
  END::varchar(20) AS grupo_etario,
  e.sexo_codificado,
  e.facultad,
  e.carrera,
  e.ciclo_academico
FROM stg_oltp.estudiantes e;

-- 3. Vista de preparación para DimPrograma (composición de prácticas con JOIN y CASE)
CREATE OR REPLACE VIEW stg_oltp.v_datos_dim_programa AS
SELECT
  p.id_programa,
  p.codigo_programa,
  p.nombre_programa,
  p.periodo_academico,
  p.fecha_inicio,
  p.fecha_cierre,
  p.estado_programa,
  CASE
    WHEN COUNT(pp.id_practica) > 1 THEN 'MIXTO'
    ELSE COALESCE(MAX(cp.codigo_practica), 'SIN_PRACTICA')
  END::varchar(30) AS codigo_intervencion,
  CASE
    WHEN COUNT(pp.id_practica) > 1 THEN 'Mixto (múltiples técnicas)'
    ELSE COALESCE(MAX(cp.nombre_practica), 'Sin práctica asignada')
  END::varchar(150) AS nombre_intervencion
FROM stg_oltp.programas p
LEFT JOIN stg_oltp.programa_practicas pp ON pp.id_programa = p.id_programa
LEFT JOIN stg_oltp.cat_practicas cp ON cp.id_practica = pp.id_practica
GROUP BY
  p.id_programa, p.codigo_programa, p.nombre_programa,
  p.periodo_academico, p.fecha_inicio, p.fecha_cierre, p.estado_programa;

-- 4. Vista de preparación para DimInstrumento (versiones publicadas + meta operativa)
CREATE OR REPLACE VIEW stg_oltp.v_datos_dim_instrumento AS
SELECT
  i.id_instrumento,
  i.codigo_instrumento,
  COALESCE(iv.numero_version, i.version_instrumento)::varchar(30) AS version_instrumento,
  i.nombre_instrumento,
  i.puntaje_minimo,
  i.puntaje_maximo,
  CASE
    WHEN i.codigo_instrumento = 'PSS-10' THEN 4.00
    WHEN i.codigo_instrumento = 'PCL-5'  THEN 10.00
    ELSE 0.00
  END::numeric(6,2) AS meta_reduccion_operativa,
  i.requiere_evento_indice,
  iv.id_version_instrumento
FROM stg_oltp.cat_instrumentos i
INNER JOIN stg_oltp.instrumento_versiones iv
  ON iv.id_instrumento = i.id_instrumento
WHERE iv.estado_contenido = 'PUBLICADO';

-- 5. Vista de preparación para DimEventoIndice
CREATE OR REPLACE VIEW stg_oltp.v_datos_dim_evento_indice AS
SELECT
  ev.id_evento_indice,
  ev.codigo_evento_local,
  c.codigo_categoria,
  c.nombre_categoria,
  ev.anio_ocurrencia_aprox
FROM stg_oltp.eventos_indice ev
INNER JOIN stg_oltp.cat_categorias_evento_indice c
  ON c.id_categoria_evento = ev.id_categoria_evento;
