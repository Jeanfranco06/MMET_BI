-- Catálogos conformados. Las dimensiones SCD2 se cargan en la misma transacción que los hechos.
BEGIN;
-- 0. Filas centinela (-1: No aplica / Pendiente)
INSERT INTO dm.dimtiempo (
  sk_tiempo, fecha, mes, nombre_mes, semestre_academico, anio, es_no_aplica
) VALUES (
  -1, NULL, NULL, NULL, 'NO_APLICA', NULL, 1
) ON CONFLICT (sk_tiempo) DO NOTHING;

INSERT INTO dm.dimeventoindice (
  sk_evento_indice, id_evento_indice, codigo_evento_local, codigo_categoria, nombre_categoria,
  es_no_aplica, fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
)
SELECT -1, NULL, 'NO_APLICA', 'NO_APLICA', 'No aplica (PSS-10 / Sin evento)', 1, DATE '1900-01-01', NULL, 1
WHERE NOT EXISTS (SELECT 1 FROM dm.dimeventoindice WHERE es_no_aplica = 1);

-- 7. MERGE DimEstadoContinuidad (dimensiÃ³n conformada)
MERGE INTO dm.dimestadocontinuidad AS dim
USING (VALUES
  ('ACTIVO',       'Activo',       1::smallint, 1::smallint),
  ('EN_RIESGO',    'En riesgo',    1::smallint, 2::smallint),
  ('ABANDONO',     'Abandono',     1::smallint, 3::smallint),
  ('RETIRADO',     'Retirado',     1::smallint, 4::smallint),
  ('RETIRADO',     'Retirado',     0::smallint, 5::smallint),
  ('NO_EVALUABLE', 'No evaluable', 0::smallint, 6::smallint)
) AS oltp(codigo_estado, nombre_estado, esevaluable, orden_visual)
ON dim.codigo_estado = oltp.codigo_estado AND dim.esevaluable = oltp.esevaluable
WHEN MATCHED AND (
  dim.nombre_estado IS DISTINCT FROM oltp.nombre_estado OR
  dim.orden_visual IS DISTINCT FROM oltp.orden_visual
) THEN
  UPDATE SET
    nombre_estado = oltp.nombre_estado,
    orden_visual = oltp.orden_visual
WHEN NOT MATCHED THEN
  INSERT (codigo_estado, nombre_estado, esevaluable, orden_visual)
  VALUES (oltp.codigo_estado, oltp.nombre_estado, oltp.esevaluable, oltp.orden_visual);

-- 8. MERGE DimMomento (dimensiÃ³n conformada)
MERGE INTO dm.dimmomento AS dim
USING (VALUES
  ('INICIAL', 'Inicial'),
  ('FINAL',   'Final')
) AS oltp(codigo_momento, nombre_momento)
ON dim.codigo_momento = oltp.codigo_momento
WHEN MATCHED AND dim.nombre_momento IS DISTINCT FROM oltp.nombre_momento THEN
  UPDATE SET nombre_momento = oltp.nombre_momento
WHEN NOT MATCHED THEN
  INSERT (codigo_momento, nombre_momento)
  VALUES (oltp.codigo_momento, oltp.nombre_momento);

-- 9. MERGE DimEstadoEvaluacion (dimensiÃ³n conformada)
MERGE INTO dm.dimestadoevaluacion AS dim
USING (VALUES
  ('COMPLETADA_EN_VENTANA', 'En ventana'),
  ('COMPLETADA_TARDIA',     'TardÃ­a'),
  ('PENDIENTE_EN_VENTANA',  'Pendiente'),
  ('VENCIDA',               'Vencida')
) AS oltp(codigo_estado, nombre_estado)
ON dim.codigo_estado = oltp.codigo_estado
WHEN MATCHED AND dim.nombre_estado IS DISTINCT FROM oltp.nombre_estado THEN
  UPDATE SET nombre_estado = oltp.nombre_estado
WHEN NOT MATCHED THEN
  INSERT (codigo_estado, nombre_estado)
  VALUES (oltp.codigo_estado, oltp.nombre_estado);


COMMIT;

-- Dimensiones SCD2 y composición. Se invoca en la transacción del corte.
CREATE OR REPLACE FUNCTION dm.cargar_dimensiones(v_fecha_corte DATE, v_fecha_observacion DATE) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  v_es_recorte_pasado BOOLEAN := v_fecha_corte < v_fecha_observacion;
BEGIN
        -- 2. SINCRONIZACIÓN SCD TIPO 2 DE DIMENSIONES DINÁMICAS
        -- Conserva versiones históricas en DimEstudiante, DimPrograma y DimEventoIndice.
        -- ====================================================================

        -- 2.1 DimEstudiante (SCD Tipo 2 + minimización de datos: NO copia nombres, apellidos ni correo_institucional;
        --     deriva grupo_etario desde edad_anios en tramos estándar: 18-20, 21-24, 25+)
        CREATE TEMP TABLE tmp_src_estudiantes ON COMMIT DROP AS
        SELECT
            e.id_estudiante,
            e.codigo_estudiante,
                        CASE
                WHEN e.edad_anios BETWEEN 18 AND 20 THEN '18-20'
                WHEN e.edad_anios BETWEEN 21 AND 24 THEN '21-24'
                ELSE '25+'
            END AS grupo_etario,
            e.sexo_codificado,
            e.facultad,
            e.carrera,
            e.ciclo_academico
          FROM pg_temp.src_estudiantes e;

        IF v_es_recorte_pasado AND EXISTS (
 SELECT 1 FROM pg_temp.src_asignaciones a WHERE a.fecha_inscripcion<=v_fecha_corte AND (
 NOT EXISTS(SELECT 1 FROM dm.DimEstudiante e WHERE e.id_estudiante=a.id_estudiante AND v_fecha_corte BETWEEN e.fecha_vigencia_desde AND COALESCE(e.fecha_vigencia_hasta,DATE '9999-12-31')) OR
 NOT EXISTS(SELECT 1 FROM dm.DimPrograma p WHERE p.id_programa=a.id_programa AND v_fecha_corte BETWEEN p.fecha_vigencia_desde AND COALESCE(p.fecha_vigencia_hasta,DATE '9999-12-31')))) THEN
 RAISE EXCEPTION 'Faltan atributos históricos respaldados para este corte. No se utilizarán atributos actuales para inventar el pasado.';
 END IF;
        IF NOT v_es_recorte_pasado THEN
            UPDATE dm.DimEstudiante AS tgt
               SET codigo_estudiante = src.codigo_estudiante,
                   grupo_etario      = src.grupo_etario,
                   sexo_codificado   = src.sexo_codificado,
                   facultad   = src.facultad,
                   carrera           = src.carrera,
                   ciclo_academico   = src.ciclo_academico
              FROM pg_temp.tmp_src_estudiantes AS src
             WHERE tgt.id_estudiante = src.id_estudiante
               AND tgt.es_actual = 1
               AND tgt.fecha_vigencia_desde = v_fecha_corte
               AND (
                   tgt.codigo_estudiante IS DISTINCT FROM src.codigo_estudiante
                OR tgt.grupo_etario      IS DISTINCT FROM src.grupo_etario
                OR tgt.sexo_codificado   IS DISTINCT FROM src.sexo_codificado
                OR tgt.facultad   IS DISTINCT FROM src.facultad
                OR tgt.carrera           IS DISTINCT FROM src.carrera
                OR tgt.ciclo_academico   IS DISTINCT FROM src.ciclo_academico
               );

            WITH CerradosEst AS (
                UPDATE dm.DimEstudiante AS tgt
                   SET fecha_vigencia_hasta = GREATEST(tgt.fecha_vigencia_desde, v_fecha_corte - 1),
                       es_actual = 0
                  FROM pg_temp.tmp_src_estudiantes AS src
                 WHERE tgt.id_estudiante = src.id_estudiante
                   AND tgt.es_actual = 1
                   AND tgt.fecha_vigencia_desde < v_fecha_corte
                   AND (
                       tgt.codigo_estudiante IS DISTINCT FROM src.codigo_estudiante
                    OR tgt.grupo_etario      IS DISTINCT FROM src.grupo_etario
                    OR tgt.sexo_codificado   IS DISTINCT FROM src.sexo_codificado
                    OR tgt.facultad   IS DISTINCT FROM src.facultad
                    OR tgt.carrera           IS DISTINCT FROM src.carrera
                    OR tgt.ciclo_academico   IS DISTINCT FROM src.ciclo_academico
                   )
                RETURNING tgt.id_estudiante
            )
            INSERT INTO dm.DimEstudiante (
                id_estudiante, codigo_estudiante, grupo_etario,
                sexo_codificado, facultad, carrera, ciclo_academico,
                fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
            )
            SELECT
                src.id_estudiante, src.codigo_estudiante, src.grupo_etario,
                src.sexo_codificado, src.facultad, src.carrera, src.ciclo_academico,
                v_fecha_observacion, NULL, 1
              FROM pg_temp.tmp_src_estudiantes AS src
              JOIN CerradosEst c ON c.id_estudiante = src.id_estudiante;
        END IF;

        INSERT INTO dm.DimEstudiante (
            id_estudiante, codigo_estudiante, grupo_etario,
            sexo_codificado, facultad, carrera, ciclo_academico,
            fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
        )
        SELECT
            src.id_estudiante, src.codigo_estudiante, src.grupo_etario,
            src.sexo_codificado, src.facultad, src.carrera, src.ciclo_academico,
            v_fecha_observacion, NULL, 1
          FROM pg_temp.tmp_src_estudiantes AS src
         WHERE NOT v_es_recorte_pasado AND NOT EXISTS (
             SELECT 1 FROM dm.DimEstudiante tgt
              WHERE tgt.id_estudiante = src.id_estudiante
                AND tgt.es_actual = 1
         );

        -- 2.2 DimPrograma (SCD Tipo 2; incluye cambios de composición de técnicas)
        CREATE TEMP TABLE tmp_prog_practicas_agg ON COMMIT DROP AS
        SELECT
            pp.id_programa,
            STRING_AGG(pp.id_practica::text, ',' ORDER BY pp.id_practica) AS practicas_key
          FROM pg_temp.src_programa_practicas pp
         GROUP BY pp.id_programa;

        CREATE TEMP TABLE tmp_dim_prog_practicas_agg ON COMMIT DROP AS
        SELECT
            p.id_programa,
            STRING_AGG(dp.id_practica::text, ',' ORDER BY dp.id_practica) AS practicas_key
          FROM dm.DimPrograma p
          JOIN dm.PuenteProgramaPractica ppp ON ppp.sk_programa = p.sk_programa
          JOIN dm.DimPractica dp ON dp.sk_practica = ppp.sk_practica
         WHERE p.es_actual = 1
         GROUP BY p.id_programa;

        IF NOT v_es_recorte_pasado THEN
            UPDATE dm.DimPrograma AS tgt
               SET codigo_programa     = src.codigo_programa,
                   nombre_programa     = src.nombre_programa,
                   periodo_academico   = src.periodo_academico,
                   fecha_inicio        = src.fecha_inicio,
                   fecha_cierre        = src.fecha_cierre,
                   estado_programa     = src.estado_programa,
                   codigo_intervencion = src.codigo_intervencion,
                   nombre_intervencion = src.nombre_intervencion
              FROM pg_temp.src_programas AS src
             WHERE tgt.id_programa = src.id_programa
               AND tgt.es_actual = 1
               AND tgt.fecha_vigencia_desde = v_fecha_corte
               AND (
                   tgt.codigo_programa     IS DISTINCT FROM src.codigo_programa
                OR tgt.nombre_programa     IS DISTINCT FROM src.nombre_programa
                OR tgt.periodo_academico   IS DISTINCT FROM src.periodo_academico
                OR tgt.fecha_inicio        IS DISTINCT FROM src.fecha_inicio
                OR tgt.fecha_cierre        IS DISTINCT FROM src.fecha_cierre
                OR tgt.estado_programa     IS DISTINCT FROM src.estado_programa
                OR tgt.codigo_intervencion IS DISTINCT FROM src.codigo_intervencion
                OR tgt.nombre_intervencion IS DISTINCT FROM src.nombre_intervencion
               );

            WITH CerradosProg AS (
                UPDATE dm.DimPrograma AS tgt
                   SET fecha_vigencia_hasta = GREATEST(tgt.fecha_vigencia_desde, v_fecha_corte - 1),
                       es_actual = 0
                  FROM pg_temp.src_programas AS src
                  LEFT JOIN pg_temp.tmp_prog_practicas_agg new_pp ON new_pp.id_programa = src.id_programa
                  LEFT JOIN pg_temp.tmp_dim_prog_practicas_agg cur_pp ON cur_pp.id_programa = src.id_programa
                 WHERE tgt.id_programa = src.id_programa
                   AND tgt.es_actual = 1
                   AND tgt.fecha_vigencia_desde < v_fecha_corte
                   AND (
                       tgt.codigo_programa     IS DISTINCT FROM src.codigo_programa
                    OR tgt.nombre_programa     IS DISTINCT FROM src.nombre_programa
                    OR tgt.periodo_academico   IS DISTINCT FROM src.periodo_academico
                    OR tgt.fecha_inicio        IS DISTINCT FROM src.fecha_inicio
                    OR tgt.fecha_cierre        IS DISTINCT FROM src.fecha_cierre
                    OR tgt.estado_programa     IS DISTINCT FROM src.estado_programa
                    OR tgt.codigo_intervencion IS DISTINCT FROM src.codigo_intervencion
                    OR tgt.nombre_intervencion IS DISTINCT FROM src.nombre_intervencion
                    OR COALESCE(cur_pp.practicas_key, '') IS DISTINCT FROM COALESCE(new_pp.practicas_key, '')
                   )
                RETURNING tgt.id_programa
            )
            INSERT INTO dm.DimPrograma (
                id_programa, codigo_programa, nombre_programa, periodo_academico,
                fecha_inicio, fecha_cierre, estado_programa, codigo_intervencion, nombre_intervencion,
                fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
            )
            SELECT
                src.id_programa, src.codigo_programa, src.nombre_programa, src.periodo_academico,
                src.fecha_inicio, src.fecha_cierre, src.estado_programa, src.codigo_intervencion, src.nombre_intervencion,
                v_fecha_observacion, NULL, 1
              FROM pg_temp.src_programas AS src
              JOIN CerradosProg c ON c.id_programa = src.id_programa;
        END IF;

        INSERT INTO dm.DimPrograma (
            id_programa, codigo_programa, nombre_programa, periodo_academico,
            fecha_inicio, fecha_cierre, estado_programa, codigo_intervencion, nombre_intervencion,
            fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
        )
        SELECT
            src.id_programa, src.codigo_programa, src.nombre_programa, src.periodo_academico,
            src.fecha_inicio, src.fecha_cierre, src.estado_programa, src.codigo_intervencion, src.nombre_intervencion,
            v_fecha_observacion, NULL, 1
          FROM pg_temp.src_programas AS src
         WHERE NOT v_es_recorte_pasado AND NOT EXISTS (
             SELECT 1 FROM dm.DimPrograma tgt
              WHERE tgt.id_programa = src.id_programa
                AND tgt.es_actual = 1
         );

        -- Técnicas reales y composición. Conserva la composición histórica de versiones cerradas (es_actual = 0).
        MERGE INTO dm.DimPractica tgt USING pg_temp.src_cat_practicas src ON tgt.id_practica=src.id_practica
        WHEN MATCHED THEN UPDATE SET codigo_practica=src.codigo_practica,nombre_practica=src.nombre_practica
        WHEN NOT MATCHED THEN INSERT(id_practica,codigo_practica,nombre_practica) VALUES(src.id_practica,src.codigo_practica,src.nombre_practica);

        IF NOT v_es_recorte_pasado THEN
            DELETE FROM dm.PuenteProgramaPractica pp
             USING dm.DimPrograma p
             WHERE pp.sk_programa = p.sk_programa
               AND p.es_actual = 1;
            INSERT INTO dm.PuenteProgramaPractica (sk_programa, sk_practica)
            SELECT p.sk_programa, t.sk_practica
              FROM pg_temp.src_programa_practicas pp
              JOIN dm.DimPrograma p ON p.id_programa = pp.id_programa AND p.es_actual = 1
              JOIN dm.DimPractica t ON t.id_practica = pp.id_practica
            ON CONFLICT DO NOTHING;
        ELSE
            INSERT INTO dm.PuenteProgramaPractica (sk_programa, sk_practica)
            SELECT p.sk_programa, t.sk_practica
              FROM pg_temp.src_programa_practicas pp
              JOIN dm.DimPrograma p ON p.id_programa = pp.id_programa AND p.es_actual = 1
              JOIN dm.DimPractica t ON t.id_practica = pp.id_practica
             WHERE NOT EXISTS (
                 SELECT 1 FROM dm.PuenteProgramaPractica ex WHERE ex.sk_programa = p.sk_programa
             )
            ON CONFLICT DO NOTHING;
        END IF;
        -- 2.4 DimInstrumento (PSS-10 y PCL-5 estrictamente separados + separación por versión de formulario)
        UPDATE dm.DimInstrumento AS tgt
           SET codigo_instrumento       = src.codigo_instrumento,
               version_instrumento      = src.version_instrumento,
               nombre_instrumento       = src.nombre_instrumento,
               meta_reduccion_operativa = CASE WHEN src.codigo_instrumento = 'PSS-10' THEN 4.00 ELSE 10.00 END
          FROM pg_temp.src_cat_instrumentos AS src
         WHERE tgt.id_instrumento = src.id_instrumento
           AND tgt.id_version_instrumento IS NULL;

        INSERT INTO dm.DimInstrumento (
            id_instrumento, id_version_instrumento, codigo_instrumento, version_instrumento, nombre_instrumento,
            meta_reduccion_operativa
        )
        SELECT
            src.id_instrumento, NULL, src.codigo_instrumento, src.version_instrumento, src.nombre_instrumento,
                        CASE WHEN src.codigo_instrumento = 'PSS-10' THEN 4.00 ELSE 10.00 END
          FROM pg_temp.src_cat_instrumentos AS src
         WHERE NOT EXISTS (
             SELECT 1 FROM dm.DimInstrumento tgt
              WHERE tgt.id_instrumento = src.id_instrumento
                AND tgt.id_version_instrumento IS NULL
         );

        UPDATE dm.DimInstrumento AS tgt
           SET codigo_instrumento       = ci.codigo_instrumento,
               version_instrumento      = iv.numero_version,
               nombre_instrumento       = ci.nombre_instrumento,
               meta_reduccion_operativa = CASE WHEN ci.codigo_instrumento = 'PSS-10' THEN 4.00 ELSE 10.00 END
          FROM pg_temp.src_instrumento_versiones AS iv
          JOIN pg_temp.src_cat_instrumentos AS ci ON ci.id_instrumento = iv.id_instrumento
         WHERE tgt.id_instrumento = iv.id_instrumento
           AND tgt.id_version_instrumento = iv.id_version_instrumento;

        INSERT INTO dm.DimInstrumento (
            id_instrumento, id_version_instrumento, codigo_instrumento, version_instrumento, nombre_instrumento,
            meta_reduccion_operativa
        )
        SELECT
            iv.id_instrumento, iv.id_version_instrumento, ci.codigo_instrumento, iv.numero_version, ci.nombre_instrumento,
                        CASE WHEN ci.codigo_instrumento = 'PSS-10' THEN 4.00 ELSE 10.00 END
          FROM pg_temp.src_instrumento_versiones AS iv
          JOIN pg_temp.src_cat_instrumentos AS ci ON ci.id_instrumento = iv.id_instrumento
         WHERE NOT EXISTS (
             SELECT 1 FROM dm.DimInstrumento tgt
              WHERE tgt.id_instrumento = iv.id_instrumento
                AND tgt.id_version_instrumento = iv.id_version_instrumento
         );

        -- 2.5 DimEventoIndice (SCD Tipo 2; preserva fila -1 'No aplica' para PSS-10; minimización de datos:
        --     NO copia descripcion_evento, antecedente_clinico_externo ni requiere_derivacion)
        CREATE TEMP TABLE tmp_src_eventos_indice ON COMMIT DROP AS
        SELECT
            ei.id_evento_indice,
            ei.codigo_evento_local,
            cat.codigo_categoria,
            cat.nombre_categoria
          FROM pg_temp.src_eventos_indice ei
          JOIN pg_temp.src_cat_categorias_evento_indice cat
            ON cat.id_categoria_evento = ei.id_categoria_evento;

        IF NOT v_es_recorte_pasado THEN
            UPDATE dm.DimEventoIndice AS tgt
               SET codigo_evento_local   = src.codigo_evento_local,
                   codigo_categoria      = src.codigo_categoria,
                   nombre_categoria      = src.nombre_categoria
              FROM pg_temp.tmp_src_eventos_indice AS src
             WHERE tgt.id_evento_indice = src.id_evento_indice
               AND tgt.es_no_aplica = 0
               AND tgt.es_actual = 1
               AND tgt.fecha_vigencia_desde = v_fecha_corte
               AND (
                   tgt.codigo_evento_local   IS DISTINCT FROM src.codigo_evento_local
                OR tgt.codigo_categoria      IS DISTINCT FROM src.codigo_categoria
                OR tgt.nombre_categoria      IS DISTINCT FROM src.nombre_categoria
               );

            WITH CerradosEvt AS (
                UPDATE dm.DimEventoIndice AS tgt
                   SET fecha_vigencia_hasta = GREATEST(tgt.fecha_vigencia_desde, v_fecha_corte - 1),
                       es_actual = 0
                  FROM pg_temp.tmp_src_eventos_indice AS src
                 WHERE tgt.id_evento_indice = src.id_evento_indice
                   AND tgt.es_no_aplica = 0
                   AND tgt.es_actual = 1
                   AND tgt.fecha_vigencia_desde < v_fecha_corte
                   AND (
                       tgt.codigo_evento_local   IS DISTINCT FROM src.codigo_evento_local
                    OR tgt.codigo_categoria      IS DISTINCT FROM src.codigo_categoria
                    OR tgt.nombre_categoria      IS DISTINCT FROM src.nombre_categoria
                   )
                RETURNING tgt.id_evento_indice
            )
            INSERT INTO dm.DimEventoIndice (
                id_evento_indice, codigo_evento_local, codigo_categoria, nombre_categoria,
                es_no_aplica,
                fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
            )
            SELECT
                src.id_evento_indice, src.codigo_evento_local, src.codigo_categoria, src.nombre_categoria,
                0,
                v_fecha_observacion, NULL, 1
              FROM pg_temp.tmp_src_eventos_indice AS src
              JOIN CerradosEvt c ON c.id_evento_indice = src.id_evento_indice;
        END IF;

        INSERT INTO dm.DimEventoIndice (
            id_evento_indice, codigo_evento_local, codigo_categoria, nombre_categoria,
            es_no_aplica,
            fecha_vigencia_desde, fecha_vigencia_hasta, es_actual
        )
        SELECT
            src.id_evento_indice, src.codigo_evento_local, src.codigo_categoria, src.nombre_categoria,
            0,
            v_fecha_observacion, NULL, 1
          FROM pg_temp.tmp_src_eventos_indice AS src
         WHERE NOT v_es_recorte_pasado AND NOT EXISTS (
             SELECT 1 FROM dm.DimEventoIndice tgt
              WHERE tgt.id_evento_indice = src.id_evento_indice
                AND tgt.es_no_aplica = 0
                AND tgt.es_actual = 1
         );

        -- ====================================================================

END $$;
