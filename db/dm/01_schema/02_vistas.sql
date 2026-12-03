-- ============================================================================
-- ARCHIVO: db/dm/01_schema/02_vistas.sql
-- PROPÓSITO: Vista analítica consolidada del Data Mart (RG-01/RG-02 efectividad
--            por programa/intervención y facultad con supresión n < 5).
-- BASE DE DATOS: mmet_bi_dm
-- DEPENDENCIAS: db/dm/01_schema/01_tablas.sql
-- ============================================================================

CREATE OR REPLACE VIEW dm.vw_hechoefectividadintervencion AS
SELECT
  t.sk_tiempo AS sk_tiempo_corte,
  t.fecha AS fecha_corte,
  p.periodo_academico,
  CASE
    WHEN GROUPING(e.facultad) = 1 THEN 'TODAS'::character varying
    ELSE e.facultad
  END AS facultad,
  p.codigo_intervencion,
  p.nombre_intervencion,
  i.sk_instrumento,
  i.codigo_instrumento,
  i.version_instrumento,
  i.meta_reduccion_operativa,
  SUM(h.paresvalidos::integer) AS paresvalidos,
  SUM(h.sumainicial::integer) AS sumainicial,
  SUM(h.sumafinal::integer) AS sumafinal,
  SUM(h.puntosreduccion::integer) AS sumareduccion,
  CASE
    WHEN SUM(h.paresvalidos::integer) >= 5 THEN (SUM(h.sumainicial::numeric(12,4)) / SUM(h.paresvalidos::numeric(12,4)))::numeric(8,2)
    ELSE NULL::numeric
  END AS promedioinicial,
  CASE
    WHEN SUM(h.paresvalidos::integer) >= 5 THEN (SUM(h.sumafinal::numeric(12,4)) / SUM(h.paresvalidos::numeric(12,4)))::numeric(8,2)
    ELSE NULL::numeric
  END AS promediofinal,
  CASE
    WHEN SUM(h.paresvalidos::integer) >= 5 THEN (SUM(h.puntosreduccion::numeric(12,4)) / SUM(h.paresvalidos::numeric(12,4)))::numeric(8,2)
    ELSE NULL::numeric
  END AS reduccionpromedio,
  CASE
    WHEN SUM(h.paresvalidos::integer) >= 5 THEN 1
    ELSE 0
  END AS espracticaevaluable,
  CASE
    WHEN SUM(h.paresvalidos::integer) >= 5
      AND (SUM(h.puntosreduccion::numeric(12,4)) / SUM(h.paresvalidos::numeric(12,4))) >= i.meta_reduccion_operativa THEN 1
    ELSE 0
  END AS cumplemetaoperativa,
  CASE
    WHEN SUM(h.paresvalidos::integer) < 5 THEN 'SUPRIMIDO'::text
    WHEN (SUM(h.puntosreduccion::numeric(12,4)) / SUM(h.paresvalidos::numeric(12,4))) >= i.meta_reduccion_operativa THEN 'BUENO'::text
    WHEN (SUM(h.puntosreduccion::numeric(12,4)) / SUM(h.paresvalidos::numeric(12,4))) >= 0.0 THEN 'REGULAR'::text
    ELSE 'MALO'::text
  END AS estadosemaforo
FROM dm.hechoresultadosevaluacion h
JOIN dm.dimtiempo t ON t.sk_tiempo = h.sk_tiempo_corte
JOIN dm.dimestudiante e ON e.sk_estudiante = h.sk_estudiante
JOIN dm.dimprograma p ON p.sk_programa = h.sk_programa
JOIN dm.diminstrumento i ON i.sk_instrumento = h.sk_instrumento
GROUP BY GROUPING SETS (
  (t.sk_tiempo, t.fecha, p.periodo_academico, p.codigo_intervencion, p.nombre_intervencion, i.sk_instrumento, i.codigo_instrumento, i.version_instrumento, i.meta_reduccion_operativa),
  (t.sk_tiempo, t.fecha, p.periodo_academico, e.facultad, p.codigo_intervencion, p.nombre_intervencion, i.sk_instrumento, i.codigo_instrumento, i.version_instrumento, i.meta_reduccion_operativa)
);
