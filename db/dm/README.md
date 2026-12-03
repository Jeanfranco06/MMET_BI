# Scripts ETL del Data Mart (`mmet_bi_dm`) — PostgreSQL

Organización por flujo dimensional incremental (sin borrar ni recrear tablas y sin `DELETE`/`TRUNCATE` total de hechos):

- `01_schema/` — Creación inicial del esquema `dm` (se ejecuta una sola vez):
  - `01_tablas.sql` — Tablas de auditoría ETL, dimensiones (con índices SCD2), puente `puenteprogramapractica`, hechos, resumen de corte y catálogos estáticos.
  - `02_vistas.sql` — Vista `dm.vw_hechoefectividadintervencion`.
- `02_etl/` — Proceso ETL incremental con `MERGE`:
  - `00_conexion_oltp_fdw.sql` — Configura `postgres_fdw` y el esquema `stg_oltp` para leer `mmet_bi_oltp.dbo` directamente desde `mmet_bi_dm` (una sola vez).
  - `01_vistas_extraccion.sql` — Crea las vistas de preparación (`v_datos_dim_tiempo`, `v_datos_dim_estudiante`, `v_datos_dim_programa`, `v_datos_dim_instrumento`, `v_datos_dim_evento_indice`) siguiendo el patrón de `SELECT`, `INNER JOIN`, `CASE`, funciones de fecha y `UNION`.
  - `02_cargar_dimensiones.sql` — Carga incremental de todas las dimensiones y `PuenteProgramaPractica` con `MERGE ... AS dim USING (...) AS oltp ON ...` (actualiza cambios en atributos y agrega nuevos registros conservando *surrogate keys*).
  - `03_cargar_hechos.sql` — Carga incremental con `MERGE` de `HechoContinuidad`, `HechoCumplimientoEvaluaciones`, `HechoResultadosEvaluacion` y `ResumenSesionesCorte`, resolviendo las claves sustitutas `sk_*` mediante `JOIN` con dimensiones y respetando el grano de cada tabla.
- `03_verify/01_validar_etl.sql` — Validación de conteos, unicidad por grano y conciliación de medidas entre `stg_oltp` y `dm`.

## Orden manual de ejecución en `mmet_bi_dm`

1. *(Solo primera vez — creación)* `01_schema/01_tablas.sql` → `01_schema/02_vistas.sql`
2. *(Solo primera vez — enlace OLTP)* `02_etl/00_conexion_oltp_fdw.sql`
3. *(Preparación de vistas)* `02_etl/01_vistas_extraccion.sql`
4. *(Actualización ETL)* `02_etl/02_cargar_dimensiones.sql` → `02_etl/03_cargar_hechos.sql`
5. *(Validación)* `03_verify/01_validar_etl.sql`
