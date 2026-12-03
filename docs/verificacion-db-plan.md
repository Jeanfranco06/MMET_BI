# Verificación de la consolidación de db

Ejecución local: 3 de diciembre de 2026. Los datos nuevos son sintéticos por decisión del usuario. No representan observaciones clínicas reales.

## Bases y respaldo

Las bases principales actuales son `mmet_bi_oltp_demo_v6` y `mmet_bi_dm_demo_v6`; `backend/.env` apunta a ellas. También se conservaron las bases anteriores y el legado original `mmet_bi_oltp` y `mmet_bi_dm`.

Antes del cambio se generaron respaldos de ambas bases. Se restauraron en bases de prueba y se compararon conteos y huellas del contenido de todas las tablas de los esquemas de negocio. La evidencia local está en `.local/transition-1796315441907/verification.json`. El respaldo de configuración en esa carpeta contiene credenciales y no debe publicarse.

Para volver al legado: detener el backend, recuperar su configuración previa desde `backend.env.before` y reiniciarlo. Esto recupera el estado anterior al cambio; los registros nuevos permanecerán en las bases nuevas. No eliminar ninguna base para hacer esta reversión.

## Reglas recuperadas y verificadas

- Backend transporta una instantánea consistente del OLTP. PostgreSQL transforma y carga; no se usa FDW ni se transportan narraciones clínicas.
- Sesiones exigibles desde la inscripción: solo realizadas hasta el corte y fuera de intervalos de retiro. Las faltas anteriores a la primera asistencia también cuentan.
- Los retirados con al menos tres exigibles permanecen en el denominador de KPI-03, con continuidad cero.
- Pares inicial/final compatibles por estudiante, programa, instrumento, versión, ventana y orden; PCL-5 exige el mismo evento índice.
- Historia de retiros, reincorporaciones, sesiones, asistencias y resultados; dimensiones con vigencia SCD2 y preservación de cortes anteriores.
- Recargar un corte no duplica hechos ni elimina otros cortes. Un error conserva los hechos previos y registra el fallo.
- Exclusividad de participación también en SQL, incluidas operaciones concurrentes. Las técnicas concretas se mantienen separadas de la intervención mixta del programa.
- IA distingue totales filtrados de los grupos visibles; no revela conteos de momentos con n menor que cinco.

La demostración incluye 1.000 estudiantes y 15 programas, sin inscripciones simultáneas. Cada resultado con versión conocida tiene sus respuestas por ítem y puntuación verificable. Los cortes históricos iniciales se simularon expresamente; no son publicaciones históricas reales. El ETL ordinario no inventa atributos pasados ausentes. La versión actual reparte mejoras, estabilidad y empeoramientos entre intervenciones. Para el corte 2026-11-23 la API local devuelve PSS-10 +4,07 puntos, PCL-5 +8,78, continuidad 74,7 %, cumplimiento 83,3 % y KPI-05 de 60 % (PSS) y 40 % (PCL). Respaldo previo de esta actualización: `.local/demo-refresh-1796318639297`.

## Pruebas reproducibles

Desde `backend`, `npm run db:test:plan` crea y recrea únicamente bases con nombres de prueba, instala los scripts canónicos, genera cortes sintéticos y ejecuta pruebas unitarias y de integración. Incluye pares incompatibles, retiros, reincorporación, resultados invalidados, SCD2, recarga, fallo atómico, permisos, concurrencia y credenciales de demostración. `npm run db:verify` comprueba las bases configuradas sin recrearlas.

También se verificaron los reportes paginados y la operación de programas, sesiones y cuestionarios. Las 31 pruebas del frontend, su compilación TypeScript y su construcción de producción finalizaron correctamente.

La ejecución final de `db:test:plan` terminó sin fallos: 58 pruebas unitarias aprobadas, 21 de regresión e integración aprobadas y tres pruebas canónicas aprobadas. La primera pasada omitió seis pruebas condicionadas a variables de entorno; las temporales y canónicas correspondientes se ejecutaron después en sus pasadas habilitadas. El registro local completo está en `.local/verify-plan-final.log`.

La colección `backend/test/http-local.postman_collection.json` ejecutó 17 solicitudes y 28 aserciones sin fallos contra la API local: acceso de administrador, coordinación y estudiante, separación de permisos, CSRF, filtros, reportes y ETL. Se ejecutó localmente, sin publicar resultados en Postman.

## Límites y despliegue

La herramienta de navegador no permitió verificar visualmente localhost. Las pruebas HTTP no sustituyen una revisión visual manual. Las pruebas de IA validan la preparación de datos con dobles de prueba; no comprueban respuestas de un proveedor externo real.

No se modificó la nube. Adoptar este modelo allí requiere desplegar backend actualizado y preparar las bases canónicas con respaldo y validación. Los scripts de demostración y transición local no son una migración de datos productivos. No ejecutar `sql_postgres` sobre las bases nuevas. Los cambios posteriores deben incorporarse como migraciones incrementales, sin editar scripts cuyo checksum ya esté registrado.
