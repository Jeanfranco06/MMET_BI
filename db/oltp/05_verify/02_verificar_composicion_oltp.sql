-- Solo lectura; no repara ni recalcula datos.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM dbo.programas p WHERE NOT EXISTS(SELECT 1 FROM dbo.programa_practicas pp WHERE pp.id_programa=p.id_programa)) THEN RAISE EXCEPTION 'Programa sin composición'; END IF;
 IF EXISTS(SELECT 1 FROM dbo.sesiones s WHERE NOT EXISTS(SELECT 1 FROM dbo.programa_practicas pp WHERE pp.id_programa=s.id_programa AND pp.id_practica=s.id_practica_tecnica)) THEN RAISE EXCEPTION 'Sesión ajena a su composición'; END IF;
 IF EXISTS(SELECT 1 FROM dbo.cat_practicas WHERE codigo_practica='MIXTO') THEN RAISE EXCEPTION 'MIXTO no debe ser una técnica'; END IF;
END $$;
