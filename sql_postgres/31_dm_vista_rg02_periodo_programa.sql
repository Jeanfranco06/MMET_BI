-- A21: RG-02 debe usar p.periodo_academico (DimPrograma), no t.semestre_academico (DimTiempo del corte).
DROP VIEW IF EXISTS dm.vw_HechoEfectividadIntervencion;

CREATE VIEW dm.vw_HechoEfectividadIntervencion
AS
SELECT
    t.sk_tiempo                                                    AS sk_tiempo_corte,
    t.fecha                                                        AS fecha_corte,
    p.periodo_academico                                            AS periodo_academico,
    CASE
        WHEN GROUPING(e.facultad_o_area) = 1 THEN 'TODAS'
        ELSE e.facultad_o_area
    END                                                            AS facultad_o_area,
    p.codigo_intervencion,
    p.nombre_intervencion,
    i.sk_instrumento,
    i.codigo_instrumento,
    i.version_instrumento,
    i.meta_reduccion_operativa,
    SUM(CAST(h.ParesValidos AS INT))                               AS ParesValidos,
    SUM(CAST(h.SumaInicial AS INT))                                AS SumaInicial,
    SUM(CAST(h.SumaFinal AS INT))                                  AS SumaFinal,
    SUM(CAST(h.PuntosReduccion AS INT))                            AS SumaReduccion,
    CASE
        WHEN SUM(CAST(h.ParesValidos AS INT)) >= 5
        THEN CAST(SUM(CAST(h.SumaInicial AS DECIMAL(12,4))) / SUM(CAST(h.ParesValidos AS DECIMAL(12,4))) AS DECIMAL(8,2))
        ELSE NULL
    END                                                            AS PromedioInicial,
    CASE
        WHEN SUM(CAST(h.ParesValidos AS INT)) >= 5
        THEN CAST(SUM(CAST(h.SumaFinal AS DECIMAL(12,4))) / SUM(CAST(h.ParesValidos AS DECIMAL(12,4))) AS DECIMAL(8,2))
        ELSE NULL
    END                                                            AS PromedioFinal,
    CASE
        WHEN SUM(CAST(h.ParesValidos AS INT)) >= 5
        THEN CAST(SUM(CAST(h.PuntosReduccion AS DECIMAL(12,4))) / SUM(CAST(h.ParesValidos AS DECIMAL(12,4))) AS DECIMAL(8,2))
        ELSE NULL
    END                                                            AS ReduccionPromedio,
    CASE
        WHEN SUM(CAST(h.ParesValidos AS INT)) >= 5 THEN 1 ELSE 0
    END                                                            AS EsPracticaEvaluable,
    CASE
        WHEN SUM(CAST(h.ParesValidos AS INT)) >= 5
         AND (SUM(CAST(h.PuntosReduccion AS DECIMAL(12,4))) / SUM(CAST(h.ParesValidos AS DECIMAL(12,4)))) >= i.meta_reduccion_operativa
        THEN 1 ELSE 0
    END                                                            AS CumpleMetaOperativa,
    CASE
        WHEN SUM(CAST(h.ParesValidos AS INT)) < 5 THEN 'SUPRIMIDO'
        WHEN (SUM(CAST(h.PuntosReduccion AS DECIMAL(12,4))) / SUM(CAST(h.ParesValidos AS DECIMAL(12,4)))) >= i.meta_reduccion_operativa THEN 'BUENO'
        WHEN (SUM(CAST(h.PuntosReduccion AS DECIMAL(12,4))) / SUM(CAST(h.ParesValidos AS DECIMAL(12,4)))) >= 0.0 THEN 'REGULAR'
        ELSE 'MALO'
    END                                                            AS EstadoSemaforo
  FROM dm.HechoResultadosEvaluacion h
  JOIN dm.DimTiempo      t ON t.sk_tiempo      = h.sk_tiempo_corte
  JOIN dm.DimEstudiante  e ON e.sk_estudiante  = h.sk_estudiante
  JOIN dm.DimPrograma    p ON p.sk_programa    = h.sk_programa
  JOIN dm.DimInstrumento i ON i.sk_instrumento = h.sk_instrumento
 GROUP BY GROUPING SETS (
    (t.sk_tiempo, t.fecha, p.periodo_academico, p.codigo_intervencion, p.nombre_intervencion, i.sk_instrumento, i.codigo_instrumento, i.version_instrumento, i.meta_reduccion_operativa),
    (t.sk_tiempo, t.fecha, p.periodo_academico, e.facultad_o_area, p.codigo_intervencion, p.nombre_intervencion, i.sk_instrumento, i.codigo_instrumento, i.version_instrumento, i.meta_reduccion_operativa)
 );

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mmet_dm_app') THEN
        GRANT SELECT ON dm.vw_HechoEfectividadIntervencion TO mmet_dm_app;
    END IF;
END $$;
