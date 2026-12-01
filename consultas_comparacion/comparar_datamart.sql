-- SOLO LECTURA. Abrir en la base indicada. No ejecuta ETL ni modifica datos.
-- Corte de ejemplo: 2026-11-23 (clave 20261123). Cambiar TODAS las apariciones si se usa otro corte.
-- Comparar con el otro archivo, con igual corte y sin cambios en OLTP posteriores al ETL.
-- No compara reconstrucciones historicas: se usan los registros actualmente vigentes.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;

-- Consultar cortes cargados: usar uno de estos tambien en el archivo OLTP.
SELECT t.fecha AS corte, COUNT(*) AS inscripciones
FROM dm.HechoContinuidad h
JOIN dm.DimTiempo t ON t.sk_tiempo=h.sk_tiempo_corte
GROUP BY t.fecha ORDER BY t.fecha DESC;

-- 1. HechoContinuidad.
SELECT
    COALESCE(SUM(EsEvaluable),0) AS evaluables,
    COALESCE(SUM(Continua),0) AS continuan,
    COALESCE(SUM(SesionesExigibles),0) AS sesiones_exigibles,
    COALESCE(SUM(Asistencias),0) AS asistencias,
    COALESCE(SUM(Inasistencias),0) AS inasistencias,
    COALESCE(SUM(MinutosAsistidos),0) AS minutos_asistidos
FROM dm.HechoContinuidad
WHERE sk_tiempo_corte=20261123;

-- 2. HechoCumplimientoEvaluaciones.
SELECT
    COALESCE(SUM(Oportunidad),0) AS oportunidades,
    COALESCE(SUM(EsElegible),0) AS elegibles,
    COALESCE(SUM(EsCompletadaElegible),0) AS completadas_elegibles,
    COALESCE(SUM(EsEnVentana),0) AS en_ventana,
    COALESCE(SUM(EsTardia),0) AS tardias,
    COALESCE(SUM(EsPendiente),0) AS pendientes,
    COALESCE(SUM(EsVencida),0) AS vencidas
FROM dm.HechoCumplimientoEvaluaciones
WHERE sk_tiempo_corte=20261123;

-- 3. HechoResultadosEvaluacion, por instrumento.
SELECT
    i.codigo_instrumento,
    SUM(h.ParesValidos) AS pares_validos,
    SUM(h.SumaInicial) AS suma_inicial,
    SUM(h.SumaFinal) AS suma_final,
    SUM(h.PuntosReduccion) AS puntos_reduccion,
    SUM(h.EsReduccion) AS disminuyeron,
    SUM(h.EsSinCambio) AS sin_cambio,
    SUM(h.EsIncremento) AS aumentaron
FROM dm.HechoResultadosEvaluacion h
JOIN dm.DimInstrumento i ON i.sk_instrumento=h.sk_instrumento
WHERE h.sk_tiempo_corte=20261123
GROUP BY i.codigo_instrumento
ORDER BY i.codigo_instrumento;
COMMIT;
