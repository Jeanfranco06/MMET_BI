# Data Mart canónico

El backend transporta el snapshot; PostgreSQL transforma y carga. No se requiere postgres_fdw.

Instalar tablas y vistas de `01_schema`, luego los scripts 01, 02 y 03 de `02_etl`, y los permisos de `04_security`. El ejecutor `backend/scripts/db-install.cjs` realiza ese orden. Después ejecutar el ETL desde el backend o `npm run db:etl -- AAAA-MM-DD`.

`DimPractica` solo contiene técnicas reales. `DimPrograma` contiene la intervención derivada y el puente conserva su composición. Las dimensiones pertinentes usan vigencias SCD2. Los pares son compatibles por versión/evento y se forman únicamente con resultados válidos en ventana; las tardías sí pueden completar oportunidades del KPI-04.

La continuidad cuenta exigibles desde inscripción, excluye intervalos retirados y conserva retirados evaluables en el denominador. El ETL reconstruye estados y resultados por historia y reemplaza únicamente el corte solicitado.

La extracción tipada, las dimensiones y los hechos forman una única transacción. No ejecutar cargas auxiliares sueltas ni los SQL históricos. La validación `03_verify` requiere solo lectura y falla ante inconsistencias.

Guía y reglas temporales: [db/README.md](../README.md).
