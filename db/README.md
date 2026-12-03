# Scripts canónicos de MMET_BI

Esta carpeta contiene el OLTP y Data Mart actuales. No requiere leer ni ejecutar `sql_postgres`.

| Orden | OLTP | Data Mart |
|---|---|---|
| 1 | `oltp/01_schema`: tablas, vistas, funciones, triggers y exclusividad | `dm/01_schema`: tablas y vista analítica |
| 2 | `oltp/02_migrations`: cambios incrementales futuros | `dm/02_etl/01_vistas_extraccion.sql`: calendario y extracción tipada del snapshot |
| 3 | `oltp/03_seed`: contenido y demostración opcional | `dm/02_etl/02_cargar_dimensiones.sql`: catálogos conformados, SCD2 y puente |
| 4 | `oltp/04_security`: rol de aplicación | `dm/02_etl/03_cargar_hechos.sql`: coordinación SQL, historia, hechos y auditoría |
| 5 | `oltp/05_verify`: verificaciones de datos | `dm/04_security` y `dm/03_verify`: permisos y verificaciones |

`backend/scripts/db-install.cjs` ejecuta el orden, administra transacciones y registra checksums. No mezclar la instalación nueva con archivos históricos. No se usan credenciales SQL incrustadas ni FDW; `00_conexion_oltp_fdw.sql` conserva únicamente una nota para evitar activar por error el flujo anterior.

## Ejecución del ETL

1. NestJS abre una lectura OLTP REPEATABLE READ, READ ONLY.
2. Extrae las columnas permitidas y registra `_captured_at` en el servidor.
3. PostgreSQL DM recibe `dm.ejecutar_etl(fecha_corte, snapshot_json)`.
4. La función serializa cargas, valida, prepara fuentes temporales, resuelve SCD2 e historiales y reemplaza únicamente los hechos del corte solicitado.
5. El backend confirma y comprueba el log. Ante un error interno no se publican hechos parciales y se conserva ERROR.

Las funciones auxiliares no se ejecutan por separado durante una actualización: pertenecen a la transacción de `ejecutar_etl`. No se truncan hechos globalmente. Recalcular un corte puede cambiar sus medidas si se corrige su historia, pero las dimensiones de días cerrados se resuelven por vigencia. El corte del día en curso admite datos y cambios de atributos del mismo día. No se inventan atributos históricos ausentes: la carga informa ERROR.

La demostración nueva establece una línea base sintética explícita y publica cortes simulados; nunca se presenta como seguimiento real. Los datos importados requieren sus propias vigencias respaldadas.

## Comandos desde backend

- `npm run db:install`: instalación vacía.
- `npm run db:demo`: instalación con 14.000 estudiantes sintéticos nuevos distribuidos entre 10 semestres (2022-I a 2026-II), grupos de hasta 30 y algunas participaciones consecutivas.
- `node scripts/demo-cuts.cjs --synthetic`: historia simulada inicial, solo en un DM vacío y un OLTP instalado con el seed canónico.
- `npm run db:etl -- AAAA-MM-DD`: actualizar corte.
- `npm run db:verify`: integridad de ambas bases.
- `npm run db:test:plan`: compilar, instalar en dos bases test y ejecutar regresiones reales.
- `npm run db:transition:local`: transición única a los nombres locales nuevos; rechaza destinos existentes, verifica respaldo mediante restauración y cambia `.env` después de validar.
- `npm run db:upgrade-etl`: actualiza el ETL de un Data Mart existente después de crear y validar un respaldo.
- `npm run db:configure-fdw`: configura FDW opcional sin borrar servidores existentes; requiere `FDW_OLTP_USER`/`FDW_OLTP_PASSWORD` de solo lectura.

Una nueva versión de un script ya instalado requiere una actualización explícita, no borrar el registro de migraciones. Los futuros cambios de tablas se agregan en `02_migrations`; mantener el esquema inicial actualizado para instalaciones nuevas.
