-- Ejecutar en OLTP. Cambiar únicamente corte y semestre (NULL = todos).
-- Solo lectura; no requiere tablas temporales ni ejecutar el ETL.
WITH parametros AS (
  SELECT DATE '2026-12-04' AS corte, NULL::text AS semestre
),
resultados AS (
  SELECT r.*, count(*) OVER (PARTITION BY id_oportunidad) AS cantidad
  FROM dbo.resultados_evaluacion r CROSS JOIN parametros p
  WHERE fecha_realizacion <= p.corte
    AND ((vigente_desde IS NOT NULL
      AND (vigente_desde AT TIME ZONE 'America/Lima')::date <= p.corte
      AND (vigente_hasta IS NULL OR (vigente_hasta AT TIME ZONE 'America/Lima')::date > p.corte)
      AND estado_validez IN ('VALIDO','REEMPLAZADO','ANULADO'))
      OR (vigente_desde IS NULL AND es_vigente=1 AND estado_validez='VALIDO'))
),
pares AS (
  SELECT oi.id_asignacion, oi.id_estudiante, oi.id_programa,
    oi.id_instrumento, oi.id_version_instrumento, oi.id_evento_indice,
    oi.codigo_instrumento, pr.periodo_academico,
    ri.id_resultado AS id_inicial, rf.id_resultado AS id_final,
    ri.puntaje_total AS inicial, rf.puntaje_total AS final,
    rf.fecha_realizacion AS fecha_final
  FROM dbo.oportunidades_evaluacion oi
  JOIN dbo.oportunidades_evaluacion ofi
    ON ofi.id_asignacion=oi.id_asignacion AND ofi.id_estudiante=oi.id_estudiante
   AND ofi.id_programa=oi.id_programa AND ofi.id_instrumento=oi.id_instrumento
   AND ofi.id_version_instrumento IS NOT DISTINCT FROM oi.id_version_instrumento
   AND ofi.momento='FINAL' AND ofi.aplicable=1
   AND ((oi.codigo_instrumento='PSS-10' AND oi.id_evento_indice IS NULL AND ofi.id_evento_indice IS NULL)
     OR (oi.codigo_instrumento='PCL-5' AND oi.id_evento_indice IS NOT NULL AND oi.id_evento_indice=ofi.id_evento_indice))
  JOIN resultados ri ON ri.id_oportunidad=oi.id_oportunidad AND ri.cantidad=1 AND ri.en_ventana=1
  JOIN resultados rf ON rf.id_oportunidad=ofi.id_oportunidad AND rf.cantidad=1 AND rf.en_ventana=1
  JOIN dbo.programas pr ON pr.id_programa=oi.id_programa
  CROSS JOIN parametros p
  WHERE oi.momento='INICIAL' AND oi.aplicable=1 AND rf.fecha_realizacion>=ri.fecha_realizacion
    AND (p.semestre IS NULL OR pr.periodo_academico=p.semestre)
),
historial AS NOT MATERIALIZED (
  SELECT h.* FROM dbo.historial_estados_asignacion h CROSS JOIN parametros p
  WHERE estado_registro='VIGENTE' OR (estado_registro='ANULADO'
    AND (anulado_en AT TIME ZONE 'America/Lima')::date>p.corte)
),
estados_diarios AS MATERIALIZED (
  SELECT DISTINCT ON(id_asignacion,fecha_efectiva) id_asignacion,fecha_efectiva,estado_nuevo
  FROM historial
  ORDER BY id_asignacion,fecha_efectiva,
    CASE WHEN estado_nuevo='INSCRITO' THEN 0 ELSE 1 END DESC,id_historial_asignacion DESC
),
intervalos AS MATERIALIZED (
  SELECT *,lead(fecha_efectiva) OVER(PARTITION BY id_asignacion ORDER BY fecha_efectiva) AS hasta
  FROM estados_diarios
),
sesiones AS MATERIALIZED (
  SELECT s.*, COALESCE(
    (SELECT h.estado_nuevo FROM dbo.historial_estados_sesion h CROSS JOIN parametros p
      WHERE h.id_sesion=s.id_sesion AND (h.fecha_cambio AT TIME ZONE 'America/Lima')::date<=p.corte
      ORDER BY h.fecha_cambio DESC,h.id_historial_sesion DESC LIMIT 1),
    (SELECT h.estado_anterior FROM dbo.historial_estados_sesion h CROSS JOIN parametros p
      WHERE h.id_sesion=s.id_sesion AND (h.fecha_cambio AT TIME ZONE 'America/Lima')::date>p.corte
        AND h.estado_anterior IS NOT NULL
      ORDER BY h.fecha_cambio,h.id_historial_sesion LIMIT 1),s.estado_sesion) AS estado_corte
  FROM dbo.sesiones s
  WHERE NOT EXISTS (SELECT 1 FROM dbo.historial_estados_sesion h CROSS JOIN parametros p
    WHERE h.id_sesion=s.id_sesion AND h.estado_anterior IS NULL
      AND (h.fecha_cambio AT TIME ZONE 'America/Lima')::date>p.corte)
),
asistencias_claves AS (
  SELECT id_asignacion,id_sesion FROM dbo.asistencias
  UNION SELECT id_asignacion,id_sesion FROM dbo.historial_asistencias
),
pre_asistencias AS MATERIALIZED (
  SELECT DISTINCT ON(id_asignacion,id_sesion) h.*
  FROM dbo.historial_asistencias h CROSS JOIN parametros p
  WHERE (h.fecha_cambio AT TIME ZONE 'America/Lima')::date<=p.corte
  ORDER BY id_asignacion,id_sesion,fecha_cambio DESC,id_historial_asistencia DESC
),
post_asistencias AS MATERIALIZED (
  SELECT DISTINCT ON(id_asignacion,id_sesion) h.*
  FROM dbo.historial_asistencias h CROSS JOIN parametros p
  WHERE (h.fecha_cambio AT TIME ZONE 'America/Lima')::date>p.corte
  ORDER BY id_asignacion,id_sesion,fecha_cambio,id_historial_asistencia
),
asistencias AS MATERIALIZED (
  SELECT k.*, CASE WHEN pre.tipo_operacion IS NOT NULL THEN
      CASE WHEN pre.tipo_operacion='DELETE' THEN NULL ELSE pre.estado_nuevo END
    WHEN post.tipo_operacion IN ('UPDATE','DELETE') THEN post.estado_anterior
    WHEN post.tipo_operacion='INSERT' THEN NULL ELSE a.estado_asistencia END AS estado
  FROM asistencias_claves k CROSS JOIN parametros p
  LEFT JOIN dbo.asistencias a USING(id_asignacion,id_sesion)
  LEFT JOIN pre_asistencias pre USING(id_asignacion,id_sesion)
  LEFT JOIN post_asistencias post USING(id_asignacion,id_sesion)
),
detalle AS (
  SELECT a.id_asignacion,s.id_sesion,asi.estado,
    row_number() OVER(PARTITION BY a.id_asignacion ORDER BY s.fecha_sesion DESC,s.numero_sesion DESC) AS reciente
  FROM dbo.asignaciones a JOIN sesiones s USING(id_programa)
  CROSS JOIN parametros p LEFT JOIN asistencias asi USING(id_asignacion,id_sesion)
  LEFT JOIN intervalos h ON h.id_asignacion=a.id_asignacion
    AND s.fecha_sesion>=h.fecha_efectiva AND (h.hasta IS NULL OR s.fecha_sesion<h.hasta)
  WHERE s.estado_corte='REALIZADA' AND s.fecha_sesion BETWEEN a.fecha_inscripcion AND p.corte
    AND COALESCE(h.estado_nuevo,CASE WHEN s.fecha_sesion>=a.fecha_retiro THEN 'RETIRADO' ELSE 'ACTIVO' END)<>'RETIRADO'
),
continuidad AS (
  SELECT a.id_asignacion,
    (count(d.id_sesion)>=3)::int AS evaluable,
    (count(d.id_sesion)>=3 AND
      COALESCE(h.estado_nuevo,CASE WHEN a.fecha_retiro<=p.corte THEN 'RETIRADO' ELSE 'ACTIVO' END)<>'RETIRADO'
      AND count(*) FILTER(WHERE d.reciente<=3 AND d.estado='ASISTIO')>0)::int AS continua
  FROM dbo.asignaciones a JOIN dbo.programas pr USING(id_programa) CROSS JOIN parametros p
  LEFT JOIN detalle d USING(id_asignacion)
  LEFT JOIN intervalos h ON h.id_asignacion=a.id_asignacion
    AND p.corte>=h.fecha_efectiva AND (h.hasta IS NULL OR p.corte<h.hasta)
  WHERE a.fecha_inscripcion<=p.corte AND (p.semestre IS NULL OR pr.periodo_academico=p.semestre)
  GROUP BY a.id_asignacion,h.estado_nuevo,a.fecha_retiro,p.corte
),
cumplimiento AS (
  SELECT count(*) FILTER(WHERE op.fecha_prevista<=p.corte) AS elegibles,
    count(*) FILTER(WHERE op.fecha_prevista<=p.corte AND r.id_resultado IS NOT NULL) AS completadas
  FROM dbo.oportunidades_evaluacion op JOIN dbo.programas pr USING(id_programa)
  CROSS JOIN parametros p LEFT JOIN resultados r ON r.id_oportunidad=op.id_oportunidad AND r.cantidad=1
  WHERE op.aplicable=1 AND op.fecha_ventana_inicio<=p.corte
    AND (p.semestre IS NULL OR pr.periodo_academico=p.semestre)
),
composicion AS (
  SELECT pp.id_programa,CASE WHEN count(*)=1 THEN min(c.codigo_practica) ELSE 'MIXTO' END AS intervencion
  FROM dbo.programa_practicas pp JOIN dbo.cat_practicas c USING(id_practica) GROUP BY pp.id_programa
),
efectividad AS (
  SELECT periodo_academico,c.intervencion,codigo_instrumento,id_version_instrumento,count(*) AS n,
    sum(inicial-final)::numeric/count(*) AS reduccion
  FROM pares JOIN composicion c USING(id_programa)
  GROUP BY periodo_academico,c.intervencion,codigo_instrumento,id_version_instrumento
)
SELECT codigo_instrumento||' / '||v.numero_version AS grupo,
       'SumaInicial' AS medida,sum(inicial)::numeric AS valor
FROM pares JOIN dbo.instrumento_versiones v USING(id_version_instrumento) GROUP BY 1
UNION ALL SELECT codigo_instrumento||' / '||v.numero_version,'SumaFinal',sum(final)
FROM pares JOIN dbo.instrumento_versiones v USING(id_version_instrumento) GROUP BY 1
UNION ALL SELECT codigo_instrumento||' / '||v.numero_version,'ParesValidos',count(*)
FROM pares JOIN dbo.instrumento_versiones v USING(id_version_instrumento) GROUP BY 1
UNION ALL SELECT 'Global','Continua',sum(continua) FROM continuidad
UNION ALL SELECT 'Global','EsEvaluable',sum(evaluable) FROM continuidad
UNION ALL SELECT 'Global','EsCompletadaElegible',completadas FROM cumplimiento
UNION ALL SELECT 'Global','EsElegible',elegibles FROM cumplimiento
UNION ALL SELECT codigo_instrumento||' / '||v.numero_version,'CumpleMetaOperativa',
  count(*) FILTER(WHERE n>=5 AND reduccion>=CASE WHEN codigo_instrumento='PSS-10' THEN 4 ELSE 10 END)
FROM efectividad JOIN dbo.instrumento_versiones v USING(id_version_instrumento) GROUP BY 1
UNION ALL SELECT codigo_instrumento||' / '||v.numero_version,'EsPracticaEvaluable',count(*) FILTER(WHERE n>=5)
FROM efectividad JOIN dbo.instrumento_versiones v USING(id_version_instrumento) GROUP BY 1
ORDER BY 1,2;
