-- Ejecutar en Data Mart. Mismos parámetros que 01_medidas_oltp.sql.
WITH parametros AS (
  SELECT DATE '2026-12-04' AS corte, NULL::text AS semestre
), pares AS (
  SELECT h.*,i.codigo_instrumento,i.version_instrumento
  FROM dm.hechoresultadosevaluacion h
  JOIN dm.diminstrumento i USING(sk_instrumento)
  JOIN dm.dimprograma pr USING(sk_programa) CROSS JOIN parametros p
  WHERE h.sk_tiempo_corte=to_char(p.corte,'YYYYMMDD')::int
    AND (p.semestre IS NULL OR pr.periodo_academico=p.semestre)
), continuidad AS (
  SELECT h.* FROM dm.hechocontinuidad h JOIN dm.dimprograma pr USING(sk_programa)
  CROSS JOIN parametros p
  WHERE h.sk_tiempo_corte=to_char(p.corte,'YYYYMMDD')::int
    AND (p.semestre IS NULL OR pr.periodo_academico=p.semestre)
), cumplimiento AS (
  SELECT h.* FROM dm.hechocumplimientoevaluaciones h JOIN dm.dimprograma pr USING(sk_programa)
  CROSS JOIN parametros p
  WHERE h.sk_tiempo_corte=to_char(p.corte,'YYYYMMDD')::int
    AND (p.semestre IS NULL OR pr.periodo_academico=p.semestre)
), efectividad AS (
  SELECT v.* FROM dm.vw_hechoefectividadintervencion v CROSS JOIN parametros p
  WHERE v.fecha_corte=p.corte AND v.facultad='TODAS'
    AND (p.semestre IS NULL OR v.periodo_academico=p.semestre)
)
SELECT codigo_instrumento||' / '||version_instrumento AS grupo,'SumaInicial' AS medida,sum(sumainicial)::numeric AS valor FROM pares GROUP BY 1
UNION ALL SELECT codigo_instrumento||' / '||version_instrumento,'SumaFinal',sum(sumafinal) FROM pares GROUP BY 1
UNION ALL SELECT codigo_instrumento||' / '||version_instrumento,'ParesValidos',sum(paresvalidos) FROM pares GROUP BY 1
UNION ALL SELECT 'Global','Continua',sum(continua) FROM continuidad
UNION ALL SELECT 'Global','EsEvaluable',sum(esevaluable) FROM continuidad
UNION ALL SELECT 'Global','EsCompletadaElegible',sum(escompletadaelegible) FROM cumplimiento
UNION ALL SELECT 'Global','EsElegible',sum(eselegible) FROM cumplimiento
UNION ALL SELECT codigo_instrumento||' / '||version_instrumento,'CumpleMetaOperativa',sum(cumplemetaoperativa) FROM efectividad GROUP BY 1
UNION ALL SELECT codigo_instrumento||' / '||version_instrumento,'EsPracticaEvaluable',sum(espracticaevaluable) FROM efectividad GROUP BY 1
ORDER BY 1,2;
