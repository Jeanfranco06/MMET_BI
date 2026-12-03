# OLTP canónico

Orden: `01_schema` → `02_migrations` → `03_seed` opcional → `04_security` → `05_verify`.

`01_schema` conserva las relaciones compuestas, contenido versionado, retiros/reincorporaciones y auditorías. La función de participación y sus triggers también impiden programas superpuestos mediante SQL directo.

La demostración crea 1.000 estudiantes, una inscripción por estudiante y 15 programas con técnicas reales; los resultados corregidos tienen sus propias respuestas. Las fechas de sus historiales son simuladas y se identifican como tales al publicar cortes. No se reemplaza una población existente.

Las versiones publicadas son inmutables: cambiar textos exige otra versión; las evaluaciones históricas siguen vinculadas a su contenido. Los scripts 02/03 de seed preservan las reglas de compatibilidad de parejas al actualizar formularios pendientes.

Desde backend: `npm run db:oltp:init` instala sin demostración; `npm run db:oltp:init -- --demo` incluye datos sintéticos; `npm run db:oltp:migrate` aplica únicamente cambios incrementales; `npm run db:oltp:verify` comprueba datos.

Guía integral: [db/README.md](../README.md).
