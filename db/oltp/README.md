# OLTP canónico

Orden: `01_schema` → `02_migrations` → `03_seed` opcional → `04_security` → `05_verify`.

`01_schema` conserva las relaciones compuestas, contenido versionado, retiros/reincorporaciones y auditorías. La función de participación y sus triggers también impiden programas superpuestos mediante SQL directo.

La demostración crea 14.000 estudiantes nuevos repartidos en 10 semestres (2022-I a 2026-II), hasta 30 estudiantes por programa y 1.180 participaciones consecutivas de estudiantes que regresan. Registra 510 programas y 5.100 sesiones, con retiros, cancelaciones, asistencia variable y evaluaciones sintéticas con respuestas por ítem. Los retiros y otros historiales son datos simulados, identificados como tales en los cortes del Data Mart. `db:demo` solo se debe ejecutar en bases vacías; no agrega ni sustituye datos en una población existente.

Las versiones publicadas son inmutables: cambiar textos exige otra versión; las evaluaciones históricas siguen vinculadas a su contenido. Los scripts 02/03 de seed preservan las reglas de compatibilidad de parejas al actualizar formularios pendientes.

Desde backend: `npm run db:oltp:init` instala sin demostración; `npm run db:oltp:init -- --demo` incluye datos sintéticos; `npm run db:oltp:migrate` aplica únicamente cambios incrementales; `npm run db:oltp:verify` comprueba datos.

Guía integral: [db/README.md](../README.md).
