-- Migración DM; el coordinador entrega metadatos OLTP mediante configuración de sesión.
BEGIN;
CREATE TEMP TABLE programas_nuevos ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(current_setting('mmet.programas')::jsonb)
 AS x(id_programa bigint,codigo_intervencion text,nombre_intervencion text,practicas jsonb);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM dm.DimPrograma p LEFT JOIN programas_nuevos n USING(id_programa) WHERE n.id_programa IS NULL) THEN RAISE EXCEPTION 'Programa del DM sin correspondencia OLTP'; END IF;
 IF EXISTS(SELECT 1 FROM (SELECT sk_programa,sk_practica FROM dm.HechoContinuidad UNION SELECT sk_programa,sk_practica FROM dm.HechoCumplimientoEvaluaciones UNION SELECT sk_programa,sk_practica FROM dm.HechoResultadosEvaluacion) h JOIN dm.DimPrograma p USING(sk_programa) JOIN dm.DimPractica t USING(sk_practica) JOIN programas_nuevos n USING(id_programa) WHERE t.codigo_practica<>n.codigo_intervencion) THEN RAISE EXCEPTION 'La composición reconstruida cambia una clasificación histórica'; END IF;
END $$;
ALTER TABLE dm.DimPrograma ADD codigo_intervencion varchar(20), ADD nombre_intervencion varchar(100);
UPDATE dm.DimPrograma p SET codigo_intervencion=n.codigo_intervencion,nombre_intervencion=n.nombre_intervencion FROM programas_nuevos n WHERE n.id_programa=p.id_programa;
ALTER TABLE dm.DimPrograma ALTER codigo_intervencion SET NOT NULL, ALTER nombre_intervencion SET NOT NULL;
ALTER TABLE dm.DimPrograma ADD CHECK(codigo_intervencion IN ('P-01','P-02','P-03','P-04','MIXTO'));
CREATE TABLE dm.PuenteProgramaPractica(sk_programa int NOT NULL REFERENCES dm.DimPrograma(sk_programa),sk_practica int NOT NULL REFERENCES dm.DimPractica(sk_practica),PRIMARY KEY(sk_programa,sk_practica));
INSERT INTO dm.PuenteProgramaPractica SELECT p.sk_programa,t.sk_practica FROM programas_nuevos n JOIN dm.DimPrograma p USING(id_programa) CROSS JOIN LATERAL jsonb_array_elements(n.practicas) item JOIN dm.DimPractica t ON t.id_practica=(item->>'id_practica')::smallint;
DROP VIEW dm.vw_HechoEfectividadPractica;
ALTER TABLE dm.HechoContinuidad DROP COLUMN sk_practica;
ALTER TABLE dm.HechoCumplimientoEvaluaciones DROP COLUMN sk_practica;
ALTER TABLE dm.HechoResultadosEvaluacion DROP COLUMN sk_practica;
DELETE FROM dm.DimPractica WHERE codigo_practica='MIXTO';
ALTER TABLE dm.DimPractica DROP COLUMN tipo_practica, DROP COLUMN es_mixto;
ALTER TABLE dm.DimPractica ADD CHECK(codigo_practica IN ('P-01','P-02','P-03','P-04'));
CREATE INDEX ix_hcont_corte_programa ON dm.HechoContinuidad(sk_tiempo_corte,sk_programa,sk_estado_continuidad);
CREATE INDEX ix_hres_corte_programa_instr ON dm.HechoResultadosEvaluacion(sk_tiempo_corte,sk_programa,sk_instrumento);
CREATE OR REPLACE VIEW dm.vw_HechoEfectividadIntervencion
AS
SELECT
    t.sk_tiempo                                                    AS sk_tiempo_corte,
    t.fecha                                                        AS fecha_corte,
    t.semestre_academico                                           AS periodo_academico,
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
    (t.sk_tiempo, t.fecha, t.semestre_academico, p.codigo_intervencion, p.nombre_intervencion, i.sk_instrumento, i.codigo_instrumento, i.version_instrumento, i.meta_reduccion_operativa),
    (t.sk_tiempo, t.fecha, t.semestre_academico, e.facultad_o_area, p.codigo_intervencion, p.nombre_intervencion, i.sk_instrumento, i.codigo_instrumento, i.version_instrumento, i.meta_reduccion_operativa)
 );


COMMIT;
