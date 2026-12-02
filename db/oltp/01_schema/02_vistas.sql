-- ============================================================================
-- 02. Vistas de esquema dbo
-- ============================================================================

-- Vista: dbo.programas_resumen
CREATE OR REPLACE VIEW dbo.programas_resumen AS
 SELECT p.id_programa,
    p.codigo_programa,
    p.nombre_programa,
    p.periodo_academico,
    p.fecha_inicio,
    p.fecha_cierre,
    p.dias_ventana_inicial,
    p.dias_ventana_final,
    p.ventana_inicial_inicio,
    p.ventana_inicial_fin,
    p.ventana_final_inicio,
    p.ventana_final_fin,
    p.estado_programa,
    (count(c.id_practica))::integer AS numero_tecnicas,
        CASE
            WHEN (count(c.id_practica) = 1) THEN min((c.codigo_practica)::text)
            ELSE 'MIXTO'::text
        END AS codigo_intervencion,
        CASE
            WHEN (count(c.id_practica) = 1) THEN min((c.nombre_practica)::text)
            ELSE 'Combinación de técnicas'::text
        END AS nombre_intervencion,
    COALESCE(jsonb_agg(jsonb_build_object('id_practica', c.id_practica, 'codigo_practica', c.codigo_practica, 'nombre_practica', c.nombre_practica) ORDER BY c.id_practica) FILTER (WHERE (c.id_practica IS NOT NULL)), '[]'::jsonb) AS practicas
   FROM ((dbo.programas p
     LEFT JOIN dbo.programa_practicas pp USING (id_programa))
     LEFT JOIN dbo.cat_practicas c USING (id_practica))
  GROUP BY p.id_programa;
