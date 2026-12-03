-- Aplicar en OLTP y DM mediante backend/scripts/migrate-facultad.cjs, con respaldo.
-- Alinea las bases existentes con el nombre facultad que ya utiliza el backend.
-- Conserva valores, claves y hechos; no ejecuta ETL ni modifica migraciones históricas.
DO $migration$
DECLARE
    relation record;
    definition text;
    has_old boolean;
    has_new boolean;
BEGIN
    IF to_regclass('dbo.estudiantes') IS NULL AND to_regclass('dm.dimestudiante') IS NULL THEN
        RAISE EXCEPTION 'La base no contiene el modelo OLTP ni el Data Mart esperado';
    END IF;

    FOR relation IN
        SELECT table_schema, table_name, table_type
        FROM information_schema.tables
        WHERE (table_schema = 'dbo' AND table_name = 'estudiantes')
           OR (table_schema = 'dm' AND table_name = 'dimestudiante')
           OR (table_schema = 'dm' AND table_type = 'VIEW' AND EXISTS (
               SELECT 1 FROM information_schema.columns c
               WHERE c.table_schema = tables.table_schema AND c.table_name = tables.table_name
                 AND c.column_name = 'facultad_o_area'))
    LOOP
        SELECT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = relation.table_schema AND table_name = relation.table_name
                         AND column_name = 'facultad_o_area'),
               EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = relation.table_schema AND table_name = relation.table_name
                         AND column_name = 'facultad')
        INTO has_old, has_new;
        IF has_old AND NOT has_new THEN
            EXECUTE format('ALTER %s %I.%I RENAME COLUMN facultad_o_area TO facultad',
                           CASE WHEN relation.table_type = 'VIEW' THEN 'VIEW' ELSE 'TABLE' END,
                           relation.table_schema, relation.table_name);
        ELSIF has_old OR NOT has_new THEN
            RAISE EXCEPTION 'Columnas ambiguas o ausentes en %.%', relation.table_schema, relation.table_name;
        END IF;
    END LOOP;

    -- PL/pgSQL almacena el cuerpo como texto: renombrar la tabla no actualiza esas referencias.
    IF to_regprocedure('dm.ejecutar_etl(date,jsonb)') IS NOT NULL THEN
        SELECT pg_get_functiondef(to_regprocedure('dm.ejecutar_etl(date,jsonb)')) INTO definition;
        IF position('facultad_o_area' IN definition) > 0 THEN
            EXECUTE replace(definition, 'facultad_o_area', 'facultad');
        END IF;
    END IF;
END;
$migration$;
