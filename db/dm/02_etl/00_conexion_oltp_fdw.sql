-- ============================================================================
-- ARCHIVO: db/dm/02_etl/00_conexion_oltp_fdw.sql
-- PROPÓSITO: Configurar la lectura directa desde mmet_bi_oltp (esquema dbo)
--            hacia mmet_bi_dm (esquema stg_oltp) mediante postgres_fdw.
-- BASE DE DATOS: mmet_bi_dm (ejecutar una sola vez en la configuración inicial).
-- DEPENDENCIAS: Base mmet_bi_oltp existente en la misma instancia PostgreSQL.
-- NOTA: No borra ni modifica tablas del Data Mart ni del OLTP.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS postgres_fdw;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_foreign_server WHERE srvname = 'srv_mmet_bi_oltp') THEN
    CREATE SERVER srv_mmet_bi_oltp
      FOREIGN DATA WRAPPER postgres_fdw
      OPTIONS (host '127.0.0.1', port '5432', dbname 'mmet_bi_oltp');
  END IF;
END $$;

CREATE USER MAPPING IF NOT EXISTS FOR CURRENT_USER
  SERVER srv_mmet_bi_oltp
  OPTIONS (user 'postgres', password 'postgres');

CREATE SCHEMA IF NOT EXISTS stg_oltp;

-- Importar las tablas transaccionales necesarias en modo solo lectura lógica
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'stg_oltp' AND table_name = 'estudiantes'
  ) THEN
    IMPORT FOREIGN SCHEMA dbo
      LIMIT TO (
        cat_practicas,
        cat_instrumentos,
        instrumento_versiones,
        cat_categorias_evento_indice,
        estudiantes,
        programas,
        programa_practicas,
        sesiones,
        asignaciones,
        historial_estados_asignacion,
        asistencias,
        eventos_indice,
        oportunidades_evaluacion,
        resultados_evaluacion
      )
      FROM SERVER srv_mmet_bi_oltp
      INTO stg_oltp;
  END IF;
END $$;
