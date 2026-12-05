# Verificación local del commit 9105e6b

Corte: 2026-12-04. Origen: `mmet_bi_oltp_demo_10s_20261203`. Destino: `mmet_bi_dm_demo_10s_20261203`.

## Medidas conciliadas

154 comparaciones entre cálculos independientes del OLTP y sumas del Data Mart: 14 valores por alcance, para TODOS y los diez semestres 2022-I a 2026-II. Cero diferencias. `resultado.json` contiene cada valor de ambos lados.

| Medida | OLTP = Data Mart |
|---|---:|
| SumaInicial PSS-10 | 211015 |
| SumaFinal PSS-10 | 163965 |
| ParesValidos PSS-10 | 11068 |
| SumaInicial PCL-5 | 228035 |
| SumaFinal PCL-5 | 182926 |
| ParesValidos PCL-5 | 5451 |
| Continua | 10514 |
| EsEvaluable | 14642 |
| EsCompletadaElegible | 39787 |
| EsElegible | 45320 |
| CumpleMetaOperativa PSS-10 | 30 |
| EsPracticaEvaluable PSS-10 | 50 |
| CumpleMetaOperativa PCL-5 | 10 |
| EsPracticaEvaluable PCL-5 | 50 |

Versión de ambos instrumentos: MMET-ES-2026-11-30. Las últimas cuatro filas suman grupos semestrales; no son estudiantes ni una mezcla global de períodos.

## Pruebas aprobadas

- Backend y TypeScript del frontend compilan.
- Suite habitual backend: 61 aprobadas, 6 opcionales omitidas.
- Frontend: 33 aprobadas.
- Operación transaccional: 18 aprobadas, incluyendo programas, sesiones, concurrencia, inscripción, cuestionarios y evento/PCL-5 automático.
- Constructor BI: integración de las cuatro fuentes aprobada.
- Verificaciones SQL de integridad de OLTP y DM aprobadas.
- Ningún resultado difiere de la suma de sus ítems corregidos; ningún ítem tiene puntuación almacenada incompatible con su inversión.
- Sin estudiantes actuales duplicados en el DM; sin MIXTO en el catálogo de técnicas.
- Instalación de prueba completada y 12 cortes publicados después de configurar FDW.

## Problemas reproducidos

1. La instalación/prueba canónica sin FDW falla en `scripts/demo-cuts.cjs` con `relation "stg_oltp.programas" does not exist`. `dm.ejecutar_etl` referencia esa tabla en la condición del modo rápido aunque reciba snapshot. El servidor puede planificar esa subconsulta aun sin ejecutar el modo FDW. Se continuaron las pruebas configurando FDW únicamente en el entorno de prueba. Hace falta revisar la dependencia para soportar realmente snapshot sin FDW.
2. La prueba temporal falla con `relation "tmp_src_continuidad" already exists` en la segunda carga dentro de la misma transacción. La limpieza del test aún no incluye los nuevos temporales. Hay que decidir si la interfaz admite múltiples llamadas por transacción y alinear la limpieza/función con esa decisión. Las ejecuciones normales del backend usan transacciones separadas.
3. La prueba canónica espera dos filas para un estudiante después de modificar atributos (`db-canonical.test.cjs`, aserción alrededor de la línea 75), pero recibe una. Corresponde al cambio SCD2 a SCD1; las expectativas y la documentación histórica requieren actualización. No se debe presentar como historial SCD2 preservado por el nuevo ETL.

Estos fallos impiden certificar que todo el sistema esté libre de errores aunque las medidas del corte comprobado coincidan. No se alteraron las reglas del código de negocio durante esta verificación.

La prueba exhaustiva `analytics-reports.local-read.test.cjs` se interrumpió después de varios minutos; no se contabiliza como aprobada. El test obtiene `totalPaginas` con tamaño 50 y recorre con tamaño 100, provocando peticiones vacías adicionales; además vuelve a calcular resúmenes por página. Las pruebas habituales de contrato/paginación y las del frontend sí pasaron. Esto no demuestra pérdida de filas en el reporte; requiere ajustar el recorrido del test y medir el costo de cada página.
