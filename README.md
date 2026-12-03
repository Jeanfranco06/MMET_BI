# MMET_BI — PostgreSQL

Next.js, NestJS y dos bases PostgreSQL independientes. La fuente canónica de instalación y ETL es [`db`](db/README.md). `sql_postgres`, `sql` y `sql_server` son referencias históricas y no deben ejecutarse para instalar el modelo actual.

## Inicio en esta computadora

PostgreSQL local 17, puerto 55434. La demostración sintética nueva se distribuye en 10 semestres (2022-I a 2026-II), con 14.000 estudiantes y algunas participaciones consecutivas. La base previa se conserva como legado y sus respaldos se verificaron mediante restauración; el cambio de `.env` se realiza solo después de validar la instalación nueva.

```powershell
powershell -ExecutionPolicy Bypass -File backend/scripts/Start-LocalPostgres.ps1
```

En dos terminales:

```powershell
cd backend
npm run start:dev
```

```powershell
cd frontend
npm run dev
```

Frontend: http://localhost:3000. API: http://localhost:4000/api. Si ya están iniciados, no abrir otra instancia en los mismos puertos.

## Instalación nueva

Requiere Node.js 22 y PostgreSQL 17. Configurar `backend/.env` desde `.env.example` conservando cualquier configuración existente. Los valores OLTP_PG_DATABASE y DM_PG_DATABASE deben apuntar a bases nuevas para la instalación inicial.

```powershell
cd backend
npm ci
npm run db:create
npm run db:install
```

La instalación normal no inserta personas ficticias. Para una demostración vacía, usar `npm run db:demo` en lugar de `db:install`; después de instalar, `node scripts/demo-cuts.cjs --synthetic` publica cortes semestrales simulados identificados en su auditoría. No se ejecuta sobre datos importados ni sobre un Data Mart ya publicado. El seed es una carga inicial y tarda varios minutos en esta computadora.

```powershell
npm run db:etl -- 2026-12-03
npm run db:verify
npm run db:test:plan
```

El ETL usa el transporte `snapshot` por defecto: el backend lee el OLTP de manera consistente y PostgreSQL transforma y carga en una transacción. El transporte opcional `fdw` requiere configuración explícita y permisos de solo lectura. Las pruebas `db:test:plan` recrean exclusivamente las bases cuyo nombre termina en `_test_`.

#### Usuarios y credenciales de prueba preconfigurados

| Rol | Usuario | Contraseña | Alcance y vistas disponibles |
| :--- | :--- | :--- | :--- |
| **`ADMIN`** | `admin-local` | `CambiarPorClaveDeAlMenos14Caracteres!` | Acceso total: Tableros BI, Gestión Operativa (Padrón, Pase de Lista por Sesión, Sesiones, Correcciones, Eventos Índice), Control ETL y Cuentas de Estudiantes. |
| **`COORDINACION`** | `coordinacion-test` | `Coordinacion2026*!` | Reportes BI, Padrón de Estudiantes e Inscripciones, Pase de Lista por Sesión y Programación de Sesiones. |
| **`EVALUACION`** | `evaluacion-test` | `Evaluacion2026*!` | Reportes BI, Corrección Versionada de Evaluaciones, Registro de Eventos Índice y consulta de sesiones. |
| **`DIRECCION`** | `direccion-test` | `Direccion2026*!` | Reportes BI estratégicos y operacionales (`Tablero Visual`, `RO-01`, `RO-02`, `RG-01`, `RG-02`). |
| **`ESTUDIANTE`** | `estudiante-test` | `Estudiante2026*!` | Portal del Estudiante (vinculado al código sintético `SINT-EST-00001`) para responder cuestionarios `PSS-10` / `PCL-5`. |


## Reglas y mantenimiento

Las técnicas son P-01 a P-04. `programa_practicas` y `PuenteProgramaPractica` expresan la composición; MIXTO se deriva del programa. Se permite un programa por estudiante en cada intervalo; los programas consecutivos conservan su historial.

Las exigibles se cuentan desde la inscripción. Se excluyen períodos de retiro y sesiones futuras, canceladas o no realizadas. Los retirados con tres o más exigibles permanecen en el denominador KPI-03. Los pares requieren misma versión, mismo evento cuando aplica, ventanas inclusivas y orden temporal correcto.

No ejecutar scripts consolidados sobre una instalación antigua. Las futuras alteraciones de tablas requieren migraciones incrementales dentro de `db`. Los ejecutores comparan checksums y rechazan cambios silenciosos. Para despliegues OCI, instalar y probar en bases paralelas, configurar roles y conexiones, y respaldar antes del cambio; `db:transition:local` está limitado al entorno local.

Evidencias y límites de esta implementación: [verificación del plan](docs/verificacion-db-plan.md).
