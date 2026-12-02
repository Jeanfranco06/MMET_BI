# Scripts OLTP (`mmet_bi_oltp`)

Organización por ciclo de vida de la base transaccional (todas las migraciones históricas ya implementadas están consolidadas en `01_schema/`):

- `01_schema/` — Esquema OLTP consolidado:
  - `01_tablas.sql` — Esquema `dbo`, todas las tablas con sus restricciones (PK, `UNIQUE`, `CHECK`, `FOREIGN KEY`) e índices.
  - `02_vistas.sql` — Vista `dbo.programas_resumen`.
  - `03_funciones.sql` — Funciones PL/pgSQL y SQL de validación, temporalidad y auditoría.
  - `04_triggers.sql` — Triggers de integridad y auditoría.
- `02_migrations/` — Reservado exclusivamente para **nuevas** migraciones incrementales futuras (`0001_...sql`).
- `03_seed/` — Catálogos y versiones de cuestionarios requeridos por el sistema (sin datos demo).
- `04_security/` — Permisos de roles mínimos (OCI / `mmet_oltp_app`).
- `05_verify/` — Validaciones de integridad referencial y reglas del OLTP.

## Comandos desde `backend/`

- `npm run db:oltp:init` — Crea la BD OLTP completa desde cero (`01_schema/` + `02_migrations/` + `03_seed/`).
- `npm run db:oltp:migrate` — Aplica únicamente migraciones nuevas pendientes en `02_migrations/`.
- `npm run db:oltp:verify` — Ejecuta todas las verificaciones en `05_verify/`.
