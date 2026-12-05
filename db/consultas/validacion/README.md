# Conciliación OLTP y Data Mart

1. Abrir `01_medidas_oltp.sql` conectado a `mmet_bi_oltp_demo_10s_20261203`.
2. Abrir `02_medidas_dm.sql` conectado a `mmet_bi_dm_demo_10s_20261203`.
3. Usar el mismo corte y semestre en el primer CTE de ambos archivos. `NULL` incluye todos los semestres.
4. Comparar las columnas `grupo`, `medida` y `valor`.

El script `node backend/scripts/compare-measures.cjs 2026-12-04` compara automáticamente el total y cada semestre y guarda `resultado.json`. Ejecutarlo desde la raíz del repositorio. Requiere PostgreSQL local activo y la configuración de `backend/.env`.

El OLTP calcula las medidas desde oportunidades, resultados, asistencias e historiales; no consulta hechos ni funciones ETL del Data Mart. El DM suma las medidas cargadas de un único corte. Los estados temporales se interpretan en America/Lima.

PSS-10 y PCL-5 se muestran separados por versión. `CumpleMetaOperativa` y `EsPracticaEvaluable` cuentan grupos de intervención por semestre, instrumento y versión: no cuentan estudiantes. La consulta DM toma únicamente `facultad='TODAS'` para evitar duplicar las filas agregadas por facultad. Una suma de semestres representa varios grupos semestrales; no es necesariamente la cifra de KPI-05 que agrupa todos los períodos juntos en el frontend.

Los catálogos y el calendario no son medidas. Las fotografías de distintos cortes tampoco se suman entre sí.

Las consultas son de lectura. La consulta OLTP puede tardar más que la del DM porque reconstruye medidas que ya están calculadas en el DM. El comparador desactiva JIT y las uniones nested loop únicamente en su conexión OLTP para evitar un plan lento sobre estos datos; no cambia la configuración global del servidor.

## Límites de la verificación

La coincidencia se certifica para el corte y los filtros presentes en `resultado.json`. No significa que cualquier recarga, corrección o modo rápido esté libre de errores. La batería original presenta problemas independientes de esta conciliación: dependencia FDW al instalar por snapshot, limpieza de tablas temporales en la prueba temporal y expectativas SCD2 antiguas después del cambio a SCD1.
