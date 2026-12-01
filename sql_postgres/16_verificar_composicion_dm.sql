-- Ejecutar en mmet_bi_dm. Solo lectura; falla ante pares inconsistentes.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM dm.HechoResultadosEvaluacion WHERE ParesValidos<>1 OR PuntosReduccion<>SumaInicial-SumaFinal) THEN RAISE EXCEPTION 'Inconsistencia en medidas de pares'; END IF;
END $$;
SELECT t.fecha,COUNT(*) AS pares,sum(h.PuntosReduccion)::numeric/NULLIF(count(*),0) AS reduccion FROM dm.HechoResultadosEvaluacion h JOIN dm.DimTiempo t ON t.sk_tiempo=h.sk_tiempo_corte GROUP BY t.fecha ORDER BY t.fecha;
SELECT estado,COUNT(*) AS ejecuciones FROM dm.etl_log_ejecuciones GROUP BY estado;
SELECT * FROM dm.vw_HechoEfectividadIntervencion ORDER BY sk_tiempo_corte,codigo_intervencion,sk_instrumento;

DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM dm.DimPractica WHERE codigo_practica='MIXTO') THEN RAISE EXCEPTION 'MIXTO no debe estar en DimPractica'; END IF;
 IF EXISTS(SELECT 1 FROM dm.DimPrograma p LEFT JOIN dm.PuenteProgramaPractica pp USING(sk_programa) LEFT JOIN dm.DimPractica t USING(sk_practica) GROUP BY p.sk_programa HAVING count(t.sk_practica)=0 OR min(p.codigo_intervencion)<>CASE WHEN count(t.sk_practica)=1 THEN min(t.codigo_practica) ELSE 'MIXTO' END) THEN RAISE EXCEPTION 'Composición DM incoherente'; END IF;
END $$;
