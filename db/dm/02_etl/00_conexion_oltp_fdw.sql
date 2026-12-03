-- ============================================================================
-- ARCHIVO: db/dm/02_etl/00_conexion_oltp_fdw.sql
-- PROPÓSITO: Plantilla opcional para habilitar el transporte directo vía
--            postgres_fdw (esquema stg_oltp) en bases de gran volumen.
--            NO almacena credenciales reales ni es requerido por db.cjs init.
--            Si no se configura, el backend usa automáticamente el transporte
--            canónico por instantánea REPEATABLE READ (dm.ejecutar_etl).
-- BASE DE DATOS: mmet_bi_dm
-- ============================================================================

-- Reemplace los marcadores <OLTP_HOST>, <OLTP_PORT>, <OLTP_DB>, <OLTP_USER>
-- y <OLTP_PASSWORD> antes de ejecutar manualmente en entornos con FDW.

CREATE EXTENSION IF NOT EXISTS postgres_fdw;

DROP SERVER IF EXISTS srv_mmet_bi_oltp CASCADE;

CREATE SERVER srv_mmet_bi_oltp
  FOREIGN DATA WRAPPER postgres_fdw
  OPTIONS (
    host '<OLTP_HOST>',
    port '<OLTP_PORT>',
    dbname '<OLTP_DB>',
    fetch_size '50000'
  );

CREATE USER MAPPING FOR CURRENT_USER
  SERVER srv_mmet_bi_oltp
  OPTIONS (
    user '<OLTP_USER>',
    password '<OLTP_PASSWORD>'
  );

CREATE SCHEMA IF NOT EXISTS stg_oltp;

IMPORT FOREIGN SCHEMA dbo
  FROM SERVER srv_mmet_bi_oltp
  INTO stg_oltp;
