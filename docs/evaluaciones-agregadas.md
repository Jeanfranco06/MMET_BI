# Evaluaciones del Tablero BI

El tablero solicita `GET /api/analytics/cumplimiento?solo_resumen=true` con sus filtros de corte, semestre, programa, facultad, instrumento y momento. Conserva la autenticación y los permisos del reporte.

La respuesta mantiene `resumen_total` y la metadata del corte y paginación; devuelve `oportunidades: []` y añade `distribucion_momentos`, con `{ momento, estado_evaluacion, cantidad }`. Estos grupos abarcan toda la población filtrada, sin límite de 100 filas. El resaltado de estado sigue siendo visual. Sin `solo_resumen=true`, el reporte RO-02 conserva su paginación, búsqueda y orden habituales.

Así el tablero evita cientos de solicitudes secuenciales y no necesita descargar registros nominales para dibujar barras. La vinculación de pares se resuelve mediante una unión con claves distintas del corte para no multiplicar oportunidades.

Verificación reproducible desde backend:

```powershell
npm run build
node test/compliance-summary.integration.cjs
```

La prueba de lectura compara los KPI con el reporte y los grupos con SQL directo, incluyendo filtros y población vacía. La colección `test/http-local.postman_collection.json` incluye una petición autenticada para verificar el contrato HTTP.
