-- Contracción OLTP: ejecutar después de migrar DM y publicar el nuevo ETL.
BEGIN;
ALTER TABLE dbo.programas DROP COLUMN id_practica_principal;
DELETE FROM dbo.cat_practicas WHERE codigo_practica='MIXTO';
ALTER TABLE dbo.cat_practicas DROP COLUMN es_mixto;
ALTER TABLE dbo.cat_practicas ADD CONSTRAINT tecnica_real CHECK(codigo_practica IN ('P-01','P-02','P-03','P-04'));
COMMIT;
