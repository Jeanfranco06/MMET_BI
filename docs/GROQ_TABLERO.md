# IA del Tablero BI con Groq

La interpretación es opcional y se genera al pulsar Interpretar gráfica o Generar resumen. La clave solo se usa en NestJS; no se envía al navegador ni se guarda en Git.

## Activación local

Añadir a backend/.env (archivo ignorado por Git):

    GROQ_API_KEY=tu_clave_privada
    GROQ_MODEL=openai/gpt-oss-120b
    GROQ_TIMEOUT_MS=30000

Reiniciar el backend y pulsar el estado de Groq en la cabecera del Tablero BI para actualizar la disponibilidad. La comprobación informa de la configuración; la primera generación valida el acceso real al proveedor y al modelo.

## Comportamiento

- Nueve gráficas con interpretación propia y cuatro pestañas con resumen, hallazgos y recomendaciones de gestión.
- Analytics recalcula los datos en el servidor: el cliente solo remite filtros, versiones y el identificador de la gráfica.
- Se envían únicamente agregados permitidos con n ≥ 5; no se envían filas de estudiantes, respuestas individuales, identificadores personales ni narraciones de eventos.
- Las versiones y escalas permanecen separadas. KPI-05 mantiene el denominador por intervención al ver programas.
- Los resaltados de gráficos se identifican como selecciones; no cambian automáticamente el denominador del KPI.
- Caché en memoria de cinco minutos por contenido agregado y modelo, máximo 128 respuestas y tres generaciones simultáneas. Al cambiar los datos cambia la clave de caché.
- Sin clave, sin muestra suficiente, con un error de red o una respuesta inválida se muestra el estado correspondiente. No se presentan reglas locales como respuestas de Groq.
- Los análisis son de apoyo a la gestión, sin afirmaciones causales ni diagnóstico clínico.

## Contrato

GET /api/ai/tablero/estado devuelve disponibilidad de configuración y modelo, nunca la clave.
POST /api/ai/interpretar-tablero admite tab, grafica, corte y filtros validados. Roles: ADMIN, DIRECCION, COORDINACION y EVALUACION. Mantiene autenticación y CSRF existentes.

Referencia del proveedor: https://console.groq.com/docs/structured-outputs
