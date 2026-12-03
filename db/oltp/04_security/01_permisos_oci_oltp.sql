-- Ejecutar como propietario en la base OLTP destino. No contiene credenciales.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmet_oltp_app') THEN CREATE ROLE mmet_oltp_app NOLOGIN; END IF;
  EXECUTE FORMAT('GRANT CONNECT ON DATABASE %I TO mmet_oltp_app', CURRENT_DATABASE());
END $$;
GRANT USAGE ON SCHEMA dbo TO mmet_oltp_app;
GRANT SELECT ON ALL TABLES IN SCHEMA dbo TO mmet_oltp_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA dbo TO mmet_oltp_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA dbo TO mmet_oltp_app;
GRANT INSERT, UPDATE ON dbo.estudiantes, dbo.programas, dbo.sesiones, dbo.asignaciones,
  dbo.asistencias, dbo.eventos_indice, dbo.oportunidades_evaluacion, dbo.resultados_evaluacion,
  dbo.usuarios_sistema, dbo.sesiones_autenticacion, dbo.respuestas_borrador TO mmet_oltp_app;
GRANT INSERT ON dbo.respuestas_evaluacion, dbo.historial_estados_sesion, dbo.historial_asistencias TO mmet_oltp_app;
GRANT INSERT, UPDATE ON dbo.historial_estados_asignacion TO mmet_oltp_app;
GRANT INSERT, DELETE ON dbo.programa_practicas TO mmet_oltp_app;
GRANT DELETE ON dbo.respuestas_borrador TO mmet_oltp_app;
COMMIT;
