# Data Mart canónico

El backend transporta el snapshot; PostgreSQL transforma y carga. No se requiere postgres_fdw.

El transporte JSON admite el formato original de objetos y `filas-v1`, que envía valores por posición siguiendo `ETL_SOURCE_COLUMNS`. Ambos cargan las mismas tablas temporales y ejecutan las mismas reglas completas. El backend utiliza `filas-v1` para reducir la transferencia; no omite registros ni semestres. Las pruebas verifican el orden de columnas y la igualdad de las 16 fuentes tipadas. Actualizar `01_vistas_extraccion.sql` antes de desplegar el backend nuevo. OCI utiliza `ETL_TRANSPORT=snapshot` cuando la extensión FDW no está permitida.

Medición local del 04/12/2026: el paquete de referencia pasó de 90,9 MB a 33,7 MB. En OCI, la carga comparada (sin extracción OLTP) pasó de 47,6 s a 19,0 s, conservando los hechos y resúmenes de todos los cortes. La ejecución real desde el backend tardó 35,7 s en total: extracción 17,9 s, preparación 0,9 s y transferencia/carga 16,8 s. Son mediciones de esta instalación, no tiempos garantizados; la duración total del botón incluye la extracción y la red. Los logs de `EtlService` permiten distinguir esas etapas sin imprimir los datos del snapshot.

Instalar tablas y vistas de `01_schema`, luego los scripts 01, 02 y 03 de `02_etl`, y los permisos de `04_security`. El ejecutor `backend/scripts/db-install.cjs` realiza ese orden. Después ejecutar el ETL desde el backend o `npm run db:etl -- AAAA-MM-DD`.

`DimPractica` solo contiene técnicas reales. `DimPrograma` contiene la intervención derivada y el puente conserva su composición. Las dimensiones pertinentes usan vigencias SCD2. Los pares son compatibles por versión/evento y se forman únicamente con resultados válidos en ventana; las tardías sí pueden completar oportunidades del KPI-04.

La continuidad cuenta exigibles desde inscripción, excluye intervalos retirados y conserva retirados evaluables en el denominador. El ETL reconstruye estados y resultados por historia y reemplaza únicamente el corte solicitado.

La extracción tipada, las dimensiones y los hechos forman una única transacción. No ejecutar cargas auxiliares sueltas ni los SQL históricos. La validación `03_verify` requiere solo lectura y falla ante inconsistencias.

Guía y reglas temporales: [db/README.md](../README.md).
