# Composición de programas e intervención analítica

## Modelo y significado

El catálogo contiene exclusivamente P-01, P-02, P-03 y P-04. No existe una técnica llamada MIXTO, ni se almacena `es_mixto` o `tipo_practica` en las técnicas. `programa_practicas` registra qué técnicas incluye cada programa. Una técnica produce su código de intervención P-xx; dos a cuatro producen MIXTO. Este dato describe la intervención planificada del programa, no asegura que un estudiante asistiera a todas sus técnicas. Inscribirse por separado en dos programas no fusiona sus intervenciones, asistencias ni cuestionarios.

```mermaid
erDiagram
  programas ||--|{ programa_practicas : incluye
  cat_practicas ||--o{ programa_practicas : autoriza
  programa_practicas ||--o{ sesiones : permite
  programas ||--o{ asignaciones : recibe
  estudiantes ||--o{ asignaciones : tiene
  asignaciones ||--o{ oportunidades_evaluacion : genera
  sesiones ||--o{ asistencias : registra
  asignaciones ||--o{ asistencias : participa
```

La FK compuesta de sesiones exige que `(id_programa,id_practica_tecnica)` exista en la composición. Cada sesión tiene una técnica concreta. No se crean varias sesiones para representar la composición. Las claves y medidas de inscripciones, evaluaciones, respuestas y asistencias existentes se conservan.

Un programa nuevo nace PLANIFICADO. Mientras no tenga inscripciones ni sesiones realizadas, se pueden editar composición, período, fechas y ventanas. Activar, cancelar o utilizar el programa bloquea esa configuración; el bloqueo también se exige en PostgreSQL con bloqueo de fila para serializar inscripciones y cambios concurrentes. Estados admitidos: PLANIFICADO → ACTIVO/CANCELADO y ACTIVO → FINALIZADO/CANCELADO. No hay reapertura. Una sesión programada protege su técnica mediante la FK; para retirarla de la composición deben resolverse antes sus sesiones. No hay eliminación de programas desde la API.

El Data Mart conserva DimPractica con cuatro técnicas y añade PuenteProgramaPractica. DimPrograma lleva la clasificación de intervención. Los tres hechos conservan su grano anterior, con sk_programa y sin la antigua sk_practica. La nueva vista es `dm.vw_HechoEfectividadIntervencion`. Los cálculos **no unen hechos al puente**, para evitar multiplicar pares o asistencias. La agrupación MIXTO sigue siendo una sola categoría, aunque dos programas tengan combinaciones distintas. No se pretende inferir el efecto de una técnica individual dentro de un programa combinado.

## Frontend

1. Entrar como ADMIN o COORDINACION.
2. Abrir Operación Transaccional (OLTP) → Programas → Crear programa.
3. Completar código, nombre, período, inicio/cierre y ventanas inicial/final.
4. Marcar una a cuatro técnicas. La lista inferior muestra las seleccionadas y la clasificación calculada.
5. Guardar. El catálogo operativo se lee del OLTP: no requiere ETL para inscripciones o sesiones nuevas.
6. Abrir Sesiones → Programar sesión → seleccionar programa y una técnica autorizada.
7. Los nuevos datos aparecen en BI después de ejecutar el ETL del corte correspondiente.

En reportes, seleccionar un programa fija su intervención y deshabilita ese selector redundante. Con Todos los programas se pueden agrupar varios programas por intervención. No se ofrece un filtro de técnica de sesión sobre hechos de evaluación del programa, porque atribuiría resultados a técnicas individuales sin respaldo del grano.

## Contrato HTTP

Prefijo `/api`. Autenticación mediante cookie HttpOnly; mutaciones requieren cookie CSRF y cabecera `x-csrf-token` con su valor. Nunca registrar credenciales en archivos versionados.

| Ruta | Roles | Resultado |
|---|---|---|
| GET /operacion/programas | ADMIN, COORDINACION, EVALUACION | Lista con composición, intervención derivada y composicion_editable |
| GET /operacion/programas/catalogo | Mismos | `{programas, practicas}`; prácticas reales activas |
| POST /operacion/programas | ADMIN, COORDINACION | Crea atómicamente programa y composición; 201 |
| PATCH /operacion/programas/:id | ADMIN, COORDINACION | Actualiza programa planificado sin uso; 200 |
| POST /operacion/programas/:id/estado | ADMIN, COORDINACION | `{estado:"ACTIVO"}` o transición admitida; 201 |
| GET /analytics/impacto-intervenciones | Roles BI | Sustituye impacto-practicas |

POST y PATCH comparten cuerpo completo (código inmutable en edición):

```json
{
  "codigo_programa": "UNT-2027-I-C01",
  "nombre_programa": "Programa de respiración y caminata",
  "periodo_academico": "2027-I",
  "fecha_inicio": "2027-03-01",
  "fecha_cierre": "2027-04-30",
  "ventana_inicial_inicio": "2027-02-15",
  "ventana_inicial_fin": "2027-03-01",
  "ventana_final_inicio": "2027-04-30",
  "ventana_final_fin": "2027-05-14",
  "practicas": [1, 3]
}
```

Los IDs se obtienen del catálogo, no deben deducirse del código. Se rechazan composición vacía, duplicados, técnicas inexistentes/inactivas, fechas inválidas e intervalos invertidos (400); código duplicado o cambio de composición bloqueada (409), programa inexistente (404), sesión ausente (401), rol o CSRF insuficiente (403). Las ventanas congeladas y transiciones inválidas se rechazan con 400.

Cambio incompatible del contrato analítico: `grupo_intervencion=P-01|P-02|P-03|P-04|MIXTO` sustituye `id_practica` en resumen, evolución y continuidad; el parámetro antiguo devuelve 400. Se devuelven `codigo_intervencion`, `nombre_intervencion`, `por_intervencion` y `kpi05_meta_intervenciones.grupos_evaluables/grupos_cumplen_meta`. `/analytics/filtros` separa cuatro `practicas` y cinco `intervenciones`. KPI-05 mantiene la comparación global de las cinco categorías y su denominador; no queda restringido por el filtro de intervención de otros KPI.

## Migración, respaldo y reversión

Ejecutar el coordinador `npm run db:migrate-programs -- --backup-dir <directorio-nuevo>` con API y ETL detenidos. No ejecutar SQL 11–14 por separado: el paso DM necesita los metadatos leídos del OLTP. La reconstrucción histórica de programas mixtos usa las técnicas de sus sesiones y aborta si no hay evidencia suficiente o contradice la clasificación de hechos existentes. No inventa composiciones.

El coordinador aplica 11 OLTP → 12 DM → 13 DM → 14 OLTP, cada paso transaccional y con checksum. No existe transacción distribuida entre ambas bases: ante un fallo, mantener mantenimiento y restaurar **ambas** copias previas, incluso si solo falló el segundo esquema. Se guardan `oltp.dump`, `dm.dump`, `antes.json` y `verificacion.json`; comparar huellas no reemplaza los respaldos. Los programas, técnicas reales, cuestionarios, respuestas, registros operativos y tres hechos se verifican excluyendo únicamente columnas retiradas o añadidas deliberadamente. La reejecución completa comprueba los cuatro checksums y no reaplica nada.

Restaurar primero en dos bases nuevas vacías mediante `pg_restore --exit-on-error --no-owner --no-acl --dbname <base> <dump>`, apuntando a cada destino con sus variables PGHOST/PGPORT/PGUSER/PGPASSWORD. Validar y cambiar ambas conexiones de la API anterior a esas bases antes de salir de mantenimiento. No restaurar solo el catálogo MIXTO ni mezclar código nuevo con esquema antiguo. Los datos nuevos posteriores al respaldo requieren una recuperación específica; el procedimiento de reversión inmediata presupone que continúa el mantenimiento.

Para OCI se requiere respaldo y prueba propios, aplicar el mismo coordinador con sus conexiones y desplegar backend/frontend compatibles. Este cambio no ejecuta operaciones contra OCI. En Docker demo el inicializador aplica composición después del seed y guarda respaldos en el volumen mmet_migration_backups; el runtime incorpora postgresql-client. No usar seed para actualizar datos existentes.

## Verificación reproducible

`npm test` compila backend y ejecuta pruebas unitarias; frontend: `npm run test:filters` y `npx tsc --noEmit --incremental false`. Las pruebas de integración se ejecutan únicamente contra copias desechables con nombres que contengan test, usando OLTP_PG_DATABASE y DM_PG_DATABASE, además de RUN_PROGRAMS_INTEGRATION=1, RUN_POSTGRES_INTEGRATION=1 y RUN_FORM_MIGRATION_INTEGRATION=1:

```powershell
node --test --test-concurrency=1 test/postgres.integration.cjs test/formularios-migracion.test.cjs test/practica-filtros.integration.cjs test/programas.integration.cjs
```

`test/programas.http.cjs` requiere RUN_PROGRAMS_HTTP=1 y servidor aislado localhost:4101/api con cuentas desechables TEST_ADMIN_USER, TEST_EVAL_USER, TEST_STUDENT_USER y TEST_API_PASSWORD. Verifica contrato, roles y CSRF con solicitudes HTTP reales. No ejecutarlo sobre la base de trabajo. `npm run db:verify` comprueba integridad operativa, composición, puente y ecuaciones de medidas; no modifica datos.

Verificación local realizada el 01/12/2026: 27 pruebas de integración aprobadas (incluyen HTTP, concurrencia, formularios y ETL), nueve pruebas unitarias aprobadas y seis pruebas de filtros aprobadas. Compilación de producción Next.js y comprobación TypeScript correctas. Postman verificó el catálogo autenticado con tres aserciones y salida 0. Instalación nueva, seed, migración, reejecución y ETL comprobados en otras dos bases desechables. `docker compose config --quiet` pasó; no se levantaron contenedores.

Se migraron las dos bases locales de trabajo con respaldo completo en `.local/programs-local-migration-1796129383215`. Las huellas de datos operativos y hechos coincidieron antes/después. Todos los reportes y KPI de 15/10, 05/11 y 23/11/2026 conservaron exactamente sus medidas y filas, también después de ejecutar el ETL nuevo en los tres cortes. El último corte conserva 864 pares (613 PSS-10 y 251 PCL-5). En navegador se probaron creación/edición de composición y una sesión restringida a sus técnicas en una copia aislada. En la instalación habitual se consultaron Programas, formulario de cuatro técnicas y RG-02; no se introdujeron fixtures de prueba en sus bases. OCI no fue modificado.
