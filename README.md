# MMET_BI — PostgreSQL

Sistema universitario con Next.js, NestJS y **dos bases PostgreSQL independientes**:

- `mmet_bi_oltp`: usuarios, sesiones, estudiantes, programas, asistencias, oportunidades y cuestionarios completos.
- `mmet_bi_dm`: dimensiones, tres tablas de hechos, vista de efectividad y auditoría ETL.

NestJS mantiene dos pools. El ETL obtiene una instantánea consistente del OLTP, extrae solo las columnas analíticas permitidas y publica el corte en una transacción del Data Mart. No usa consultas entre bases, servidores vinculados, FDW ni Prisma.

## Instalación local ya migrada en esta laptop

Las bases conservadas están en PostgreSQL **17.7**, puerto **55434**; `backend/.env` ya tiene sus dos conexiones. No ejecutar seed ni volver a importar. Si reinicia Windows, primero iniciar la instancia local:

```powershell
pwsh -File backend/scripts/Start-LocalPostgres.ps1
```

Después ejecutar `npm.cmd run start:dev` en backend y `npm.cmd run dev` en frontend. El perfil y binarios locales están en `.local/` (no versionados). Para otra computadora seguir la instalación reproducible de abajo.

## Inicio local

Requiere Node.js 22 y PostgreSQL 17 accesible (también se verificó compatibilidad con PostgreSQL 16). Instalar dependencias y copiar la configuración:

```powershell
cd backend
npm.cmd ci
Copy-Item .env.example .env
```

Editar `.env`: completar **por separado** `OLTP_PG_*` y `DM_PG_*`, más el usuario/contraseña ADMIN inicial. Si `.env` ya existe, editarlo conservando sus credenciales, no reemplazarlo.

```powershell
npm.cmd run db:create
npm.cmd run db:init
npm.cmd run db:seed
npm.cmd run db:migrate-programs -- --backup-dir ../.local/respaldo-composicion-inicial
npm.cmd run db:etl -- 2026-11-23
npm.cmd run db:verify
npm.cmd run start:dev
```

`db:create` necesita permiso para crear bases; si las bases ya fueron creadas por un administrador, se puede omitir. `db:seed` es para una instalación DEMO vacía; nunca ejecutarlo para sustituir los datos importados.

En otra terminal:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Frontend: http://localhost:3000. Backend: http://localhost:4000/api. Las cuentas se almacenan en el OLTP; el bootstrap solo crea el administrador si no existe y no cambia su clave. Las cuentas importadas conservan sus claves originales. El ADMIN puede crear cuentas de estudiantes desde la aplicación.

#### Usuarios y credenciales de prueba preconfigurados

| Rol | Usuario | Contraseña | Alcance y vistas disponibles |
| :--- | :--- | :--- | :--- |
| **`ADMIN`** | `admin-local` | `CambiarPorClaveDeAlMenos14Caracteres!` | Acceso total: Tableros BI, Gestión Operativa (Padrón, Pase de Lista por Sesión, Sesiones, Correcciones, Eventos Índice), Control ETL y Cuentas de Estudiantes. |
| **`COORDINACION`** | `coordinacion-test` | `Coordinacion2026*!` | Reportes BI, Padrón de Estudiantes e Inscripciones, Pase de Lista por Sesión y Programación de Sesiones. |
| **`EVALUACION`** | `evaluacion-test` | `Evaluacion2026*!` | Reportes BI, Corrección Versionada de Evaluaciones, Registro de Eventos Índice y consulta de sesiones. |
| **`DIRECCION`** | `direccion-test` | `Direccion2026*!` | Reportes BI estratégicos y operacionales (`Tablero Visual`, `RO-01`, `RO-02`, `RG-01`, `RG-02`). |
| **`ESTUDIANTE`** | `estudiante-test` | `Estudiante2026*!` | Portal del Estudiante (vinculado a `UNT26-EST-0001` · Mariana Isabel Torres Lozano) para responder cuestionarios `PSS-10` / `PCL-5`. |

## Conservar datos actuales de SQL Server

SQL Server es solo el origen de esta importación opcional; el backend PostgreSQL no lo necesita.

1. Exportar a un archivo **local privado**, ignorado por Git:

```powershell
pwsh -File backend/scripts/Export-SqlServer.ps1
```

El script requiere PowerShell 7 (usar `pwsh` si Windows PowerShell 5 es el predeterminado). Ejemplo recomendado:

```powershell
pwsh -File backend/scripts/Export-SqlServer.ps1
cd backend
npm.cmd run db:create
npm.cmd run db:init -- --import ../.local/oltp-export.json
npm.cmd run db:forms
npm.cmd run db:migrate-programs -- --backup-dir ../.local/respaldo-composicion-importada
npm.cmd run db:etl -- 2026-10-15
npm.cmd run db:etl -- 2026-11-05
npm.cmd run db:etl -- 2026-11-23
```

La importación exige un OLTP PostgreSQL vacío y se ejecuta antes de activar los triggers. Conserva IDs, cuentas, hashes y versiones; recalibra las secuencias. No elimina ni actualiza el origen SQL Server. No ejecutar `db:seed` después de importar.

## SQL canónico

Todos los scripts activos y estudiables están en `sql_postgres/`:

| Archivo | Destino | Contenido |
|---|---|---|
| `01_oltp.sql` | OLTP | Tablas, claves, restricciones, índices y flags 0/1 |
| `02_reglas.sql` | OLTP | Validaciones, auditoría e inmutabilidad de instrumentos publicados |
| `03_datamart.sql` | DM | Dimensiones, hechos, calendario y vista de efectividad |
| `04_etl.sql` | DM | Función `dm.ejecutar_etl(fecha, snapshot_json)` |
| `05_catalogos_y_formularios.sql` | OLTP demo | Catálogos y formularios existentes del proyecto |
| `06_datos_demo.sql` | OLTP demo | 1.000 estudiantes sintéticos y respuestas/puntuaciones consistentes |
| `07_verificar_datamart.sql` | DM | Verificaciones analíticas de solo lectura |
| `08_verificar_oltp.sql` | OLTP | Verificaciones de puntuación y conteos |
| `09` / `10` | OLTP | Publicación y asignación de los cuestionarios actualizados |
| `11_programa_practicas.sql` | OLTP | Composición de programas, restricciones y bloqueo por uso |
| `12_intervencion_programa_dm.sql` | DM | Clasificación en programa y puente de técnicas, sin duplicar hechos |
| `13_etl_composicion.sql` | DM | Reemplazo del ETL para el nuevo modelo |
| `14_retirar_clasificacion_tecnicas.sql` | OLTP | Retira MIXTO del catálogo y la práctica principal antigua |
| `15` / `16` | OLTP / DM | Verificación del modelo de composición y medidas |

`db:init` registra el checksum de cada script aplicado. Un script ya aplicado no se modifica silenciosamente en la base: los cambios futuros requieren un nuevo `.sql` incremental, además de mantener el esquema canónico actualizado. `sql_server/` y `sql/` son referencias históricas; no son el motor activo.

## Programas con una o varias técnicas

En el frontend: **Operación Transaccional (OLTP) → Programas → Crear programa**. Completar fechas y ventanas, marcar una o varias técnicas y guardar. ADMIN y COORDINACION gestionan; EVALUACION consulta. En **Sesiones → Programar sesión**, el programa solo ofrece sus técnicas autorizadas. El estudiante se inscribe en el programa; sus evaluaciones no se duplican por técnica.

P-01 a P-04 son técnicas reales. MIXTO es una clasificación derivada del programa cuando contiene más de una técnica. Los reportes usan **Intervención del programa**, mantienen cinco grupos de comparación y conservan las reglas de pares, metas y supresión. La composición y las ventanas se bloquean al activar el programa o registrar una inscripción o sesión realizada. Para otra intervención se crea otro programa.

Para actualizar una instalación existente, detener API y ETL y ejecutar desde backend:

```powershell
npm.cmd run db:migrate-programs -- --backup-dir ../.local/respaldo-composicion-AAAAMMDD
npm.cmd run db:verify
npm.cmd run start:dev
```

Usar un directorio nuevo. Se requieren `pg_dump` 17 en PATH o `PG_DUMP_PATH` y permisos de modificación de ambos esquemas. El perfil PostgreSQL embebido local se detecta automáticamente. El comando respalda ambas bases y compara huellas de datos y hechos. No recarga los cortes existentes. La migración y el código deben desplegarse juntos; OCI requiere su propia ventana de mantenimiento y ejecución explícita. El importador JSON legado solo sirve antes de esta migración; los respaldos del nuevo modelo se restauran con `pg_restore`.

Contrato, relaciones, pruebas y reversión: [docs/programas-composicion.md](docs/programas-composicion.md).

## Docker (instalación demo independiente)

```powershell
Copy-Item .env.example .env
# Reemplazar las contraseñas de ejemplo en .env.
docker compose up -d --build
```

Compose crea dos contenedores PostgreSQL 17, dos volúmenes persistentes y un servicio de inicialización. No importa automáticamente la base local del usuario. Puertos locales de BD: 5433 OLTP y 5434 DM. La demo usa HTTP local (`COOKIE_SECURE=false`); para HTTPS debe establecerse `COOKIE_SECURE=true`.

## Oracle Cloud y Bastion

Las dos bases restauradas en OCI se alcanzan por el mismo túnel `127.0.0.1:5433`, con conexiones independientes por nombre de base y usuario. El perfil local sigue en `backend/.env` y utiliza el puerto `55434`. Sigue la [guía de operación OCI](MIGRACION_POSTGRESQL.md#operación-en-oci) para configurar credenciales, comparar las bases e iniciar NestJS.

## Comprobaciones

### Filtros Programa / Práctica del programa

RO-01 y RG-01 comparten selectores dependientes: elegir una práctica limita los programas; elegir un programa determina y bloquea su práctica. Volver a «Todos los programas» habilita la práctica conservando la selección; «Limpiar filtros» restablece ambas. Cambiar semestre o corte limpia la selección. MIXTO se presenta como «Combinación de técnicas», conservando su código y las dimensiones PROGRAMA/PRÁCTICA.

`GET /api/analytics/filtros?corte=AAAA-MM-DD` devuelve `corte_aplicado` usando la misma resolución de corte que los reportes. La relación programa/práctica se obtiene de los tres hechos únicamente en ese corte. Devuelve una fila por programa y `relacion_practica=DEFINIDA|AMBIGUA|SIN_DATOS`; en los dos últimos casos el identificador de práctica es NULL y el selector no permite elegir ese programa. Sin `corte`, conserva el catálogo de programas con la última relación disponible por programa, sin mezclar diferentes cortes. No se deducen técnicas desde códigos ni se convierte una selección múltiple de programas en MIXTO.

El filtro global de práctica afecta a evolución/continuidad del tablero y KPI-01 a KPI-04 del resumen. Efectividad/KPI-05 conserva todas las prácticas del semestre/facultad para mantener su conjunto de comparación; cumplimiento del tablero no aplica práctica. La interfaz informa el alcance de cada pestaña. El resumen ahora admite y aplica `semestre` a KPI-01 a KPI-04; los totales institucionales mantienen su alcance general.

RO-01 y RO-02 consultan filas paginadas en servidor (máximo 100 por solicitud), con búsqueda y orden aplicados antes de paginar. La búsqueda de la tabla afecta sus filas y CSV, no los indicadores globales; la interfaz indica ese alcance. El CSV recorre todas las páginas del conjunto filtrado y aborta si los metadatos cambian o faltan filas. En RO-02, el parámetro `momento` filtra filas y agregados del KPI-04 antes del cálculo; la API incluye los umbrales del semáforo (`REGULAR` desde 70 %, `BUENO` desde 90 %) para que la visualización use la misma regla.

Este cambio requiere desplegar **backend y frontend juntos** en OCI; no requiere SQL, migraciones de BD, recarga ETL ni modificación de las dimensiones. La protección adicional de coherencia técnica/sesión de programas unicomponente es un trabajo separado y no forma parte de este cambio de filtros.

Validación: `npm.cmd run test:filters` en frontend; `npm.cmd test` en backend; con dos bases demo de prueba, `RUN_POSTGRES_INTEGRATION=1 node --test test/practica-filtros.integration.cjs`. Estas pruebas comprueban equivalencia de filtros compatibles, separación de cortes y detección de relaciones ambiguas; las simulaciones de históricos se revierten con ROLLBACK.

### Actualización de preguntas PSS-10 / PCL-5 (30/11/2026)

En una instalación existente, desde `backend`, ejecutar **solo**:

```powershell
npm.cmd run db:forms
```

Aplica `sql_postgres/09_cuestionarios_textos_20261130.sql` únicamente al OLTP del perfil cargado, con registro de checksum y transacción. No ejecutar `db:init` ni `db:seed` para actualizar una instalación existente. No cambia tablas/columnas, el esquema del Data Mart ni los puntajes históricos. Las instalaciones demo nuevas lo reciben al finalizar `db:seed`.

El mismo comando aplica después `10_cuestionarios_pendientes_legado.sql`: actualiza también una oportunidad sin respuestas ni borrador cuando su pareja tiene un resultado importado sin versión de contenido. Mantiene ese resultado histórico con versión NULL; esa combinación ya era incompatible y continúa excluida de los pares del DM. No migra oportunidades cuyo par ya se inició con una versión conocida.

Publica las versiones `MMET-ES-2026-11-30` de ambos instrumentos con los textos facilitados por el responsable del proyecto. Conserva literalmente el ítem 8 PSS-10 («ha sentido al control de todo»); no se corrige su redacción silenciosamente ni se presenta como una nueva validación psicométrica. PSS-10 invierte 4, 5, 7 y 8; PCL-5 suma directamente sus 20 respuestas.

Las nuevas inscripciones PSS-10 seleccionan la última versión publicada. Las oportunidades existentes cambian juntas (inicial/final, misma inscripción/instrumento/evento) solo si ninguna tiene resultados, ni siquiera reemplazados, ni borradores. Si falta una de las oportunidades o el par ya comenzó, conserva la versión anterior para preservar respuestas, correcciones y compatibilidad analítica. No se crean oportunidades PCL-5 ni se modifican ventanas o eventos mediante esta migración. El portal y la corrección siguen leyendo el contenido de la versión asignada; recargar la página tras actualizar.

Para OCI, desplegar este SQL y el nuevo comando de backend y ejecutar `npm.cmd run db:forms` con el perfil **OLTP de OCI** cargado y su túnel activo, durante mantenimiento sin envíos ni formularios abiertos. La migración toma bloqueos de escritura para proteger los registros concurrentes. No hace falta modificar ni recargar el Data Mart por este cambio de contenido; las nuevas respuestas entran en el siguiente ETL ordinario. No se ha aplicado a OCI desde esta actualización local.

Pruebas de integración del contenido (solo bases de prueba inicializadas con la demo; establecer ambos nombres `*_PG_DATABASE` a bases que contengan `test`):

```powershell
$env:RUN_FORM_MIGRATION_INTEGRATION='1'
npm.cmd run build
node --test test/formularios-migracion.test.cjs
```

```powershell
cd backend
npm.cmd test
# Integración: usar exclusivamente bases cuyos nombres contengan test.
$env:RUN_POSTGRES_INTEGRATION='1'
$env:OLTP_PG_DATABASE='mmet_test_oltp'
$env:DM_PG_DATABASE='mmet_test_dm'
npm.cmd run test:postgres
```

Las pruebas de integración esperan la instalación demo en esas bases. Prueban dos conexiones, filtros/reportes, idempotencia y reversión ETL, operaciones, login, borradores y correcciones. No son pruebas destructivas sobre las bases del usuario.

## Cierre y corrección de sesiones

En **Operación Transaccional → Sesiones**, seleccione el programa y use la columna **Gestión de estado** para marcar la misma sesión como realizada, cancelada o no realizada. Los estados REALIZADA y NO_REALIZADA requieren que haya terminado el horario previsto, según el reloj del servidor. **Actualizar** vuelve a consultar esa disponibilidad. Al realizarla, **Ir al pase de lista** abre exactamente esa sesión.

ADMIN y COORDINACION gestionan programas abiertos; solo ADMIN regulariza programas finalizados/cancelados. Cancelación, no realización, correcciones y regularizaciones requieren motivo. Una realizada con cualquier registro de asistencia o retiro no puede pasar a un estado no realizado. No se borran marcas ni se reabre el programa. Historial registra autor, instante, motivo y estados anterior/nuevo; los autores históricos desconocidos permanecen nulos.

### Actualización de la base existente

Después de las migraciones de composición 11–14, detener API/ETL y ejecutar desde `backend`:

```powershell
npm.cmd run db:migrate-sessions -- --backup-dir "../.local/respaldo-sesiones-17"
```

El directorio debe ser nuevo. La migración 17 respalda el OLTP, verifica conservación de sesiones/historial y registra checksum; una reejecución verificada no repite cambios. Reiniciar backend y frontend con código compatible. La base local de trabajo ya fue actualizada el 01/12/2026; evidencia y respaldo: `.local/sessions-local-migration-1796166924816`. No requiere volver a poblar datos ni ejecutar ETL por la migración.

Para OCI, respaldar y aplicar el mismo comando con las conexiones de ese entorno, con API/ETL detenidos, y desplegar código compatible. No se ejecutó esta actualización en la nube. La migración añade autor/motivo al historial, reglas transaccionales y los permisos mínimos de transición/bloqueo si existe `mmet_oltp_app`. Docker demo ejecuta la migración después del seed y la composición. Para revertir, detener la aplicación nueva y restaurar el respaldo OLTP con el código anterior; no restaurar sobre una base con nuevos registros sin plan de recuperación.

BI conserva la última carga hasta ejecutar ETL para el corte correspondiente. La corrección no modifica puntajes, ventanas ni formación de pares. El ETL actual utiliza el estado vigente de la sesión; una regularización retrospectiva puede cambiar un corte al recargarlo. Esta mejora no incorpora reconstrucción bitemporal ni corrige la reactivación por asistencia detectada en A02.

Prueba adicional en copias aisladas, después de aplicar migración 17:

```powershell
$env:RUN_SESSIONS_INTEGRATION='1'
$env:OLTP_PG_DATABASE='mmet_sessions_test_oltp'
$env:DM_PG_DATABASE='mmet_sessions_test_dm'
npm.cmd run build
node --test test/sesiones.integration.cjs
```

La validación incluye permisos, futuro y fin previsto, corrección/motivo, conservación de retiros, reintentos, dos cierres simultáneos, asistencia concurrente con corrección y conservación de pares tras ETL. Se comprobó además instalación demo nueva, reejecución de migración y navegación en navegador por los tres estados y el pase de lista de una sesión distinta de la última.


## Actualización local de auditoría (02/12/2026)

PostgreSQL local: detener backend y cualquier ETL; desde backend ejecutar:

~~~powershell
npm.cmd run db:migrate-audit -- --backup-dir "../.local/respaldo-auditoria-NUEVO"
npm.cmd run start:dev
~~~

El migrador aplica las migraciones pendientes 18–32, valida checksums y respalda OLTP y DM. Rechaza un directorio de respaldo existente. Verifica que los datos operativos y los hechos anteriores no cambien durante la migración; los eventos iniciales respaldados se completan en el historial. Una segunda ejecución solo verifica las migraciones. Si falla un commit entre ambas bases, mantener el backend detenido y restaurar ambos dumps; PostgreSQL no ofrece una transacción distribuida en este comando.

La actualización ya se aplicó en la base local de este equipo. Respaldo y huellas antes/después: .local/audit-local-20261202-final. Después se recalcularon los cortes 15/10, 05/11 y 23/11, conservando 24, 473 y 864 pares válidos respectivamente. No se repoblaron estudiantes, inscripciones ni respuestas. Para otro equipo o la nube hay que aplicar las migraciones con su propio respaldo y desplegar el código compatible.

### Reglas históricas y versiones

- Resultados y asistencias deben existir al cierre del día del corte, en horario de Perú. Una primera versión o una marca INSERT registrada después del corte no se retrotrae por tener una fecha de realización/sesión anterior.
- Retiros y reincorporaciones usan su fecha efectiva declarada, conservando eventos y anulaciones. Los registros reconstruidos desde inscripción/retiro no prueban cuándo fueron conocidos originalmente.
- Los atributos de estudiante/programa/evento y la composición se congelan cuando se publica el corte. Las nuevas observaciones se fechan con el reloj del origen, no con una fecha de corte antigua. Recalcular un corte publicado conserva sus versiones de dimensión. Si faltan atributos históricos respaldados, el ETL rechaza reconstruirlos con datos actuales. Las filas legadas existentes conservan su intervalo original; no se puede recuperar información histórica que nunca se guardó.
- Cambiar una facultad después de publicar el corte del día no cambia ese corte. La nueva observación corresponde al siguiente corte diario. Una corrección retroactiva de atributos requiere un procedimiento explícito; no se sobreescriben silenciosamente.
- RG-01, RG-02, Resumen y Tablero ofrecen selección de versión; si solo existe una, se selecciona automáticamente. Con varias, se exige elegir. Los CSV incluyen la versión. Los pares sin id de formulario se identifican como legado y no se presentan como una versión conocida.
- API resumen: kpi01_por_version y kpi02_por_version conservan todos los grupos. kpi01_pss10/kpi02_pcl5 tienen seleccion_requerida=true y métricas nulas cuando no hay una única versión. API impacto: kpi05_por_version calcula cada indicador por separado; kpi05_meta_intervenciones no combina varias versiones. sk_instrumento identifica el grupo de versión en cada corte.
- Los filtros de cada reporte se consultan por su fecha; una respuesta antigua no puede reemplazar el catálogo de un corte más reciente.

**Datos sintéticos existentes:** las 10 969 asistencias locales tienen fecha de registro 25/11/2026. Por eso una reconstrucción de lo conocido al cierre de cortes anteriores no las cuenta, aunque sus sesiones sean anteriores. Permanecen en OLTP. No se inventaron fechas para aparentar que estaban registradas antes. Si se necesita una demostración histórica con asistencias conocidas en cada fecha, debe generarse un conjunto sintético separado con fechas de carga e historiales coherentes desde su origen.

### Comprobaciones

~~~powershell
# Backend: unidades y contrato de agrupación por versiones
npm.cmd test
# Integración temporal: solo sobre una copia test ya migrada
$env:DM_PG_DATABASE="mmet_audit_test_dm_..."
npm.cmd run test:temporal
# Frontend
npm.cmd run test:filters
npm.cmd run test:versions
~~~

La integración revierte su transacción y cubre sesiones/asistencias históricas, ventanas inclusivas, composición por versión, altas posteriores al corte y recarga de dimensiones. Las pruebas que necesitan PostgreSQL quedan fuera de la ejecución de unidades y exigen una base test.
